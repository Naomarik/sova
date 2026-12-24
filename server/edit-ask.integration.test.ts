// Run: pnpm test:int server/edit-ask.integration.test.ts
// An extension that refuses edits (§app.extensions/edit-ask, /edit-refused) in a whole Sova: its own program, and an edit
// made in each kind of chat there is — an ordinary one, a Claude one, an Antigravity one, a helper, a sandboxed helper, a team member. Who may
// press Allow Once, what one press lets through, and what a restart, a stopped program and a missing server do.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { callWith, claudeEdit, edit, GUARD, startWorld, write, type Chat, type World } from "./edit-ask.integration.fixture";
import { sandboxRoot, stopSandboxed } from "./shell-mode-sandbox.test.helper";

let w: World;
let main: Chat;
before(async () => {
  w = await startWorld({ root: sandboxRoot() });
  main = await w.chat();
});
after(async () => {
  if (w) await stopSandboxed(w.s);
});

const REFUSED = "Guard refused this edit: This file is agreed. Ask the user before changing it. Nothing was changed.";
const resultsIn = (c: Chat): { isError: boolean; text: string }[] =>
  readFileSync(c.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { message?: { role?: string; isError?: boolean; content?: { text?: string }[] } }).filter((e) => e.message?.role === "toolResult").map((e) => ({ isError: !!e.message!.isError, text: (e.message!.content ?? []).map((b) => b.text ?? "").join("") }));
const allow = (id: string, headers?: Record<string, string>) => w.page("POST", `/api/extensions/edit-refusals/${encodeURIComponent(id)}/allow`, {}, headers);

test("an ordinary chat: a refused edit changes nothing and says so; an uncovered one is made unasked", async () => {
  await w.say(main, edit("guarded/a.txt"));
  assert.equal(w.read("guarded/a.txt"), "one\n");
  assert.deepEqual(resultsIn(main).at(-1), { isError: true, text: REFUSED });
  const [m] = (await w.marks(main)).edits;
  assert.deepEqual([m!.state, m!.title, m!.file, m!.reason], ["refused", "Guard", "guarded/a.txt", "This file is agreed. Ask the user before changing it."]);
  const asked = w.asked().length;
  await w.say(main, write("new/free.txt", "x"));
  assert.equal(w.read("new/free.txt"), "x");
  await w.say(main, write("guarded/open.txt", "changed"));
  assert.equal(w.read("guarded/open.txt"), "changed");
  assert.equal(w.asked().length, asked + 1);
  const q = w.asked()[0]!;
  assert.deepEqual([q.caller, q.session, q.path, q.asker, q.headers], [`chat:${main.id}`, main.id, "guarded/a.txt", "sova", ["x-sova-asker"]], "no credential of Sova's reaches it");
});

test("only your own page allows it: not a script, a chat, an extension's key, its page or a frame", async () => {
  const id = (await w.marks(main)).edits.find((m) => m.state === "refused")!.id;
  const key = w.key();
  const path = `/api/extensions/edit-refusals/${encodeURIComponent(id)}/allow`;
  const tries: [string, Response, RegExp][] = [
    ["the token", await w.api("POST", path, {}), /Only the user allows an edit an extension refused\. Ask them to press Allow Once on it in that chat\. Nothing was allowed\./],
    ["a chat", await w.api("POST", path, {}, { "x-sova-caller": "any-chat-key-0123456789" }), /Only the user/],
    ["the extension that refused", await w.api("POST", path, {}, { "x-sova-token": key }), /Only the user/],
    ["its page", await allow(id, { referer: `${w.s.base}/ext/${GUARD}/` }), /An extension's page can't allow an edit/],
    ["a frame", await allow(id, { "sec-fetch-dest": "iframe" }), /An extension's page can't/],
  ];
  for (const [who, r, words] of tries) {
    assert.equal(r.status, 403, who);
    assert.match(((await r.json()) as { error: string }).error, words, who);
  }
  assert.equal((await w.marks(main)).edits.find((m) => m.id === id)!.state, "refused");
  const off = await w.api("POST", `/api/extensions/${GUARD}/edits`, { on: false }, { "x-sova-token": key });
  assert.equal(off.status, 403, "nor its say over edits");
});

