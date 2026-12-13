/* Followers, post likes and quiz/poll reads. ES5 + XHR (via window.KFICS.request) so it works on older Kobo browsers. */
(function (window, document) {
  "use strict";
  var K = window.KFICS;
  function $(selector, root) { return (root || document).querySelector(selector); }
  function esc(value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]; }); }
  function rpc(name, args, done) { K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, done); }
  function me() { var s = K && K.getSession && K.getSession(); return s && s.user ? s.user : null; }
  function plural(n, one, many) { n = Number(n) || 0; return n + " " + (n === 1 ? one : many); }
  var KIND = { book: "Book", quiz: "Quiz", poll: "Poll", lyrics: "Song" };
  function postLink(kind, id) { return kind === "lyrics" ? "/lyrics#lyric-" + encodeURIComponent(id) : "/story?id=" + encodeURIComponent(id); }
  function nameOf(p) { return (p && (p.display_name || p.username)) || "K-fics member"; }
  function decorate(root) {
    var avatars = root.querySelectorAll("[data-follow-avatar]"), names = root.querySelectorAll("[data-follow-name-color]"), i, p;
    for (i = 0; i < avatars.length; i++) { try { p = JSON.parse(avatars[i].getAttribute("data-follow-avatar")); if (window.KficsAvatar) window.KficsAvatar.render(avatars[i], p, nameOf(p)); } catch (ignoreAvatar) {} }
    for (i = 0; i < names.length; i++) { try { if (window.KficsNameColors) window.KficsNameColors.apply(names[i], names[i].getAttribute("data-follow-name-color")); } catch (ignoreColor) {} }
  }
  function personRow(p, extra, iFollow) {
    var user = me(), self = user && p && String(user.id) === String(p.id);
    return '<li class="follow-person"><a class="follow-person-link" href="/profile?id=' + encodeURIComponent(p.id) + '"><span class="follow-avatar" data-follow-avatar="' + esc(JSON.stringify(p)) + '" aria-hidden="true"></span><span><strong' + (p.name_color ? ' data-follow-name-color="' + esc(p.name_color) + '"' : "") + '>' + esc(nameOf(p)) + '</strong>' + (p.username ? '<small>@' + esc(p.username) + (extra ? " · " + esc(extra) : "") + '</small>' : (extra ? '<small>' + esc(extra) + '</small>' : "")) + '</span></a>' +
      (self ? "" : '<button type="button" class="button button-small ' + (iFollow ? "button-outline" : "button-coral") + '" data-follow-toggle="' + esc(p.id) + '" data-following="' + (iFollow ? "1" : "0") + '">' + (iFollow ? "Following ✓" : "Follow") + '</button>') + '</li>';
  }
  function wireFollowButtons(root, onChange) {
    root.onclick = function (event) {
      var target = event.target || event.srcElement;
      while (target && target !== root && !(target.getAttribute && target.getAttribute("data-follow-toggle"))) target = target.parentNode;
      if (!target || target === root) return;
      if (!me()) { window.location.href = "/account"; return; }
      var id = target.getAttribute("data-follow-toggle"), follow = target.getAttribute("data-following") !== "1";
      target.disabled = true; target.textContent = follow ? "Following…" : "Unfollowing…";
      rpc("kfics_set_follow", { p_user: id, p_follow: follow }, function (error, summary) {
        target.disabled = false;
        if (error) { target.textContent = follow ? "Follow" : "Following ✓"; window.alert(error.message); return; }
        var all = document.querySelectorAll('[data-follow-toggle="' + id + '"]'), i;
        for (i = 0; i < all.length; i++) { all[i].setAttribute("data-following", follow ? "1" : "0"); all[i].textContent = follow ? "Following ✓" : "Follow"; all[i].className = "button button-small " + (follow ? "button-outline" : "button-coral"); }
        if (onChange) onChange(id, follow, summary);
      });
    };
  }

  /* ---------- Community page ---------- */
  function communityHub(root) {
    var user = me(), status = $("[data-follow-status]", root);
    var feed = $("[data-follow-feed]", root), followers = $("[data-follow-followers]", root), following = $("[data-follow-following]", root);
    var suggested = $("[data-follow-suggested]", root), results = $("[data-follow-results]", root), search = $("[data-follow-search]", root), counts = $("[data-follow-counts]", root);
    wireFollowButtons(root, function () { loadLists(); loadFeed(); });
    function list(slot, rows, emptyText, extraFor) {
      if (!slot) return;
      if (!rows || !rows.length) { slot.innerHTML = '<p class="social-empty">' + esc(emptyText) + '</p>'; return; }
      var html = '<ul class="follow-list">', i;
      for (i = 0; i < rows.length; i++) html += personRow(rows[i].profile, extraFor ? extraFor(rows[i]) : "", !!rows[i].i_follow);
      slot.innerHTML = html + "</ul>"; decorate(slot);
    }
    function loadSuggested() {
      rpc("kfics_suggested_people", { p_limit: 8 }, function (error, rows) {
        if (error) { if (suggested) suggested.innerHTML = '<p class="social-empty">' + esc(error.message) + '</p>'; return; }
        list(suggested, rows, "You already follow every active creator.", function (r) { return plural(r.followers, "follower", "followers"); });
      });
    }
    function loadLists() {
      if (!user) return;
      rpc("kfics_follow_summary", { p_user: user.id }, function (error, s) { if (!error && s && counts) counts.textContent = plural(s.followers, "follower", "followers") + " · " + s.following + " following"; });
      rpc("kfics_list_follows", { p_user: user.id, p_direction: "followers", p_limit: 100, p_offset: 0 }, function (error, rows) { if (error) { followers.innerHTML = '<p class="social-empty">' + esc(error.message) + '</p>'; return; } list(followers, rows, "No followers yet. Share your work and people will find you."); });
      rpc("kfics_list_follows", { p_user: user.id, p_direction: "following", p_limit: 100, p_offset: 0 }, function (error, rows) { if (error) { following.innerHTML = '<p class="social-empty">' + esc(error.message) + '</p>'; return; } list(following, rows, "You aren't following anyone yet. Try the suggestions above."); });
    }
    function loadFeed() {
      if (!user || !feed) return;
      rpc("kfics_following_feed", { p_limit: 30, p_offset: 0 }, function (error, rows) {
        if (error) { feed.innerHTML = '<p class="social-empty">' + esc(error.message) + '</p>'; return; }
        if (!rows || !rows.length) { feed.innerHTML = '<p class="social-empty">New books, quizzes, polls and songs from people you follow will appear here.</p>'; return; }
        var html = '<ul class="follow-feed">', i, r, kind;
        for (i = 0; i < rows.length; i++) {
          r = rows[i]; kind = KIND[r.kind] || "Book";
          html += '<li><a href="' + postLink(r.kind, r.id) + '"><span class="eyebrow">' + kind + ' · ' + esc(nameOf(r.author)) + '</span><strong>' + esc(r.title || "Untitled") + '</strong>' + (r.summary ? '<small>' + esc(String(r.summary).length > 120 ? String(r.summary).slice(0, 117) + "…" : r.summary) + '</small>' : "") + '</a></li>';
        }
        feed.innerHTML = html + "</ul>";
      });
    }
    if (search) search.onsubmit = function (event) {
      if (event && event.preventDefault) event.preventDefault();
      var q = String(search.elements.query.value || "").replace(/^\s+|\s+$/g, "");
      if (q.length < 2) { results.innerHTML = '<p class="social-empty">Type at least 2 characters.</p>'; return false; }
      results.innerHTML = '<p class="social-empty">Searching…</p>';
      rpc("kfics_search_people", { p_query: q }, function (error, rows) {
        if (error) { results.innerHTML = '<p class="social-empty">' + esc(error.message) + '</p>'; return; }
        list(results, rows, "No one matches that name.", function (r) { return plural(r.followers, "follower", "followers"); });
      });
      return false;
    };
    loadSuggested();
    if (!user) {
      if (status) status.textContent = "Sign in to follow people and see their new posts.";
      if (feed) feed.innerHTML = '<p class="social-empty"><a href="/account">Sign in</a> to see posts from people you follow.</p>';
      if (followers) followers.innerHTML = '<p class="social-empty">Sign in to see your followers.</p>';
      if (following) following.innerHTML = '<p class="social-empty">Sign in to see who you follow.</p>';
      return;
    }
    loadLists(); loadFeed();
  }

  /* ---------- Profile page ---------- */
  function profileFollow(slot) {
    var user = me(), wanted = K.param("id") || (user && user.id);
    if (!wanted) return;
    var own = user && String(user.id) === String(wanted);
    function draw(s) {
      slot.hidden = false; slot.style.display = "";
      slot.innerHTML = '<div class="profile-follow-counts"><a href="' + (own ? "/community#followers" : "#") + '"><strong>' + (Number(s.followers) || 0) + '</strong> ' + (Number(s.followers) === 1 ? "follower" : "followers") + '</a><span><strong>' + (Number(s.following) || 0) + '</strong> following</span>' + (s.follows_me && !own ? '<span class="profile-follows-you">Follows you</span>' : "") + '</div>' +
        (own ? "" : '<button type="button" class="button ' + (s.i_follow ? "button-outline" : "button-coral") + '" data-follow-toggle="' + esc(wanted) + '" data-following="' + (s.i_follow ? "1" : "0") + '">' + (s.i_follow ? "Following ✓" : "Follow") + '</button>');
    }
    wireFollowButtons(slot, function (id, follow, summary) { if (summary) draw(summary); });
    rpc("kfics_follow_summary", { p_user: wanted }, function (error, s) { if (!error && s) draw(s); });
  }

  /* ---------- Likes on books, quizzes and polls (story page) ---------- */
  function readerToken() {
    var key = "kfics.activity.reader", token = "";
    try { token = String(window.localStorage.getItem(key) || "").toLowerCase(); } catch (ignore) {}
    if (!/^[0-9a-f]{32}$/.test(token)) { token = ""; for (var i = 0; i < 32; i++) token += Math.floor(Math.random() * 16).toString(16); try { window.localStorage.setItem(key, token); } catch (ignoreStore) {} }
    return token;
  }
  function likeButton(slot, type, id) {
    var state = { count: 0, liked: false };
    function draw() {
      slot.hidden = false; slot.style.display = "";
      slot.innerHTML = '<button type="button" class="button button-small ' + (state.liked ? "button-coral" : "button-outline") + ' kfics-like-button" aria-pressed="' + (state.liked ? "true" : "false") + '">' + (state.liked ? "♥ Liked" : "♡ Like") + ' · ' + state.count + '</button>';
      slot.firstChild.onclick = function () {
        if (!me()) { window.location.href = "/account"; return; }
        var button = slot.firstChild, next = !state.liked; button.disabled = true;
        rpc("kfics_set_post_like", { p_type: type, p_id: Number(id), p_liked: next }, function (error, result) {
          button.disabled = false;
          if (error) { window.alert(error.message); return; }
          state.liked = !!result.liked; state.count = Number(result.like_count) || 0; draw();
        });
      };
    }
    rpc("kfics_post_like_stats", { p_type: type, p_ids: [Number(id)] }, function (error, rows) {
      if (error || !rows || !rows.length) return;
      state.count = Number(rows[0].like_count) || 0; state.liked = !!rows[0].liked_by_me; draw();
    });
  }
  function storyPage(root) {
    var id = K.param("id"); if (!id || !/^[0-9]+$/.test(id)) return;
    var actions = $(".detail-actions", root), stats = $(".detail-stats", root);
    if (actions) { var slot = document.createElement("span"); slot.className = "kfics-like-slot"; slot.hidden = true; actions.appendChild(slot); likeButton(slot, "story", id); }
    K.request("/rest/v1/stories?select=id,content_type,status&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
      if (error || !rows || !rows[0] || rows[0].status !== "published" || (rows[0].content_type !== "quiz" && rows[0].content_type !== "poll")) return;
      rpc("kfics_record_activity_view", { p_story_id: Number(id), p_reader_token: readerToken() }, function (viewError, result) {
        if (viewError || !result || !stats) return;
        var reads = document.createElement("span"); reads.className = "kfics-activity-reads"; reads.textContent = plural(result.read_count, "read", "reads"); stats.appendChild(reads);
      });
    });
  }

  function init() {
    if (!K || !K.request || !K.configured || !K.configured()) return;
    var hub = $("[data-follow-hub]"), profileSlot = $("[data-profile-follow]"), story = $("[data-story-page]");
    if (hub) communityHub(hub);
    if (profileSlot) profileFollow(profileSlot);
    if (story) storyPage(story);
  }
  window.KficsFollow = { likeButton: likeButton };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
}(window, document));
