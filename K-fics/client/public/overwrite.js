(function () {
  "use strict";
  var K = window.KFICS;
  var loading = document.querySelector("[data-overwrite-loading]");
  var denied = document.querySelector("[data-overwrite-denied]");
  var app = document.querySelector("[data-overwrite-app]");
  var notice = document.querySelector("[data-overwrite-notice]");
  var commentBox = document.querySelector("[data-overwrite-comments]");
  var storyBox = document.querySelector("[data-overwrite-stories]");
  var profileBox = document.querySelector("[data-overwrite-profiles]");
  var announcementBox = document.querySelector("[data-overwrite-announcements]");
  var storyOffset = 0, commentOffset = 0, storyQuery = "", commentQuery = "", batchSize = 20;

  function rowData(value) { return Object.prototype.toString.call(value) === "[object Array]" ? (value[0] || {}) : (value || {}); }
  function announce(message, kind) {
    if (!notice) return;
    notice.textContent = message || "";
    notice.className = "overwrite-notice" + (kind ? " " + kind : "");
  }
  function rpc(name, args, done) {
    if (!K || !K.request) { if (done) done(new Error("K-fics is not ready. Reload this page.")); return; }
    K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, function (error, body) { if (done) done(error, body); });
  }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }
  function actionButton(label, className, handler) {
    var button = element("button", className || "button button-outline button-small", label);
    button.type = "button";
    button.onclick = handler;
    return button;
  }
  function setBusy(button, busy, idleText) { if (!button) return; if (!button.getAttribute("data-idle-text")) button.setAttribute("data-idle-text", idleText || button.textContent); button.disabled = !!busy; button.textContent = busy ? "Working…" : button.getAttribute("data-idle-text"); }
  function confirmAction(message, confirmLabel, action) {
    var backdrop = element("div", "overwrite-confirm-backdrop");
    var panel = element("section", "overwrite-confirm-panel");
    panel.setAttribute("role", "alertdialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Confirm action");
    panel.appendChild(element("p", "", message));
    var buttons = element("div", "overwrite-confirm-actions");
    var cancel = actionButton("Cancel", "button button-outline", function () {
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    });
    var proceed = actionButton(confirmLabel || "Continue", "button button-coral", function () {
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      action();
    });
    buttons.appendChild(cancel); buttons.appendChild(proceed); panel.appendChild(buttons); backdrop.appendChild(panel);
    document.body.appendChild(backdrop);
    cancel.focus();
  }

  function commentCard(row) {
    var card = element("article", "overwrite-result-card");
    var heading = element("div", "overwrite-result-heading");
    heading.appendChild(element("strong", "", row.story_title || ("Book #" + row.story_id)));
    heading.appendChild(element("small", "", (row.username || "Reader") + " · comment #" + row.id));
    card.appendChild(heading);
    var field = element("textarea", "overwrite-comment-body");
    field.rows = 3; field.maxLength = 2000; field.value = row.body || "";
    card.appendChild(field);
    var actions = element("div", "overwrite-result-actions");
    var save = actionButton("Save edit", "button button-coral button-small", function () {
      if (!field.value.trim()) { announce("A comment cannot be empty.", "error"); return; }
      setBusy(save, true, "Save edit");
      rpc("kfics_overwrite_edit_comment", { p_comment_id: row.id, p_body: field.value }, function (error) {
        setBusy(save, false);
        announce(error ? error.message : "Comment updated for everyone.", error ? "error" : "success");
        if (!error) loadComments(false);
      });
    });
    var remove = actionButton("Delete comment", "button button-outline button-small danger-button", function () {
      confirmAction("Delete this comment for everyone? This cannot be undone.", "Delete comment", function () {
        setBusy(remove, true, "Delete comment");
        rpc("kfics_overwrite_delete_comment", { p_comment_id: row.id }, function (error) {
          announce(error ? error.message : "Comment deleted.", error ? "error" : "success");
          if (!error) loadComments(false); else setBusy(remove, false);
        });
      });
    });
    actions.appendChild(save); actions.appendChild(remove); card.appendChild(actions);
    return card;
  }
  function loadComments(reset) {
    if (reset) { commentOffset = 0; clear(commentBox); }
    rpc("kfics_overwrite_list_comments", { p_search: commentQuery, p_limit: batchSize, p_offset: commentOffset }, function (error, rows) {
      if (error) { announce(error.message, "error"); return; }
      rows = rows || [];
      if (!rows.length && commentOffset === 0) commentBox.appendChild(element("p", "overwrite-empty", "No matching public comments."));
      for (var i = 0; i < rows.length; i++) commentBox.appendChild(commentCard(rows[i]));
      commentOffset += rows.length;
      var more = document.querySelector("[data-more-comments]");
      if (more) more.hidden = rows.length < batchSize;
    });
  }

  function storyCard(row) {
    var card = element("article", "overwrite-result-card");
    var heading = element("div", "overwrite-result-heading");
    heading.appendChild(element("strong", "", row.title || ("Book #" + row.id)));
    heading.appendChild(element("small", "", "Story #" + row.id + (row.username ? " · by " + row.username : "")));
    card.appendChild(heading);
    var title = element("input", "overwrite-story-title"); title.type = "text"; title.maxLength = 160; title.value = row.title || ""; title.setAttribute("aria-label", "Story title");
    var summary = element("textarea", "overwrite-story-summary"); summary.rows = 3; summary.maxLength = 3000; summary.value = row.summary || ""; summary.setAttribute("aria-label", "Story summary");
    var genre = element("input", "overwrite-story-genre"); genre.type = "text"; genre.maxLength = 48; genre.value = row.genre || "Other"; genre.setAttribute("aria-label", "Story genre");
    card.appendChild(element("label", "field-label", "TITLE")); card.lastChild.appendChild(title);
    card.appendChild(element("label", "field-label", "SUMMARY")); card.lastChild.appendChild(summary);
    card.appendChild(element("label", "field-label", "GENRE")); card.lastChild.appendChild(genre);
    var actions = element("div", "overwrite-result-actions");
    var save = actionButton("Save story details", "button button-coral button-small", function () {
      if (!title.value.trim()) { announce("A story needs a title.", "error"); return; }
      setBusy(save, true, "Save story details");
      rpc("kfics_overwrite_update_story", { p_story_id: row.id, p_title: title.value, p_summary: summary.value, p_genre: genre.value }, function (error) {
        setBusy(save, false); announce(error ? error.message : "Public story details updated.", error ? "error" : "success");
        if (!error) { row.title = title.value; row.summary = summary.value; row.genre = genre.value; }
      });
    });
    var hide = actionButton("Hide from public", "button button-outline button-small", function () {
      confirmAction("Hide this published story from everyone? The author may publish it again.", "Hide story", function () {
        setBusy(hide, true, "Hide from public");
        rpc("kfics_overwrite_hide_story", { p_story_id: row.id }, function (error) {
          announce(error ? error.message : "Story hidden from the public shelf.", error ? "error" : "success");
          if (!error && card.parentNode) card.parentNode.removeChild(card); else setBusy(hide, false);
        });
      });
    });
    actions.appendChild(save); actions.appendChild(hide); card.appendChild(actions);
    return card;
  }
  function loadStories(reset) {
    if (reset) { storyOffset = 0; clear(storyBox); }
    rpc("kfics_overwrite_list_stories", { p_query: storyQuery, p_limit: batchSize, p_offset: storyOffset }, function (error, rows) {
      if (error) { announce(error.message, "error"); return; }
      rows = rows || [];
      if (!rows.length && storyOffset === 0) storyBox.appendChild(element("p", "overwrite-empty", "No matching public books."));
      for (var i = 0; i < rows.length; i++) storyBox.appendChild(storyCard(rows[i]));
      storyOffset += rows.length;
      var more = document.querySelector("[data-more-stories]");
      if (more) more.hidden = rows.length < batchSize;
    });
  }

  function profileCard(row) {
    var card = element("article", "overwrite-result-card overwrite-profile-result");
    var heading = element("div", "overwrite-result-heading");
    heading.appendChild(element("strong", "", row.display_name || row.username || "K-fics reader"));
    heading.appendChild(element("small", "", row.username ? "@" + row.username : "Public profile"));
    card.appendChild(heading);
    var reset = actionButton("Reset profile picture", "button button-outline button-small", function () {
      confirmAction("Reset this profile picture for everyone? The account can set a new one later.", "Reset picture", function () {
        setBusy(reset, true, "Reset profile picture");
        rpc("kfics_overwrite_reset_avatar", { p_user_id: row.id }, function (error) {
          announce(error ? error.message : "Profile picture reset to the default.", error ? "error" : "success");
          setBusy(reset, false);
        });
      });
    });
    card.appendChild(reset);
    return card;
  }
  function searchProfiles(query) {
    clear(profileBox);
    rpc("kfics_overwrite_search_profiles", { p_query: query, p_limit: 20 }, function (error, rows) {
      if (error) { announce(error.message, "error"); return; }
      rows = rows || [];
      if (!rows.length) profileBox.appendChild(element("p", "overwrite-empty", "No eligible public profile matched that username."));
      for (var i = 0; i < rows.length; i++) profileBox.appendChild(profileCard(rows[i]));
    });
  }

  function xpLevel(value) { return Math.floor(Math.max(0, Number(value) || 0) / 100) + 1; }
  function validXpDelta(value, negative) {
    var digits = String(value || "").replace(/^0+/, "") || "0";
    var max = negative ? "9223372036854775808" : "9223372036854775807";
    return /^[0-9]+$/.test(String(value || "")) && digits !== "0" && (digits.length < max.length || (digits.length === max.length && digits <= max));
  }
  function xpCard(row) {
    var card = element("article", "overwrite-result-card overwrite-profile-result");
    var heading = element("div", "overwrite-result-heading");
    heading.appendChild(element("strong", "", row.display_name || row.username || "K-fics reader"));
    heading.appendChild(element("small", "", (row.username ? "@" + row.username + " · " : "") + "Level " + xpLevel(row.xp) + " · " + row.xp + " XP"));
    card.appendChild(heading);
    var amount = element("input", "overwrite-xp-amount"); amount.type = "text"; amount.inputMode = "numeric"; amount.pattern = "[0-9]+"; amount.value = "10"; amount.setAttribute("aria-label", "XP adjustment amount");
    card.appendChild(element("label", "field-label", "XP AMOUNT")); card.lastChild.appendChild(amount);
    var actions = element("div", "overwrite-result-actions");
    function adjust(button, delta) {
      var value = String(amount.value || "").replace(/^\s+|\s+$/g, "");
      if (!validXpDelta(value, delta < 0)) { announce("Enter a nonzero whole-number adjustment supported by the database.", "error"); return; }
      var signed = delta < 0 ? "-" + value : value, verb = delta > 0 ? "grant" : "remove";
      confirmAction((verb === "grant" ? "Grant " : "Remove ") + value + " XP " + (verb === "grant" ? "to " : "from ") + (row.display_name || "this account") + "?", verb === "grant" ? "Grant XP" : "Remove XP", function () {
        setBusy(button, true, verb === "grant" ? "Grant XP" : "Remove XP");
        rpc("kfics_overwrite_adjust_xp", { p_user_id: row.id, p_delta: signed }, function (error, newXp) {
          setBusy(button, false);
          if (error) { announce(error.message, "error"); return; }
          row.xp = String(newXp || "0");
          heading.lastChild.textContent = (row.username ? "@" + row.username + " · " : "") + "Level " + xpLevel(row.xp) + " · " + row.xp + " XP";
          announce((signed > 0 ? "Granted " : "Removed ") + value + " XP for " + (row.display_name || "the account") + ".", "success");
        });
      });
    }
    actions.appendChild(actionButton("Grant XP", "button button-coral button-small", function () { adjust(this, 1); }));
    actions.appendChild(actionButton("Remove XP", "button button-outline button-small danger-button", function () { adjust(this, -1); }));
    card.appendChild(actions);
    return card;
  }
  function searchXpProfiles(query) {
    var out = document.querySelector("[data-overwrite-xp-results]");
    clear(out); out.appendChild(element("p", "overwrite-empty", "Searching…"));
    rpc("kfics_overwrite_search_xp_profiles", { p_query: query, p_limit: 20 }, function (error, rows) {
      clear(out);
      if (error) { out.appendChild(element("p", "overwrite-empty", /could not find|schema cache/i.test(error.message) ? "XP tools are not installed. Apply supabase/xp.sql." : error.message)); return; }
      rows = rows || [];
      if (!rows.length) out.appendChild(element("p", "overwrite-empty", "No eligible account matched that username."));
      for (var i = 0; i < rows.length; i++) out.appendChild(xpCard(rows[i]));
    });
  }

  function loadAnnouncements() {
    K.request("/rest/v1/announcements?select=id,title,body,created_at&order=created_at.desc&limit=10", "GET", null, null, function (error, rows) {
      clear(announcementBox);
      if (error || !rows || !rows.length) return;
      for (var i = 0; i < rows.length; i++) {
        (function (row) {
          var card = element("article", "overwrite-result-card");
          card.appendChild(element("strong", "", row.title));
          card.appendChild(element("p", "", row.body));
          var remove = actionButton("Remove announcement", "button button-outline button-small danger-button", function () {
            confirmAction("Remove this announcement for everyone?", "Remove announcement", function () {
              setBusy(remove, true, "Remove announcement");
              rpc("kfics_overwrite_delete_announcement", { p_id: row.id }, function (deleteError) {
                announce(deleteError ? deleteError.message : "Announcement removed.", deleteError ? "error" : "success");
                if (!deleteError) loadAnnouncements(); else setBusy(remove, false);
              });
            });
          });
          card.appendChild(remove); announcementBox.appendChild(card);
        }(rows[i]));
      }
    });
  }

  function connectForms() {
    var storyForm = document.querySelector("[data-story-search-form]");
    var commentForm = document.querySelector("[data-comment-search-form]");
    var profileForm = document.querySelector("[data-profile-search-form]");
    var xpForm = document.querySelector("[data-overwrite-xp-search-form]");
    var announcementForm = document.querySelector("[data-announcement-form]");
    if (storyForm) storyForm.onsubmit = function (event) { event.preventDefault(); storyQuery = storyForm.elements.q.value; loadStories(true); };
    if (commentForm) commentForm.onsubmit = function (event) { event.preventDefault(); commentQuery = commentForm.elements.q.value; loadComments(true); };
    if (profileForm) profileForm.onsubmit = function (event) { event.preventDefault(); searchProfiles(profileForm.elements.q.value); };
    if (xpForm) xpForm.onsubmit = function (event) {
      event.preventDefault();
      var term = String(xpForm.elements.q.value || "").replace(/^\s+|\s+$/g, "");
      if (term.length < 2) { announce("Enter at least 2 characters.", "error"); return; }
      searchXpProfiles(term);
    };
    if (announcementForm) announcementForm.onsubmit = function (event) {
      event.preventDefault();
      var values = { p_title: announcementForm.elements.title.value, p_body: announcementForm.elements.body.value, p_link_path: announcementForm.elements.link_path.value || null, p_link_label: announcementForm.elements.link_label.value || null };
      rpc("kfics_overwrite_post_announcement", values, function (error) {
        announce(error ? error.message : "Announcement posted for everyone.", error ? "error" : "success");
        if (!error) { announcementForm.reset(); loadAnnouncements(); }
      });
    };
    var moreComments = document.querySelector("[data-more-comments]");
    var moreStories = document.querySelector("[data-more-stories]");
    if (moreComments) moreComments.onclick = function () { loadComments(false); };
    if (moreStories) moreStories.onclick = function () { loadStories(false); };
    var revoke = document.querySelector("[data-revoke-overwrite]");
    if (revoke) revoke.onclick = function () {
      confirmAction("Revoke the active Overwrite holder’s powers? This is permanent and will not choose a replacement.", "Revoke powers", function () {
        setBusy(revoke, true, "Revoke Overwrite powers");
        rpc("kfics_creator_revoke_overwrite", {}, function (error) {
          if (error) { setBusy(revoke, false); announce(error.message, "error"); return; }
          announce("Overwrite powers revoked. No replacement was selected.", "success");
          window.setTimeout(function () { window.location.replace("/"); }, 1200);
        });
      });
    };
  }

  if (loading) loading.hidden = false;
  if (denied) denied.hidden = true;
  if (app) app.hidden = true;
  if (!K || !K.getSession || !K.getSession()) {
    if (loading) loading.hidden = true;
    if (denied) denied.hidden = false;
    return;
  }
  rpc("kfics_overwrite_status", {}, function (error, result) {
    if (loading) loading.hidden = true;
    var role = rowData(result);
    if (error || !role.can_open_editor) {
      if (app) app.hidden = true;
      if (denied) denied.hidden = false;
      return;
    }
    if (denied) denied.hidden = true;
    if (app) app.hidden = false;
    var creatorPanel = document.querySelector("[data-creator-panel]");
    if (creatorPanel) creatorPanel.hidden = role.is_creator !== true;
    connectForms();
    loadStories(true); loadComments(true); loadAnnouncements();
  });
}());
