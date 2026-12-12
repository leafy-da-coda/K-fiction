import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../public/kfics-notifications.js", import.meta.url), "utf8");
function element() {
  return {
    textContent: "", className: "", style: {}, children: [], attributes: {}, disabled: false,
    appendChild(child) { this.children.push(child); return child; },
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); },
    insertBefore(child) { this.children.unshift(child); },
    setAttribute(key, value) { this.attributes[key] = String(value); },
    getAttribute(key) { return this.attributes[key] || null; },
    querySelector() { return null; },
    get firstChild() { return this.children[0] || null; }
  };
}
function setup(signedIn = true, handler) {
  const selectors = {};
  ["list", "status", "more", "refresh", "mark-all", "count"].forEach((name) => selectors["[data-notifications-" + name + "]"] = element());
  const page = element(); page.querySelector = (selector) => selectors[selector];
  const link = element(), stat = element(); stat.setAttribute("data-book-stat-id", "46");
  const document = { querySelector(selector) { return selector === "[data-notifications-page]" ? page : null; }, querySelectorAll(selector) { return selector === "[data-book-stat-id]" ? [stat] : selector === "[data-notification-link]" ? [link] : []; }, createElement: element };
  const calls = [], window = { KFICS: { getSession() { return signedIn ? { user: { id: "test" } } : null; }, request(path, method, args, extra, done) { calls.push({ path, args }); handler(path, args, done); } } };
  runInNewContext(source, { window, document, Promise: undefined, fetch: undefined, Date, Number, String, isNaN, encodeURIComponent });
  return { window, selectors, calls, link, stat };
}
const notification = { id: 1, story_id: 46, comment_id: 3, kind: "comment", created_at: "2026-12-12T05:00:00Z", read_at: null, actor_name: "<script>not markup</script>", story_title: "Book", body: "<img src=x>" };

describe("Kobo notifications and real statistics", () => {
  it("renders safe text and only server-returned counts without fetch or Promise", () => {
    const result = setup(true, (path, args, done) => done(null, path.endsWith("kfics_list_notifications") ? [{ ...notification }] : path.endsWith("kfics_story_stats") ? [{ story_id: 46, read_count: "7", comment_count: "4" }] : "1"));
    expect(result.link.textContent).toBe("Notifications (1)");
    expect(result.stat.textContent).toBe("7 reads · 4 comments");
    const article = result.selectors["[data-notifications-list]"].children[0];
    expect(article.children[0].textContent).toContain("<script>not markup</script>");
    expect(article.children[2].textContent).toBe("<img src=x>");
    expect(article.children[4].children[0].href).toBe("/story?id=46#comment-3");
  });
  it("keeps notification content and leaves it unread if mark-read fails", () => {
    const result = setup(true, (path, args, done) => path.endsWith("kfics_mark_notifications_read") ? done(new Error("offline")) : done(null, path.endsWith("kfics_list_notifications") ? [{ ...notification }] : path.endsWith("kfics_story_stats") ? [] : "1"));
    const article = result.selectors["[data-notifications-list]"].children[0], button = article.children[4].children[1];
    button.onclick();
    expect(button.disabled).toBe(false);
    expect(article.className).toContain("unread");
    expect(result.selectors["[data-notifications-status]"].textContent).toBe("offline");
  });
  it("marks all notifications server-side, not only loaded rows", () => {
    const result = setup(true, (path, args, done) => done(null, path.endsWith("kfics_list_notifications") ? [{ ...notification }] : path.endsWith("kfics_story_stats") ? [] : "1"));
    result.selectors["[data-notifications-mark-all]"].onclick();
    expect(result.calls.find((call) => call.path.endsWith("kfics_mark_notifications_read")).args.p_ids).toBe(null);
    expect(result.selectors["[data-notifications-status]"].textContent).toBe("All notifications marked read.");
  });
  it("shows sign-in rather than private notification requests to guests", () => {
    const result = setup(false, (path, args, done) => done(null, []));
    expect(result.calls.every((call) => call.path.endsWith("kfics_story_stats"))).toBe(true);
    expect(result.selectors["[data-notifications-list]"].children[0].href).toBe("/account");
  });
  it("never turns failures or inaccessible books into fabricated zero counts", () => {
    const result = setup(true, (path, args, done) => path.endsWith("kfics_story_stats") ? done(new Error("offline")) : done(null, path.endsWith("kfics_list_notifications") ? [] : "0"));
    expect(result.stat.textContent).toBe("Counts unavailable");
    expect(source).not.toMatch(/\bfetch\s*\(|\bPromise\b|=>|\b(?:const|let)\s/);
  });
});
