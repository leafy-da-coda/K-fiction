(function (window, document) {
  "use strict";
  var K = window.KFICS;
  if (!K) return;
  var $ = function (selector, root) { return (root || document).querySelector(selector); };
  var RIGHTS = {
    original: "Original song",
    licensed: "Permission / licence",
    creative_commons: "Creative Commons",
    public_domain: "Public domain"
  };
  function text(node, value) { if (node) node.textContent = String(value == null ? "" : value); }
  function setStatus(node, value) { text(node, value); }
  function profileName(profile) {
    if (Array.isArray(profile)) profile = profile[0];
    return profile && (profile.display_name || profile.username) || "K-fics writer";
  }
  function safeHttpUrl(raw) {
    if (!raw) return "";
    try { var parsed = new URL(raw); return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : ""; }
    catch (e) { return ""; }
  }
  function make(tag, cls, value) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  }
  function readerToken() {
    var key = "kfics.lyrics.reader", token = "";
    try { token = String(window.localStorage.getItem(key) || "").toLowerCase(); } catch (ignore) {}
    if (!/^[0-9a-f]{32}$/.test(token)) {
      token = "";
      while (token.length < 32) token += Math.floor(Math.random() * 16).toString(16);
      try { window.localStorage.setItem(key, token); } catch (ignoreAgain) {}
    }
    return token;
  }
  function readCount(value) { var n = Number(value); return isFinite(n) && n >= 0 ? Math.floor(n) : 0; }


  /* Likes and comments on songs. */
  var songStats = {};
  function signedIn() { var s = K.getSession && K.getSession(); return s && s.user ? s.user : null; }
  function songSocial(row) {
    var wrap = make("div", "lyrics-social"), stats = songStats[String(row.id)] || { like_count: 0, liked_by_me: false, comment_count: 0 };
    var like = make("button", "button button-small " + (stats.liked_by_me ? "button-coral" : "button-outline"), ""), talk = make("button", "button button-outline button-small", "");
    var panel = make("div", "lyrics-comments"), listNode = make("div", "lyrics-comment-list"), form = document.createElement("form"), box = document.createElement("textarea"), send = make("button", "button button-coral button-small", "Post comment"), note = make("p", "lyrics-comment-status");
    like.type = "button"; talk.type = "button"; send.type = "submit"; panel.hidden = true;
    function drawLike() { like.textContent = (stats.liked_by_me ? "♥ Liked" : "♡ Like") + " · " + (Number(stats.like_count) || 0); like.className = "button button-small " + (stats.liked_by_me ? "button-coral" : "button-outline"); like.setAttribute("aria-pressed", stats.liked_by_me ? "true" : "false"); }
    function drawTalk() { talk.textContent = (panel.hidden ? "Comments" : "Hide comments") + " · " + (Number(stats.comment_count) || 0); talk.setAttribute("aria-expanded", panel.hidden ? "false" : "true"); }
    drawLike(); drawTalk();
    like.onclick = function () {
      if (!signedIn()) { window.location.href = "/account"; return; }
      like.disabled = true;
      K.request("/rest/v1/rpc/kfics_set_post_like", "POST", { p_type: "lyrics", p_id: Number(row.id), p_liked: !stats.liked_by_me }, null, function (error, result) {
        like.disabled = false;
        if (error || !result) { note.textContent = error ? error.message : "Your like was not saved."; panel.hidden = false; drawTalk(); return; }
        stats.liked_by_me = !!result.liked; stats.like_count = Number(result.like_count) || 0; songStats[String(row.id)] = stats; drawLike();
      });
    };
    function loadComments() {
      listNode.textContent = "Loading comments…";
      K.request("/rest/v1/rpc/kfics_list_lyrics_comments", "POST", { p_lyrics_id: Number(row.id), p_limit: 100, p_offset: 0 }, null, function (error, comments) {
        if (error) { listNode.textContent = error.message; return; }
        while (listNode.firstChild) listNode.removeChild(listNode.firstChild);
        comments = comments || []; stats.comment_count = comments.length; drawTalk();
        if (!comments.length) { listNode.appendChild(make("p", "lyrics-comment-empty", "No comments yet. Say something nice.")); return; }
        for (var i = 0; i < comments.length; i++) (function (c) {
          var item = make("article", "lyrics-comment"), who = make("a", "lyrics-comment-author", (c.profile && (c.profile.display_name || c.profile.username)) || "K-fics member");
          who.href = "/profile?id=" + encodeURIComponent(c.author_id);
          if (c.profile && c.profile.name_color && window.KficsNameColors) { try { window.KficsNameColors.apply(who, c.profile.name_color); } catch (ignoreColor) {} }
          item.appendChild(who); item.appendChild(make("p", "", c.body));
          if (c.can_delete) { var del = make("button", "button button-quiet button-small", "Delete"); del.type = "button"; del.onclick = function () {
            if (!window.confirm("Delete this comment?")) return;
            del.disabled = true;
            K.request("/rest/v1/rpc/kfics_delete_lyrics_comment", "POST", { p_comment_id: Number(c.id) }, null, function (delError) { if (delError) { del.disabled = false; note.textContent = delError.message; return; } loadComments(); });
          }; item.appendChild(del); }
          listNode.appendChild(item);
        }(comments[i]));
      });
    }
    talk.onclick = function () { panel.hidden = !panel.hidden; drawTalk(); if (!panel.hidden) loadComments(); };
    box.name = "body"; box.rows = 3; box.maxLength = 2000; box.setAttribute("aria-label", "Write a comment about this song");
    form.noValidate = true; form.appendChild(box); form.appendChild(send);
    form.onsubmit = function (event) {
      if (event && event.preventDefault) event.preventDefault();
      if (!signedIn()) { window.location.href = "/account"; return false; }
      var body = String(box.value || "").replace(/^\s+|\s+$/g, "");
      if (!body) { note.textContent = "Write a comment first."; return false; }
      send.disabled = true; note.textContent = "Posting…";
      K.request("/rest/v1/rpc/kfics_post_lyrics_comment", "POST", { p_lyrics_id: Number(row.id), p_body: body }, null, function (error) {
        send.disabled = false;
        if (error) { note.textContent = error.message; return; }
        box.value = ""; note.textContent = "Comment posted."; loadComments();
      });
      return false;
    };
    if (!signedIn()) { form.style.display = "none"; note.textContent = "Sign in to like or comment."; }
    panel.appendChild(listNode); panel.appendChild(form); panel.appendChild(note);
    wrap.appendChild(like); wrap.appendChild(talk); wrap.appendChild(panel);
    return wrap;
  }
  function initList() {
    var root = $ ("[data-lyrics-list-page]");
    if (!root) return;
    var list = $("[data-lyrics-list]", root), status = $("[data-lyrics-status]", root), empty = $("[data-lyrics-empty]", root), search = $("[data-lyrics-search]", root), ownWrap = $("[data-lyrics-own]", root), ownList = $("[data-lyrics-own-list]", root), rows = [];
    function render() {
      while (list.firstChild) list.removeChild(list.firstChild);
      var query = String(search.value || "").toLowerCase().trim(), shown = 0;
      rows.forEach(function (row) {
        var submitter = profileName(row.profiles);
        var haystack = [row.title, row.source_credit, row.license_details, submitter, row.lyrics].join(" ").toLowerCase();
        if (query && haystack.indexOf(query) < 0) return;
        shown++;
        var card = make("article", "lyrics-card"), header = make("div", "lyrics-head"), title = make("h2", "", row.title || "Untitled song");
        var badge = make("span", "lyrics-tag", RIGHTS[row.rights_basis] || "Lyrics"), meta = make("p", "lyrics-meta"), reads = make("span", "lyrics-read-count", " · Reads: " + readCount(row.read_count));
        header.appendChild(title); header.appendChild(badge); card.appendChild(header);
        meta.textContent = "Shared by " + submitter + (row.source_credit ? " · Songwriter / artist: " + row.source_credit : " · Original song");
        meta.appendChild(reads);
        card.appendChild(meta);
        if (row.license_details) card.appendChild(make("p", "lyrics-meta", row.license_details));
        var toggle = make("button", "button button-outline button-small", "Read lyrics"), body = make("pre", "lyrics-content", row.lyrics || "");
        toggle.type = "button"; toggle.setAttribute("aria-expanded", "false"); body.hidden = true;
        toggle.addEventListener("click", function () {
          var open = body.hidden;
          body.hidden = !open;
          toggle.setAttribute("aria-expanded", open ? "true" : "false");
          toggle.textContent = open ? "Hide lyrics" : "Read lyrics";
          if (open && toggle.getAttribute("data-read-recorded") !== "true") {
            toggle.setAttribute("data-read-recorded", "pending");
            K.request("/rest/v1/rpc/kfics_record_lyrics_read", "POST", { p_lyrics_id: Number(row.id), p_reader_token: readerToken() }, null, function (readError, result) {
              if (readError || !result) { toggle.removeAttribute("data-read-recorded"); return; }
              toggle.setAttribute("data-read-recorded", "true");
              reads.textContent = " · Reads: " + readCount(result.read_count);
            });
          }
        });
        card.appendChild(toggle); card.appendChild(body);
        card.appendChild(songSocial(row));
        var source = safeHttpUrl(row.source_url);
        if (source) {
          var sourceLine = make("p", "lyrics-source"), link = make("a", "", "Open source / licence details");
          link.href = source; link.target = "_blank"; link.rel = "noopener noreferrer"; sourceLine.appendChild(link); card.appendChild(sourceLine);
        }
        if (row.id != null) card.id = "lyric-" + row.id;
        list.appendChild(card);
      });
      var lyricHash = /^#lyric-([0-9a-zA-Z-]+)$/.exec(window.location.hash || ""), lyricTarget = lyricHash && document.getElementById("lyric-" + lyricHash[1]);
      if (lyricTarget && !window.__kficsLyricHashOpened) { window.__kficsLyricHashOpened = true; var lyricToggle = lyricTarget.querySelector("button"); if (lyricToggle && lyricToggle.getAttribute("aria-expanded") === "false") lyricToggle.click(); if (lyricTarget.scrollIntoView) lyricTarget.scrollIntoView(); }
      empty.hidden = shown > 0;
      if (rows.length) setStatus(status, shown + (shown === 1 ? " song found." : " songs found."));
      else setStatus(status, "There are no published lyrics yet.");
    }
    if (search) search.addEventListener("input", render);
    K.request("/rest/v1/lyrics?select=id,title,lyrics,rights_basis,source_credit,license_details,source_url,author_id,created_at,read_count,profiles!lyrics_author_id_fkey(display_name,username)&status=eq.published&order=updated_at.desc&limit=100", "GET", null, null, function (error, data) {
      if (error) { setStatus(status, "Could not load lyrics right now. Please try again later."); return; }
      rows = Array.isArray(data) ? data : [];
      render();
      var ids = []; for (var r = 0; r < rows.length; r++) if (rows[r] && rows[r].id != null) ids.push(Number(rows[r].id));
      if (ids.length) K.request("/rest/v1/rpc/kfics_lyrics_social_stats", "POST", { p_ids: ids }, null, function (statsError, statRows) {
        if (statsError || !statRows) return;
        for (var j = 0; j < statRows.length; j++) songStats[String(statRows[j].lyrics_id)] = statRows[j];
        render();
      });
    });
    var session = K.getSession();
    if (session && session.user && session.user.id) {
      ownWrap.hidden = false;
      K.request("/rest/v1/lyrics?select=id,title,status,updated_at&author_id=eq." + encodeURIComponent(session.user.id) + "&order=updated_at.desc&limit=100", "GET", null, null, function (error, mine) {
        if (error) { ownList.textContent = "Could not load your songs right now."; return; }
        mine = Array.isArray(mine) ? mine : [];
        if (!mine.length) { ownList.textContent = "You have not saved any lyrics yet."; return; }
        var ul = document.createElement("ul");
        mine.forEach(function (song) {
          var li = document.createElement("li"), a = make("a", "", song.title || "Untitled song"), state = make("span", "lyrics-meta", " — " + song.status);
          a.href = "/lyrics-write?id=" + encodeURIComponent(song.id); li.appendChild(a); li.appendChild(state); ul.appendChild(li);
        });
        while (ownList.firstChild) ownList.removeChild(ownList.firstChild);
        ownList.appendChild(ul);
      });
    }
  }

  function initEditor() {
    var root = $("[data-lyrics-editor]"), form = $("[data-lyrics-form]");
    if (!root || !form) return;
    var status = $("[data-lyrics-editor-status]", root), rightsSelect = form.elements.rights_basis, creditField = $("[data-credit-field]", root), licenseField = $("[data-license-field]", root), sourceField = $("[data-source-field]", root), credit = form.elements.source_credit, details = form.elements.license_details, count = $("[data-lyrics-count]", root), buttons = Array.prototype.slice.call(root.querySelectorAll("[data-save-lyrics]"));
    var session = K.getSession(), recordId = K.param("id");
    if (!session || !session.user || !session.user.id) { root.textContent = "Sign in to write and manage lyrics. "; var login = document.createElement("a"); login.href = "/account"; login.textContent = "Sign in or create an account"; root.appendChild(login); return; }
    function rightsUi() {
      var other = rightsSelect.value !== "original";
      creditField.hidden = !other; licenseField.hidden = !other; sourceField.hidden = !other;
      credit.required = other; details.required = other;
    }
    function updateCount() { text(count, form.elements.lyrics.value.length + " / 15000 characters"); }
    function applyRecord(row) {
      form.elements.title.value = row.title || "";
      form.elements.lyrics.value = row.lyrics || "";
      rightsSelect.value = row.rights_basis || "original";
      credit.value = row.source_credit || "";
      details.value = row.license_details || "";
      form.elements.source_url.value = row.source_url || "";
      form.elements.rights_attested.checked = row.rights_attested === true;
      text($("[data-lyrics-heading]", root), "Edit your lyrics.");
      text($("[data-lyrics-state]", root), row.status === "published" ? "Published · editable" : "Draft · not published");
      rightsUi(); updateCount();
    }
    function load() {
      if (!recordId) { rightsUi(); updateCount(); return; }
      setStatus(status, "Loading your lyrics…");
      K.request("/rest/v1/lyrics?select=id,title,lyrics,rights_basis,source_credit,license_details,source_url,rights_attested,status&id=eq." + encodeURIComponent(recordId) + "&author_id=eq." + encodeURIComponent(session.user.id) + "&limit=1", "GET", null, null, function (error, rows) {
        if (error || !rows || !rows[0]) { setStatus(status, "Could not find those lyrics in your account."); buttons.forEach(function (button) { button.disabled = true; }); return; }
        applyRecord(rows[0]); setStatus(status, "Your lyrics are ready to edit.");
      });
    }
    function save(nextStatus, button) {
      var title = String(form.elements.title.value || "").trim(), lyricText = String(form.elements.lyrics.value || "").trim(), basis = rightsSelect.value, sourceCredit = String(credit.value || "").trim(), licenseDetails = String(details.value || "").trim(), sourceUrl = String(form.elements.source_url.value || "").trim(), attested = form.elements.rights_attested.checked;
      if (!title || !lyricText) { setStatus(status, "Add a title and lyrics first."); return; }
      if (nextStatus === "published") {
        if (!attested) { setStatus(status, "Confirm you have the right to share these lyrics before publishing."); return; }
        if (basis !== "original" && (!sourceCredit || !licenseDetails)) { setStatus(status, "Add the songwriter/source credit and permission, licence, or public-domain details before publishing."); return; }
      }
      var payload = { title: title, lyrics: lyricText, rights_basis: basis, source_credit: basis === "original" ? "" : sourceCredit, license_details: basis === "original" ? "" : licenseDetails, source_url: basis === "original" ? null : (safeHttpUrl(sourceUrl) || null), rights_attested: attested, status: nextStatus, updated_at: new Date().toISOString() };
      if (!safeHttpUrl(sourceUrl) && sourceUrl) { setStatus(status, "The source URL must begin with http:// or https://."); return; }
      button.disabled = true; buttons.forEach(function (item) { item.disabled = true; });
      setStatus(status, nextStatus === "published" ? "Publishing your lyrics…" : "Saving your draft…");
      function done(error, data) {
        buttons.forEach(function (item) { item.disabled = false; });
        if (error) { setStatus(status, error.message || "Could not save your lyrics."); return; }
        var saved = Array.isArray(data) && data[0] ? data[0] : null;
        if (saved && saved.id) recordId = String(saved.id);
        else if (data && data.id) recordId = String(data.id);
        if (recordId) window.history.replaceState(null, "", "/lyrics-write?id=" + encodeURIComponent(recordId));
        text($("[data-lyrics-state]", root), nextStatus === "published" ? "Published" : "Draft · not published");
        setStatus(status, nextStatus === "published" ? "Published. Your lyrics are now visible on the Lyrics page." : "Draft saved. Only you can see it until you publish.");
      }
      if (recordId) K.request("/rest/v1/lyrics?id=eq." + encodeURIComponent(recordId) + "&author_id=eq." + encodeURIComponent(session.user.id), "PATCH", payload, { Prefer: "return=representation" }, done);
      else { payload.author_id = session.user.id; K.request("/rest/v1/lyrics", "POST", payload, { Prefer: "return=representation" }, done); }
    }
    rightsSelect.addEventListener("change", rightsUi);
    form.elements.lyrics.addEventListener("input", updateCount);
    buttons.forEach(function (button) { button.addEventListener("click", function () { save(button.getAttribute("data-save-lyrics"), button); }); });
    K.gateFeaturePage(root, "writing", load);
  }
  initList();
  initEditor();
}(window, document));
