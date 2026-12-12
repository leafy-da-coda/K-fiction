import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/kfics-book-tools.js", import.meta.url), "utf8");
const authorId = "11111111-1111-4111-8111-111111111111";
const readerId = "22222222-2222-4222-8222-222222222222";
const decode = (text) => String(text).replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[entity]);

// A small tree-based DOM rather than fixed selector stubs: refreshed articles
// really replace their nodes, while the form and its typed state remain intact.
class Element {
  constructor(tag, document) {
    this.tagName = tag.toLowerCase();
    this.ownerDocument = document;
    this.attributes = {};
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.value = "";
    this.disabled = false;
    this.hidden = false;
    this._text = "";
    this._html = "";
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
    if (key === "disabled") this.disabled = true;
    if (key === "style") String(value).split(";").forEach((rule) => {
      const [name, text] = rule.split(":");
      if (name && text) this.style[name.trim()] = text.trim();
    });
  }
  getAttribute(key) { return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null; }
  get className() { return this.getAttribute("class") || ""; }
  set className(value) { this.setAttribute("class", value); }
  get id() { return this.getAttribute("id") || ""; }
  set id(value) { this.setAttribute("id", value); }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(""); }
  set textContent(value) { this._text = String(value); this.children = []; }
  get innerHTML() { return this._html; }
  set innerHTML(html) {
    this._html = html; this.children = []; this._text = "";
    const stack = [this];
    for (const token of html.match(/<!--[\s\S]*?-->|<\/?[^>]+>|[^<]+/g) || []) {
      if (token.startsWith("<!--")) continue;
      if (token.startsWith("</")) { stack.pop(); continue; }
      if (token.startsWith("<")) {
        const match = /^<([a-z0-9-]+)([\s\S]*?)\/?\s*>$/i.exec(token);
        if (!match) continue;
        const child = new Element(match[1], this.ownerDocument);
        const attributePattern = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+)))?/g;
        let attribute;
        while ((attribute = attributePattern.exec(match[2]))) child.setAttribute(attribute[1], decode(attribute[2] ?? attribute[3] ?? attribute[4] ?? ""));
        stack[stack.length - 1].appendChild(child);
        if (!["input", "br", "img", "hr", "meta", "link"].includes(child.tagName)) stack.push(child);
      } else {
        const child = new Element("#text", this.ownerDocument);
        child._text = decode(token);
        stack[stack.length - 1].appendChild(child);
      }
    }
  }
  matches(selector) {
    const match = /^([a-z0-9-]+)?(?:\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\])?$/i.exec(selector);
    if (selector[0] === "#") return this.id === selector.slice(1);
    if (selector[0] === ".") return this.className.split(/\s+/).includes(selector.slice(1));
    if (!match) throw new Error("Unsupported fake-DOM selector: " + selector);
    return (!match[1] || this.tagName === match[1]) && (!match[2] || (this.getAttribute(match[2]) != null && (match[3] == null || this.getAttribute(match[2]) === match[3])));
  }
  querySelectorAll(selector) {
    const matches = [];
    const visit = (node) => node.children.forEach((child) => { if (child.matches(selector)) matches.push(child); visit(child); });
    visit(this); return matches;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  get elements() {
    const result = {};
    this.querySelectorAll("textarea").forEach((child) => { result[child.getAttribute("name")] = child; });
    return result;
  }
  addEventListener(name, handler) { (this.listeners[name] ||= []).push(handler); }
  fire(name) {
    const event = { preventDefault: vi.fn(), target: this };
    (this.listeners[name] || []).forEach((handler) => handler(event));
    if (name === "click" && this.onclick) this.onclick(event);
    return event;
  }
  focus() { this.ownerDocument.activeElement = this; this.focusCalls = (this.focusCalls || 0) + 1; }
  scrollIntoView(argument) { this.scrollArgument = argument; this.scrollCalls = (this.scrollCalls || 0) + 1; }
}

function comment(id = "1", extra = {}) {
  return {
    id, story_id: 9, author_id: authorId, username: "Maple", body: "A root comment", created_at: "2026-12-12T00:00:00Z",
    parent_id: null, reply_to: null, like_count: "0", liked_by_me: false,
    profiles: { id: authorId, display_name: "Maple", name_color: "#123456", avatar_emoji: "M" }, ...extra
  };
}

