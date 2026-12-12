(function () {
  "use strict";
  var K = window.KFICS;
  if (!K || !document.querySelector("[data-profile-page]")) return;
  var $ = function (s) { return document.querySelector(s); };
  function show(el, on) { if (el) el.style.display = on ? "" : "none"; }
  function text(sel, value) { var el = $(sel); if (el) el.textContent = value; }
  function applyNameColor(el, color) { if (window.KficsNameColors) window.KficsNameColors.apply(el, color); }
  function setAvatar(name, profile) {
    var el = $("[data-profile-avatar]");
    if (!el) return;
    if (window.KficsAvatar) window.KficsAvatar.render(el, profile, name);
    else el.textContent = String(name || "?").charAt(0).toUpperCase();
  }

  function month(value) {
    var d = new Date(value); if (isNaN(d.getTime())) return "";
    return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()] + " " + d.getFullYear();
  }
  function xpLevel(value) { return Math.floor(Math.max(0, Number(value) || 0) / 100) + 1; }
  function storyRow(story, own) {
    var tag = own ? ' <span class="tag">' + K.esc(story.status) + "</span>" : "";
    var href = own && story.status !== "published" ? (story.content_type === "quiz" ? "/quiz-write?story=" + encodeURIComponent(story.id) : (story.content_type === "poll" ? "/poll-write?story=" + encodeURIComponent(story.id) : "/write?story=" + encodeURIComponent(story.id) + "&edit=1&v=bc23d1d")) : "/story?id=" + encodeURIComponent(story.id);
    return '<a class="profile-story" href="' + href + '"><strong>' + K.esc(story.title) + "</strong>" + tag +
      "<div>" + K.esc(story.summary || "") + '</div><small>' + K.esc(story.genre || "") + "</small></a>";
  }
  function render(profile, own, session) {
    show($("[data-profile-card]"), true);
    var name = profile.display_name || "K-fics reader";
    text("[data-profile-name]", name);
    applyNameColor($("[data-profile-name]"), profile.name_color);
    setAvatar(name, profile);
    text("[data-profile-kicker]", own ? "YOUR PROFILE" : "WRITER PROFILE");
    var role = profile.is_owner ? " · Owner" : (profile.is_admin ? " · Admin" : "");
    text("[data-profile-date]", "Joined " + month(profile.created_at) + role);
    var xp = Math.max(0, Number(profile.xp) || 0);
    text("[data-xp-count]", String(xp));
    text("[data-xp-level]", "Level " + xpLevel(xp) + " · " + (xp % 100) + "/100 XP to next");
    text("[data-profile-bio]", profile.bio || (own ? "You haven’t added a bio yet." : "This writer hasn’t added a bio yet."));
    if (session && session.user) wireAdminXp(profile);
    show($("[data-library-stat]"), own);
    var path = "/rest/v1/stories?select=id,title,summary,genre,status,content_type&author_id=eq." + encodeURIComponent(profile.id) + (own ? "" : "&age_label=neq.R18") + "&order=updated_at.desc";
    K.request(path, "GET", null, null, function (error, stories) {
      if (error) { K.notice(error.message, "error"); return; }
      stories = stories || [];
      var published = 0, i;
      for (i = 0; i < stories.length; i++) if (stories[i].status === "published") published++;
      text("[data-story-count]", String(own ? stories.length : published));
      var html = "";
      for (i = 0; i < stories.length; i++) html += storyRow(stories[i], own);
      $("[data-profile-stories]").innerHTML = html || '<div class="empty-inline">' + (own ? "You haven’t written anything yet." : "No published stories yet.") + "</div>";
      text("[data-profile-stories-title]", own ? "Your stories" : "Published stories");
      show($("[data-profile-stories-wrap]"), true);
    });
    if (own) {
      K.request("/rest/v1/library_entries?select=id&user_id=eq." + encodeURIComponent(profile.id), "GET", null, null, function (error, rows) {
        if (!error) text("[data-library-count]", String((rows || []).length));
      });
      wireEdit(profile, session);
      if (window.KficsCubeDash) window.KficsCubeDash.mountProfile();
      wireNameColor(profile);
    }
  }
  function wireNameColor(profile) {
    var field = $("[data-name-color-wrap]"), select = $("[data-name-color-select]"), status = $("[data-name-color-status]"), tools = window.KficsBookTools;
    if (!field || !select || !tools) return;
    tools.rpc("kfics_has_upgrade", { p_upgrade_key: "name_colors" }).then(function (owned) {
      if (!owned) return;
      field.hidden = false;
      select.value = profile.name_color || "#333333";
      select.addEventListener("change", function () {
        select.disabled = true;
        status.textContent = "Saving name color…";
        tools.rpc("kfics_set_name_color", { p_color: select.value }).then(function (color) {
          profile.name_color = color;
          applyNameColor($("[data-profile-name]"), color);
          status.textContent = "Your name color is saved and will be shown to readers.";
        }).catch(function (error) {
          select.value = profile.name_color || "#333333";
          status.textContent = error.message || "Could not save that name color.";
        }).then(function () { select.disabled = false; });
      });
    }).catch(function () {});
  }
  function wireAdminXp(profile) {
    var panel = $("[data-admin-xp-panel]"), amount = $("[data-admin-xp-amount]"), status = $("[data-admin-xp-status]"), buttons = panel ? panel.querySelectorAll("[data-admin-xp-action]") : [];
    if (!panel) return;
    K.myProfile(function (error, actor) {
      if (error || !actor || !(actor.is_admin || actor.is_owner)) return;
      show(panel, true);
      for (var i = 0; i < buttons.length; i++) buttons[i].onclick = function () {
        var action = this.getAttribute("data-admin-xp-action"), value = String(amount.value || "").replace(/^\s+|\s+$/g, "");
        if (!/^[0-9]{1,7}$/.test(value) || Number(value) < 1) { status.textContent = "Enter a whole XP amount from 1 to 1,000,000."; return; }
        var delta = (action === "remove" ? -1 : 1) * Number(value), control = this;
        for (var j = 0; j < buttons.length; j++) buttons[j].disabled = true;
        status.textContent = "Saving XP adjustment…";
        K.request("/rest/v1/rpc/kfics_admin_adjust_profile_xp", "POST", { p_user_id: profile.id, p_delta: delta }, null, function (adjustError, newXp) {
          for (var k = 0; k < buttons.length; k++) buttons[k].disabled = false;
          if (adjustError) { status.textContent = adjustError.message || "XP adjustment failed."; return; }
          profile.xp = Number(newXp); text("[data-xp-count]", String(profile.xp)); text("[data-xp-level]", "Level " + xpLevel(profile.xp) + " · " + (profile.xp % 100) + "/100 XP to next");
          status.textContent = (delta > 0 ? "Granted " : "Removed ") + Math.abs(delta) + " XP. New balance: " + profile.xp + " XP. This adjustment was logged.";
        });
      };
    });
  }

  function wireEdit(profile, session) {
    var card = $("[data-profile-edit]"), form = $("[data-profile-edit-form]"), counter = $("[data-bio-count]"), file = $("[data-avatar-file]"), remove = $("[data-avatar-remove]"), status = $("[data-avatar-status]");
    show(card, true);
    form.elements.display_name.value = profile.display_name || "";
    form.elements.bio.value = profile.bio || "";
    if (remove) remove.hidden = !(profile.avatar_path || profile.avatar_emoji || profile.avatar_design || profile.avatar_animation);
    if (window.KficsAvatar) window.KficsAvatar.mountEditor($("[data-avatar-maker]"), profile, function (payload, done) {
      var oldPath = profile.avatar_path || "", tools = window.KficsBookTools;
      K.request("/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), "PATCH", payload, null, function (error) {
        if (!error) {
          profile.avatar_path = payload.avatar_path; profile.avatar_emoji = payload.avatar_emoji; profile.avatar_design = payload.avatar_design; profile.avatar_animation = payload.avatar_animation;
          setAvatar(form.elements.display_name.value, profile);
          if (remove) remove.hidden = false;
          if (file) file.value = "";
          if (oldPath && oldPath !== payload.avatar_path && tools) tools.deleteImage(oldPath).catch(function () {});
        }
        done(error);
      });
    }, function (image, done) {
      var oldPath = profile.avatar_path || "", tools = window.KficsBookTools;
      if (!tools) { done(new Error("Image uploads are unavailable.")); return; }
      Promise.resolve().then(function () { return tools.uploadImage(image, "avatars"); }).then(function (path) {
        K.request("/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), "PATCH", { avatar_path: path, avatar_emoji: null, avatar_design: null, avatar_animation: null }, null, function (error) {
          if (error) { tools.deleteImage(path).catch(function () {}); done(error); return; }
          profile.avatar_path = path; profile.avatar_emoji = null; profile.avatar_design = null; profile.avatar_animation = null;
          setAvatar(form.elements.display_name.value, profile);
          if (remove) remove.hidden = false;
          if (file) file.value = "";
          if (oldPath) tools.deleteImage(oldPath).catch(function () {});
          done(null);
        });
      }).catch(done);
    });
    function count() { counter.textContent = String(form.elements.bio.value.length); }
    form.elements.bio.oninput = count; count();
    form.onsubmit = function (event) {
      event.preventDefault();
      var name = String(form.elements.display_name.value || "").replace(/^\s+|\s+$/g, "");
      if (!name) { K.notice("Enter a username first.", "error"); return; }
      K.request("/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), "PATCH", { display_name: name, bio: form.elements.bio.value.replace(/^\s+|\s+$/g, "") }, null, function (error) {
        if (error) { K.notice(error.message, "error"); return; }
        profile.display_name = name;
        text("[data-profile-name]", name); setAvatar(name, profile);
        text("[data-profile-bio]", form.elements.bio.value.replace(/^\s+|\s+$/g, "") || "You haven’t added a bio yet.");
        K.notice("Profile saved.", "message");
      });
    };
    if (file) file.onchange = function () {
      var image = file.files && file.files[0], oldPath = profile.avatar_path || "", tools = window.KficsBookTools;
      if (!image) return;
      if (!tools) { status.textContent = "Image uploads are unavailable."; return; }
      file.disabled = true; status.textContent = "Uploading picture…";
      tools.uploadImage(image, "avatars").then(function (path) {
        K.request("/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), "PATCH", { avatar_path: path, avatar_emoji: null, avatar_design: null, avatar_animation: null }, null, function (error) {
          if (error) { tools.deleteImage(path).catch(function () {}); status.textContent = "Could not save this picture: " + error.message; return; }
          profile.avatar_path = path; profile.avatar_emoji = null; profile.avatar_design = null; profile.avatar_animation = null; setAvatar(form.elements.display_name.value, profile); remove.hidden = false; status.textContent = "Profile picture saved.";
          if (oldPath) tools.deleteImage(oldPath).catch(function () {});
        });
      }).catch(function (error) { status.textContent = error.message; }).then(function () { file.disabled = false; file.value = ""; });
    };
    if (remove) remove.onclick = function () {
      var oldPath = profile.avatar_path;
      if (!oldPath && !profile.avatar_emoji && !profile.avatar_design && !profile.avatar_animation) return;
      remove.disabled = true; status.textContent = "Removing picture…";
      K.request("/rest/v1/profiles?id=eq." + encodeURIComponent(session.user.id), "PATCH", { avatar_path: null, avatar_emoji: null, avatar_design: null, avatar_animation: null }, null, function (error) {
        remove.disabled = false;
        if (error) { status.textContent = "Could not remove this picture: " + error.message; return; }
        profile.avatar_path = null; profile.avatar_emoji = null; profile.avatar_design = null; profile.avatar_animation = null; setAvatar(form.elements.display_name.value, profile); remove.hidden = true; status.textContent = "Profile picture removed.";
        if (window.KficsBookTools) window.KficsBookTools.deleteImage(oldPath).catch(function () {});
      });
    };
    var signout = $("[data-profile-signout]");
    if (signout) signout.onclick = function () { if (K.requestSignOut) K.requestSignOut(signout); else window.location.href = "/signout.html?returnTo=%2Fprofile"; };
  }

  if (!K.configured()) { K.notice("Profiles are unavailable right now.", "error"); return; }
  var session = K.getSession(), wanted = K.param("id");
  var viewingOwn = !wanted || (session && session.user && wanted === session.user.id);
  if (viewingOwn && !(session && session.user)) { show($("[data-profile-signin]"), true); return; }
  var id = viewingOwn ? session.user.id : wanted;
  K.request("/rest/v1/profiles?select=id,display_name,name_color,bio,created_at,is_admin,is_owner,xp,avatar_path,avatar_emoji,avatar_design,avatar_animation&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
    if (error) { K.notice(error.message, "error"); return; }
    if (!rows || !rows[0]) { K.notice("That profile could not be found.", "error"); return; }
    render(rows[0], viewingOwn, session);
  });
}());
