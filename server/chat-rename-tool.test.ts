// Run: pnpm test server/chat-rename-tool.test.ts
// An ordinary chat's own rename (rename_chat, al_1 agent-rename): served to a plain chat only, it renames the chat the
// call came from, only in a turn the user's own message started, records the name as the agent's, and refuses a chat
// whose name Sova fixes. Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ServerToolCall } from "../shared/chat-runtime";

const agentDir = mkdtempSync(join(tmpdir(), "sova-chat-rename-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const sessionsDir = join(agentDir, "sessions", "--tmp-rename--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { CHAT_RENAME_BAD_NAME, CHAT_RENAME_NOT_OWN, CHAT_RENAME_TOOL, chatRenameTool } = await import("./chat-rename-tool");
const { deliverServerToolCall, disposeAllChats, ownTurnOf, servedToolsForChat, serveTools } = await import("./chat-handle");
const { readSessionTitleRecords } = await import("./session-titles");
const { getSessionSummary } = await import("./sessions-index");
const { nameSovaChat } = await import("./sova-chat-names");
const { fixedNameRefusal } = await import("../shared/fixed-names");
const { canonicalPath } = await import("./paths");

after(async () => {
  await disposeAllChats();
  rmSync(agentDir, { recursive: true, force: true });
});

let n = 0;
/** A one-message session on disk; its id is in its file name, as pi writes it. */
function session(first = "derived first message"): { id: string; path: string } {
  const id = `01234567-89ab-7cde-8f01-23456789${String(n++).padStart(4, "0")}`;
  const path = join(sessionsDir, `2026-12-16T00-00-00-000Z_${id}.jsonl`);
  const lines = [
    { type: "session", version: 3, id, timestamp: "2026-12-16T00:00:00.000Z", cwd: "/tmp" },
    { type: "message", id: "m1", parentId: null, timestamp: "2026-12-16T00:00:01.000Z", message: { role: "user", content: first } },
  ];
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return { id, path: canonicalPath(path) };
}

const local = { signal: undefined, onUpdate: undefined, ctx: undefined, chat: { branch: () => [], entries: () => [], append: async () => "", tool: () => undefined } };
let fx = 0;
/** One delivery of a rename_chat call, as a chat's socket hands it to the server. */
const deliver = (chatId: string, params: unknown, turn: { attended: boolean; own?: boolean }) =>
  deliverServerToolCall({ effectId: `fx-${fx++}`, chatId, toolCallId: `tc-${fx}`, name: CHAT_RENAME_TOOL, params, card: null, ...turn } as ServerToolCall, { ...local });

const textOf = (out: Awaited<ReturnType<typeof deliver>>): string => {
  assert.ok(out.ok, JSON.stringify(out));
  return (out.result.content[0] as { text: string }).text;
};

test("only a turn the user's own message started renames: every other turn is refused with one sentence and changes nothing", async () => {
  const s = session();
  serveTools(s.path, [chatRenameTool(s.path, { own: () => ownTurnOf(s.path) })]);
  // The rule over its edges: attended and own, both needed; `own` absent (an older chat process) is not own.
  const turns: Array<[{ attended: boolean; own?: boolean }, boolean]> = [
    [{ attended: true, own: true }, true],
    [{ attended: true, own: false }, false],
    [{ attended: true }, false],
    [{ attended: false, own: true }, false],
    [{ attended: false, own: false }, false],
  ];
  for (const [turn, renames] of turns) {
    const before = readSessionTitleRecords()[s.id];
    const out = await deliver(s.path, { name: `Named ${JSON.stringify(turn)}` }, turn);
    if (renames) {
      assert.equal(textOf(out), `Renamed this chat to “Named ${JSON.stringify(turn)}”.`);
      assert.equal(readSessionTitleRecords()[s.id]?.by, "agent");
    } else {
      assert.deepEqual(out, { ok: false, error: { message: CHAT_RENAME_NOT_OWN } }, JSON.stringify(turn));
      assert.deepEqual(readSessionTitleRecords()[s.id], before, `${JSON.stringify(turn)}: nothing changed`);
    }
  }
});

test("it renames only its own chat: no chat argument, and a run of another chat's call is not this chat's own turn", async () => {
  const mine = session();
  const other = session();
  const tool = chatRenameTool(mine.path, { own: () => ownTurnOf(mine.path) });
  assert.deepEqual(Object.keys((tool.parameters as { properties: object }).properties), ["name"]);
  assert.equal((tool.parameters as { additionalProperties?: boolean }).additionalProperties, false);
  // Served under the other chat's id (as if its call ran this chat's tool): the own-turn check is the call's chat's.
  serveTools(other.path, [tool]);
  const out = await deliver(other.path, { name: "Hijack" }, { attended: true, own: true });
  assert.deepEqual(out, { ok: false, error: { message: CHAT_RENAME_NOT_OWN } });
  assert.equal(readSessionTitleRecords()[mine.id], undefined);
  assert.equal(readSessionTitleRecords()[other.id], undefined);
});

test("the name: stored as the agent's and shown as the chat's title; cleaned; an empty one puts the original back; a bad one is refused", async () => {
  const s = session("what the chat was first asked");
  serveTools(s.path, [chatRenameTool(s.path, { own: () => ownTurnOf(s.path) })]);
  const own = { attended: true, own: true };
  // A title the user typed is replaced too: the user asked for it in this turn.
  const { setSessionTitle } = await import("./session-titles");
  setSessionTitle(s.id, "Typed by the user");
  assert.equal(textOf(await deliver(s.path, { name: "  Billing\nexport  fix " }, own)), "Renamed this chat to “Billing export fix”.");
  const named = await getSessionSummary(s.path);
  assert.equal(named?.title, "Billing export fix");
  assert.equal(named?.titleBy, "agent");
  assert.equal(named?.originalTitle, "what the chat was first asked");
  // The session file is never written.
  assert.doesNotMatch(readFileSync(s.path, "utf8"), /Billing/);
  for (const bad of ["x".repeat(81), "bell\u0007", 7, undefined]) {
    assert.deepEqual(await deliver(s.path, { name: bad }, own), { ok: false, error: { message: CHAT_RENAME_BAD_NAME } }, String(bad));
    assert.equal(readSessionTitleRecords()[s.id]?.title, "Billing export fix");
  }
  assert.equal(textOf(await deliver(s.path, { name: "  " }, own)), "Put this chat's original title back: “what the chat was first asked”.");
  assert.equal(readSessionTitleRecords()[s.id], undefined);
  assert.equal((await getSessionSummary(s.path))?.titleBy, undefined);
});

test("a chat whose name Sova fixes is refused with the rename route's sentence, even if a call reaches it", async () => {
  const s = session();
  const tool = chatRenameTool(s.path, { own: () => true, summary: async () => ({ id: s.id, title: "Merge thread · sova · 2026-12-16", fixedName: "merge-thread" }) });
  await assert.rejects(tool.execute("tc", { name: "Mine now" }, undefined, undefined, undefined), { message: fixedNameRefusal("merge-thread") });
  assert.equal(readSessionTitleRecords()[s.id], undefined);
});

test("served to an ordinary chat only: never a powers chat, an overseer, or a chat whose name Sova fixes", async () => {
  const names = async (path: string, id: string, kind: string | null) => (await servedToolsForChat(path, id, () => undefined, kind)).map((d) => d.name);
  const plain = session();
  assert.ok((await names(plain.path, plain.id, null)).includes(CHAT_RENAME_TOOL), "the control: an ordinary chat has it");
  const powers = session();
  assert.ok(!(await names(powers.path, powers.id, "powers")).includes(CHAT_RENAME_TOOL));
  const thread = session();
  nameSovaChat(thread.id, "merge-thread", "Merge thread · sova · 2026-12-16");
  assert.ok(!(await names(thread.path, thread.id, null)).includes(CHAT_RENAME_TOOL));
});
