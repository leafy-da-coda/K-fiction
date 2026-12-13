(function () {
  "use strict";
  var config = window.__KFICS_CONFIG__ || {};
  var url = config.url || "";
  var key = config.key || "";
  var sessionKey = "kfics.session";
  var session = readSession();
  var DEFAULT_READER_LIMITS = { wordsPerPage: 750, maxPagesPerChapter: 10 };
  var MIN_WORDS_PER_PAGE = 100, MAX_WORDS_PER_PAGE = 2000, MIN_PAGES_PER_CHAPTER = 1, MAX_PAGES_PER_CHAPTER = 50;
  var READER_LIMITS = { wordsPerPage: DEFAULT_READER_LIMITS.wordsPerPage, maxPagesPerChapter: DEFAULT_READER_LIMITS.maxPagesPerChapter };
  var clientDeviceToken = getClientDeviceToken();

  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return (root || document).querySelectorAll(selector); }
  function enableKoboNativeSelects() {
    if (!/kobo|nickel/i.test((window.navigator && window.navigator.userAgent) || "")) return;
    var root = document.documentElement;
    if (!root) return;
    var classes = " " + (root.className || "") + " ";
    if (classes.indexOf(" kobo-native-selects ") < 0) root.className = (root.className ? root.className + " " : "") + "kobo-native-selects";
  }
  function readSession() {
    var value = null;
    try { value = JSON.parse(window.localStorage.getItem(sessionKey) || "null"); } catch (e) { return null; }
    if (value && value.access_token && value.user && value.user.id) return value;
    if (value) try { window.localStorage.removeItem(sessionKey); } catch (ignore) {}
    return null;
  }
  function saveSession(value) { session = value; if (value) window.localStorage.setItem(sessionKey, JSON.stringify(value)); else window.localStorage.removeItem(sessionKey); }
  function requestSignOut(trigger) {
    if (!trigger) return;
    var returnTo = window.location.pathname + window.location.search + window.location.hash;
    window.location.href = "/signout.html?returnTo=" + encodeURIComponent(returnTo);
  }
  function configured() { return !!(url && key && url.indexOf("%VITE_") !== 0 && key.indexOf("%VITE_") !== 0); }
  function esc(value) { return String(value || "").replace(/[&<>"']/g, function (c) { return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;" })[c]; }); }
  function renderStoryContent(raw, target) {
    var source = String(raw || ""), allowed = { a:1, b:1, strong:1, i:1, em:1, u:1, s:1, del:1, ins:1, sub:1, sup:1, p:1, br:1, hr:1, blockquote:1, ul:1, ol:1, li:1, pre:1, code:1, h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, small:1, mark:1, span:1, div:1, dl:1, dt:1, dd:1, abbr:1, cite:1, q:1, table:1, thead:1, tbody:1, tfoot:1, tr:1, th:1, td:1, caption:1, marquee:1, address:1, article:1, aside:1, bdi:1, bdo:1, data:1, details:1, dfn:1, figcaption:1, figure:1, footer:1, header:1, kbd:1, label:1, main:1, nav:1, output:1, progress:1, rp:1, rt:1, ruby:1, samp:1, section:1, summary:1, time:1, var:1, wbr:1, acronym:1, big:1, center:1, fieldset:1, font:1, hgroup:1, legend:1, menu:1, meter:1, strike:1, tt:1, img:1 };
    var blocked = { script:1, style:1, iframe:1, frame:1, frameset:1, object:1, embed:1, applet:1, svg:1, math:1, template:1, noscript:1, form:1, input:1, button:1, textarea:1, select:1, option:1, video:1, audio:1, source:1, link:1, meta:1, base:1 };
    function copyChildren(from, to) {
      var child = from.firstChild;
      while (child) { copyNode(child, to); child = child.nextSibling; }
    }
    function copyNode(node, parent) {
      if (node.nodeType === 3) { parent.appendChild(document.createTextNode(node.nodeValue || "")); return; }
      if (node.nodeType !== 1) return;
      var tag = String(node.nodeName || "").toLowerCase();
      if (blocked[tag]) return;
      if (!allowed[tag]) { copyChildren(node, parent); return; }
      var clean = document.createElement(tag);
      if (tag === "span") {
        var rawStyle = node.getAttribute("style") || "", colorMatch = rawStyle.match(/(?:^|;)\s*color\s*:\s*(#[0-9a-f]{6})\s*(?:;|$)/i), fontMatch = rawStyle.match(/(?:^|;)\s*font-family\s*:\s*(Georgia,serif|Arial,sans-serif|monospace)\s*(?:;|$)/i);
        if (colorMatch) clean.setAttribute("style", "color:" + colorMatch[1].toLowerCase());
        if (fontMatch) clean.setAttribute("style", (clean.getAttribute("style") ? clean.getAttribute("style") + ";" : "") + "font-family:" + fontMatch[1]);
      }
      if (tag === "img") {
        var imagePath = node.getAttribute("src") || "", imageAlt = node.getAttribute("alt") || "";
        if (!/^kfics-media:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/chapters\/[A-Za-z0-9_-]+\.(jpg|png|webp)$/i.test(imagePath)) return;
        clean.setAttribute("src", url.replace(/\/$/, "") + "/storage/v1/object/public/kfics-media/" + encodeURIComponent(imagePath.slice("kfics-media:".length).split("/")[0]) + "/chapters/" + encodeURIComponent(imagePath.split("/").pop()));
        clean.setAttribute("alt", imageAlt.slice(0, 200)); clean.setAttribute("loading", "lazy");
      }
      if (tag === "a") {
        var href = node.getAttribute("href") || "", compact = href.replace(/[\u0000-\u0020\u007f]/g, "").toLowerCase();
        if (/^(https?:\/\/|mailto:|#|\/(?!\/))/.test(compact)) clean.setAttribute("href", href);
      }
      if (tag === "marquee") {
        var direction = node.getAttribute("direction"), behavior = node.getAttribute("behavior"), numeric;
        if (/^(left|right|up|down)$/i.test(direction || "")) clean.setAttribute("direction", direction.toLowerCase());
        if (/^(scroll|slide|alternate)$/i.test(behavior || "")) clean.setAttribute("behavior", behavior.toLowerCase());
        numeric = parseInt(node.getAttribute("loop"), 10); if (numeric >= 1 && numeric <= 100) clean.setAttribute("loop", String(numeric));
        numeric = parseInt(node.getAttribute("scrollamount"), 10); if (numeric >= 1 && numeric <= 100) clean.setAttribute("scrollamount", String(numeric));
        numeric = parseInt(node.getAttribute("scrolldelay"), 10); if (numeric >= 20 && numeric <= 1000) clean.setAttribute("scrolldelay", String(numeric));
      }
      parent.appendChild(clean);
      copyChildren(node, clean);
    }
    while (target.firstChild) target.removeChild(target.firstChild);
    if (!/<\/?[a-z][\w:-]*(?:\s[^<>]*)?\s*\/?>/i.test(source)) {
      var paragraphs = source.split(/\n\s*\n/), i, p;
      for (i = 0; i < paragraphs.length; i++) if (paragraphs[i].trim()) { p = document.createElement("p"); p.appendChild(document.createTextNode(paragraphs[i])); target.appendChild(p); }
      return;
    }
    try {
      var parsed = new DOMParser().parseFromString(source, "text/html");
      copyChildren(parsed.body || parsed.documentElement, target);
    } catch (e) {
      var fallback = document.createElement("p"); fallback.appendChild(document.createTextNode(source)); target.appendChild(fallback);
    }
  }
  function loadReaderLimits(done) {
    request("/rest/v1/reader_settings?select=words_per_page,max_pages_per_chapter&id=eq.1&limit=1", "GET", null, null, function (error, rows) {
      if (error || !rows || !rows[0]) { done(error || new Error("Reader page settings are not installed."), null); return; }
      var words = Number(rows[0].words_per_page), pages = Number(rows[0].max_pages_per_chapter);
      if (!isFinite(words) || Math.floor(words) !== words || words < MIN_WORDS_PER_PAGE || words > MAX_WORDS_PER_PAGE || !isFinite(pages) || Math.floor(pages) !== pages || pages < MIN_PAGES_PER_CHAPTER || pages > MAX_PAGES_PER_CHAPTER) {
        done(new Error("Reader page settings are invalid."), null); return;
      }
      done(null, { wordsPerPage: words, maxPagesPerChapter: pages });
    });
  }
  function countChapterWords(raw) {
    var text = String(raw || "").replace(/<[^>]*>/g, " ").trim();
    return text ? text.split(/\s+/).length : 0;
  }
  function paginateStoryContent(raw, target, wordsPerPage) {
    var clean = document.createElement("div"), pages = [], currentPage, sourcePath = [], clonePath = [], words = 0;
    renderStoryContent(raw, clean);
    while (target.firstChild) target.removeChild(target.firstChild);
    function startPage() {
      currentPage = document.createElement("div");
      currentPage.className = "reader-page-slice";
      pages.push(currentPage);
      target.appendChild(currentPage);
      sourcePath = [];
      clonePath = [];
    }
    function ensurePath(path) {
      var common = 0, parent, i, clone;
      while (common < sourcePath.length && common < path.length && sourcePath[common] === path[common]) common++;
      sourcePath = sourcePath.slice(0, common);
      clonePath = clonePath.slice(0, common);
      parent = common ? clonePath[common - 1] : currentPage;
      for (i = common; i < path.length; i++) {
        clone = path[i].cloneNode(false);
        parent.appendChild(clone);
        sourcePath[i] = path[i];
        clonePath[i] = clone;
        parent = clone;
      }
      return path.length ? clonePath[path.length - 1] : currentPage;
    }
    function copyNode(node, path) {
      if (node.nodeType === 3) {
        var tokens = String(node.nodeValue || "").match(/\s+|\S+/g) || [], i, isWord, parent;
        for (i = 0; i < tokens.length; i++) {
          isWord = /\S/.test(tokens[i]);
          if (isWord && words >= wordsPerPage) startPage();
          parent = ensurePath(path);
          parent.appendChild(document.createTextNode(tokens[i]));
          if (isWord) words++;
        }
        return;
      }
      if (node.nodeType !== 1) return;
      var nextPath = path.concat([node]);
      ensurePath(nextPath);
      for (var child = node.firstChild; child; child = child.nextSibling) copyNode(child, nextPath);
    }
    startPage();
    for (var node = clean.firstChild; node; node = node.nextSibling) copyNode(node, []);
    return pages;
  }
  function setupReaderNavigation(root, pages, chapters, chapter, storyId) {
    var pageIndex = 0, chapterIndex = -1, i;
    for (i = 0; chapters && i < chapters.length; i++) if (String(chapters[i].id) === String(chapter.id)) { chapterIndex = i; break; }
    if (chapterIndex < 0) for (i = 0; chapters && i < chapters.length; i++) if (Number(chapters[i].chapter_order) === Number(chapter.chapter_order)) { chapterIndex = i; break; }
    function chapterHref(index) { return "/read?storyId=" + encodeURIComponent(storyId) + "&chapterId=" + encodeURIComponent(chapters[index].id); }
    function setVisible(node, visible) {
      if (!node) return;
      node.hidden = !visible;
      node.style.display = visible ? "" : "none";
    }
    var nav = $("[data-reader-controls]", root), pageControls = $("[data-reader-page-controls]", root);
    var chapterControls = $("[data-reader-chapter-controls]", root), statuses = $$('[data-reader-page-status]', root);
    var previousPages = $$('[data-reader-prev-page]', root), nextPages = $$('[data-reader-next-page]', root);
    var previousChapters = $$('[data-reader-prev-chapter]', root), nextChapters = $$('[data-reader-next-chapter]', root);
    var hasPreviousChapter = chapterIndex > 0, hasNextChapter = chapterIndex >= 0 && chapterIndex < chapters.length - 1;
    for (i = 0; i < previousChapters.length; i++) {
      setVisible(previousChapters[i], hasPreviousChapter);
      if (hasPreviousChapter) previousChapters[i].onclick = (function (target) { return function () { window.location.href = chapterHref(target); }; }(chapterIndex - 1));
    }
    for (i = 0; i < nextChapters.length; i++) {
      setVisible(nextChapters[i], hasNextChapter);
      if (hasNextChapter) nextChapters[i].onclick = (function (target) { return function () { window.location.href = chapterHref(target); }; }(chapterIndex + 1));
    }
    function updatePage(index, scroll) {
      pageIndex = Math.max(0, Math.min(index, pages.length - 1));
      for (var p = 0; p < pages.length; p++) { pages[p].hidden = p !== pageIndex; pages[p].style.display = p === pageIndex ? "" : "none"; }
      for (p = 0; p < statuses.length; p++) statuses[p].textContent = "Page " + (pageIndex + 1) + " of " + pages.length;
      for (p = 0; p < previousPages.length; p++) setVisible(previousPages[p], pageIndex > 0);
      for (p = 0; p < nextPages.length; p++) setVisible(nextPages[p], pageIndex < pages.length - 1);
      setVisible(pageControls, pages.length > 1);
      setVisible(chapterControls, hasPreviousChapter || hasNextChapter);
      setVisible(nav, pages.length > 1 || hasPreviousChapter || hasNextChapter);
      var end = $(".reader-end", root);
      if (end) { end.hidden = pageIndex < pages.length - 1; end.style.display = pageIndex < pages.length - 1 ? "none" : ""; }
      if (scroll) window.scrollTo(0, 0);
      if (session && session.user && window.KficsBookTools && typeof window.KficsBookTools.saveProgress === "function") {
        var position = 0; for (var pi = 0; pi < pageIndex; pi++) position += String(pages[pi].textContent || "").length;
        window.KficsBookTools.saveProgress(storyId, chapter.id, position).catch(function () {});
      }
    }
    for (i = 0; i < previousPages.length; i++) previousPages[i].onclick = function () { updatePage(pageIndex - 1, true); };
    for (i = 0; i < nextPages.length; i++) nextPages[i].onclick = function () { updatePage(pageIndex + 1, true); };
    updatePage(0, false);
  }
  function param(name) { var match = new RegExp("[?&]" + name + "=([^&]*)").exec(window.location.search); if (!match) return ""; try { return decodeURIComponent(match[1]); } catch (ignoreMalformedEncoding) { return ""; } }
  function getClientDeviceToken() {
    var storageKey = "kfics.device", value = "", bytes, i;
    try { value = window.localStorage.getItem(storageKey) || ""; } catch (e) {}
    if (/^[0-9a-f]{32}$/i.test(value)) return value.toLowerCase();
    value = "";
    try { if (typeof Uint8Array !== "undefined") bytes = new Uint8Array(16); } catch (e) { bytes = null; }
    if (bytes) {
      try { if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes); else throw new Error("crypto unavailable"); }
      catch (e) { for (i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256); }
      for (i = 0; i < bytes.length; i++) value += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    } else {
      for (i = 0; i < 32; i++) value += Math.floor(Math.random() * 16).toString(16);
    }
    try { window.localStorage.setItem(storageKey, value); } catch (e) {}
    return value;
  }
  function authHeaders(xhr, extra) {
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("Authorization", "Bearer " + (session && session.access_token ? session.access_token : key));
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("X-Client-Info", "kfics-web/1.0; device=" + clientDeviceToken);
    if (extra) for (var name in extra) xhr.setRequestHeader(name, extra[name]);
  }
  function refreshSession(done) {
    if (!session || !session.refresh_token) {
      saveSession(null);
      done(new Error("Your sign-in expired. Please sign in again."));
      return;
    }
    var xhr, completed = false, timer = null;
    function finish(error) {
      if (completed) return;
      completed = true;
      if (timer) window.clearTimeout(timer);
      done(error);
    }
    try {
      xhr = new XMLHttpRequest();
      xhr.open("POST", url + "/auth/v1/token?grant_type=refresh_token", true);
      xhr.setRequestHeader("apikey", key);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || completed) return;
        var body = null;
        try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) { body = null; }
        if (xhr.status >= 200 && xhr.status < 300 && body && body.access_token) {
          saveSession(body);
          finish(null);
        } else {
          var message = body && (body.message || body.error_description || body.msg || body.hint);
          if (xhr.status === 400 || xhr.status === 401) saveSession(null);
          finish(new Error(message || (xhr.status === 400 || xhr.status === 401 ? "Your sign-in expired. Please sign in again." : "Could not refresh your sign-in. Check the connection and try again.")));
        }
      };
      xhr.onerror = function () { finish(new Error("Could not refresh your sign-in. Check the connection and try again.")); };
      xhr.onabort = function () { finish(new Error("The sign-in refresh was interrupted. Please sign in again.")); };
      xhr.ontimeout = function () { finish(new Error("Sign-in took too long to refresh. Please reload and try again.")); };
      timer = window.setTimeout(function () {
        if (completed) return;
        finish(new Error("Could not refresh your sign-in. Check the connection and try again."));
        try { xhr.abort(); } catch (ignore) {}
      }, 25000);
      try { xhr.timeout = 25000; } catch (ignoreTimeout) {}
      xhr.send(JSON.stringify({ refresh_token: session.refresh_token }));
    } catch (error) {
      finish(error && error.message ? error : new Error("Could not refresh your sign-in. Check the connection and try again."));
    }
  }
  function request(path, method, data, extra, done) {
    function send(retried) {
      var xhr = new XMLHttpRequest(), completed = false, timer = null;
      function finish(error, body) {
        if (completed) return;
        completed = true;
        if (timer) window.clearTimeout(timer);
        done(error, body);
      }
      try {
        xhr.open(method || "GET", url + path, true);
        authHeaders(xhr, extra);
        xhr.onreadystatechange = function () {
          if (xhr.readyState !== 4 || completed) return;
          var body = null;
          try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) { body = xhr.responseText; }
          if (xhr.status >= 200 && xhr.status < 300) { finish(null, body); return; }
          if (xhr.status === 401 && !retried && session && session.refresh_token) {
            completed = true; if (timer) window.clearTimeout(timer);
            refreshSession(function (refreshError) { if (refreshError) done(refreshError); else send(true); });
            return;
          }
          finish(new Error(xhr.status === 0 ? "Could not connect to K-fics. Check your internet connection and reload." : ((body && (body.message || body.error_description || body.msg || body.hint)) || "The K-fics service returned an error.")));
        };
        xhr.onerror = function () { finish(new Error("Could not connect to K-fics. Check your internet connection and reload.")); };
        xhr.onabort = function () { finish(new Error("The connection to K-fics was interrupted. Please reload.")); };
        xhr.ontimeout = function () { finish(new Error("The K-fics request took too long. Check your connection and reload.")); };
        timer = window.setTimeout(function () {
          if (completed) return;
          finish(new Error("The K-fics request took too long. Check your connection and reload."));
          try { xhr.abort(); } catch (ignore) {}
        }, 25000);
        try { xhr.timeout = 25000; } catch (ignoreTimeout) {}
        xhr.send(data ? JSON.stringify(data) : null);
      } catch (error) {
        finish(error && error.message ? error : new Error("The K-fics request could not start. Please reload."));
      }
    }
    send(false);
  }
  function checkFeatureAccess(scope, done) {
    request("/rest/v1/rpc/is_feature_banned", "POST", { p_scope: scope }, null, function (error, banned) {
      done(error, !error && banned === true);
    });
  }
  function gateFeaturePage(container, scope, onAllowed) {
    if (!container) return;
    var previousDisplay = container.style.display;
    container.style.display = "none";
    checkFeatureAccess(scope, function (error, banned) {
      if (error || banned) {
        while (container.firstChild) container.removeChild(container.firstChild);
        var panel = document.createElement("section"), heading = document.createElement("h1"), message = document.createElement("p"), home = document.createElement("a");
        panel.className = "profile-card";
        heading.textContent = error ? "Access check unavailable" : "Feature access blocked";
        message.textContent = error ? "K-fics could not verify access to this feature. Check your connection and reload." : "This network or device is blocked from this K-fics feature. Contact a site admin if you think this is a mistake.";
        home.className = "button button-outline"; home.href = "/"; home.textContent = "Return to K-fics";
        panel.appendChild(heading); panel.appendChild(message); panel.appendChild(home); container.appendChild(panel);
        container.style.display = previousDisplay;
        return;
      }
      container.style.display = previousDisplay;
      if (onAllowed) onAllowed();
    });
  }
  var pageNotice = function (message, kind) { notice(message, kind); };
  function notice(message, kind) { var box = $("[data-notice]"); if (!box) { box = document.createElement("div"); box.setAttribute("data-notice", ""); var main = $("main"); if (main) main.insertBefore(box, main.firstChild); } box.className = "account-" + (kind || "message"); box.textContent = message; }
  function authUi() {
    var navs = $$(".top-actions"), i, nav, signIn, primary, out;
    for (i = 0; i < navs.length; i++) {
      nav = navs[i]; signIn = nav.querySelector('a[href="/account"]'); primary = nav.querySelector(".top-write"); out = nav.querySelector("[data-signout]");
      if (session) {
        if (signIn && signIn.textContent.toLowerCase().indexOf("sign in") >= 0 && signIn.parentNode) signIn.parentNode.removeChild(signIn);
        if (primary) { primary.textContent = "Write book"; primary.href = "/desk"; }
        if (!out) {
          out = document.createElement("button"); out.className = "button button-quiet"; out.type = "button"; out.setAttribute("data-signout", ""); out.textContent = "Sign out";
          out.onclick = function () { requestSignOut(out); };
        }
        if (primary) nav.insertBefore(out, primary);
        else if (out.parentNode !== nav) nav.insertBefore(out, nav.firstChild);
      } else {
        if (out && out.parentNode === nav) nav.removeChild(out);
        if (signIn && signIn.textContent.toLowerCase().indexOf("sign in") >= 0) signIn.style.display = "";
        if (primary) { primary.textContent = "Create account"; primary.href = "/account?mode=signup"; }
      }
    }
  }
  function remoteHost(value) { var match = /^https:\/\/([^/?#]+)/i.exec(String(value || "")), authority; if (!match) return ""; authority = match[1]; if (authority.indexOf("@") >= 0 || authority.charAt(0) === "[") return ""; return authority.split(":")[0].toLowerCase(); }
  function safeCoverRemote(value) { var raw = String(value || "").replace(/^\s+|\s+$/g, ""), host = remoteHost(raw); return host && !/^(localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(host) ? raw : ""; }
  function imageUrl(path) { var value = String(path || ""), remote = safeCoverRemote(value); if (remote) return remote; var config = window.__KFICS_CONFIG__ || {}; return value && config.url ? String(config.url).replace(/\/$/, "") + "/storage/v1/object/public/kfics-media/" + value.split("/").map(encodeURIComponent).join("/") : ""; }
  function cover(story, small) { var style = /^(coral|sage|blue|plum|gold)$/.test(story.cover_style) ? story.cover_style : "coral", font = /^(serif|sans|display)$/.test(story.cover_font) ? story.cover_font : "serif", photo = imageUrl(story.cover_image_path), credit = ""; if (photo && /^https:\/\//i.test(String(story.cover_image_path || ""))) { try { var coverPathText = String(story.cover_image_path), mark = coverPathText.indexOf("#kfics-credit="); if (mark >= 0) { var c = JSON.parse(decodeURIComponent(coverPathText.substring(mark + 14))); var src = safeCoverRemote(c.source); if (src) credit = '<a class="cover-photo-credit" href="' + esc(src) + '" rel="noopener noreferrer">' + esc((c.creator || "Image creator") + " · " + (c.license || "Open license")) + '</a>'; } } catch (ignoreCredit) {} } return '<div class="story-cover cover-' + style + ' cover-font-' + font + (photo ? " has-cover-photo" : "") + (small ? " cover-small" : "") + '">' + (photo ? '<img class="cover-photo" src="' + esc(photo) + '" alt="">' : "") + '<span class="cover-letter">' + esc((story.title || "K").charAt(0).toUpperCase()) + '</span><span class="cover-ornament">✦</span><span class="cover-baseline">' + esc(story.title || "K-FICS") + "</span>" + credit + "</div>"; }
  function renderStoryOfDay(stories, error) {
    var slot = $("[data-story-of-day-content]"), story, author;
    if (!slot) return;
    if (error) {
      slot.innerHTML = '<p class="story-of-day-status" role="status">Today’s pick could not be loaded. Please try again later.</p>';
      return;
    }
    stories = stories || [];
    if (!stories.length) {
      slot.innerHTML = '<p class="story-of-day-status" role="status">No published stories yet. Check back soon for the first pick.</p>';
      return;
    }
    story = stories[Math.floor(Math.random() * stories.length)];
    author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "";
    var authorId = story.author_id || (story.profiles && story.profiles.id) || "";
    var type = story.content_type || "book", kind = type === "quiz" ? "Quiz" : (type === "poll" ? "Poll" : "Book");
    slot.innerHTML = '<div class="story-of-day-card"><a class="story-of-day-main" href="/story?id=' + encodeURIComponent(story.id) + '">' + cover(story, false) + '<div class="story-of-day-copy"><span class="eyebrow">' + kind + ' · ' + esc(story.genre || "Other") + '</span><h3>' + esc(story.title || "Untitled " + kind.toLowerCase()) + '</h3><p>' + esc(story.summary || "A new item from the K-fics community.") + '</p><span class="story-of-day-read">' + (type === "quiz" ? "Take this quiz" : (type === "poll" ? "Vote in this poll" : "Read this book")) + ' <b aria-hidden="true">→</b></span></div></a>' + (author ? '<a class="story-of-day-author-link" href="/profile?id=' + encodeURIComponent(authorId) + '"><span class="story-of-day-author-avatar" aria-hidden="true"></span><span class="story-of-day-author">By ' + esc(author) + '</span></a>' : '') + '</div>';
    if (author && authorId && window.KficsAvatar) window.KficsAvatar.render($(".story-of-day-author-avatar", slot), story.profiles || {}, author);
    if (author && story.profiles && window.KficsNameColors) window.KficsNameColors.apply($(".story-of-day-author", slot), story.profiles.name_color);
  }
  function bookCounts(story) {
    if ((story.content_type || "book") !== "book") return "";
    return '<span class="kfics-book-counts" data-book-stat-id="' + esc(story.id) + '">Loading counts…</span>';
  }
  function updateBookCounts(storyId) {
    if (window.KficsSocial) window.KficsSocial.refreshStats(storyId);
  }
  function loadHome(done) {
    var section = $("#discover"), shelf, grid;
    if (!section || !configured()) { if (section) renderStoryOfDay(null, new Error("The story shelf is not available.")); if (done) done(new Error("The story shelf is not available.")); return; }
    request("/rest/v1/stories?select=*,profiles!stories_author_id_fkey(id,display_name,name_color,avatar_path,avatar_emoji,avatar_design,avatar_animation)&status=eq.published&age_label=neq.R18&order=id.desc", "GET", null, null, function (error, stories) {
      if (error) { renderStoryOfDay(null, error); if (done) done(error); return; }
      stories = stories || [];
      renderStoryOfDay(stories);
      shelf = $(".empty-shelf", section); grid = $(".story-grid", section);
      if (!stories.length) {
        if (grid) {
          shelf = document.createElement("div"); shelf.className = "empty-shelf";
          shelf.innerHTML = '<div class="empty-shelf-mark">♧</div><span class="section-kicker">A BLANK SHELF, FOR NOW</span><h3>The first story starts with you.</h3><p>There are no published stories here yet. Be the person who puts the first one on the shelf.</p><a class="button button-coral" href="/desk">Write the first story <span>→</span></a>';
          grid.parentNode.replaceChild(shelf, grid);
        }
        if (done) done(null, stories);
        return;
      }
      var html = "", i, story, authorName, searchText;
      for (i = 0; i < stories.length; i++) {
        story = stories[i];
        authorName = story.profiles && story.profiles.display_name ? story.profiles.display_name : "K-fics reader";
        searchText = (story.title + " " + story.summary + " " + story.genre + " " + authorName).toLowerCase();
        var kind = story.content_type === "quiz" ? "Quiz" : (story.content_type === "poll" ? "Poll" : "Book");
        html += '<article class="story-card" data-story-card data-genre="' + esc(String(story.genre || "").toLowerCase()) + '" data-search="' + esc(searchText) + '"><a class="story-card-main" href="/story?id=' + encodeURIComponent(story.id) + '">' + cover(story, false) + '<div class="story-card-copy"><span class="eyebrow">' + kind + ' · ' + esc(story.genre || "Other") + '</span><h3>' + esc(story.title) + '</h3><p>' + esc(story.summary || "A new item from the K-fics community.") + '</p>' + bookCounts(story) + '<div class="story-meta"><span>' + (story.content_type === "quiz" ? "Take quiz" : (story.content_type === "poll" ? "Vote" : "Read")) + '</span><span>Open →</span></div></div></a><a class="story-card-author" href="/profile?id=' + encodeURIComponent(story.author_id) + '"><span class="story-card-author-avatar" data-story-author-index="' + i + '" aria-hidden="true"></span><span>By ' + esc(authorName) + '</span></a></article>';
      }
      if (grid) grid.innerHTML = html;
      else { grid = document.createElement("div"); grid.className = "story-grid"; grid.innerHTML = html; if (shelf) shelf.parentNode.replaceChild(grid, shelf); }
      var avatarNodes = $$("[data-story-author-index]", grid), avatarIndex;
      for (i = 0; i < avatarNodes.length; i++) { avatarIndex = Number(avatarNodes[i].getAttribute("data-story-author-index")); story = stories[avatarIndex]; if (story && story.profiles && window.KficsAvatar) window.KficsAvatar.render(avatarNodes[i], story.profiles, story.profiles.display_name); }
      var colorNodes = $$("[data-story-author-name-index]", grid), colorIndex, colorStory;
      for (i = 0; i < colorNodes.length; i++) { colorIndex = Number(colorNodes[i].getAttribute("data-story-author-name-index")); colorStory = stories[colorIndex]; if (colorStory && colorStory.profiles && window.KficsNameColors) window.KficsNameColors.apply(colorNodes[i], colorStory.profiles.name_color); }
      updateBookCounts();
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
  function wireBookmarkLink(storyId) {
    var link = $("[data-save-story]");
    if (!link || !window.KficsBookTools) return;
    if (!session || !session.user) { link.href = "/account"; link.textContent = "Sign in to save"; return; }
    var saved = false;
    link.href = "#";
    function label() { link.textContent = saved ? "✓ Saved" : "♡ Save"; link.setAttribute("aria-pressed", saved ? "true" : "false"); }
    function refresh() {
      try {
        var result = window.KficsBookTools.getLibraryEntry(storyId);
        if (!result || typeof result.then !== "function") return null;
        return result.then(function (rows) { saved = !!(rows && rows.length && rows[0].is_bookmarked === true); label(); });
      } catch (ignore) { return null; }
    }
    link.onclick = function (event) {
      event.preventDefault(); link.setAttribute("aria-busy", "true");
      var operation;
      try { operation = saved ? window.KficsBookTools.removeBookmark(storyId) : window.KficsBookTools.saveBookmark(storyId); }
      catch (error) { link.title = error.message || "Library controls are unavailable in this browser."; link.removeAttribute("aria-busy"); return; }
      if (!operation || typeof operation.then !== "function") { link.title = "Library controls are unavailable in this browser."; link.removeAttribute("aria-busy"); return; }
      try {
        operation.then(function () { saved = !saved; label(); link.removeAttribute("aria-busy"); }, function (error) { link.title = error && error.message ? error.message : "Could not update your library."; link.removeAttribute("aria-busy"); });
      } catch (error) { link.title = error && error.message ? error.message : "Could not update your library."; link.removeAttribute("aria-busy"); }
    };
    var initialRefresh = refresh();
    if (initialRefresh && typeof initialRefresh.then === "function") {
      try { initialRefresh.then(null, function () {}); } catch (ignore) {}
    }
  }
  function loadStory() {
    var root = $("[data-story-page]");
    if (!root) return;
    function showStoryFailure(title, message, kind) {
      var heading = $("[data-story-title]", root), summary = $("[data-story-summary]", root);
      if (heading) heading.textContent = title;
      if (summary) summary.textContent = message;
      notice(message, kind || "error");
    }
    var id = param("id");
    if (!id) { showStoryFailure("No story selected", "Choose a published story from the discovery shelf.", "message"); return; }
    if (!configured()) { showStoryFailure("Stories unavailable", "Stories are unavailable right now."); return; }
    function loadStoryDetails() {
    request("/rest/v1/stories?select=*,profiles!stories_author_id_fkey(id,display_name,name_color,avatar_path,avatar_emoji,avatar_design,avatar_animation)&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
      if (error || !rows || !rows[0]) { showStoryFailure(error ? "Could not load story" : "Story not found", error ? error.message : "This story could not be found."); return; }
      var story = rows[0], author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "";
      wireBookmarkLink(story.id);
      var toolsSlot = $("[data-book-tools]", root), quizSlot = $("[data-kfics-quiz][data-mode=reader]", root), saveStoryLink = $("[data-save-story]", root), commentsLink = $("[data-story-comments-link]", root);
      if (saveStoryLink) saveStoryLink.hidden = story.content_type !== "book";
      if (commentsLink) { commentsLink.hidden = story.content_type !== "book"; commentsLink.style.display = story.content_type === "book" ? "" : "none"; }
      if (toolsSlot && window.KficsBookTools && story.content_type === "book") { toolsSlot.hidden = false; toolsSlot.textContent = ""; window.KficsBookTools.mountBookTools(toolsSlot, story); }
      else if (toolsSlot) toolsSlot.hidden = true;
      if (quizSlot && story.content_type === "quiz") { quizSlot.hidden = false; quizSlot.setAttribute("data-story-id", String(story.id)); if (window.KFICSQuizzes) window.KFICSQuizzes.mount(quizSlot); }
      else if (quizSlot) quizSlot.hidden = true;
      var pollSlot = $("[data-kfics-poll]", root);
      if (pollSlot && story.content_type === "poll") { pollSlot.hidden = false; pollSlot.setAttribute("data-story-id", String(story.id)); if (window.KFICSPolls) window.KFICSPolls.mount(pollSlot); }
      else if (pollSlot) pollSlot.hidden = true;
      root.querySelector("[data-story-cover]").innerHTML = cover(story, false);
      root.querySelector("[data-story-genre]").textContent = story.genre || "";
      root.querySelector("[data-story-title]").textContent = story.title || "Story";
      root.querySelector("[data-story-summary]").textContent = story.summary || "";
      var ageBadge = $("[data-story-age-label]", root);
      if (ageBadge && story.age_label && story.age_label !== "R18") { ageBadge.textContent = "Age label: " + story.age_label; ageBadge.hidden = false; ageBadge.style.display = ""; }
      document.title = (story.title || "Story") + " — K-fics";
      var byline = $("[data-story-byline]", root);
      if (author) {
        root.querySelector("[data-story-author]").textContent = author;
        if (window.KficsNameColors && story.profiles) window.KficsNameColors.apply(root.querySelector("[data-story-author]"), story.profiles.name_color);
        if (byline) {
          var authorAvatar = story.profiles ? document.createElement("span") : null;
          if (authorAvatar) { var authorLink = document.createElement("a"); authorAvatar.className = "inline-author-avatar"; authorAvatar.setAttribute("aria-hidden", "true"); authorLink.className = "inline-author-link"; authorLink.href = "/profile?id=" + encodeURIComponent(story.author_id); if (window.KficsAvatar) window.KficsAvatar.render(authorAvatar, story.profiles, author); else if (story.profiles.avatar_path) { var authorPhoto = document.createElement("img"); authorPhoto.className = "profile-avatar-photo"; authorPhoto.src = imageUrl(story.profiles.avatar_path); authorPhoto.alt = ""; authorAvatar.appendChild(authorPhoto); } authorLink.appendChild(authorAvatar); authorLink.appendChild(root.querySelector("[data-story-author]")); byline.appendChild(authorLink); }
          byline.hidden = false; byline.style.display = "";
        }
      }
      if (session && session.user && String(story.author_id) === String(session.user.id)) {
        var actions = root.querySelector(".detail-actions"), saveLink = root.querySelector("[data-save-story]"), editBook = document.createElement("a");
        editBook.className = "button button-outline"; editBook.href = story.content_type === "quiz" ? "/quiz-write?story=" + encodeURIComponent(story.id) : (story.content_type === "poll" ? "/poll-write?story=" + encodeURIComponent(story.id) : "/write?story=" + encodeURIComponent(story.id) + "&edit=1&v=bc23d1d"); editBook.title = "Open this item in its editor."; editBook.textContent = story.content_type === "quiz" ? "Edit Quiz" : (story.content_type === "poll" ? "Edit Poll" : "Edit Book");
        if (actions) actions.insertBefore(editBook, saveLink || null);
      }
      var links = root.querySelectorAll("[data-story-link]"), i;
      for (i = 0; i < links.length; i++) { links[i].href = story.content_type === "book" ? "/read?storyId=" + encodeURIComponent(story.id) : "/story?id=" + encodeURIComponent(story.id) + "#activities"; links[i].textContent = story.content_type === "quiz" ? "Take quiz →" : (story.content_type === "poll" ? "View poll →" : "Start reading →"); links[i].hidden = false; links[i].style.display = ""; }
      var chapterSection = $(".chapter-list-section", root), detailStats = $(".detail-stats", root);
      if (chapterSection) chapterSection.hidden = story.content_type !== "book";
      if (detailStats && story.content_type !== "book") detailStats.hidden = true;
      if (detailStats && (story.content_type || "book") === "book") {
        var counts = document.createElement("span"); counts.className = "kfics-book-counts";
        counts.setAttribute("data-book-stat-id", String(story.id)); counts.textContent = "Loading counts…";
        detailStats.appendChild(counts); updateBookCounts(story.id);
      }
      request("/rest/v1/chapters?select=id,title,chapter_order&story_id=eq." + encodeURIComponent(story.id) + "&order=chapter_order.asc", "GET", null, null, function (chapterError, chapters) {
        if (story.content_type !== "book") return;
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
    loadStoryDetails();
  }
  function loadReader() {
    var root = $("[data-reader-page]");
    if (!root) return;
    function showReaderFailure(message) {
      var storyLink = $("[data-reader-story]", root), title = $("[data-reader-title]", root), copy = $("[data-reader-copy]", root);
      if (storyLink) { storyLink.textContent = "Story could not be loaded"; storyLink.href = "/"; storyLink.hidden = false; storyLink.style.display = ""; }
      if (title) title.textContent = "Reader unavailable";
      if (copy) copy.textContent = message || "Check your connection and reload this page.";
      notice(message || "The story could not be loaded. Please check your connection and reload.", "error");
    }
    var storyId = param("storyId"), chapterId = param("chapterId");
    if (!storyId) { showReaderFailure("Choose a chapter from a published story."); return; }
    if (!configured()) { showReaderFailure("Stories are unavailable right now."); return; }
    var chapterFields = "select=*,stories!chapters_story_id_fkey(id,title,author_id,age_label,profiles!stories_author_id_fkey(id,display_name,name_color,avatar_path,avatar_emoji,avatar_design,avatar_animation))";
    var query = "/rest/v1/chapters?" + chapterFields + "&story_id=eq." + encodeURIComponent(storyId) + (chapterId ? "&id=eq." + encodeURIComponent(chapterId) : "") + "&order=chapter_order.asc&limit=1";
    function resolveChapter(error, rows) {
      if ((!error && rows && rows[0]) || !chapterId) { finishReader(error, rows); return; }
      var fallback = "/rest/v1/chapters?" + chapterFields + "&story_id=eq." + encodeURIComponent(storyId) + "&order=chapter_order.asc&limit=1";
      request(fallback, "GET", null, null, function (fallbackError, fallbackRows) {
        if (fallbackError || !fallbackRows || !fallbackRows[0]) {
          showReaderFailure(fallbackError ? fallbackError.message : "This story does not currently have any readable chapters.");
          return;
        }
        try { window.history.replaceState(null, "", "/read?storyId=" + encodeURIComponent(storyId) + "&chapterId=" + encodeURIComponent(fallbackRows[0].id)); } catch (ignore) {}
        notice("That chapter link was out of date, so we opened the first available chapter in this story.", "message");
        finishReader(null, fallbackRows);
      });
    }
    function finishReader(error, rows) {
      if (error || !rows || !rows[0]) { showReaderFailure(error ? error.message : "This story does not currently have any readable chapters."); return; }
      var chapter = rows[0], story = chapter.stories || {}, author = story.profiles && story.profiles.display_name ? story.profiles.display_name : "";
      wireBookmarkLink(story.id || storyId);
      var order = Number(chapter.chapter_order) || 1;
      root.querySelector("[data-reader-story]").textContent = story.title || "Story";
      root.querySelector("[data-reader-title]").textContent = chapter.title || ("Chapter " + order);
      root.querySelector("[data-reader-chapter-label]").textContent = "CHAPTER " + order;
      root.querySelector("[data-reader-position]").textContent = "Chapter " + order;
      document.title = (chapter.title || "Chapter") + " — " + (story.title || "K-fics");
      var byline = $("[data-reader-byline]", root), ageBadge = $("[data-reader-age-label]", root);
      if (ageBadge && story.age_label && story.age_label !== "R18") { ageBadge.textContent = "Age label: " + story.age_label; ageBadge.hidden = false; ageBadge.style.display = ""; }
      if (author) { var authorNode = root.querySelector("[data-reader-author]"); authorNode.textContent = author; if (window.KficsNameColors && story.profiles) window.KficsNameColors.apply(authorNode, story.profiles.name_color); if (byline) { if (story.profiles) { var authorLink = document.createElement("a"), avatar = document.createElement("span"); authorLink.className = "inline-author-link"; authorLink.href = "/profile?id=" + encodeURIComponent(story.author_id); avatar.className = "inline-author-avatar"; avatar.setAttribute("aria-hidden", "true"); if (window.KficsAvatar) window.KficsAvatar.render(avatar, story.profiles, author); authorLink.appendChild(avatar); authorLink.appendChild(authorNode); byline.appendChild(authorLink); } byline.hidden = false; byline.style.display = ""; } }
      var storyLinks = $$("[data-reader-story-link]", root), i;
      for (i = 0; i < storyLinks.length; i++) { storyLinks[i].href = "/story?id=" + encodeURIComponent(story.id || storyId); storyLinks[i].hidden = false; storyLinks[i].style.display = ""; }
      var commentLinks = $$("[data-reader-comments-link]", root);
      for (i = 0; i < commentLinks.length; i++) { commentLinks[i].href = "/story?id=" + encodeURIComponent(story.id || storyId) + "#book-comments"; commentLinks[i].hidden = false; commentLinks[i].style.display = ""; }
      loadReaderLimits(function (settingsError, limits) {
        if (settingsError) {
          limits = { wordsPerPage: DEFAULT_READER_LIMITS.wordsPerPage, maxPagesPerChapter: DEFAULT_READER_LIMITS.maxPagesPerChapter };
          notice("Reader limits could not be loaded; using 750 words per page. Apply supabase/reader_limits.sql for server-enforced settings.", "error");
        }
        READER_LIMITS = limits;
        var pages = paginateStoryContent(chapter.content || "", root.querySelector("[data-reader-copy]"), limits.wordsPerPage);
        request("/rest/v1/rpc/kfics_record_story_read", "POST", { p_story_id: Number(story.id || storyId), p_chapter_id: Number(chapter.id), p_reader_token: clientDeviceToken }, null, function (readError) {
          if (readError && window.console && window.console.warn) window.console.warn("Read count could not be recorded.");
        });
        if (pages.length > limits.maxPagesPerChapter) notice("This chapter exceeds the current page cap. Its full text is still shown; ask an admin to increase the cap or split the chapter.", "error");
        request("/rest/v1/chapters?select=id,title,chapter_order&story_id=eq." + encodeURIComponent(story.id || storyId) + "&order=chapter_order.asc", "GET", null, null, function (chapterError, chapters) {
          if (chapterError || !chapters) {
            notice(chapterError ? chapterError.message : "Chapter navigation could not be loaded.", "error");
            chapters = [chapter];
          }
          function startReader(entry) {
            var resume = entry && entry.progress_chapter_id != null && String(entry.progress_chapter_id) === String(chapter.id) ? Number(entry.progress_position) || 0 : 0;
            setupReaderNavigation(root, pages, chapters, chapter, story.id || storyId);
            if (resume > 0) { var offset = 0, page = 0; while (page < pages.length - 1 && offset + String(pages[page].textContent || "").length <= resume) { offset += String(pages[page].textContent || "").length; page++; }
              var controls = $$("[data-reader-next-page]", root); if (controls.length) { for (var step = 0; step < page; step++) controls[0].click(); }
            }
          }
          if (session && session.user && window.KficsBookTools) {
            var libraryRequest = null;
            try { libraryRequest = window.KficsBookTools.getLibraryEntry(story.id || storyId); } catch (ignoreLibrary) {}
            if (libraryRequest && typeof libraryRequest.then === "function") libraryRequest.then(function (entries) { startReader(entries && entries[0]); }, function () { startReader(null); });
            else startReader(null);
          } else startReader(null);
        });
      });
    }
    request(query, "GET", null, null, resolveChapter);
  }
  function loadLibrary() {
    var root = $("[data-library-page]");
    if (!root || !session || !configured()) return;
    var libraryEntries = [], offset = 0, pageSize = 500;
    function loadPage() {
      request("/rest/v1/library_entries?select=story_id,is_bookmarked,progress_chapter_id,progress_position,stories(*)&user_id=eq." + encodeURIComponent(session.user.id) + "&order=updated_at.desc,story_id.desc&limit=" + pageSize + "&offset=" + offset, "GET", null, null, function (error, page) {
        if (error) return;
        page = page || [];
        for (var pageIndex = 0; pageIndex < page.length; pageIndex++) libraryEntries.push(page[pageIndex]);
        if (page.length === pageSize) { offset += pageSize; loadPage(); return; }
        renderLibrary(libraryEntries);
      });
    }
    function renderLibrary(entries) {
      if (!entries.length) return;
      var bookmarks = [], history = [], i;
      for (i = 0; i < entries.length; i++) {
        if (entries[i].stories && entries[i].stories.age_label === "R18") continue;
        if (entries[i].is_bookmarked === true) bookmarks.push(entries[i]);
        if (entries[i].progress_chapter_id != null) history.push(entries[i]);
      }
      if (!bookmarks.length && !history.length) return;
      var groups = document.createElement("div"); groups.className = "library-groups";
      function addGroup(title, rows, isHistory) {
        if (!rows.length) return;
        var section = document.createElement("section"), grid = document.createElement("div"), html = "", j, entry, story, storyUrl, continueHref;
        section.className = "library-group"; grid.className = "library-list";
        section.innerHTML = '<h2>' + title + '</h2>';
        for (j = 0; j < rows.length; j++) {
          entry = rows[j]; story = entry.stories || {}; storyUrl = "/story?id=" + encodeURIComponent(entry.story_id);
          continueHref = entry.progress_chapter_id == null ? "" : "/read?storyId=" + encodeURIComponent(entry.story_id) + "&chapterId=" + encodeURIComponent(entry.progress_chapter_id);
          html += '<article class="library-card">' + cover(story, true) + '<a class="library-card-copy" href="' + storyUrl + '"><span class="eyebrow">' + esc(story.genre || "Story") + '</span><h3>' + esc(story.title || "Saved story") + '</h3><p>' + esc(story.summary || "") + '</p>' + bookCounts(story) + '<div class="library-meta">' + (isHistory ? "Reading progress saved" : "Saved to your bookmarks") + '</div></a>';
          if (continueHref) html += '<a class="button button-coral" href="' + continueHref + '">Continue reading</a>';
          html += '<a class="button button-outline" href="' + storyUrl + '">Book details</a></article>';
        }
        grid.innerHTML = html; section.appendChild(grid); groups.appendChild(section);
      }
      addGroup("Continue reading", history, true);
      addGroup("Bookmarked books", bookmarks, false);
      var empty = root.querySelector(".empty-shelf");
      if (empty && empty.parentNode) empty.parentNode.replaceChild(groups, empty); else root.appendChild(groups);
      updateBookCounts();
    }
    loadPage();
  }
  function loadDesk() {
    var root = $("[data-desk-page]"), status = root && $("[data-desk-status]", root);
    var draftsSlot = root && $("[data-desk-drafts]", root), publishedSlot = root && $("[data-desk-published]", root);
    if (!root) return;
    markNav("desk");
    if (!configured()) { if (status) status.textContent = "Your desk is unavailable right now."; return; }
    if (!session || !session.user) {
      if (status) status.innerHTML = 'Sign in to see your drafts and published books. <a class="text-link" href="/account">Sign in</a>.';
      return;
    }
    if (status) status.textContent = "Loading your books…";
    request("/rest/v1/stories?select=id,title,summary,genre,status,age_label,content_type,cover_style,cover_font,cover_image_path&author_id=eq." + encodeURIComponent(session.user.id) + "&order=updated_at.desc", "GET", null, null, function (error, stories) {
      if (error) { if (status) status.textContent = "Could not load your desk. Please try again."; notice(error.message, "error"); return; }
      stories = stories || [];
      var drafts = [], published = [], i;
      for (i = 0; i < stories.length; i++) {
        if (String(stories[i].status).toLowerCase() === "published") published.push(stories[i]);
        else drafts.push(stories[i]);
      }
      function renderBooks(slot, rows, isPublished) {
        if (!slot) return;
        var html = "", j, story, badge, editHref;
        for (j = 0; j < rows.length; j++) {
          story = rows[j]; badge = isPublished ? "Published" : "Draft";
          var type = story.content_type || "book", kind = type === "quiz" ? "Quiz" : (type === "poll" ? "Poll" : "Book");
          editHref = type === "quiz" ? "/quiz-write?story=" + encodeURIComponent(story.id) : (type === "poll" ? "/poll-write?story=" + encodeURIComponent(story.id) : "/write?story=" + encodeURIComponent(story.id) + "&amp;edit=1&amp;v=bc23d1d");
          html += '<article class="desk-book"><div class="desk-book-cover" aria-hidden="true">' + cover(story, true) + '</div><div class="desk-book-copy"><span class="desk-book-status' + (isPublished ? ' published' : '') + '">' + badge + ' · ' + kind + '</span><h3 class="desk-book-title">' + esc(story.title || "Untitled " + kind.toLowerCase()) + '</h3><p class="desk-book-summary">' + esc(story.summary || "No summary yet.") + '</p>' + bookCounts(story) + '</div><div class="desk-book-actions"><a class="button button-outline" href="' + editHref + '" title="Edit this ' + kind.toLowerCase() + '">Edit ' + kind + '</a><button class="button button-outline desk-book-delete" type="button" data-delete-book="' + esc(story.id) + '">Delete ' + kind + '</button><div class="desk-delete-confirm" data-delete-confirm="' + esc(story.id) + '" hidden><p>Delete “' + esc(story.title || "Untitled " + kind.toLowerCase()) + '” and all its chapters and related data? This cannot be undone.</p><button class="button button-outline" type="button" data-delete-cancel>Keep it</button><button class="button button-coral" type="button" data-delete-confirmed>Delete permanently</button><p class="desk-delete-status" data-delete-status role="status"></p></div></div></article>';
        }
        if (!html) html = isPublished ? '<div class="desk-empty">No published creations yet.</div>' : '<div class="desk-empty">No drafts yet. <a class="text-link" href="/create">Create something →</a></div>';
        slot.innerHTML = html;
        var deleteButtons = $$('[data-delete-book]', slot), deleteIndex;
        for (deleteIndex = 0; deleteIndex < deleteButtons.length; deleteIndex++) (function (deleteButton) {
          var storyId = deleteButton.getAttribute("data-delete-book"), confirmBox = $('[data-delete-confirm="' + storyId + '"]', slot), cancelButton = confirmBox && $("[data-delete-cancel]", confirmBox), confirmButton = confirmBox && $("[data-delete-confirmed]", confirmBox), deleteStatus = confirmBox && $("[data-delete-status]", confirmBox);
          deleteButton.onclick = function () { if (confirmBox) { confirmBox.hidden = false; deleteStatus.textContent = "Review the warning, then choose Delete permanently or Keep it."; } };
          if (cancelButton) cancelButton.onclick = function () { confirmBox.hidden = true; deleteStatus.textContent = "Deletion cancelled."; };
          if (confirmButton) confirmButton.onclick = function () {
            confirmButton.disabled = true; deleteStatus.textContent = "Deleting…";
            request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId) + "&author_id=eq." + encodeURIComponent(session.user.id), "DELETE", null, { Prefer: "return=representation" }, function (deleteError, deleted) {
              if (deleteError) { deleteStatus.textContent = "Could not delete this item: " + deleteError.message; confirmButton.disabled = false; return; }
              if (!deleted || !deleted.length) { deleteStatus.textContent = "It was not deleted. Refresh your Desk and try again."; confirmButton.disabled = false; return; }
              notice("“" + (deleted[0].title || "Your item") + "” was deleted.", "message"); loadDesk();
            });
          };
        }(deleteButtons[deleteIndex]));
      }
      renderBooks(draftsSlot, drafts, false); renderBooks(publishedSlot, published, true);
      updateBookCounts();
      var draftCount = $("[data-desk-draft-count]", root), publishedCount = $("[data-desk-published-count]", root);
      if (draftCount) draftCount.textContent = String(drafts.length);
      if (publishedCount) publishedCount.textContent = String(published.length);
      if (status) status.textContent = drafts.length + (drafts.length === 1 ? " draft" : " drafts") + " · " + published.length + (published.length === 1 ? " published item" : " published items");
    });
  }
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
        saveSession(body); authUi(); notice("Signed in. Your K-fics corner is ready.", "message"); window.setTimeout(function () { var returnTo = param("returnTo"); window.location.href = safePath(returnTo) ? returnTo : "/"; }, 500);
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
    var publish = $("[data-publish-story]"), picker = $("[data-existing-story]", form), chapterCount = 0, storyId = "", selectedStatus = "draft", storyOwnerId = "", isStoryOwner = false;
    var editMode = param("edit") === "1", editStoryId = param("story"), chaptersData = [], editingChapterId = "", savingDraft = false, loadingStory = false, storyLoadToken = 0, publishAfterSave = false, editorDirty = false;
    var chapterCountLabel = $("[data-chapter-count]"), chapterHeading = $("[data-chapter-heading]"), chapterHelp = $("[data-chapter-help]"), savedList = $("[data-saved-chapters]"), saveButton = form.querySelector('button[type="submit"]');
    var cancelChapterButton = $("[data-cancel-chapter-edit]", form), statusLabel = $(".editor-top .draft-status");
    var ageSelect = null, ageSlot = $("[data-age-label]"), authorQuiz = $("[data-kfics-quiz][data-mode=author]");
    var coverStyle = form.elements.cover_style, coverFont = form.elements.cover_font, coverFile = form.elements.cover_image;
    var coverPreview = $("[data-cover-preview]"), coverRemove = $("[data-cover-remove]"), coverStatus = $("[data-cover-status]");
    var coverPath = "", previousCoverPath = "", pendingCoverFile = null, coverObjectUrl = "";
    var chapterImageFile = $("[data-chapter-image-file]"), chapterImageAlt = $("[data-chapter-image-alt]"), chapterImageButton = $("[data-chapter-image-insert]"), chapterImageStatus = $("[data-chapter-image-status]"), chapterImageUnlocked = false;
    var formatStatus = $("[data-format-status]"), formatApply = $("[data-format-apply]"), formatColor = $("[data-format-color]"), formatFont = $("[data-format-font]"), formatEffect = $("[data-format-effect]"), formatKind = $("[data-format-kind]");
    /* Kobo WebKit can block submit events on required fields before our handler runs. */
    form.noValidate = true; if (form.setAttribute) form.setAttribute("novalidate", "novalidate");
    /* Messages used to appear only at the top of the page, far above the Save/Publish buttons, so a failed publish looked like "nothing happened". Mirror them beside the buttons. */
    var publishBar = $(".publish-bar", form), publishStatus = publishBar && $("[data-publish-status]", publishBar);
    if (publishBar && !publishStatus) { publishStatus = document.createElement("p"); publishStatus.setAttribute("data-publish-status", ""); publishStatus.setAttribute("role", "status"); publishStatus.setAttribute("aria-live", "polite"); publishStatus.style.flexBasis = "100%"; publishStatus.style.margin = "8px 0 0"; publishStatus.hidden = true; publishBar.appendChild(publishStatus); }
    function notice(message, kind) {
      pageNotice(message, kind);
      if (!publishStatus) return;
      publishStatus.hidden = false; publishStatus.className = "account-" + (kind || "message"); publishStatus.textContent = message;
    }
    function markEditorDirty(event) { var changed = event && (event.target || event.srcElement); if (changed !== picker) editorDirty = true; }
    if (form.addEventListener) { form.addEventListener("input", markEditorDirty); form.addEventListener("change", markEditorDirty); }
    if (window.KficsBookTools && $$('[data-format-unlock]').length) window.KficsBookTools.rpc("kfics_get_upgrades", {}).then(function (data) {
      (data.upgrades || []).forEach(function (upgrade) { if (upgrade.owned) { var slots = $$('[data-format-unlock="' + upgrade.key + '"]'), option; for (var i = 0; i < slots.length; i++) { slots[i].hidden = false; slots[i].style.display = ""; } if (formatKind) { option = document.createElement("option"); option.value = upgrade.key; option.textContent = upgrade.name; formatKind.appendChild(option); } if (formatApply) formatApply.disabled = false; } });
    }).catch(function () {});
    if (formatApply) formatApply.onclick = function () {
      var text = form.elements.content, start = typeof text.selectionStart === "number" ? text.selectionStart : 0, end = typeof text.selectionEnd === "number" ? text.selectionEnd : 0;
      if (start === end) { if (formatStatus) formatStatus.textContent = "Select some words in the chapter text first."; return; }
      var selected = text.value.slice(start, end), replacement = selected;
      if (formatKind && formatKind.value === "font_colors" && formatColor) replacement = '<span style="color:' + formatColor.value + '">' + selected + '</span>';
      else if (formatKind && formatKind.value === "extra_fonts" && formatFont) replacement = '<span style="font-family:' + formatFont.value + '">' + selected + '</span>';
      else if (formatKind && formatKind.value === "text_effects" && formatEffect) replacement = '<marquee direction="left" scrollamount="2">' + selected + '</marquee>';
      else { if (formatStatus) formatStatus.textContent = "Buy a text-formatting upgrade first."; return; }
      text.value = text.value.slice(0, start) + replacement + text.value.slice(end); editorDirty = true; if (text.setSelectionRange) { text.focus(); text.setSelectionRange(start + replacement.length, start + replacement.length); }
      if (formatStatus) formatStatus.textContent = "Formatting inserted. Save the chapter to keep it."; updateWordCount();
    };
    if (chapterImageButton && window.KficsBookTools) {
      chapterImageButton.disabled = true;
      window.KficsBookTools.rpc("kfics_has_upgrade", { p_upgrade_key: "chapter_images" }).then(function (owned) {
        chapterImageUnlocked = owned === true; chapterImageButton.disabled = !chapterImageUnlocked;
        if (chapterImageStatus) chapterImageStatus.textContent = chapterImageUnlocked ? "Chapter pictures unlocked. JPG, PNG, or WebP · up to 5 MB." : "Unlock chapter pictures with XP on the Upgrades page.";
      }).catch(function () { if (chapterImageStatus) chapterImageStatus.textContent = "Sign in and unlock chapter pictures on the Upgrades page to use this."; });
      chapterImageButton.onclick = function () {
        if (!chapterImageUnlocked) { if (chapterImageStatus) chapterImageStatus.textContent = "Buy Chapter pictures on the Upgrades page first."; return; }
        var imageFile = chapterImageFile && chapterImageFile.files && chapterImageFile.files[0];
        if (!imageFile) { if (chapterImageStatus) chapterImageStatus.textContent = "Choose an image file first."; return; }
        chapterImageButton.disabled = true; if (chapterImageStatus) chapterImageStatus.textContent = "Uploading image…";
        window.KficsBookTools.uploadImage(imageFile, "chapters").then(function (path) {
          var alt = String(chapterImageAlt && chapterImageAlt.value || "Chapter illustration").replace(/[<>"']/g, "").slice(0, 200) || "Chapter illustration";
          var text = form.elements.content, snippet = '<img src="kfics-media:' + path + '" alt="' + esc(alt) + '">', start = typeof text.selectionStart === "number" ? text.selectionStart : text.value.length, end = typeof text.selectionEnd === "number" ? text.selectionEnd : start;
          text.value = text.value.slice(0, start) + snippet + text.value.slice(end); editorDirty = true; if (text.setSelectionRange) { text.focus(); text.setSelectionRange(start + snippet.length, start + snippet.length); }
          if (chapterImageFile) chapterImageFile.value = ""; if (chapterImageStatus) chapterImageStatus.textContent = "Image uploaded and inserted. Save the draft to keep it in your chapter."; updateWordCount();
        }).catch(function (error) { if (chapterImageStatus) chapterImageStatus.textContent = error.message || "The image upload failed."; }).then(function () { chapterImageButton.disabled = !chapterImageUnlocked; });
      };
    }
    if (ageSlot && window.KficsBookTools) ageSelect = window.KficsBookTools.mountAgeLabel(ageSlot, "G");
    function renderCoverPreview() {
      if (!coverPreview) return;
      coverPreview.innerHTML = cover({ title: form.elements.title.value || "Your title", cover_style: coverStyle ? coverStyle.value : "coral", cover_font: coverFont ? coverFont.value : "serif", cover_image_path: pendingCoverFile ? "" : coverPath }, false);
      if (pendingCoverFile && coverObjectUrl) { var image = document.createElement("img"); image.className = "cover-photo"; image.src = coverObjectUrl; image.alt = ""; coverPreview.firstChild.insertBefore(image, coverPreview.firstChild.firstChild); }
      if (coverRemove) coverRemove.hidden = !(coverPath || pendingCoverFile);
    }
    if (coverStyle) coverStyle.onchange = renderCoverPreview;
    if (coverFont) coverFont.onchange = renderCoverPreview;
    if (form.elements.title) form.elements.title.oninput = renderCoverPreview;
    if (coverFile && coverFile.parentNode) {
      var coverSearch = document.createElement("div"), coverSearchInput = document.createElement("input"), coverSearchButton = document.createElement("button"), coverSearchStatus = document.createElement("p"), coverSearchResults = document.createElement("div"), coverSearchNote = document.createElement("p");
      coverSearch.className = "cover-online-search"; coverSearchInput.type = "search"; coverSearchInput.maxLength = 120; coverSearchInput.placeholder = "Search for a cover picture"; coverSearchInput.setAttribute("aria-label", "Search Cube Dash image sources");
      coverSearchButton.type = "button"; coverSearchButton.className = "button button-outline button-small"; coverSearchButton.textContent = "Search image sources";
      coverSearchStatus.className = "cover-editor-status"; coverSearchStatus.setAttribute("role", "status"); coverSearchResults.className = "cover-search-results";
      coverSearchNote.className = "cover-editor-status"; coverSearchNote.textContent = "Search uses your linked Cube Dash account and can return images from third-party sites. Check the original source and usage rights before publishing; the image stays hosted by its source.";
      coverSearch.appendChild(coverSearchInput); coverSearch.appendChild(coverSearchButton); coverSearch.appendChild(coverSearchStatus); coverSearch.appendChild(coverSearchResults); coverSearch.appendChild(coverSearchNote); coverFile.parentNode.appendChild(coverSearch);
      coverSearchButton.onclick = function () {
        var term = String(coverSearchInput.value || "").replace(/^\s+|\s+$/g, "");
        if (term.length < 2) { coverSearchStatus.textContent = "Type at least 2 characters to search."; return; }
        if (!window.KficsCubeDash || typeof window.KficsCubeDash.imageSearchMany !== "function") { coverSearchStatus.textContent = "Cube Dash image search is unavailable. Reload the page and try again."; return; }
        coverSearchButton.disabled = true; coverSearchStatus.textContent = "Searching Cube Dash for several matches…"; coverSearchResults.textContent = "";
        window.KficsCubeDash.imageSearchMany(term, function (data) {
          coverSearchButton.disabled = false;
          var results = data && Array.isArray(data.results) ? data.results : [], shown = 0;
          results.forEach(function (result) {
            var image = safeCoverRemote(result && result.url);
            if (!image) return;
            var titleText = String(result.title || term).replace(/[\u0000-\u001f]/g, " ").substring(0, 120), choice = document.createElement("button"), thumb = document.createElement("img"), title = document.createElement("span"), sourceNote = document.createElement("small"), sourceLink = document.createElement("a");
            choice.type = "button"; choice.className = "cover-search-choice"; choice.setAttribute("aria-label", "Use image: " + titleText);
            thumb.src = image; thumb.alt = ""; thumb.loading = "lazy"; choice.appendChild(thumb);
            title.textContent = titleText; choice.appendChild(title);
            sourceNote.textContent = "Found via Cube Dash · verify source and rights"; choice.appendChild(sourceNote);
            choice.onclick = function () {
              var credited = image.split("#")[0] + "#kfics-credit=" + encodeURIComponent(JSON.stringify({ source: image.split("#")[0], license_url: image.split("#")[0], creator: "Creator not listed · Cube Dash search", license: "Check source rights before use" }));
              coverPath = credited; pendingCoverFile = null; editorDirty = true; if (coverObjectUrl) { window.URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = ""; } if (coverFile) coverFile.value = "";
              coverSearchStatus.textContent = "Image selected. Its source link is saved with the cover; confirm you have permission to use it."; if (coverStatus) coverStatus.textContent = "Cube Dash image selected; source rights need checking."; renderCoverPreview();
            };
            sourceLink.href = image; sourceLink.className = "cover-image-source"; sourceLink.textContent = "Open source image"; sourceLink.setAttribute("target", "_blank"); sourceLink.setAttribute("rel", "noopener noreferrer");
            coverSearchResults.appendChild(choice); coverSearchResults.appendChild(sourceLink); shown += 1;
          });
          coverSearchStatus.textContent = shown ? shown + " distinct result" + (shown === 1 ? "" : "s") + " found. Check source and usage rights before publishing." : "No image found for \"" + term + "\". Try another phrase, such as X-Tale Undertale or XGaster.";
        }, function (error) {
          coverSearchButton.disabled = false;
          coverSearchStatus.textContent = error && error.message || "Cube Dash image search failed. Try again.";
        });
      };
    }
    if (coverFile) coverFile.onchange = function () {
      var file = coverFile.files && coverFile.files[0]; if (!file) return;
      if (["image/jpeg", "image/png", "image/webp"].indexOf(file.type) < 0 || file.size > 5 * 1024 * 1024) { coverFile.value = ""; if (coverStatus) coverStatus.textContent = "Choose a JPG, PNG or WebP image no larger than 5 MB."; return; }
      pendingCoverFile = file;
      if (coverObjectUrl) window.URL.revokeObjectURL(coverObjectUrl);
      coverObjectUrl = window.URL.createObjectURL(file);
      if (coverStatus) coverStatus.textContent = "Photo ready. Save the draft to put it on your book.";
      renderCoverPreview();
    };
    if (coverRemove) coverRemove.onclick = function () {
      coverPath = ""; pendingCoverFile = null; editorDirty = true;
      if (coverObjectUrl) { window.URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = ""; }
      if (coverFile) coverFile.value = "";
      if (coverStatus) coverStatus.textContent = "Photo removed. Save the draft to keep this change.";
      renderCoverPreview();
    };
    renderCoverPreview();
    function updateChapterUi() {
      if (chapterCountLabel) chapterCountLabel.textContent = chapterCount + (chapterCount === 1 ? " chapter" : " chapters");
      if (chapterHeading) chapterHeading.textContent = editingChapterId ? "Edit a saved chapter" : (chapterCount ? "Add another chapter" : "First chapter");
      if (chapterHelp) chapterHelp.textContent = editingChapterId ? "Your changes will update this chapter." : (chapterCount ? "Edit a saved chapter below, or add chapter " + (chapterCount + 1) + "." : "Start wherever feels right.");
      if (saveButton) saveButton.textContent = editingChapterId ? "Save chapter changes →" : (chapterCount ? "Save chapter →" : "Save draft →");
      if (cancelChapterButton) { cancelChapterButton.hidden = !editingChapterId; cancelChapterButton.style.display = editingChapterId ? "" : "none"; }
      if (statusLabel) { statusLabel.textContent = selectedStatus === "published" ? "Published" : "Draft · not published"; statusLabel.className = "draft-status" + (selectedStatus === "published" ? " published" : ""); }
      if (publish) {
        var canCreateAndPublish = !storyId && !!session;
        publish.disabled = selectedStatus === "published" || !session || (!!storyId && !isStoryOwner);
        publish.textContent = selectedStatus === "published" ? "Published ✓" : (!session ? "Sign in to publish" : (!isStoryOwner && storyId ? "Only the owner can publish" : (!storyId || !chapterCount ? "Save & publish →" : "Publish story →")));
        publish.title = selectedStatus === "published" ? "This book is already published." : (!session ? "Sign in before publishing." : (!isStoryOwner && storyId ? "Only the book owner can publish." : (!storyId || !chapterCount ? "Save and verify this story and its first chapter, then publish." : "Publish this saved book.")));
        if (canCreateAndPublish) publish.disabled = false;
      }
    }
    function mountCollaborators(id) {
      var box = $("[data-collaboration]"), list = box && $("[data-collaborator-list]", box), info = box && $("[data-collaboration-status]", box);
      if (!box || !list) return;
      list.textContent = "";
      if (!id) { box.hidden = true; return; }
      box.hidden = false;
      if (!isStoryOwner) { info.textContent = "You’re an invited collaborator. You can edit the book and its quiz; only the owner can invite people or publish."; list.textContent = ""; return; }
      info.textContent = "Choose from accepted friends. Invited collaborators can edit the book and its quiz; you remain the owner and only you can publish.";
      K.request("/rest/v1/rpc/social_list_friends", "POST", {}, null, function (friendError, friends) {
        K.request("/rest/v1/rpc/social_list_story_collaborators", "POST", { p_story_id: Number(id) }, null, function (collabError, collaborators) {
          if (friendError || collabError) { info.textContent = (friendError || collabError).message; return; }
          friends = (friends || []).filter(function (friend) { return friend.status === "accepted"; }); collaborators = collaborators || [];
          var ids = [], seen = {}, i;
          friends.forEach(function (friend) { if (!seen[friend.user_id]) { seen[friend.user_id] = true; ids.push(friend.user_id); } });
          collaborators.forEach(function (friend) { if (!seen[friend.user_id]) { seen[friend.user_id] = true; ids.push(friend.user_id); } });
          function draw(profiles) {
            var all = {}, j, friend, row, avatar, link, action, profile;
            (profiles || []).forEach(function (p) { all[p.id] = p; });
            collaborators.forEach(function (p) { all[p.user_id] = p; });
            list.textContent = "";
            if (!ids.length) { list.textContent = "Add a friend in Community first to invite a collaborator."; return; }
            ids.forEach(function (friendId) {
              friend = friends.filter(function (f) { return String(f.user_id) === String(friendId); })[0] || collaborators.filter(function (f) { return String(f.user_id) === String(friendId); })[0];
              profile = all[friendId] || { display_name: friend.display_name || friend.username || "K-fics member" };
              row = document.createElement("div"); row.className = "collaborator-row";
              avatar = document.createElement("span"); avatar.className = "inline-author-avatar collaborator-avatar"; avatar.setAttribute("aria-hidden", "true"); if (window.KficsAvatar) window.KficsAvatar.render(avatar, profile, friend.username || profile.display_name); row.appendChild(avatar);
              link = document.createElement("a"); link.href = "/profile?id=" + encodeURIComponent(friendId); link.textContent = "@" + (friend.username || "member"); row.appendChild(link);
              action = document.createElement("button"); action.type = "button"; action.className = "button button-outline button-small";
              var active = collaborators.some(function (p) { return String(p.user_id) === String(friendId); }); action.textContent = active ? "Remove collaborator" : "Invite to collaborate";
              action.onclick = function () { action.disabled = true; K.request("/rest/v1/rpc/social_set_story_collaborator", "POST", { p_story_id: Number(id), p_friend_id: friendId, p_collaborate: !active }, null, function (error) { if (error) { info.textContent = error.message; action.disabled = false; return; } info.textContent = active ? "Collaborator removed." : "Friend invited to collaborate."; mountCollaborators(id); }); };
              row.appendChild(action); list.appendChild(row);
            });
            collaborators.forEach(function (person) { if (!friends.some(function (f) { return String(f.user_id) === String(person.user_id); })) {
              row = document.createElement("div"); row.className = "collaborator-row"; avatar = document.createElement("span"); avatar.className = "inline-author-avatar collaborator-avatar"; if (window.KficsAvatar) window.KficsAvatar.render(avatar, person, person.username); row.appendChild(avatar);
              link = document.createElement("a"); link.href = "/profile?id=" + encodeURIComponent(person.user_id); link.textContent = "@" + (person.username || "former friend"); row.appendChild(link);
              action = document.createElement("button"); action.type = "button"; action.className = "button button-outline button-small"; action.textContent = "Remove collaborator"; action.onclick = function () { K.request("/rest/v1/rpc/social_set_story_collaborator", "POST", { p_story_id: Number(id), p_friend_id: person.user_id, p_collaborate: false }, null, function (error) { if (error) info.textContent = error.message; else mountCollaborators(id); }); }; row.appendChild(action); list.appendChild(row);
            } });
          }
          if (!ids.length) { draw([]); return; }
          K.request("/rest/v1/profiles?select=id,display_name,avatar_path,avatar_emoji,avatar_design,avatar_animation&id=in." + encodeURIComponent("(" + ids.join(",") + ")"), "GET", null, null, function (profileError, profiles) { draw(profileError ? [] : profiles); });
        });
      });
    }
    function showChapters(chapters) {
      var html = "", i, order, chapter;
      chaptersData = chapters || [];
      chapterCount = 0;
      for (i = 0; i < chaptersData.length; i++) {
        chapter = chaptersData[i]; order = Number(chapter.chapter_order) || (i + 1);
        if (order > chapterCount) chapterCount = order;
        html += '<div><span>' + order + '</span><strong>' + esc(chapter.title || ("Chapter " + order)) + '</strong>';
        if (chapter.id !== undefined && chapter.id !== null && chapter.id !== "") html += '<button class="button button-outline button-small" type="button" data-edit-chapter-index="' + i + '">Edit</button>';
        html += '</div>';
      }
      if (savedList) savedList.innerHTML = html || "";
      updateChapterUi();
    }
    function clearChapterEditor() {
      editingChapterId = "";
      form.elements.chapter_title.value = ""; form.elements.content.value = "";
      updateChapterUi(); updateWordCount();
    }
    function beginEditChapter(index) {
      var chapter = chaptersData[index];
      if (!chapter || chapter.id === undefined || chapter.id === null) return;
      function populate() {
        editingChapterId = String(chapter.id);
        form.elements.chapter_title.value = chapter.title || "";
        form.elements.content.value = chapter.content || "";
        updateChapterUi(); updateWordCount();
        if (form.elements.chapter_title.focus) form.elements.chapter_title.focus();
      }
      if (selectedStatus === "published" && isStoryOwner) {
        request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId) + "&author_id=eq." + encodeURIComponent(session.user.id), "PATCH", { status: "draft" }, { Prefer: "return=representation" }, function (error) {
          if (error) { notice("This story could not be unpublished for editing: " + error.message, "error"); return; }
          selectedStatus = "draft"; updateChapterUi(); populate();
          notice("Story unpublished. Your edits will stay in draft until you publish it again.", "message");
        });
      } else { populate(); if (selectedStatus === "published" && !isStoryOwner) notice("Your first saved change will return this book to draft; its owner can publish it again when ready.", "message"); }
    }
    if (savedList) savedList.onclick = function (event) {
      var node = event.target || event.srcElement, value;
      while (node && node !== savedList) {
        value = node.getAttribute ? node.getAttribute("data-edit-chapter-index") : null;
        if (value !== null && value !== "") { beginEditChapter(Number(value)); return; }
        node = node.parentNode;
      }
    };
    if (cancelChapterButton) cancelChapterButton.onclick = clearChapterEditor;
    function loadStory(id, story) {
      var chapterLoadToken = storyLoadToken;
      loadingStory = true; if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Loading story…"; }
      editorDirty = false;
      storyId = id; storyOwnerId = String(story.author_id || ""); isStoryOwner = !!(session && session.user && storyOwnerId === String(session.user.id)); selectedStatus = story.status || "draft"; editingChapterId = "";
      form.elements.chapter_title.value = ""; form.elements.content.value = ""; showChapters([]); updateWordCount();
      form.elements.title.value = story.title || ""; form.elements.summary.value = story.summary || "";
      if (coverStyle) coverStyle.value = /^(coral|sage|blue|plum|gold)$/.test(story.cover_style) ? story.cover_style : "coral";
      if (coverFont) coverFont.value = /^(serif|sans|display)$/.test(story.cover_font) ? story.cover_font : "serif";
      coverPath = story.cover_image_path || ""; previousCoverPath = coverPath; pendingCoverFile = null;
      if (coverObjectUrl) { window.URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = ""; }
      if (coverFile) coverFile.value = "";
      if (coverStatus) coverStatus.textContent = "";
      renderCoverPreview();
      if (story.genre) { var genreFound = false, genreIndex; for (genreIndex = 0; genreIndex < form.elements.genre.options.length; genreIndex++) if (form.elements.genre.options[genreIndex].value === story.genre) genreFound = true; if (!genreFound) { var genreOption = document.createElement("option"); genreOption.value = story.genre; genreOption.text = story.genre; form.elements.genre.appendChild(genreOption); } }
      form.elements.genre.value = story.genre || "Contemporary";
      if (ageSelect) ageSelect.value = story.age_label || "G";
      mountCollaborators(id);
      if (authorQuiz) { authorQuiz.hidden = false; authorQuiz.setAttribute("data-story-id", String(id)); authorQuiz.removeAttribute("data-kfics-quiz-mounted"); if (window.KFICSQuizzes) window.KFICSQuizzes.mount(authorQuiz); }
      request("/rest/v1/chapters?select=id,title,content,chapter_order&story_id=eq." + encodeURIComponent(id) + "&order=chapter_order.asc", "GET", null, null, function (error, chapters) {
        if (chapterLoadToken !== storyLoadToken || String(id) !== String(storyId)) return;
        loadingStory = false; if (saveButton) saveButton.disabled = false;
        if (error) { updateChapterUi(); notice(error.message, "error"); return; }
        showChapters(chapters || []);
        if (editMode && String(id) === String(editStoryId) && chapters && chapters.length) beginEditChapter(0);
        updateChapterUi();
      });
      updateChapterUi();
    }
    function loadWriterStories() {
      if (!session || !picker) return;
      request("/rest/v1/stories?select=id,author_id,title,summary,genre,status,age_label,cover_style,cover_font,cover_image_path&author_id=eq." + encodeURIComponent(session.user.id) + "&order=updated_at.desc", "GET", null, null, function (error, stories) {
        if (error) { notice(error.message, "error"); return; }
        request("/rest/v1/rpc/social_list_collaborative_stories", "POST", {}, null, function (collabError, collaborative) {
        if (collabError) { notice("Collaborative books could not be loaded: " + collabError.message, "error"); collaborative = []; }
        var i, option, wanted = param("story"), combined = (stories || []).slice();
        for (i = 0; collaborative && i < collaborative.length; i++) if (!combined.some(function (owned) { return String(owned.id) === String(collaborative[i].id); })) combined.push(collaborative[i]);
        for (i = 0; stories && i < stories.length; i++) {
          option = document.createElement("option"); option.value = stories[i].id; option.text = stories[i].title + (stories[i].status === "published" ? " (published)" : " (draft)"); picker.appendChild(option);
        }
        for (i = 0; collaborative && i < collaborative.length; i++) { option = document.createElement("option"); option.value = collaborative[i].id; option.text = collaborative[i].title + " (collaboration)"; picker.appendChild(option); }
        if (wanted) {
          for (i = 0; i < combined.length; i++) if (String(combined[i].id) === wanted) {
            var selectedStory = combined[i]; picker.value = wanted;
            if (editMode && String(selectedStory.status).toLowerCase() === "published") {
              if (String(selectedStory.author_id) !== String(session.user.id)) { loadStory(selectedStory.id, selectedStory); notice("You can collaborate on this book. Your first saved edit will unpublish it until its owner republishes it.", "message"); break; }
              request("/rest/v1/stories?id=eq." + encodeURIComponent(selectedStory.id) + "&author_id=eq." + encodeURIComponent(session.user.id), "PATCH", { status: "draft" }, { Prefer: "return=representation" }, function (editError) {
                if (editError) { notice("This story could not be unpublished for editing: " + editError.message, "error"); return; }
                selectedStory.status = "draft";
                for (var optionIndex = 0; optionIndex < picker.options.length; optionIndex++) if (String(picker.options[optionIndex].value) === String(selectedStory.id)) picker.options[optionIndex].text = selectedStory.title + " (draft)";
                loadStory(selectedStory.id, selectedStory);
                notice("Story unpublished. Its details and first chapter are ready to edit; publish again when you’re ready.", "message");
              });
            } else loadStory(selectedStory.id, selectedStory);
            break;
          }
        }
        });
      });
    }
    if (picker) picker.onchange = function () {
      var id = picker.value, i, hadUnsavedChanges = editorDirty, loadToken;
      if (hadUnsavedChanges && !window.confirm("You have unsaved changes in this editor. Discard them and switch stories?")) { picker.value = storyId || ""; return; }
      loadToken = ++storyLoadToken;
      editorDirty = false;
      if (!id) {
        loadingStory = false; if (saveButton) saveButton.disabled = false;
        storyId = ""; storyOwnerId = ""; isStoryOwner = false; selectedStatus = "draft"; editingChapterId = ""; mountCollaborators(""); if (authorQuiz) { authorQuiz.hidden = true; authorQuiz.setAttribute("data-story-id", ""); authorQuiz.removeAttribute("data-kfics-quiz-mounted"); authorQuiz.textContent = ""; } if (ageSelect) ageSelect.value = "G"; showChapters([]);
        coverPath = ""; previousCoverPath = ""; pendingCoverFile = null;
        if (coverStyle) coverStyle.value = "coral"; if (coverFont) coverFont.value = "serif";
        if (coverObjectUrl) { window.URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = ""; }
        if (coverFile) coverFile.value = ""; if (coverStatus) coverStatus.textContent = ""; renderCoverPreview();
        form.elements.title.value = ""; form.elements.summary.value = ""; form.elements.genre.value = "Choose a genre";
        form.elements.chapter_title.value = ""; form.elements.content.value = "";
        editorDirty = false; updateChapterUi(); updateWordCount(); return;
      }
      for (i = 0; i < picker.options.length; i++) if (picker.options[i].value === id) {
        loadingStory = true; if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Loading story…"; }
        request("/rest/v1/stories?select=id,author_id,title,summary,genre,status,age_label,cover_style,cover_font,cover_image_path&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
          if (loadToken !== storyLoadToken) return;
          if (error || !rows || !rows[0]) { loadingStory = false; if (saveButton) saveButton.disabled = false; editorDirty = hadUnsavedChanges; picker.value = storyId || ""; updateChapterUi(); notice(error ? error.message : "That story could not be loaded.", "error"); return; }
          loadStory(rows[0].id, rows[0]);
        }); break;
      }
    };
    function publishBook() {
      if (!session || !session.user) { publishAfterSave = false; notice("Sign in before publishing a story.", "error"); return; }
      if (!isStoryOwner || !storyId || !chapterCount) { publishAfterSave = false; notice("Save the story and at least one chapter first. Only its owner can publish it.", "error"); return; }
      if (publish) { publish.disabled = true; publish.textContent = "Publishing…"; }
      notice("Publishing…", "message");
      request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId) + "&author_id=eq." + encodeURIComponent(session.user.id), "PATCH", { status: "published" }, { Prefer: "return=representation" }, function (error, rows) {
        publishAfterSave = false;
        if (!error && (!rows || !rows.length || rows[0].status !== "published")) error = { message: "K-fics could not confirm the book was published. Refresh the page and try again." };
        if (error) { updateChapterUi(); notice("Publishing failed: " + error.message, "error"); return; }
        selectedStatus = "published"; updateChapterUi(); notice("Published. Everyone can now read this story.", "message");
      });
    }
    if (publish) publish.onclick = function () {
      try { startPublish(); }
      catch (publishError) { publishAfterSave = false; savingDraft = false; if (saveButton) saveButton.disabled = false; updateChapterUi(); notice("Publishing stopped unexpectedly: " + (publishError && publishError.message ? publishError.message : publishError) + ". Your text is still in the editor.", "error"); }
    };
    function startPublish() {
      if (!session || !session.user) { notice("Sign in before publishing a story.", "error"); return; }
      if (storyId && !isStoryOwner) { notice("Only the book owner can publish this story.", "error"); return; }
      if (savingDraft) { notice("Your chapter is still saving. Wait for the save confirmation before publishing.", "message"); return; }
      var hasEditorText = !!String(form.elements.content.value || "").trim();
      /* A new cover (or other book details) changed while the editor is empty: save those details first, then publish. */
      if (storyId && chapterCount && !hasEditorText && !editingChapterId && (pendingCoverFile || coverPath !== previousCoverPath || editorDirty)) {
        publishAfterSave = true;
        notice("Saving your book details, then publishing…", "message");
        if (form.onsubmit) form.onsubmit({ preventDefault: function () {} });
        return;
      }
      /* Opening a book from the Desk loads chapter 1 into the editor. If nothing was changed, publish straight away instead of forcing a re-save. */
      if (!storyId || !chapterCount || (editorDirty && (hasEditorText || editingChapterId)) || (!editingChapterId && hasEditorText)) {
        if (!String(form.elements.title.value || "").trim() || !String(form.elements.summary.value || "").trim() || !String(form.elements.content.value || "").trim()) { notice("Add a title, summary, and chapter text before publishing.", "error"); return; }
        publishAfterSave = true;
        notice("Saving your chapter, then publishing…", "message");
        if (form.onsubmit) form.onsubmit({ preventDefault: function () {} });
        else { publishAfterSave = false; notice("Save the draft first, then publish it.", "error"); }
        return;
      }
      publishBook();
    }
    form.onsubmit = function (event) {
      event.preventDefault();
      if (loadingStory) { publishAfterSave = false; notice("Your saved chapters are still loading. Wait a moment, then save again.", "message"); return; }
      if (!session) { publishAfterSave = false; notice("Sign in before saving a story.", "error"); return; }
      if (form.elements.genre.value === "Choose a genre") { publishAfterSave = false; notice("Choose a genre before saving.", "error"); return; }
      var metadata = { title: form.elements.title.value.trim(), summary: form.elements.summary.value.trim(), genre: form.elements.genre.value,
        cover_style: coverStyle ? coverStyle.value : "coral", cover_font: coverFont ? coverFont.value : "serif", cover_image_path: coverPath || null };
      if (ageSelect && window.KficsBookTools) { try { metadata.age_label = window.KficsBookTools.agePayload(ageSelect).age_label; } catch (ageError) { publishAfterSave = false; notice(ageError.message, "error"); return; } }
      function persistStoryDetails() {
        var chapterTitleInput = form.elements.chapter_title.value, chapterContentInput = form.elements.content.value;
        var chapterTitle = chapterTitleInput.trim(), chapterContent = chapterContentInput.trim();
        request("/rest/v1/rpc/kfics_save_book_draft", "POST", {
          p_story_id: storyId ? Number(storyId) : null,
          p_chapter_id: editingChapterId ? Number(editingChapterId) : null,
          p_title: metadata.title, p_summary: metadata.summary, p_genre: metadata.genre,
          p_age_label: metadata.age_label || "G", p_cover_style: metadata.cover_style,
          p_cover_font: metadata.cover_font, p_cover_image_path: metadata.cover_image_path,
          p_chapter_title: chapterTitle, p_chapter_content: chapterContent
        }, null, function (error, result) {
          if (error || !result || !result.story_id || !result.chapter_id) {
            publishAfterSave = false;
            savingDraft = false; if (saveButton) saveButton.disabled = false;
            updateChapterUi(); notice(error ? error.message : "The draft was not confirmed as saved. Your text is still in the editor; try again.", "error"); return;
          }
          var wasNew = !storyId, savedStoryId = result.story_id, savedChapterId = result.chapter_id;
          if (wasNew) {
            if (picker) { var option = document.createElement("option"); option.value = savedStoryId; option.text = metadata.title + " (draft)"; picker.appendChild(option); picker.value = String(savedStoryId); }
            mountCollaborators(savedStoryId);
          }
          storyId = savedStoryId; storyOwnerId = storyOwnerId || String(session.user.id); isStoryOwner = storyOwnerId === String(session.user.id);
          selectedStatus = "draft";
          request("/rest/v1/chapters?select=id,title,content,chapter_order&id=eq." + encodeURIComponent(savedChapterId) + "&story_id=eq." + encodeURIComponent(savedStoryId) + "&limit=1", "GET", null, null, function (verifyError, savedRows) {
            savingDraft = false; if (saveButton) saveButton.disabled = false;
            if (verifyError || !savedRows || !savedRows[0] || String(savedRows[0].content || "") !== chapterContent) {
              editingChapterId = savedChapterId;
              publishAfterSave = false; updateChapterUi(); notice("K-fics could not verify that the full chapter text was saved. Your text is still in the editor; try Save draft again before leaving.", "error"); return;
            }
            var chapter = savedRows[0], foundChapter = false;
            var changedWhileSaving = form.elements.title.value.trim() !== metadata.title || form.elements.summary.value.trim() !== metadata.summary || form.elements.genre.value !== metadata.genre || form.elements.chapter_title.value !== chapterTitleInput || form.elements.content.value !== chapterContentInput || (coverStyle && coverStyle.value !== metadata.cover_style) || (coverFont && coverFont.value !== metadata.cover_font) || (ageSelect && ageSelect.value !== metadata.age_label) || coverPath !== (metadata.cover_image_path || "") || !!pendingCoverFile;
            var oldCoverPath = previousCoverPath;
            for (var i = 0; i < chaptersData.length; i++) if (String(chaptersData[i].id) === String(savedChapterId)) { chaptersData[i] = chapter; foundChapter = true; break; }
            if (!foundChapter) chaptersData.push(chapter);
            previousCoverPath = metadata.cover_image_path || "";
            if (oldCoverPath && oldCoverPath !== previousCoverPath && !/^https:\/\//i.test(oldCoverPath) && window.KficsBookTools) window.KficsBookTools.deleteImage(oldCoverPath).catch(function () {});
            if (changedWhileSaving) { editingChapterId = String(savedChapterId); editorDirty = true; publishAfterSave = false; }
            else { editingChapterId = ""; coverPath = metadata.cover_image_path || ""; editorDirty = false; form.elements.chapter_title.value = ""; form.elements.content.value = ""; }
            showChapters(chaptersData); updateWordCount(); updateChapterUi();
            notice(changedWhileSaving ? "Draft saved and verified. Changes made while saving are still in the editor; save again before leaving." : "Draft saved and the full chapter text was verified in your account.", "message");
            if (publishAfterSave) publishBook();
          });
        });
      }
      /* Existing book with an empty editor: save just the title/summary/cover so a new cover isn't blocked by "add chapter text". */
      var detailsOnly = !!storyId && !editingChapterId && !form.elements.content.value.trim();
      function persistDetailsOnly() {
        var payload = { title: metadata.title, summary: metadata.summary, genre: metadata.genre, cover_style: metadata.cover_style, cover_font: metadata.cover_font, cover_image_path: metadata.cover_image_path };
        if (metadata.age_label) payload.age_label = metadata.age_label;
        request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId), "PATCH", payload, { Prefer: "return=representation" }, function (error, rows) {
          savingDraft = false; if (saveButton) saveButton.disabled = false;
          if (error) publishAfterSave = false;
          if (!error && (!rows || !rows.length)) { publishAfterSave = false; error = { message: "K-fics could not confirm the book details were saved. Refresh and try again." }; }
          if (error) { updateChapterUi(); notice(error.message, "error"); return; }
          var oldCoverPath = previousCoverPath;
          previousCoverPath = metadata.cover_image_path || ""; coverPath = previousCoverPath; editorDirty = false;
          if (oldCoverPath && oldCoverPath !== previousCoverPath && !/^https:\/\//i.test(oldCoverPath) && window.KficsBookTools) window.KficsBookTools.deleteImage(oldCoverPath).catch(function () {});
          if (coverStatus) coverStatus.textContent = previousCoverPath ? "Cover saved." : "Cover removed.";
          updateChapterUi(); notice("Book details and cover saved.", "message");
          if (publishAfterSave) publishBook();
        });
      }
      function saveStoryDetails() {
        if (savingDraft) return;
        savingDraft = true; if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Saving draft…"; }
        var persist = detailsOnly ? persistDetailsOnly : persistStoryDetails;
        if (!pendingCoverFile) { persist(); return; }
        if (!window.KficsBookTools) { publishAfterSave = false; savingDraft = false; if (saveButton) saveButton.disabled = false; updateChapterUi(); notice("Image uploads are unavailable right now.", "error"); return; }
        window.KficsBookTools.uploadImage(pendingCoverFile, "covers").then(function (path) {
          coverPath = path; metadata.cover_image_path = path; pendingCoverFile = null; previousCoverPath = previousCoverPath || "";
          if (coverObjectUrl) { window.URL.revokeObjectURL(coverObjectUrl); coverObjectUrl = ""; }
          if (coverStatus) coverStatus.textContent = "Photo uploaded. Saving your book…";
          renderCoverPreview(); persist();
        }).catch(function (error) { publishAfterSave = false; savingDraft = false; if (saveButton) saveButton.disabled = false; updateChapterUi(); notice(error.message, "error"); });
      }
      if (!metadata.title || !metadata.summary || (!detailsOnly && !form.elements.content.value.trim())) { publishAfterSave = false; notice("Add a title, summary and chapter text before saving.", "error"); return; }
      var chapterWords = countChapterWords(form.elements.content.value), chapterWordLimit = READER_LIMITS.wordsPerPage * READER_LIMITS.maxPagesPerChapter;
      if (chapterWords > chapterWordLimit) { publishAfterSave = false; notice("This chapter is " + chapterWords + " words, above the current " + chapterWordLimit + "-word cap. Shorten it or ask an admin to raise the limit; your text has not been changed.", "error"); return; }
      saveStoryDetails();
    };
    var content = form.elements.content, wordCount = $("[data-word-count]"), limitNote = $("[data-reader-limit-note]");
    function updateWordCount() {
      if (!content || !wordCount) return;
      var words = countChapterWords(content.value), pages = Math.max(1, Math.ceil(words / READER_LIMITS.wordsPerPage));
      wordCount.textContent = words + (words === 1 ? " word" : " words") + " · " + pages + " / " + READER_LIMITS.maxPagesPerChapter + " pages";
      wordCount.setAttribute("data-over-limit", words > READER_LIMITS.wordsPerPage * READER_LIMITS.maxPagesPerChapter ? "true" : "false");
    }
    if (content) content.oninput = updateWordCount;
    loadReaderLimits(function (settingsError, limits) {
      if (settingsError) {
        if (limitNote) limitNote.textContent = "750 words per page · 10 pages per chapter (default; server migration not installed)";
        return;
      }
      READER_LIMITS = limits;
      if (limitNote) limitNote.textContent = limits.wordsPerPage + " words per page · " + limits.maxPagesPerChapter + " pages per chapter";
      updateWordCount();
    });
    loadWriterStories(); updateChapterUi(); updateWordCount();
  }
  function filterCards(raw) {
    var text = String(raw || "").toLowerCase().replace(/^\s+|\s+$/g, ""), cards = $$("[data-story-card]"), chip = $(".genre-chip.selected"), genre = chip ? (chip.getAttribute("data-genre") || "all") : "all", j, shown = 0, status = $("[data-search-status]");
    for (j = 0; j < cards.length; j++) { var textHit = !text || (cards[j].getAttribute("data-search") || "").indexOf(text) >= 0, genreHit = genre === "all" || String(cards[j].getAttribute("data-genre") || "").toLowerCase() === genre, hit = textHit && genreHit; cards[j].style.display = hit ? "" : "none"; if (hit) shown++; }
    if (status) status.textContent = (text || genre !== "all") && cards.length ? (shown ? "Showing " + shown + " of " + cards.length + " stories." : "No stories match the selected search and genre.") : "";
  }
  function reapplyFilter() { var input = $(".browse-search input"); if (input) filterCards(input.value); }
  function wireSearch() {
    var forms = $$(".top-search-wrap, .browse-search"), chips = $$(".genre-chip"), i, input = $(".browse-search input"), q = param("q").replace(/\+/g, " ");
    for (i = 0; i < forms.length; i++) forms[i].onsubmit = function (event) { event.preventDefault(); var field = this.querySelector("input"), value = field ? field.value : ""; if (field && value === "XGASTER" && isDiscoverView()) { try { window.sessionStorage.setItem("kfics.soul.entry", "xgaster"); } catch (ignoreStorage) {} window.location.href = "/soul"; return; } filterCards(value); };
    for (i = 0; i < chips.length; i++) chips[i].onclick = function (event) { if (event && event.preventDefault) event.preventDefault(); var all = $$(".genre-chip"), j; for (j = 0; j < all.length; j++) { all[j].className = all[j].className.replace(/\s*selected\b/g, ""); all[j].removeAttribute("aria-current"); } this.className += " selected"; this.setAttribute("aria-current", "true"); filterCards(input ? input.value : ""); };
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
    var links = $$("[data-site-nav] a"), i, more = $("[data-nav-more]"), panel = $("[data-nav-more-panel]"), moreActive = false;
    for (i = 0; i < links.length; i++) {
      var on = links[i].getAttribute("data-nav") === name;
      links[i].className = on ? "current" : "";
      if (on) links[i].setAttribute("aria-current", "page"); else links[i].removeAttribute("aria-current");
      if (on && panel) { var parent = links[i].parentNode; while (parent && parent !== panel) parent = parent.parentNode; if (parent === panel) moreActive = true; }
    }
    if (more) more.className = "nav-more-toggle" + (moreActive ? " has-current" : "");
  }
  /* Profile (cached per page) — also tells the nav whether to show the Admin link. */
  var profileState = { loaded: false, loading: false, value: null, waiting: [] };
  function myProfile(done) {
    if (!session || !session.user) { done(null, null); return; }
    if (profileState.loaded) { done(null, profileState.value); return; }
    profileState.waiting.push(done);
    if (profileState.loading) return;
    profileState.loading = true;
    request("/rest/v1/profiles?select=id,display_name,is_admin,is_owner,avatar_path,avatar_emoji,avatar_design,avatar_animation&id=eq." + encodeURIComponent(session.user.id) + "&limit=1", "GET", null, null, function (error, rows) {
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
  function showOverwriteMenu() {
    var button = $("[data-overwrite-menu]");
    var resetButton = $("[data-overwrite-reset-menu]");
    var helperButton = $("[data-overwrite-helper-menu]");
    var path = window.location.pathname || "/";
    var overwriteTouchHandled = false, resetTouchHandled = false;
    if (/^\/soul(?:\.html)?\/?$/.test(path)) return;
    function isActive() { try { return window.sessionStorage.getItem("kfics.overwrite.inline") === "1"; } catch (ignore) { return false; } }
    var visualVersion = "20261212-reset-draft-v1";
    function loadVisualEditor(startEditor, onLoaded) {
      if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.version === visualVersion && window.KficsOverwriteVisual.start && window.KficsOverwriteVisual.resetAll && window.KficsOverwriteVisual.openHelper) {
        if (startEditor) window.KficsOverwriteVisual.start();
        if (onLoaded) onLoaded();
        return;
      }
      var script = $('script[src^="/kfics-overwrite-visual.js"]');
      if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.version !== visualVersion) window.KficsOverwriteVisual = null;
      if (script && String(script.src || "").indexOf("v=" + visualVersion) < 0) {
        if (script.parentNode) script.parentNode.removeChild(script);
        script = null;
      }
      if (script && script.getAttribute("data-overwrite-load-failed") === "true") {
        if (script.parentNode) script.parentNode.removeChild(script);
        script = null;
      }
      if (!script) {
        script = document.createElement("script");
        script.src = "/kfics-overwrite-visual.js?v=" + visualVersion;
        script.onerror = function () {
          script.setAttribute("data-overwrite-load-failed", "true");
          if (!startEditor && !onLoaded) return;
          try { window.sessionStorage.removeItem("kfics.overwrite.inline"); } catch (ignore) {}
          if (onLoaded) notice("The RESET dialog could not load. Check the connection and tap [RESET] to retry.", "error");
          else notice("The in-place editor did not load. Please reload and try again.", "error");
        };
        document.body.appendChild(script);
      }
      if (startEditor || onLoaded) {
        var onReady = function () {
          if (!window.KficsOverwriteVisual || window.KficsOverwriteVisual.version !== visualVersion) {
            if (onLoaded) notice("The RESET controls did not load the current version. Reload the page and try again.", "error");
            return;
          }
          if (startEditor && isActive()) window.KficsOverwriteVisual.start();
          if (onLoaded) onLoaded();
        };
        if (script.addEventListener) script.addEventListener("load", onReady, false);
        else script.onload = onReady;
      }
    }
    /* The editor asset also applies saved public edits; toolbar activation remains role-gated below. */
    loadVisualEditor(false);
    if (!session) return;
    if (!button) {
      var actions = $(".top-actions");
      if (!actions) return;
      button = document.createElement("button");
      button.type = "button";
      button.className = "button overwrite-menu-button";
      button.setAttribute("data-overwrite-menu", "true");
      button.setAttribute("aria-label", "Toggle the in-place Overwrite editor");
      button.textContent = "[OVERWRITE]";
      button.hidden = true;
      actions.appendChild(button);
    }
    request("/rest/v1/rpc/kfics_overwrite_status", "POST", {}, null, function (error, result) {
      if (error) { notice("Could not check Overwrite/RESET access. Check your connection and reload.", "error"); return; }
      var access = result && Object.prototype.toString.call(result) === "[object Array]" ? result[0] : result;
      if (!access || access.can_open_editor !== true) {
        button.hidden = true; button.style.display = "none";
        if (resetButton) { resetButton.hidden = true; resetButton.style.display = "none"; resetButton.onclick = null; }
        if (helperButton) { helperButton.hidden = true; helperButton.style.display = "none"; helperButton.onclick = null; }
        return;
      }
      button.hidden = false; button.style.display = "";
      if (access.is_overwriter === true || access.is_creator === true) {
        if (!resetButton) {
          resetButton = document.createElement("button");
          resetButton.type = "button";
          resetButton.className = "button overwrite-reset-menu-button";
          resetButton.setAttribute("data-overwrite-reset-menu", "true");
          resetButton.setAttribute("aria-label", "Choose a RESET scope");
          resetButton.textContent = "[RESET]";
          button.parentNode.insertBefore(resetButton, button.nextSibling);
        }
        resetButton.hidden = false; resetButton.style.display = "";
        resetButton.onclick = function (event) {
          if (resetTouchHandled && event && event.type === "click") {
            resetTouchHandled = false;
            if (event.preventDefault) event.preventDefault();
            return false;
          }
          function openReset() {
            if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.resetAll) window.KficsOverwriteVisual.resetAll(access.is_overwriter === true);
            else notice("The reset control did not load. Please reload and try again.", "error");
          }
          if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.resetAll) openReset();
          else loadVisualEditor(false, openReset);
        };
        if (resetButton.getAttribute("data-overwrite-touch-bound") !== "true" && resetButton.addEventListener) {
          resetButton.setAttribute("data-overwrite-touch-bound", "true");
          resetButton.addEventListener("touchend", function (event) {
            if (event.preventDefault) event.preventDefault();
            if (event.stopPropagation) event.stopPropagation();
            resetTouchHandled = true;
            window.setTimeout(function () { resetTouchHandled = false; }, 1200);
            if (resetButton.onclick) resetButton.onclick(event);
          }, false);
        }
        if (!helperButton) {
          helperButton = document.createElement("button");
          helperButton.type = "button";
          helperButton.className = "button overwrite-helper-menu-button";
          helperButton.setAttribute("data-overwrite-helper-menu", "true");
          helperButton.setAttribute("aria-label", "Open the safe AI action and code helper");
          helperButton.textContent = "[AI HELPER]";
          var helperAnchor = resetButton || button;
          helperAnchor.parentNode.insertBefore(helperButton, helperAnchor.nextSibling);
        }
        helperButton.hidden = false; helperButton.style.display = "";
        helperButton.onclick = function (event) {
          if (event && event.preventDefault) event.preventDefault();
          if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.openHelper) window.KficsOverwriteVisual.openHelper();
          else { loadVisualEditor(false, function () { if (window.KficsOverwriteVisual && window.KficsOverwriteVisual.openHelper) window.KficsOverwriteVisual.openHelper(); }); }
          return false;
        };
      } else if (resetButton) {
        resetButton.hidden = true; resetButton.style.display = "none"; resetButton.onclick = null;
        if (helperButton) { helperButton.hidden = true; helperButton.style.display = "none"; helperButton.onclick = null; }
      } else if (helperButton) {
        helperButton.hidden = true; helperButton.style.display = "none"; helperButton.onclick = null;
      }
      function updateButton() {
        var active = isActive();
        button.textContent = active ? "[EXIT OVERWRITE]" : "[OVERWRITE]";
        button.setAttribute("aria-pressed", active ? "true" : "false");
        if (active) loadVisualEditor(true);
      }
      button.onclick = function (event) {
        if (overwriteTouchHandled && event && event.type === "click") {
          overwriteTouchHandled = false;
          if (event.preventDefault) event.preventDefault();
          return false;
        }
        if (event && event.preventDefault) event.preventDefault();
        if (isActive()) {
          try { window.sessionStorage.removeItem("kfics.overwrite.inline"); } catch (ignore) {}
          window.location.reload();
          return false;
        }
        try { window.sessionStorage.setItem("kfics.overwrite.inline", "1"); } catch (ignore) {}
        updateButton();
        return false;
      };
      if (button.getAttribute("data-overwrite-touch-bound") !== "true" && button.addEventListener) {
        button.setAttribute("data-overwrite-touch-bound", "true");
        button.addEventListener("touchend", function (event) {
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
          overwriteTouchHandled = true;
          window.setTimeout(function () { overwriteTouchHandled = false; }, 1200);
          if (button.onclick) button.onclick(event);
        }, false);
      }
      updateButton();
    });
  }
  function ensureLyricsNav() {
    var navs = $$("[data-site-nav]"), i, nav, panel, link, before;
    for (i = 0; i < navs.length; i++) {
      nav = navs[i];
      if (nav.querySelector('[data-nav="lyrics"]')) continue;
      panel = nav.querySelector("[data-nav-more-panel]");
      if (!panel) continue;
      link = document.createElement("a");
      link.href = "/lyrics";
      link.setAttribute("data-nav", "lyrics");
      link.textContent = "Lyrics";
      before = panel.querySelector("[data-nav-admin]");
      if (before && before.parentNode === panel) panel.insertBefore(link, before); else panel.appendChild(link);
    }
    if (/^\/lyrics(?:-write)?\/?$/.test(window.location.pathname)) markNav("lyrics");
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
    enableKoboNativeSelects();
    authUi(); accountUi(); wireRouting(); routeHome();
    ensureLyricsNav();
    if (!configured()) { loadDesk(); return; }
    showAdminLink(); showOverwriteMenu(); heartbeat(); window.setInterval(heartbeat, 120000); loadHome(); loadStory(); loadReader(); loadLibrary(); loadDesk(); wireSearch(); wireRefresh(); showAnnouncements();
    var account = $(".account-form:not([data-profile-form])"), profile = $("[data-profile-form]"), writer = $("form[data-write-form]");
    if (account) handleAccount(account);
    if (profile) handleProfile(profile);
    if (writer) {
      if (!param("story") && param("new") !== "1") { window.location.replace("/desk"); return; }
      gateFeaturePage($("main.editor-wrap"), "writing", function () { handleWrite(writer); });
    }
  }
  window.KFICS = { request: request, esc: esc, notice: notice, param: param, configured: configured, getSession: function () { return session; }, saveSession: saveSession, requestSignOut: requestSignOut, myProfile: myProfile, safePath: safePath, checkFeatureAccess: checkFeatureAccess, gateFeaturePage: gateFeaturePage };
  init();
}());
