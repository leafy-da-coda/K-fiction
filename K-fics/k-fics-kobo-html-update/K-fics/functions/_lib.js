const COOKIE_ACCESS = "kfics_access";
const COOKIE_REFRESH = "kfics_refresh";

export function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function page(title, body, message) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — K-fics</title><link rel="stylesheet" href="/kobo.css"></head><body><header><a class="brand" href="/">K-fics</a><nav><a href="/">Browse</a><a href="/write">Write</a><a href="/account">Account</a></nav></header><main>${message ? `<p class="notice">${esc(message)}</p>` : ""}${body}</main><footer>K-fics · Stories by readers, for readers</footer></body></html>`;
}

export function html(body, status = 200, headers = {}) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...headers } });
}

export function redirect(location, headers = {}) {
  return new Response(null, { status: 303, headers: { location, ...headers } });
}

function cookies(request) {
  const out = {};
  (request.headers.get("Cookie") || "").split(";").forEach((pair) => {
    const i = pair.indexOf("=");
    if (i > 0) out[pair.slice(0, i).trim()] = decodeURIComponent(pair.slice(i + 1).trim());
  });
  return out;
}

function cookieHeader(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedCookies() {
  return [cookieHeader(COOKIE_ACCESS, "", 0), cookieHeader(COOKIE_REFRESH, "", 0)];
}

export function sessionCookies(session) {
  return [cookieHeader(COOKIE_ACCESS, session.access_token, Number(session.expires_in) || 3600), cookieHeader(COOKIE_REFRESH, session.refresh_token, 60 * 60 * 24 * 30)];
}

export function withCookies(response, values) {
  const headers = new Headers(response.headers);
  for (const value of values || []) headers.append("set-cookie", value);
  return new Response(response.body, { status: response.status, headers });
}

export async function formData(request) {
  const data = await request.formData();
  const result = {};
  for (const [key, value] of data.entries()) result[key] = String(value).trim();
  return result;
}

function config(env) {
  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase settings are missing. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Cloudflare Pages Variables and Secrets.");
  return { url: String(url).replace(/\/$/, ""), key };
}

async function authRequest(env, route, body) {
  const c = config(env);
  const response = await fetch(`${c.url}/auth/v1/${route}`, { method: "POST", headers: { apikey: c.key, "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.msg || json.message || json.error_description || json.error || "Supabase sign-in failed.");
  return json;
}

export async function signIn(env, email, password) {
  return authRequest(env, "token?grant_type=password", { email, password });
}

export async function signUp(env, email, password, displayName) {
  return authRequest(env, "signup", { email, password, data: { display_name: displayName } });
}

export async function currentUser(request, env) {
  const values = cookies(request);
  const c = config(env);
  let access = values[COOKIE_ACCESS];
  let refresh = values[COOKIE_REFRESH];
  if (!access && !refresh) return { user: null, cookies: [] };
  let response = access ? await fetch(`${c.url}/auth/v1/user`, { headers: { apikey: c.key, authorization: `Bearer ${access}` } }) : null;
  if (!response || response.status === 401) {
    if (!refresh) return { user: null, cookies: clearedCookies() };
    try {
      const session = await authRequest(env, "token?grant_type=refresh_token", { refresh_token: refresh });
      access = session.access_token;
      refresh = session.refresh_token;
      response = await fetch(`${c.url}/auth/v1/user`, { headers: { apikey: c.key, authorization: `Bearer ${access}` } });
      if (!response.ok) return { user: null, cookies: clearedCookies() };
      return { user: await response.json(), token: access, cookies: sessionCookies({ ...session, expires_in: session.expires_in }) };
    } catch {
      return { user: null, cookies: clearedCookies() };
    }
  }
  if (!response.ok) return { user: null, cookies: clearedCookies() };
  return { user: await response.json(), token: access, cookies: [] };
}

export async function db(env, tablePath, options = {}) {
  const c = config(env);
  const headers = { apikey: c.key, authorization: `Bearer ${options.token || c.key}`, accept: "application/json" };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    headers.prefer = options.prefer || "return=representation";
  }
  const response = await fetch(`${c.url}/rest/v1/${tablePath}`, { method: options.method || "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) throw new Error((data && (data.message || data.details || data.hint)) || "Could not save or load data.");
  return data;
}

export function errorPage(error) {
  return page("Something went wrong", `<h1>That didn’t work</h1><p>${esc(error && error.message ? error.message : "Please try again.")}</p><p><a href="/">Return to K-fics</a></p>`);
}

export async function handler(request, env, route) {
  const url = new URL(request.url);
  const params = route.params || {};
  const segments = Array.isArray(params.path) ? params.path : (params.path ? [params.path] : []);
  const path = "/" + segments.join("/");
  const method = request.method.toUpperCase();
  const msg = url.searchParams.get("message") || "";
  const session = await currentUser(request, env);
  let setCookies = session.cookies || [];
  const withSession = (response) => withCookies(response, setCookies);

  try {
    if (method === "POST" && path === "/account") {
      const form = await formData(request);
      if (form.action === "signout") return withCookies(redirect("/"), clearedCookies());
      try {
        const auth = form.action === "signup"
          ? await signUp(env, form.email || "", form.password || "", form.display_name || "Reader")
          : await signIn(env, form.email || "", form.password || "");
        if (auth.access_token) {
          return withCookies(redirect("/write?message=" + encodeURIComponent("You’re signed in.")), sessionCookies(auth));
        }
        return withSession(redirect("/account?message=" + encodeURIComponent("Account created. Sign in to continue.")));
      } catch (error) {
        return withSession(html(page("Account", accountBody(), error.message), 400));
      }
    }

    if (path === "/account") {
      const body = session.user
        ? `<h1>Your account</h1><p>Signed in as <strong>${esc(session.user.email || session.user.user_metadata?.display_name || "K-fics reader")}</strong>.</p><p><a class="button" href="/write">Your stories and drafts</a></p><form method="post" action="/account"><input type="hidden" name="action" value="signout"><button>Sign out</button></form>`
        : accountBody();
      return withSession(html(page("Account", body, msg)));
    }

    if (method === "POST" && path === "/write") {
      if (!session.user) return withSession(redirect("/account?message=" + encodeURIComponent("Sign in before writing.")));
      const form = await formData(request);
      const token = session.token;
      if (form.action === "create_story") {
        const rows = await db(env, "stories", { method: "POST", token, body: { author_id: session.user.id, title: form.title || "Untitled story", summary: form.summary || "", genre: form.genre || "Other", status: "draft" } });
        return withSession(redirect(`/write?story=${rows[0].id}&message=` + encodeURIComponent("Draft created. Add your first chapter below.")));
      }
      const id = Number(form.story_id);
      if (!Number.isInteger(id) || id <= 0) throw new Error("That story link is not valid.");
      if (form.action === "save_story") {
        await db(env, `stories?id=eq.${id}`, { method: "PATCH", token, body: { title: form.title || "Untitled story", summary: form.summary || "", genre: form.genre || "Other" } });
        return withSession(redirect(`/write?story=${id}&message=` + encodeURIComponent("Story details saved.")));
      }
      if (form.action === "add_chapter") {
        const prior = await db(env, `chapters?story_id=eq.${id}&select=chapter_order&order=chapter_order.desc&limit=1`, { token });
        const order = prior.length ? Number(prior[0].chapter_order) + 1 : 1;
        await db(env, "chapters", { method: "POST", token, body: { story_id: id, title: form.chapter_title || `Chapter ${order}`, content: form.content || "", chapter_order: order } });
        return withSession(redirect(`/write?story=${id}&message=` + encodeURIComponent("Chapter saved.")));
      }
      if (form.action === "publish") {
        await db(env, `stories?id=eq.${id}`, { method: "PATCH", token, body: { status: "published" } });
        return withSession(redirect(`/story/${id}?message=` + encodeURIComponent("Your story is published.")));
      }
      throw new Error("Unknown writing action.");
    }

    if (path === "/write") {
      if (!session.user) {
        const body = `<h1>Write on K-fics</h1><p>Sign in to create a story, save drafts, write chapters, and publish.</p><p><a class="button" href="/account">Sign in or create an account</a></p>`;
        return withSession(html(page("Write", body, msg)));
      }
      const stories = await db(env, `stories?author_id=eq.${encodeURIComponent(session.user.id)}&select=id,title,summary,genre,status,updated_at&order=updated_at.desc`, { token: session.token });
      const selected = Number(url.searchParams.get("story"));
      const story = selected ? stories.find((item) => Number(item.id) === selected) : null;
      let body = `<h1>Your writing desk</h1><p>Create stories and chapters using the simple forms below. Drafts are private until published.</p><section><h2>Start a story</h2><form method="post" action="/write"><input type="hidden" name="action" value="create_story"><label>Story title<input name="title" maxlength="180" required></label><label>Description<textarea name="summary" rows="4" maxlength="5000"></textarea></label><label>Genre<input name="genre" maxlength="48" value="Other"></label><button>Create draft</button></form></section><h2>Your stories</h2>`;
      body += stories.length ? `<ul class="story-list">${stories.map((item) => `<li><a href="/write?story=${item.id}">${esc(item.title)}</a> <span class="tag">${esc(item.status)}</span><br>${esc(item.genre)}</li>`).join("")}</ul>` : `<p>You haven’t created any stories yet.</p>`;
      if (story) {
        const chapters = await db(env, `chapters?story_id=eq.${story.id}&select=id,title,chapter_order&order=chapter_order.asc`, { token: session.token });
        body += `<section><h2>Edit: ${esc(story.title)}</h2><form method="post" action="/write"><input type="hidden" name="action" value="save_story"><input type="hidden" name="story_id" value="${story.id}"><label>Title<input name="title" maxlength="180" required value="${esc(story.title)}"></label><label>Description<textarea name="summary" rows="4" maxlength="5000">${esc(story.summary)}</textarea></label><label>Genre<input name="genre" maxlength="48" value="${esc(story.genre)}"></label><button>Save story details</button></form><h3>Chapters</h3>${chapters.length ? `<ol>${chapters.map((chapter) => `<li><a href="/chapter/${chapter.id}">${esc(chapter.title)}</a></li>`).join("")}</ol>` : `<p>Add a chapter before publishing.</p>`}<form method="post" action="/write"><input type="hidden" name="action" value="add_chapter"><input type="hidden" name="story_id" value="${story.id}"><label>Chapter title<input name="chapter_title" maxlength="180" required></label><label>Chapter text<textarea name="content" rows="14" required></textarea></label><button>Save chapter</button></form>${story.status !== "published" ? `<form method="post" action="/write"><input type="hidden" name="action" value="publish"><input type="hidden" name="story_id" value="${story.id}"><button>Publish story</button></form>` : `<p>This story is published.</p>`}</section>`;
      }
      return withSession(html(page("Your writing desk", body, msg)));
    }

    if (path === "/story" && segments.length === 2 && method === "GET") {
      const id = Number(segments[1]);
      const rows = await db(env, `stories?id=eq.${id}&select=id,title,summary,genre,status,author_id` , { token: session.token });
      const story = rows[0];
      if (!story || (story.status !== "published" && story.author_id !== (session.user && session.user.id))) return withSession(html(page("Story not found", "<h1>Story not found</h1><p><a href='/'>Browse stories</a></p>"), 404));
      const chapters = await db(env, `chapters?story_id=eq.${id}&select=id,title,chapter_order&order=chapter_order.asc`, { token: session.token });
      const body = `<p><a href="/">‹ Browse stories</a></p><h1>${esc(story.title)}</h1><p class="tag">${esc(story.genre)} · ${esc(story.status)}</p><p>${esc(story.summary)}</p><h2>Chapters</h2>${chapters.length ? `<ol>${chapters.map((chapter) => `<li><a href="/chapter/${chapter.id}">${esc(chapter.title)}</a></li>`).join("")}</ol>` : `<p>No chapters yet.</p>`}${session.user && story.author_id === session.user.id ? `<p><a href="/write?story=${id}">Edit this story</a></p>` : ""}`;
      return withSession(html(page(story.title, body, msg)));
    }

    if (path === "/chapter" && segments.length === 2 && method === "GET") {
      const id = Number(segments[1]);
      const chapters = await db(env, `chapters?id=eq.${id}&select=id,title,content,chapter_order,story_id`, { token: session.token });
      const chapter = chapters[0];
      if (!chapter) return withSession(html(page("Chapter not found", "<h1>Chapter not found</h1><p><a href='/'>Browse stories</a></p>"), 404));
      const stories = await db(env, `stories?id=eq.${chapter.story_id}&select=id,title,status,author_id`, { token: session.token });
      const story = stories[0];
      if (!story || (story.status !== "published" && story.author_id !== (session.user && session.user.id))) return withSession(html(page("Chapter not found", "<h1>Chapter not found</h1>"), 404));
      const all = await db(env, `chapters?story_id=eq.${story.id}&select=id,title,chapter_order&order=chapter_order.asc`, { token: session.token });
      const index = all.findIndex((item) => Number(item.id) === id);
      const previous = index > 0 ? `<a href="/chapter/${all[index - 1].id}">‹ Previous chapter</a>` : "";
      const next = index >= 0 && index < all.length - 1 ? `<a href="/chapter/${all[index + 1].id}">Next chapter ›</a>` : "";
      const body = `<p><a href="/story/${story.id}">‹ ${esc(story.title)}</a></p><h1>${esc(chapter.title)}</h1><article class="chapter-text">${esc(chapter.content).split(/\n\s*\n/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("")}</article><nav class="chapter-nav">${previous}${next}</nav>`;
      return withSession(html(page(chapter.title, body)));
    }

    if (path === "/" && method === "GET") {
      const stories = await db(env, "stories?status=eq.published&select=id,title,summary,genre,updated_at&order=updated_at.desc&limit=60", { token: session.token });
      const body = `<h1>Stories worth staying up for.</h1><p>K-fics is a home for fan-fiction and original stories. Read, write, and share.</p><p><a class="button" href="/write">Write a story</a> <a href="/account">${session.user ? "Your account" : "Sign in / Create account"}</a></p><h2>Published stories</h2>${stories.length ? `<ul class="story-list">${stories.map((story) => `<li><a href="/story/${story.id}">${esc(story.title)}</a><p>${esc(story.summary)}</p><span class="tag">${esc(story.genre)}</span></li>`).join("")}</ul>` : `<p>No stories have been published yet. Be the first to write one.</p>`}`;
      return withSession(html(page("Home", body, msg)));
    }

    return withSession(html(page("Not found", "<h1>Page not found</h1><p><a href='/'>Return to K-fics</a></p>"), 404));
  } catch (error) {
    return withSession(html(errorPage(error), 500));
  }
}

function accountBody() {
  return `<h1>Sign in or join K-fics</h1><p>Use a simple email-style username and password. If confirmation is enabled in Supabase, the address must receive email.</p><section><h2>Sign in</h2><form method="post" action="/account"><input type="hidden" name="action" value="signin"><label>Email-style username<input name="email" type="text" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button>Sign in</button></form></section><section><h2>Create account</h2><form method="post" action="/account"><input type="hidden" name="action" value="signup"><label>Display name<input name="display_name" maxlength="60" required></label><label>Email-style username<input name="email" type="text" required autocomplete="username"></label><label>Password (at least 8 characters)<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><button>Create account</button></form></section>`;
}
