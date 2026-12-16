// Run: pnpm test:int -- server/first-start.integration.test.ts. Real throwaway servers (server/testing/hermetic-server.ts).
//
// A new user's starting modes from the first start on: decided before the server writes anything, held by a chat in a
// process of its own, kept across a restart, and never given to someone who used Sova before.
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { type HermeticServer, startHermeticServer } from "./testing/hermetic-server";

const clientOf = (s: HermeticServer) => async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`${s.base}${path}`, { method, headers: { "x-sova-token": s.token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  assert.ok(r.ok, `${method} ${path}: ${r.status} ${await r.clone().text()}`);
  return (await r.json()) as T;
};
type Modes = { mode: string; minorModes: string[] };
const words = (m: Modes) => [m.mode, ...m.minorModes];

test("a first start on a new computer: chats start in delegate, align and vis, also after a restart, and a change of one keeps the others", { timeout: 120_000 }, async () => {
  const s = await startHermeticServer({
    env: { SOVA_NEW_USER_MODES: "on" },
    // The default helpers the hermetic agent dir is seeded with would mark an existing user.
    prepare: ({ agentDir }) => { for (const f of ["subagent-profiles.json", "subagent-profiles-default.json"]) rmSync(join(agentDir, f)); },
  });
  try {
    const api = clientOf(s);
    const modesOf = async () => words(await api<Modes>("GET", "/api/mode"));
    /** The modes a chat opened as a page opens it says it has. */
    const inChat = async (path: string): Promise<string[]> => {
      const ws = new WebSocket(`${s.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(path)}&tail=rest&wire=2`, { headers: { "x-sova-token": s.token } } as never);
      try {
        return await new Promise((done, fail) => {
          setTimeout(() => fail(new Error("the chat never said its modes")), 30_000).unref();
          ws.onmessage = (e) => { const m = JSON.parse(String(e.data)) as Modes & { type: string }; if (m.type === "mode") done(words(m)); };
          ws.onerror = () => fail(new Error("the chat's socket failed"));
        });
      } finally {
        ws.close();
      }
    };
    const chat = async () => (await api<{ path: string }>("POST", "/api/sessions", { cwd: s.work })).path;
    const NEW = ["delegate", "align", "vis"];
    assert.deepEqual(await modesOf(), NEW);
    const first = await chat();
    assert.deepEqual(await inChat(first), NEW);
    assert.equal(existsSync(join(s.agentDir, "mode.json")), false);
    await s.restart(); // what the first start left behind now looks like an existing user's
    assert.deepEqual(await modesOf(), NEW);
    assert.deepEqual(await inChat(first), NEW);
    await api("POST", "/api/mode", { mode: "normal" });
    assert.deepEqual(await inChat(await chat()), ["normal", "align", "vis"]);
    assert.deepEqual(JSON.parse(readFileSync(join(s.agentDir, "mode.json"), "utf8")), { version: 1, mode: "normal" });
  } finally {
    await s.stop();
  }
});

test("an upgraded computer of someone who never chose any modes: still normal", async () => {
  const s = await startHermeticServer({ env: { SOVA_NEW_USER_MODES: "on" } });
  try {
    assert.deepEqual(words(await clientOf(s)<Modes>("GET", "/api/mode")), ["normal"]);
    assert.deepEqual(JSON.parse(readFileSync(join(s.agentDir, "mode-first.json"), "utf8")), { version: 1, newUser: false });
  } finally {
    await s.stop();
  }
});
