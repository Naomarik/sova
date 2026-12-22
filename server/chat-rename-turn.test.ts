// Run: pnpm test server/chat-rename-turn.test.ts. Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is
// never read or written.
//
// rename_chat in a real ordinary chat (server/chat-rename-tool.ts): the call's `attended`/`own` come from the chat
// itself (its UserTurns, marked as the user's typed message goes to the SDK), not from a hand-built call. Runs are
// real SDK runs up to the model call; only the model is a stub, whose reply is the tool call. And a chat with session
// powers still tells its user's turns apart for its own limits, beside the chat's tracker.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ChatServerMessage } from "../shared/protocol";
import { piSession } from "./harness/pi/testing/handle";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-rename-turn-")));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir;
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { baseDelayMs: 1 } }));
const sessionsDir = join(agentDir, "sessions", "--tmp-rename-turn--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, disposeAllChats, setServedTools } = await import("./chat-manager");
const { servedToolsForChat } = await import("./chat-handle");
const { CHAT_RENAME_NOT_OWN, CHAT_RENAME_TOOL } = await import("./chat-rename-tool");
const { readSessionTitleRecords } = await import("./session-titles");
const { canonicalPath } = await import("./paths");
const { markOwned } = await import("./write-guard");
const { addWebSession } = await import("./web-sessions");
const { parseProfile, PROFILE_ENTRY } = await import("../shared/profiles");

after(async () => {
  setServedTools(null);
  await disposeAllChats();
});

let n = 0;
/** A session on disk, one exchange in, optionally with a profile entry; owned by the web app. */
function makeSession(profile?: unknown): { id: string; path: string } {
  const id = `0199cccc-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-16T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  const lines: unknown[] = [{ type: "session", version: 3, id, timestamp: "2026-12-16T00:00:00.000Z", cwd }];
  if (profile !== undefined) lines.push({ type: "custom", id: `p${n}`, parentId: null, timestamp: "2026-12-16T00:00:00.100Z", customType: PROFILE_ENTRY, data: { v: 1, profile } });
  lines.push({ type: "message", id: `u${n}`, parentId: profile !== undefined ? `p${n}` : null, timestamp: "2026-12-16T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: `task ${n}` }], timestamp: 0 } });
  lines.push({
    type: "message", id: `a${n}`, parentId: `u${n}`, timestamp: "2026-12-16T00:00:02.000Z",
    message: { role: "assistant", content: [{ type: "text", text: "done" }], provider: "stub", model: "stub", api: "stub", stopReason: "stop", timestamp: 0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
  });
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  markOwned(path);
  addWebSession(id);
  return { id, path };
}
const toolResults = (path: string, name: string) =>
  readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l))
    .filter((e) => e.type === "message" && e.message.role === "toolResult" && e.message.toolName === name)
    .map((e) => ({ text: (e.message.content as { text?: string }[]).map((c) => c.text ?? "").join(""), isError: e.message.isError === true }));

type Chat = Awaited<ReturnType<typeof acquireChat>>;
const TEST_MODEL = {
  id: "stub", name: "stub", api: "stub", provider: "stub", baseUrl: "http://127.0.0.1:9", reasoning: false, input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100_000, maxTokens: 1000,
};
type StubReply = { toolCall: { name: string; arguments: Record<string, unknown> } } | void;
/** The chat's model calls, in order; each runs inside the run (its async context). Empty: plain "ok". */
const calls: Array<() => StubReply> = [];
function fakeRuns(chat: Chat): void {
  const session = piSession(chat) as unknown as {
    _modelRuntime: { hasConfiguredAuth(p: string): boolean };
    agent: { state: { model: unknown }; getApiKey: unknown; streamFunction: unknown };
  };
  session._modelRuntime.hasConfiguredAuth = () => true;
  session.agent.state.model = TEST_MODEL;
  session.agent.getApiKey = async () => "stub";
  session.agent.streamFunction = async () => {
    const call = calls.shift()?.()?.toolCall;
    const message = {
      role: "assistant", api: "stub", provider: "stub", model: "stub", timestamp: Date.now(),
      content: call ? [{ type: "toolCall", id: `tc-${Date.now()}-${Math.random()}`, name: call.name, arguments: call.arguments }] : [{ type: "text", text: "ok" }],
      stopReason: call ? "toolUse" : "stop",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    return { async *[Symbol.asyncIterator]() { yield { type: "done", reason: call ? "toolUse" : "stop", message }; }, result: async () => message };
  };
}
/** A chat socket; `notUser` marks one that isn't the user's (a script's, §app.access/your-click). */
const socket = (notUser = false) => ({
  send: (m: ChatServerMessage) => {
    if (m.type === "error") throw new Error(`chat error: ${m.message}`);
  },
  ...(notUser ? { notUser: true as const } : {}),
});
/** Hand `start` a run of `chat` with these model replies, and wait for the run to settle. */
async function runOf(chat: Chat, replies: Array<() => StubReply>, start: () => void): Promise<void> {
  calls.splice(0, calls.length, ...replies, () => undefined);
  await new Promise<void>((done) => {
    const off = piSession(chat).subscribe((e) => {
      if (e.type !== "agent_settled") return;
      off();
      done();
    });
    start();
  });
}
const rename = (name: string) => () => ({ toolCall: { name: CHAT_RENAME_TOOL, arguments: { name } } });

/** An ordinary chat, opened with its server-hosted tools served as the server serves them. */
async function ordinaryChat(): Promise<{ id: string; path: string; chat: Chat }> {
  const s = makeSession();
  setServedTools(await servedToolsForChat(s.path, s.id, () => undefined, null));
  const chat = await acquireChat(s.path, true);
  fakeRuns(chat);
  return { ...s, chat };
}

test("in an ordinary chat, a run the user's own typed message started renames the chat, recorded as the agent's", async () => {
  const { id, path, chat } = await ordinaryChat();
  await runOf(chat, [rename("Typed name")], () => chat.handle(socket(), { type: "prompt", text: "rename this chat" }));
  assert.deepEqual(toolResults(path, CHAT_RENAME_TOOL), [{ text: "Renamed this chat to “Typed name”.", isError: false }]);
  assert.equal(readSessionTitleRecords()[id]?.title, "Typed name");
  assert.equal(readSessionTitleRecords()[id]?.by, "agent");
});

test("a run nobody's typed message started is refused and changes nothing: a script's socket, a server-sent message", async () => {
  const { id, path, chat } = await ordinaryChat();
  const starts: Array<[string, () => void]> = [
    ["a socket that isn't the user's", () => chat.handle(socket(true), { type: "prompt", text: "rename this chat" })],
    ["a message the server sent (a wake-up's way in)", () => void chat.acceptPrompt("rename this chat", undefined, "server")],
  ];
  for (const [i, [what, start]] of starts.entries()) {
    await runOf(chat, [rename(`Not mine ${i}`)], start);
    assert.deepEqual(toolResults(path, CHAT_RENAME_TOOL)[i], { text: CHAT_RENAME_NOT_OWN, isError: true }, what);
    assert.equal(readSessionTitleRecords()[id], undefined, `${what}: nothing stored`);
  }
});

test("a chat with session powers: the user's typed message opens a turn both its limits and its own tracker know as the user's", async () => {
  setServedTools(null);
  const reader = { ...(parseProfile({ id: "rd", label: "Reader", icon: "eye", remove: [], grant: ["sessions.read"], singleton: false, overseerMayStart: false }) as object), source: "user" };
  const { path } = makeSession(reader);
  const chat = await acquireChat(path, true);
  fakeRuns(chat);
  assert.ok(chat.profileState?.run, "a powers chat has its run state");
  const seen: Array<{ powers: boolean; chat: boolean }> = [];
  const look = () => void seen.push({ powers: chat.profileState!.run!.attended(), chat: chat.userTurns?.ownMessage() ?? false });
  await runOf(chat, [look], () => chat.handle(socket(), { type: "prompt", text: "look around" }));
  await runOf(chat, [look], () => chat.handle(socket(true), { type: "prompt", text: "a script's look" }));
  assert.deepEqual(seen, [
    { powers: true, chat: true },
    { powers: false, chat: false },
  ]);
});
