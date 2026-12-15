/* K-fics live co-editing page. Plain ES5 (runs on Kobo). Two layers share this page:
 *   1. Everywhere: poll the server every few seconds, show who else is here, merge other people's changes into
 *      yours with a three-way merge, and save with compare-and-set so nothing is ever silently overwritten.
 *   2. Modern browsers: kfics-coedit-live.js is loaded on top and edits flow between people as you type.
 * If the live layer can't start or drops out for good, this page simply carries on in layer 1. */
(function () {
  "use strict";
  var K = window.KFICS, M = window.KficsMerge, root = document.querySelector("[data-coedit-page]");
  if (!K || !M || !root) return;

  var POLL_MS = 4000, LIVE_SYNC_MS = 6000, HIDDEN_MS = 20000, SAVE_DELAY = 1500, MAX_MERGE_RETRIES = 6;
  var $ = function (sel) { return root.querySelector(sel); };
  var textarea = $("[data-coedit-text]"), S = {
    id: 0, storyId: 0, you: null, rev: 0, baseText: "", epoch: 0, live: null, liveRequested: false, liveFailed: false,
    editors: [], livePeers: [], leftAt: {}, conflict: null, saving: false, syncing: false, destroyed: false, online: true,
    saveTimer: 0, syncTimer: 0, noticeTimer: 0, retries: 0, lastSaved: "", forcedPoll: K.param("mode") === "poll"
  };

  function el(tag, cls, txt) { var n = document.createElement(tag); if (cls) n.className = cls; if (txt !== undefined) n.textContent = txt; return n; }
  function show(n, on) { if (n) n.style.display = on ? "" : "none"; }
  function rpc(name, args, done) { K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, done); }
  function clock() { var d = new Date(), z = function (x) { return (x < 10 ? "0" : "") + x; }; return z(d.getHours()) + ":" + z(d.getMinutes()) + ":" + z(d.getSeconds()); }
  function fail(msg) { var e = $("[data-coedit-error]"); e.textContent = msg; show(e, true); show($("[data-coedit-app]"), false); }
  function setMode(state, label) { var m = $("[data-coedit-mode]"); m.setAttribute("data-state", state); m.textContent = label; }
  function setSaved(msg) { $("[data-coedit-saved]").textContent = msg; }
  function notice(msg, ms) {
    var n = $("[data-coedit-notice]"); window.clearTimeout(S.noticeTimer);
    if (!msg) { show(n, false); return; }
    n.textContent = msg; show(n, true);
    if (ms) S.noticeTimer = window.setTimeout(function () { show(n, false); }, ms);
  }
  function updateCount() { $("[data-coedit-count]").textContent = String(textarea.value.length); }

  /* ---------- people ---------- */
  var PALETTE = ["#b5483a", "#2f6f8f", "#6b8e23", "#8a5a9a", "#b07d1e", "#2e7d6b", "#9a4a6a", "#4a5a9a"];
  function colorFor(id) { var h = 0, i; id = String(id); for (i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0xffff; return PALETTE[h % PALETTE.length]; }
  function renderPeople() {
    var box = $("[data-coedit-people]"), byId = {}, order = [], i, p, chip, dot, note, list;
    function add(id, name, mode, extra) {
      if (!byId[id]) { byId[id] = { id: id, name: name }; order.push(id); }
      byId[id].mode = mode || byId[id].mode; if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) byId[id][k] = extra[k];
    }
    /* Someone who just left the live channel can linger in the database heartbeat list for ~25s; don't show them. */
    for (i = 0; i < S.editors.length; i++) { if (S.leftAt[S.editors[i].id] && new Date().getTime() - S.leftAt[S.editors[i].id] < 30000) continue; add(S.editors[i].id, S.editors[i].name, S.editors[i].mode); }
    for (i = 0; i < S.livePeers.length; i++) add(S.livePeers[i].id, S.livePeers[i].name, "live", { typing: S.livePeers[i].typing, line: S.livePeers[i].line });
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!order.length) { box.appendChild(el("span", "coedit-alone", "Only you have this chapter open right now.")); return; }
    for (i = 0; i < order.length; i++) {
      p = byId[order[i]]; chip = el("span", "coedit-person");
      dot = el("span", "coedit-dot", String(p.name || "?").charAt(0).toUpperCase()); dot.style.background = colorFor(p.id);
      chip.appendChild(dot); chip.appendChild(document.createTextNode(p.name + " "));
      note = p.typing ? "typing…" + (p.line ? " (line " + p.line + ")" : "") : (p.mode === "live" ? "live" : "on a slower device");
      chip.appendChild(el("small", "", note)); box.appendChild(chip);
    }
  }

  /* ---------- text helpers ---------- */
  function setTextKeepingCaret(next) {
    var cur = textarea.value, focused = document.activeElement === textarea, s = textarea.selectionStart, e = textarea.selectionEnd, top = textarea.scrollTop, r;
    if (cur === next) return;
    r = M.range(cur, next); textarea.value = next;
    if (focused && typeof s === "number") { try { textarea.setSelectionRange(M.mapIndex(s, r), M.mapIndex(e, r)); } catch (x) {} }
    textarea.scrollTop = top; updateCount();
  }
  function markDirty() { S.lastSaved = ""; setSaved("Unsaved changes…"); }
  function markSaved() { S.lastSaved = clock(); setSaved("All changes saved · " + S.lastSaved); }

  /* ---------- layer 1: polling, merging, compare-and-set saving ---------- */
  function scheduleSave(ms) {
    window.clearTimeout(S.saveTimer);
    if (S.live || S.destroyed) return;
    S.saveTimer = window.setTimeout(pollSave, ms === undefined ? SAVE_DELAY : ms);
  }
  function pollSave() {
    if (S.live || S.saving || S.conflict || S.destroyed) return;
    var mine = textarea.value;
    if (mine === S.baseText) { markSaved(); return; }
    S.saving = true; setSaved("Saving…");
    rpc("kfics_collab_save_text", { p_chapter_id: S.id, p_base_rev: S.rev, p_content: mine }, function (err, r) {
      S.saving = false;
      if (err) { S.online = false; setSaved("Couldn’t save (" + err.message + "). Retrying…"); scheduleSave(5000); return; }
      S.online = true;
      if (r.conflict) {
        if (++S.retries > MAX_MERGE_RETRIES) { S.retries = 0; notice("Others are editing very quickly — saving will resume in a moment.", 4000); scheduleSave(3000); return; }
        integrate(r.content, r.rev); return;
      }
      S.retries = 0; S.rev = r.rev; S.baseText = mine; if (r.epoch) S.epoch = r.epoch;
      if (textarea.value !== mine) { markDirty(); scheduleSave(); } else markSaved();
    });
  }
  /* Someone else's version of the chapter arrived. Fold it into what's on screen. */
  function integrate(theirs, rev) {
    var mine = textarea.value, res;
    if (mine === S.baseText) {
      if (theirs !== mine) { setTextKeepingCaret(theirs); notice("Updated with changes from others.", 3000); }
      S.baseText = theirs; S.rev = rev; if (S.saving === false) markSaved(); return;
    }
    res = M.merge3(S.baseText, mine, theirs);
    S.baseText = theirs; S.rev = rev;
    if (res.clean) {
      setTextKeepingCaret(res.text); notice("Merged someone else’s changes with yours.", 4000); markDirty(); scheduleSave(200);
    } else showConflicts(res);
  }

  /* ---------- conflicts ---------- */
  function showConflicts(res) {
    var list = $("[data-coedit-conflict-list]"), n = 0, i, c, box, row, name;
    S.conflict = res; window.clearTimeout(S.saveTimer);
    while (list.firstChild) list.removeChild(list.firstChild);
    for (i = 0; i < res.segments.length; i++) {
      c = res.segments[i].conflict; if (!c) continue;
      name = "coedit-choice-" + n; box = el("div", "coedit-conflict");
      box.appendChild(el("strong", "", "Passage " + (n + 1)));
      row = el("div", "coedit-version"); row.appendChild(el("strong", "", "Your version")); row.appendChild(document.createTextNode(c.mine.join("\n") || "(deleted)")); box.appendChild(row);
      row = el("div", "coedit-version"); row.appendChild(el("strong", "", "Their version")); row.appendChild(document.createTextNode(c.theirs.join("\n") || "(deleted)")); box.appendChild(row);
      [["mine", "Keep mine"], ["theirs", "Keep theirs"], ["both", "Keep both"]].forEach(function (o, idx) {
        var label = el("label"), input = document.createElement("input");
        input.type = "radio"; input.name = name; input.value = o[0]; if (idx === 0) input.checked = true;
        label.appendChild(input); label.appendChild(document.createTextNode(o[1])); box.appendChild(label);
      });
      list.appendChild(box); n++;
    }
    show($("[data-coedit-conflicts]"), true);
    notice("Two versions of the same passage need your decision before saving continues.");
    try { $("[data-coedit-conflicts]").scrollIntoView(); } catch (e) {}
  }
  function applyConflicts() {
    var boxes = $("[data-coedit-conflict-list]").querySelectorAll(".coedit-conflict"), choices = [], i, picked, inputs, j;
    for (i = 0; i < boxes.length; i++) {
      picked = "mine"; inputs = boxes[i].querySelectorAll("input");
      for (j = 0; j < inputs.length; j++) if (inputs[j].checked) picked = inputs[j].value;
      choices.push(picked);
    }
    textarea.value = M.build(S.conflict.segments, choices); updateCount();
    S.conflict = null; show($("[data-coedit-conflicts]"), false); notice("Your choices were applied.", 3000);
    userEdited();
  }

  /* ---------- sync loop (presence + incoming changes) ---------- */
  function nextSyncDelay() { return document.hidden === true ? HIDDEN_MS : (S.live ? LIVE_SYNC_MS : POLL_MS); }
  function scheduleSync(ms) { window.clearTimeout(S.syncTimer); if (!S.destroyed) S.syncTimer = window.setTimeout(sync, ms === undefined ? nextSyncDelay() : ms); }
  function sync() {
    if (S.destroyed) return;
    if (S.syncing) { scheduleSync(); return; }
    S.syncing = true;
    var live = !!S.live;
    rpc("kfics_collab_sync", { p_chapter_id: S.id, p_since_rev: S.rev, p_mode: live ? "live" : "poll", p_want_state: live, p_epoch: live ? S.epoch : null }, function (err, r) {
      S.syncing = false;
      if (err) { S.online = false; if (!S.live) setMode("offline", "Offline — your changes are kept and will sync when you reconnect"); scheduleSync(); return; }
      if (!S.online || (!S.live && $("[data-coedit-mode]").getAttribute("data-state") === "offline")) { S.online = true; if (!S.live) setMode("poll", "Syncing every few seconds"); }
      S.online = true; S.editors = r.editors || []; renderPeople();
      if (S.live) {
        if (r.epoch !== S.epoch) S.live.epochChanged();
        else { if (r.state) S.live.mergeState(r.state, r.state_clock, r.rev); S.rev = r.rev; }
      } else if (r.changed && typeof r.content === "string" && !S.conflict) {
        if (r.rev !== S.rev) integrate(r.content, r.rev);
        if (r.epoch) S.epoch = r.epoch;
      }
      scheduleSync();
    });
  }

  /* ---------- editing ---------- */
  function userEdited() {
    updateCount();
    if (S.live) { S.live.localChanged(); return; }
    markDirty(); scheduleSave();
  }
  textarea.oninput = userEdited;
  textarea.onkeyup = function () { if (S.live) S.live.cursorMoved(); };
  textarea.onclick = function () { if (S.live) S.live.cursorMoved(); };
  $("[data-coedit-save]").onclick = function () {
    if (S.live) { S.live.snapshotNow(); return; }
    window.clearTimeout(S.saveTimer); pollSave();
  };
  $("[data-coedit-conflict-apply]").onclick = applyConflicts;
  window.onbeforeunload = function (e) {
    var unsaved = S.live ? S.live.hasUnsaved() : (textarea.value !== S.baseText);
    if (unsaved && !S.destroyed) { var m = "You have changes that haven’t synced yet."; if (e) e.returnValue = m; return m; }
  };
  window.onblur = function () { if (S.live) S.live.snapshotNow(); else if (textarea.value !== S.baseText) { window.clearTimeout(S.saveTimer); pollSave(); } };
  document.onvisibilitychange = function () { if (document.hidden === false) scheduleSync(300); else if (S.live) S.live.snapshotNow(); };

  /* ---------- earlier versions ---------- */
  var historyOpen = false;
  $("[data-coedit-history-toggle]").onclick = function () {
    historyOpen = !historyOpen; show($("[data-coedit-history]"), historyOpen);
    if (historyOpen) loadHistory();
  };
  function loadHistory() {
    var list = $("[data-coedit-history-list]"); list.textContent = "Loading…";
    rpc("kfics_collab_revisions", { p_chapter_id: S.id }, function (err, rows) {
      if (err) { list.textContent = err.message; return; }
      while (list.firstChild) list.removeChild(list.firstChild);
      if (!rows || !rows.length) { list.appendChild(el("p", "", "No earlier versions yet. They appear after the chapter is edited.")); return; }
      rows.forEach(function (r) {
        var row = el("div", "coedit-rev"), when = String(r.saved_at || "").slice(0, 16).replace("T", " "), preview = el("button", "button button-outline", "Preview"), use = el("button", "button button-outline", "Use this version");
        row.appendChild(el("strong", "", when + " UTC"));
        row.appendChild(el("small", "", "Before " + r.replaced_by + " changed it · " + r.length + " characters"));
        preview.type = "button"; use.type = "button";
        preview.onclick = function () { fetchRevision(r.id, function (t) { var p = $("[data-coedit-preview]"); p.textContent = t; show(p, true); }); };
        use.onclick = function () { fetchRevision(r.id, function (t) { textarea.value = t; userEdited(); notice("Loaded that version into the box. It will sync like any other edit.", 5000); }); };
        row.appendChild(preview); row.appendChild(use); list.appendChild(row);
      });
    });
  }
  function fetchRevision(id, cb) { rpc("kfics_collab_revision_text", { p_chapter_id: S.id, p_revision_id: id }, function (err, t) { if (err) { notice(err.message, 5000); return; } cb(t); }); }

  /* ---------- layer 2: the live module ---------- */
  function modernBrowser() {
    try { new Function("return (async function(){ const a = { ...{ b: 1 } }; return a?.b ?? 0; })"); } catch (e) { return false; }
    return typeof WebSocket !== "undefined" && typeof Promise !== "undefined" && typeof Uint8Array !== "undefined";
  }
  function startLive(open) {
    if (S.forcedPoll || S.liveFailed || S.live || S.liveRequested || !modernBrowser()) return;
    S.liveRequested = true;
    var cfg = window.__KFICS_CONFIG__ || {}, script = document.createElement("script");
    script.src = "/kfics-coedit-live.js?v=20261214-coedit-v1";
    script.onerror = function () { S.liveRequested = false; S.liveFailed = true; };
    script.onload = function () {
      if (!window.KficsCoeditLive || S.destroyed) { S.liveFailed = true; return; }
      var session = K.getSession();
      S.live = window.KficsCoeditLive.start({
        textarea: textarea, url: cfg.url, anonKey: cfg.key, chapterId: S.id, userId: S.you.id, userName: S.you.name, color: colorFor(S.you.id),
        epoch: open.epoch, content: textarea.value, stateB64: open.state, stateClock: open.state_clock || 0,
        getToken: function () { var s = K.getSession(); return s && s.access_token ? s.access_token : ""; },
        save: function (epoch, content, stateB64, version, done) { rpc("kfics_collab_save_live", { p_chapter_id: S.id, p_epoch: epoch, p_content: content, p_state: stateB64, p_prev_version: version }, done); },
        onStatus: onLiveStatus,
        onPeers: function (peers) {
          var now = new Date().getTime(), seen = {}, i; peers = peers || [];
          for (i = 0; i < peers.length; i++) { seen[peers[i].id] = true; delete S.leftAt[peers[i].id]; }
          for (i = 0; i < S.livePeers.length; i++) if (!seen[S.livePeers[i].id]) S.leftAt[S.livePeers[i].id] = now;
          S.livePeers = peers; renderPeople();
        },
        onDirty: function (dirty) { if (dirty) markDirty(); },
        onSaveError: function (msg) { onSaveProblem(msg); },
        onSaved: function (info) { if (info && info.rev) S.rev = info.rev; if (info && info.text !== undefined) S.baseText = info.text; markSaved(); },
        onEpoch: function (epoch, rev, text) { S.epoch = epoch; if (rev) S.rev = rev; if (text !== undefined) S.baseText = text; },
        onNotice: function (m) { notice(m, 4000); },
        onConflict: function (res) { showConflicts(res); },
        isPaused: function () { return !!S.conflict; },
        reopen: function (cb) { rpc("kfics_collab_open", { p_chapter_id: S.id }, cb); },
        syncNow: function () { scheduleSync(0); },
        updateCount: updateCount
      });
      S.epoch = open.epoch;
    };
    document.getElementsByTagName("head")[0].appendChild(script);
  }
  /* A save was refused (for example the site's chapter length limit). Say so plainly; the text is still safe on screen. */
  function onSaveProblem(msg) {
    if (msg) { S.saveErr = true; setSaved("Not saved yet"); notice(msg + " Your text is still here and still shared live — fix it and it will save.", 0); }
    else if (S.saveErr) { S.saveErr = false; notice(null); }
  }
  function onLiveStatus(state, detail) {
    if (state === "live") { setMode("live", "Live — changes appear as you type"); return; }
    if (state === "connecting") { setMode("poll", "Connecting live… syncing every few seconds meanwhile"); return; }
    if (state === "reconnecting") { setMode("offline", "Live connection lost — reconnecting. Your changes are safe and still syncing."); return; }
    if (state === "denied" || state === "failed" || state === "toolarge") {
      /* Fall back to layer 1 using the last text the server has. */
      var ctl = S.live, snap = ctl ? ctl.lastSnapshot() : null;
      if (ctl) { try { ctl.destroy(); } catch (e) {} }
      S.live = null; S.liveFailed = true; S.livePeers = [];
      if (snap) { S.baseText = snap.text; S.rev = snap.rev || S.rev; }
      setMode("poll", "Syncing every few seconds" + (state === "denied" ? " (live access was refused)" : ""));
      if (textarea.value !== S.baseText) { markDirty(); scheduleSave(300); }
      renderPeople(); scheduleSync(500);
      if (state !== "toolarge") scheduleLiveRetry();
    }
  }

  /* If the live layer gave up (expired sign-in, brief outage), try again a little later once nothing is unsaved. */
  function scheduleLiveRetry() {
    S.liveRetries = (S.liveRetries || 0) + 1;
    if (S.liveRetries > 4 || S.forcedPoll) return;
    var wait = (Number(window.KFICS_COEDIT_RETRY_MS) || 45000) * S.liveRetries;
    window.setTimeout(function () {
      if (S.destroyed || S.live || S.conflict) return;
      rpc("kfics_collab_open", { p_chapter_id: S.id }, function (err, o) {
        if (err || !o) { scheduleLiveRetry(); return; }
        if (textarea.value !== S.baseText && textarea.value !== o.content) { integrate(o.content, o.rev); }
        if (textarea.value !== o.content) { scheduleLiveRetry(); return; }   /* unsaved edits are still being merged; try again later */
        S.baseText = o.content; S.rev = o.rev; S.epoch = o.epoch; S.liveFailed = false; S.liveRequested = false;
        startLive(o);
      });
    }, wait);
  }

  /* ---------- start ---------- */
  function begin() {
    var id = parseInt(K.param("chapter"), 10);
    if (!K.configured()) { fail("Co-editing isn’t available right now."); return; }
    var session = K.getSession();
    if (!session || !session.user) { $("[data-coedit-title]").textContent = "Sign in to co-edit"; show($("[data-coedit-signin]"), true); return; }
    if (!id || id < 1) { fail("Open a chapter from your story editor to co-edit it."); return; }
    S.id = id;
    rpc("kfics_collab_open", { p_chapter_id: id }, function (err, o) {
      if (err) { $("[data-coedit-title]").textContent = "Can’t open this chapter"; fail(/not an owner|not an active/i.test(err.message) ? "Only the story’s owner and the collaborators they invited can co-edit this chapter." : err.message); return; }
      S.storyId = o.story.id; S.you = o.you; S.rev = o.rev; S.baseText = o.content; S.epoch = o.epoch;
      $("[data-coedit-title]").textContent = (o.story.title || "Untitled story") + " — " + (o.chapter.title || ("Chapter " + o.chapter.chapter_order));
      $("[data-coedit-back]").href = "/write?story=" + encodeURIComponent(o.story.id) + "&edit=1";
      document.title = "Co-edit: " + (o.chapter.title || "chapter") + " — K-fics";
      textarea.value = o.content; updateCount(); show($("[data-coedit-app]"), true);
      setMode("poll", "Syncing every few seconds"); markSaved(); renderPeople();
      if (o.story.status === "published" && !o.story.is_owner) notice("This story is published. Collaborator edits move it back to draft until the owner republishes it.");
      scheduleSync(800); startLive(o);
    });
  }
  begin();

  /* test/debug hook (also lets the live module hand control back) */
  window.KficsCoedit = { state: S, integrate: integrate, rpc: rpc, sync: sync, scheduleSync: scheduleSync };
}());
