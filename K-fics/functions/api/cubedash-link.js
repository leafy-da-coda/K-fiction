const CD_ENDPOINT = "https://cubedahs.pages.dev/api/sb/rest/v1/rpc/";
const CD_API_KEY = "sb_publishable_OPfSlwsqqdLp9G-A00RePA_EeV7b42s";
const MAX_BODY = 8000;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
  });
}

async function readJson(request) {
  const len = Number(request.headers.get("Content-Length") || 0);
  if (len > MAX_BODY) throw new RangeError("large");
  const text = await request.text();
  if (text.length > MAX_BODY) throw new RangeError("large");
  return JSON.parse(text);
}

async function rpc(name, args) {
  const response = await fetch(CD_ENDPOINT + name, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CD_API_KEY, Authorization: "Bearer " + CD_API_KEY },
    body: JSON.stringify(args)
  });
  let data = null;
  try { data = await response.json(); } catch (ignore) {}
  return { ok: response.ok, status: response.status, data };
}

function rowOf(data) { return Array.isArray(data) ? data[0] : data; }
function mentionPattern(value) {
  const name = String(value || "").trim().slice(0, 24);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*");
  return new RegExp("(^|[^A-Za-z0-9_])@" + escaped + "(?![A-Za-z0-9_])", "i");
}
function safePublicImageUrl(value) {
  try {
    const url = new URL(String(value || ""));
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || !host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.indexOf(":") >= 0 || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return "";
    return url.href;
  } catch (ignore) { return ""; }
}

export async function onRequestPost({ request }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return json(403, { error: "Same-origin requests only." });
  if ((request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase() !== "application/json") return json(415, { error: "JSON is required." });
  let body;
  try { body = await readJson(request); } catch (error) { return json(error instanceof RangeError ? 413 : 400, { error: error instanceof RangeError ? "Request is too large." : "Invalid JSON." }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "Invalid request." });

  if (body.action === "link") {
    const name = typeof body.display_name === "string" ? body.display_name.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const legacyHash = typeof body.legacy_hash === "string" ? body.legacy_hash : "";
    if (!name || name.length > 24 || /[\u0000-\u001f]/.test(name) || (!password && !legacyHash) || password.length > 200) return json(400, { error: "Use a Cube Dash display name of 1–24 characters and enter your password." });
    if (legacyHash && (legacyHash.length > 100 || !/^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$/.test(legacyHash))) return json(400, { error: "Invalid Cube Dash password verification." });
    const credentials = { p_display_name: name, p_password: password };
    // CubeDash's own client retains p_password when it retries legacy bcrypt accounts.
    // The RPC checks the password length before it consumes p_legacy_hash.
    if (legacyHash) credentials.p_legacy_hash = legacyHash;
    const result = await rpc("cube_dash_login_or_create", credentials);
    const row = rowOf(result.data);
    if (result.ok && row && row.need_bcrypt && typeof row.salt === "string" && row.salt.length <= 100 && !legacyHash) return json(200, { needs_bcrypt: true, salt: row.salt });
    if (!result.ok || !row || row.ok !== true || typeof row.session_token !== "string" || !row.session_token || row.session_token.length > 2000) {
      return json(401, { error: row && typeof row.message === "string" ? row.message.slice(0, 180) : "Cube Dash could not sign you in. Check the name and password." });
    }
    return json(200, { session_token: row.session_token, display_name: String(row.display_name || row.name || name).slice(0, 24), linked_at: new Date().toISOString() });
  }

  if (body.action === "image_search") {
    const token = typeof body.session_token === "string" ? body.session_token : "";
    const query = typeof body.q === "string" ? body.q.trim() : "";
    if (!token || token.length > 2000 || query.length < 2 || query.length > 120 || /[\u0000-\u001f]/.test(query)) return json(400, { error: "Invalid image search request." });
    let response, data = null;
    try {
      response = await fetch("https://cubedahs.pages.dev/api/imgsearch", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ p_session_token: token, q: query })
      });
      try { data = await response.json(); } catch (ignore) {}
    } catch (error) { return json(502, { error: "Could not reach Cube Dash image search." }); }
    if (response.status === 401 || response.status === 403) return json(401, { error: "Your Cube Dash link expired. Relink the account on your Profile page." });
    if (!response.ok) return json(502, { error: "Cube Dash image search is temporarily unavailable." });
    const imageUrl = safePublicImageUrl(data && data.url);
    if (!data || data.ok !== true || !imageUrl) return json(200, { ok: false, message: "No image found for \"" + query.slice(0, 100) + "\"." });
    return json(200, { ok: true, url: imageUrl, title: String(data.title || query).replace(/[<>\u0000-\u001f]/g, " ").slice(0, 120) });
  }

  if (body.action === "poll") {
    const token = typeof body.session_token === "string" ? body.session_token : "";
    const displayName = typeof body.display_name === "string" ? body.display_name.trim().slice(0, 24) : "";
    const after = typeof body.after === "string" && !Number.isNaN(Date.parse(body.after)) ? new Date(body.after).toISOString() : "";
    if (!token || token.length > 2000 || !displayName || !after) return json(400, { error: "Invalid poll request." });
    const result = await rpc("cd_chat_since", { p_session_token: token, p_room_id: "group", p_after: after });
    if (!result.ok || !Array.isArray(result.data)) return json(result.status === 401 ? 401 : 502, { error: "Could not check Cube Dash pings." });
    const mention = mentionPattern(displayName);
    const notifications = [];
    let last_seen = after;
    for (const item of result.data.slice(0, 150)) {
      const payload = item && item.payload && typeof item.payload === "object" ? item.payload : {};
      const when = typeof item.created_at === "string" ? item.created_at : "";
      if (when && Date.parse(when) > Date.parse(last_seen)) last_seen = when;
      const content = typeof payload.content === "string" ? payload.content : (typeof payload.message === "string" ? payload.message : (typeof payload.text === "string" ? payload.text : (typeof payload.body === "string" ? payload.body : "")));
      if (content && mention.test(content)) notifications.push({ id: String(item.message_id || item.id || "").slice(0, 80), from: String(payload.name || payload.username || "Cube Dash user").slice(0, 40), text: content.slice(0, 500), created_at: when });
    }
    return json(200, { notifications, after: last_seen });
  }
  return json(400, { error: "Unsupported action." });
}
