/* K-fics live co-editing: the real-time layer. Modern browsers only (loaded on demand by kfics-coedit.js).
 *
 *   - Yjs (a CRDT) merges everybody's typing, so simultaneous edits never conflict or get lost.
 *   - Edits travel over a private Supabase Realtime channel (`collab:<chapterId>`), a few times per second.
 *   - The database keeps a snapshot of the document, which doubles as a fallback: if the WebSocket is down,
 *     the page's regular sync still merges that snapshot, so everyone converges anyway.
 *
 * Rebuild:  npx esbuild kfics-coedit-live.src.js --bundle --minify --format=iife --target=es2018 \
 *             --outfile=../client/public/kfics-coedit-live.js
 */
import * as Y from "yjs";

const LOCAL = "kfics-local", REMOTE = "kfics-remote", INIT = "kfics-init";
const FLUSH_MS = 120, SNAPSHOT_QUIET_MS = 2000, SNAPSHOT_MAX_MS = 10000, TYPING_MS = 2000, PRESENCE_MS = 500;
const HEARTBEAT_MS = 25000, GIVE_UP_AFTER = 4;
/* One realtime message may not exceed the plan limit (256 KB on the free tier). Bigger updates are sent in chunks. */
const MAX_UPDATE_B64 = Number(window.KFICS_COEDIT_MAX_UPDATE) || 150000, CHUNK = Math.max(400, Math.min(90000, Math.floor(MAX_UPDATE_B64 / 1.6)));

