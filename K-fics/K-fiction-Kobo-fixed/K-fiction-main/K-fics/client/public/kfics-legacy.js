(function () {
  "use strict";
  var config = window.__KFICS_CONFIG__ || {};
  var url = config.url || "";
  var key = config.key || "";
  var sessionKey = "kfics.session";
  var session = readSession();

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return (root || document).querySelectorAll(selector); }
  function readSession() { try { return JSON.parse(window.localStorage.getItem(sessionKey) || "null"); } catch (e) { return null; } }
  function saveSession(value) { session = value; if (value) window.localStorage.setItem(sessionKey, JSON.stringify(value)); else window.localStorage.removeItem(sessionKey); }
  function configured() { return !!(url && key && url.indexOf("%VITE_") !== 0 && key.indexOf("%VITE_") !== 0); }
  function esc(value) { return String(value || "").replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[c]; }); }
  function renderStoryContent(raw, target) {
    var source = String(raw == null ? "" : raw);
    var allowed = { a:1, b:1, strong:1, i:1, em:1, u:1, s:1, del:1, ins:1, sub:1, sup:1, p:1, br:1, hr:1, blockquote:1, ul:1, ol:1, li:1, pre:1, code:1, h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, small:1, mark:1, span:1, div:1, dl:1, dt:1, dd:1, abbr:1, cite:1, q:1, table:1, thead:1, tbody:1, tfoot:1, tr:1, th:1, td:1, caption:1, marquee:1 };
    var blocked = { script:1, style:1, iframe:1, frame:1, frameset:1, object:1, embed:1, applet:1, svg:1, math:1, template:1, noscript:1, form:1, input:1, button:1, textarea:1, select:1, option:1, video:1, audio:1, source:1, link:1, meta:1, base:1 };

    function copyChildren(from, to) {
      var child = from.firstChild;
      while (child) {
        var next = child.nextSibling;
        copyNode(child, to);
        child = next;
      }
    }
    function copyNode(node, parent) {
      if (node.nodeType === 3) {
        parent.appendChild(document.createTextNode(node.nodeValue || ""));
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = String(node.nodeName || "").toLowerCase();
      if (blocked[tag]) return;
      if (!allowed[tag]) {
        copyChildren(node, parent);
        return;
      }
      var clean = document.createElement(tag);
      if (tag === "a") {
        var href = node.getAttribute("href") || "";
        var compact = href.replace(/[\u0000-\u0020\u007f]/g, "").toLowerCase();
        if (/^(https?:\/\/|mailto:|#|\/(?!\/))/.test(compact)) {
          clean.setAttribute("href", href);
          clean.setAttribute("rel", "noopener noreferrer");
        }
      }
      if (tag === "marquee") {
        var direction = node.getAttribute("direction"), behavior = node.getAttribute("behavior"), numeric;
        if (/^(left|right|up|down)$/i.test(direction || "")) clean.setAttribute("direction", direction.toLowerCase());
        if (/^(scroll|slide|alternate)$/i.test(behavior || "")) clean.setAttribute("behavior", behavior.toLowerCase());
        numeric = parseInt(node.getAttribute("loop"), 10); if (numeric >= 1 && numeric <= 100) clean.setAttribute("loop", String(numeric));
        numeric = parseInt(node.getAttribute("scrollamount"), 10); if (numeric >= 1 && numeric <= 20) clean.setAttribute("scrollamount", String(numeric));
        numeric = parseInt(node.getAttribute("scrolldelay"), 10); if (numeric >= 20 && numeric <= 1000) clean.setAttribute("scrolldelay", String(numeric));
      }
      parent.appendChild(clean);
      copyChildren(node, clean);
    }

    while (target.firstChild) target.removeChild(target.firstChild);
    if (!source) return;

    /*
     * Use a detached DIV rather than DOMParser. Some older e-reader browsers
     * implement DOMParser incompletely, especially for the text/html MIME type.
     * Sanitise the resulting nodes before attaching anything to the page.
     */
    if (/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\s*\/?>/i.test(source)) {
      try {
        var holder = document.createElement("div");
        holder.innerHTML = source;
        copyChildren(holder, target);
        if (target.firstChild) return;
      } catch (ignore) {
        /* Fall through to safe plain-text paragraph rendering. */
      }
    }

    /* Plain text path: preserve paragraph breaks and never interpret markup. */
    var paragraphs = source.replace(/\r\n?/g, "\n").split(/\n\s*\n/);
    var i, p, lines;
    for (i = 0; i < paragraphs.length; i++) {
      if (!paragraphs[i].replace(/\s/g, "")) continue;
      p = document.createElement("p");
      lines = paragraphs[i].split("\n");
      var j;
      for (j = 0; j < lines.length; j++) {
        if (j) p.appendChild(document.createElement("br"));
        p.appendChild(document.createTextNode(lines[j]));
      }
      target.appendChild(p);
    }
  }

  function param(name) { var match = new RegExp("[?&]" + name + "=([^&]*)").exec(window.location.search); return match ? decodeURIComponent(match[1]) : ""; }
  function authHeaders(xhr, extra) { xhr.setRequestHeader("apikey", key); xhr.setRequestHeader("Authorization", "Bearer " + (session && session.access_token ? session.access_token : key)); xhr.setRequestHeader("Content-Type", "application/json"); if (extra) for (var name in extra) xhr.setRequestHeader(name, extra[name]); }
  function refreshSession(done) {
    if (!session || !session.refresh_token) {
      saveSession(null);
      done(new Error("Your sign-in expired. Please sign in again."));
      return;
    }
    var xhr = new XMLHttpRequest();
    xhr.open("POST", url + "/auth/v1/token?grant_type=refresh_token", true);
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var body = null;
      try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) { body = null; }
      if (xhr.status >= 200 && xhr.status < 300 && body && body.access_token) {
        saveSession(body);
        done(null);
      } else {
        var message = body && (body.message || body.error_description || body.msg || body.hint);
        if (xhr.status === 400 || xhr.status === 401) saveSession(null);
        done(new Error(message || (xhr.status === 400 || xhr.status === 401 ? "Your sign-in expired. Please sign in again." : "Could not refresh your sign-in. Check the connection and try again.")));
      }
    };
    xhr.send(JSON.stringify({ refresh_token: session.refresh_token }));
  }
  function request(path, method, data, extra, done) {
    function send(retried) {
      var xhr = new XMLHttpRequest();
      xhr.open(method || "GET", url + path, true);
      authHeaders(xhr, extra);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4) return;
        var body = null;
        try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) { body = xhr.responseText; }
        if (xhr.status >= 200 && xhr.status < 300) { done(null, body); return; }
        if (xhr.status === 401 && !retried && session && session.refresh_token) {
          refreshSession(function (refreshError) { if (refreshError) done(refreshError); else send(true); });
          return;
        }
        done(new Error((body && (body.message || body.error_description || body.msg || body.hint)) || "The K-fics service returned an error."));
      };
      xhr.send(data ? JSON.stringify(data) : null);
    }
    send(false);
  }
  function notice(message, kind) { var box = $("[data-notice]"); if (!box) { box = document.createElement("div"); box.setAttribute("data-notice", ""); var main = $("main"); if (main) main.insertBefore(box, main.firstChild); } box.className = "account-" + (kind || "message"); box.textContent = message; }
  function authUi() {
    var navs = $$(".top-actions"), i, nav, signIn, primary, out;
    for (i = 0; i < navs.length; i++) { nav = navs[i]; signIn = nav.querySelector('a[href="/account"]'); primary = nav.querySelector(".top-write"); if (signIn && signIn.textContent.toLowerCase().indexOf("sign in") >= 0) signIn.style.display = session ? "none" : ""; if (primary) { primary.textContent = session ? "Write a story" : "Create account"; primary.href = session ? "/write?v=bc23d1d" : "/account?mode=signup"; } if (session && !nav.querySelector("[data-signout]")) { out = document.createElement("button"); out.className = "button button-quiet"; out.type = "button"; out.setAttribute("data-signout", ""); out.textContent = "Sign out"; out.onclick = function () { saveSession(null); window.location.reload(); }; nav.appendChild(out); } }
  }
  function cover(story, small) { var style = /^(coral|sage|blue|plum|gold)$/.test(story.cover_style) ? story.cover_style : "coral"; return '<div class="story-cover cover-' + style + (small ? " cover-small" : "") + '"><span class="cover-letter">' + esc((story.title || "K").charAt(0).toUpperCase()) + '</span><span class="cover-ornament">✦</span><span class="cover-baseline">' + esc(story.title || "K-FICS") + "</span></div>"; }
  function loadHome(done) {
    var section = $("#discover"), shelf, grid;
    if (!section || !configured()) { if (done) done(new Error("The story shelf is not available.")); return; }
    request("/rest/v1/stories?select=*,profiles(display_name)&status=eq.published&order=updated_at.desc", "GET", null, null, function (error, stories) {
      if (error) { if (done) done(error); return; }
      stories = stories || [];
      shelf = $(".empty-shelf", section); grid = $(".story-grid", section);
      if (!stories.length) {
        if (grid) {
          shelf = document.createElement("div"); shelf.className = "empty-shelf";
          shelf.innerHTML = '<div class="empty-shelf-mark">♧</div><span class="section-kicker">A BLANK SHELF, FOR NOW</span><h3>The first story starts with you.</h3><p>There are no published stories here yet. Be the person who puts the first one on the shelf.</p><a class="button button-coral" href="/write?v=bc23d1d">Write the first story <span>→</span></a>';
          grid.parentNode.replaceChild(shelf, grid);
        }
        if (done) done(null, stories);
        return;
      }
      var html = "", i, story;
      for (i = 0; i < stories.length; i++) {
        story = stories[i];
        html += '<a class="story-card" href="/story?id=' + encodeURIComponent(story.id) + '" data-story-card data-search="' + esc((story.title + " " + story.summary + " " + story.genre + " " + (story.profiles && story.profiles.display_name ? story.profiles.display_name : "")).toLowerCase()) + '">' + cover(story, false) + '<div class="story-card-copy"><span class="eyebrow">' + esc(story.genre || "Story") + '</span><h3>' + esc(story.title) + '</h3><p>' + esc(story.summary || "A story from the K-fics shelf.") + '</p><div class="story-meta"><span>Read</span><span>Open →</span></div></div></a>';
      }
      if (grid) grid.innerHTML = html;
      else { grid = document.createElement("div"); grid.className = "story-grid"; grid.innerHTML = html; if (shelf) shelf.parentNode.replaceChild(grid, shelf); }
      reapplyFilter();
      if (done) done(null, stories);
    });
  }
  function wireRefresh() {
    var button = $("[data-refresh-stories]"), status = $("[data-refresh-status]");
    if (!button) return;
    button.onclick = function () {
      button.disabled = true; button.textContent = "REFRESHING...";
      if (status) status.textContent = "Checking for new published stories...";
      loadHome(function (error, stories) {
        button.disabled = false; button.textContent = "REFRESH";
        if (status) status.textContent = error ? "Could not refresh. Try again." : "Updated: " + stories.length + " published stories.";
        if (error) notice(error.message, "error");
      });
    };
  }
  function loadStory() {
    var root = $("[data-story-page]");
    if (!root) return;
    var id = param("id");
    if (!id) { notice("Choose a published story from the discovery shelf.", "message"); return; }
    if (!configured()) { notice("Stories are unavailable right now.", "error"); return; }
    request("/rest/v1/stories?select=*,profiles(display_name)&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
      if (error || !rows || !rows[0]) { notice(error ? error.message : "This story could not be found.", "error"); return; }
      var story = rows[0], author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "";
      root.querySelector("[data-story-cover]").innerHTML = cover(story, false);
      root.querySelector("[data-story-genre]").textContent = story.genre || "";
      root.querySelector("[data-story-title]").textContent = story.title || "Story";
      root.querySelector("[data-story-summary]").textContent = story.summary || "";
      document.title = (story.title || "Story") + " — K-fics";
      var byline = $("[data-story-byline]", root);
      if (author) { root.querySelector("[data-story-author]").textContent = author; if (byline) { byline.hidden = false; byline.style.display = ""; } }
      var links = root.querySelectorAll("[data-story-link]"), i;
      for (i = 0; i < links.length; i++) { links[i].href = "/read?storyId=" + encodeURIComponent(story.id); links[i].hidden = false; links[i].style.display = ""; }
      request("/rest/v1/chapters?select=id,title,chapter_order&story_id=eq." + encodeURIComponent(story.id) + "&order=chapter_order.asc", "GET", null, null, function (chapterError, chapters) {
        var list = root.querySelector(".chapter-list"), html = "", j, count = chapters ? chapters.length : 0;
        var countBubble = $("[data-chapter-count]", root), chapterSummary = $("[data-story-chapters]", root);
        if (countBubble) countBubble.textContent = String(count);
        if (chapterSummary) chapterSummary.textContent = count + (count === 1 ? " chapter" : " chapters");
        if (chapterError || !chapters) { notice(chapterError ? chapterError.message : "Chapters could not be loaded.", "error"); return; }
        for (j = 0; j < chapters.length; j++) html += '<a class="chapter-row" href="/read?storyId=' + encodeURIComponent(story.id) + '&chapterId=' + encodeURIComponent(chapters[j].id) + '"><span class="chapter-number">' + (j + 1) + '</span><span class="chapter-title">' + esc(chapters[j].title) + '</span><span class="chapter-open">Read →</span></a>';
        list.innerHTML = html || '<div class="empty-inline">No chapters have been published yet.</div>';
      });
    });
  }
  function loadReader() {
    var root = $("[data-reader-page]");
    if (!root) return;
    var storyId = param("storyId"), chapterId = param("chapterId");
    if (!storyId) { notice("Choose a chapter from a published story.", "message"); return; }
    if (!configured()) { notice("Stories are unavailable right now.", "error"); return; }
    var query = "/rest/v1/chapters?select=*,stories(title,author_id,profiles(display_name))&story_id=eq." + encodeURIComponent(storyId) + (chapterId ? "&id=eq." + encodeURIComponent(chapterId) : "") + "&order=chapter_order.asc&limit=1";
    request(query, "GET", null, null, function (error, rows) {
      if (error || !rows || !rows[0]) { notice(error ? error.message : "This chapter could not be found.", "error"); return; }
      var chapter = rows[0], story = chapter.stories || {}, author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "";
      var order = Number(chapter.chapter_order) || 1;
      root.querySelector("[data-reader-story]").textContent = story.title || "Story";
      root.querySelector("[data-reader-title]").textContent = chapter.title || ("Chapter " + order);
      root.querySelector("[data-reader-chapter-label]").textContent = "CHAPTER " + order;
      root.querySelector("[data-reader-position]").textContent = "Chapter " + order;
      document.title = (chapter.title || "Chapter") + " — " + (story.title || "K-fics");
      var byline = $("[data-reader-byline]", root);
      if (author) { root.querySelector("[data-reader-author]").textContent = author; if (byline) { byline.hidden = false; byline.style.display = ""; } }
      var storyLinks = $$("[data-reader-story-link]", root);
      for (i = 0; i < storyLinks.length; i++) { storyLinks[i].href = "/story?id=" + encodeURIComponent(story.id || storyId); storyLinks[i].hidden = false; storyLinks[i].style.display = ""; }
      renderStoryContent(chapter.content || "", root.querySelector("[data-reader-copy]"));
    });
  }
  function loadLibrary() { var root = $("[data-library-page]"); if (!root || !session || !configured()) return; request("/rest/v1/library_entries?select=story_id,stories(*)&user_id=eq." + session.user.id + "&order=updated_at.desc", "GET", null, null, function (error, entries) { if (error || !entries || !entries.length) return; var grid = document.createElement("div"); grid.className = "library-list"; var html = "", i, story; for (i = 0; i < entries.length; i++) { story = entries[i].stories || {}; html += '<a class="library-card" href="/story?id=' + entries[i].story_id + '">' + cover(story, true) + '<div class="library-card-copy"><span class="eyebrow">' + esc(story.genre || "Story") + '</span><h3>' + esc(story.title || "Saved story") + '</h3><p>' + esc(story.summary || "") + '</p><div class="library-meta">Saved to your library</div></div><span class="chapter-open">Open →</span></a>'; } grid.innerHTML = html; root.querySelector(".empty-shelf").parentNode.replaceChild(grid, root.querySelector(".empty-shelf")); }); }
  function accountMode(form, mode) {
    var signup = mode === "signup", title = $(".account-card h1"), intro = $(".account-card > p"), submit = $(".account-submit", form), switcher = $(".account-links button:first-child"), nameLabel = $("[data-username-field]", form), nameInput = form.elements.username;
    if (!title) return;
    title.textContent = signup ? "Make your corner." : "Your corner awaits.";
    intro.textContent = signup ? "Create an account to save stories, track your reading, and start writing." : "Sign in to keep your library close and continue writing whenever inspiration calls.";
    submit.textContent = signup ? "Create account →" : "Sign in →";
    switcher.textContent = signup ? "Already have an account? Sign in" : "Create an account";
    if (nameLabel) nameLabel.style.display = signup ? "" : "none";
    if (nameInput) nameInput.required = signup;
  }
  function handleAccount(form) {
    var mode = param("mode") === "signup" ? "signup" : "signin";
    accountMode(form, mode);
    $(".account-links button:first-child").onclick = function () { mode = mode === "signup" ? "signin" : "signup"; accountMode(form, mode); };
    $(".account-links button:last-child").onclick = function () { var email = form.elements.email.value; if (!email) { notice("Enter your email first.", "error"); return; } request("/auth/v1/recover", "POST", { email: email }, null, function (error) { notice(error ? error.message : "Check your email for a reset link.", error ? "error" : "message"); }); };
    form.onsubmit = function (event) {
      event.preventDefault();
      var email = form.elements.email.value, password = form.elements.password.value, endpoint = mode === "signup" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password", payload = { email: email, password: password };
      if (mode === "signup") {
        var username = String(form.elements.username.value || "").trim();
        if (!username) { notice("Choose a username before creating your account.", "error"); return; }
        payload.data = { username: username, display_name: username };
      }
      request(endpoint, "POST", payload, null, function (error, body) {
        if (error) { notice(error.message, "error"); return; }
        if (mode === "signup" && !body.access_token) { notice("Account created. Check your email to confirm it, then sign in.", "message"); mode = "signin"; accountMode(form, mode); return; }
        saveSession(body); authUi(); notice("Signed in. Your K-fics corner is ready.", "message"); window.setTimeout(function () { window.location.href = "/"; }, 500);
      });
    };
  }
  function accountUi() {
    var form = $(".account-form"), profileForm = $("[data-profile-form]"), links = $(".account-links");
    if (!profileForm) return;
    if (form) form.style.display = session ? "none" : "";
    profileForm.style.display = session ? "" : "none";
    if (links) links.style.display = session ? "none" : "";
    if (session) { $(".section-kicker").textContent = "YOUR PROFILE"; $(".account-card h1").textContent = "Your username."; $(".account-card > p").textContent = "This name appears as the author on every story you write."; }
  }
  function handleProfile(form) {
    if (!session || !session.user) return;
    var input = form.elements.display_name, user = session.user, metadata = user.user_metadata || {}, metadataName = String(metadata.username || metadata.display_name || "").trim(), emailName = String(user.email || "").split("@")[0], currentPath = "/rest/v1/profiles?select=display_name&id=eq." + encodeURIComponent(user.id);
    request(currentPath, "GET", null, null, function (error, rows) {
      if (error) { notice(error.message, "error"); return; }
      var current = rows && rows[0] ? String(rows[0].display_name || "") : "";
      if (metadataName && (!current || current === emailName || current === "K-fics reader")) {
        request("/rest/v1/profiles?id=eq." + encodeURIComponent(user.id), "PATCH", { display_name: metadataName }, null, function (updateError) {
          if (updateError) notice(updateError.message, "error"); else input.value = metadataName;
        });
      } else input.value = current || metadataName || emailName || "";
    });
    form.onsubmit = function (event) {
      event.preventDefault();
      var displayName = String(input.value || "").trim();
      if (!displayName) { notice("Enter a username first.", "error"); return; }
      request("/rest/v1/profiles?id=eq." + encodeURIComponent(user.id), "PATCH", { display_name: displayName }, null, function (error) {
        notice(error ? error.message : "Username saved. It will appear on your stories.", error ? "error" : "message");
      });
    };
  }
  function handleWrite(form) {
    var publish = $("[data-publish-story]"), picker = $("[data-existing-story]", form), chapterCount = 0, storyId = "", selectedStatus = "draft";
    var chapterCountLabel = $("[data-chapter-count]"), chapterHeading = $("[data-chapter-heading]"), chapterHelp = $("[data-chapter-help]"), savedList = $("[data-saved-chapters]"), saveButton = form.querySelector('button[type="submit"]');
    function updateChapterUi() {
      if (chapterCountLabel) chapterCountLabel.textContent = chapterCount + (chapterCount === 1 ? " chapter" : " chapters");
      if (chapterHeading) chapterHeading.textContent = chapterCount ? "Add another chapter" : "First chapter";
      if (chapterHelp) chapterHelp.textContent = chapterCount ? "The next chapter will be numbered " + (chapterCount + 1) + "." : "Start wherever feels right.";
      if (saveButton) saveButton.textContent = chapterCount ? "Save chapter →" : "Save draft →";
      if (publish) { publish.disabled = !storyId || !chapterCount || selectedStatus === "published"; publish.textContent = selectedStatus === "published" ? "Published ✓" : "Publish story →"; }
    }
    function showChapters(chapters) {
      var html = "", i;
      chapterCount = 0;
      for (i = 0; chapters && i < chapters.length; i++) { var order = Number(chapters[i].chapter_order) || (i + 1); if (order > chapterCount) chapterCount = order; html += '<div><span>' + order + '</span><strong>' + esc(chapters[i].title || ("Chapter " + order)) + '</strong></div>'; }
      if (savedList) savedList.innerHTML = html || "";
      updateChapterUi();
    }
    function loadStory(id, story) {
      storyId = id; selectedStatus = story.status || "draft"; showChapters([]);
      form.elements.title.value = story.title || ""; form.elements.summary.value = story.summary || "";
      if (story.genre) { var genreFound = false, genreIndex; for (genreIndex = 0; genreIndex < form.elements.genre.options.length; genreIndex++) if (form.elements.genre.options[genreIndex].value === story.genre) genreFound = true; if (!genreFound) { var genreOption = document.createElement("option"); genreOption.value = story.genre; genreOption.text = story.genre; form.elements.genre.appendChild(genreOption); } }
      form.elements.genre.value = story.genre || "Contemporary";
      request("/rest/v1/chapters?select=id,title,chapter_order&story_id=eq." + encodeURIComponent(id) + "&order=chapter_order.asc", "GET", null, null, function (error, chapters) {
        if (error) { notice(error.message, "error"); return; }
        showChapters(chapters || []);
      });
      updateChapterUi();
    }
    function loadWriterStories() {
      if (!session || !picker) return;
      request("/rest/v1/stories?select=id,title,summary,genre,status&author_id=eq." + encodeURIComponent(session.user.id) + "&order=updated_at.desc", "GET", null, null, function (error, stories) {
        if (error) { notice(error.message, "error"); return; }
        var i, option, wanted = param("story");
        for (i = 0; stories && i < stories.length; i++) {
          option = document.createElement("option"); option.value = stories[i].id; option.text = stories[i].title + (stories[i].status === "published" ? " (published)" : " (draft)"); picker.appendChild(option);
        }
        if (wanted) {
          for (i = 0; i < stories.length; i++) if (String(stories[i].id) === wanted) { picker.value = wanted; loadStory(stories[i].id, stories[i]); break; }
        }
      });
    }
    if (picker) picker.onchange = function () {
      var id = picker.value, i;
      if (!id) {
        storyId = ""; selectedStatus = "draft"; showChapters([]);
        form.elements.title.value = ""; form.elements.summary.value = ""; form.elements.genre.value = "Choose a genre";
        form.elements.chapter_title.value = ""; form.elements.content.value = "";
        updateChapterUi(); return;
      }
      for (i = 0; i < picker.options.length; i++) if (picker.options[i].value === id) {
        request("/rest/v1/stories?select=id,title,summary,genre,status&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
          if (error || !rows || !rows[0]) { notice(error ? error.message : "That story could not be loaded.", "error"); return; }
          loadStory(rows[0].id, rows[0]);
        }); break;
      }
    };
    if (publish) publish.onclick = function () {
      if (!storyId || !chapterCount) { notice("Save at least one chapter before publishing.", "error"); return; }
      request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId), "PATCH", { status: "published" }, { Prefer: "return=representation" }, function (error) {
        if (error) { notice(error.message, "error"); return; }
        selectedStatus = "published"; updateChapterUi(); notice("Published. Everyone can now read this story.", "message");
      });
    };
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!session) { notice("Sign in before saving a story.", "error"); return; }
      if (form.elements.genre.value === "Choose a genre") { notice("Choose a genre before saving.", "error"); return; }
      var metadata = { title: form.elements.title.value.trim(), summary: form.elements.summary.value.trim(), genre: form.elements.genre.value };
      function addChapter() {
        request("/rest/v1/chapters?select=chapter_order&story_id=eq." + encodeURIComponent(storyId) + "&order=chapter_order.desc&limit=1", "GET", null, null, function (orderError, rows) {
          if (orderError) { notice(orderError.message, "error"); return; }
          var order = rows && rows.length ? Number(rows[0].chapter_order) + 1 : 1;
          request("/rest/v1/chapters", "POST", { story_id: Number(storyId), title: form.elements.chapter_title.value.trim() || ("Chapter " + order), content: form.elements.content.value.trim(), chapter_order: order }, null, function (chapterError, created) {
            if (chapterError) { notice(chapterError.message, "error"); return; }
            chapterCount = order;
            if (savedList) { var row = document.createElement("div"), number = document.createElement("span"), title = document.createElement("strong"); number.textContent = String(order); title.textContent = form.elements.chapter_title.value.trim() || ("Chapter " + order); row.appendChild(number); row.appendChild(title); savedList.appendChild(row); }
            selectedStatus = selectedStatus || "draft"; updateChapterUi();
            form.elements.chapter_title.value = ""; form.elements.content.value = "";
            if ($("[data-word-count]")) $("[data-word-count]").textContent = "0 words";
            notice("Chapter " + order + " saved. Add another chapter or publish when you’re ready.", "message");
          });
        });
      }
      function saveStoryDetails() {
        if (storyId) {
          request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId), "PATCH", metadata, null, function (error) {
            if (error) { notice(error.message, "error"); return; }
            addChapter();
          });
        } else {
          var story = { author_id: session.user.id, title: metadata.title, summary: metadata.summary, genre: metadata.genre, status: "draft", cover_style: "coral" };
          request("/rest/v1/stories", "POST", story, { Prefer: "return=representation" }, function (error, rows) {
            if (error || !rows || !rows[0]) { notice(error ? error.message : "Unable to save the draft.", "error"); return; }
            storyId = rows[0].id; selectedStatus = "draft";
            if (picker) { var option = document.createElement("option"); option.value = storyId; option.text = metadata.title + " (draft)"; picker.appendChild(option); picker.value = String(storyId); }
            addChapter();
          });
        }
      }
      if (!metadata.title || !metadata.summary || !form.elements.content.value.trim()) { notice("Add a title, summary and chapter text before saving.", "error"); return; }
      saveStoryDetails();
    };
    var content = form.elements.content, wordCount = $("[data-word-count]");
    if (content && wordCount) content.oninput = function () { var words = content.value.trim() ? content.value.trim().split(/\s+/).length : 0; wordCount.textContent = words + (words === 1 ? " word" : " words"); };
    loadWriterStories(); updateChapterUi();
  }
  function filterCards(raw) {
    var text = String(raw || "").toLowerCase().replace(/^\s+|\s+$/g, ""), cards = $$("[data-story-card]"), j, shown = 0, status = $("[data-search-status]");
    for (j = 0; j < cards.length; j++) { var hit = !text || cards[j].getAttribute("data-search").indexOf(text) >= 0; cards[j].style.display = hit ? "" : "none"; if (hit) shown++; }
    if (status) status.textContent = text && cards.length ? (shown ? "Showing " + shown + " of " + cards.length + " stories." : "No stories match “" + raw + "”.") : "";
  }
  function reapplyFilter() { var input = $(".browse-search input"); if (input) filterCards(input.value); }
  function wireSearch() {
    var forms = $$(".top-search-wrap, .browse-search"), i, input = $(".browse-search input"), q = param("q").replace(/\+/g, " ");
    for (i = 0; i < forms.length; i++) forms[i].onsubmit = function (event) { event.preventDefault(); var field = this.querySelector("input"); filterCards(field ? field.value : ""); };
    if (input && q) input.value = q;
  }
  /* The landing page has two views on one URL: "/" (welcome) and "/#discover" (browse + search). */
  function isDiscoverView() { return /^#discover/.test(window.location.hash) || (!!$("#discover") && !!param("q")); }
  function routeHome() {
    if (!$("#discover") || !$(".home-only")) return;
    var on = isDiscoverView(), cls = (document.body.className || "").replace(/(^|\s)view-discover(?=\s|$)/g, "");
    document.body.className = cls + (on ? " view-discover" : "");
    markNav(on ? "discover" : "home");
    window.scrollTo(0, 0);
  }
  function wireRouting() {
    if (!$("#discover") || !$(".home-only")) return;
    window.onhashchange = routeHome;
    var links = $$('a[href="#discover"], a[href="/#discover"]'), i;
    for (i = 0; i < links.length; i++) links[i].onclick = function () { window.setTimeout(routeHome, 0); };
  }
  function markNav(name) {
    var links = $$("[data-site-nav] a"), i;
    for (i = 0; i < links.length; i++) {
      var on = links[i].getAttribute("data-nav") === name;
      links[i].className = on ? "current" : "";
      if (on) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current");
    }
  }
  /* Profile (cached per page) — also tells the nav whether to show the Admin link. */
  var profileState = { loaded: false, loading: false, value: null, waiting: [] };
  function myProfile(done) {
    if (!session || !session.user) { done(null, null); return; }
    if (profileState.loaded) { done(null, profileState.value); return; }
    profileState.waiting.push(done);
    if (profileState.loading) return;
    profileState.loading = true;
    request("/rest/v1/profiles?select=id,display_name,is_admin,is_owner&id=eq." + encodeURIComponent(session.user.id) + "&limit=1", "GET", null, null, function (error, rows) {
      profileState.loading = false; profileState.loaded = true; profileState.value = !error && rows && rows[0] ? rows[0] : null;
      var waiting = profileState.waiting; profileState.waiting = [];
      for (var k = 0; k < waiting.length; k++) waiting[k](error, profileState.value);
    });
  }
  function showAdminLink() {
    var links = $$("[data-nav-admin]");
    if (!links.length || !session) return;
    myProfile(function (error, profile) {
      if (error || !profile || !(profile.is_admin || profile.is_owner)) return;
      for (var i = 0; i < links.length; i++) links[i].style.display = "";
    });
  }
  /* Announcements from the admin panel */
  function dismissedIds() { try { return JSON.parse(window.localStorage.getItem("kfics.dismissed") || "[]"); } catch (e) { return []; } }
  function dismissId(id) { var list = dismissedIds(); list.push(id); try { window.localStorage.setItem("kfics.dismissed", JSON.stringify(list.slice(-50))); } catch (e) {} }
  function safePath(path) { return typeof path === "string" && /^\/(?!\/)[A-Za-z0-9\/_#?=&.-]*$/.test(path); }
  function showAnnouncements() {
    var slot = $("[data-announcements]");
    if (!slot) return;
    request("/rest/v1/announcements?select=id,title,body,link_path,link_label,created_at&order=created_at.desc&limit=5", "GET", null, null, function (error, rows) {
      if (error || !rows) return;
      var hidden = dismissedIds(), shown = 0, i, j, row, box, h, body, paras, p, a, btn;
      while (slot.firstChild) slot.removeChild(slot.firstChild);
      for (i = 0; i < rows.length && shown < 3; i++) {
        row = rows[i]; if (hidden.indexOf(row.id) >= 0) continue;
        shown++; box = document.createElement("section"); box.className = "announcement"; box.setAttribute("role", "note");
        h = document.createElement("strong"); h.textContent = row.title; box.appendChild(h);
        paras = String(row.body || "").split(/\n+/);
        for (j = 0; j < paras.length; j++) if (paras[j]) { p = document.createElement("p"); p.textContent = paras[j]; box.appendChild(p); }
        if (safePath(row.link_path)) { a = document.createElement("a"); a.className = "button button-outline"; a.href = row.link_path; a.textContent = row.link_label || "Open"; box.appendChild(a); }
        btn = document.createElement("button"); btn.type = "button"; btn.className = "button button-quiet"; btn.textContent = "Dismiss";
        btn.onclick = (function (id, node) { return function () { dismissId(id); node.parentNode.removeChild(node); }; }(row.id, box));
        box.appendChild(btn); slot.appendChild(box);
      }
    });
  }
  /* Presence: signed-in pages ping every 2 minutes so admins can see who is online. */
  var beatBroken = false;
  function heartbeat() {
    if (beatBroken || !session || !session.user || window.document.hidden === true) return;
    var now = new Date().getTime(), last = 0;
    try { last = Number(window.localStorage.getItem("kfics.beat")) || 0; } catch (e) {}
    if (now - last < 50000) return;
    try { window.localStorage.setItem("kfics.beat", String(now)); } catch (e) {}
    request("/rest/v1/rpc/touch_presence", "POST", {}, null, function (error) { if (error && /could not find|does not exist|not found/i.test(error.message)) beatBroken = true; });
  }
  function init() {
    authUi(); accountUi(); wireRouting(); routeHome();
    if (!configured()) return;
    showAdminLink(); heartbeat(); window.setInterval(heartbeat, 120000); loadHome(); loadStory(); loadReader(); loadLibrary(); wireSearch(); wireRefresh(); showAnnouncements();
    var account = $(".account-form:not([data-profile-form])"), profile = $("[data-profile-form]"), writer = $("form[data-write-form]"); if (account) handleAccount(account); if (profile) handleProfile(profile); if (writer) handleWrite(writer);
  }
  window.KFICS = { request: request, esc: esc, notice: notice, param: param, configured: configured, getSession: function () { return session; }, saveSession: saveSession, myProfile: myProfile, safePath: safePath };
  init();
}());
