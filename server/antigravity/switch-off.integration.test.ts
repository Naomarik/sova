// An Antigravity chat while Settings → Experimental's switch is off (§app/antigravity-provider/switch), end to end in
// this process (pi, Sova's provider glue, the bridge, the stand-in agy). The chat stays on its own model, read from
// its file: it is never moved onto another model behind the user's back (which would hand its whole history to that
// model, and which an Antigravity chat could never undo). A send is refused with the switch-off sentence before agy
// is asked anything, and no picker offers an Antigravity model while the switch is off.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-agy-off-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "chat-homes");
const record = join(root, "agy-record.jsonl");
process.env.FAKE_AGY_RECORD = record;
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
const sessionsDir = join(agentDir, "sessions", "--agy-off--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
const settingsFile = join(agentDir, "sova", "settings.json");
const setSwitch = (on: boolean) => writeFileSync(settingsFile, JSON.stringify({ version: 1, experimental: { antigravity: on } }));
setSwitch(true);
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "medium", "high"] }], contextWindow: 1048576, at: Date.now() }));
const project = join(root, "project");
mkdirSync(project, { recursive: true });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { disposeAllAgyBridges } = await import("./bridge");
const { fakeAgyEvents } = await import("./fake-agy.test.helper");
const { reapplyAntigravityModels } = await import("../harness/pi/antigravity");
const { listModels, listRegistryModels } = await import("../models");
const { ANTIGRAVITY_SWITCHED_OFF } = await import("../../shared/antigravity");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

const REF = "antigravity-cli/gemini-4-neon";
const prompts = () => fakeAgyEvents(record).filter((e) => e.kind === "request" && e.method === "session/prompt");
type Entry = { type: string; provider?: string; modelId?: string; message?: { role: string; stopReason?: string; errorMessage?: string } };
const entries = (path: string): Entry[] => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Entry);
function newChatFile(n: number): string {
  const sid = `01a2b3c4-0000-7000-8000-00000000${String(n).padStart(4, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-0${n}-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:00.000Z", cwd: project })}\n`);
  return path;
}

test("with the switch off an Antigravity chat reopens on its own model, refuses to send, and no picker offers Antigravity", async () => {
  // A chat on Antigravity with one reply, while the switch is on.
  const path = newChatFile(1);
  const chat = await acquireChat(path, true);
  await chat.setModelRef(REF, { save: true });
  await chat.acceptPrompt("hello", undefined, "server").turn;
  assert.equal(prompts().length, 1);
  assert.equal(entries(path).filter((e) => e.message?.role === "assistant").pop()?.message?.stopReason, "stop");
  const modelChanges = entries(path).filter((e) => e.type === "model_change");

  // The switch goes off (the server re-applies the provider after a flip), and the chat opens again from its file.
  setSwitch(false);
  await reapplyAntigravityModels();
  await disposeHeldChat(path, "test: reopen with the switch off");
  await disposeAllAgyBridges();
  const again = await acquireChat(path, true);
  assert.equal(again.harness.model()?.ref, REF, "the chat is still on its Antigravity model");
  assert.deepEqual(entries(path).filter((e) => e.type === "model_change"), modelChanges, "no model was written over the chat's own");

  // A send is refused with the switch-off sentence, and agy is not asked.
  await again.acceptPrompt("are you there?", undefined, "server").turn;
  const reply = entries(path).filter((e) => e.message?.role === "assistant").pop()!.message!;
  assert.equal(reply.stopReason, "error");
  assert.ok((reply.errorMessage ?? "").includes(ANTIGRAVITY_SWITCHED_OFF), reply.errorMessage);
  assert.equal(prompts().length, 1, "agy got no prompt");
  assert.equal(again.harness.model()?.ref, REF, "still on its own model after the refused send");

  // Nothing offers an Antigravity model while the switch is off: the pickers' lists, and a chat's own model pick.
  assert.deepEqual((await listModels()).filter((m) => m.provider === "antigravity-cli"), []);
  assert.deepEqual((await listRegistryModels()).filter((m) => m.provider === "antigravity-cli"), []);
  // (A chat's own pick: refused with the sentence. Which model a new chat opens on is its default's business.)
  const fresh = await acquireChat(newChatFile(2), true);
  await assert.rejects(fresh.setModelRef(REF), (err: Error) => err.message.includes(ANTIGRAVITY_SWITCHED_OFF));
});
