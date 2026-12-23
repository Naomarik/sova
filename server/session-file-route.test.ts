// Run: pnpm test server/session-file-route.test.ts
// GET /api/sessions/file as a request: what it needs named, a compressed chat's documents (both kinds), and its
// headers. Which files open and every refusal: session-file.test.ts; peers: gallery-files.test.ts and, over real
// hops, mesh/remote-commands.integration.test.ts. Throwaway agent dir and homes root.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "sova-session-file-")));
const agentDir = join(scratch, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
const sessionsDir = join(agentDir, "sessions", "--docs--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { compressChat } = await import("./archive-compress/compress");
const { ensureChatHome } = await import("./chat-homes/root");
const { canonicalPath } = await import("./paths");
const { setChatRouter } = await import("./chat-handle");

const T = "2026-09-28T00:00:00.000Z";
const work = join(scratch, "work");
mkdirSync(work);
writeFileSync(join(work, "plan.md"), "# Plan\n");
/** A chat whose user named `said`. */
const conversation = (id: string, said: string) =>
  [
    { type: "session", version: 3, id, timestamp: T, cwd: work },
    { type: "message", id: "u", parentId: null, timestamp: T, message: { role: "user", content: [{ type: "text", text: said }], timestamp: 0 } },
    { type: "message", id: "a", parentId: "u", timestamp: T, message: { role: "assistant", content: [{ type: "text", text: "ok" }], provider: "t", model: "m", api: "t", stopReason: "stop", timestamp: 0 } },
  ].map((l) => `${JSON.stringify(l)}\n`).join("");
const row = (id: string, path: string) => ({ id, path, title: "T", cwd: work, createdAt: T, lastActiveAt: T, model: null, live: null, busy: false, origin: "web", archived: true }) as any;
const get = async (params: Record<string, string>) => {
  const res = await app.request(`/api/sessions/file?${new URLSearchParams(params)}`);
  return { status: res.status, cache: res.headers.get("cache-control"), body: (await res.json()) as { path?: string; text?: string; error?: string } };
};

test("a session and a file must be named, and the session must be there", async () => {
  assert.equal((await get({ file: "/a.md" })).status, 400);
  assert.equal((await get({ path: "/etc/passwd", file: "/a.md" })).status, 400);
  assert.equal((await get({ path: join(sessionsDir, "x.jsonl") })).status, 400);
  assert.deepEqual((await get({ path: join(sessionsDir, "x.jsonl"), file: "/a.md" })).body, { error: "Session file not found" });
});

test("an older chat reads the same before and after it is compressed", async () => {
  const id = "019a0000-0000-7000-8000-00000000f011";
  const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, conversation(id, "see plan.md"));
  const want = { status: 200, cache: "no-store", body: { path: join(work, "plan.md"), text: "# Plan\n" } };
  assert.deepEqual(await get({ path, file: "plan.md" }), want);
  await compressChat(row(id, path), [], "user");
  assert.equal(existsSync(path), false);
  assert.deepEqual(await get({ path, file: "plan.md" }), want);
});

test("a document the chat kept in its own home says it went into the compressed copy", async () => {
  const id = "019a0000-0000-7000-8000-00000000a011";
  const home = ensureChatHome(id);
  mkdirSync(join(home, "sessions"), { recursive: true });
  mkdirSync(join(home, "shared"), { recursive: true });
  const doc = join(home, "shared", "brief.md");
  writeFileSync(doc, "# Brief\n");
  const path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, conversation(id, `see ${doc} and plan.md`));
  assert.equal((await get({ path, file: doc })).body.text, "# Brief\n");
  await compressChat(row(id, path), [], "user");
  const { status, body } = await get({ path, file: doc });
  assert.deepEqual([status, body.error], [409, "It was compressed with this chat. Unarchive the chat to open it."]);
  assert.equal((await get({ path, file: "plan.md" })).body.text, "# Plan\n", "one outside its home still opens");
});

test("a document an open chat used in a step it hasn't saved yet opens", async () => {
  const id = "019a0000-0000-7000-8000-00000000f012";
  const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
  writeFileSync(path, conversation(id, "hello"));
  assert.equal((await get({ path, file: "plan.md" })).status, 404);
  const unsaved = [{ kind: "user", id: "u2", parentId: "a", at: T, blocks: [{ type: "text", text: "see plan.md" }] }];
  setChatRouter({ get: (p: string) => (p === path ? { branch: async () => unsaved } : undefined), all: () => [] } as never);
  try {
    assert.equal((await get({ path, file: "plan.md" })).body.text, "# Plan\n");
  } finally {
    setChatRouter(null);
  }
});
