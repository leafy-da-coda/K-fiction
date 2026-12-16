import { jsxLocPlugin } from "@builder.io/vite-plugin-jsx-loc";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";

// =============================================================================
// Manus Debug Collector - Vite Plugin
// Writes browser logs directly to files, trimmed when exceeding size limit
// =============================================================================

const PROJECT_ROOT = import.meta.dirname;
const LOG_DIR = path.join(PROJECT_ROOT, ".manus-logs");
const MAX_LOG_SIZE_BYTES = 1 * 1024 * 1024; // 1MB per log file
const TRIM_TARGET_BYTES = Math.floor(MAX_LOG_SIZE_BYTES * 0.6); // Trim to 60% to avoid constant re-trimming
const MAX_DEBUG_PAYLOAD_BYTES = 256 * 1024;

type LogSource = "browserConsole" | "networkRequests" | "sessionReplay";

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function trimLogFile(logPath: string, maxSize: number) {
  try {
    if (!fs.existsSync(logPath) || fs.statSync(logPath).size <= maxSize) {
      return;
    }

    const lines = fs.readFileSync(logPath, "utf-8").split("\n");
    const keptLines: string[] = [];
    let keptBytes = 0;

    // Keep newest lines (from end) that fit within 60% of maxSize
    const targetSize = TRIM_TARGET_BYTES;
    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(`${lines[i]}\n`, "utf-8");
      if (keptBytes + lineBytes > targetSize) break;
      keptLines.unshift(lines[i]);
      keptBytes += lineBytes;
    }

    fs.writeFileSync(logPath, keptLines.join("\n"), "utf-8");
  } catch {
    /* ignore trim errors */
  }
}

function writeToLogFile(source: LogSource, entries: unknown[]) {
  if (entries.length === 0) return;

  ensureLogDir();
  const logPath = path.join(LOG_DIR, `${source}.log`);

  // Format entries with timestamps
  const lines = entries.map((entry) => {
    const ts = new Date().toISOString();
    return `[${ts}] ${JSON.stringify(entry)}`;
  });

  // Append to log file
  fs.appendFileSync(logPath, `${lines.join("\n")}\n`, "utf-8");

  // Trim if exceeds max size
  trimLogFile(logPath, MAX_LOG_SIZE_BYTES);
}

/**
 * Vite plugin to collect browser debug logs
 * - POST /__manus__/logs: Browser sends logs, written directly to files
 * - Files: browserConsole.log, networkRequests.log, sessionReplay.log
 * - Auto-trimmed when exceeding 1MB (keeps newest entries)
 */
function vitePluginManusDebugCollector(): Plugin {
  return {
    name: "manus-debug-collector",

    transformIndexHtml(html) {
      if (process.env.NODE_ENV === "production") {
        return html;
      }
      return {
        html,
        tags: [
          {
            tag: "script",
            attrs: {
              src: "/__manus__/debug-collector.js",
            },
            injectTo: "head",
          },
        ],
      };
    },

    configureServer(server: ViteDevServer) {
      // POST /__manus__/logs: Browser sends logs (written directly to files)
      server.middlewares.use("/__manus__/logs", (req, res, next) => {
        if (req.method !== "POST") {
          return next();
        }

        const respond = (status: number, result: { success: boolean; error?: string }) => {
          if (res.headersSent) return;
          res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          res.end(JSON.stringify(result));
        };
        const origin = req.headers.origin;
        const host = req.headers.host;
        const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
        const requestProtocol = ("encrypted" in req.socket && req.socket.encrypted === true) || forwardedProto === "https" ? "https:" : "http:";
        let originUrl: URL | null = null;
        try {
          originUrl = origin ? new URL(origin) : null;
        } catch {
          originUrl = null;
        }
        const expectedOrigin = host ? `${requestProtocol}//${host}` : "";
        if (!originUrl || (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") || originUrl.origin.toLowerCase() !== expectedOrigin.toLowerCase()) {
          respond(403, { success: false, error: "Same-origin requests only." });
          req.resume();
          return;
        }
        const contentType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
        if (contentType !== "application/json") {
          respond(415, { success: false, error: "JSON required." });
          req.resume();
          return;
        }
        const declaredLength = Number(req.headers["content-length"] || 0);
        if (declaredLength > MAX_DEBUG_PAYLOAD_BYTES) {
          respond(413, { success: false, error: "Request too large." });
          req.resume();
          return;
        }

        const handlePayload = (payload: any) => {
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            respond(400, { success: false, error: "Invalid log payload." });
            return;
          }
          const serialized = JSON.stringify(payload);
          if (Buffer.byteLength(serialized, "utf8") > MAX_DEBUG_PAYLOAD_BYTES) {
            respond(413, { success: false, error: "Request too large." });
            return;
          }
          const collections = ["consoleLogs", "networkRequests", "sessionEvents"];
          let totalEntries = 0;
          for (const name of collections) {
            if (payload[name] !== undefined && !Array.isArray(payload[name])) {
              respond(400, { success: false, error: "Invalid log payload." });
              return;
            }
            totalEntries += Array.isArray(payload[name]) ? payload[name].length : 0;
          }
          if (totalEntries > 300) {
            respond(413, { success: false, error: "Too many log entries." });
            return;
          }
          // Write logs directly to files
          if (payload.consoleLogs?.length > 0) {
            writeToLogFile("browserConsole", payload.consoleLogs);
          }
          if (payload.networkRequests?.length > 0) {
            writeToLogFile("networkRequests", payload.networkRequests);
          }
          if (payload.sessionEvents?.length > 0) {
            writeToLogFile("sessionReplay", payload.sessionEvents);
          }

          respond(200, { success: true });
        };

        const reqBody = (req as { body?: unknown }).body;
        if (reqBody && typeof reqBody === "object") {
          try {
            handlePayload(reqBody);
          } catch (e) {
            respond(400, { success: false, error: "Invalid log payload." });
          }
          return;
        }

        let body = "";
        let bodyBytes = 0;
        let tooLarge = false;
        req.on("data", (chunk) => {
          if (tooLarge) return;
          bodyBytes += Buffer.byteLength(chunk);
          if (bodyBytes > MAX_DEBUG_PAYLOAD_BYTES) {
            tooLarge = true;
            respond(413, { success: false, error: "Request too large." });
            req.resume();
            return;
          }
          body += chunk.toString();
        });

        req.on("end", () => {
          if (tooLarge) return;
          try {
            const payload = JSON.parse(body);
            handlePayload(payload);
          } catch (e) {
            respond(400, { success: false, error: "Invalid log payload." });
          }
        });
      });
    },
  };
}

