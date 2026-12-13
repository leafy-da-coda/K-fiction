import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import postcss from "postcss";

// Use the parser already supplied by Vite; no production dependency is added.
const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve("vite"))("acorn");
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const menuSource = read("../public/kfics-menu.js");
const legacySource = read("../public/kfics-legacy.js");
const css = read("../src/index.css");
const menuCss = css.slice(css.indexOf("/* Kobo-friendly menu:"));
const menuVersion = "20261212-kobo-menu-v1";
const socialVersion = "20261213-comment-spacing-v1";
const notificationsVersion = "20261212-social-v1";
const pages = [
  "account", "admin", "chat", "community", "create", "desk", "generated", "index", "library", "lyrics-write",
  "lyrics", "overwrite", "poll-write", "profile", "quiz-write", "read", "story", "suggestions", "upgrades", "write"
];
const destinations = [
  ["discover", "/#discover"], ["library", "/library"], ["desk", "/desk"], ["community", "/community"],
  ["profile", "/profile"], ["account", "/account"], ["upgrades", "/upgrades"],
  ["chat", "https://orbit-chat.therealandyfromtoystory.workers.dev/"], ["suggest", "/suggestions"],
  ["notifications", "/notifications"], ["lyrics", "/lyrics"], ["admin", "/admin"]
];
const currentPages = {
  account: "account", admin: "admin", chat: "chat", community: "community", create: "desk", desk: "desk",
  library: "library", "lyrics-write": "lyrics", lyrics: "lyrics", "poll-write": "desk", profile: "profile",
  "quiz-write": "desk", read: "discover", story: "discover", suggestions: "suggest", upgrades: "upgrades", write: "desk"
};