function setup({ signedIn = true, story = {}, hash = "" } = {}) {
  const document = { activeElement: null, createElement(tag) { return new Element(tag, document); } };
  const requests = [];
  const storage = { "kfics.session": JSON.stringify({ access_token: "old-token", refresh_token: "refresh-token", user: { id: readerId } }) };
  if (!signedIn) delete storage["kfics.session"];
  class XHR {
    constructor() { this.headers = {}; this.status = 0; this.readyState = 0; requests.push(this); }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader(key, value) { this.headers[key] = value; }
    send(body) { this.body = body == null ? null : JSON.parse(body); }
    respond(data, status = 200) { this.status = status; this.responseText = data == null ? "" : JSON.stringify(data); this.readyState = 4; this.onreadystatechange(); }
    abort() { this.onabort(); }
  }
  const window = {
    __KFICS_CONFIG__: { url: "https://test.supabase.co", key: "test-key" }, location: { hash },
    localStorage: { getItem(key) { return storage[key] || null; }, setItem(key, value) { storage[key] = value; } },
    fetch() { throw new Error("Mounted book tools must not use fetch"); },
    KficsAvatar: { render: vi.fn() }, KficsNameColors: { apply: vi.fn() },
    KficsNotifications: { refresh: vi.fn() }, KficsSocial: { refreshStats: vi.fn() }
  };
  runInNewContext(source, { window, document, XMLHttpRequest: XHR, Promise: undefined, fetch: undefined });
  const container = document.createElement("div");
  const tools = window.KficsBookTools.mountBookTools(container, { id: 9, author_id: authorId, status: "published", ...story });
  const root = tools.element;
  const get = (selector) => root.querySelector(selector);
  const byPath = (part) => requests.filter((request) => request.url.includes(part));
  const listRequests = () => byPath("/rpc/kfics_list_story_comments");
  const list = get("[data-kfics-comment-list]");
  const textarea = get("textarea");
  const form = get("[data-kfics-comment-form]");
  const status = get("[data-kfics-comment-status]");
  const submit = form.querySelector("button[type=submit]");
  return { document, window, storage, requests, tools, root, get, byPath, listRequests, list, textarea, form, status, submit };
}

function ready(rows = [comment()], options) {
  const state = setup(options);
  state.listRequests()[0].respond(rows);
  const library = state.byPath("/library_entries")[0];
  if (library) library.respond([]);
  return state;
}