/* ---------- small helpers ---------- */
function toB64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function fromB64(str) { const s = atob(str), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
function textRange(a, b) {
  let start = 0, ea = a.length, eb = b.length;
  while (start < ea && start < eb && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  while (ea > start && eb > start && a.charCodeAt(ea - 1) === b.charCodeAt(eb - 1)) { ea--; eb--; }
  return { start, removed: ea - start, inserted: b.slice(start, eb) };
}
function mapThroughDelta(pos, delta) {
  let oldPos = 0, shift = 0;
  for (const op of delta) {
    if (op.retain) oldPos += op.retain;
    else if (op.insert !== undefined) { if (oldPos < pos) shift += typeof op.insert === "string" ? op.insert.length : 1; }
    else if (op.delete) { if (oldPos + op.delete <= pos) shift -= op.delete; else if (oldPos < pos) shift -= pos - oldPos; oldPos += op.delete; }
  }
  return pos + shift;
}
function docClock(doc) { let n = 0; Y.decodeStateVector(Y.encodeStateVector(doc)).forEach((v) => { n += v; }); return n; }
function lineOf(text, pos) { let n = 1; for (let i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; }
function randomKey() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

/* A document that every client builds identically from the same text, so two people who start at the same moment
 * share one history instead of each inserting the whole chapter (which would duplicate it on merge). */
function seededDoc(text) {
  const doc = new Y.Doc(), real = doc.clientID;
  doc.clientID = 0;
  doc.transact(() => { if (text) doc.getText("t").insert(0, text); }, INIT);
  doc.clientID = real;
  return doc;
}

/* ---------- Supabase Realtime (Phoenix channel protocol), private broadcast + presence ---------- */
class Channel {
  constructor(o) {
    Object.assign(this, { o, ws: null, ref: 0, joinRef: "", joined: false, everJoined: false, closing: false, failures: 0, hb: 0, retryTimer: 0, lastToken: "", presence: {} });
  }
  topic() { return "realtime:" + this.o.topic; }
  wsUrl() { return this.o.url.replace(/^http/i, "ws").replace(/\/+$/, "") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(this.o.anonKey) + "&vsn=1.0.0"; }
  connect() {
    if (this.closing) return;
    this.o.onState(this.everJoined ? "reconnecting" : "connecting");
    let ws;
    try { ws = new WebSocket(this.wsUrl()); } catch (e) { this.retry(); return; }
    this.ws = ws;
    ws.onopen = () => this.join();
    ws.onmessage = (ev) => { try { this.handle(JSON.parse(ev.data)); } catch (e) { /* ignore malformed frames */ } };
    ws.onclose = () => { if (this.ws !== ws) return; this.ws = null; this.joined = false; window.clearInterval(this.hb); if (!this.closing) this.retry(); };
    ws.onerror = () => { /* onclose follows */ };
  }
  retry() {
    this.failures++;
    if (!this.everJoined && this.failures >= GIVE_UP_AFTER) { this.o.onState("failed"); return; }
    this.o.onState(this.everJoined ? "reconnecting" : "connecting");
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.connect(), Math.min(15000, 1000 * Math.pow(2, Math.min(this.failures, 4))));
  }
  send(topic, event, payload, ref) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify({ topic, event, payload, ref: ref || String(++this.ref), join_ref: this.joinRef }));
    return true;
  }
  join() {
    this.joinRef = String(++this.ref); this.lastToken = this.o.getToken();
    this.send(this.topic(), "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: this.o.presenceKey }, postgres_changes: [], private: true }, access_token: this.lastToken }, this.joinRef);
    window.clearInterval(this.hb);
    this.hb = window.setInterval(() => {
      this.send("phoenix", "heartbeat", {});
      const t = this.o.getToken();
      if (t && t !== this.lastToken && this.joined) { this.lastToken = t; this.send(this.topic(), "access_token", { access_token: t }); }
    }, HEARTBEAT_MS);
  }
  handle(m) {
    if (m.topic !== this.topic()) return;
    switch (m.event) {
      case "phx_reply":
        if (m.ref === this.joinRef) {
          const ok = m.payload && m.payload.status === "ok";
          if (ok) { this.joined = true; this.everJoined = true; this.failures = 0; this.o.onState("joined"); }
          else { this.closing = true; this.close(); this.o.onState("denied", (m.payload && m.payload.response && (m.payload.response.reason || m.payload.response.message)) || "not allowed"); }
        }
        break;
      case "broadcast": if (m.payload) this.o.onBroadcast(m.payload.event, m.payload.payload); break;
      case "presence_state": this.presence = {}; this.applyJoins(m.payload || {}); this.o.onPresence(this.peers()); break;
      case "presence_diff": {
        const p = m.payload || {};
        if (p.leaves) for (const k of Object.keys(p.leaves)) delete this.presence[k];
        this.applyJoins(p.joins || {}); this.o.onPresence(this.peers()); break;
      }
      case "phx_error": case "phx_close": if (this.ws) this.ws.close(); break;
      default: break;
    }
  }
  applyJoins(joins) { for (const k of Object.keys(joins)) { const metas = joins[k] && joins[k].metas; if (metas && metas.length) this.presence[k] = metas[metas.length - 1]; } }
  peers() { return Object.keys(this.presence).filter((k) => k !== this.o.presenceKey).map((k) => this.presence[k]); }
  broadcast(event, payload) { return this.joined && this.send(this.topic(), "broadcast", { type: "broadcast", event, payload }); }
  track(meta) { return this.joined && this.send(this.topic(), "presence", { type: "presence", event: "track", payload: meta }); }
  close() { this.closing = true; window.clearInterval(this.hb); window.clearTimeout(this.retryTimer); if (this.ws) { try { this.ws.close(); } catch (e) {} } this.ws = null; this.joined = false; }
}

/* ---------- the controller ---------- */
function start(o) {
  const ta = o.textarea, clientKey = randomKey(), presenceKey = o.userId + ":" + clientKey;
  let epoch = o.epoch, doc, ytext, lastText, destroyed = false, composing = false, pendingFromDoc = false;
  let pending = [], flushTimer = 0, snapTimer = 0, snapMaxTimer = 0, savedTimer = 0, typingTimer = 0, presenceTimer = 0, presenceDirty = false;
  let dirty = false, saving = false, lastSnap = { text: o.content, rev: 0 }, snapFailures = 0, reopening = false, typing = false, joinedOnce = false;
  let version = Number(o.stateClock) || 0, blockedByRule = false;
  const chunks = new Map();

  function bindDoc(d) {
    if (doc) { doc.off("update", onDocUpdate); ytext.unobserve(onTextEvent); doc.destroy(); }
    doc = d; ytext = doc.getText("t"); doc.on("update", onDocUpdate); ytext.observe(onTextEvent); lastText = ytext.toString();
  }
  function onDocUpdate(update, origin) {
    if (origin === REMOTE || origin === INIT) return;
    blockedByRule = false; pending.push(update); dirty = true; o.onDirty(true); scheduleFlush(); scheduleSnapshot();
  }
  function onTextEvent(ev, tr) {
    if (tr.origin === LOCAL) return;
    if (composing) { pendingFromDoc = true; return; }
    const next = ytext.toString(), focused = document.activeElement === ta;
    let s = ta.selectionStart, e = ta.selectionEnd; const top = ta.scrollTop;
    ta.value = next; lastText = next;
    if (focused && typeof s === "number") { try { ta.setSelectionRange(Math.max(0, mapThroughDelta(s, ev.delta)), Math.max(0, mapThroughDelta(e, ev.delta))); } catch (x) {} }
    ta.scrollTop = top; o.updateCount();
  }

  /* --- local edits: textarea -> Y.Text --- */
  function applyLocalText(next) {
    if (next === lastText) return;
    const r = textRange(lastText, next);
    doc.transact(() => { if (r.removed) ytext.delete(r.start, r.removed); if (r.inserted) ytext.insert(r.start, r.inserted); }, LOCAL);
    lastText = next;
  }
  ta.addEventListener("compositionstart", () => { composing = true; });
  ta.addEventListener("compositionend", () => {
    composing = false; applyLocalText(ta.value);
    if (pendingFromDoc) { pendingFromDoc = false; const next = ytext.toString(); if (next !== ta.value) { ta.value = next; lastText = next; o.updateCount(); } }
    noteTyping();
  });
  function localChanged() { if (destroyed || composing) return; applyLocalText(ta.value); noteTyping(); }

  /* --- network --- */
  let channel;
  function currentSV() { return toB64(Y.encodeStateVector(doc)); }
  function scheduleFlush() { if (!flushTimer) flushTimer = window.setTimeout(flush, FLUSH_MS); }
  function sendBig(event, meta, b64) {
    if (b64.length <= MAX_UPDATE_B64) return channel.broadcast(event, Object.assign({ u: b64 }, meta));
    const id = randomKey(), n = Math.ceil(b64.length / CHUNK);
    for (let i = 0; i < n; i++) if (!channel.broadcast(event + "c", Object.assign({ id, i, n, d: b64.slice(i * CHUNK, (i + 1) * CHUNK) }, meta))) return false;
    return true;
  }
  function flush() {
    flushTimer = 0;
    if (destroyed || !pending.length || !channel || !channel.joined) return;
    const merged = pending.length > 1 ? Y.mergeUpdates(pending) : pending[0];
    if (sendBig("u", { e: epoch, f: clientKey }, toB64(merged))) pending = [];
  }
  function requestSync() { if (channel && channel.joined) channel.broadcast("sr", { e: epoch, f: clientKey, sv: currentSV() }); }
  function onBroadcast(event, p) {
    if (destroyed || !p) return;
    if (event === "coedit") { if (p.type === "epoch" && p.epoch !== epoch) epochChanged(); return; }
    if (p.f === clientKey) return;
    if (p.e !== epoch) { if (typeof p.e === "number" && p.e > epoch) epochChanged(); return; }
    if (event === "uc" || event === "spc") {   /* one piece of a large update */
      const key = p.f + ":" + p.id; let entry = chunks.get(key);
      if (!entry) { entry = { n: p.n, parts: [], at: Date.now() }; chunks.set(key, entry); }
      entry.parts[p.i] = p.d;
      for (const [k, v] of chunks) if (Date.now() - v.at > 30000) chunks.delete(k);
      let complete = entry.parts.length === entry.n; for (let i = 0; complete && i < entry.n; i++) if (typeof entry.parts[i] !== "string") complete = false;
      if (!complete) return;
      chunks.delete(key); event = event.slice(0, -1); p = Object.assign({}, p, { u: entry.parts.join("") });
    }
    try {
      if (event === "u") Y.applyUpdate(doc, fromB64(p.u), REMOTE);
      else if (event === "sr") { const diff = Y.encodeStateAsUpdate(doc, fromB64(p.sv)); if (diff.length > 2) sendBig("sp", { e: epoch, to: p.f, f: clientKey }, toB64(diff)); }
      else if (event === "sp") { if (p.to === clientKey) Y.applyUpdate(doc, fromB64(p.u), REMOTE); }
    } catch (err) { o.onNotice("A live update could not be applied; re-syncing from the saved copy."); o.syncNow(); }
  }
  function onState(state, detail) {
    if (destroyed) return;
    if (state === "joined") {
      o.onStatus("live"); sendPresence(true); requestSync();
      if (pending.length) flush();
      if (joinedOnce) o.syncNow();   /* we were away: pick up anything the database holds */
      joinedOnce = true;
    } else o.onStatus(state, detail);
  }
  function onPresence(list) {
    o.onPeers(list.filter((m) => m && m.uid && m.uid !== o.userId).map((m) => ({ id: m.uid, name: m.name || "A collaborator", typing: !!m.typing, line: m.line || 0 })));
  }

  /* --- presence (names, typing, caret line) --- */
  function meta() { return { uid: o.userId, name: o.userName, color: o.color, typing, line: lineOf(ta.value, ta.selectionStart || 0), k: clientKey }; }
  function sendPresence(force) {
    if (!channel) return;
    if (force) { presenceDirty = false; channel.track(meta()); return; }
    presenceDirty = true;
    if (!presenceTimer) presenceTimer = window.setTimeout(() => { presenceTimer = 0; if (presenceDirty && channel) { presenceDirty = false; channel.track(meta()); } }, PRESENCE_MS);
  }
  function noteTyping() {
    typing = true; sendPresence(false);
    window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => { typing = false; sendPresence(false); }, TYPING_MS);
  }
  function cursorMoved() { if (!destroyed) sendPresence(false); }

  /* --- snapshots to the database --- */
  function scheduleSnapshot() {
    window.clearTimeout(snapTimer); snapTimer = window.setTimeout(snapshotNow, SNAPSHOT_QUIET_MS);
    if (!snapMaxTimer) snapMaxTimer = window.setTimeout(snapshotNow, SNAPSHOT_MAX_MS);
  }
  function snapshotNow() {
    window.clearTimeout(snapTimer); window.clearTimeout(snapMaxTimer); snapTimer = snapMaxTimer = 0;
    if (destroyed || reopening || o.isPaused()) { if (!destroyed && o.isPaused()) scheduleSnapshot(); return; }
    if (saving) { scheduleSnapshot(); return; }
    if (!dirty || blockedByRule) return;
    saving = true; dirty = false;
    const text = ytext.toString(), state = toB64(Y.encodeStateAsUpdate(doc));
    o.save(epoch, text, state, version, (err, r) => {
      saving = false;
      if (destroyed) return;
      if (err) {
        dirty = true; snapFailures++; o.onSaveError(err.message || "Could not save.");
        if (/too large/i.test(err.message || "")) { o.onStatus("toolarge"); return; }
        /* A rule such as the chapter length limit won't pass on retry; wait for the next edit instead of hammering. */
        if (/limit|too long|shorten|words/i.test(err.message || "")) { blockedByRule = true; return; }
        window.setTimeout(snapshotNow, Math.min(30000, 2000 * snapFailures)); return;
      }
      snapFailures = 0;
      if (r && r.ok === false && r.reason === "epoch") { dirty = true; epochChanged(); return; }
      if (r && r.ok === false && r.reason === "behind") {   /* somebody saved first: merge their state, then save again */
        dirty = true; if (r.state) applyState(fromB64(r.state), r.state_clock, r.rev); else version = r.state_clock || version;
        window.setTimeout(snapshotNow, 50); return;
      }
      if (r && r.ok) { version = r.state_clock; lastSnap = { text, rev: r.rev }; o.onSaveError(null); o.onSaved({ rev: r.rev, text }); }
      if (dirty) scheduleSnapshot();
    });
  }
  /* A saved state from the database (or another saver). Merge it in; if we hold edits it lacks, save the union. */
  function applyState(bytes, ver, rev) {
    Y.applyUpdate(doc, bytes, REMOTE);
    if (typeof ver === "number" && ver > version) version = ver;
    const probe = new Y.Doc(); Y.applyUpdate(probe, bytes);
    lastSnap = { text: probe.getText("t").toString(), rev: rev || lastSnap.rev }; probe.destroy();
    if (Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(bytes)).length > 2) { dirty = true; scheduleSnapshot(); }
  }

  /* --- epochs: the text changed outside the live session (an ordinary save, a polling client) --- */
  function epochChanged() {
    if (destroyed || reopening) return;
    reopening = true;
    o.reopen((err, open) => {
      reopening = false;
      if (destroyed) return;
      if (err || !open) { window.setTimeout(epochChanged, 3000); return; }
      rejoin(open);
    });
  }
  function rejoin(open) {
    if (open.epoch === epoch && !reopening) return;
    const mine = ytext.toString(), base = lastSnap.text;
    epoch = open.epoch; version = Number(open.state_clock) || 0; pending = []; dirty = false; blockedByRule = false;
    let theirs = open.content, merged = mine, conflict = null;
    if (mine !== theirs && base !== mine) {
      const res = window.KficsMerge.merge3(base, mine, theirs);
      merged = res.text; if (!res.clean) conflict = res;
    } else if (mine === base) merged = theirs;
    let next;
    if (open.state) { next = new Y.Doc(); Y.applyUpdate(next, fromB64(open.state), INIT); } else next = seededDoc(theirs);
    bindDoc(next);
    const shown = ytext.toString(); ta.value = shown; lastText = shown;
    lastSnap = { text: shown, rev: open.rev };
    o.onEpoch(epoch, open.rev, shown);
    if (merged !== shown) { ta.value = merged; applyLocalText(merged); }
    o.updateCount(); requestSync(); sendPresence(true);
    if (conflict) o.onConflict(conflict);
    if (merged !== shown) o.onNotice("Someone changed this chapter outside the live session; your edits were merged into it.");
  }

  /* --- start up --- */
  let initial;
  if (o.stateB64) {
    initial = new Y.Doc();
    try { Y.applyUpdate(initial, fromB64(o.stateB64), INIT); } catch (e) { initial = null; }
    if (initial && initial.getText("t").toString() !== o.content) initial = null;
  }
  const stateWasBad = !!o.stateB64 && !initial;
  bindDoc(initial || seededDoc(o.content));
  lastSnap = { text: o.content, rev: 0 };
  channel = new Channel({ url: o.url, anonKey: o.anonKey, topic: "collab:" + o.chapterId, presenceKey, getToken: o.getToken, onState, onBroadcast, onPresence });
  if (stateWasBad) window.setTimeout(() => o.onStatus("failed"), 0); else channel.connect();   /* a damaged saved state: polling will start a clean epoch */

  return {
    localChanged, cursorMoved, snapshotNow,
    hasUnsaved: () => dirty || saving || pending.length > 0,
    lastSnapshot: () => lastSnap,
    mergeState(stateB64, ver, rev) { try { applyState(fromB64(stateB64), ver, rev); } catch (e) {} },
    epochChanged,
    rejoin,
    text: () => ytext.toString(),
    destroy() {
      destroyed = true; window.clearTimeout(flushTimer); window.clearTimeout(snapTimer); window.clearTimeout(snapMaxTimer);
      if (channel) channel.close(); if (doc) doc.destroy();
    }
  };
}

window.KficsCoeditLive = { start, _internals: { Y, seededDoc, toB64, fromB64, mapThroughDelta, textRange } };
