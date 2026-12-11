// Route pins for scratch sessions: POST /api/sessions { scratch: true } and POST /api/sessions/delete, against the real
// app in an isolated agent dir (chats open in this process; no prompt, no model call).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "sova-scratch-routes-"));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.SOVA_CHAT_HOMES = join(dir, "chat-homes");
writeFileSync(join(dir, "settings.json"), JSON.stringify({}));
writeFileSync(join(dir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "test" } }));
await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { disposeAllChats } = await import("./chat-manager");
const { SCRATCH_LOCAL_ONLY, SCRATCH_ONLY } = await import("../shared/scratch-sessions");

after(async () => {
  await disposeAllChats();
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const scratchRoot = join(dir, "sova", "scratch");
const folders = () => (existsSync(scratchRoot) ? readdirSync(scratchRoot) : []);

test("a scratch session runs in a fresh empty folder of its own, never the one sent; its mark lives in its home", async () => {
  const elsewhere = join(dir, "elsewhere");
  mkdirSync(elsewhere, { recursive: true });
  const a = await post("/api/sessions", { scratch: true, cwd: elsewhere });
  const sa = (await a.json()) as { path: string; id: string; cwd: string; scratch?: boolean };
  assert.equal(a.status, 201, JSON.stringify(sa));
  const b = (await (await post("/api/sessions", { scratch: true })).json()) as { cwd: string; scratch?: boolean };
  assert.equal(sa.scratch, true);
  assert.equal(b.scratch, true);
  assert.notEqual(sa.cwd, elsewhere);
  assert.equal(dirname(sa.cwd), scratchRoot);
  assert.equal(dirname(b.cwd), scratchRoot);
  assert.notEqual(sa.cwd, b.cwd, "one folder each");
  assert.deepEqual(readdirSync(sa.cwd), [], "empty");
  // Homed (the default for new chats): the mark is in <home>/chat/meta.json, so it survives a restart; the server-wide list doesn't hold it.
  const meta = JSON.parse(readFileSync(join(process.env.SOVA_CHAT_HOMES!, sa.id, "chat", "meta.json"), "utf8")) as Record<string, unknown>;
  assert.deepEqual(meta["scratch-sessions.json"], [sa.id]);
  const wide = join(dir, "sova", "scratch-sessions.json");
  assert.ok(!existsSync(wide) || !(JSON.parse(readFileSync(wide, "utf8")) as string[]).includes(sa.id));
  // An ordinary start is never scratch.
  const plain = (await (await post("/api/sessions", { cwd: elsewhere })).json()) as { scratch?: boolean; cwd: string };
  assert.equal(plain.scratch, undefined);
  assert.equal(plain.cwd, elsewhere);
});

test("refused starts leave no folder: with a target, or a scratch that isn't a boolean", async () => {
  const before = folders().length;
  const t = await post("/api/sessions", { scratch: true, target: "box", remoteCwd: "/srv" });
  assert.equal(t.status, 400);
  assert.deepEqual(await t.json(), { error: SCRATCH_LOCAL_ONLY });
  assert.equal((await post("/api/sessions", { scratch: "yes" })).status, 400);
  assert.equal(folders().length, before);
});

test("POST /api/sessions/delete: 400 outside the sessions dir, 404 missing, 409 with the sentence, then { deletedId }", async () => {
  assert.equal((await post("/api/sessions/delete", { path: "/etc/passwd.jsonl" })).status, 400);
  assert.equal((await post("/api/sessions/delete", {})).status, 400);
  assert.equal((await post("/api/sessions/delete", { path: join(dir, "sessions", "--x--", "missing.jsonl") })).status, 404);
  const elsewhere = join(dir, "elsewhere");
  const plain = (await (await post("/api/sessions", { cwd: elsewhere })).json()) as { path: string };
  const refused = await post("/api/sessions/delete", { path: plain.path });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: SCRATCH_ONLY });
  assert.equal(existsSync(plain.path), true);
  const s = (await (await post("/api/sessions", { scratch: true })).json()) as { path: string; id: string; cwd: string };
  const ok = await post("/api/sessions/delete", { path: s.path });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { deletedId: s.id });
  assert.equal(existsSync(s.path), false);
  assert.equal(existsSync(s.cwd), false);
  assert.equal(existsSync(join(process.env.SOVA_CHAT_HOMES!, s.id)), false, "its home goes too");
});

test("a start in a scratch session's folder (Run Again, a playbook in a new chat) is a new scratch session in a fresh folder", async () => {
  const s = (await (await post("/api/sessions", { scratch: true })).json()) as { cwd: string };
  for (const cwd of [s.cwd, `${s.cwd}/`]) {
    const r = await post("/api/sessions", { cwd });
    const out = (await r.json()) as { cwd: string; scratch?: boolean };
    assert.equal(r.status, 201, JSON.stringify(out));
    assert.equal(out.scratch, true, "never an ordinary chat");
    assert.notEqual(out.cwd, s.cwd, "its own folder");
    assert.equal(dirname(out.cwd), scratchRoot);
  }
  assert.deepEqual(readdirSync(s.cwd), [], "nothing started in the first one's folder");
});
