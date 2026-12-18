// Run: pnpm test:int server/settings-proof/summaries-pi.integration.test.ts
// Settings → Summaries' summary-line models, proven where the topic-outline extension reads them as a pi session
// starts (pi-config/extensions/topic-outline/index.ts): real chats the chat manager opens in this process, with this
// tree's pi-config extensions linked into the scratch agent dir, so topic-outline loads at session_start as it does in
// a Sova chat. The chat's own turns are scripted (ScriptedModel); the summary run's model calls go through pi's model
// registry to a recording stand-in provider on a loopback port (the integration tier), which refuses the first call
// of each run (a primary that can't answer, so the chain goes on to its fallback) and answers any later one with an
// outline. What is proven: the models a summary run asks, in order. The binding (bindings/summaries.test.helper.ts)
// names this file for that place, and settings-proof/bindings.test.ts checks this file holds the proveOnePlace call.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, test } from "node:test";
import { piSession } from "../harness/pi/testing/handle";
import { ScriptedModel, scriptedModelsJson } from "../harness/pi/testing/scripted-model";
import { linkPiConfigExtensions } from "../testing/agent-dir";
import { pathWithoutClaude } from "../testing/path-without-claude";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

type Line = { primary: { backend: string; model: string }; fallback: { backend: string; model: string } | null };

for (const k of Object.keys(process.env)) if (/_API_KEY$|_AUTH_TOKEN$/.test(k)) delete process.env[k];
process.env.PATH = pathWithoutClaude();

// ---- the stand-in provider: every pi model a summary line may name, recorded ------------------------------------

/** The models asked since the last `reset`, as "<provider>/<model>"; the first call after a reset is refused. */
const asked: string[] = [];
const standIn = createServer((req: IncomingMessage, res: ServerResponse) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const provider = (req.url ?? "").split("/")[1] ?? "";
    const model = (JSON.parse(body || "{}") as { model?: string }).model ?? "";
    asked.push(`${provider}/${model}`);
    if (asked.length === 1) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "the provider refused (settings proof)", type: "invalid_request_error" } }));
      return;
    }
    const outline = JSON.stringify({ now: "Resizing the header and footer", overall: "Smaller header and footer" });
    const chunk = (delta: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: "proof", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(chunk({ role: "assistant", content: outline }, null) + chunk({}, "stop") + "data: [DONE]\n\n");
  });
});
await new Promise<void>((r) => standIn.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(standIn.address() as AddressInfo).port}`;
const provider = (name: string, ids: string[]) => ({
  baseUrl: `${base}/${name}/v1`,
  api: "openai-completions",
  apiKey: "proof-key",
  compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
  models: ids.map((id) => ({ id, name: id, reasoning: false, input: ["text"], contextWindow: 32000, maxTokens: 4000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } })),
});

// The proof's pi models (harness.test.helper.ts PROOF_PI_*) and the default line's primary, all at the stand-in; the
// chats' own model is the scripted one. Written before anything loads pi's model runtime (proofEnv keeps it).
const agentDir = scratchAgentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);
writeFileSync(
  join(agentDir, "models.json"),
  JSON.stringify({ providers: { ...scriptedModelsJson().providers, "proof-pi": provider("proof-pi", ["thinker", "plain", "base"]), "ollama-cloud": provider("ollama-cloud", ["deepseek-v4.1-flash"]) } }),
);
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));

await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const cm = await import("../chat-manager");
const { markOwned } = await import("../write-guard");
const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { SUMMARIES_BINDINGS } = await import("./bindings/summaries.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const env = await proofEnv(agentDir);
after(async () => {
  await cm.disposeAllChats();
  await new Promise<void>((r) => standIn.close(() => r()));
  dropScratchAgentDir();
});

// ---- a Sova chat and its summary runs ---------------------------------------------------------------------------

type Chat = Awaited<ReturnType<typeof cm.acquireChat>>;
const cwd = join(agentDir, "proof-cwd");
const sessionsDir = join(agentDir, "sessions", "--proof-cwd--");
mkdirSync(cwd, { recursive: true });
mkdirSync(sessionsDir, { recursive: true });

/** The topic-outline statuses the chat sent its page, in order. */
interface OutlineChat {
  chat: Chat;
  statuses: string[];
}
let seq = 0;
/** A new Sova chat, held: topic-outline's session_start has read the summary line (config.ts loadConfig) and built its chain. */
async function anOutlineChat(): Promise<OutlineChat> {
  const id = `01b7d000-0000-7000-8000-${String(++seq).padStart(12, "0")}`;
  const path = join(sessionsDir, `2026-12-18T00-00-${String(seq).padStart(2, "0")}-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-12-18T00:00:00.000Z", cwd })}\n`);
  markOwned(path);
  const chat = await cm.acquireChat(path);
  const statuses: string[] = [];
  const take = (m: unknown) => {
    const r = (m as { type?: string; request?: { method?: string; statusKey?: string; statusText?: string } }).request;
    if ((m as { type?: string }).type === "ui_request" && r?.method === "setStatus" && r.statusKey === "topic-outline") statuses.push(r.statusText ?? "");
  };
  chat.attach({ send: take, sendRaw: (j: string) => take(JSON.parse(j)) } as never);
  return { chat, statuses };
}

async function until(cond: () => boolean, what: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * One turn of the chat settles, and with it a summary run (the outline runs at once after each turn: the binding's
 * prepare). The run's end is its last status: the one after the status that says it is outlining (its `finally`).
 * The models its chain asked, in order.
 */
async function outlineAsks(c: OutlineChat): Promise<string[]> {
  asked.length = 0;
  const from = c.statuses.length;
  new ScriptedModel().attach(piSession(c.chat)).reply({ text: "Done: the header is 48px now." });
  const settled = new Promise<void>((done) => {
    const off = cm.onChatEvent((e) => {
      if (e.chatId === c.chat.path && e.type === "settled") {
        off();
        done();
      }
    });
  });
  c.chat.handle({ send: () => {} }, { type: "prompt", text: "make the header smaller" });
  await settled;
  const outlining = () => c.statuses.slice(from).findIndex((s) => s.includes("outlining"));
  await until(() => outlining() >= 0 && c.statuses.length > from + outlining() + 1, "the summary run's end");
  return [...asked];
}

test("summaries.line-models is followed by a Sova chat's topic outline as it starts", async () => {
  const binding = SUMMARIES_BINDINGS["summaries.line-models"] as SettingBinding;
  const fails = await proveOnePlace(SETTINGS["summaries.line-models"], "summaries", "pi-config/extensions/topic-outline/index.ts", {
    ...binding,
    // The outline runs at once after each turn (topic-outline.json's documented trigger, a key the save keeps).
    prepare: async (e: ProofEnv) => {
      await binding.prepare?.(e);
      writeFileSync(join(e.agentDir, "topic-outline.json"), JSON.stringify({ trigger: { debounceMs: 0, minNewMessages: 1 } }));
    },
  }, {
    seam: "pi-config/extensions/topic-outline/index.ts session_start in a Sova chat (config.ts loadConfig → its chain) → the models its summary run asks pi's registry for",
    observe: async () => outlineAsks(await anOutlineChat()),
    // The primary, then the fallback (a Claude Code one is refused at the gate here, so it asks no model).
    expect: (v: Line) => [v.primary.model, ...(v.fallback?.backend === "pi" ? [v.fallback.model] : [])],
    // A chat started before the save keeps the chain it started with.
    opened: { take: anOutlineChat, observe: (h) => outlineAsks(h as OutlineChat) },
  }, env);
  assert.deepEqual(fails, []);
});
