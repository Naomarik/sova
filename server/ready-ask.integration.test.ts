// Run: pnpm test:int server/ready-ask.integration.test.ts
// A finished branch, its extension and the whole server (§app.extensions/ready-ask, §app.events/names): a real repository
// and worktree, a program on a port of its own with its own key, the event stream, the chat's row and the next turn's
// note. No merge queue here, so the branch reads Done; the rules themselves are server/ready-ask*.test.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import type { SessionSummary, WorktreeReadiness } from "../shared/protocol";
import { cautionLineWords } from "../shared/ready-asks";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-ready-int-")));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.PORT = "0";
mkdirSync(join(agentDir, "sessions", "--shop--"), { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
mkdirSync(join(tmp, "dist"));
writeFileSync(join(tmp, "dist", "index.html"), "<!doctype html>");

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const shop = join(tmp, "shop");
const tree = join(tmp, "trees", "cart");
mkdirSync(shop);
git(shop, "init", "-q", "-b", "master");
writeFileSync(join(shop, "a.txt"), "a\n");
git(shop, "add", ".");
git(shop, "commit", "-qm", "first");
const first = git(shop, "rev-parse", "HEAD");
git(shop, "worktree", "add", "-q", "-b", "feat/cart", tree);
writeFileSync(join(tree, "cart.txt"), "cart\n");
git(tree, "add", ".");
git(tree, "commit", "-qm", "Add the cart");

const SID = "01a0dd00-0000-7000-8000-000000000301";
const at = "2026-12-01T10:00:00.000Z";
const session = join(agentDir, "sessions", "--shop--", `2026-12-01T10-00-00-000Z_${SID}.jsonl`);
writeFileSync(session, [
  { type: "session", version: 3, id: SID, timestamp: at, cwd: shop },
  { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", content: [{ type: "text", text: "Build the cart" }], timestamp: 0 } },
  { type: "custom", customType: "worktrees", id: "w1", parentId: "u1", timestamp: at, data: { version: 1, trees: [{ path: tree, branch: "feat/cart", base: first, baseBranch: "master", status: "active", session: SID, how: "created", at: 1 }] } },
  { type: "message", id: "a1", parentId: "w1", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "Done." }], stopReason: "stop", timestamp: 0 } },
].map((l) => `${JSON.stringify(l)}\n`).join(""));

let answer: unknown = { state: "running", summary: "1 of 2 done" };
const asked: Record<string, unknown>[] = [];
const program = createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    if (req.url === "/api/asks/ready") asked.push(JSON.parse(body) as Record<string, unknown>);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(req.url === "/api/asks/ready" ? answer : { ok: true }));
  });
});
await new Promise<void>((r) => program.listen(0, "127.0.0.1", r));
const dist = join(tmp, "dist");
writeFileSync(join(agentDir, "sova", "extensions.json"), JSON.stringify({ version: 1, extensions: [{ id: "keeper", title: "Promise Keeper", dist, api: `http://127.0.0.1:${(program.address() as AddressInfo).port}`, asks: ["ready"], needsContract: "1.34" }] }));

const { server } = await import("./index");
const { sovaToken, TOKEN_HEADER } = await import("./auth");
const { keyFileName } = await import("./extension-keys");
const readiness = await import("./merge-readiness");
const { listedSession } = await import("./sessions-index");
const { withMergeCardNote } = await import("./merge-queue/card-note");

let base = "";
let key = "";
const until = async <T>(what: string, fn: () => T | Promise<T>, ms = 30_000): Promise<NonNullable<T>> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
before(async () => {
  if (!server.listening) await new Promise((r) => server.once("listening", r));
  base = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  key = await until("the extension's key", () => {
    try {
      return readFileSync(join(agentDir, "sova", "extension-keys", keyFileName("keeper")), "utf8").trim();
    } catch {
      return "";
    }
  });
});
after(() => {
  server.close();
  program.close();
});

const get = async (): Promise<WorktreeReadiness | undefined> => {
  const list = (await (await fetch(`http://${base}/api/sessions`, { headers: { [TOKEN_HEADER]: sovaToken() } })).json()) as SessionSummary[];
  return list.find((s) => s.id === SID)?.readiness?.trees[0];
};
const line = (t: WorktreeReadiness | undefined) => (t?.cautions ?? []).map((c) => { const w = cautionLineWords(c); return w.lead + w.rest; }).join("\n");

