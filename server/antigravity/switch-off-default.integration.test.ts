// A new chat while Settings → Experimental's Antigravity switch is off, in a chat process that has never held an
// Antigravity chat (as a new chat's own process is), with the user's saved default model still on Antigravity: the
// chat opens on another model or none, never on antigravity-cli, and agy is never started, not even by a send.
// (A chat that already has messages on Antigravity keeps its model: switch-off.integration.test.ts.) Seen failing with
// the switch on: the chat opened on antigravity-cli/gemini-4-neon.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-agy-default-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "chat-homes");
const record = join(root, "agy-record.jsonl");
process.env.FAKE_AGY_RECORD = record;
if (process.env.XDG_RUNTIME_DIR && !existsSync(process.env.XDG_RUNTIME_DIR)) process.env.XDG_RUNTIME_DIR = mkdtempSync(join(tmpdir(), "xdg-"));
const sessionsDir = join(agentDir, "sessions", "--agy-default--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
// The default saved while the switch was on; the switch is off now; agy's model list is still stored.
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "antigravity-cli", defaultModel: "gemini-4-neon", retry: { enabled: false } }));
writeFileSync(join(agentDir, "sova", "settings.json"), JSON.stringify({ version: 1, experimental: { antigravity: false } }));
writeFileSync(join(agentDir, "sova", "antigravity-models.json"), JSON.stringify({ models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon", efforts: ["low", "high"] }], contextWindow: 1048576, at: Date.now() }));
const project = join(root, "project");
mkdirSync(project, { recursive: true });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { disposeAllAgyBridges } = await import("./bridge");
const { fakeAgyEvents } = await import("./fake-agy.test.helper");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

test("with the switch off, a new chat never opens on a saved Antigravity default, and a send never starts agy", async () => {
  const sid = "01a2b3c4-0000-7000-8000-0000000000d1";
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-00-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:00.000Z", cwd: project })}\n`);
  const chat = await acquireChat(path, true);
  const ref = chat.harness.model()?.ref ?? "";
  assert.ok(!ref.startsWith("antigravity-cli/"), `the new chat opened on ${ref}`);
  // A send on whatever it fell back to (here no model has a key, so it ends with an error): agy is not involved.
  await chat.acceptPrompt("hello", undefined, "server").turn.catch(() => undefined);
  assert.deepEqual(fakeAgyEvents(record).filter((e) => e.kind === "start"), [], "agy was started");
});
