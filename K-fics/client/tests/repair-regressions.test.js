import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { onRequestPost as helperRequest } from "../../functions/api/overwrite-helper.js";
import { onRequestPost as cubeDashRequest } from "../../functions/api/cubedash-link.js";

describe("exact XP labels", () => {
  const window = {};
  runInNewContext(readFileSync(new URL("../public/kfics-xp-utils.js", import.meta.url), "utf8"), { window });

  it.each([["0", "1"], ["99", "1"], ["100", "2"], ["5000000", "50001"], ["9007199254740993", "90071992547410"], ["9223372036854775807", "92233720368547759"]])(
    "calculates the level for %s XP without floating-point rounding", (xp, expected) => {
      expect(window.KficsXpUtils.level(xp)).toBe(expected);
    }
  );
  it("normalizes decimal XP display without converting to Number", () => {
    expect(window.KficsXpUtils.decimal("0009007199254740993")).toBe("9007199254740993");
    expect(window.KficsXpUtils.decimal("not-xp")).toBe("0");
  });
});

describe("Kobo upgrade page compatibility", () => {
  it("confirms and cancels purchases without native confirm, Promise, or fetch", () => {
    function node() {
      const value = { children: [], textContent: "", disabled: false, style: {}, attributes: {}, setAttribute(key, attributeValue) { this.attributes[key] = attributeValue; }, appendChild(child) { this.children.push(child); return child; }, removeChild(child) { this.children.splice(this.children.indexOf(child), 1); } };
      Object.defineProperty(value, "firstChild", { get() { return this.children[0] || null; } });
      return value;
    }
    const status = node(), balance = node(), list = node(), root = { querySelector(selector) { return selector === "[data-upgrades-status]" ? status : selector === "[data-upgrades-xp]" ? balance : list; } };
    const calls = [], upgradeData = { xp: "9007199254740993", upgrades: [{ key: "font_colors", name: "Font colors", description: "Safe colors", price: 50, owned: false }] };
    const window = {
      KFICS: { request(path, method, args, extra, done) { calls.push(path); done(null, path.endsWith("kfics_get_upgrades") ? upgradeData : { xp: "9007199254740943" }); } },
      fetch() { throw new Error("fetch must not be used by Kobo upgrade page"); },
      confirm() { throw new Error("native confirm is unavailable on Kobo"); }, dispatchEvent() {}
    };
    const document = { querySelector() { return root; }, createElement() { return node(); } };
    const source = readFileSync(new URL("../public/kfics-upgrades.js", import.meta.url), "utf8");
    runInNewContext(source, { window, document, Promise: undefined });
    expect(balance.textContent).toBe("9,007,199,254,740,993");
    const purchaseButton = list.children[0].children[3];
    expect(purchaseButton.disabled).toBe(false);
    purchaseButton.onclick();
    let confirmation = list.children[0].children[4];
    expect(confirmation.children[0].textContent).toContain("This purchase cannot be undone");
    expect(confirmation.attributes.role).toBe("group");
    expect(calls).toEqual(["/rest/v1/rpc/kfics_get_upgrades"]);
    confirmation.children[2].onclick();
    expect(purchaseButton.disabled).toBe(false);
    expect(status.textContent).toBe("Purchase cancelled.");

    purchaseButton.onclick();
    confirmation = list.children[0].children[4];
    confirmation.children[1].onclick();
    expect(calls).toEqual(["/rest/v1/rpc/kfics_get_upgrades", "/rest/v1/rpc/kfics_purchase_upgrade", "/rest/v1/rpc/kfics_get_upgrades"]);
    expect(status.textContent).toContain("Font colors unlocked");
  });

  it("cache-busts the Kobo-safe confirmation client", () => {
    const html = readFileSync(new URL("../upgrades.html", import.meta.url), "utf8");
    expect(html).toContain("kfics-upgrades.js?v=20261212-inline-confirm-v1");
    expect(html).not.toContain("kfics-upgrades.js?v=20261212-kobo-xhr-v1");
  });
});

const origin = "https://k-fiction.pages.dev";
const targetId = "22222222-2222-4222-8222-222222222222";

