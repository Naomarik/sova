// An Antigravity chat end to end in this process (pi, Sova's provider glue, the bridge, the relay, the stand-in agy):
// - agy's own loop calls Sova's tool and pi runs it (the result goes back only as the answer to agy's call);
// - a reply that breaks is never retried by pi (hard line 3), even with pi's auto-retry on in settings and an error
//   pi would retry for any other model; the reply ends with its error, agy got exactly one prompt, and the next
//   message the user sends is the next prompt;
// - after a restart the chat, read back from its file, carries on in the same agy conversation;
// - Edit from here (rewind), Regenerate and compaction are refused by the chat itself, with nothing written or sent. Workers may run on Antigravity, so the chat here is a worker on
// `antigravity-cli/gemini-4-neon`. Seen failing in a scratch copy without noRetryOnAntigravity (open.ts): pi retried,
// and the chat kept two failed replies.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-agy-chat-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "chat-homes");
const record = join(root, "agy-record.jsonl");
process.env.FAKE_AGY_RECORD = record;
// The relay's socket folder: a sandboxed run inherits an XDG_RUNTIME_DIR it can't see.
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
const sessionsDir = join(agentDir, "sessions", "--agy-chat--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
// pi's auto-retry ON, generously: an Antigravity chat must not use it anyway.
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: true, maxRetries: 3, baseDelayMs: 1 } }));
// Settings → Experimental's switch on, and agy's model list as a probe would have stored it.
writeFileSync(join(agentDir, "sova", "settings.json"), JSON.stringify({ version: 1, experimental: { antigravity: true } }));
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high"] }], contextWindow: 1048576, at: Date.now() }));
const project = join(root, "project");
mkdirSync(project, { recursive: true });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, setWorkerSpec, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { disposeAllAgyBridges } = await import("./bridge");
const { fakeAgyEvents, until } = await import("./fake-agy.test.helper");
const { ANTIGRAVITY_COMPACT_REFUSAL, ANTIGRAVITY_REWIND_REASON } = await import("../../shared/antigravity");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

const prompts = () => fakeAgyEvents(record).filter((e) => e.kind === "request" && e.method === "session/prompt");
const promptText = (e: { params?: Record<string, unknown> }) => ((e.params?.prompt as { text?: string }[]) ?? []).map((b) => b.text ?? "").join("\n");

