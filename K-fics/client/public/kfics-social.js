(function () {
  "use strict";
  var config = window.__KFICS_CONFIG__ || {}, base = String(config.url || "").replace(/\/$/, ""), key = config.key || "";
  var sessionKey = "kfics.session", session = readSession();
  var status = document.querySelector("[data-social-status]");
  function readSession() {
    var value = null;
    try { value = JSON.parse(localStorage.getItem(sessionKey) || "null"); } catch (_) { value = null; }
    if (value && value.access_token && value.user && value.user.id) return value;
    if (value) try { localStorage.removeItem(sessionKey); } catch (_) {}
    return null;
  }
  function saveSession(value) { session = value; try { if (value) localStorage.setItem(sessionKey, JSON.stringify(value)); else localStorage.removeItem(sessionKey); } catch (_) {} }
  function message(text, bad) { if (status) { status.textContent = text || ""; status.style.color = bad ? "#a12b20" : ""; } }
  function el(tag, text, cls) { var n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; }
  function button(label, callback, cls) { var b = el("button", label, cls || "button button-outline social-action"); b.type = "button"; b.addEventListener("click", callback); return b; }
  function signedIn() { return !!(session && session.access_token && session.user && session.user.id); }
  function refreshToken() {
    if (!session || !session.refresh_token) return Promise.reject(new Error("Your sign-in expired. Please sign in again."));
    return fetch(base + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token }) })
      .then(function (r) { return r.text().then(function (raw) { var v = {}; try { v = raw ? JSON.parse(raw) : {}; } catch (_) {} if (!r.ok) { if (r.status === 400 || r.status === 401) saveSession(null); throw new Error(v.message || v.error_description || "Sign-in expired"); } if (!v.access_token || !v.user || !v.user.id) { saveSession(null); throw new Error("Your sign-in expired. Please sign in again."); } return v; }); })
      .then(function (v) { saveSession(v); return v; });
  }
  function api(path, method, payload, retry) {
    if (!base || !key) return Promise.reject(new Error("Community is not configured."));
    return fetch(base + path, { method: method || "GET", headers: { apikey: key, Authorization: "Bearer " + (session && session.access_token || key), "Content-Type": "application/json", Accept: "application/json" }, body: payload == null ? undefined : JSON.stringify(payload) })
      .then(function (r) { return r.text().then(function (t) { var v; try { v = t ? JSON.parse(t) : null; } catch (_) { v = t; } if (r.status === 401 && !retry && session && session.refresh_token) return refreshToken().then(function () { return api(path, method, payload, true); }); if (!r.ok) throw new Error(v && (v.message || v.details || v.hint) || "The K-fics service returned an error."); return v; }); });
  }
  function rpc(name, args) { return api("/rest/v1/rpc/" + encodeURIComponent(name), "POST", args || {}); }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function profilesFor(ids) {
    var unique = [], seen = {}, result = {};
    (ids || []).forEach(function (id) { if (id && !seen[id]) { seen[id] = true; unique.push(id); } });
    if (!unique.length) return Promise.resolve(result);
    return api("/rest/v1/profiles?select=id,display_name,avatar_path,avatar_emoji,avatar_design,avatar_animation&id=in." + encodeURIComponent("(" + unique.join(",") + ")"), "GET")
      .then(function (rows) { (rows || []).forEach(function (profile) { result[profile.id] = profile; }); return result; })
      .catch(function () { return result; });
  }
  function avatar(profile, name) {
    var node = el("span", null, "inline-author-avatar social-avatar");
    node.setAttribute("aria-hidden", "true");
    if (window.KficsAvatar) window.KficsAvatar.render(node, profile || { display_name: name }, name);
    else node.textContent = String(name || "?").charAt(0).toUpperCase();
    return node;
  }
  function hasR18Consent() { try { return window.sessionStorage.getItem("kfics.r18-consent") === "yes"; } catch (_) { return false; } }
  function showSignIn() {
    if (!status) return;
    clear(status);
    status.appendChild(document.createTextNode("You’re signed out or your sign-in expired. "));
    var link = el("a", "Sign in or create an account", "button button-coral"); link.href = "/account"; status.appendChild(link);
  }
  function rpcError(err) { if (!signedIn()) { showSignIn(); return; } message(err && err.message || "Could not complete that request.", true); }
  function init() {
    var searchForm = document.querySelector("[data-social-search]"), resultBox = document.querySelector("[data-social-results]");
    var friendsBox = document.querySelector("[data-social-friends]"), draftsBox = document.querySelector("[data-social-my-drafts]"), sharedBox = document.querySelector("[data-social-shared]");
    if (!signedIn()) {
      showSignIn();
      [searchForm, friendsBox, draftsBox, sharedBox].forEach(function (n) { if (n) n.setAttribute("aria-disabled", "true"); });
      if (searchForm) Array.prototype.forEach.call(searchForm.querySelectorAll("input,button"), function (control) { control.disabled = true; });
      return;
    }
    message("Signed in. Search by username or manage your connections.");
    function loadFriends() {
      return rpc("social_list_friends", {}).then(function (rows) {
        rows = rows || [];
        return profilesFor(rows.map(function (r) { return r.user_id; })).then(function (profiles) { rows.forEach(function (r) { r.profile = profiles[r.user_id] || { display_name: r.username }; }); return rows; });
      }).then(function (rows) {
        clear(friendsBox); rows = rows || [];
        if (!rows.length) { friendsBox.appendChild(el("p", "No friends or pending requests yet.", "social-empty")); return rows; }
        rows.forEach(function (r) {
          var row = el("div", null, "social-row"), copy = el("span", null), actions = el("span", null);
          var direction = r.status === "accepted" ? "Friend" : (r.direction === "incoming" ? "Incoming request" : "Request sent");
          var profileLink = el("a", "@" + r.username, "social-username social-profile-link");
          profileLink.href = "/profile?id=" + encodeURIComponent(r.user_id);
          profileLink.setAttribute("aria-label", "View @" + r.username + "’s profile");
          copy.appendChild(avatar(r.profile, r.username)); copy.appendChild(profileLink); copy.appendChild(document.createTextNode(" · " + direction)); row.appendChild(copy);
          if (r.status === "pending" && r.direction === "incoming") {
            actions.appendChild(button("Accept", function () { rpc("social_respond_friend", { p_request_id: r.request_id, p_accept: true }).then(refreshAll).catch(rpcError); }, "button button-coral social-action"));
            actions.appendChild(button("Decline", function () { rpc("social_respond_friend", { p_request_id: r.request_id, p_accept: false }).then(refreshAll).catch(rpcError); }));
          } else if (r.status === "accepted") actions.appendChild(button("Remove", function () { if (window.confirm("Remove @" + r.username + " as a friend?")) rpc("social_remove_friend", { p_request_id: r.request_id }).then(refreshAll).catch(rpcError); }));
          if (actions.childNodes.length) row.appendChild(actions); friendsBox.appendChild(row);
        }); return rows;
      });
    }
    function loadDrafts(friends) {
      return rpc("social_list_my_drafts", {}).then(function (drafts) {
        drafts = drafts || [];
        var recipientIds = [];
        drafts.forEach(function (draft) { (draft.shared_with || []).forEach(function (person) { recipientIds.push(person.user_id); }); });
        return profilesFor(recipientIds).then(function (recipientProfiles) { drafts.forEach(function (draft) { draft.recipientProfiles = recipientProfiles; }); return drafts; });
      }).then(function (drafts) {
        clear(draftsBox); drafts = drafts || [];
        if (!drafts.length) { draftsBox.appendChild(el("p", "No unpublished drafts to share.", "social-empty")); return; }
        drafts.forEach(function (d) {
          var card = el("article", null, "social-draft"), title = el("strong", d.title || "Untitled draft"), form = el("div", null, "social-share-list");
          card.appendChild(title);
          var accepted = (friends || []).filter(function (f) { return f.status === "accepted"; }), recipients = {}, grantees = d.shared_with || [];
          accepted.forEach(function (f) { recipients[f.user_id] = { user_id: f.user_id, username: f.username, profile: f.profile, canGrant: true }; });
          grantees.forEach(function (f) { recipients[f.user_id] = { user_id: f.user_id, username: f.username, profile: recipients[f.user_id] && recipients[f.user_id].profile || d.recipientProfiles && d.recipientProfiles[f.user_id], canGrant: !!recipients[f.user_id] }; });
          if (!accepted.length && !grantees.length) card.appendChild(el("p", "Accept or add a friend before sharing a draft.", "social-muted"));
          Object.keys(recipients).forEach(function (id) {
            var f = recipients[id], label = el("label"), check = document.createElement("input"); check.type = "checkbox"; check.checked = grantees.some(function (g) { return g.user_id === id; }); check.disabled = !f.canGrant && !check.checked;
            check.addEventListener("change", function () { check.disabled = true; rpc("social_set_draft_share", { p_story_id: d.story_id, p_friend_id: f.user_id, p_share: check.checked }).then(function () { message(check.checked ? "Draft shared with @" + f.username + "." : "Draft access removed."); }).catch(function (e) { check.checked = !check.checked; rpcError(e); }).then(function () { check.disabled = !f.canGrant && !check.checked; }); });
            label.appendChild(check); label.appendChild(avatar(f.profile, f.username)); label.appendChild(document.createTextNode(" @" + f.username + (f.canGrant ? "" : " (not currently a friend)"))); form.appendChild(label);
          });
          if (accepted.length || grantees.length) { card.appendChild(el("div", "Share with accepted friends:", "social-muted")); card.appendChild(form); }
          draftsBox.appendChild(card);
        });
      });
    }
    function loadShared() {
      return rpc("social_list_shared_drafts", {}).then(function (rows) {
        rows = rows || [];
        return profilesFor(rows.map(function (story) { return story.author_id; })).then(function (profiles) { rows.forEach(function (story) { story.profile = profiles[story.author_id] || { display_name: story.author_username }; }); return rows; });
      }).then(function (rows) {
        clear(sharedBox); rows = rows || [];
        if (!rows.length) { sharedBox.appendChild(el("p", "No one has shared a draft with you yet.", "social-empty")); return; }
        rows.forEach(function (story) {
          var card = el("article", null, "social-draft"), details = document.createElement("details"), summary = document.createElement("summary");
          var isR18 = story.age_label === "R18", canViewR18 = hasR18Consent();
          card.appendChild(el("strong", isR18 && !canViewR18 ? "18+ shared draft" : story.title || "Untitled draft"));
          var author = el("a", null, "social-muted social-author"); author.href = "/profile?id=" + encodeURIComponent(story.author_id); author.appendChild(avatar(story.profile, story.author_username)); author.appendChild(document.createTextNode(" Shared by @" + story.author_username)); card.appendChild(author);
          if (isR18 && !canViewR18) {
            card.appendChild(el("p", "This shared draft is marked 18+. Confirm your age before viewing its title or chapters.", "social-muted"));
            var ageLink = el("a", "Confirm age to continue", "button button-coral"); ageLink.href = "/r18-confirm?returnTo=%2Fcommunity"; card.appendChild(ageLink);
          } else {
            if (story.summary) card.appendChild(el("p", story.summary, "social-muted"));
            summary.textContent = "Load and read shared chapters"; details.appendChild(summary);
            details.addEventListener("toggle", function () {
              if (!details.open || details.getAttribute("data-loaded") === "true" || details.getAttribute("aria-busy") === "true") return;
              if (isR18 && !hasR18Consent()) { window.location.href = "/r18-confirm?returnTo=%2Fcommunity"; return; }
              details.setAttribute("aria-busy", "true");
              rpc("social_get_shared_draft_chapters", { p_story_id: story.story_id }).then(function (chapters) {
                chapters = chapters || [];
                if (!chapters.length) details.appendChild(el("p", "This draft has no chapters yet.", "social-muted"));
                chapters.forEach(function (chapter) { var section = el("section"), heading = el("h3", chapter.title || ("Chapter " + chapter.chapter_order)), content = el("div", chapter.content || "", "social-content"); section.appendChild(heading); section.appendChild(content); details.appendChild(section); });
                details.setAttribute("data-loaded", "true");
              }).catch(function (error) { details.appendChild(el("p", error.message || "Could not load this draft.", "social-muted")); }).then(function () { details.removeAttribute("aria-busy"); });
            });
            card.appendChild(details);
          }
          sharedBox.appendChild(card);
        });
      });
    }
    function refreshAll() { return loadFriends().then(function (friends) { return Promise.all([loadDrafts(friends), loadShared()]); }).then(function () { message("Community updated."); }).catch(rpcError); }
    searchForm.addEventListener("submit", function (event) {
      event.preventDefault(); var term = String(searchForm.elements.query.value || "").trim(); if (term.length < 2) { message("Enter at least two username characters.", true); return; }
      clear(resultBox); resultBox.appendChild(el("p", "Searching…", "social-muted"));
      rpc("social_search_users", { p_query: term, p_limit: 20 }).then(function (rows) {
        rows = rows || [];
        return profilesFor(rows.map(function (u) { return u.user_id; })).then(function (profiles) { rows.forEach(function (u) { u.profile = profiles[u.user_id] || { display_name: u.username }; }); return rows; });
      }).then(function (rows) {
        clear(resultBox); rows = rows || [];
        if (!rows.length) { resultBox.appendChild(el("p", "No matching usernames found.", "social-empty")); return; }
        rows.forEach(function (u) {
          var row = el("div", null, "social-row"), name = el("a", "@" + u.username, "social-username social-profile-link"), add;
          name.href = "/profile?id=" + encodeURIComponent(u.user_id);
          name.setAttribute("aria-label", "View @" + u.username + "’s profile");
          row.appendChild(avatar(u.profile, u.username)); row.appendChild(name);
          add = button("Add friend", function () { add.disabled = true; rpc("social_request_friend", { p_username: u.username }).then(function () { message("Friend request sent to @" + u.username + "."); return refreshAll(); }).catch(function (e) { rpcError(e); add.disabled = false; }); });
          row.appendChild(add); resultBox.appendChild(row);
        });
      }).catch(rpcError);
    });
    refreshAll();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