describe("K-fics helper XP amount parsing", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async (url) => {
      const value = String(url);
      if (value.endsWith("/auth/v1/user")) return Response.json({ id: "11111111-1111-4111-8111-111111111111" });
      if (value.endsWith("/rest/v1/rpc/kfics_overwrite_status")) return Response.json([{ can_open_editor: true }]);
      if (value.endsWith("/rest/v1/rpc/kfics_overwrite_search_xp_profiles")) {
        return Response.json([{ id: targetId, username: "mapleleaf", display_name: "Mapleleaf", is_creator: false }]);
      }
      throw new Error("Unexpected external request in helper test: " + value);
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  async function askForXp(amount) {
    const env = {
      VITE_SUPABASE_URL: "https://stub.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "stub-key",
      AI: {
        run: async () => ({ response: JSON.stringify({
          kind: "xp_adjust", title: "XP preview", summary: "", steps: [], target_username: "mapleleaf",
          xp_delta: amount, code: "", page_title: "", page_slug: "", page_content: "", actions: [], warning: ""
        }) })
      }
    };
    const request = new Request(origin + "/api/overwrite-helper", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", Authorization: "Bearer mocked-token" },
      body: JSON.stringify({ request: "Give Mapleleaf " + amount + " XP" })
    });
    const response = await helperRequest({ request, env });
    return { status: response.status, body: await response.json() };
  }

  it.each([["5 million XP", "5000000"], ["2.5k", "2500"], ["1,500 XP", "1500"]])(
    "normalizes %s to an exact integer amount", async (amount, expected) => {
      const result = await askForXp(amount);
      expect(result.status).toBe(200);
      expect(result.body.code).toContain('"p_delta": "' + expected + '"');
    }
  );

  it("rejects an amount that cannot be represented as whole XP", async () => {
    const result = await askForXp("1.5");
    expect(result.status).toBe(422);
    expect(result.body.error).toContain("exact whole-number XP change");
  });
});

describe("Cube Dash account link proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function post(body) {
    const request = new Request(origin + "/api/cubedash-link", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const response = await cubeDashRequest({ request });
    return { status: response.status, body: await response.json() };
  }

  it("rejects display names beyond Cube Dash's 24-character limit", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const result = await post({ action: "link", display_name: "x".repeat(25), password: "mock-password" });
    expect(result.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("forwards valid login details and detects a matching group ping", async () => {
    const upstream = vi.fn(async (url, options) => {
      if (String(url).endsWith("cd_chat_since")) {
        return Response.json([{ message_id: "mock-1", created_at: "2026-12-12T15:35:00Z", payload: { text: "hello @testplayer" } }]);
      }
      return Response.json([{ ok: true, created: false, session_token: "mock-session", display_name: "TestPlayer" }]);
    });
    vi.stubGlobal("fetch", upstream);

    const linked = await post({ action: "link", display_name: "TestPlayer", password: "mock-password" });
    expect(linked.status).toBe(200);
    expect(linked.body.session_token).toBe("mock-session");
    expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({ p_display_name: "TestPlayer", p_password: "mock-password" });

    const polled = await post({
      action: "poll", display_name: "TestPlayer", session_token: "mock-session", after: "2026-12-12T15:00:00Z"
    });
    expect(polled.status).toBe(200);
    expect(polled.body.notifications).toHaveLength(1);
    expect(polled.body.notifications[0].text).toBe("hello @testplayer");
  });

  it("matches CubeDash autocomplete mentions when a display name contains spaces", async () => {
    const upstream = vi.fn(async () => Response.json([
      { message_id: "mock-spaced", created_at: "2026-12-12T15:35:00Z", payload: { text: "Hey @Test Player, check this!", name: "Sender" } }
    ]));
    vi.stubGlobal("fetch", upstream);

    const result = await post({
      action: "poll", display_name: "Test Player", session_token: "mock-session", after: "2026-12-12T15:00:00Z"
    });

    expect(result.status).toBe(200);
    expect(result.body.notifications).toHaveLength(1);
    expect(result.body.notifications[0].text).toBe("Hey @Test Player, check this!");
  });

  it("proxies CubeDash image searches and only returns public HTTPS image URLs", async () => {
    let imageUrl = "https://i.pinimg.com/originals/example.jpg";
    const upstream = vi.fn(async (url, options) => {
      expect(String(url)).toBe("https://cubedahs.pages.dev/api/imgsearch");
      expect(JSON.parse(options.body)).toEqual({ p_session_token: "mock-session", q: "X-Tale" });
      return Response.json({ ok: true, url: imageUrl, title: "X-Tale artwork" });
    });
    vi.stubGlobal("fetch", upstream);

    const result = await post({ action: "image_search", session_token: "mock-session", q: "X-Tale" });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, url: imageUrl, title: "X-Tale artwork" });

    imageUrl = "javascript:alert(1)";
    const unsafe = await post({ action: "image_search", session_token: "mock-session", q: "X-Tale" });
    expect(unsafe.status).toBe(200);
    expect(unsafe.body.ok).toBe(false);
    expect(unsafe.body.message).toContain("No image found");
  });

  it("keeps the original password when forwarding a legacy bcrypt verifier", async () => {
    const legacyHash = "$2b$12$" + ".".repeat(53);
    const upstream = vi.fn(async () => Response.json([{ ok: true, session_token: "mock-session", display_name: "TestPlayer" }]));
    vi.stubGlobal("fetch", upstream);

    const result = await post({ action: "link", display_name: "TestPlayer", password: "12345678", legacy_hash: legacyHash });

    expect(result.status).toBe(200);
    expect(JSON.parse(upstream.mock.calls[0][1].body)).toEqual({
      p_display_name: "TestPlayer", p_password: "12345678", p_legacy_hash: legacyHash
    });
  });
});