class Element {
  constructor(tagName, attributes = {}) {
    this.tagName = tagName.toUpperCase();
    this.attributes = { ...attributes };
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.textContent = "";
    this.focusCount = 0;
    (attributes.style || "").split(";").forEach((declaration) => {
      const [name, value] = declaration.split(":");
      if (name && value) this.style[name.trim()] = value.trim();
    });
    Object.defineProperty(this, "hidden", { set() { throw new Error("The menu must use style.display, not hidden"); } });
  }
  get className() { return this.getAttribute("class") || ""; }
  set className(value) { this.setAttribute("class", value); }
  get id() { return this.getAttribute("id") || ""; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }
  appendChild(node) { node.parentNode = this; this.children.push(node); return node; }
  insertBefore(node, before) {
    const index = this.children.indexOf(before);
    if (index < 0) throw new Error("insertBefore reference must be a direct child");
    node.parentNode = this;
    this.children.splice(index, 0, node);
    return node;
  }
  removeChild(node) { this.children.splice(this.children.indexOf(node), 1); node.parentNode = null; }
  focus() { this.focusCount++; }
  querySelectorAll(selector) {
    const found = [];
    function visit(node) {
      node.children.forEach((child) => { if (matches(child, selector)) found.push(child); visit(child); });
    }
    visit(this);
    return found;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
function matches(node, selector) {
  const attribute = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
  if (attribute) return node.getAttribute(attribute[1]) !== null && (attribute[2] === undefined || node.getAttribute(attribute[1]) === attribute[2]);
  const tag = selector.match(/^([a-z]+)(?:\.([\w-]+))?$/);
  return !!tag && node.tagName.toLowerCase() === tag[1] && (!tag[2] || (" " + node.className + " ").includes(" " + tag[2] + " "));
}
function parseNav(html) {
  const match = html.match(/<nav\b[^>]*data-site-nav[^>]*>[\s\S]*?<\/nav>/);
  if (!match) throw new Error("Missing site nav");
  const root = new Element("root"), stack = [root];
  for (const token of match[0].match(/<[^>]+>|[^<]+/g)) {
    if (token.startsWith("</")) { stack.pop(); continue; }
    if (!token.startsWith("<")) { stack[stack.length - 1].textContent += token.trim(); continue; }
    const opening = token.match(/^<([a-z]+)\b([\s\S]*?)>$/i);
    const attributes = {};
    for (const attribute of opening[2].matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) attributes[attribute[1]] = attribute[2] || "";
    const node = new Element(opening[1], attributes);
    stack[stack.length - 1].appendChild(node);
    stack.push(node);
  }
  return { nav: root.children[0], markup: match[0], end: match.index + match[0].length };
}
function fixture(page = "index") {
  const { nav } = parseNav(read("../" + page + ".html"));
  const button = nav.querySelector("[data-nav-more]");
  const panel = nav.querySelector("[data-nav-more-panel]");
  const document = {
    readyState: "loading",
    querySelectorAll(selector) { return selector === "[data-site-nav]" ? [nav] : selector === "[data-site-nav] a" ? nav.querySelectorAll("a") : []; },
    querySelector(selector) { return selector === "[data-site-nav]" ? nav : nav.querySelector(selector); },
    createElement(tag) { return new Element(tag); }
  };
  return { nav, button, panel, document };
}
function initialize(value) {
  // No auth, network, DOM-ready handler, Promise, fetch, or native-details support exists in this VM.
  runInNewContext(menuSource, { document: value.document, Promise: undefined, fetch: undefined, XMLHttpRequest: undefined });
}
function legacyFunctions(value, pathname = "/") {
  const mark = legacySource.slice(legacySource.indexOf("  function markNav("), legacySource.indexOf("  /* Profile (cached per page)"));
  const lyrics = legacySource.slice(legacySource.indexOf("  function ensureLyricsNav("), legacySource.indexOf("  /* Announcements from the admin panel */"));
  const context = {
    document: value.document, window: { location: { pathname } },
    $: (selector) => value.document.querySelector(selector), $$: (selector) => value.document.querySelectorAll(selector)
  };
  runInNewContext(mark + lyrics + "\nthis.markNav = markNav; this.ensureLyricsNav = ensureLyricsNav;", context);
  return context;
}
function declarations(selector) {
  const values = {};
  postcss.parse(menuCss).walkRules((rule) => {
    if (rule.selectors.includes(selector)) rule.walkDecls((declaration) => { values[declaration.prop] = declaration.value; });
  });
  return values;
}

describe("Kobo menu fallback and exact navigation", () => {
  it.each(pages)("preserves destinations, current markers and accessible fallback on %s", (page) => {
    const html = read("../" + page + ".html");
    const { nav, markup, end } = parseNav(html);
    const button = nav.querySelector("[data-nav-more]"), panel = nav.querySelector("[data-nav-more-panel]");
    expect(nav.querySelectorAll("a").map((link) => [link.getAttribute("data-nav"), link.getAttribute("href")])).toEqual(destinations);
    expect(nav.children.slice(0, 4).map((link) => link.getAttribute("href"))).toEqual(destinations.slice(0, 4).map((entry) => entry[1]));
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(button.style.display).toBe("none");
    expect(button.getAttribute("aria-controls")).toBe("site-nav-more");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel.id).toBe("site-nav-more");
    expect(panel.style.display).not.toBe("none");
    expect(panel.getAttribute("hidden")).toBeNull();
    expect(button.parentNode).toBe(nav);
    expect(panel.parentNode).toBe(nav);
    expect(panel.querySelector("[data-nav-admin]").style.display).toBe("none");
    expect(panel.querySelector("[data-notification-link]").getAttribute("href")).toBe("/notifications");
    expect(markup).not.toMatch(/<\/?(?:details|summary)\b/);
    const current = nav.querySelectorAll("a.current");
    expect(current.map((link) => link.getAttribute("data-nav"))).toEqual(currentPages[page] ? [currentPages[page]] : []);
    current.forEach((link) => expect(link.getAttribute("aria-current")).toBe("page"));
    expect(button.className.includes("has-current")).toBe(current.length > 0 && current[0].parentNode === panel);
    expect(html.slice(end)).toMatch(new RegExp('^\\s*<script src="/kfics-menu\\.js\\?v=' + menuVersion + '"></script>'));
    expect((html.match(/src="\/kfics-menu\.js/g) || []).length).toBe(1);
    expect(html).toContain('/kfics-social-tools.css?v=' + socialVersion);
    expect(html).toContain('/kfics-notifications.js?v=' + notificationsVersion);
    if (html.includes("kfics-legacy.js")) {
      expect(html).toContain('/kfics-legacy.js?v=20261214-library-clear-v1');
      expect(html.indexOf("kfics-notifications.js")).toBeGreaterThan(html.indexOf("kfics-legacy.js"));
    }
  });
});

describe("standalone ES5 native-button menu", () => {
  it("parses as ES5 and has no modern/auth/network or hidden-attribute dependency", () => {
    expect(() => parse(menuSource, { ecmaVersion: 5 })).not.toThrow();
    expect(menuSource).not.toMatch(/\b(?:Promise|fetch|XMLHttpRequest|KFICS|hidden|classList|closest)\b/);
    expect(menuSource).not.toMatch(/DOMContentLoaded|readyState|setTimeout|setInterval/);
    expect(legacySource).not.toContain("wireMoreMenu");
  });
  it("starts closed immediately after the nav, then toggles in both directions without Promise or fetch", () => {
    const value = fixture();
    const links = value.nav.querySelectorAll("a");
    initialize(value);
    expect(value.button.style.display).toBe("inline-block");
    expect(value.panel.style.display).toBe("none");
    expect(value.button.getAttribute("aria-expanded")).toBe("false");
    expect(value.button.getAttribute("aria-controls")).toBe(value.panel.id);
    value.button.onclick();
    expect(value.panel.style.display).toBe("block");
    expect(value.button.getAttribute("aria-expanded")).toBe("true");
    value.button.onclick();
    expect(value.panel.style.display).toBe("none");
    expect(value.button.getAttribute("aria-expanded")).toBe("false");
    expect(value.nav.querySelectorAll("a")).toEqual(links);
    expect(value.panel.querySelector("[data-nav-admin]").style.display).toBe("none");
  });
  it.each([{ keyCode: 27 }, { which: 27 }, { key: "Escape" }])("closes on Escape from a secondary link and returns focus: %j", (keys) => {
    const value = fixture("profile");
    initialize(value);
    value.button.onclick();
    let prevented = false;
    value.nav.onkeydown({ ...keys, target: value.panel.children[0], preventDefault() { prevented = true; } });
    expect(value.panel.style.display).toBe("none");
    expect(value.button.getAttribute("aria-expanded")).toBe("false");
    expect(value.button.focusCount).toBe(1);
    expect(prevented).toBe(true);
  });
  it("does not close on other keys or intercept Escape while closed", () => {
    const value = fixture();
    initialize(value);
    value.nav.onkeydown({ keyCode: 27, preventDefault() { throw new Error("Closed menu must not intercept Escape"); } });
    value.button.onclick();
    value.nav.onkeydown({ keyCode: 13 });
    expect(value.panel.style.display).toBe("block");
    expect(value.button.focusCount).toBe(0);
  });
  it.each(["index", "library", "profile", "lyrics-write"])("retains primary/secondary current markers during initialization on %s", (page) => {
    const value = fixture(page);
    initialize(value);
    expect(value.button.className).toBe("nav-more-toggle" + (["profile", "lyrics-write"].includes(page) ? " has-current" : ""));
    expect(value.nav.querySelectorAll("a.current").map((link) => link.getAttribute("data-nav"))).toEqual(currentPages[page] ? [currentPages[page]] : []);
  });
  it("initializes each nav independently", () => {
    const first = fixture(), second = fixture("profile");
    runInNewContext(menuSource, { document: { querySelectorAll() { return [first.nav, second.nav]; } }, Promise: undefined, fetch: undefined });
    first.button.onclick();
    expect(first.panel.style.display).toBe("block");
    expect(second.panel.style.display).toBe("none");
    second.button.onclick();
    expect(second.panel.style.display).toBe("block");
    first.button.onclick();
    expect(second.panel.style.display).toBe("block");
  });
  it("leaves fallback untouched when a button or panel is missing", () => {
    const value = fixture();
    value.nav.removeChild(value.button);
    expect(() => initialize(value)).not.toThrow();
    expect(value.panel.style.display).not.toBe("none");
    const second = fixture();
    second.nav.removeChild(second.panel);
    expect(() => initialize(second)).not.toThrow();
    expect(second.button.style.display).toBe("none");
  });
});

describe("legacy current marking and missing Lyrics repair", () => {
  it("marks primary and sibling-panel links and clears stale More highlighting", () => {
    const value = fixture();
    initialize(value);
    const api = legacyFunctions(value);
    for (const name of ["library", "profile", "notifications", "lyrics", "discover", "home"]) {
      api.markNav(name);
      const current = value.nav.querySelectorAll("a.current");
      expect(current.map((link) => link.getAttribute("data-nav"))).toEqual(name === "home" ? [] : [name]);
      expect(value.button.className).toBe("nav-more-toggle" + (["profile", "notifications", "lyrics"].includes(name) ? " has-current" : ""));
      current.forEach((link) => expect(link.getAttribute("aria-current")).toBe("page"));
      value.nav.querySelectorAll("a").filter((link) => !current.includes(link)).forEach((link) => expect(link.getAttribute("aria-current")).toBeNull());
    }
  });
  it.each(["/lyrics", "/lyrics-write"])("inserts missing Lyrics into the panel, before Admin, and marks it on %s", (pathname) => {
    const value = fixture();
    value.panel.removeChild(value.panel.querySelector('[data-nav="lyrics"]'));
    const api = legacyFunctions(value, pathname);
    api.ensureLyricsNav();
    const lyrics = value.panel.querySelector('[data-nav="lyrics"]');
    expect(lyrics.parentNode).toBe(value.panel);
    expect(lyrics.href).toBe("/lyrics");
    expect(value.panel.children.indexOf(lyrics)).toBe(value.panel.children.indexOf(value.panel.querySelector("[data-nav-admin]")) - 1);
    expect(lyrics.className).toBe("current");
    expect(value.button.className).toBe("nav-more-toggle has-current");
    api.ensureLyricsNav();
    expect(value.panel.querySelectorAll('[data-nav="lyrics"]')).toHaveLength(1);
  });
  it("appends safely if Admin is nested instead of using a descendant as insertBefore reference", () => {
    const value = fixture();
    value.panel.removeChild(value.panel.querySelector('[data-nav="lyrics"]'));
    const admin = value.panel.querySelector("[data-nav-admin]");
    value.panel.removeChild(admin);
    const wrapper = value.panel.appendChild(new Element("div"));
    wrapper.appendChild(admin);
    expect(() => legacyFunctions(value).ensureLyricsNav()).not.toThrow();
    expect(value.panel.querySelector('[data-nav="lyrics"]').parentNode).toBe(value.panel);
  });
});

describe("normal-flow menu CSS and single-box logo", () => {
  it("keeps secondary links visible without JavaScript and uses no overlay or modern layout", () => {
    expect(menuCss).not.toBe("");
    expect(declarations(".site-nav > .nav-more-panel").display).toBe("block");
    expect(menuCss).not.toMatch(/display\s*:\s*(?:none|flex|grid)|position\s*:\s*(?:fixed|absolute)|z-index\s*:/);
    expect(menuCss).not.toMatch(/var\(|--[a-z]|:hover|animation\s*:|transition\s*:|transform\s*:|@media|\b(?:details|summary)\b/);
    expect(menuCss).not.toMatch(/rgba?\(|hsla?\(|transparent|#[\da-f]{8}\b/i);
  });
  it("provides at least 44px tap targets for all links and the More button at every width", () => {
    for (const selector of [".site-nav > a", ".site-nav > .nav-more-toggle", ".site-nav .nav-more-panel a"]) {
      const properties = declarations(selector);
      expect(parseInt(properties["min-height"], 10)).toBeGreaterThanOrEqual(44);
      expect(parseInt(properties["min-width"], 10)).toBeGreaterThanOrEqual(44);
      expect(properties.display).toBe(selector.includes("panel") ? "block" : "inline-block");
    }
    expect(declarations(".site-nav .nav-more-toggle:focus").outline).toContain("solid");
  });
  it("renders every existing brand as just K-fics with no icon or period", () => {
    const files = readdirSync(new URL("../", import.meta.url)).filter((file) => file.endsWith(".html"));
    let count = 0;
    for (const file of files) {
      const html = read("../" + file);
      for (const brand of html.matchAll(/<a\b[^>]*class="[^"]*\bbrand\b[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
        expect(brand[1], file).toBe("K-fics");
        expect(brand[0], file).toContain('href="/"');
        count++;
      }
    }
    expect(count).toBeGreaterThanOrEqual(21);
    const properties = declarations(".static-page .topbar a.brand");
    expect(properties).toMatchObject({ display: "inline-block", background: "#000", color: "#fff", "text-align": "center", "border-radius": "8px" });
  });
});
