/* Standalone additive K-fics book tools. Load after __KFICS_CONFIG__ is set. */
(function (window, document) {
  "use strict";

  var config = window.__KFICS_CONFIG__ || {};
  var baseUrl = String(config.url || "").replace(/\/$/, "");
  var apiKey = config.key || "";
  var labels = ["G", "PG", "T", "Mature"];
  var SESSION_KEY = "kfics.session";
  var progressQueue = null;

  function session() {
    try { return JSON.parse(window.localStorage.getItem(SESSION_KEY) || "null"); }
    catch (ignore) { return null; }
  }
  function signedInUser() {
    var value = session();
    return value && value.user && value.user.id ? value.user : null;
  }
  function request(path, method, body, prefer) {
    var auth = session(), headers = { apikey: apiKey, Authorization: "Bearer " + (auth && auth.access_token ? auth.access_token : apiKey), "Content-Type": "application/json" };
    if (prefer) headers.Prefer = prefer;
    return window.fetch(baseUrl + path, { method: method || "GET", headers: headers, body: body == null ? undefined : JSON.stringify(body) })
      .then(function (response) {
        return response.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (ignore) { data = text; }
          if (response.status === 401 && auth && auth.refresh_token && (!body || !body._kficsRetried)) {
            return window.fetch(baseUrl + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: apiKey, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: auth.refresh_token }) })
              .then(function (refresh) { return refresh.json().then(function (value) { if (!refresh.ok) throw new Error(value.message || value.error_description || "Your sign-in expired."); window.localStorage.setItem(SESSION_KEY, JSON.stringify(value)); return value; }); })
              .then(function () { var retryHeaders = { apikey: apiKey, Authorization: "Bearer " + (session().access_token || apiKey), "Content-Type": "application/json" }; if (prefer) retryHeaders.Prefer = prefer; return window.fetch(baseUrl + path, { method: method || "GET", headers: retryHeaders, body: body == null ? undefined : JSON.stringify(body) }).then(function (retry) { return retry.text().then(function (retryText) { var retryData = null; try { retryData = retryText ? JSON.parse(retryText) : null; } catch (ignoreAgain) { retryData = retryText; } if (!retry.ok) throw new Error(retryData && (retryData.message || retryData.details || retryData.hint) || "The K-fics service returned an error."); return retryData; }); }); });
          }
          if (!response.ok) throw new Error(data && (data.message || data.details || data.hint) || "The K-fics service returned an error.");
          return data;
        });
      });
  }
  function compatRequest(path, method, body, prefer, done) {
    var completed = false, active = null;
    function finish(error, data) {
      if (completed) return;
      completed = true; active = null;
      done(error, data);
    }
    function transport(url, verb, payload, auth, preference, callback) {
      var xhr, settled = false;
      function settle(error, data, code) {
        if (settled || completed) return;
        settled = true;
        callback(error, data, code);
      }
      try {
        xhr = new XMLHttpRequest(); active = xhr;
        xhr.open(verb, baseUrl + url, true);
        /* Older Kobo browsers throw when xhr.timeout is set, which used to cancel every comment request before it was sent. */
        try { xhr.timeout = 25000; } catch (ignoreTimeout) {}
        if (window.setTimeout) window.setTimeout(function () { if (!settled && !completed) { settle(new Error("The K-fics request timed out. Please try again.")); try { xhr.abort(); } catch (ignoreAbort) {} } }, 30000);
        xhr.setRequestHeader("apikey", apiKey);
        if (auth) xhr.setRequestHeader("Authorization", "Bearer " + (auth.access_token || apiKey));
        xhr.setRequestHeader("Content-Type", "application/json");
        xhr.setRequestHeader("Accept", "application/json");
        if (preference) xhr.setRequestHeader("Prefer", preference);
      } catch (error) { settle(error); return; }
      function completeResponse() {
        if (settled || completed || xhr.readyState !== 4) return;
        var data = null;
        try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (ignore) { data = xhr.responseText; }
        /* Some Kobo WebKit builds expose a valid CORS response body with status 0. */
        if (xhr.status === 0) {
          if (xhr.responseText) settle(null, data, 200);
          else settle(new Error("Could not read the K-fics response. Please try again."), null, 0);
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) { settle(null, data, xhr.status); return; }
        settle(new Error(data && (data.message || data.details || data.hint || data.error_description) || "The K-fics service returned an error."), data, xhr.status);
      }
      xhr.onreadystatechange = function () {
        // Status zero can be reported before older Kobo WebKit fires onload.
        completeResponse();
      };
      xhr.onload = completeResponse;
      xhr.onerror = function () { settle(new Error("Could not reach K-fics. Check your connection and try again.")); };
      xhr.ontimeout = function () { settle(new Error("The K-fics request timed out. Please try again.")); };
      xhr.onabort = function () { settle(new Error("The K-fics request was cancelled. Please try again.")); };
      try { xhr.send(payload == null ? null : JSON.stringify(payload)); } catch (errorSend) { settle(errorSend); }
    }
    function send(retried, refreshedAuth) {
      var auth = refreshedAuth || session() || { access_token: apiKey };
      transport(path, method || "GET", body, auth, prefer, function (error, data, code) {
        if (code === 401 && !retried && auth.refresh_token) {
          transport("/auth/v1/token?grant_type=refresh_token", "POST", { refresh_token: auth.refresh_token }, null, null, function (refreshError, value) {
            if (refreshError) { finish(refreshError); return; }
            if (!value || !value.access_token) { finish(new Error("Your sign-in expired. Please sign in again.")); return; }
            if (!value.user) value.user = auth.user;
            if (!value.refresh_token) value.refresh_token = auth.refresh_token;
            try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch (ignoreStorage) {}
            send(true, value);
          });
          return;
        }
        finish(error, data);
      });
    }
    try { send(false); } catch (error) { finish(error); }
    return { abort: function () {
      if (completed) return;
      var xhr = active;
      finish(new Error("The K-fics request was cancelled. Please try again."));
      if (xhr && xhr.abort) xhr.abort();
    } };
  }
  function query(value) { return encodeURIComponent(String(value)); }
  function esc(value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]; }); }
  function listen(element, eventName, handler) {
    if (!element) return;
    if (element.addEventListener) element.addEventListener(eventName, handler, false);
    else element["on" + eventName] = handler;
  }
  function numericId(value) {
    if (typeof value === "number" && (!isFinite(value) || Math.floor(value) !== value || value > 9007199254740991)) throw new Error("Invalid comment or book id.");
    var id = String(value == null ? "" : value).replace(/^0+/, "");
    if (!/^[1-9][0-9]*$/.test(id) || id.length > 19 || (id.length === 19 && id > "9223372036854775807")) throw new Error("Invalid comment or book id.");
    return id;
  }
  function bookId(value) {
    var id = Number(numericId(value));
    if (id > 2147483647) throw new Error("Invalid book id.");
    return id;
  }
  function exactCount(value) {
    if (typeof value === "number" && (!isFinite(value) || Math.floor(value) !== value || value > 9007199254740991)) return null;
    var count = String(value == null ? "" : value);
    return /^[0-9]+$/.test(count) ? count.replace(/^0+(?=[0-9])/, "") : null;
  }
  function requireReady() {
    if (!baseUrl || !apiKey || baseUrl.indexOf("%VITE_") === 0 || apiKey.indexOf("%VITE_") === 0) throw new Error("K-fics is not configured.");
    if (!signedInUser()) throw new Error("Sign in to use this feature.");
  }

  function ageLabelOptions(selected) {
    return labels.map(function (label) { return '<option value="' + label + '"' + (label === selected ? " selected" : "") + '>' + label + "</option>"; }).join("");
  }
  /* Attach to an author editor form; returns the select element. Include its value as age_label in story INSERT/PATCH. */
  function mountAgeLabel(container, initialValue) {
    if (!container) throw new Error("Provide an age-label container.");
    var field = document.createElement("label"), select = document.createElement("select"), title = document.createElement("span");
    field.className = "kfics-age-field";
    title.textContent = "Reader age label";
    select.name = "age_label";
    select.setAttribute("aria-label", "Book reader age label");
    select.innerHTML = ageLabelOptions(labels.indexOf(initialValue) >= 0 ? initialValue : "G");
    field.appendChild(title); field.appendChild(select); container.appendChild(field);
    return select;
  }
  function agePayload(select) {
    var value = select && select.value;
    if (labels.indexOf(value) < 0) throw new Error("Choose a valid reader age label.");
    return { age_label: value };
  }

  function encodeObjectPath(path) { return String(path || "").split("/").map(encodeURIComponent).join("/"); }
  function publicImageUrl(path) {
    if (!path) return "";
    return baseUrl + "/storage/v1/object/public/kfics-media/" + encodeObjectPath(path);
  }
  function imageMimeType(file) {
    var type = String(file && file.type || "").toLowerCase();
    if (type === "image/jpg") type = "image/jpeg";
    if (["image/jpeg", "image/png", "image/webp"].indexOf(type) >= 0) return type;
    var name = String(file && file.name || "").toLowerCase();
    if (/\.jpe?g$/.test(name)) return "image/jpeg";
    if (/\.png$/.test(name)) return "image/png";
    if (/\.webp$/.test(name)) return "image/webp";
    return "";
  }
  function uploadImage(file, folder) {
    requireReady();
    var mimeType = imageMimeType(file);
    if (!mimeType) return Promise.reject(new Error("Choose a JPG, PNG or WebP image."));
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error("Images must be 5 MB or smaller."));
    if (["avatars", "covers", "chapters"].indexOf(folder) < 0) return Promise.reject(new Error("That image location is not allowed."));
    var user = signedInUser(), ext = mimeType === "image/jpeg" ? "jpg" : (mimeType === "image/png" ? "png" : "webp");
    var random = Math.random().toString(36).slice(2) + Date.now().toString(36);
    var path = user.id + "/" + folder + "/" + random + "." + ext, auth = session();
    return window.fetch(baseUrl + "/storage/v1/object/kfics-media/" + encodeObjectPath(path), {
      method: "POST", headers: { apikey: apiKey, Authorization: "Bearer " + (auth.access_token || apiKey), "Content-Type": mimeType, "x-upsert": "false", "cache-control": "3600" }, body: file
    }).then(function (response) {
      if (!response.ok) return response.text().then(function (body) { var data; try { data = JSON.parse(body); } catch (ignore) { data = {}; } throw new Error(data.message || data.error || "The image could not be uploaded."); });
      return path;
    });
  }
  function deleteImage(path) {
    if (!path) return Promise.resolve();
    requireReady();
    return request("/storage/v1/object/kfics-media/" + encodeObjectPath(path), "DELETE", null, "return=minimal");
  }

  function saveBookmark(storyId) {
    requireReady();
    return request("/rest/v1/library_entries?on_conflict=user_id%2Cstory_id", "POST", {
      user_id: signedInUser().id, story_id: Number(storyId), is_bookmarked: true
    }, "resolution=merge-duplicates,return=representation");
  }
  function removeBookmark(storyId) {
    requireReady();
    return request("/rest/v1/library_entries?user_id=eq." + query(signedInUser().id) + "&story_id=eq." + query(storyId), "PATCH", { is_bookmarked: false }, "return=minimal");
  }
  function getLibraryEntry(storyId) {
    requireReady();
    return request("/rest/v1/library_entries?select=story_id,is_bookmarked,progress_chapter_id,progress_position,updated_at&user_id=eq." + query(signedInUser().id) + "&story_id=eq." + query(storyId) + "&limit=1", "GET");
  }
  /* Save chapter cursor and optional character offset; calling this also ensures the book is in the library. */
  function saveProgress(storyId, chapterId, position) {
    requireReady();
    var offset = Math.max(0, Math.floor(Number(position) || 0));
    progressQueue = (progressQueue || Promise.resolve()).catch(function () {}).then(function () { return getLibraryEntry(storyId); }).then(function (rows) {
      var progress = { progress_chapter_id: chapterId == null ? null : Number(chapterId), progress_position: offset };
      if (rows && rows.length) return request("/rest/v1/library_entries?user_id=eq." + query(signedInUser().id) + "&story_id=eq." + query(storyId), "PATCH", progress, "return=representation");
      progress.user_id = signedInUser().id; progress.story_id = Number(storyId); progress.is_bookmarked = false;
      return request("/rest/v1/library_entries", "POST", progress, "return=representation");
    });
    return progressQueue;
  }

  function commentsArgs(storyId, offset) {
    return { p_story_id: bookId(storyId), p_limit: 50, p_offset: Math.max(0, Math.floor(Number(offset) || 0)) };
  }
  function listComments(storyId, offset) {
    return request("/rest/v1/rpc/kfics_list_story_comments", "POST", commentsArgs(storyId, offset));
  }
  function postComment(storyId, text, parentId) {
    requireReady();
    var body = String(text || "").trim();
    if (body.length < 1 || body.length > 2000) return Promise.reject(new Error("Comments must be between 1 and 2,000 characters."));
    var payload = { story_id: bookId(storyId), author_id: signedInUser().id, body: body };
    if (parentId != null) payload.parent_id = numericId(parentId);
    return request("/rest/v1/story_comments", "POST", payload, "return=representation");
  }
  function postCommentCompat(storyId, text, done) {
    var body, user;
    try {
      requireReady(); user = signedInUser(); body = String(text || "").trim();
      if (body.length < 1 || body.length > 2000) throw new Error("Comments must be between 1 and 2,000 characters.");
    } catch (error) { done(error); return; }
    compatRequest("/rest/v1/story_comments", "POST", { story_id: bookId(storyId), author_id: user.id, body: body }, "return=representation", done);
  }
  function deleteComment(commentId) {
    requireReady();
    return request("/rest/v1/story_comments?id=eq." + query(numericId(commentId)), "DELETE", null, "return=minimal");
  }
  function listRecentComments(storyId, offset, done) {
    var path = "/rest/v1/story_comments?select=id,story_id,author_id,body,created_at,parent_id,stories!story_comments_story_id_fkey(title,status),profiles!story_comments_author_id_fkey(display_name)&stories.status=eq.published&order=created_at.desc&limit=50&offset=" + Math.max(0, Math.floor(Number(offset) || 0));
    if (storyId != null && String(storyId) !== "") path += "&story_id=eq." + query(bookId(storyId));
    return compatRequest(path, "GET", null, null, done);
  }

  /* Inject book-scoped comments + bookmark controls into any container; no legacy-page dependencies. */
  function mountBookTools(container, story, options) {
    options = options || {};
    if (!container || !story || story.id == null) throw new Error("Provide a container and a story with an id.");
    var storyId = bookId(story.id), user = signedInUser(), published = story.status === "published", wrap = document.createElement("section");
    var rows = [], offset = 0, hasMore = false, loading = false, loadVersion = 0, reply = null, posting = false, pendingLikes = {}, focusedTarget = "";
    var linkedTarget = "", targetAutoPages = 0, maxTargetAutoPages = 10, likeVersion = 0, likeResults = {};
    var initialTarget = /^#comment-([0-9]+)$/.exec(window.location && window.location.hash || "");
    if (initialTarget) { try { linkedTarget = numericId(initialTarget[1]); } catch (ignoreInitialTarget) {} }
    wrap.className = "kfics-book-tools";
    wrap.innerHTML = '<div class="kfics-tools-bookmark"><button type="button" data-kfics-bookmark></button><span data-kfics-bookmark-status role="status"></span></div>' +
      '<section class="kfics-comments" aria-label="Book comments"><h2>Book comments</h2><div data-kfics-comment-list aria-live="polite"></div>' +
      '<div class="kfics-comments-pager"><span data-kfics-comments-loaded role="status">Loading comments…</span><button type="button" data-kfics-comments-more style="display:none">Load more</button><button type="button" data-kfics-comments-refresh>Refresh</button></div>' +
      '<p data-kfics-comment-target-status role="status" style="display:none"></p>' +
      '<form data-kfics-comment-form novalidate><div class="kfics-reply-target" data-kfics-reply-target style="display:none"><span data-kfics-reply-label></span><blockquote data-kfics-reply-quote></blockquote><button type="button" data-kfics-cancel-reply>Cancel reply</button></div>' +
      '<label>Leave a comment<textarea name="body" maxlength="2000" required rows="4"></textarea></label><div><span data-kfics-comment-count>0 / 2000</span><button type="submit">Post comment</button></div></form><p data-kfics-comment-status role="status"></p></section>';
    container.appendChild(wrap);
    var bookmark = wrap.querySelector("[data-kfics-bookmark]"), bookmarkStatus = wrap.querySelector("[data-kfics-bookmark-status]"), list = wrap.querySelector("[data-kfics-comment-list]"), form = wrap.querySelector("[data-kfics-comment-form]"), commentStatus = wrap.querySelector("[data-kfics-comment-status]"), textarea = form.elements.body;
    var more = wrap.querySelector("[data-kfics-comments-more]"), refreshButton = wrap.querySelector("[data-kfics-comments-refresh]"), loaded = wrap.querySelector("[data-kfics-comments-loaded]"), submit = form.querySelector("button[type=submit]");
    var replyTarget = wrap.querySelector("[data-kfics-reply-target]"), replyLabel = wrap.querySelector("[data-kfics-reply-label]"), replyQuote = wrap.querySelector("[data-kfics-reply-quote]"), cancelReply = wrap.querySelector("[data-kfics-cancel-reply]");
    var targetStatus = wrap.querySelector("[data-kfics-comment-target-status]");
    form.setAttribute("novalidate", "novalidate");
    bookmark.textContent = user ? "♡ Save book" : "Sign in to save this book";
    bookmark.disabled = true;
    if (!user) { form.style.display = "none"; commentStatus.textContent = "Sign in to leave a comment, like, or reply."; }
    if (!published) {
      bookmark.style.display = "none"; form.style.display = "none";
      wrap.querySelector(".kfics-comments-pager").style.display = "none";
      commentStatus.textContent = "Comments and bookmarks are available on published books.";
    }

    function findRow(id) {
      for (var i = 0; i < rows.length; i++) if (rows[i].id === String(id)) return rows[i];
      return null;
    }
    function profileFor(row) { return row.profiles && (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles); }
    function likeLabel(row) { return (row.liked_by_me ? "Unlike" : "Like") + " (" + row.like_count + ")"; }
    function setLikeButton(button, row) {
      button.textContent = likeLabel(row);
      button.setAttribute("aria-pressed", row.liked_by_me ? "true" : "false");
      button.setAttribute("aria-label", likeLabel(row) + " — " + row.like_count + (row.like_count === "1" ? " like" : " likes"));
    }
    function refreshBadgesAndStats() {
      try { if (window.KficsNotifications && typeof window.KficsNotifications.refresh === "function") window.KficsNotifications.refresh(); } catch (ignoreNotifications) {}
      try { if (window.KficsSocial && typeof window.KficsSocial.refreshStats === "function") window.KficsSocial.refreshStats(storyId); } catch (ignoreStats) {}
    }
    function updateReply() {
      replyTarget.style.display = reply ? "" : "none";
      replyLabel.textContent = reply ? "Reply to " + reply.username + " · Comment #" + reply.id : "";
      replyQuote.textContent = reply ? reply.body : "";
      submit.textContent = reply ? "Post reply" : "Post comment";
    }
    function setPosting(value) {
      posting = value; submit.disabled = value; textarea.disabled = value; cancelReply.disabled = value;
      Array.prototype.forEach.call(list.querySelectorAll("[data-kfics-reply]"), function (button) { button.disabled = value; });
    }
    function focusHashTarget() {
      var hash = window.location && window.location.hash || "", match = /^#comment-([0-9]+)$/.exec(hash), id, target;
      if (!match) return;
      try { id = numericId(match[1]); } catch (ignoreId) { return; }
      target = list.querySelector("#comment-" + id);
      if (!target) return;
      target.className += " kfics-comment-target";
      if (focusedTarget === id || document.activeElement === textarea) return;
      focusedTarget = id;
      if (target.focus) target.focus();
      if (target.scrollIntoView) target.scrollIntoView(false);
    }
    function renderComments() {
      var html = "", viewer = signedInUser(), isOwner = viewer && String(story.author_id) === String(viewer.id), i, row, canDelete, parent;
      for (i = 0; i < rows.length; i++) {
        row = rows[i]; canDelete = viewer && (String(row.author_id) === String(viewer.id) || isOwner);
        parent = row.parent_id ? findRow(row.parent_id) : null;
        html += '<article id="comment-' + esc(row.id) + '" class="kfics-comment' + (row.parent_id ? ' kfics-comment-reply' : '') + '" tabindex="-1"><header><span class="kfics-comment-author"><span class="inline-author-avatar comment-author-avatar" data-comment-avatar="' + esc(row.id) + '" aria-hidden="true"></span><strong data-comment-name="' + esc(row.id) + '">' + esc(row.username) + '</strong></span><time datetime="' + esc(row.created_at) + '">' + esc(new Date(row.created_at).toLocaleString()) + '</time></header>';
        if (row.parent_id) html += '<div class="kfics-comment-reply-context">Reply to ' + esc(row.reply_to || (parent && parent.username) || "reader") + ' · <a href="#comment-' + esc(row.parent_id) + '">Comment #' + esc(row.parent_id) + '</a>' + (parent ? '<blockquote>' + esc(String(parent.body || "").slice(0, 180)) + (String(parent.body || "").length > 180 ? '…' : '') + '</blockquote>' : '') + '</div>';
        html += '<p>' + esc(row.body) + '</p><div class="kfics-comment-actions">';
        if (viewer) html += '<button type="button" data-kfics-like="' + esc(row.id) + '" aria-pressed="' + (row.liked_by_me ? 'true' : 'false') + '"' + (pendingLikes[row.id] ? ' disabled' : '') + '>' + esc(likeLabel(row)) + '</button><button type="button" data-kfics-reply="' + esc(row.id) + '"' + (posting ? ' disabled' : '') + '>Reply</button>';
        else html += '<span>' + esc(row.like_count) + (row.like_count === "1" ? ' like' : ' likes') + '</span><a href="/account">Sign in to like or reply</a>';
        html += (canDelete ? '<button type="button" data-kfics-delete="' + esc(row.id) + '">Remove</button>' : '') + '</div></article>';
      }
      list.innerHTML = html || '<p>No comments yet. Start the conversation.</p>';
      if (window.KficsAvatar) Array.prototype.forEach.call(list.querySelectorAll("[data-comment-avatar]"), function (avatar) {
        var comment = findRow(avatar.getAttribute("data-comment-avatar"));
        if (comment) window.KficsAvatar.render(avatar, profileFor(comment) || { display_name: comment.username }, comment.username);
      });
      if (window.KficsNameColors) Array.prototype.forEach.call(list.querySelectorAll("[data-comment-name]"), function (nameNode) {
        var comment = findRow(nameNode.getAttribute("data-comment-name")), profile = comment && profileFor(comment);
        if (profile) window.KficsNameColors.apply(nameNode, profile.name_color);
      });
      Array.prototype.forEach.call(list.querySelectorAll("[data-kfics-like]"), function (button) {
        var row = findRow(button.getAttribute("data-kfics-like"));
        setLikeButton(button, row);
        listen(button, "click", function () {
          if (pendingLikes[row.id]) return;
          try { requireReady(); } catch (errorAuth) { commentStatus.textContent = errorAuth.message; return; }
          pendingLikes[row.id] = true; button.disabled = true;
          compatRequest("/rest/v1/rpc/kfics_set_comment_like", "POST", { p_comment_id: row.id, p_liked: !row.liked_by_me }, null, function (error, value) {
            var count = value && exactCount(value.like_count), current = findRow(row.id), currentButton = list.querySelector('[data-kfics-like="' + row.id + '"]');
            pendingLikes[row.id] = false;
            if (!error && (!value || typeof value.liked !== "boolean" || count == null)) error = new Error("The like could not be confirmed. Please try again.");
            if (error) commentStatus.textContent = error.message;
            else {
              row.liked_by_me = value.liked; row.like_count = count;
              likeResults[row.id] = { version: ++likeVersion, liked: value.liked, count: count };
              if (current) { current.liked_by_me = value.liked; current.like_count = count; }
              commentStatus.textContent = value.liked ? "Comment liked." : "Comment like removed.";
            }
            button.disabled = false;
            if (currentButton && current) { setLikeButton(currentButton, current); currentButton.disabled = false; }
          });
        });
      });
      Array.prototype.forEach.call(list.querySelectorAll("[data-kfics-reply]"), function (button) {
        listen(button, "click", function () {
          if (posting) return;
          var row = findRow(button.getAttribute("data-kfics-reply"));
          if (!row) return;
          reply = { id: row.id, username: String(row.username || "reader"), body: String(row.body || "") };
          updateReply();
          commentStatus.textContent = "Replying to " + reply.username + ".";
          if (textarea.focus) textarea.focus();
        });
      });
      Array.prototype.forEach.call(list.querySelectorAll("[data-kfics-delete]"), function (button) {
        listen(button, "click", function () {
          if (button.disabled) return;
          try { requireReady(); } catch (errorAuth) { commentStatus.textContent = errorAuth.message; return; }
          button.disabled = true;
          compatRequest("/rest/v1/story_comments?id=eq." + query(button.getAttribute("data-kfics-delete")), "DELETE", null, "return=minimal", function (error) {
            button.disabled = false;
            if (error) commentStatus.textContent = error.message;
            else { refresh(); commentStatus.textContent = "Comment removed."; refreshBadgesAndStats(); }
          });
        });
      });
      focusHashTarget();
    }
    function updatePager() {
      refreshButton.disabled = loading;
      more.disabled = loading || !hasMore;
      more.style.display = hasMore ? "" : "none";
    }
    function seekLinkedTarget() {
      if (!linkedTarget) return;
      if (findRow(linkedTarget)) { targetStatus.style.display = "none"; targetStatus.textContent = ""; return; }
      targetStatus.style.display = "";
      if (!hasMore) { targetStatus.textContent = "The linked comment #" + linkedTarget + " is unavailable. It may have been removed."; return; }
      if (targetAutoPages >= maxTargetAutoPages) { targetStatus.textContent = "The linked comment is further down. Choose Load more to find comment #" + linkedTarget + "."; return; }
      targetAutoPages++;
      targetStatus.textContent = "Looking for linked comment #" + linkedTarget + "…";
      loadComments(true);
    }
    function loadComments(append) {
      if (!published || (append && (loading || !hasMore))) return;
      var version = ++loadVersion, start = append ? offset : 0, startedLikeVersion = likeVersion;
      if (!append) targetAutoPages = 0;
      loading = true; updatePager();
      compatRequest("/rest/v1/rpc/kfics_list_story_comments", "POST", commentsArgs(storyId, start), null, function (error, incoming) {
        if (version !== loadVersion) return;
        loading = false;
        if (!error && !Array.isArray(incoming)) error = new Error("Comments could not be loaded. Please try again.");
        if (error) {
          commentStatus.textContent = error.message;
          if (!rows.length) loaded.textContent = "Comments unavailable.";
          if (linkedTarget && !findRow(linkedTarget)) {
            targetStatus.style.display = "";
            targetStatus.textContent = "Could not find linked comment #" + linkedTarget + ". Use Refresh or Load more to try again.";
          }
          updatePager(); return;
        }
        if (!append) rows = [];
        var previousLength = rows.length;
        for (var i = 0; i < incoming.length; i++) {
          var row = incoming[i], id, parentId = null, count = row && exactCount(row.like_count);
          if (!row || count == null || Number(row.story_id) !== storyId) continue;
          try { id = numericId(row.id); if (row.parent_id != null) parentId = numericId(row.parent_id); } catch (ignoreRow) { continue; }
          row.id = id; row.parent_id = parentId; row.like_count = count; row.liked_by_me = row.liked_by_me === true;
          // A refresh begun before a completed like must not undo its confirmed result.
          if (likeResults[id] && likeResults[id].version > startedLikeVersion) {
            row.liked_by_me = likeResults[id].liked; row.like_count = likeResults[id].count;
          }
          if (!findRow(id)) rows.push(row);
        }
        offset = start + incoming.length; hasMore = incoming.length === 50 && (!append || rows.length > previousLength);
        loaded.textContent = rows.length + (rows.length === 1 ? " comment loaded." : " comments loaded.");
        renderComments(); updatePager();
        seekLinkedTarget();
      });
    }
    function refresh() { loadComments(false); }
    listen(more, "click", function () { loadComments(true); });
    listen(refreshButton, "click", refresh);
    listen(cancelReply, "click", function () {
      if (posting) return;
      reply = null; updateReply(); commentStatus.textContent = "Reply cancelled. You can leave a new comment.";
    });
    if (published) refresh();
    if (user && published) {
      var saved = null;
      function paintBookmark() {
        bookmark.textContent = saved ? "✓ Saved to library" : "♡ Save book";
        bookmark.setAttribute("aria-pressed", saved ? "true" : "false");
      }
      function loadBookmark() {
        bookmark.disabled = true;
        compatRequest("/rest/v1/library_entries?select=story_id,is_bookmarked&user_id=eq." + query(user.id) + "&story_id=eq." + query(storyId) + "&limit=1", "GET", null, null, function (error, entries) {
          if (!error && !Array.isArray(entries)) error = new Error("Your library could not be checked. Please try again.");
          if (error) { bookmarkStatus.textContent = error.message; bookmark.textContent = "Retry library check"; }
          else { saved = entries.length > 0 && entries[0].is_bookmarked === true; paintBookmark(); bookmarkStatus.textContent = ""; }
          bookmark.disabled = false;
        });
      }
      bookmark.onclick = function () {
        if (bookmark.disabled) return;
        if (saved == null) { loadBookmark(); return; }
        try { requireReady(); } catch (errorAuth) { bookmarkStatus.textContent = errorAuth.message; return; }
        bookmark.disabled = true;
        var desired = !saved, viewer = signedInUser();
        var path = desired ? "/rest/v1/library_entries?on_conflict=user_id%2Cstory_id" : "/rest/v1/library_entries?user_id=eq." + query(viewer.id) + "&story_id=eq." + query(storyId);
        var payload = desired ? { user_id: viewer.id, story_id: storyId, is_bookmarked: true } : { is_bookmarked: false };
        compatRequest(path, desired ? "POST" : "PATCH", payload, desired ? "resolution=merge-duplicates,return=representation" : "return=minimal", function (error) {
          if (error) bookmarkStatus.textContent = error.message;
          else { saved = desired; paintBookmark(); bookmarkStatus.textContent = saved ? "Book saved." : "Book removed from your library."; }
          bookmark.disabled = false;
        });
      };
      loadBookmark();
      listen(textarea, "input", function () { wrap.querySelector("[data-kfics-comment-count]").textContent = textarea.value.length + " / 2000"; });
      listen(form, "submit", function (event) {
        event.preventDefault();
        if (posting) return;
        var body = String(textarea.value || "").trim(), viewer;
        if (!body || body.length > 2000) {
          commentStatus.textContent = "Comments must be between 1 and 2,000 characters.";
          return;
        }
        try { requireReady(); viewer = signedInUser(); } catch (errorAuth) { commentStatus.textContent = errorAuth.message; return; }
        var payload = { story_id: storyId, author_id: viewer.id, body: body }, wasReply = !!reply;
        if (reply) payload.parent_id = numericId(reply.id);
        setPosting(true); commentStatus.textContent = wasReply ? "Posting reply…" : "Posting comment…";
        compatRequest("/rest/v1/story_comments", "POST", payload, "return=representation", function (error) {
          setPosting(false);
          if (error) commentStatus.textContent = error.message;
          else {
            textarea.value = ""; reply = null; updateReply();
            wrap.querySelector("[data-kfics-comment-count]").textContent = "0 / 2000";
            refresh();
            commentStatus.textContent = wasReply ? "Reply posted." : "Comment posted.";
            refreshBadgesAndStats();
          }
        });
      });
    }
    return { element: wrap, refreshComments: refresh, saveBookmark: function () { return saveBookmark(storyId); }, removeBookmark: function () { return removeBookmark(storyId); } };
  }

  window.KficsBookTools = {
    ageLabels: labels.slice(), mountAgeLabel: mountAgeLabel, agePayload: agePayload,
    publicImageUrl: publicImageUrl, uploadImage: uploadImage, deleteImage: deleteImage, rpc: function (name, args) { if (!/^[a-z0-9_]+$/.test(name)) return Promise.reject(new Error("Invalid K-fics request.")); return request("/rest/v1/rpc/" + name, "POST", args || {}, null); },
    saveBookmark: saveBookmark, removeBookmark: removeBookmark, getLibraryEntry: getLibraryEntry,
    saveProgress: saveProgress, listComments: listComments, postComment: postComment,
    deleteComment: deleteComment, postCommentCompat: postCommentCompat, listRecentComments: listRecentComments, mountBookTools: mountBookTools
  };
})(window, document);
