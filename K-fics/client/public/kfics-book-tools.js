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
    function send(retried) {
      var auth = session(), xhr = new XMLHttpRequest();
      xhr.open(method || "GET", baseUrl + path, true);
      xhr.setRequestHeader("apikey", apiKey);
      xhr.setRequestHeader("Authorization", "Bearer " + (auth && auth.access_token ? auth.access_token : apiKey));
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Accept", "application/json");
      if (prefer) xhr.setRequestHeader("Prefer", prefer);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var data = null;
        try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (ignore) { data = xhr.responseText; }
        if (xhr.status >= 200 && xhr.status < 300) { done(null, data); return; }
        if (xhr.status === 401 && !retried && auth && auth.refresh_token) {
          var refresh = new XMLHttpRequest();
          refresh.open("POST", baseUrl + "/auth/v1/token?grant_type=refresh_token", true);
          refresh.setRequestHeader("apikey", apiKey); refresh.setRequestHeader("Content-Type", "application/json");
          refresh.onreadystatechange = function () {
            if (refresh.readyState !== 4) return;
            var value = null;
            try { value = refresh.responseText ? JSON.parse(refresh.responseText) : null; } catch (ignoreRefresh) {}
            if (refresh.status >= 200 && refresh.status < 300 && value && value.access_token) {
              try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch (ignoreStorage) {}
              send(true);
            } else done(new Error(value && (value.message || value.error_description) || "Your sign-in expired."));
          };
          refresh.send(JSON.stringify({ refresh_token: auth.refresh_token })); return;
        }
        done(new Error(data && (data.message || data.details || data.hint) || "The K-fics service returned an error."));
      };
      xhr.send(body == null ? null : JSON.stringify(body));
    }
    try { send(false); } catch (error) { done(error); }
  }
  function query(value) { return encodeURIComponent(String(value)); }
  function esc(value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]; }); }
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
  function uploadImage(file, folder) {
    requireReady();
    if (!file || ["image/jpeg", "image/png", "image/webp"].indexOf(file.type) < 0) return Promise.reject(new Error("Choose a JPG, PNG or WebP image."));
    if (file.size > 5 * 1024 * 1024) return Promise.reject(new Error("Images must be 5 MB or smaller."));
    if (["avatars", "covers", "chapters"].indexOf(folder) < 0) return Promise.reject(new Error("That image location is not allowed."));
    var user = signedInUser(), ext = file.type === "image/jpeg" ? "jpg" : (file.type === "image/png" ? "png" : "webp");
    var random = Math.random().toString(36).slice(2) + Date.now().toString(36);
    var path = user.id + "/" + folder + "/" + random + "." + ext, auth = session();
    return window.fetch(baseUrl + "/storage/v1/object/kfics-media/" + encodeObjectPath(path), {
      method: "POST", headers: { apikey: apiKey, Authorization: "Bearer " + (auth.access_token || apiKey), "Content-Type": file.type, "x-upsert": "false", "cache-control": "3600" }, body: file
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

  function commentsPath(storyId) {
    return "/rest/v1/story_comments?select=id,story_id,author_id,username,body,created_at,profiles!story_comments_author_id_fkey(id,display_name,name_color,avatar_path,avatar_emoji,avatar_design,avatar_animation)&story_id=eq." + query(storyId) + "&order=created_at.asc,id.asc&limit=100";
  }
  function listComments(storyId) {
    return request(commentsPath(storyId), "GET");
  }
  function postComment(storyId, text) {
    requireReady();
    var body = String(text || "").trim();
    if (body.length < 1 || body.length > 2000) return Promise.reject(new Error("Comments must be between 1 and 2,000 characters."));
    return request("/rest/v1/story_comments", "POST", { story_id: Number(storyId), author_id: signedInUser().id, body: body }, "return=representation");
  }
  function deleteComment(commentId) {
    requireReady();
    return request("/rest/v1/story_comments?id=eq." + query(commentId), "DELETE", null, "return=minimal");
  }

  /* Inject book-scoped comments + bookmark controls into any container; no legacy-page dependencies. */
  function mountBookTools(container, story, options) {
    options = options || {};
    if (!container || !story || story.id == null) throw new Error("Provide a container and a story with an id.");
    var storyId = story.id, user = signedInUser(), wrap = document.createElement("section"), status = document.createElement("p");
    wrap.className = "kfics-book-tools";
    wrap.innerHTML = '<div class="kfics-tools-bookmark"><button type="button" data-kfics-bookmark></button><span data-kfics-bookmark-status role="status"></span></div>' +
      '<section class="kfics-comments" aria-label="Book comments"><h2>Book comments</h2><div data-kfics-comment-list aria-live="polite"></div>' +
      '<form data-kfics-comment-form><label>Leave a comment<textarea name="body" maxlength="2000" required rows="4"></textarea></label><div><span data-kfics-comment-count>0 / 2000</span><button type="submit">Post comment</button></div></form><p data-kfics-comment-status role="status"></p></section>';
    container.appendChild(wrap);
    var bookmark = wrap.querySelector("[data-kfics-bookmark]"), bookmarkStatus = wrap.querySelector("[data-kfics-bookmark-status]"), list = wrap.querySelector("[data-kfics-comment-list]"), form = wrap.querySelector("[data-kfics-comment-form]"), commentStatus = wrap.querySelector("[data-kfics-comment-status]"), textarea = form.elements.body;
    status.hidden = true;
    bookmark.textContent = user ? "♡ Save book" : "Sign in to save this book";
    bookmark.disabled = !user;
    if (story.status !== "published") { bookmark.hidden = true; form.hidden = true; commentStatus.textContent = "Comments and bookmarks are available on published books."; }
    if (!user) { form.hidden = true; commentStatus.textContent = "Sign in to leave a comment."; }

    function renderComments(rows) {
      var html = "", viewer = signedInUser(), isOwner = viewer && String(story.author_id) === String(viewer.id), i, row, canDelete;
      for (i = 0; i < rows.length; i++) {
        row = rows[i]; canDelete = viewer && (String(row.author_id) === String(viewer.id) || isOwner);
        html += '<article class="kfics-comment"><header><span class="kfics-comment-author"><span class="inline-author-avatar comment-author-avatar" data-comment-avatar="' + esc(row.id) + '" aria-hidden="true"></span><strong data-comment-name="' + esc(row.id) + '">' + esc(row.username) + '</strong></span><time datetime="' + esc(row.created_at) + '">' + esc(new Date(row.created_at).toLocaleString()) + '</time></header><p>' + esc(row.body) + '</p>' + (canDelete ? '<button type="button" data-kfics-delete="' + esc(row.id) + '">Remove</button>' : '') + '</article>';
      }
      list.innerHTML = html || '<p>No comments yet. Start the conversation.</p>';
      if (window.KficsAvatar) Array.prototype.forEach.call(list.querySelectorAll("[data-comment-avatar]"), function (avatar) {
        var comment;
        for (var index = 0; index < rows.length; index++) if (String(rows[index].id) === avatar.getAttribute("data-comment-avatar")) { comment = rows[index]; break; }
        if (comment) { var profile = comment.profiles && (Array.isArray(comment.profiles) ? comment.profiles[0] : comment.profiles); window.KficsAvatar.render(avatar, profile || { display_name: comment.username }, comment.username); }
      });
      if (window.KficsNameColors) Array.prototype.forEach.call(list.querySelectorAll("[data-comment-name]"), function (nameNode) {
        for (var index = 0; index < rows.length; index++) if (String(rows[index].id) === nameNode.getAttribute("data-comment-name")) { var profile = rows[index].profiles && (Array.isArray(rows[index].profiles) ? rows[index].profiles[0] : rows[index].profiles); if (profile) window.KficsNameColors.apply(nameNode, profile.name_color); break; }
      });
      Array.prototype.forEach.call(list.querySelectorAll("[data-kfics-delete]"), function (button) {
        button.addEventListener("click", function () {
          button.disabled = true;
          compatRequest("/rest/v1/story_comments?id=eq." + query(button.getAttribute("data-kfics-delete")), "DELETE", null, "return=minimal", function (error) {
            if (error) { button.disabled = false; commentStatus.textContent = error.message; } else refresh();
          });
        });
      });
    }
    function refresh() {
      compatRequest(commentsPath(storyId), "GET", null, null, function (error, rows) {
        if (error) list.textContent = error.message;
        else renderComments(rows || []);
      });
    }
    refresh();
    if (user) {
      try { getLibraryEntry(storyId).then(function (rows) {
        var saved = rows && rows.length > 0 && rows[0].is_bookmarked === true;
        bookmark.textContent = saved ? "✓ Saved to library" : "♡ Save book";
        bookmark.setAttribute("aria-pressed", saved ? "true" : "false");
        bookmark.onclick = function () {
          bookmark.disabled = true;
          (saved ? removeBookmark(storyId) : saveBookmark(storyId)).then(function () {
            saved = !saved; bookmark.textContent = saved ? "✓ Saved to library" : "♡ Save book";
            bookmark.setAttribute("aria-pressed", saved ? "true" : "false"); bookmarkStatus.textContent = saved ? "Book saved." : "Book removed from your library.";
          }).catch(function (error) { bookmarkStatus.textContent = error.message; }).then(function () { bookmark.disabled = false; });
        };
      }).catch(function (error) { bookmarkStatus.textContent = error.message; }); } catch (bookmarkError) { bookmarkStatus.textContent = "Library controls are unavailable in this browser."; }
      textarea.addEventListener("input", function () { wrap.querySelector("[data-kfics-comment-count]").textContent = textarea.value.length + " / 2000"; });
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        var submit = form.querySelector("button[type=submit]"), body = String(textarea.value || "").trim();
        submit.disabled = true;
        if (!body || body.length > 2000) {
          commentStatus.textContent = "Comments must be between 1 and 2,000 characters.";
          submit.disabled = false;
          return;
        }
        compatRequest("/rest/v1/story_comments", "POST", { story_id: Number(storyId), author_id: user.id, body: body }, "return=representation", function (error) {
          if (error) commentStatus.textContent = error.message;
          else {
            textarea.value = "";
            wrap.querySelector("[data-kfics-comment-count]").textContent = "0 / 2000";
            commentStatus.textContent = "Comment posted.";
            refresh();
          }
          submit.disabled = false;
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
    deleteComment: deleteComment, mountBookTools: mountBookTools
  };
})(window, document);