test("a broken reply is never retried, the next message is the next prompt, and after a restart the same agy conversation carries on", async () => {
  const sid = "01a2b3c4-0000-7000-8000-0000000000a1";
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-00-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:00.000Z", cwd: project })}\n`);
  const ref = "antigravity-cli/gemini-4-neon";
  setWorkerSpec(path, {
    kind: "worker",
    parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" },
    cwd: project,
    model: ref,
    thinking: "low",
    builtins: null,
    extensions: [],
    flags: {},
    appendSystemPrompt: null,
    env: {},
    agentDir: null,
    lowered: true,
  } as never);
  const chat = await acquireChat(path, true);
  assert.equal(chat.harness.model()?.ref, ref);
  const seen: string[] = [];
  chat.attach({ send: (m: unknown) => void seen.push(JSON.stringify(m)), sendRaw: (j: string) => void seen.push(j) } as never);

  writeFileSync(join(project, "note.txt"), "NOTE-77\n");
  await chat.acceptPrompt(`read the note [fake-tool read {"path":"${join(project, "note.txt")}"}]`, undefined, "server").turn;
  const toolTurn = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { message?: { role: string; toolName?: string; content?: { type: string; text?: string }[] } }).filter((e) => e.message);
  assert.ok(toolTurn.some((e) => e.message!.role === "toolResult" && e.message!.toolName === "read"), "pi ran its read tool for agy");
  assert.match(toolTurn.filter((e) => e.message!.role === "assistant").map((e) => e.message!.content!.map((b) => b.text ?? "").join("")).join(""), /Fake tool result: [^]*NOTE-77/);
  assert.equal(prompts().length, 1, "the tool's result went back inside the same prompt");
  assert.ok(!promptText(prompts()[0]!).includes("NOTE-77"));

  await chat.acceptPrompt("start the work [fake-overloaded]", undefined, "server").turn;
  const entries = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; message?: { role: string; stopReason?: string; errorMessage?: string } });
  const replies = entries.filter((e) => e.type === "message" && e.message?.role === "assistant").map((e) => e.message!).filter((m) => m.stopReason === "error");
  assert.equal(replies.length, 1, "one reply, kept with its error");
  assert.equal(replies[0]!.stopReason, "error");
  assert.match(replies[0]!.errorMessage ?? "", /overloaded/);
  // The error ("503 … overloaded") is one pi retries for any other model: only the Antigravity rule kept it from
  // doing so here (the scratch-copy run in the header).
  assert.deepEqual(seen.filter((s) => /retry\.start|auto_retry_start|"retry"/.test(s)), [], "pi scheduled a retry");
  assert.equal(prompts().length, 2, "agy got one prompt for it");

  await chat.acceptPrompt("go on", undefined, "server").turn;
  const all = prompts();
  assert.equal(all.length, 3);
  assert.equal(promptText(all[2]!), "go on", "the next prompt is only the new message, never the broken reply");

  // A restart: the chat and its agy go; the chat opens again from its file alone.
  await disposeHeldChat(path, "test: restart");
  await disposeAllAgyBridges();
  const again = await acquireChat(path, true);
  await again.acceptPrompt("and now?", undefined, "server").turn;
  const events = fakeAgyEvents(record).filter((e) => e.kind === "request");
  const conversations = new Set(events.filter((e) => e.method === "session/prompt").map((e) => (e.params as { sessionId: string }).sessionId));
  assert.equal(conversations.size, 1, "every prompt went to the one agy conversation");
  assert.equal(events.filter((e) => e.method === "session/new").length, 1, "no new conversation was seeded");
  assert.equal(events.filter((e) => e.method === "session/load").length, 1, "the conversation was picked back up");
  assert.equal(promptText(prompts()[3]!), "and now?");
  const last = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { message?: { role: string; stopReason?: string; content?: { type: string; text?: string }[] } }).filter((e) => e.message?.role === "assistant").pop()!.message!;
  assert.equal(last.stopReason, "stop");
  assert.match(last.content!.map((b) => b.text ?? "").join(""), /\(gemini-4-neon, low\).*Answer to: and now\?/, "the model and thinking level were set again");

  // Going back in the conversation is refused by the chat itself, whoever asks (an old tab, a script, an agent's
  // chat action): nothing is written, agy is sent nothing.
  const file = readFileSync(path, "utf8");
  const userEntry = file.trim().split("\n").map((l) => JSON.parse(l) as { id?: string; message?: { role: string } }).find((e) => e.message?.role === "user")!.id!;
  const answers: Array<{ type: string; id?: string; message?: string }> = [];
  const client = { send: (m: unknown) => void answers.push(m as never), sendRaw: (j: string) => void answers.push(JSON.parse(j)) } as never;
  again.attach(client);
  const asks: Array<[Record<string, unknown>, string, string]> = [
    [{ type: "rewind", id: "r1", entryId: userEntry }, "rewind_refused", ANTIGRAVITY_REWIND_REASON],
    [{ type: "regenerate", id: "g1", entryId: userEntry }, "regenerate_refused", ANTIGRAVITY_REWIND_REASON],
    [{ type: "compact", id: "c1" }, "compact_refused", ANTIGRAVITY_COMPACT_REFUSAL],
  ];
  for (const [ask, refused, message] of asks) {
    again.handle(client, ask as never);
    await until(() => answers.some((a) => a.id === ask.id && /_refused$|^(rewound|regenerated|compacted)$/.test(a.type)), `${ask.type}'s answer`);
    const answer = answers.find((a) => a.id === ask.id && a.type.endsWith("_refused"));
    assert.deepEqual([answer?.type, answer?.message], [refused, message], `${ask.type}: ${JSON.stringify(answers.filter((a) => a.id === ask.id))}`);
  }
  assert.equal(readFileSync(path, "utf8"), file, "nothing was written");
  assert.equal(prompts().length, 4, "agy was sent nothing");
});

test("agy giving up on Google's 429 is stored as an error reply, not a finished one, and pi does not retry it", async () => {
  const sid = "01a2b3c4-0000-7000-8000-0000000000b2";
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-01-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:01.000Z", cwd: project })}\n`);
  setWorkerSpec(path, {
    kind: "worker",
    parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_02" },
    cwd: project,
    model: "antigravity-cli/gemini-4-neon",
    thinking: "low",
    builtins: null,
    extensions: [],
    flags: {},
    appendSystemPrompt: null,
    env: {},
    agentDir: null,
    lowered: true,
  } as never);
  const chat = await acquireChat(path, true);
  const seen: string[] = [];
  chat.attach({ send: (m: unknown) => void seen.push(JSON.stringify(m)), sendRaw: (j: string) => void seen.push(j) } as never);
  const before = prompts().length;
  await chat.acceptPrompt("count the files [fake-429]", undefined, "server").turn;
  const replies = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { type: string; message?: { role: string; stopReason?: string; errorMessage?: string; content?: { type: string; text?: string }[] } }).filter((e) => e.type === "message" && e.message?.role === "assistant").map((e) => e.message!);
  assert.equal(replies.length, 1, "one reply, kept");
  assert.equal(replies[0]!.stopReason, "error", "an error, so the chat reads Broken and a worker's run failed");
  assert.match(replies[0]!.errorMessage ?? "", /RESOURCE_EXHAUSTED \(code 429\)/);
  assert.ok(!(replies[0]!.content ?? []).some((b) => /RESOURCE_EXHAUSTED/.test(b.text ?? "")), "agy's error is not stored as reply text");
  assert.deepEqual(seen.filter((s) => /retry\.start|auto_retry_start|"retry"/.test(s)), [], "pi scheduled a retry");
  assert.equal(prompts().length, before + 1, "agy got one prompt");
});
