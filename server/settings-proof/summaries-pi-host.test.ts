// Run: pnpm test server/settings-proof/summaries-pi-host.test.ts
// Settings → Summaries' summary-line models, proven where the topic-outline extension reads them as a pi session
// starts (pi-config/extensions/topic-outline/index.ts): the one place of Summaries' proof that drives a pi-config
// extension, on a stand-in pi host. It lives in a test file of its own because the harness boundary allows that host
// only in a test (§app.harness/boundary): the binding (settings-proof/bindings/summaries.test.helper.ts) names this file
// for that place, and settings-proof/bindings.test.ts checks this file holds the proveOnePlace call below.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";
import { pathWithoutClaude } from "../testing/path-without-claude";

type Line = { primary: { backend: string; model: string }; fallback: { backend: string; model: string } | null };

// ---- the summary line: what a session's topic outline asks --------------------------------------------------

/**
 * A session as pi starts one, with the topic-outline extension (pi-config/extensions/topic-outline/index.ts)
 * registered on a stand-in host: its session_start reads the summary-line models then (config.ts loadConfig) and
 * builds the chain it keeps. The chain's model calls are the outer port: the session's model registry, recorded,
 * answering an outline (so the chain stops at the model it asked first, and never reaches a `claude` run).
 */
interface OutlineSession {
  fire(event: string): Promise<void>;
  asked: string[];
  /** Completions answered in the current run: the first one refuses, as a primary that can't answer. */
  answered: number;
}
let outlined = 0;
async function anOutlineSession(env: ProofEnv): Promise<OutlineSession> {
  const { default: topicOutline } = await import("../../pi-config/extensions/topic-outline/index.ts");
  const { HEADLESS_FLAG } = await import("../../pi-config/extensions/topic-outline/policy.ts");
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
  const pi = {
    on: (event: string, fn: (event: unknown, ctx: unknown) => unknown) => void handlers.set(event, [...(handlers.get(event) ?? []), fn]),
    registerFlag: () => {},
    registerCommand: () => {},
    registerShortcut: () => {},
    events: { on: () => () => {}, emit: () => {} },
    getFlag: (name: string) => name === HEADLESS_FLAG,
    appendEntry: () => {},
  };
  topicOutline(pi as never);
  const id = `proof-outline-${++outlined}`;
  const at = new Date().toISOString();
  const say = (n: number, role: "user" | "assistant", text: string) => ({ type: "message", id: `e${n}`, parentId: n ? `e${n - 1}` : null, timestamp: at, message: { role, content: [{ type: "text", text }], timestamp: Date.now() } });
  const entries = [say(0, "user", "make the header smaller"), say(1, "assistant", "Done: the header is 48px now."), say(2, "user", "and the footer"), say(3, "assistant", "The footer is 40px.")];
  const asked: string[] = [];
  const ctx = {
    cwd: join(env.agentDir, "proof-cwd"),
    mode: "rpc",
    hasUI: false,
    isProjectTrusted: () => false,
    ui: { setStatus: () => {}, notify: () => {} },
    sessionManager: { getBranch: () => entries, buildContextEntries: () => entries, getLeafId: () => "e3", getSessionId: () => id, getSessionFile: () => undefined },
    modelRegistry: {
      find: (provider: string, model: string) => (asked.push(`${provider}/${model}`), { provider, id: model }),
      hasConfiguredAuth: () => true,
      // The first model a run asks can't answer, so the chain goes on to the next; any later one answers an outline.
      complete: async () =>
        session.answered++ === 0
          ? { content: [], stopReason: "error", errorMessage: "the provider refused (settings proof)" }
          : { content: [{ type: "text", text: JSON.stringify({ now: "Resizing the header and footer", overall: "Smaller header and footer" }) }], stopReason: "stop" },
    },
  };
  const fire = async (event: string) => {
    for (const fn of handlers.get(event) ?? []) await fn({}, ctx);
  };
  const session: OutlineSession = { fire, asked, answered: 0 };
  await fire("session_start");
  return session;
}
/**
 * A turn of that session settles: its outline's next run (after the extension's debounce, on mock timers). The
 * models its chain asked, in order: the first refuses, so a fallback is asked too.
 */
async function outlineAsks(s: OutlineSession): Promise<string[]> {
  const before = s.asked.length;
  s.answered = 0;
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await s.fire("agent_settled");
    mock.timers.tick(60_000);
  } finally {
    mock.timers.reset();
  }
  // The run's model calls resolve at once: a few turns of the event loop let it reach the end of its chain.
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
  return s.asked.slice(before);
}

process.env.PATH = pathWithoutClaude();
mkdirSync(join(scratchAgentDir, "sessions", "live"), { recursive: true });
await import("../testing/in-process-chats");
const { SETTINGS } = await import("../../shared/settings");
const { proveOnePlace } = await import("./engine.test.helper");
const { SUMMARIES_BINDINGS } = await import("./bindings/summaries.test.helper");
const { proofEnv } = await import("./harness.test.helper");
const { disposeAllChats } = await import("../chat-manager");
const env = await proofEnv(scratchAgentDir);
after(async () => {
  await disposeAllChats();
  dropScratchAgentDir();
});

test("summaries.line-models is followed by a pi session's topic outline as it starts", async () => {
  const fails = await proveOnePlace(SETTINGS["summaries.line-models"], "summaries", "pi-config/extensions/topic-outline/index.ts", SUMMARIES_BINDINGS["summaries.line-models"] as SettingBinding, {
    seam: "pi-config/extensions/topic-outline/index.ts session_start (config.ts loadConfig → its chain) → the models a summary run asks",
    observe: async (env) => outlineAsks(await anOutlineSession(env)),
    // The primary, then the fallback (a Claude Code one is refused at the gate here, so it asks no model).
    expect: (v: Line) => [v.primary.model, ...(v.fallback?.backend === "pi" ? [v.fallback.model] : [])],
    // A session started before the save keeps the chain it started with.
    opened: { take: anOutlineSession, observe: (h) => outlineAsks(h as OutlineSession) },
  }, env);
  assert.deepEqual(fails, []);
});
