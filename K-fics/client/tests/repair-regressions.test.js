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
  it("loads and purchases with callback RPC when Promise and fetch are unavailable", () => {
    function node() {
      const value = { children: [], textContent: "", disabled: false, appendChild(child) { this.children.push(child); return child; }, removeChild(child) { this.children.splice(this.children.indexOf(child), 1); } };
      Object.defineProperty(value, "firstChild", { get() { return this.children[0] || null; } });
      return value;
    }
    const status = node(), balance = node(), list = node(), root = { querySelector(selector) { return selector === "[data-upgrades-status]" ? status : selector === "[data-upgrades-xp]" ? balance : list; } };
    const calls = [], upgradeData = { xp: "9007199254740993", upgrades: [{ key: "font_colors", name: "Font colors", description: "Safe colors", price: 50, owned: false }] };
    const window = {
      KFICS: { request(path, method, args, extra, done) { calls.push(path); done(null, path.endsWith("kfics_get_upgrades") ? upgradeData : { xp: "9007199254740943" }); } },
      fetch() { throw new Error("fetch must not be used by Kobo upgrade page"); },
      confirm() { return true; }, dispatchEvent() {}
    };
    const document = { querySelector() { return root; }, createElement() { return node(); } };
    const source = readFileSync(new URL("../public/kfics-upgrades.js", import.meta.url), "utf8");
    runInNewContext(source, { window, document, Promise: undefined });
    expect(balance.textContent).toBe("9,007,199,254,740,993");
    const purchaseButton = list.children[0].children[3];
    expect(purchaseButton.disabled).toBe(false);
    purchaseButton.onclick();
    expect(calls).toEqual(["/rest/v1/rpc/kfics_get_upgrades", "/rest/v1/rpc/kfics_purchase_upgrade", "/rest/v1/rpc/kfics_get_upgrades"]);
    expect(status.textContent).toContain("Font colors unlocked");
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
});

describe("RESET and Kobo draft save regressions", () => {
  const legacy = readFileSync(new URL("../public/kfics-legacy.js", import.meta.url), "utf8");
  const visual = readFileSync(new URL("../public/kfics-overwrite-visual.js", import.meta.url), "utf8");
  const upgradeSql = readFileSync(new URL("../../supabase/upgrades_shop.sql", import.meta.url), "utf8");
  const resetSql = readFileSync(new URL("../../supabase/overwrite_reset_tiers.sql", import.meta.url), "utf8");
  const repairSql = readFileSync(new URL("../../supabase/20261212032843_kfics_overwrite_xp_reversal_constraint.sql", import.meta.url), "utf8");
  const version = "20261212-reset-draft-v1";

  it("requires the current RESET visual API instead of reusing an outdated loaded script", () => {
    expect(legacy).toContain('var visualVersion = "' + version + '"');
    expect(legacy).toContain("window.KficsOverwriteVisual.version === visualVersion");
    expect(legacy).toContain('window.KficsOverwriteVisual.version !== visualVersion');
    expect(visual).toContain('version: "' + version + '"');
    expect(legacy).toContain("access.is_overwriter === true || access.is_creator === true");
  });

  it("routes Kobo form validation through the save handler and locks saves while chapters load", () => {
    expect(legacy).toContain('form.setAttribute("novalidate", "novalidate")');
    expect(legacy).toContain('saveButton.textContent = "Loading story…"');
    expect(legacy).toContain('if (loadingStory) { publishAfterSave = false; notice("Your saved chapters are still loading. Wait a moment, then save again."');
  });

  it("uses the cache-busted legacy client on every HTML page that loads it", () => {
    const htmlFiles = readdirSync(new URL("../", import.meta.url)).filter((file) => file.endsWith(".html"));
    const legacyPages = htmlFiles.filter((file) => readFileSync(new URL("../" + file, import.meta.url), "utf8").includes("kfics-legacy.js"));
    expect(legacyPages.length).toBeGreaterThan(0);
    legacyPages.forEach((file) => {
      expect(readFileSync(new URL("../" + file, import.meta.url), "utf8"), file).toContain("kfics-legacy.js?v=" + version);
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