test("marked: the event is heard with the extension's key, the program is asked, its answer shows on the row; asked to be read again, the new one does, and the chat's next turn hears the failure once", async () => {
  const ws = new WebSocket(`ws://${base}/ws/events?only=hosted`, { headers: { [TOKEN_HEADER]: key } });
  const frames: Record<string, unknown>[] = [];
  ws.on("message", (d) => frames.push(JSON.parse(String(d)) as Record<string, unknown>));
  await until("the stream", () => frames.length > 0);
  await until("the branch read", async () => (await get())?.notReady);
  const commit = git(tree, "rev-parse", "HEAD");
  const m = await readiness.markBranch(await listedSession(SID), { action: "done", path: tree, branch: "feat/cart", commit });
  assert.equal(m.body.ok && m.body.state, "done", JSON.stringify(m.body));
  const event = await until("branch.marked", () => frames.find((f) => f.name === "branch.marked"));
  assert.deepEqual({ ...event, seq: 0, at: 0 }, { type: "event", seq: 0, at: 0, name: "branch.marked", source: "hosted", id: SID, path: session, chat: SID, project: shop, branch: "feat/cart", commit });
  await until("its answer on the row", async () => line(await get()) === "Promise Keeper: still running · 1 of 2 done");
  assert.deepEqual(asked, [{ moment: "ready", project: shop, branch: "feat/cart", commit, base: first, chat: SID }]);
  // The note also carries the chat's standing landing lines.
  assert.doesNotMatch((await withMergeCardNote(null, SID, null)) ?? "", /checked feat/, "nothing failed yet");

  answer = { state: "fail", summary: "1 promise is broken", route: "report/1" };
  const again = await fetch(`http://${base}/api/extensions/read-again`, { method: "POST", headers: { [TOKEN_HEADER]: key, "content-type": "application/json" }, body: JSON.stringify({ place: "asks.ready", project: shop }) });
  assert.equal(again.status, 200, await again.text());
  await until("the new answer", async () => line(await get()) === "Promise Keeper: failed · 1 promise is broken");
  const t = (await get())!;
  assert.equal(t.done, true, "still Done");
  assert.deepEqual([t.cautions![0]!.route, t.cautions![0]!.chat], ["report/1", { id: SID, path: session }]);
  const note = await until("the note", async () => ((v) => (v?.includes("checked feat") ? v : null))(await withMergeCardNote(null, SID, null)));
  assert.match(note, /^From Sova \(not the user's words; nothing to answer\):\n(?:.*\n)*Promise Keeper checked feat\/cart at [0-9a-f]{7}, which you marked done, and it failed: 1 promise is broken\. /);
  ws.close();
});

test("a catch-up merge of the target: asked about the new commit by itself", async () => {
  answer = { state: "pass", summary: "all hold" };
  writeFileSync(join(shop, "b.txt"), "b\n");
  git(shop, "add", ".");
  git(shop, "commit", "-qm", "Master moves");
  git(tree, "merge", "-q", "--no-edit", "master");
  const commit = git(tree, "rev-parse", "HEAD");
  await until("the new commit's answer", async () => line(await get()) === "Promise Keeper: passed · all hold", 60_000);
  assert.deepEqual(asked.at(-1), { moment: "ready", project: shop, branch: "feat/cart", commit, base: git(shop, "rev-parse", "HEAD"), chat: SID });
});

test("turned off, on and removed over the screen's own routes: it says so, what was marked meanwhile is asked about, then nothing", async () => {
  const page = async (method: string, path: string) => {
    const r = await fetch(`http://${base}${path}`, { method, headers: { [TOKEN_HEADER]: sovaToken(), "content-type": "application/json" }, body: "{}" });
    return r.status;
  };
  const loader = await import("./extension-loader");
  if ((await page("POST", "/api/extensions/keeper/off")) !== 200) await loader.turnOff("keeper");
  await until("off", async () => line(await get()) === "Promise Keeper: not checked, it's off.");
  // Marked at a new commit while it was off: nobody asked. Once it is on, that commit is asked about by itself.
  writeFileSync(join(tree, "cart.txt"), "a better cart\n");
  git(tree, "commit", "-qam", "Better cart");
  const commit = git(tree, "rev-parse", "HEAD");
  const before = asked.length;
  const m = await readiness.markBranch(await listedSession(SID), { action: "done", path: tree, branch: "feat/cart", commit });
  assert.equal(m.status, 200, JSON.stringify(m.body));
  await until("off still, at the new commit", async () => (await get())?.mark?.commit === commit);
  assert.equal(asked.length, before);
  answer = { state: "unsure", summary: "can't tell" };
  if ((await page("POST", "/api/extensions/keeper/on")) !== 200) await loader.turnOn("keeper");
  await until("on: the new commit's answer", async () => line(await get()) === "Promise Keeper: unsure · can't tell");
  assert.deepEqual(asked.slice(before).map((a) => a.commit), [commit], "once");
  await loader.removeExtension("keeper", false);
  await until("gone", async () => (await get())?.done === true && line(await get()) === "");
});