test("Allow Once: one edit of that file passes, a server restart later too; the agent is told; the next is refused", async () => {
  const id = (await w.marks(main)).edits.find((m) => m.state === "refused")!.id;
  assert.equal((await allow(id)).status, 200);
  await w.s.restart();
  await w.until("the marks are there again", async () => (await w.marks(main)).edits.some((m) => m.id === id && m.state === "allowed"));
  await w.say(main, edit("guarded/b.txt"));
  assert.equal(w.read("guarded/b.txt"), "one\n", "another file isn't allowed");
  await w.say(main, edit("guarded/a.txt"));
  assert.equal(w.read("guarded/a.txt"), "two\n");
  await w.say(main, edit("guarded/a.txt", "two", "three"));
  assert.equal(w.read("guarded/a.txt"), "two\n");
  assert.equal(resultsIn(main).at(-1)!.text, REFUSED);
  assert.match(readFileSync(main.path, "utf8"), /The user allowed one edit of guarded\/a\.txt, which Guard refused\./);
});

test("a Claude chat's edit is refused the same way", async () => {
  const c = await w.chat("claude-code-cli/claude-opus-5-6");
  await w.say(c, claudeEdit("guarded/claude.txt"));
  assert.match(readFileSync(c.path, "utf8"), /"provider":"claude-code-cli"/);
  assert.equal(w.read("guarded/claude.txt"), "one\n");
  assert.deepEqual(resultsIn(c).at(-1), { isError: true, text: REFUSED });
  assert.deepEqual((await w.marks(c)).edits.map((m) => [m.state, m.file]), [["refused", "guarded/claude.txt"]]);
});

test("an Antigravity chat's edit too", async () => {
  assert.equal((await w.page("PUT", "/api/settings", { experimental: { antigravity: true } })).status, 200);
  const c = await w.chat("antigravity-cli/gemini-4-neon");
  await w.say(c, claudeEdit("guarded/claude.txt"));
  assert.match(readFileSync(c.path, "utf8"), /"provider":"antigravity-cli"/);
  assert.equal(w.read("guarded/claude.txt"), "one\n");
  assert.deepEqual(resultsIn(c).at(-1), { isError: true, text: REFUSED });
  assert.deepEqual((await w.marks(c)).edits.map((m) => [m.state, m.file]), [["refused", "guarded/claude.txt"]]);
});

/** The one refusal of a helper of `c` on `file`, once it is there. */
const helperRefusal = (c: Chat, file: string) => w.until(`${file} is refused in a helper`, async () => (await w.marks(c)).helpers.find((h) => h.file === file));

test("a helper's edit is refused, and the chat that started it says so, can allow it and use it", async () => {
  const c = await w.chat();
  await w.say(c, callWith("agent_ops", { op: "spawn", prompt: edit("guarded/worker.txt"), name: "w1", wake: false }));
  const h = await helperRefusal(c, "guarded/worker.txt");
  assert.equal(w.read("guarded/worker.txt"), "one\n");
  assert.equal(h.session.name, "w1");
  assert.equal(w.asked().find((q) => q.path === "guarded/worker.txt")!.caller, `helper:${h.session.id}`);
  assert.deepEqual((await w.marks(h.session)).edits.map((m) => m.id), [h.id], "and in its own transcript");
  assert.equal((await allow(h.id)).status, 200);
  await w.say(c, edit("guarded/worker.txt"));
  assert.equal(w.read("guarded/worker.txt"), "two\n", "allowed in the helper, used by its chat");
});

test("the program is told which modes are on in the chat, the project's and your own too, and for a helper in its chat", async () => {
  const c = await w.chat();
  const asked = (file: string) => w.asked().find((q) => q.path === file)!.modesOn;
  const set = async (body: object) => {
    const r = await w.page("POST", `/api/mode?path=${encodeURIComponent(c.path)}`, body);
    assert.equal(r.status, 200, await r.text());
  };
  await set({ minorModes: ["align"], projectModes: ["house", "mine"] });
  await w.say(c, edit("guarded/modes.txt"));
  assert.deepEqual(asked("guarded/modes.txt"), ["align", "project:house", "project:mine"]);
  await w.say(c, callWith("agent_ops", { op: "spawn", prompt: edit("guarded/modes-helper.txt"), name: "m1", wake: false }));
  await helperRefusal(c, "guarded/modes-helper.txt");
  assert.deepEqual(asked("guarded/modes-helper.txt"), ["align", "project:house", "project:mine"]);
  await set({ projectModes: ["mine"] });
  await w.say(c, write("guarded/modes-after.txt", "x"));
  assert.deepEqual(asked("guarded/modes-after.txt"), ["align", "project:mine"]);
});

test("a team member's edit is refused, and the chat that made the team says so", async () => {
  const c = await w.chat();
  await w.say(c, callWith("team_ops", { op: "create", name: "Pair", objective: "Edit", members: [{ role: "builder", kind: "routine", prompt: claudeEdit("guarded/member.txt") }] }));
  await helperRefusal(c, "guarded/member.txt");
  assert.equal(w.read("guarded/member.txt"), "one\n");
});

