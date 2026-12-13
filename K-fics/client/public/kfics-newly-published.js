(function () {
  "use strict";
  var root = document.querySelector("[data-newly-published-list]"), status = document.querySelector("[data-newly-published-status]");
  if (!root || !window.KFICS || !KFICS.configured()) {
    if (status) status.textContent = "Recent publications are unavailable right now.";
    return;
  }
  function dateLabel(value) {
    var date = new Date(value);
    if (isNaN(date.getTime())) return "Recently";
    return date.getUTCDate() + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][date.getUTCMonth()] + " " + date.getUTCFullYear();
  }
  function kindOf(story) { return story.content_type === "quiz" ? "Quiz" : (story.content_type === "poll" ? "Poll" : "Book"); }
  function actionOf(story) { return story.content_type === "quiz" ? "Take quiz" : (story.content_type === "poll" ? "Vote" : "Read"); }
  function cover(story) {
    var style = /^(coral|sage|blue|plum|gold)$/.test(story.cover_style) ? story.cover_style : "coral";
    return '<div class="story-cover cover-' + style + ' cover-font-serif"><span class="cover-letter">' + KFICS.esc((story.title || "K").charAt(0).toUpperCase()) + '</span><span class="cover-ornament">✦</span><span class="cover-baseline">' + KFICS.esc(story.title || "K-FICS") + '</span></div>';
  }
  function render(stories) {
    var html = "", i, story, author, authorId, searchText;
    if (!stories.length) {
      root.innerHTML = '<div class="empty-shelf newly-published-empty"><div class="empty-shelf-mark">✦</div><span class="section-kicker">NOTHING NEW YET</span><h2>No recent publications.</h2><p>When a story, quiz, or poll is published or updated, it will appear here for five days.</p><a class="button button-coral" href="/#discover">Browse the full shelf →</a></div>';
      return;
    }
    for (i = 0; i < stories.length; i++) {
      story = stories[i]; author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "K-fics reader"; authorId = story.author_id || (story.profiles && story.profiles.id) || ""; searchText = (story.title || "") + " " + (story.summary || "") + " " + author;
      html += '<article class="story-card newly-published-card" data-search="' + KFICS.esc(searchText.toLowerCase()) + '"><a class="story-card-main" href="/story?id=' + encodeURIComponent(story.id) + '">' + cover(story) + '<div class="story-card-copy"><span class="eyebrow">' + kindOf(story) + ' · ' + KFICS.esc(story.genre || "Other") + '</span><h2>' + KFICS.esc(story.title || "Untitled " + kindOf(story).toLowerCase()) + '</h2><p>' + KFICS.esc(story.summary || "A new item from the K-fics community.") + '</p><div class="story-meta"><span>' + actionOf(story) + '</span><span>' + dateLabel(story.updated_at) + '</span></div></div></a><a class="story-card-author" href="/profile?id=' + encodeURIComponent(authorId) + '"><span class="story-card-author-avatar" data-new-author-index="' + i + '" aria-hidden="true"></span><span>By ' + KFICS.esc(author) + '</span></a></article>';
    }
    root.innerHTML = html;
    var avatars = root.querySelectorAll("[data-new-author-index]");
    for (i = 0; i < avatars.length; i++) {
      story = stories[Number(avatars[i].getAttribute("data-new-author-index"))];
      if (story && story.profiles && window.KficsAvatar) window.KficsAvatar.render(avatars[i], story.profiles, story.profiles.display_name);
    }
  }
  var cutoff = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  KFICS.request("/rest/v1/stories?select=*,profiles!stories_author_id_fkey(id,display_name,name_color,avatar_path,avatar_emoji,avatar_design,avatar_animation)&status=eq.published&age_label=neq.R18&updated_at=gte." + encodeURIComponent(cutoff) + "&order=updated_at.desc&limit=1000", "GET", null, null, function (error, stories) {
    if (error) { if (status) status.textContent = "Recent publications could not be loaded. Please try again later."; return; }
    stories = Array.isArray(stories) ? stories : [];
    if (status) status.textContent = stories.length + (stories.length === 1 ? " item" : " items") + " published or updated within the last five days.";
    render(stories);
  });
}());
