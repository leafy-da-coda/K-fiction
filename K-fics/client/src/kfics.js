const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
const SESSION_KEY = "kfics.session";

const state = { session: readSession(), stories: [] };

function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch { return null; }
}
function saveSession(session) {
  state.session = session;
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}
function configured() { return Boolean(SUPABASE_URL && SUPABASE_KEY); }
function headers(extra = {}) {
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${state.session?.access_token || SUPABASE_KEY}`, "Content-Type": "application/json", ...extra };
}
async function api(path, options = {}) {
  if (!configured()) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the build environment.");
  const response = await fetch(`${SUPABASE_URL}${path}`, { ...options, headers: headers(options.headers) });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) throw new Error(body?.message || body?.error_description || body?.hint || body?.error || "The K-fics service returned an error.");
  return body;
}
function qs(name) { return new URLSearchParams(location.search).get(name); }
function escapeHtml(value = "") { return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char])); }
function notice(message, kind = "message") {
  let box = document.querySelector("[data-notice]");
  if (!box) { box = document.createElement("div"); box.dataset.notice = ""; box.className = `account-${kind}`; document.querySelector("main")?.prepend(box); }
  box.textContent = message;
  box.className = `account-${kind}`;
}
function formatDate(value) { return value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""; }
function storyCover(story, small = false) {
  const style = ["coral", "sage", "blue", "plum", "gold"].includes(story.cover_style) ? story.cover_style : "coral";
  return `<div class="story-cover cover-${style}${small ? " cover-small" : ""}"><span class="cover-letter">${escapeHtml((story.title || "K").slice(0, 1).toUpperCase())}</span><span class="cover-ornament">✦</span><span class="cover-baseline">${escapeHtml(story.title || "K-FICS")}</span></div>`;
}
function storyCard(story) {
  return `<a class="story-card" href="/story.html?id=${encodeURIComponent(story.id)}" data-story-card data-search="${escapeHtml(`${story.title} ${story.summary} ${story.genre}`.toLowerCase())}">${storyCover(story)}<div class="story-card-copy"><span class="eyebrow">${escapeHtml(story.genre || "Story")}</span><h3>${escapeHtml(story.title)}</h3><p>${escapeHtml(story.summary || "A story from the K-fics shelf.")}</p><div class="story-meta"><span>${formatDate(story.updated_at)}</span><span>Read →</span></div></div></a>`;
}
async function loadStories() {
  return api("/rest/v1/stories?select=*,profiles(display_name)&status=eq.published&order=updated_at.desc");
}
async function loadHome() {
  const shelf = document.querySelector(".empty-shelf");
  if (!shelf || !configured()) return;
  try {
    state.stories = await loadStories();
    if (!state.stories.length) return;
    const section = shelf.parentElement;
    const grid = document.createElement("div");
    grid.className = "story-grid";
    grid.innerHTML = state.stories.map(storyCard).join("");
    shelf.replaceWith(grid);
    document.querySelectorAll("[data-search-input]").forEach(input => input.addEventListener("input", () => filterStories(input.value)));
  } catch (error) { console.warn(error); }
}
function filterStories(query) {
  const normalized = query.trim().toLowerCase();
  document.querySelectorAll("[data-story-card]").forEach(card => { card.hidden = normalized && !card.dataset.search.includes(normalized); });
}
async function loadStory() {
  const root = document.querySelector("[data-story-page]");
  if (!root || !configured()) return;
  try {
    const id = qs("id") || root.dataset.storyId;
    const stories = await api(`/rest/v1/stories?select=*,profiles(display_name)&id=eq.${encodeURIComponent(id)}&limit=1`);
    const story = stories[0];
    if (!story) throw new Error("That story could not be found.");
    root.querySelector("[data-story-cover]").innerHTML = storyCover(story);
    root.querySelector("[data-story-genre]").textContent = `${story.genre} · ${story.status === "published" ? "Published story" : "Draft"}`;
    root.querySelector("[data-story-title]").textContent = story.title;
    root.querySelector("[data-story-summary]").textContent = story.summary;
    root.querySelector("[data-story-author]").textContent = story.profiles?.display_name || "K-fics writer";
    root.querySelectorAll("[data-story-link]").forEach(link => { link.href = `/read.html?storyId=${story.id}`; });
    const chapters = await api(`/rest/v1/chapters?select=id,title,chapter_order&story_id=eq.${story.id}&order=chapter_order.asc`);
    const list = root.querySelector(".chapter-list");
    list.innerHTML = chapters.length ? chapters.map((chapter, index) => `<a class="chapter-row" href="/read.html?storyId=${story.id}&chapterId=${chapter.id}"><span class="chapter-number">${String(index + 1).padStart(2, "0")}</span><span class="chapter-title">${escapeHtml(chapter.title)}</span><span class="chapter-open">Read →</span></a>`).join("") : `<div class="empty-inline">No chapters have been published yet.</div>`;
  } catch (error) { notice(error.message, "error"); }
}
async function loadReader() {
  const root = document.querySelector("[data-reader-page]");
  if (!root || !configured()) return;
  try {
    const storyId = qs("storyId") || root.dataset.storyId;
    const chapterId = qs("chapterId");
    const chapters = await api(`/rest/v1/chapters?select=*,stories(title,author_id)&story_id=eq.${encodeURIComponent(storyId)}&${chapterId ? `id=eq.${encodeURIComponent(chapterId)}&` : ""}order=chapter_order.asc&limit=1`);
    const chapter = chapters[0];
    if (!chapter) throw new Error("That chapter could not be found.");
    root.querySelector("[data-reader-story]").textContent = chapter.stories?.title || "K-fics story";
    root.querySelector("[data-reader-title]").textContent = chapter.title;
    root.querySelector("[data-reader-copy]").innerHTML = chapter.content.split(/\n\s*\n/).map(paragraph => `<p>${escapeHtml(paragraph)}</p>`).join("");
    root.querySelectorAll("[data-story-link]").forEach(link => { link.href = `/story.html?id=${storyId}`; });
    if (state.session) await api(`/rest/v1/library_entries?on_conflict=user_id,story_id`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: state.session.user.id, story_id: Number(storyId), progress_chapter_id: chapter.id }) }).catch(() => {});
  } catch (error) { notice(error.message, "error"); }
}
async function loadLibrary() {
  const root = document.querySelector("[data-library-page]");
  if (!root || !configured()) return;
  if (!state.session) return;
  try {
    const entries = await api(`/rest/v1/library_entries?select=story_id,progress_chapter_id,stories(*)&user_id=eq.${state.session.user.id}&order=updated_at.desc`);
    const shelf = root.querySelector(".empty-shelf");
    if (!entries.length) return;
    const grid = document.createElement("div"); grid.className = "library-list";
    grid.innerHTML = entries.map(entry => `<a class="library-card" href="/story.html?id=${entry.story_id}">${storyCover(entry.stories || {}, true)}<div class="library-card-copy"><span class="eyebrow">${escapeHtml(entry.stories?.genre || "Story")}</span><h3>${escapeHtml(entry.stories?.title || "Saved story")}</h3><p>${escapeHtml(entry.stories?.summary || "")}</p><div class="library-meta">Saved to your library</div></div><span class="chapter-open">Open →</span></a>`).join("");
    shelf.replaceWith(grid);
  } catch (error) { notice(error.message, "error"); }
}
function updateAuthUi() {
  document.querySelectorAll(".top-actions").forEach(nav => {
    const signIn = nav.querySelector('a[href="/account.html"]');
    const primary = nav.querySelector(".top-write");
    if (signIn && signIn.textContent.toLowerCase().includes("sign in")) signIn.hidden = Boolean(state.session);
    if (primary) {
      primary.textContent = state.session ? "Write a story" : "Create account";
      primary.href = state.session ? "/write.html" : "/account.html?mode=signup";
      primary.dataset.accountMode = state.session ? "" : "signup";
    }
    if (state.session && !nav.querySelector("[data-signout]")) {
      const signOut = document.createElement("button");
      signOut.className = "button button-quiet";
      signOut.type = "button";
      signOut.dataset.signout = "";
      signOut.textContent = "Sign out";
      signOut.addEventListener("click", () => { saveSession(null); location.reload(); });
      nav.append(signOut);
    }
  });
}
function renderAccountMode(mode) {
  const signup = mode === "signup";
  const title = document.querySelector(".account-card h1");
  const intro = document.querySelector(".account-card > p");
  const submit = document.querySelector(".account-submit");
  const switcher = document.querySelector(".account-links button:first-child");
  if (!title || !intro || !submit || !switcher) return;
  title.textContent = signup ? "Make your corner." : "Your corner awaits.";
  intro.textContent = signup ? "Create an account to save stories, track your reading, and start writing." : "Sign in to keep your library close and continue writing whenever inspiration calls.";
  submit.textContent = signup ? "Create account →" : "Sign in →";
  switcher.textContent = signup ? "Already have an account? Sign in" : "Create an account";
  document.querySelector(".account-card")?.classList.toggle("signup-mode", signup);
}
async function handleAccount(form) {
  let mode = qs("mode") === "signup" ? "signup" : "signin";
  renderAccountMode(mode);
  const switcher = document.querySelector(".account-links button:first-child");
  const forgot = document.querySelector(".account-links button:last-child");
  switcher?.addEventListener("click", () => { mode = mode === "signup" ? "signin" : "signup"; renderAccountMode(mode); history.replaceState({}, "", `/account.html?mode=${mode}`); });
  forgot?.addEventListener("click", async () => {
    const email = form.elements.email.value.trim();
    if (!email) { notice("Enter your email first, then choose forgot password.", "error"); return; }
    try { await api("/auth/v1/recover", { method: "POST", body: JSON.stringify({ email }) }); notice("If that email has a K-fics account, a reset link is on its way.", "message"); }
    catch (error) { notice(error.message, "error"); }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    try {
      const endpoint = mode === "signup" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
      const response = await fetch(`${SUPABASE_URL}${endpoint}`, { method: "POST", headers: headers(), body: JSON.stringify({ email, password }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error_description || body.msg || body.message || (mode === "signup" ? "Unable to create the account." : "Unable to sign in."));
      if (mode === "signup" && !body.access_token) {
        notice("Account created. Check your email to confirm it, then sign in.", "message");
        mode = "signin"; renderAccountMode(mode); history.replaceState({}, "", "/account.html");
      } else {
        saveSession(body); updateAuthUi(); notice("Signed in. Your K-fics corner is ready.", "message");
        setTimeout(() => { location.href = "/"; }, 500);
      }
    } catch (error) { notice(error.message, "error"); }
  });
}
async function handleWrite(form) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!state.session) { notice("Sign in before saving a story.", "error"); return; }
    const story = { author_id: state.session.user.id, title: form.elements.title.value.trim(), summary: form.elements.summary.value.trim(), genre: form.elements.genre.value, status: "draft", cover_style: "coral" };
    try {
      const [created] = await api("/rest/v1/stories", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify(story) });
      await api("/rest/v1/chapters", { method: "POST", body: JSON.stringify({ story_id: created.id, title: form.elements.chapter_title.value.trim() || "Chapter One", content: form.elements.content.value.trim(), chapter_order: 1 }) });
      notice("Draft saved to Supabase.", "message");
    } catch (error) { notice(error.message, "error"); }
  });
}
function wireSearch() {
  document.querySelectorAll(".top-search-wrap, .browse-search").forEach(form => form.addEventListener("submit", event => { event.preventDefault(); const input = form.querySelector("input"); filterStories(input?.value || ""); document.querySelector("#discover")?.scrollIntoView(); }));
  document.querySelectorAll(".browse-search input").forEach(input => input.addEventListener("input", () => filterStories(input.value)));
}
async function saveStoryFromLink(link) {
  const storyId = qs("id") || qs("storyId") || document.querySelector("[data-story-page]")?.dataset.storyId;
  if (!state.session) { notice("Sign in to save stories to your library.", "error"); return; }
  try {
    await api("/rest/v1/library_entries", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: state.session.user.id, story_id: Number(storyId) }) });
    link.textContent = "♥ Saved";
    notice("Story saved to your library.", "message");
  } catch (error) { notice(error.message, "error"); }
}
function wireLibrarySaves() {
  document.querySelectorAll("[data-save-story]").forEach(link => link.addEventListener("click", event => { event.preventDefault(); saveStoryFromLink(link); }));
}
function init() {
  updateAuthUi();
  if (!configured()) return;
  loadHome(); loadStory(); loadReader(); loadLibrary(); wireSearch(); wireLibrarySaves();
  const account = document.querySelector(".account-form"); if (account) handleAccount(account);
  const writer = document.querySelector(".editor-card form") || document.querySelector("form[data-write-form]"); if (writer) handleWrite(writer);
  document.querySelectorAll("[data-signout]").forEach(button => button.addEventListener("click", () => { saveSession(null); location.href = "/"; }));
}
init();
