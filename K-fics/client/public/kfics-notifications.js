/* Notifications and real book statistics: ES5, XHR callbacks, ordinary document flow. */
(function (window, document) {
  "use strict";
  var K = window.KFICS, page = document.querySelector("[data-notifications-page]"), pageSize = 50;
  if (!K || !K.request) return;
  function rpc(name, args, done) { K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, done); }
  function signedIn() { var session = K.getSession(); return !!(session && session.user && session.user.id); }
  function node(tag, className, text) { var value = document.createElement(tag); value.className = className || ""; if (text != null) value.textContent = text; return value; }
  function count(value) { var text = String(value == null ? "" : value); return /^\d+$/.test(text) ? text : null; }
  function setText(value, text) { if (value && value.textContent !== text) value.textContent = text; }
  function refreshStats(storyId) {
    var nodes = document.querySelectorAll("[data-book-stat-id]"), ids = [], seen = {}, i, id;
    for (i = 0; i < nodes.length; i++) {
      id = nodes[i].getAttribute("data-book-stat-id");
      if (!/^\d+$/.test(id) || (storyId != null && String(storyId) !== id) || seen[id]) continue;
      seen[id] = true; ids.push(Number(id));
    }
    function batch(offset) {
      var selected = ids.slice(offset, offset + 100);
      if (!selected.length) return;
      rpc("kfics_story_stats", { p_story_ids: selected }, function (error, rows) {
        var values = {}, j, row, read, comments;
        if (!error) for (j = 0; rows && j < rows.length; j++) {
          row = rows[j]; read = count(row.read_count); comments = count(row.comment_count);
          if (read !== null && comments !== null) values[String(row.story_id)] = read + (read === "1" ? " read" : " reads") + " · " + comments + (comments === "1" ? " comment" : " comments");
        }
        for (j = 0; j < nodes.length; j++) {
          id = nodes[j].getAttribute("data-book-stat-id");
          if (selected.indexOf(Number(id)) < 0) continue;
          setText(nodes[j], values[id] || "Counts unavailable");
          nodes[j].title = "Reads count unique accounts or anonymous browsers that opened a chapter since tracking began. Your own book reads are excluded. Comments include replies.";
        }
        batch(offset + 100);
      });
    }
    batch(0);
  }
  window.KficsSocial = { refreshStats: refreshStats };
  var badgeBusy = false;
  function refreshBadge() {
    if (!signedIn() || badgeBusy) return;
    badgeBusy = true;
    rpc("kfics_notification_count", {}, function (error, result) {
      badgeBusy = false;
      var links = document.querySelectorAll("[data-notification-link]"), value = error ? null : count(result), i;
      for (i = 0; i < links.length; i++) {
        setText(links[i], value === null ? "Notifications" : "Notifications (" + value + ")");
        links[i].setAttribute("aria-label", value === null ? "Notifications; unread count unavailable" : "Notifications, " + value + " unread");
      }
      if (page) setText(page.querySelector("[data-notifications-count]"), value === null ? "Unread count unavailable" : value + " unread");
    });
  }
  if (signedIn()) {
    var actions = document.querySelector(".top-actions");
    if (actions && !actions.querySelector("[data-notification-link]")) {
      var badge = node("a", "button button-quiet", "Notifications"); badge.href = "/notifications";
      badge.setAttribute("data-notification-link", ""); actions.insertBefore(badge, actions.firstChild);
    }
  }
  var list, status, more, refresh, markAll, rows = [], offset = 0, busy = false;
  function updateButtons() {
    if (more) more.disabled = busy;
    if (refresh) refresh.disabled = busy;
    if (markAll) markAll.disabled = busy || !signedIn();
  }
  function render() {
    if (!list) return;
    while (list.firstChild) list.removeChild(list.firstChild);
    if (!rows.length) { list.appendChild(node("p", "", "No notifications yet. New comments on your books will appear here.")); return; }
    for (var i = 0; i < rows.length; i++) (function (row) {
      var article = node("article", "kfics-notification" + (row.read_at ? "" : " unread"));
      var heading = node("strong", "", (row.actor_name || "K-fics reader") + (row.kind === "reply" ? " replied to your comment" : " commented on your book"));
      article.appendChild(heading);
      article.appendChild(node("p", "", row.story_title || "Book"));
      article.appendChild(node("p", "kfics-notification-body", row.body || ""));
      var date = new Date(row.created_at), time = node("time", "", isNaN(date.getTime()) ? "" : date.toLocaleString());
      time.setAttribute("datetime", row.created_at || ""); article.appendChild(time);
      var controls = node("div", "kfics-notification-actions");
      var link = node("a", "button button-outline", "Open comment");
      link.href = "/story?id=" + encodeURIComponent(row.story_id) + "#comment-" + encodeURIComponent(row.comment_id); controls.appendChild(link);
      if (!row.read_at) {
        var mark = node("button", "button button-outline", "Mark read"); mark.type = "button";
        mark.onclick = function () {
          mark.disabled = true;
          rpc("kfics_mark_notifications_read", { p_ids: [row.id] }, function (error) {
            if (error) { mark.disabled = false; setText(status, error.message); return; }
            row.read_at = new Date().toISOString(); render(); refreshBadge(); setText(status, "Notification marked read.");
          });
        };
        controls.appendChild(mark);
      } else controls.appendChild(node("span", "kfics-notification-read", "Read"));
      article.appendChild(controls); list.appendChild(article);
    }(rows[i]));
  }
  function load(reset) {
    if (!page || !signedIn() || busy) return;
    busy = true; updateButtons(); setText(status, "Loading notifications…");
    var start = reset ? 0 : offset;
    rpc("kfics_list_notifications", { p_limit: pageSize, p_offset: start }, function (error, result) {
      busy = false; updateButtons();
      if (error) { setText(status, "Could not load notifications: " + error.message); return; }
      result = result || [];
      if (reset) rows = result; else rows = rows.concat(result);
      offset = start + result.length; more.style.display = result.length === pageSize ? "inline-block" : "none";
      render(); setText(status, rows.length ? rows.length + " notifications shown." : "You are up to date."); refreshBadge();
    });
  }
  function refreshNotifications() { refreshBadge(); if (page && !busy) load(true); }
  window.KficsNotifications = { refresh: refreshNotifications };
  if (page) {
    list = page.querySelector("[data-notifications-list]"); status = page.querySelector("[data-notifications-status]");
    more = page.querySelector("[data-notifications-more]"); refresh = page.querySelector("[data-notifications-refresh]"); markAll = page.querySelector("[data-notifications-mark-all]");
    if (!signedIn()) {
      setText(status, "Sign in to see comments on your books and replies to your comments.");
      var signIn = node("a", "button button-outline", "Sign in"); signIn.href = "/account"; list.appendChild(signIn);
      more.style.display = "none"; refresh.style.display = "none"; markAll.style.display = "none";
    } else {
      more.onclick = function () { load(false); }; refresh.onclick = function () { load(true); };
      markAll.onclick = function () {
        if (busy) return;
        busy = true; updateButtons(); setText(status, "Marking notifications read…");
        rpc("kfics_mark_notifications_read", { p_ids: null }, function (error) {
          busy = false; updateButtons();
          if (error) { setText(status, error.message); return; }
          for (var i = 0; i < rows.length; i++) rows[i].read_at = new Date().toISOString();
          render(); refreshBadge(); setText(status, "All notifications marked read.");
        });
      };
      load(true);
    }
  }
  refreshStats(); refreshBadge();
}(window, document));