describe("callback-only book comment controls", () => {
  it("loads the exact list RPC without Promise/fetch or an invented initial total", () => {
    const state = setup();
    expect(state.list.textContent).toBe("");
    expect(state.get("[data-kfics-comments-loaded]").textContent).toBe("Loading comments…");
    expect(state.listRequests()[0].method).toBe("POST");
    expect(state.listRequests()[0].body).toEqual({ p_story_id: 9, p_limit: 50, p_offset: 0 });
    expect(state.form.getAttribute("novalidate")).toBe("novalidate");
    state.listRequests()[0].respond([comment("9223372036854775807", { like_count: "9007199254740993" })]);
    expect(state.get('[data-kfics-like="9223372036854775807"]').textContent).toBe("Like (9007199254740993)");
    expect(state.get("[data-kfics-comments-loaded]").textContent).toBe("1 comment loaded.");
    expect(state.list.querySelector("#comment-9223372036854775807")).not.toBeNull();
    expect(state.window.KficsAvatar.render).toHaveBeenCalledOnce();
    expect(state.window.KficsNameColors.apply).toHaveBeenCalledOnce();
  });

  it("sets desired likes idempotently, updates inline, and restores failed buttons", () => {
    const state = ready();
    const button = state.get('[data-kfics-like="1"]');
    const article = state.get("#comment-1");
    state.textarea.value = "Keep my draft";
    state.get('[data-kfics-reply="1"]').fire("click");
    button.fire("click"); button.fire("click");
    const likeRequests = state.byPath("/rpc/kfics_set_comment_like");
    expect(likeRequests).toHaveLength(1);
    expect(likeRequests[0].body).toEqual({ p_comment_id: "1", p_liked: true });
    expect(button.disabled).toBe(true);
    likeRequests[0].respond({ liked: true, like_count: "9007199254740993" });
    expect(button.textContent).toBe("Unlike (9007199254740993)");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.getAttribute("aria-label")).toContain("9007199254740993");
    expect(button.disabled).toBe(false);
    expect(state.get("#comment-1")).toBe(article);
    expect(state.textarea.value).toBe("Keep my draft");
    expect(state.get("[data-kfics-reply-label]").textContent).toContain("Reply to Maple");
    button.fire("click");
    const unlike = state.byPath("/rpc/kfics_set_comment_like")[1];
    expect(unlike.body).toEqual({ p_comment_id: "1", p_liked: false });
    unlike.respond({ message: "Please retry" }, 503);
    expect(button.textContent).toBe("Unlike (9007199254740993)");
    expect(button.disabled).toBe(false);
    expect(state.status.textContent).toBe("Please retry");
    button.fire("click");
    const retry = state.byPath("/rpc/kfics_set_comment_like")[2];
    expect(retry.body.p_liked).toBe(false);
    retry.respond({ liked: false, like_count: "9007199254740992" });
    expect(button.textContent).toBe("Like (9007199254740992)");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(state.listRequests()).toHaveLength(1);
  });

  it.each(["<script>", 9007199254740992, -1, Infinity])("does not guess the result of a malformed like count %s", (likeCount) => {
    const state = ready([comment("1", { like_count: "3" })]);
    const button = state.get('[data-kfics-like="1"]');
    button.fire("click");
    state.byPath("/rpc/kfics_set_comment_like")[0].respond({ liked: true, like_count: likeCount });
    expect(button.textContent).toBe("Like (3)");
    expect(button.disabled).toBe(false);
    expect(state.status.textContent).toContain("could not be confirmed");
  });

  it("preserves the reply and text on failure and refresh, then clears them only after successful posting", () => {
    const state = ready();
    state.textarea.value = "  My reply  "; state.textarea.fire("input");
    state.get('[data-kfics-reply="1"]').fire("click");
    expect(state.get("[data-kfics-reply-target]").style.display).toBe("");
    expect(state.submit.textContent).toBe("Post reply");
    state.form.fire("submit"); state.form.fire("submit");
    const posts = state.byPath("/rest/v1/story_comments");
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ story_id: 9, author_id: readerId, body: "My reply", parent_id: "1" });
    expect(state.submit.disabled).toBe(true);
    expect(state.textarea.disabled).toBe(true);
    expect(state.get("[data-kfics-cancel-reply]").disabled).toBe(true);
    posts[0].respond({ message: "Moderation blocked this reply" }, 403);
    expect(state.textarea.value).toBe("  My reply  ");
    expect(state.submit.disabled).toBe(false);
    expect(state.get("[data-kfics-reply-label]").textContent).toContain("Reply to Maple");
    expect(state.status.textContent).toContain("Moderation blocked");
    expect(state.window.KficsNotifications.refresh).not.toHaveBeenCalled();
    state.get("[data-kfics-comments-refresh]").fire("click");
    state.listRequests()[1].respond([comment("1", { username: "Updated name" })]);
    expect(state.textarea.value).toBe("  My reply  ");
    expect(state.get("[data-kfics-reply-label]").textContent).toContain("Reply to Maple");
    state.form.fire("submit");
    state.byPath("/rest/v1/story_comments")[1].respond([comment("2", { parent_id: "1" })], 201);
    expect(state.textarea.value).toBe("");
    expect(state.textarea.disabled).toBe(false);
    expect(state.get("[data-kfics-reply-target]").style.display).toBe("none");
    expect(state.get("[data-kfics-comment-count]").textContent).toBe("0 / 2000");
    expect(state.submit.textContent).toBe("Post comment");
    expect(state.status.textContent).toBe("Reply posted.");
    expect(state.window.KficsNotifications.refresh).toHaveBeenCalledOnce();
    expect(state.window.KficsSocial.refreshStats).toHaveBeenCalledWith(9);
  });

  it("cancels a reply without discarding text and submits the next comment as a root", () => {
    const state = ready();
    state.textarea.value = "Keep this text";
    state.get('[data-kfics-reply="1"]').fire("click");
    state.get("[data-kfics-cancel-reply]").fire("click");
    expect(state.textarea.value).toBe("Keep this text");
    expect(state.get("[data-kfics-reply-target]").style.display).toBe("none");
    state.form.fire("submit");
    expect(state.byPath("/rest/v1/story_comments")[0].body).toEqual({ story_id: 9, author_id: readerId, body: "Keep this text" });
    state.byPath("/rest/v1/story_comments")[0].respond([], 201);
    expect(state.status.textContent).toBe("Comment posted.");
  });

  it("validates the composer itself rather than relying on native validation", () => {
    const state = ready();
    for (const text of ["   ", "x".repeat(2001)]) {
      state.textarea.value = text;
      expect(state.form.fire("submit").preventDefault).toHaveBeenCalledOnce();
      expect(state.submit.disabled).toBe(false);
      expect(state.textarea.value).toBe(text);
    }
    expect(state.byPath("/rest/v1/story_comments")).toHaveLength(0);
    expect(state.status.textContent).toContain("1 and 2,000");
  });

  it("appends oldest-first pages with flat reply indentation and labels absent parents", () => {
    const state = ready(Array.from({ length: 50 }, (_, index) => comment(String(index + 1))));
    const more = state.get("[data-kfics-comments-more]");
    expect(more.tagName).toBe("button"); expect(more.getAttribute("type")).toBe("button");
    expect(more.style.display).toBe("");
    state.textarea.value = "Draft across pages";
    more.fire("click"); more.fire("click");
    expect(state.listRequests()).toHaveLength(2);
    expect(state.listRequests()[1].body).toEqual({ p_story_id: 9, p_limit: 50, p_offset: 50 });
    state.listRequests()[1].respond([
      comment("51", { parent_id: "1", reply_to: "Maple", body: "First reply" }),
      comment("52", { parent_id: "51", reply_to: "Maple", body: "Reply to reply" }),
      comment("53", { parent_id: "999", reply_to: "Absent parent author" })
    ]);
    const articles = state.list.querySelectorAll("article");
    expect(articles).toHaveLength(53);
    expect(articles.map((article) => article.id)).toEqual(Array.from({ length: 53 }, (_, index) => "comment-" + (index + 1)));
    expect(articles[50].className).toContain("kfics-comment-reply");
    expect(articles[51].parentNode).toBe(state.list);
    expect(articles[50].textContent).toContain("Reply to Maple");
    expect(articles[50].querySelector("blockquote").textContent).toBe("A root comment");
    expect(articles[52].textContent).toContain("Reply to Absent parent author");
    expect(articles[52].textContent).toContain("Comment #999");
    expect(more.style.display).toBe("none");
    expect(state.textarea.value).toBe("Draft across pages");
    expect(state.get("[data-kfics-comments-loaded]").textContent).toBe("53 comments loaded.");
    state.tools.refreshComments();
    expect(state.listRequests()[2].body.p_offset).toBe(0);
    state.listRequests()[2].respond([comment("7")]);
    expect(state.list.querySelectorAll("article")).toHaveLength(1);
    expect(state.textarea.value).toBe("Draft across pages");
  });

  it("retains loaded comments and paging state on failure and ignores stale refreshes", () => {
    const state = ready(Array.from({ length: 50 }, (_, index) => comment(String(index + 1))));
    const article = state.get("#comment-1");
    state.get("[data-kfics-comments-more]").fire("click");
    state.listRequests()[1].onerror();
    expect(state.get("#comment-1")).toBe(article);
    expect(state.get("[data-kfics-comments-more]").disabled).toBe(false);
    expect(state.get("[data-kfics-comments-loaded]").textContent).toBe("50 comments loaded.");
    state.get("[data-kfics-comments-more]").fire("click");
    expect(state.listRequests()[2].body.p_offset).toBe(50);
    state.tools.refreshComments();
    state.listRequests()[3].respond([comment("100")]);
    state.listRequests()[2].respond([comment("51")]);
    expect(state.list.querySelectorAll("article").map((node) => node.id)).toEqual(["comment-100"]);
  });

  it("shows signed-out counts and sign-in links, using display rather than hidden", () => {
    const state = ready([comment("1", { like_count: "12" })], { signedIn: false });
    expect(state.form.style.display).toBe("none");
    expect(state.form.hidden).toBe(false);
    expect(state.get("[data-kfics-like]")).toBeNull();
    expect(state.get("[data-kfics-reply]")).toBeNull();
    expect(state.list.textContent).toContain("12 likes");
    expect(state.list.textContent).toContain("Sign in to like or reply");
    expect(state.get("[data-kfics-bookmark]").disabled).toBe(true);
    expect(state.byPath("/library_entries")).toHaveLength(0);
  });

  it("preserves author/book-owner removal controls and refreshes badges/stats only after successful deletion", () => {
    const state = ready([comment("1"), comment("2", { author_id: "other" })], { story: { author_id: readerId } });
    expect(state.list.querySelectorAll("[data-kfics-delete]")).toHaveLength(2);
    const button = state.get('[data-kfics-delete="1"]');
    button.fire("click"); button.fire("click");
    expect(state.byPath("/rest/v1/story_comments")).toHaveLength(1);
    expect(state.byPath("/rest/v1/story_comments")[0].method).toBe("DELETE");
    expect(state.byPath("/rest/v1/story_comments")[0].url).toContain("?id=eq.1");
    state.byPath("/rest/v1/story_comments")[0].respond({ message: "Not allowed" }, 403);
    expect(button.disabled).toBe(false);
    expect(state.window.KficsNotifications.refresh).not.toHaveBeenCalled();
    button.fire("click");
    state.byPath("/rest/v1/story_comments")[1].respond(null, 204);
    expect(state.window.KficsNotifications.refresh).toHaveBeenCalledOnce();
    expect(state.window.KficsSocial.refreshStats).toHaveBeenCalledWith(9);
    const author = ready([comment("1", { author_id: readerId }), comment("2")]);
    expect(author.list.querySelectorAll("[data-kfics-delete]")).toHaveLength(1);
  });

  it("uses notification comment anchors and focuses/highlights only when a target is loaded, without smooth scrolling", () => {
    const state = setup({ hash: "#comment-2" });
    state.listRequests()[0].respond([comment("1"), comment("2")]);
    const target = state.get("#comment-2");
    expect(state.document.activeElement).toBe(target);
    expect(target.className).toContain("kfics-comment-target");
    expect(target.scrollArgument).toBe(false);
    expect(target.getAttribute("tabindex")).toBe("-1");
    state.textarea.focus(); state.textarea.value = "Do not steal focus";
    state.tools.refreshComments(); state.listRequests()[1].respond([comment("2")]);
    expect(state.document.activeElement).toBe(state.textarea);
    expect(state.textarea.value).toBe("Do not steal focus");
  });

  it("automatically loads later pages to focus a linked notification comment", () => {
    const state = setup({ hash: "#comment-51" });
    state.listRequests()[0].respond(Array.from({ length: 50 }, (_, index) => comment(String(index + 1))));
    expect(state.listRequests()).toHaveLength(2);
    expect(state.listRequests()[1].body.p_offset).toBe(50);
    expect(state.get("[data-kfics-comment-target-status]").textContent).toContain("Looking for linked comment #51");
    state.listRequests()[1].respond([comment("51")]);
    const target = state.get("#comment-51");
    expect(state.document.activeElement).toBe(target);
    expect(target.className).toContain("kfics-comment-target");
    expect(target.scrollArgument).toBe(false);
    expect(state.get("[data-kfics-comment-target-status]").style.display).toBe("none");
    expect(state.listRequests()).toHaveLength(2);
  });

  it("bounds automatic deep-link paging, then offers manual Load more without dropping the composer", () => {
    const state = setup({ hash: "#comment-9999" });
    state.textarea.value = "Keep the composer";
    for (let page = 0; page <= 10; page++) {
      expect(state.listRequests()[page].body.p_offset).toBe(page * 50);
      state.listRequests()[page].respond(Array.from({ length: 50 }, (_, index) => comment(String(page * 50 + index + 1))));
    }
    expect(state.listRequests()).toHaveLength(11);
    expect(state.get("[data-kfics-comment-target-status]").textContent).toContain("Choose Load more");
    expect(state.get("[data-kfics-comments-more]").disabled).toBe(false);
    expect(state.textarea.value).toBe("Keep the composer");
    state.get("[data-kfics-comments-more]").fire("click");
    expect(state.listRequests()[11].body.p_offset).toBe(550);
    state.listRequests()[11].respond([comment("9999")]);
    expect(state.document.activeElement.id).toBe("comment-9999");
    expect(state.listRequests()).toHaveLength(12);
  });

  it("stops looking for a missing linked comment when pages are exhausted or an XHR fails", () => {
    const missing = setup({ hash: "#comment-999" });
    missing.listRequests()[0].respond([comment("1")]);
    expect(missing.listRequests()).toHaveLength(1);
    expect(missing.get("[data-kfics-comment-target-status]").textContent).toContain("may have been removed");
    const failed = setup({ hash: "#comment-999" });
    failed.listRequests()[0].respond(Array.from({ length: 50 }, (_, index) => comment(String(index + 1))));
    failed.listRequests()[1].ontimeout();
    failed.listRequests()[1].onerror();
    expect(failed.listRequests()).toHaveLength(2);
    expect(failed.get("[data-kfics-comment-target-status]").textContent).toContain("Use Refresh or Load more");
    expect(failed.get("[data-kfics-comments-more]").disabled).toBe(false);
    expect(failed.list.querySelectorAll("article")).toHaveLength(50);
  });

  it("cannot loop automatic paging if the server repeats a full page", () => {
    const state = setup({ hash: "#comment-999" });
    const page = Array.from({ length: 50 }, (_, index) => comment(String(index + 1)));
    state.listRequests()[0].respond(page);
    state.listRequests()[1].respond(page);
    expect(state.listRequests()).toHaveLength(2);
    expect(state.get("[data-kfics-comments-more]").style.display).toBe("none");
    expect(state.get("[data-kfics-comment-target-status]").textContent).toContain("unavailable");
  });

  it("keeps a completed like newer than an in-flight refresh and disables its rerendered pending control", () => {
    const state = ready();
    state.get('[data-kfics-like="1"]').fire("click");
    state.tools.refreshComments();
    state.byPath("/rpc/kfics_set_comment_like")[0].respond({ liked: true, like_count: "1" });
    state.listRequests()[1].respond([comment("1")]);
    const button = state.get('[data-kfics-like="1"]');
    expect(button.textContent).toBe("Unlike (1)");
    button.fire("click");
    state.tools.refreshComments(); state.listRequests()[2].respond([comment("1", { liked_by_me: true, like_count: "1" })]);
    const rerendered = state.get('[data-kfics-like="1"]');
    expect(rerendered.disabled).toBe(true);
    state.byPath("/rpc/kfics_set_comment_like")[1].respond({ liked: false, like_count: "0" });
    expect(rerendered.disabled).toBe(false);
    expect(rerendered.textContent).toBe("Like (0)");
  });

  it("fully escapes body, author, parent labels, timestamps, and composer previews, and rejects malicious ids", () => {
    const payload = '<img src=x onerror="evil()"><script>evil()</script>&\'"';
    const state = ready([
      comment("1", { username: payload, body: payload, created_at: '" onmouseover="evil()' }),
      comment("2", { parent_id: "1", reply_to: payload, body: payload }),
      comment('3" onclick="evil()', { body: payload }),
      comment("4", { parent_id: '5" onmouseover="evil()' }),
      comment("5", { story_id: 10 })
    ]);
    expect(state.list.querySelectorAll("article")).toHaveLength(2);
    expect(state.list.querySelector("img")).toBeNull();
    expect(state.list.querySelector("script")).toBeNull();
    expect(state.list.querySelector("[onclick]")).toBeNull();
    expect(state.list.querySelector("[onerror]")).toBeNull();
    expect(state.list.querySelector("[onmouseover]")).toBeNull();
    expect(state.list.innerHTML).toContain("&lt;script&gt;");
    expect(state.list.innerHTML).toContain("&quot; onmouseover=&quot;");
    expect(state.list.textContent).toContain(payload);
    state.get('[data-kfics-reply="1"]').fire("click");
    expect(state.get("[data-kfics-reply-label]").textContent).toContain(payload);
    expect(state.get("[data-kfics-reply-quote]").querySelector("img")).toBeNull();
    expect(() => setup({ story: { id: '9&author_id=eq.other' } })).toThrow("Invalid comment or book id");
    expect(() => setup({ story: { id: 9007199254740993 } })).toThrow("Invalid comment or book id");
  });

  it("does not request comments or bookmarks on unpublished books", () => {
    const state = setup({ story: { status: "draft" } });
    expect(state.requests).toHaveLength(0);
    expect(state.form.style.display).toBe("none");
    expect(state.get("[data-kfics-bookmark]").style.display).toBe("none");
  });
});