const plugins = [react(), tailwindcss(), jsxLocPlugin(), vitePluginManusDebugCollector()];

export default defineConfig({
  plugins,
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  envDir: path.resolve(import.meta.dirname),
  root: path.resolve(import.meta.dirname, "client"),
  publicDir: path.resolve(import.meta.dirname, "client", "public"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: path.resolve(import.meta.dirname, "client/index.html"),
        changelog: path.resolve(import.meta.dirname, "client/changelog.html"),
        generated: path.resolve(import.meta.dirname, "client/generated.html"),
        soul: path.resolve(import.meta.dirname, "client/soul.html"),
        overwrite: path.resolve(import.meta.dirname, "client/overwrite.html"),
        story: path.resolve(import.meta.dirname, "client/story.html"),
        comments: path.resolve(import.meta.dirname, "client/comments.html"),
        read: path.resolve(import.meta.dirname, "client/read.html"),
        write: path.resolve(import.meta.dirname, "client/write.html"),
        create: path.resolve(import.meta.dirname, "client/create.html"),
        quizWrite: path.resolve(import.meta.dirname, "client/quiz-write.html"),
        pollWrite: path.resolve(import.meta.dirname, "client/poll-write.html"),
        lyrics: path.resolve(import.meta.dirname, "client/lyrics.html"),
        lyricsWrite: path.resolve(import.meta.dirname, "client/lyrics-write.html"),
        desk: path.resolve(import.meta.dirname, "client/desk.html"),
        library: path.resolve(import.meta.dirname, "client/library.html"),
        newlyPublished: path.resolve(import.meta.dirname, "client/newly-published.html"),
        account: path.resolve(import.meta.dirname, "client/account.html"),
        notifications: path.resolve(import.meta.dirname, "client/notifications.html"),
        profile: path.resolve(import.meta.dirname, "client/profile.html"),
        upgrades: path.resolve(import.meta.dirname, "client/upgrades.html"),
        admin: path.resolve(import.meta.dirname, "client/admin.html"),
        suggestions: path.resolve(import.meta.dirname, "client/suggestions.html"),
        coedit: path.resolve(import.meta.dirname, "client/coedit.html"),
        community: path.resolve(import.meta.dirname, "client/community.html"),
        chat: path.resolve(import.meta.dirname, "client/chat.html"),
        signout: path.resolve(import.meta.dirname, "client/signout.html"),
      },
    },
  },
  server: {
    host: true,
    allowedHosts: [
      ".manuspre.computer",
      ".manus.computer",
      ".manus-asia.computer",
      ".manuscomputer.ai",
      ".manusvm.computer",
      "localhost",
      "127.0.0.1",
    ],
    fs: {
      strict: true,
      // Setting deny replaces Vite's defaults, so they are repeated here first. Then dotfiles, and the
      // browser debug logs: they can hold request data of the people testing the Preview.
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.*", "**/.manus-logs/**"],
    },
  },
});
