(function (window, document) {
  "use strict";
  var list = document.querySelector("[data-comments-list]"), more = document.querySelector("[data-comments-more]"), status = document.querySelector("[data-comments-status]"), offset = 0, loading = false, hasMore = true;
  if (!list) return;
  if (!window.KficsBookTools || typeof window.KficsBookTools.listRecentComments !== "function") {
    list.innerHTML = "<p>Comments are unavailable right now. Please try again.</p>";
    var missingStatus = document.querySelector("[data-comments-status]");
    if (missingStatus) missingStatus.textContent = "The comments service could not be loaded.";
    return;
  }

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c];
    });
  }
  function storyFor(row) { return row && (Array.isArray(row.stories) ? row.stories[0] : row.stories) || {}; }
  function profileFor(row) { return row && (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) || {}; }
  function dateLabel(value) {
    var date = new Date(value);
    return isNaN(date.getTime()) ? String(value || "") : date.toLocaleString();
  }
  function render(rows, append) {
    var html = "", i, row, story, profile;
    for (i = 0; i < rows.length; i++) {
      row = rows[i]; story = storyFor(row); profile = profileFor(row);
      if (!row || !row.story_id || !story.title) continue;
      html += '<article class="comments-feed-item">' +
        '<header><strong>' + esc(profile.display_name || "K-fics reader") + '</strong><time datetime="' + esc(row.created_at) + '">' + esc(dateLabel(row.created_at)) + '</time></header>' +
        '<p>' + esc(row.body) + '</p>' +
        '<a class="comments-feed-story" href="/story?id=' + encodeURIComponent(row.story_id) + '">On “' + esc(story.title) + '”' + (row.parent_id ? ' · Reply' : '') + ' →</a>' +
      '</article>';
    }
    if (!append) list.innerHTML = "";
    if (html) list.insertAdjacentHTML("beforeend", html);
    if (!list.children.length) list.innerHTML = "<p>No comments on published stories yet.</p>";
  }
  var storyMatch = /(?:^|[?&])story=([^&]+)/.exec(window.location.search || ""), storyId = storyMatch ? decodeURIComponent(storyMatch[1]) : "";
  if (!/^[1-9][0-9]*$/.test(storyId)) { window.location.replace("/"); return; }

  function load(append) {
    if (loading || (append && !hasMore)) return;
    loading = true; more.disabled = true; status.textContent = "Loading comments…";
    window.KficsBookTools.listRecentComments(storyId, append ? offset : 0, function (error, rows) {
      loading = false; more.disabled = false;
      if (error) { status.textContent = error.message; if (!list.children.length) list.innerHTML = "<p>Comments are unavailable right now. Please try again.</p>"; return; }
      if (!Array.isArray(rows)) { status.textContent = "Comments are unavailable right now."; return; }
      if (!append) offset = 0;
      render(rows, append); offset += rows.length; hasMore = rows.length === 50; more.style.display = hasMore ? "inline-block" : "none";
      status.textContent = list.querySelectorAll(".comments-feed-item").length + " comment" + (list.querySelectorAll(".comments-feed-item").length === 1 ? "" : "s") + " shown.";
    });
  }
  more.onclick = function () { load(true); };
  load(false);
})(window, document);
