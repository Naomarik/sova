// A new chat while Settings → Experimental's Antigravity switch is off, in a chat process that has never held an
// Antigravity chat (as a new chat's own process is), with the user's saved default model still on Antigravity: the
// chat opens on another model or none, never on antigravity-cli, and agy is never started, not even by a send; the
// same for an empty chat file whose own model_change names antigravity-cli; and no picker list offers Antigravity.
// (A chat that already has messages on Antigravity keeps its model: switch-off.integration.test.ts.) Seen failing with
// the switch on (the chat opened on antigravity-cli/gemini-4-neon), and the empty file's case with open.ts as it was
// before only a chat with messages kept its Antigravity model.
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
const { listModels, listRegistryModels } = await import("../models");

before(async () => {
  await warmChatRuntime();
});
after(async () => {
  await disposeAllChats();
  await disposeAllAgyBridges();
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
/** A new chat file: its header, then any `entries` (no message). */
function newChatFile(entries: object[] = []): string {
  const sid = `01a2b3c4-0000-7000-8000-0000000000d${++n}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-06T00-00-0${n}-000Z_${sid}.jsonl`));
  writeFileSync(path, [{ type: "session", version: 3, id: sid, timestamp: "2026-12-06T00:00:00.000Z", cwd: project }, ...entries].map((e) => `${JSON.stringify(e)}\n`).join(""));
  return path;
}

test("with the switch off, a new chat never opens on Antigravity (saved default or its own empty file), never starts agy, and no picker offers it", async () => {
  const cases: Array<[string, string]> = [
    ["the saved default", newChatFile()],
    ["an empty file's model_change", newChatFile([{ type: "model_change", id: "mc000001", parentId: null, timestamp: "2026-12-06T00:00:01.000Z", provider: "antigravity-cli", modelId: "gemini-4-neon" }])],
  ];
  for (const [what, path] of cases) {
    const chat = await acquireChat(path, true);
    const ref = chat.harness.model()?.ref ?? "";
    assert.ok(!ref.startsWith("antigravity-cli/"), `${what}: the new chat opened on ${ref}`);
    // A send on whatever it fell back to (here no model has a key, so it ends with an error): agy is not involved.
    await chat.acceptPrompt("hello", undefined, "server").turn.catch(() => undefined);
  }
  assert.deepEqual(fakeAgyEvents(record).filter((e) => e.kind === "start"), [], "agy was started");
  assert.deepEqual((await listModels()).filter((m) => m.provider === "antigravity-cli"), []);
  assert.deepEqual((await listRegistryModels()).filter((m) => m.provider === "antigravity-cli"), []);
});