describe("XHR-only mounted bookmarks", () => {
  it("loads, saves with POST, removes with PATCH, and restores a failed control", () => {
    const state = ready();
    const bookmark = state.get("[data-kfics-bookmark]");
    expect(state.byPath("/library_entries")[0].method).toBe("GET");
    expect(state.byPath("/library_entries")[0].url).toContain("&limit=1");
    expect(bookmark.getAttribute("aria-pressed")).toBe("false");
    bookmark.fire("click"); bookmark.fire("click");
    expect(state.byPath("/library_entries")).toHaveLength(2);
    const save = state.byPath("/library_entries")[1];
    expect(save.method).toBe("POST");
    expect(save.body).toEqual({ user_id: readerId, story_id: 9, is_bookmarked: true });
    expect(save.headers.Prefer).toBe("resolution=merge-duplicates,return=representation");
    save.respond({ message: "Library unavailable" }, 503);
    expect(bookmark.disabled).toBe(false);
    expect(bookmark.getAttribute("aria-pressed")).toBe("false");
    expect(state.get("[data-kfics-bookmark-status]").textContent).toBe("Library unavailable");
    bookmark.fire("click"); state.byPath("/library_entries")[2].respond([{ is_bookmarked: true }], 201);
    expect(bookmark.getAttribute("aria-pressed")).toBe("true");
    bookmark.fire("click");
    const remove = state.byPath("/library_entries")[3];
    expect(remove.method).toBe("PATCH");
    expect(remove.body).toEqual({ is_bookmarked: false });
    expect(remove.url).toContain("&story_id=eq.9");
    remove.respond(null, 204);
    expect(bookmark.getAttribute("aria-pressed")).toBe("false");
    expect(bookmark.disabled).toBe(false);
  });

  it("allows retrying the initial library check after a transport error", () => {
    const state = setup();
    const bookmark = state.get("[data-kfics-bookmark]");
    state.byPath("/library_entries")[0].onerror();
    expect(bookmark.disabled).toBe(false);
    expect(bookmark.textContent).toBe("Retry library check");
    bookmark.fire("click");
    expect(state.byPath("/library_entries")[1].method).toBe("GET");
    state.byPath("/library_entries")[1].respond([{ is_bookmarked: true }]);
    expect(bookmark.textContent).toContain("Saved to library");
  });
});

