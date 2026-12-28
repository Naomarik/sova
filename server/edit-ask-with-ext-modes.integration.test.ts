// The edit question's `modesOn` (§app.extensions/edit-ask) with a mode an extension brings (§chat.mode-menu/extension-modes):
// named with its extension, in the chat and its helpers, only while its extension is on; a project's of the same name isn't it.
// And a check chat (§app.extensions/check-chats) that keeps the edit tool: its edits are asked about like any chat's.
// And what an open chat's page hears when such a mode is approved in another chat (§chat.mode-menu/extension-mode-updates).
// Run: pnpm test:int server/edit-ask-with-ext-modes.integration.test.ts
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { callWith, edit, startWorld, write, type World } from "./edit-ask.integration.fixture";

let w: World;
// Off /tmp, which a sandboxed chat has to itself: a check chat with the edit tool runs with its sandbox on.
before(async () => { w = await startWorld({ root: join(resolve(import.meta.dirname, ".."), ".cache", "edit-ask-ext") }); });
after(async () => { await w?.s.stop(); });

test("an extension's mode is in modesOn while it applies, and not while its extension is off", async () => {
  const folder = join(w.s.scratch, "notes");
  mkdirSync(join(folder, "modes", "agreed"), { recursive: true });
  writeFileSync(join(folder, "modes", "agreed", "MODE.md"), "---\ndescription: Agreed.\n---\nKeep to it.\n");
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "notes", title: "Notes", needsContract: "1.32", modes: ["modes/agreed"] }));
  const seen = (await (await w.page("POST", "/api/extensions/inspect", { folder })).json()) as any;
  assert.ok(seen.ok, JSON.stringify(seen));
  const put = await w.page("POST", "/api/extensions/install", { folder, version: seen.review.version });
  assert.equal(put.status, 200, await put.text());
  const c = await w.chat();
  const mode = (body: object) => w.page("POST", `/api/mode?path=${encodeURIComponent(c.path)}`, body);
  const need = (await (await mode({ projectModes: ["agreed", "house"] })).json()) as any;
  const row = need.needsApproval.find((m: any) => m.id === "agreed");
  const on = await mode({ projectModes: ["agreed", "house"], approve: [{ id: "agreed", hash: row.toolsHash }] });
  assert.equal(on.status, 200, await on.text());
  const asked = (f: string) => w.asked().find((q) => q.path === f)!.modesOn;
  await w.say(c, edit("guarded/a.txt"));
  assert.deepEqual(asked("guarded/a.txt"), ["ext:notes/agreed", "project:house"]);
  await w.say(c, callWith("agent_ops", { op: "spawn", prompt: edit("guarded/b.txt"), name: "w", wake: false }));
  await w.until("helper", async () => (await w.marks(c)).helpers[0]);
  assert.deepEqual(asked("guarded/b.txt"), ["ext:notes/agreed", "project:house"]);
  assert.equal((await w.page("POST", "/api/extensions/notes/off", {})).status, 200);
  await w.say(c, write("guarded/c.txt", "x"));
  assert.deepEqual(asked("guarded/c.txt"), ["project:house"]);
  assert.equal((await w.page("POST", "/api/extensions/notes/on", {})).status, 200);
  await w.say(c, write("guarded/d.txt", "x"));
  assert.deepEqual(asked("guarded/d.txt"), ["ext:notes/agreed", "project:house"]);
  // A project's own of that name takes its place in a new chat: the extension can tell it isn't its own.
  mkdirSync(join(w.project, ".sova", "minor-modes", "agreed"), { recursive: true });
  writeFileSync(join(w.project, ".sova", "minor-modes", "agreed", "MODE.md"), "---\ndescription: The project's.\n---\nAgree.\n");
  const other = await w.chat();
  const theirs = await w.page("POST", `/api/mode?path=${encodeURIComponent(other.path)}`, { projectModes: ["agreed"] });
  assert.equal(theirs.status, 200, await theirs.text());
  await w.say(other, edit("guarded/worker.txt"));
  assert.deepEqual(asked("guarded/worker.txt"), ["project:agreed"]);
});

test("a check chat that kept the edit tool is asked about, with no mode on; an extension that starts one gets no way around", async (t) => {
  const made = await w.api("POST", "/api/extensions/check-chats", { title: "Look", instructions: edit("guarded/boxed.txt"), folder: w.project, remove: ["shell", "workers", "web"] }, { "x-sova-token": w.key() });
  const check = (await made.json()) as { id: string; path: string; error?: string; code?: string };
  // Where nothing can confine it, it doesn't start at all (server/check-chats.integration.test.ts).
  if (made.status === 409 && check.code === "sandbox") return t.skip("no sandbox here");
  assert.equal(made.status, 201, JSON.stringify(check));
  const mark = await w.until("its refused edit", async () => (await w.marks(check)).edits[0]);
  assert.deepEqual([mark.state, mark.ext], ["refused", "guard"]);
  assert.equal(w.read("guarded/boxed.txt"), "one\n");
  const q = w.asked().find((x) => x.path === "guarded/boxed.txt")!;
  assert.deepEqual([q.session, q.caller, q.modesOn, q.asker], [check.id, `chat:${check.id}`, [], "sova"]);
});

test("a mode approved in one chat: another open chat that had it on tells its page it is on again", async () => {
  const folder = join(w.s.scratch, "pad");
  mkdirSync(join(folder, "modes", "neat"), { recursive: true });
  writeFileSync(join(folder, "modes", "neat", "MODE.md"), "---\ndescription: Neat.\n---\nBe neat.\n");
  writeFileSync(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "pad", title: "Pad", needsContract: "1.30", modes: ["modes/neat"] }));
  const install = async () => {
    const seen = (await (await w.page("POST", "/api/extensions/inspect", { folder })).json()) as { review: { version: string } };
    const put = await w.page("POST", "/api/extensions/install", { folder, version: seen.review.version });
    assert.equal(put.status, 200, await put.text());
  };
  const [one, other] = [await w.chat(), await w.chat()];
  /** Turned on as the page does: asked for, approved where it needs that. */
  const turnOn = async (c: typeof one) => {
    const mode = (body: object) => w.page("POST", `/api/mode?path=${encodeURIComponent(c.path)}`, body);
    let r = await mode({ projectModes: ["neat"] });
    if (r.status === 409) r = await mode({ projectModes: ["neat"], approve: ((await r.json()) as { needsApproval: { id: string; toolsHash: string }[] }).needsApproval.map((m) => ({ id: m.id, hash: m.toolsHash })) });
    assert.equal(r.status, 200, await r.text());
  };
  await install();
  for (const c of [one, other]) await turnOn(c);
  assert.equal((await w.page("DELETE", "/api/extensions/pad", {})).status, 200);
  await install();

  const heard: { type: string; projectModes?: string[] }[] = [];
  const ws = new WebSocket(`${w.s.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(other.path)}&tail=rest&wire=2`, { headers: { "x-sova-token": w.s.token } });
  ws.on("message", (d) => heard.push(JSON.parse(String(d)) as (typeof heard)[number]));
  const modes = () => heard.filter((m) => m.type === "mode");
  await w.until("what the other chat has on as its page opens", () => modes().length > 0);
  assert.deepEqual(modes().at(-1)!.projectModes ?? [], [], "it waits for the approval");
  heard.length = 0;
  await turnOn(one);
  await w.until("its page hears", () => modes().length > 0);
  assert.deepEqual(modes().at(-1)!.projectModes, ["neat"]);
  ws.close();
});
