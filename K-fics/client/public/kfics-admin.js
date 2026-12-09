(function () {
  "use strict";
  var K = window.KFICS, root = document.querySelector("[data-admin-page]");
  if (!K || !root) return;
  var PAGE = 10, LOG_PAGE = 15, me = null, loaded = {};
  function $(s, r) { return (r || root).querySelector(s); }
  function $$(s, r) { return (r || root).querySelectorAll(s); }
  function trim(v) { return String(v || "").replace(/^\s+|\s+$/g, ""); }
  function when(v) { return String(v || "").slice(0, 16).replace("T", " "); }
  function say(msg, kind) { var box = $("[data-admin-notice]"); box.className = msg ? "account-" + (kind || "message") : ""; box.textContent = msg || ""; }
  function clean(term) { return trim(term).replace(/[*,()%\\"']/g, " ").replace(/\s+/g, " "); }
  function rpc(name, args, done) { K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, done); }
  function pager(el, page, hasMore, go) {
    el.innerHTML = '<button type="button" class="button button-outline" data-newer>‹ Newer</button> <span>Page ' + (page + 1) + '</span> <button type="button" class="button button-outline" data-older>Older ›</button>';
    var newer = $("[data-newer]", el), older = $("[data-older]", el);
    newer.disabled = page === 0; older.disabled = !hasMore;
    newer.onclick = function () { go(page - 1); }; older.onclick = function () { go(page + 1); };
  }
  /* two-step delete: first tap arms the button, second tap confirms */
  function armButtons(container, attr, action) {
    var buttons = $$("[" + attr + "]", container), i;
    for (i = 0; i < buttons.length; i++) buttons[i].onclick = function () {
      var b = this, id = b.getAttribute(attr);
      if (b.getAttribute("data-armed") !== "1") {
        b.setAttribute("data-armed", "1"); b.textContent = "Tap again to confirm";
        window.setTimeout(function () { if (b.parentNode) { b.removeAttribute("data-armed"); b.textContent = "Delete"; } }, 6000);
        return;
      }
      b.disabled = true; b.textContent = "Deleting…"; action(id, b);
    };
  }

  /* ---------- sections open/close ---------- */
  function toggles() {
    var buttons = $$("[data-toggle]"), i;
    for (i = 0; i < buttons.length; i++) buttons[i].onclick = function () {
      var name = this.getAttribute("data-toggle"), body = $('[data-body="' + name + '"]'), open = body.style.display === "none";
      body.style.display = open ? "" : "none";
      this.setAttribute("aria-expanded", open ? "true" : "false");
      this.querySelector("span").textContent = open ? "(hide)" : "(show)";
      if (open && !loaded[name]) { loaded[name] = true; sections[name](); }
      if (name === "online") { if (open) startOnline(); else stopOnline(); }
    };
  }

  /* ---------- announcements ---------- */
  function loadAnnouncements() {
    var list = $("[data-announce-list]");
    K.request("/rest/v1/announcements?select=id,title,created_at&order=created_at.desc&limit=10", "GET", null, null, function (error, rows) {
      if (error) { list.textContent = error.message; return; }
      if (!rows.length) { list.innerHTML = "<p>No announcements yet.</p>"; return; }
      var html = "", i;
      for (i = 0; i < rows.length; i++) html += '<div class="admin-row"><strong>' + K.esc(rows[i].title) + '</strong><small>' + when(rows[i].created_at) + ' UTC</small><button type="button" class="button button-outline" data-del-announce="' + rows[i].id + '">Delete</button></div>';
      list.innerHTML = html;
      armButtons(list, "data-del-announce", function (id) {
        rpc("admin_delete_announcement", { p_id: Number(id) }, function (err) { if (err) say(err.message, "error"); else say("Announcement deleted."); loadAnnouncements(); loaded.log && loadLog(0); });
      });
    });
  }
  function announceForm() {
    var form = $("[data-announce-form]");
    form.onsubmit = function (event) {
      event.preventDefault();
      var title = trim(form.elements.title.value), body = trim(form.elements.body.value), link = form.elements.link.value.split("|");
      if (!title || !body) { say("Add a title and a message.", "error"); return; }
      if (link[0] && !K.safePath(link[0])) { say("That button link is not allowed.", "error"); return; }
      var submit = $('button[type="submit"]', form); submit.disabled = true;
      rpc("admin_post_announcement", { p_title: title, p_body: body, p_link_path: link[0] || null, p_link_label: link[1] || null }, function (error) {
        submit.disabled = false;
        if (error) { say(error.message, "error"); return; }
        form.reset(); say("Announcement sent. Readers will see it on their next page load."); loadAnnouncements(); loaded.log && loadLog(0);
      });
    };
  }

  /* ---------- stories ---------- */
  var storyTerm = "";
  function loadStories(page) {
    var list = $("[data-story-list]"), term = clean(storyTerm);
    var path = "/rest/v1/stories?select=id,title,status,genre,updated_at,profiles(display_name)&order=updated_at.desc&limit=" + (PAGE + 1) + "&offset=" + (page * PAGE) + (term ? "&title=ilike." + encodeURIComponent("*" + term + "*") : "");
    list.textContent = "Loading…";
    K.request(path, "GET", null, null, function (error, rows) {
      if (error) { list.textContent = error.message; return; }
      var more = rows.length > PAGE, html = "", i, s, author;
      rows = rows.slice(0, PAGE);
      for (i = 0; i < rows.length; i++) {
        s = rows[i]; author = s.profiles && s.profiles.display_name ? s.profiles.display_name : "unknown";
        html += '<div class="admin-row"><strong>' + K.esc(s.title) + '</strong> <span class="tag">' + K.esc(s.status) + '</span><small>by ' + K.esc(author) + ' · ' + K.esc(s.genre) + ' · ' + when(s.updated_at) + ' UTC</small>' +
          '<a class="button button-quiet" href="/story?id=' + s.id + '">View</a> <button type="button" class="button button-outline" data-del-story="' + s.id + '">Delete</button></div>';
      }
      list.innerHTML = html || "<p>No stories found.</p>";
      armButtons(list, "data-del-story", function (id) {
        rpc("admin_delete_story", { p_story_id: Number(id) }, function (err) { if (err) say(err.message, "error"); else say("Story deleted."); loadStories(page); loaded.log && loadLog(0); });
      });
      pager($("[data-story-pager]"), page, more, loadStories);
    });
  }
  function storySearch() {
    var form = $("[data-story-search]");
    form.onsubmit = function (event) { event.preventDefault(); storyTerm = form.elements.q.value; loadStories(0); };
  }

  /* ---------- admins ---------- */
  function loadAdmins() {
    var list = $("[data-admin-list]");
    K.request("/rest/v1/profiles?select=id,display_name,is_admin,is_owner&or=(is_admin.eq.true,is_owner.eq.true)&order=display_name.asc", "GET", null, null, function (error, rows) {
      if (error) { list.textContent = error.message; return; }
      var html = "", i, p;
      for (i = 0; i < rows.length; i++) {
        p = rows[i];
        html += '<div class="admin-row"><strong>' + K.esc(p.display_name) + '</strong> <span class="tag">' + (p.is_owner ? "owner" : "admin") + '</span>' +
          (me.is_owner && !p.is_owner ? '<button type="button" class="button button-outline" data-del-admin="' + K.esc(p.id) + '">Remove admin</button>' : "") + "</div>";
      }
      list.innerHTML = html || "<p>No admins yet.</p>";
      armAdminButtons(list);
    });
  }
  function armAdminButtons(list) {
    var buttons = $$("[data-del-admin]", list), i;
    for (i = 0; i < buttons.length; i++) buttons[i].onclick = function () {
      var b = this, id = b.getAttribute("data-del-admin");
      if (b.getAttribute("data-armed") !== "1") {
        b.setAttribute("data-armed", "1"); b.textContent = "Tap again to confirm";
        window.setTimeout(function () { if (b.parentNode) { b.removeAttribute("data-armed"); b.textContent = "Remove admin"; } }, 6000);
        return;
      }
      b.disabled = true; b.textContent = "Removing…";
      rpc("admin_set_admin", { p_user: id, p_make_admin: false }, function (err) { if (err) say(err.message, "error"); else say("Admin removed."); loadAdmins(); loaded.log && loadLog(0); });
    };
  }
  function userSearch() {
    var form = $("[data-user-search]"), out = $("[data-user-results]");
    form.onsubmit = function (event) {
      event.preventDefault();
      var term = clean(form.elements.q.value);
      if (term.length < 2) { out.innerHTML = "<p>Enter at least 2 characters.</p>"; return; }
      out.textContent = "Searching…";
      K.request("/rest/v1/profiles?select=id,display_name,is_admin,is_owner&display_name=ilike." + encodeURIComponent("*" + term + "*") + "&order=display_name.asc&limit=10", "GET", null, null, function (error, rows) {
        if (error) { out.textContent = error.message; return; }
        var html = "", i, p;
        for (i = 0; i < rows.length; i++) {
          p = rows[i];
          html += '<div class="admin-row"><strong>' + K.esc(p.display_name) + '</strong>' + (p.is_owner ? ' <span class="tag">owner</span>' : (p.is_admin ? ' <span class="tag">admin</span>' : '<button type="button" class="button button-outline" data-make-admin="' + K.esc(p.id) + '">Make admin</button>')) + "</div>";
        }
        out.innerHTML = html || "<p>No users found.</p>";
        var buttons = $$("[data-make-admin]", out), j;
        for (j = 0; j < buttons.length; j++) buttons[j].onclick = function () {
          var b = this; b.disabled = true; b.textContent = "Saving…";
          rpc("admin_set_admin", { p_user: b.getAttribute("data-make-admin"), p_make_admin: true }, function (err) { if (err) { say(err.message, "error"); b.disabled = false; b.textContent = "Make admin"; return; } say("Admin added."); b.textContent = "Added ✓"; loadAdmins(); loaded.log && loadLog(0); });
        };
      });
    };
  }

  /* ---------- who's online (auto-refreshing while the section is open) ---------- */
  var onlineTimer = null, onlineEvery = 60, EVERY = [15, 30, 60, 120];
  function ago(sec) { return sec < 60 ? "just now" : Math.floor(sec / 60) + " min ago"; }
  function clock() { var d = new Date(), z = function (n) { return (n < 10 ? "0" : "") + n; }; return z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds()); }
  function loadOnline() {
    var list = $("[data-online-list]"), count = $("[data-online-count]");
    rpc("admin_online_users", { p_minutes: 5 }, function (error, rows) {
      if (error) { count.textContent = "Could not load."; list.textContent = /could not find|schema cache/i.test(error.message) ? "Run supabase/presence.sql in Supabase first." : error.message; return; }
      rows = rows || [];
      count.textContent = rows.length + (rows.length === 1 ? " person online" : " people online");
      var html = "", i, p;
      for (i = 0; i < rows.length; i++) {
        p = rows[i];
        html += '<div class="admin-row"><strong>' + K.esc(p.display_name) + '</strong>' + (p.is_owner ? ' <span class="tag">owner</span>' : (p.is_admin ? ' <span class="tag">admin</span>' : "")) + '<small>active ' + ago(Number(p.seconds_ago) || 0) + '</small><a class="button button-quiet" href="/profile?id=' + encodeURIComponent(p.id) + '">Profile</a></div>';
      }
      list.innerHTML = html || "<p>Nobody else is online right now.</p>";
      $("[data-online-updated]").textContent = "Updated " + clock();
    });
  }
  function stopOnline() { if (onlineTimer) { window.clearInterval(onlineTimer); onlineTimer = null; } }
  function startOnline() {
    stopOnline(); loadOnline();
    onlineTimer = window.setInterval(function () { if (window.document.hidden !== true) loadOnline(); }, onlineEvery * 1000);
  }
  function onlineControls() {
    var select = $("[data-online-every]"), saved = 0;
    try { saved = Number(window.localStorage.getItem("kfics.adminOnlineEvery")) || 0; } catch (e) {}
    if (EVERY.indexOf(saved) >= 0) onlineEvery = saved;
    select.value = String(onlineEvery);
    select.onchange = function () {
      var v = Number(select.value); if (EVERY.indexOf(v) < 0) return;
      onlineEvery = v; try { window.localStorage.setItem("kfics.adminOnlineEvery", String(v)); } catch (e) {}
      startOnline();
    };
    $("[data-online-refresh]").onclick = startOnline;
  }

  /* ---------- suggestion box ---------- */
  var suggestFilter = "new", SSTATUS = { "new": "New", reviewed: "Reviewed", planned: "Planned", done: "Done", declined: "Not planned" };
  var SCAT = { feature: "Feature idea", bug: "Broken", stories: "Stories & content", other: "Other" };
  function loadSuggestNew() {
    K.request("/rest/v1/suggestions?select=id&status=eq.new&limit=100", "GET", null, null, function (error, rows) {
      var tag = $("[data-suggest-new]");
      if (error || !rows) return;
      tag.textContent = rows.length ? "(" + (rows.length >= 100 ? "100+" : rows.length) + " new)" : "";
    });
  }
  function loadSuggestions(page) {
    var list = $("[data-suggest-list]");
    list.textContent = "Loading…";
    var path = "/rest/v1/suggestions?select=id,author_name,category,message,status,created_at&order=created_at.desc&limit=" + (PAGE + 1) + "&offset=" + (page * PAGE) + (suggestFilter !== "all" ? "&status=eq." + suggestFilter : "");
    K.request(path, "GET", null, null, function (error, rows) {
      if (error) { list.textContent = /does not exist|schema cache|could not find/i.test(error.message) ? "Run supabase/suggestions.sql in Supabase first." : error.message; $("[data-suggest-pager]").innerHTML = ""; return; }
      var more = rows.length > PAGE, html = "", i, r, k, opts;
      rows = rows.slice(0, PAGE);
      for (i = 0; i < rows.length; i++) {
        r = rows[i]; opts = "";
        for (k in SSTATUS) if (SSTATUS.hasOwnProperty(k)) opts += '<option value="' + k + '"' + (k === r.status ? " selected" : "") + ">" + SSTATUS[k] + "</option>";
        html += '<div class="admin-row"><span class="tag">' + K.esc(SSTATUS[r.status] || r.status) + '</span> <strong>' + K.esc(SCAT[r.category] || r.category) + '</strong><small>from ' + K.esc(r.author_name) + ' · ' + when(r.created_at) + ' UTC</small>' +
          '<div class="suggest-msg">' + K.esc(r.message) + '</div>' +
          '<select data-suggest-status="' + r.id + '" aria-label="Status">' + opts + '</select><button type="button" class="button button-outline" data-save-suggest="' + r.id + '">Save status</button> ' +
          '<button type="button" class="button button-outline" data-del-suggest="' + r.id + '">Delete</button></div>';
      }
      list.innerHTML = html || "<p>Nothing here.</p>";
      var saves = $$("[data-save-suggest]", list), j;
      for (j = 0; j < saves.length; j++) saves[j].onclick = function () {
        var id = this.getAttribute("data-save-suggest"), status = $('[data-suggest-status="' + id + '"]', list).value, b = this;
        b.disabled = true;
        rpc("admin_set_suggestion_status", { p_id: Number(id), p_status: status }, function (err) {
          if (err) say(err.message, "error"); else say("Suggestion #" + id + " marked as " + SSTATUS[status] + ".");
          loadSuggestions(page); loadSuggestNew(); loaded.log && loadLog(0);
        });
      };
      armButtons(list, "data-del-suggest", function (id) {
        rpc("admin_delete_suggestion", { p_id: Number(id) }, function (err) { if (err) say(err.message, "error"); else say("Suggestion deleted."); loadSuggestions(page); loadSuggestNew(); loaded.log && loadLog(0); });
      });
      pager($("[data-suggest-pager]"), page, more, loadSuggestions);
    });
  }
  function suggestControls() {
    var select = $("[data-suggest-filter]");
    select.onchange = function () { suggestFilter = select.value; loadSuggestions(0); };
  }

  /* ---------- all accounts + IP addresses ---------- */
  var accountsTerm = "";
  function ip(v) { return v ? '<code>' + K.esc(v) + '</code>' : "—"; }
  function loadAccounts(page) {
    var list = $("[data-accounts-list]");
    list.textContent = "Loading…";
    rpc("admin_list_users", { p_search: clean(accountsTerm) || null, p_limit: PAGE + 1, p_offset: page * PAGE }, function (error, rows) {
      if (error) { list.textContent = /could not find|schema cache/i.test(error.message) ? "Run supabase/accounts.sql in Supabase first." : error.message; $("[data-accounts-pager]").innerHTML = ""; return; }
      rows = rows || [];
      var more = rows.length > PAGE, html = "", i, u, n;
      rows = rows.slice(0, PAGE);
      for (i = 0; i < rows.length; i++) {
        u = rows[i]; n = Number(u.story_count) || 0;
        html += '<div class="admin-row"><strong>' + K.esc(u.display_name) + '</strong>' + (u.is_owner ? ' <span class="tag">owner</span>' : (u.is_admin ? ' <span class="tag">admin</span>' : "")) +
          '<small>Joined ' + day(u.created_at) + ' · last active ' + (u.last_active ? when(u.last_active) + ' UTC' : 'never') + ' · ' + n + (n === 1 ? ' story' : ' stories') + '</small>' +
          '<div>Last seen IP: ' + ip(u.last_ip) + (u.last_ip && u.last_ip_seen ? ' <small>(' + when(u.last_ip_seen) + ' UTC)</small>' : '') + '</div>' +
          '<div>Sign-in IP: ' + ip(u.signin_ip) + '</div>' +
          '<a class="button button-quiet" href="/profile?id=' + encodeURIComponent(u.id) + '">Profile</a></div>';
      }
      list.innerHTML = html || "<p>No accounts found.</p>";
      pager($("[data-accounts-pager]"), page, more, loadAccounts);
      loaded.log && page === 0 && loadLog(0);
    });
  }
  function accountsSearch() {
    var form = $("[data-accounts-search]");
    form.onsubmit = function (event) { event.preventDefault(); accountsTerm = form.elements.q.value; loadAccounts(0); };
  }

  /* ---------- inactive accounts (14+ days) ---------- */
  var inactiveEmpty = false;
  function day(v) { return String(v || "").slice(0, 10); }
  function loadTracking() {
    var note = $("[data-inactive-note]");
    rpc("admin_activity_tracking_since", {}, function (error, since) {
      if (error) { note.textContent = /could not find|schema cache/i.test(error.message) ? "Run supabase/inactive.sql in Supabase first." : error.message; return; }
      if (!since) { note.textContent = "Activity tracking hasn’t started yet. It begins the next time a signed-in member opens the site, and no one can be listed until it has run for 14 days."; return; }
      var from = new Date(new Date(since).getTime() + 14 * 86400000).toISOString();
      note.textContent = "Activity tracking began on " + day(since) + ". To protect people who read on a saved login, accounts can’t be listed before " + day(from) + " (14 days after that).";
    });
  }
  function loadInactive(page) {
    var list = $("[data-inactive-list]");
    list.textContent = "Loading…";
    rpc("admin_inactive_users", { p_days: 14, p_empty_only: inactiveEmpty, p_limit: PAGE + 1, p_offset: page * PAGE }, function (error, rows) {
      if (error) { list.textContent = /could not find|schema cache/i.test(error.message) ? "Run supabase/inactive.sql in Supabase first." : error.message; $("[data-inactive-pager]").innerHTML = ""; return; }
      rows = rows || [];
      var more = rows.length > PAGE, html = "", i, u, n;
      rows = rows.slice(0, PAGE);
      for (i = 0; i < rows.length; i++) {
        u = rows[i]; n = Number(u.story_count) || 0;
        html += '<div class="admin-row"><strong>' + K.esc(u.display_name) + '</strong><small>Last active ' + (Number(u.days_inactive) || 0) + ' days ago (' + day(u.last_active) + ') · joined ' + day(u.created_at) + '</small>' +
          '<div>' + n + (n === 1 ? " story" : " stories") + (n ? " (" + (Number(u.published_count) || 0) + " published)" : "") + '</div>' +
          '<a class="button button-quiet" href="/profile?id=' + encodeURIComponent(u.id) + '">Profile</a> <button type="button" class="button button-outline" data-del-user="' + K.esc(u.id) + '" data-name="' + K.esc(u.display_name) + '" data-stories="' + n + '">Delete account</button></div>';
      }
      list.innerHTML = html || "<p>No inactive accounts to show.</p>";
      armUserButtons(list, page);
      pager($("[data-inactive-pager]"), page, more, loadInactive);
    });
  }
  function armUserButtons(list, page) {
    var buttons = $$("[data-del-user]", list), i;
    for (i = 0; i < buttons.length; i++) buttons[i].onclick = function () {
      var b = this, id = b.getAttribute("data-del-user"), name = b.getAttribute("data-name"), n = Number(b.getAttribute("data-stories")) || 0;
      if (b.getAttribute("data-armed") !== "1") {
        b.setAttribute("data-armed", "1"); b.textContent = n ? "Tap again: delete account + " + n + (n === 1 ? " story" : " stories") : "Tap again to delete account";
        window.setTimeout(function () { if (b.parentNode) { b.removeAttribute("data-armed"); b.textContent = "Delete account"; } }, 8000);
        return;
      }
      b.disabled = true; b.textContent = "Deleting…";
      rpc("admin_delete_inactive_user", { p_user: id }, function (err) {
        if (err) say(err.message, "error"); else say("Deleted the account “" + name + "”.");
        loadInactive(page); loaded.log && loadLog(0);
      });
    };
  }
  function inactiveControls() {
    $("[data-inactive-empty]").onclick = function () { inactiveEmpty = this.checked; loadInactive(0); };
    $("[data-inactive-refresh]").onclick = function () { loadTracking(); loadInactive(0); };
  }

  /* ---------- log ---------- */
  function loadLog(page) {
    var list = $("[data-log-list]");
    K.request("/rest/v1/admin_log?select=actor_name,action,detail,created_at&order=created_at.desc&limit=" + (LOG_PAGE + 1) + "&offset=" + (page * LOG_PAGE), "GET", null, null, function (error, rows) {
      if (error) { list.textContent = error.message; return; }
      var more = rows.length > LOG_PAGE, html = "", i;
      rows = rows.slice(0, LOG_PAGE);
      for (i = 0; i < rows.length; i++) html += '<div class="admin-row"><strong>' + K.esc(rows[i].actor_name) + '</strong><small>' + when(rows[i].created_at) + ' UTC</small><div>' + K.esc(rows[i].detail) + "</div></div>";
      list.innerHTML = html || "<p>No actions logged yet.</p>";
      pager($("[data-log-pager]"), page, more, loadLog);
    });
  }

  var sections = {
    announce: function () { announceForm(); loadAnnouncements(); },
    stories: function () { storySearch(); loadStories(0); },
    admins: function () { userSearch(); loadAdmins(); },
    online: function () { onlineControls(); },
    suggestions: function () { suggestControls(); loadSuggestions(0); },
    accounts: function () { accountsSearch(); loadAccounts(0); },
    inactive: function () { inactiveControls(); loadTracking(); loadInactive(0); },
    log: function () { loadLog(0); }
  };

  /* ---------- gate (the database enforces this too) ---------- */
  var status = $("[data-admin-status]");
  if (!K.configured()) { status.textContent = "The admin panel is unavailable right now."; return; }
  if (!K.getSession()) { status.innerHTML = 'Sign in with a staff account to continue. <a href="/account">Sign in →</a>'; return; }
  K.myProfile(function (error, profile) {
    if (error || !profile) { status.textContent = error ? error.message : "Your profile could not be loaded."; return; }
    if (!(profile.is_admin || profile.is_owner)) { status.textContent = "This page is for admins only."; return; }
    me = profile;
    status.textContent = "Signed in as " + profile.display_name + " (" + (profile.is_owner ? "owner" : "admin") + ").";
    $("[data-admins-note]").textContent = profile.is_owner ? "As owner you can add and remove admins." : "Only the owner can add or remove admins.";
    if (profile.is_owner) $("[data-owner-tools]").style.display = "";
    $("[data-admin-panels]").style.display = "";
    toggles();
    loadSuggestNew();
  });
}());
