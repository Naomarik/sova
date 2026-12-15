// Test-only: a design's session as its chat process opens it, for the provider-gate*.integration.test.ts files. The
// worker's spec is the Lookbook's own (specFor), built by the worker build on this process's model runtime, and a
// stand-in answers for each provider: an HTTP server, and the fake `claude`. Importing it makes a throwaway agent dir;
// each file warms the runtime itself, since a provider once gated on it stays gated for the process's life.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { linkPiConfigExtensions } from "../testing/agent-dir";

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-design-gate-")));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
const loginDir = join(root, "claude");
mkdirSync(loginDir, { recursive: true });
writeFileSync(join(loginDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "fake", refreshToken: "fake", expiresAt: Date.now() + 8 * 3600_000 } }));
process.env.CLAUDE_CONFIG_DIR = loginDir;

/** One line per request a provider was sent, whichever stand-in took it. */
const recordFile = join(root, "requests.jsonl");
process.env.FAKE_CLAUDE_RECORD = recordFile;
const sent = (): number => (existsSync(recordFile) ? readFileSync(recordFile, "utf8").split("\n").filter(Boolean).length : 0);
const standIn = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    appendFileSync(recordFile, `${JSON.stringify({ url: req.url })}\n`);
    // Nothing a design needs to land: only that its request was sent.
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "stand-in", code: "stand_in" } }));
  });
});
await new Promise<void>((r) => standIn.listen(0, "127.0.0.1", r));
const baseUrl = `http://127.0.0.1:${(standIn.address() as { port: number }).port}/v1`;

const sessionsDir = join(agentDir, "sessions", "--design-gate--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ retry: { enabled: false }, transport: "sse" }));
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { zai: { baseUrl, apiKey: "stand-in" }, "openai-codex": { baseUrl } } }));
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const access = `${b64({ alg: "none" })}.${b64({ "https://api.openai.com/auth": { chatgpt_account_id: "acct" } })}.sig`;
writeFileSync(join(agentDir, "auth.json"), JSON.stringify({ "openai-codex": { type: "oauth", access, refresh: "fake", expires: Date.now() + 8 * 3600_000, accountId: "acct" } }), { mode: 0o600 });

await import("../testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, getModelRuntime, setWorkerSpec, warmChatRuntime } = await import("../chat-manager");
const { canonicalPath } = await import("../paths");
const { acquireSlot, queueSnapshot } = await import("../../pi-config/extensions/provider-limits/gate.ts");
const { specFor } = await import("./batch");
const { DESIGN_DIRECTIONS } = await import("../../pi-config/extensions/mode/design-guide.ts");

/** The warm-up a chat process does before it opens its chat. */
export const warm = (): Promise<void> => warmChatRuntime();
after(async () => {
  await disposeAllChats();
  standIn.close();
  rmSync(root, { recursive: true, force: true });
});

async function until(what: string, ok: () => boolean): Promise<void> {
  const end = Date.now() + 20_000;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

let n = 0;
/** A design's session on `model`, opened; `turn(limitKey)` sends it a message while its provider's one slot is taken and
    proves the request waits under the session's id, then goes out once; `free()` sends one nothing holds back. */
export async function openDesign(model: string) {
  n++;
  const sid = `01a2b3c4-0000-7000-8000-0000000000${String(n).padStart(2, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-12-01T00-00-00-000Z_${sid}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id: sid, timestamp: "2026-12-01T00:00:00.000Z", cwd: root })}\n`);
  setWorkerSpec(path, specFor({ sessionId: "p", path: "/p.jsonl" }, { label: "A", direction: DESIGN_DIRECTIONS[0]!.name, model, route: "tool", vision: false }, root, "none"));
  const chat = await acquireChat(path, true);
  assert.equal(chat.harness.model()?.ref, model);
  return {
    async free(): Promise<void> {
      const had = sent();
      await chat.acceptPrompt("Go on.", undefined, "server").turn;
      assert.ok(sent() > had, `${model}: sent with nothing to wait for`);
    },
    async turn(limitKey: string): Promise<void> {
      const taken = await acquireSlot(limitKey, { agentDir, kind: "background" });
      assert.ok(taken, `${limitKey} has a limit`);
      try {
        const had = sent();
        const turn = chat.acceptPrompt("Write the page.", undefined, "server").turn;
        const queue = () => queueSnapshot(agentDir).find((q) => q.provider === limitKey);
        const mine = () => queue()?.waiting.filter((w) => w.sessionId === sid) ?? [];
        await until(`${model} waits or is sent`, () => mine().length > 0 || sent() > had);
        assert.equal(sent(), had, `${model}: nothing is sent while its provider is full`);
        assert.deepEqual(mine().map((w) => w.kind), ["background"], `${model} waits once, under its own session id, as a worker`);
        taken.release();
        // With one slot in all, a request that claimed a second would wait for itself and never end.
        await Promise.race([turn, new Promise((_, no) => setTimeout(() => no(new Error(`${model}: its turn never ended`)), 20_000).unref())]);
        assert.ok(sent() > had, `${model}: sent once the slot is free`);
        assert.deepEqual([queue()?.inUse ?? 0, mine().length], [0, 0], "its slot goes back when the reply ends");
      } finally {
        taken.release();
      }
    },
    async close(): Promise<void> {
      await disposeHeldChat(path, "test: done");
      setWorkerSpec(path, null);
    },
  };
}

export async function waitsForItsProvider(limitKey: string, model: string): Promise<void> {
  const design = await openDesign(model);
  try {
    await design.turn(limitKey);
  } finally {
    await design.close();
  }
}

/** A model of the provider this pi ships, whichever it lists. */
async function shipped(provider: string): Promise<string> {
  const m = (await getModelRuntime()).getModels(provider)[0];
  assert.ok(m, `pi lists a model of ${provider}`);
  return `${provider}/${m.id}`;
}

/** Each limit's key, with a model it holds: a pi provider, Claude Code and OpenAI Codex. */
export const PROVIDERS: readonly (readonly [limitKey: string, model: () => Promise<string>])[] = [
  ["zai", () => shipped("zai")],
  ["claude-code", async () => "claude-code-cli/claude-haiku-5-5"],
  ["openai-codex", () => shipped("openai-codex")],
];

export const setLimits = (limits: Record<string, number>): void => writeFileSync(join(agentDir, "provider-limits.json"), JSON.stringify({ version: 1, limits }));
/** One slot each. */
export const ALL = { zai: 1, "claude-code": 1, "openai-codex": 1 };
