// The Gallery's Files, from a saved chat to what the screen lists and the server opens: the light rows
// (transcript-rows.ts), the sorting (src/lib/gallery.ts) and GET /api/sessions/file, on one made-up session file.
// Which types and uses qualify, and that a chat on another computer opens none. Each rule's own edges are in
// document-files.test.ts, gallery.test.ts and session-file.test.ts.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { TranscriptItem } from "../shared/protocol";
import { galleryOf } from "../src/lib/gallery";

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
const { pageHeaders } = await import("./testing/page");
const { RELAYED_HEADER } = await import("./mesh/proxy");
const { targetDir } = await import("./targets");
const { transcriptLight } = await import("./transcript-rows");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
after(dropScratchAgentDir);

const CWD = join(scratchAgentDir, "project");
const on = (name: string) => join(CWD, name);
mkdirSync(CWD, { recursive: true });
for (const f of ["report.html", "clip.mp4", "README.md", "guide.html", "written.md", "named.md", "data.csv", "app.ts", "conf.json"]) writeFileSync(on(f), `text of ${f}\n`);

let made = 0;
/** A saved chat in `cwd`: the user's message, then each call with its result. */
function chat(cwd: string, said: string, calls: [tool: string, file: string][]): string {
  const id = `01a0e2e0-0000-7000-8000-0000000000${String(++made).padStart(2, "0")}`;
  const at = "2026-01-01T00:00:00.000Z";
  const lines: Record<string, unknown>[] = [{ type: "session", version: 3, id, timestamp: at, cwd }];
  let parentId: string | null = null;
  const push = (eid: string, message: unknown) => {
    lines.push({ type: "message", id: eid, parentId, timestamp: at, message });
    parentId = eid;
  };
  push("u", { role: "user", content: [{ type: "text", text: said }], timestamp: 0 });
  calls.forEach(([name, path], i) => {
    push(`c${i}`, { role: "assistant", content: [{ type: "toolCall", id: `call${i}`, name, arguments: { path } }], provider: "t", model: "m", api: "t", stopReason: "toolUse", timestamp: 0 });
    push(`r${i}`, { role: "toolResult", toolCallId: `call${i}`, toolName: name, content: [{ type: "text", text: "ok" }], isError: false, timestamp: 0 });
  });
  const dir = join(scratchAgentDir, "sessions", "--files--");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `2026-01-01T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return file;
}
const listed = async (path: string) => {
  const rows = (JSON.parse(await transcriptLight(path, async () => null, 2)) as { items: TranscriptItem[] }).items;
  return new Map(galleryOf(rows, [], CWD).files.map((f) => [f.path.slice(CWD.length + 1), f]));
};
const ask = (path: string, file: string, headers: Record<string, string> = {}, env?: object) =>
  app.request(`/api/sessions/file?${new URLSearchParams({ path, file })}`, { headers: { ...pageHeaders(), ...headers } }, env);

const main = chat(CWD, "Look at named.md", [
  ["write", on("report.html")],
  ["read", on("clip.mp4")],
  ["read", on("README.md")],
  ["read", on("guide.html")],
  ["write", on("written.md")],
  ["read", on("written.md")],
  ["read", on("named.md")],
  ["read", on("data.csv")],
  ["write", on("app.ts")],
  ["write", on("conf.json")],
]);

test("a written page and a clip the chat read are listed as files that don't open", async () => {
  const files = await listed(main);
  assert.equal(files.get("report.html")?.kind, "other");
  assert.equal(files.get("clip.mp4")?.kind, "other");
  for (const f of ["report.html", "clip.mp4"]) assert.equal((await ask(main, on(f))).ok, false, `${f} is never sent`);
});

test("text and pages are listed once written or named by the user, never for a read alone; data is for a read too", async () => {
  const files = await listed(main);
  assert.deepEqual([...files.keys()].sort(), ["clip.mp4", "data.csv", "named.md", "report.html", "written.md"]);
  // A file that qualifies keeps count of its reads.
  assert.deepEqual(files.get("written.md")?.uses, { read: 1, written: 1, named: 0 });
  assert.deepEqual(files.get("named.md")?.uses, { read: 1, written: 0, named: 1 });
});

test("a document opens on this computer's own page, and never for a peer, a relayed page or a chat on an ssh target", async () => {
  const doc = on("written.md");
  const own = await ask(main, doc);
  assert.equal(own.status, 200);
  assert.equal(((await own.json()) as { text: string }).text, "text of written.md\n");
  const text = async (r: Response) => ({ ok: r.ok, body: await r.text() });
  for (const [who, r] of [
    ["a peer", await ask(main, doc, {}, { incoming: {}, meshPeer: { id: "peer" } })],
    ["a page relayed by a peer", await ask(main, doc, { [RELAYED_HEADER]: "1" })],
  ] as const) {
    const { ok, body } = await text(r);
    assert.equal(ok, false, who);
    assert.ok(!body.includes("text of"), `${who} is sent none of it`);
  }
  const remote = targetDir("box", "/srv/app");
  // Its folder here only stands for the one over there: what sits in it isn't the chat's file.
  mkdirSync(remote, { recursive: true });
  writeFileSync(join(remote, "written.md"), "text of the stand-in\n");
  const there = await text(await ask(chat(remote, "Write it.", [["write", join(remote, "written.md")]]), join(remote, "written.md")));
  assert.equal(there.ok, false);
  assert.ok(!there.body.includes("text of"));
  assert.match(there.body, /on another (?:machine|computer)/);
});