describe("Cube Dash Kobo compatibility", () => {
  it("uses XMLHttpRequest and polls while its page is hidden", () => {
    const source = readFileSync(new URL("../public/kfics-cubedash.js", import.meta.url), "utf8");
    const nodes = {};
    function element() {
      return {
        value: "", textContent: "", disabled: false, hidden: false, style: {}, attributes: {},
        setAttribute(key, value) { this.attributes[key] = value; },
        getAttribute(key) { return this.attributes[key] || null; },
        appendChild() {},
        addEventListener() {}
      };
    }
    nodes["[data-cubedash-form]"] = element();
    nodes["[data-cubedash-unlink]"] = element();
    nodes["[data-cubedash-status]"] = element();
    nodes["[data-cubedash-link-button]"] = element();
    nodes["[data-cubedash-name]"] = element();
    nodes["[data-cubedash-password]"] = element();
    nodes["[data-cubedash-name]"].value = "TestPlayer";
    nodes["[data-cubedash-password]"].value = "mock-password";
    const saved = {};
    const sent = [];
    const requests = [];
    let linkAttempts = 0;
    let failPoll = false;
    const document = {
      readyState: "complete", visibilityState: "hidden", body: { contains() { return false; }, appendChild() {} }, head: { appendChild() {} },
      querySelector(selector) { return nodes[selector] || null; },
      createElement() { return element(); },
      addEventListener() {}
    };
    function XMLHttpRequestMock() { requests.push(this); }
    XMLHttpRequestMock.prototype.open = function (method, url) { this.method = method; this.url = url; };
    XMLHttpRequestMock.prototype.setRequestHeader = function (key, value) { this.header = [key, value]; };
    XMLHttpRequestMock.prototype.send = function (body) {
      const payload = JSON.parse(body);
      sent.push({ method: this.method, url: this.url, header: this.header, payload });
      if (payload.action === "poll" && failPoll) {
        this.status = 502;
        this.responseText = JSON.stringify({ error: "Could not check Cube Dash pings." });
      } else {
        this.status = 200;
        this.responseText = JSON.stringify(payload.action === "link"
          ? (linkAttempts++ === 0
            ? { needs_bcrypt: true, salt: "$2b$12$abcdefghijklmnopqrstuv" }
            : { session_token: "mock-session", display_name: "TestPlayer", linked_at: "2026-12-12T15:00:00.000Z" })
          : payload.action === "image_search"
            ? { ok: true, url: payload.q === "X-Tale" ? "https://i.pinimg.com/originals/test.jpg" : "https://i.pinimg.com/originals/" + encodeURIComponent(payload.q) + ".jpg", title: "CubeDash result" }
            : { notifications: [], after: payload.after });
      }
      this.readyState = 4;
      this.onreadystatechange();
    };
    const window = {
      KFICS: { getSession() { return { user: { id: "mock-user" } }; } },
      dcodeIO: { bcrypt: { hash(password, salt, callback) { callback(null, "$2b$12$" + ".".repeat(53)); } } },
      setInterval() {}, setTimeout() { return 1; }, clearTimeout() {}
    };
    runInNewContext(source, {
      window, document, XMLHttpRequest: XMLHttpRequestMock, Promise: undefined, fetch: undefined,
      localStorage: { getItem(key) { return saved[key] || null; }, setItem(key, value) { saved[key] = value; }, removeItem(key) { delete saved[key]; } },
      JSON, Date, Error
    });
    nodes["[data-cubedash-link-button]"].onclick();
    expect(sent[0].url).toBe("/api/cubedash-link");
    expect(sent[0].payload).toEqual({ action: "link", display_name: "TestPlayer", password: "mock-password" });
    expect(sent[1].payload).toEqual({ action: "link", display_name: "TestPlayer", password: "mock-password", legacy_hash: "$2b$12$" + ".".repeat(53) });
    expect(nodes["[data-cubedash-status]"].textContent).toContain("Linked as TestPlayer");
    expect(nodes["[data-cubedash-password]"].value).toBe("");
    expect(nodes["[data-cubedash-form]"].style.display).toBe("none");
    expect(JSON.parse(saved["kfics-cubedash-link-v1:mock-user"]).session_token).toBe("mock-session");
    expect(sent.some((request) => request.payload.action === "poll")).toBe(true);
    failPoll = true;
    window.KficsCubeDash.poll();
    expect(nodes["[data-cubedash-status]"].textContent).toContain("Could not check Cube Dash pings");
    expect(requests.length).toBe(4);
    requests.forEach((request) => expect(request.timeout).toBe(25000));
    let imageResult = null;
    window.KficsCubeDash.imageSearch("X-Tale", function (result) { imageResult = result; }, function (error) { throw error; });
    expect(sent[4].payload).toEqual({ action: "image_search", session_token: "mock-session", q: "X-Tale" });
    expect(imageResult.url).toBe("https://i.pinimg.com/originals/test.jpg");
    expect(requests.length).toBe(5);
    let imageResults = null;
    window.KficsCubeDash.imageSearchMany("X-Tale", function (result) { imageResults = result; }, function (error) { throw error; });
    expect(sent.slice(5).map((request) => request.payload.q)).toEqual(["X-Tale", "X-Tale fanart", "X-Tale artwork"]);
    expect(imageResults.results).toHaveLength(3);
    expect(new Set(imageResults.results.map((result) => result.url)).size).toBe(3);
    expect(requests.length).toBe(8);
    expect(source).not.toMatch(/\bfetch\b|\bPromise\b/);
  });

  it("cache-busts the XMLHttpRequest-compatible client on every CubeDash page", () => {
    const htmlFiles = readdirSync(new URL("../", import.meta.url)).filter((file) => file.endsWith(".html"));
    const pages = htmlFiles.filter((file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").includes("kfics-cubedash.js"));
    expect(pages.length).toBeGreaterThan(0);
    pages.forEach((file) => expect(readFileSync(new URL("../" + file, import.meta.url), "utf8"), file).toContain("kfics-cubedash.js?v=20261212-cubedash-multi-result-v1"));
  });
});

describe("RESET and Kobo draft save regressions", () => {
  const legacy = readFileSync(new URL("../public/kfics-legacy.js", import.meta.url), "utf8");
  const social = readFileSync(new URL("../public/kfics-social.js", import.meta.url), "utf8");
  const schema = readFileSync(new URL("../../supabase/schema.sql", import.meta.url), "utf8");
  const account = readFileSync(new URL("../account.html", import.meta.url), "utf8");
  const visual = readFileSync(new URL("../public/kfics-overwrite-visual.js", import.meta.url), "utf8");
  const upgradeSql = readFileSync(new URL("../../supabase/upgrades_shop.sql", import.meta.url), "utf8");
  const clockSql = readFileSync(new URL("../../supabase/20261212035200_kfics_clock_upgrade.sql", import.meta.url), "utf8");
  const resetSql = readFileSync(new URL("../../supabase/overwrite_reset_tiers.sql", import.meta.url), "utf8");
  const repairSql = readFileSync(new URL("../../supabase/20261212032843_kfics_overwrite_xp_reversal_constraint.sql", import.meta.url), "utf8");
  const profileGrantSql = readFileSync(new URL("../../supabase/20261212034500_profiles_self_service_update_grants.sql", import.meta.url), "utf8");
  const version = "20261212-reset-draft-v1";
  const legacyVersion = "20261214-library-clear-v1";

  it("uses linked CubeDash search for cover images rather than the narrow Wikimedia-only query", () => {
    expect(legacy).toContain("window.KficsCubeDash.imageSearchMany(term, function (data)");
    expect(legacy).toContain("distinct result");
    expect(legacy).not.toContain("commons.wikimedia.org/w/api.php");
    expect(legacy).toContain("Check the original source and usage rights before publishing");
  });

  it("lets authors delete their own books from the Desk after an explicit confirmation", () => {
    expect(legacy).toContain('data-delete-book="');
    expect(legacy).toContain("data-delete-confirmed");
    expect(legacy).toContain('"DELETE", null, { Prefer: "return=representation" }');
    expect(legacy).toContain('&author_id=eq." + encodeURIComponent(session.user.id)');
    expect(schema).toContain('create policy "Authors delete their own stories"');
    expect(schema).toContain('for delete to authenticated using (author_id = (select auth.uid()))');
  });

  it("requires the current RESET visual API instead of reusing an outdated loaded script", () => {
    expect(legacy).toContain('var visualVersion = "' + version + '"');
    expect(legacy).toContain("window.KficsOverwriteVisual.version === visualVersion");
    expect(legacy).toContain('window.KficsOverwriteVisual.version !== visualVersion');
    expect(visual).toContain('version: "' + version + '"');
    expect(legacy).toMatch(/if \(access\.is_overwriter === true \|\| access\.is_creator === true\) \{\s*if \(!resetButton\)/);
    expect(legacy).toContain("window.KficsOverwriteVisual.resetAll(access.is_overwriter === true)");
  });

  it("adds the Local clock as a 25-XP upgrade without dropping existing catalog entries", () => {
    expect(upgradeSql).toContain("'clock'");
    expect(clockSql).toContain("'orbitchat_dropdown','reader_themes','reader_spacing','name_colors','clock'");
    expect(clockSql).toContain("('clock',25,'Local clock')");
  });

  it("does not mark Profile as the current page on the Account sign-in page", () => {
    expect(account).not.toContain('data-nav="profile" class="current" aria-current="page"');
  });

  it("routes Kobo form validation through the save handler and locks saves while chapters load", () => {
    expect(legacy).toContain('form.setAttribute("novalidate", "novalidate")');
    expect(legacy).toContain('saveButton.textContent = "Loading story…"');
    expect(legacy).toContain('if (loadingStory) { publishAfterSave = false; notice("Your saved chapters are still loading. Wait a moment, then save again."');
  });

  it("ignores chapter responses that arrive after the selected story changes", () => {
    expect(legacy).toContain("var chapterLoadToken = storyLoadToken;");
    expect(legacy).toContain("if (chapterLoadToken !== storyLoadToken || String(id) !== String(storyId)) return;");
  });

  it("renders shared-draft chapters from the authorized list RPC response", () => {
    expect(social).toContain("Array.isArray(story.chapters) ? story.chapters : []");
    expect(social).not.toContain("social_get_shared_draft_chapters");
  });

  it("restores only safe self-service profile fields, never role or XP columns", () => {
    expect(profileGrantSql).toContain("grant update (display_name, bio, username, avatar_path, avatar_emoji, avatar_design, avatar_animation)");
    expect(profileGrantSql).toContain("revoke all privileges on table public.profiles from anon, authenticated");
    expect(profileGrantSql).not.toMatch(/grant update[^;]*(is_admin|is_owner|is_creator|xp)/i);
  });

  it("uses the cache-busted legacy client on every HTML page that loads it", () => {
    const htmlFiles = readdirSync(new URL("../", import.meta.url)).filter((file) => file.endsWith(".html"));
    const legacyPages = htmlFiles.filter((file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").includes("kfics-legacy.js"));
    expect(legacyPages.length).toBeGreaterThan(0);
    legacyPages.forEach((file) => {
      expect(readFileSync(new URL("../" + file, import.meta.url), "utf8"), file).toContain("kfics-legacy.js?v=" + legacyVersion);
    });
  });

  it("keeps RESET reversal and XP upgrade event types in every ledger constraint definition", () => {
    [upgradeSql, resetSql, repairSql].forEach((sql) => {
      expect(sql).toContain("overwrite_adjust_reversal");
      expect(sql).toContain("admin_adjust");
      expect(sql).toContain("xp_purchase");
    });
  });
});

describe("purchased local clock", () => {
  it("checks the clock unlock before mounting and schedules another update every minute", () => {
    const source = readFileSync(new URL("../public/kfics-clock.js", import.meta.url), "utf8");
    const timers = [], mounted = [], calls = [];
    const document = {
      body: { appendChild(node) { mounted.push(node); } },
      createElement(tag) { return { tag, children: [], setAttribute(key, value) { this[key] = value; }, appendChild(node) { this.children.push(node); } }; }
    };
    const window = {
      KFICS: { request(path, method, body, extra, done) { calls.push([path, method, body]); done(null, true); } },
      setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; }
    };
    runInNewContext(source, { window, document, Date, Intl });
    expect(calls).toEqual([["/rest/v1/rpc/kfics_has_upgrade", "POST", { p_upgrade_key: "clock" }]]);
    expect(mounted).toHaveLength(1);
    expect(mounted[0].id).toBe("kfics-local-clock");
    expect(mounted[0].children[1].textContent).toBeTruthy();
    expect(timers).toHaveLength(1);
    expect(timers[0].delay).toBe(60000);
    timers[0].callback();
    expect(timers).toHaveLength(2);
    expect(timers[1].delay).toBe(60000);
  });
});

describe("Kobo image upload compatibility", () => {
  it("infers a supported MIME type from the filename when the picker omits it", async () => {
    const requests = [];
    const window = {
      __KFICS_CONFIG__: { url: "https://example.supabase.co", key: "public-key" },
      localStorage: { getItem() { return JSON.stringify({ access_token: "token", user: { id: "user-1" } }); } },
      Math,
      fetch(url, options) { requests.push([url, options]); return Promise.resolve({ ok: true, text: () => Promise.resolve("") }); }
    };
    const source = readFileSync(new URL("../public/kfics-book-tools.js", import.meta.url), "utf8");
    runInNewContext(source, { window, document: {}, Promise, Math });
    await window.KficsBookTools.uploadImage({ name: "my-avatar.JPG", type: "", size: 12 }, "avatars");
    expect(requests).toHaveLength(1);
    expect(requests[0][0]).toMatch(/\/user-1\/avatars\/[^/]+\.jpg$/);
    expect(requests[0][1].headers["Content-Type"]).toBe("image/jpeg");
  });
});

describe("lyrics read counts", () => {
  it("keeps read tracking on the existing safe RPC path and displays real counts", () => {
    const lyrics = readFileSync(new URL("../../supabase/20261213030000_lyrics_read_counts.sql", import.meta.url), "utf8");
    const client = readFileSync(new URL("../public/kfics-lyrics.js", import.meta.url), "utf8");
    expect(lyrics).toContain("create table if not exists public.lyrics_read_receipts");
    expect(lyrics).toContain("primary key (lyrics_id, reader_key)");
    expect(lyrics).toContain("kfics_record_lyrics_read");
    expect(client).toContain("read_count");
    expect(client).toContain("/rest/v1/rpc/kfics_record_lyrics_read");
    expect(client).toContain("data-read-recorded");
  });
});