describe("XHR completion and authentication", () => {
  it.each(["ontimeout", "onerror", "onabort"])("handles %s once, preserves typed state, and reenables a pending post", (event) => {
    const state = ready();
    state.textarea.value = "Retry this draft";
    state.get('[data-kfics-reply="1"]').fire("click");
    state.form.fire("submit");
    const post = state.byPath("/rest/v1/story_comments")[0];
    expect(post.timeout).toBe(25000);
    post.readyState = 4; post.status = 0; post.onreadystatechange();
    expect(state.submit.disabled).toBe(true);
    post[event]();
    const message = state.status.textContent;
    post.onabort(); post.onerror(); post.ontimeout(); post.respond([], 201);
    expect(state.status.textContent).toBe(message);
    expect(state.textarea.value).toBe("Retry this draft");
    expect(state.get("[data-kfics-reply-target]").style.display).toBe("");
    expect(state.submit.disabled).toBe(false);
    expect(state.window.KficsNotifications.refresh).not.toHaveBeenCalled();
    expect(state.listRequests()).toHaveLength(1);
  });

  it("completes a successful request only once despite repeated browser events", () => {
    const state = ready();
    state.textarea.value = "Post once"; state.form.fire("submit");
    const post = state.byPath("/rest/v1/story_comments")[0];
    post.respond([], 201); post.respond([], 201); post.onerror(); post.onabort();
    expect(state.window.KficsNotifications.refresh).toHaveBeenCalledOnce();
    expect(state.listRequests()).toHaveLength(2);
  });

  it("refreshes authentication once, keeps the original like payload, and ignores duplicate 401 events", () => {
    const state = ready();
    state.get('[data-kfics-like="1"]').fire("click");
    const original = state.byPath("/rpc/kfics_set_comment_like")[0];
    original.respond({ message: "Expired" }, 401); original.respond({ message: "Expired" }, 401);
    const refresh = state.byPath("/auth/v1/token")[0];
    expect(state.byPath("/auth/v1/token")).toHaveLength(1);
    expect(refresh.body).toEqual({ refresh_token: "refresh-token" });
    expect(refresh.timeout).toBe(25000);
    refresh.respond({ access_token: "new-token", refresh_token: "new-refresh" });
    refresh.respond({ access_token: "ignored-token" });
    const retry = state.byPath("/rpc/kfics_set_comment_like")[1];
    expect(retry.body).toEqual({ p_comment_id: "1", p_liked: true });
    expect(retry.headers.Authorization).toBe("Bearer new-token");
    retry.respond({ liked: true, like_count: "1" });
    expect(state.get('[data-kfics-like="1"]').textContent).toBe("Unlike (1)");
    expect(JSON.parse(state.storage["kfics.session"]).user.id).toBe(readerId);
  });

  it.each(["ontimeout", "onerror", "onabort"])("resolves refresh-token %s once and releases the original control", (event) => {
    const state = ready();
    const button = state.get('[data-kfics-like="1"]'); button.fire("click");
    state.byPath("/rpc/kfics_set_comment_like")[0].respond({ message: "Expired" }, 401);
    const refresh = state.byPath("/auth/v1/token")[0];
    refresh[event]();
    const message = state.status.textContent;
    refresh.respond({ access_token: "too-late" }); refresh.onerror();
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("Like (0)");
    expect(state.status.textContent).toBe(message);
    expect(state.byPath("/rpc/kfics_set_comment_like")).toHaveLength(1);
  });

  it("does not loop refreshing a retry that is still unauthorized", () => {
    const state = ready();
    state.get('[data-kfics-like="1"]').fire("click");
    state.byPath("/rpc/kfics_set_comment_like")[0].respond({}, 401);
    state.byPath("/auth/v1/token")[0].respond({ access_token: "new-token" });
    state.byPath("/rpc/kfics_set_comment_like")[1].respond({ message: "Sign in again" }, 401);
    expect(state.byPath("/auth/v1/token")).toHaveLength(1);
    expect(state.get('[data-kfics-like="1"]').disabled).toBe(false);
    expect(state.status.textContent).toBe("Sign in again");
  });
});

