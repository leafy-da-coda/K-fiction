(function (window, document) {
  "use strict";
  var list = document.querySelector("[data-comments-list]"), more = document.querySelector("[data-comments-more]"), status = document.querySelector("[data-comments-status]"), form = document.querySelector("[data-comments-form]"), formStatus = document.querySelector("[data-comments-form-status]"), count = document.querySelector("[data-comments-count]"), offset = 0, loading = false, hasMore = true;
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

  if (form) {
    var textarea = form.elements.body, submit = form.querySelector("button[type=submit]");
    textarea.oninput = function () { if (count) count.textContent = textarea.value.length + " / 2000"; };
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!window.KficsBookTools || typeof window.KficsBookTools.postCommentCompat !== "function") { formStatus.textContent = "Comments are unavailable right now. Please try again."; return; }
      submit.disabled = true; formStatus.textContent = "Posting comment…";
      window.KficsBookTools.postCommentCompat(storyId, textarea.value, function (error) {
        submit.disabled = false;
        if (error) { formStatus.textContent = error.message; return; }
        textarea.value = ""; if (count) count.textContent = "0 / 2000"; formStatus.textContent = "Comment posted."; load(false);
      });
    };
  }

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
