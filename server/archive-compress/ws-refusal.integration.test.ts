// A compressed archived chat is read over REST only (§app.session-list/archive-compression): a socket to it
// (/ws/chat, /ws/watch) is answered with the one refusal and closed, nothing starts and no file appears where
// its conversation was, or its home. The server on an ephemeral port against a throwaway agent dir and homes
// root; ~/.pi untouched.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { WebSocket } from "ws";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-compressed-ws-")));
process.env.PI_CODING_AGENT_DIR = join(tmp, "agent");
process.env.SOVA_CHAT_HOMES = join(tmp, "homes");
process.env.PORT = "0";
const sessionsDir = join(tmp, "agent", "sessions", "--tmp-compressed-ws--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(tmp, "agent", "sessions", "live"), { recursive: true });

const { server } = await import("../index");
const { AUTH_COOKIE, sovaToken } = await import("../auth");
const { compressChat } = await import("./compress");
const { ensureChatHome } = await import("../chat-homes/root");
const { canonicalPath } = await import("../paths");
if (!server.listening) await new Promise((r) => server.once("listening", r));
const port = (server.address() as { port: number }).port;
const self = `127.0.0.1:${port}`;

after(() => {
  server.close();
  server.closeAllConnections();
  rmSync(tmp, { recursive: true, force: true });
});

const T = "2026-09-28T00:00:00.000Z";
const lines = (id: string) =>
  `${JSON.stringify({ type: "session", version: 3, id, timestamp: T, cwd: "/tmp" })}\n${JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: T, message: { role: "user", content: "old" } })}\n`;
const row = (id: string, path: string) => ({ id, path, title: "T", cwd: "/tmp", createdAt: T, lastActiveAt: T, model: null, live: null, busy: false, origin: "web", archived: true }) as any;

/** The first message and the close code a socket to `route` gets. */
function open(route: string): Promise<{ first: any; code: number }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${self}${route}`, { headers: { Origin: `http://${self}`, Cookie: `${AUTH_COOKIE}=${sovaToken()}` } });
    let first: any = null;
    ws.on("message", (d) => (first ??= JSON.parse(String(d))));
    ws.on("close", (code) => resolve({ first, code }));
    ws.on("error", reject);
    setTimeout(() => reject(new Error(`no close within 8 s: ${route}`)), 8000).unref();
  });
}

describe("a socket to a compressed chat", () => {
  for (const kind of ["files", "home"] as const)
    test(`(${kind}) is refused and closed; nothing starts and nothing is written where it was`, async () => {
      const id = kind === "files" ? "019a0000-0000-7000-8000-0000000c0001" : "019a0000-0000-7000-8000-0000000c0002";
      let path: string;
      let home = "";
      if (kind === "files") path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      else {
        home = ensureChatHome(id);
        mkdirSync(join(home, "sessions"), { recursive: true });
        path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
      }
      writeFileSync(path, lines(id));
      await compressChat(row(id, path), [], "user");
      const before = readdirSync(kind === "files" ? sessionsDir : join(tmp, "homes")).sort();
      for (const route of ["/ws/chat", "/ws/watch"]) {
        const r = await open(`${route}?path=${encodeURIComponent(path)}`);
        assert.equal(r.code, 4404, route);
        assert.equal(r.first?.message, "This chat is compressed, so Sova only reads it.", route);
      }
      assert.equal(existsSync(path), false, "never made again where it was");
      if (home) assert.equal(existsSync(home), false, "its home is not made again");
      assert.deepEqual(readdirSync(kind === "files" ? sessionsDir : join(tmp, "homes")).sort(), before);
    });
});
