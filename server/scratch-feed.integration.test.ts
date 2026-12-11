// Run: node scripts/run-tests.mjs server/scratch-feed.integration.test.ts
// Scratch sessions on a hermetic server: each new chat reaches a connected rows feed, and keeps doing so after scratch
// sessions were deleted (one, then Delete All): a delete removes homes and folders, never the feed's ears.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { startHermeticServer, type HermeticServer } from "./testing/hermetic-server";

let s: HermeticServer;
before(async () => {
  s = await startHermeticServer();
});
after(async () => {
  const changed = await s?.stop();
  assert.deepEqual(changed ?? [], [], "the sentinel home is untouched");
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("new chats keep reaching the rows feed after scratch deletes", { timeout: 300_000 }, async () => {
  const headers = { "x-sova-token": s.token, "content-type": "application/json" };
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${s.base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };
  const sock = new WebSocket(`${s.base.replace(/^http/, "ws")}/ws/watch?feed=sessions&rows=1`, { headers: { "x-sova-token": s.token } });
  const got: any[] = [];
  sock.on("message", (d) => got.push(JSON.parse(String(d))));
  await new Promise<void>((r, j) => (sock.once("open", () => r()), sock.once("error", j)));
  const seen = (id: string) => got.some((m) => m.type === "rows" && (m.upsert ?? []).some((row: any) => row.id === id));
  // A chat in a new home is heard by the feed's watch at once when its folder is watched already, else at its re-sync
  // (RESYNC_MS, 60 s) or the stat sweep: the wait allows for that.
  const arrives = async (id: string, what: string, ms = 75_000) => {
    const end = Date.now() + ms;
    while (!seen(id)) {
      if (Date.now() > end) assert.fail(`${what} ${id} never reached the feed; frames: ${JSON.stringify(got.map((m) => m.type === "rows" ? { rows: m.from, up: (m.upsert ?? []).map((r: any) => r.id.slice(-6)), rm: m.remove } : m.type))}\n${s.log().slice(-3000)}`);
      await sleep(100);
    }
  };
  const chats: WebSocket[] = [];
  // As the page does: a new chat is opened at once (its chat socket), and a draft keeps a never-sent one listed.
  const make = async (body: Record<string, unknown>) => {
    const r = await post("/api/sessions", body);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const ws = new WebSocket(`${s.base.replace(/^http/, "ws")}/ws/chat?path=${encodeURIComponent(r.body.path)}&wire=2`, { headers: { "x-sova-token": s.token } });
    ws.on("error", () => undefined);
    chats.push(ws);
    const d = await fetch(`${s.base}/api/sessions/draft`, { method: "PUT", headers, body: JSON.stringify({ path: r.body.path, text: "draft" }) });
    assert.equal(d.status, 200);
    return r.body as { id: string; path: string };
  };
  try {
    // As a page does: its first read of the list, then the feed's changes.
    await fetch(`${s.base}/api/sessions?saved=1`, { headers });
    await sleep(1500);
    const a = await make({ scratch: true });
    await arrives(a.id, "scratch a");
    const b = await make({ scratch: true });
    await arrives(b.id, "scratch b");
    assert.equal((await post("/api/sessions/delete", { path: a.path })).status, 200);
    const all = await post("/api/sessions/delete-scratch", {});
    assert.deepEqual(all.body.deletedIds, [b.id], JSON.stringify(all.body));
    // Both deletes leave the feed's list too.
    const end = Date.now() + 15_000;
    const gone = (p: string) => got.some((m) => m.type === "list_changed" || (m.type === "rows" && (m.remove ?? []).includes(p)));
    while (!(gone(a.path) && gone(b.path)) && Date.now() < end) await sleep(100);
    assert.ok(gone(a.path) && gone(b.path), "the deleted rows leave the feed");
    const c = await make({ scratch: true });
    await arrives(c.id, "scratch after the deletes");
  } finally {
    sock.close();
    for (const ws of chats) ws.close();
  }
});