test("a sandboxed helper's edit is asked about too", async (t) => {
  const c = await w.chat();
  const on = await w.api("POST", `/api/sandbox?path=${encodeURIComponent(c.path)}`, { state: "on" });
  if (!on.ok) return t.skip(`the sandbox can't run here: ${(await on.text()).slice(0, 200)}`);
  await w.say(c, callWith("agent_ops", { op: "spawn", prompt: edit("guarded/boxed.txt"), name: "boxed", wake: false }));
  const h = await helperRefusal(c, "guarded/boxed.txt");
  assert.equal(w.read("guarded/boxed.txt"), "one\n");
  assert.match(readFileSync(h.session.path, "utf8"), /sandbox/, "it ran sandboxed");
});

test("an edit asked about as Sova restarts is made, and the chat says so once Sova is back; an archived chat allows none", async () => {
  const c = await w.chat();
  const saying = w.say(c, write("guarded/slow-restart.txt", "made"));
  await w.until("it is being asked about", () => w.asked().some((q) => q.path === "guarded/slow-restart.txt"));
  await w.s.restart();
  await saying;
  assert.equal(w.read("guarded/slow-restart.txt"), "made");
  const m = await w.until("it is said", async () => (await w.marks(c)).edits[0]);
  assert.deepEqual([m.state, m.file, m.why], ["unchecked", "guarded/slow-restart.txt", "Sova wasn't answering"]);
  await w.say(c, edit("guarded/c.txt"));
  const refused = (await w.marks(c)).edits.find((x) => x.state === "refused")!;
  const archived = await w.api("POST", "/api/sessions/archive", { path: c.path, id: c.id, archived: true });
  assert.ok(archived.ok, await archived.text());
  assert.equal((await w.marks(c)).canAllow, false);
  assert.equal((await allow(refused.id)).status, 409);
});

test("a slow program lets the edit through after 2 seconds and isn't waited for again", async () => {
  const c = await w.chat();
  const took = async (text: string): Promise<number> => {
    await w.say(c, text);
    const rows = readFileSync(c.path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; timestamp: string; message?: { role?: string } });
    const of = (role: string) => rows.filter((r) => r.message?.role === role);
    // The reply that made the call is the one before the closing reply.
    return Date.parse(of("toolResult").at(-1)!.timestamp) - Date.parse(of("assistant").at(-2)!.timestamp);
  };
  const first = await took(write("guarded/slow.txt", "changed"));
  assert.equal(w.read("guarded/slow.txt"), "changed");
  assert.ok(first >= 1_900 && first < 3_500, `${first} ms`);
  const again = await took(write("guarded/slow.txt", "changed again"));
  assert.ok(again < 1_000, `${again} ms`);
  assert.deepEqual((await w.marks(c)).edits.map((m) => [m.state, m.why]), [["unchecked", "it took too long"], ["unchecked", "it took too long"]]);
});

test("turned off, its files are edited and the chat says so; not let refuse edits, nothing is said; removed, nothing is left", async () => {
  const c = await w.chat();
  assert.equal((await w.page("POST", `/api/extensions/${GUARD}/off`, {})).status, 200);
  await w.say(c, write("guarded/off.txt", "1"));
  assert.equal(w.read("guarded/off.txt"), "1");
  assert.deepEqual((await w.marks(c)).edits.map((m) => m.why), ["it's off"]);
  assert.equal((await w.page("POST", `/api/extensions/${GUARD}/on`, {})).status, 200);
  assert.equal((await w.page("POST", `/api/extensions/${GUARD}/edits`, { on: false })).status, 200);
  const asked = w.asked().length;
  await w.say(c, write("guarded/off.txt", "2"));
  assert.equal(w.read("guarded/off.txt"), "2");
  assert.equal(w.asked().length, asked);
  assert.equal((await w.marks(c)).edits.length, 1);
  assert.equal((await w.page("POST", `/api/extensions/${GUARD}/edits`, { on: true })).status, 200);
  // Its program is back, and no longer the slow one of before.
  await w.until("it refuses again", async () => {
    await w.say(c, edit("guarded/c.txt"));
    return (await w.marks(c)).edits.some((m) => m.file === "guarded/c.txt" && m.state === "refused");
  });
  assert.equal((await w.page("DELETE", `/api/extensions/${GUARD}`, {})).status, 200);
  await w.say(c, edit("guarded/d.txt"));
  assert.equal(w.read("guarded/d.txt"), "two\n");
  const left = (await w.marks(c)).edits;
  assert.ok(left.some((m) => m.state === "refused" && m.title === "Guard"), "its refusals keep its name");
});