describe("legacy helper compatibility", () => {
  it("keeps Promise-based comment and bookmark helpers available without using them in mounted controls", async () => {
    const calls = [];
    const auth = { access_token: "token", user: { id: readerId } };
    const window = {
      __KFICS_CONFIG__: { url: "https://mock.supabase.co", key: "key" },
      localStorage: { getItem() { return JSON.stringify(auth); } },
      fetch(url, options) {
        calls.push({ url, method: options.method, body: options.body && JSON.parse(options.body) });
        return Promise.resolve({ ok: true, status: 200, text() { return Promise.resolve("[]"); } });
      }
    };
    runInNewContext(source, { window, document: {}, Promise });
    const tools = window.KficsBookTools;
    const results = [tools.listComments(9, 50), tools.postComment(9, "Legacy root"), tools.postComment(9, "Legacy reply", "1"), tools.deleteComment("1"), tools.getLibraryEntry(9), tools.saveBookmark(9), tools.removeBookmark(9)];
    results.forEach((result) => expect(typeof result.then).toBe("function"));
    await Promise.all(results);
    expect(calls[0].body).toEqual({ p_story_id: 9, p_limit: 50, p_offset: 50 });
    expect(calls[1].body).toEqual({ story_id: 9, author_id: readerId, body: "Legacy root" });
    expect(calls[2].body.parent_id).toBe("1");
    expect(calls[3].method).toBe("DELETE");
    expect(calls[4].method).toBe("GET");
    expect(calls[5].method).toBe("POST");
    expect(calls[6].method).toBe("PATCH");
  });
});
