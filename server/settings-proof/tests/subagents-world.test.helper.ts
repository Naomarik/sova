/**
 * The subagents extension (pi-config/extensions/subagents/index.ts registerSubagents) in this process, for the worker
 * and team-member hand-off records: a fake pi (its tools captured, a real event bus, no flags) and a fake worker runner
 * that records each SpawnOptions and starts nothing. Every start is turned into its WorkerStart
 * (subagents/chat-worker.ts workerStartOf), what Sova's host is handed. Test code only: no process, no socket, no model.
 */
import { join } from "node:path";
import type { HandOffWorld } from "../../../shared/settings-kit/read-point";
import { PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER, PROOF_PI_SEER } from "../harness.test.helper";

const { registerSubagents } = await import("../../../pi-config/extensions/subagents/index.ts");
const { workerStartOf } = await import("../../../pi-config/extensions/subagents/chat-worker.ts");

/** The proof world's pi models, as the chat's model registry offers them; the chat runs on the first. */
const MODELS = [PROOF_PI_MODEL, PROOF_PI_OTHER, PROOF_PI_BASE, PROOF_PI_SEER].map((ref) => {
  const [provider, id] = ref.split("/") as [string, string];
  return { provider, id, name: id, input: id === "seer" ? ["text", "image"] : ["text"], reasoning: true };
});

export interface Spawned {
  /** Each start's WorkerStart, in order, ids and keys made stable. */
  starts: unknown[];
  /** The tool's answer text, or its refusal. */
  answer: string;
}

/**
 * One chat's extension instance in the world (made fresh per build, so nothing an earlier build left counts), its
 * tool `tool` called once with `params`. The model policy is the world's own file (the store `model-policy`).
 */
export async function spawnIn(world: HandOffWorld, tool: string, params: unknown): Promise<Spawned> {
  const tools = new Map<string, any>();
  const bus = new Map<string, Set<(data: unknown) => void>>();
  const opts: any[] = [];
  let seq = 0;
  const ctx: any = {
    cwd: world.project ?? world.agentDir,
    mode: "rpc",
    hasUI: false,
    thinkingLevel: "high",
    isIdle: () => true,
    model: { provider: MODELS[0]!.provider, id: MODELS[0]!.id },
    sessionManager: { getEntries: () => [], getSessionFile: () => join(world.agentDir, "sessions", "parent.jsonl"), getSessionId: () => "parent" },
    modelRegistry: { find: (p: string, m: string) => MODELS.find((x) => x.provider === p && x.id === m), getAvailable: () => MODELS },
    ui: { setStatus() {}, notify() {} },
  };
  registerSubagents(
    {
      events: {
        on(name: string, handler: (data: unknown) => void) {
          if (!bus.has(name)) bus.set(name, new Set());
          bus.get(name)!.add(handler);
          return () => bus.get(name)?.delete(handler);
        },
        emit(name: string, data: unknown) {
          for (const handler of bus.get(name) ?? []) handler(data);
        },
      },
      registerTool: (t: any) => tools.set(t.name, t),
      on() {},
      registerCommand() {},
      registerShortcut() {},
      registerFlag() {},
      getFlag: () => undefined,
      appendEntry() {},
      getAgentDir: () => world.agentDir,
      getActiveTools: () => ["read", "bash"],
      sendMessage() {},
      sendUserMessage() {},
    } as never,
    ((o: any, handlers: any) => {
      opts.push(o);
      return {
        ...o,
        status: "running",
        processAlive: true,
        usage: { input: 0, output: 0, turns: 0 },
        isFinished: () => false,
        isSettled: () => false,
        finalOutput: () => "",
        change: () => handlers.onChange?.(),
        steer: async () => ({ ok: true }),
        kill: async () => {},
        dispose: async () => {},
      };
    }) as never,
    {
      agentDir: world.agentDir,
      policyFile: join(world.agentDir, "model-policy.json"),
      sharedFolder: join(world.agentDir, "shared"),
      mailboxRoot: join(world.agentDir, "mailbox"),
      setTimer: (() => ({})) as never,
    },
  );
  let answer: string;
  try {
    const res = await tools.get(tool).execute("call", params, undefined, () => {}, ctx);
    answer = (res?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("\n");
  } catch (e) {
    answer = `refused: ${(e as Error).message}`;
  }
  const starts = opts.map((o) => {
    const id = `w${++seq}`;
    const start = workerStartOf({ ...o, id }, { sessionId: "parent", path: join(world.agentDir, "sessions", "parent.jsonl") }, `k${seq}`, () => join(world.agentDir, "sessions", "workers"));
    return start;
  });
  return { starts, answer };
}

/** Ids a start mints (team ids, member ids, worker ids in text): named by their order, so two builds compare. */
export function stableIds(v: unknown): unknown {
  const seen = new Map<string, string>();
  const text = JSON.stringify(v) ?? "null";
  const out = text.replace(/\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{12,}|(?:ag|tm|team|w|i)_[0-9a-z]{2,})\b/g, (m) => {
    if (!seen.has(m)) seen.set(m, `<id${seen.size + 1}>`);
    return seen.get(m)!;
  });
  return JSON.parse(out);
}
