/**
 * Settings → Memory, proven (shared/settings/memory.ts). Saved as the screen's footer saves it: the settings as
 * loaded (GET /api/settings/memory), one slot changed, through PUT /api/settings/memory. The places, each a real
 * chat held in this process (its pi runtime with the memory extension, server/harness/pi/memory.ts), driven by a
 * message as a page sends one; its model's address answers nothing, so a turn fails offline once its request is
 * sent, and the message stays:
 * - the summarizer and its fallback: the model a chat's memory asks to summarize a message too long to keep whole
 *   (server/memory/chat.ts summarizeForChat, read at each summary), pi's model runtime's completion recorded;
 * - the sizes: the budget a turn is given (the extension's context hook → MemoryEngine.turnView's size, UniiChat) and
 *   the one a compaction is given (its session_before_compact → compactionSummary's size, Zoomable), recorded at the
 *   engine as the hook hands it over; the outline's own report of the size is only a read (the coordinator's ruling);
 * - the type new chats start on: the type a chat with no choice of its own runs at its turn, the load a scheduled
 *   run's playbook block takes into it (server/schedule-routes.ts payloadFor), and the outline of such a chat no one
 *   holds (GET /api/memory).
 * Every place is a chat with memory on: an ordinary chat (its mode's memory), the Overseer's conversation and a
 * project overseer's (their own switch, on by default). Claude Code is off in this world (Settings → Models), so the
 * default summarizer is skipped at its gate and never runs `claude`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { MemorySettings, WorkerChoice } from "../../../shared/protocol";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

/** Save one slot of the form as its footer does: the settings as loaded, that slot changed. */
async function saveMemory(env: ProofEnv, change: (s: MemorySettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/memory")).json()) as { settings: MemorySettings };
  const s = structuredClone(info.settings);
  change(s);
  const res = await env.request("/api/settings/memory", json("PUT", s));
  generation++;
  return res;
}

type Engine = import("../../memory/engine").MemoryEngine;
/** Each size the memory extension handed the engine, by engine: a turn's (UniiChat) and a compaction's (Zoomable). */
const handed: { engine: Engine; at: "turn" | "compaction"; size: number }[] = [];
/** Each summary pi's model runtime was asked for: its model, its reasoning, its prompt. */
const asked: { model: string; effort: string; prompt: string }[] = [];
const worlds = new WeakMap<ProofEnv, Promise<void>>();
/** This world, once: the default model the proof's own, Claude Code off, every compaction possible, the recorders on. */
function memoryWorld(env: ProofEnv): Promise<void> {
  let w = worlds.get(env);
  if (!w) {
    w = (async () => {
      mkdirSync(cwdOf(env), { recursive: true });
      // A turn the stand-in refuses ends at once (no retry); a compaction keeps almost nothing, so each one asked has a part to compact.
      writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false }, compaction: { enabled: false, keepRecentTokens: 10 } }));
      writeFileSync(join(env.agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: ["claude-code"], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
      const rt = (await (await import("../../harness/pi/open")).getModelRuntime()) as unknown as {
        completeSimple(model: { provider: string; id: string }, ctx: unknown, opts?: unknown): Promise<unknown>;
      };
      rt.completeSimple = async (model, ctx, opts) => {
        asked.push({ model: `${model.provider}/${model.id}`, effort: (opts as { reasoning?: string } | undefined)?.reasoning ?? "off", prompt: JSON.stringify(ctx) });
        return { content: [{ type: "text", text: "Proof summary." }], stopReason: "stop", usage: { input: 1, output: 1 } };
      };
      const { MemoryEngine } = await import("../../memory/engine");
      const turnView = MemoryEngine.prototype.turnView;
      MemoryEngine.prototype.turnView = function (this: Engine, branch, size, promptBytes) {
        handed.push({ engine: this, at: "turn", size });
        return turnView.call(this, branch, size, promptBytes);
      };
      const compactionSummary = MemoryEngine.prototype.compactionSummary;
      MemoryEngine.prototype.compactionSummary = function (this: Engine, branch, keptAt, size) {
        handed.push({ engine: this, at: "compaction", size });
        return compactionSummary.call(this, branch, keptAt, size);
      };
    })();
    worlds.set(env, w);
  }
  return w;
}
const cwdOf = (env: ProofEnv) => join(env.agentDir, "proof-memory-cwd");

// ---- the chats ---------------------------------------------------------------------------------------------

type Where = "chat" | "overseer" | "project-overseer";
/** A chat of `where`'s kind, held open as a page holds the chat it shows: an ordinary one with memory on (and its type, if it chose one), or an overseer's current conversation. */
async function aChat(env: ProofEnv, where: Where, type?: "uniichat" | "zoomable"): Promise<string> {
  await memoryWorld(env);
  let path: string;
  if (where === "chat") {
    const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env) }));
    const out = (await res.json()) as { path?: string; error?: string };
    if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
    path = out.path;
    const on = await env.request(`/api/mode?path=${encodeURIComponent(path)}`, json("POST", { mode: "normal", minorModes: ["memory"], ...(type ? { memory: { type } } : {}) }));
    if (!on.ok) throw new Error(`memory on: ${on.status} ${await on.text()}`);
  } else {
    path = where === "overseer" ? (await (await import("../../overseer")).ensureOverseer()).path : (await (await import("../../project-overseer")).ensureProjectOverseer(await projectId(env))).path;
    if (type) {
      const route = where === "overseer" ? "/api/overseer/memory" : `/api/projects/${encodeURIComponent(await projectId(env))}/overseer/memory`;
      const res = await env.request(route, json("PUT", { on: true, type }));
      if (!res.ok) throw new Error(`its memory switch: ${res.status} ${await res.text()}`);
    }
  }
  const { acquireChat } = await import("../../chat-manager");
  await acquireChat(path);
  // An overseer runs on the proof's own model, so its turn's request is made (and fails offline) as a chat's does.
  if (where !== "chat") await (await (await import("../../chat-handle")).acquireChatHandle(path)).setModel(PROOF_PI_BASE);
  return path;
}
const projectId = async (env: ProofEnv) => (await (await import("./organizations.test.helper")).theWorld(env)).projectId;

/** Clients attached to each held chat, receiving the chat's broadcasts (pi events) so a step can wait on its end event. */
const watchers = new Map<string, Set<(m: { type?: string; event?: { type?: string } }) => void>>();
const listening = new Set<string>();
function watch(path: string, chat: { attach(c: unknown): void }, pred: (m: { type?: string; event?: { type?: string } }) => boolean, what: string): { stop: () => void; done: Promise<void> } {
  let stop = () => {};
  const done = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 10_000);
    let set = watchers.get(path);
    if (!set) watchers.set(path, (set = new Set()));
    const f = (m: { type?: string; event?: { type?: string } }) => {
      if (!pred(m)) return;
      clearTimeout(timer);
      set!.delete(f);
      resolve();
    };
    set.add(f);
    stop = () => {
      clearTimeout(timer);
      set!.delete(f);
    };
  });
  if (!listening.has(path)) {
    listening.add(path);
    chat.attach({
      send: (m: { type?: string; event?: { type?: string } }) => {
        for (const f of [...(watchers.get(path) ?? [])]) f(m);
      },
    } as never);
  }
  return { stop, done };
}
/** The event a pi turn ends with (agent_settled on wire 1, run.settled on wire 2). */
const turnEnd = (m: { type?: string; event?: { type?: string } }) => m?.type === "event" && (m.event?.type === "agent_settled" || m.event?.type === "run.settled");

/** Saves seen so far for the memo below: one observation per place, chat and save cycle (the fresh and opened checks share the same held chat). */
let generation = 0;
const observed = new Map<string, Promise<unknown>>();
/** The same observation of the same chat made once for one save cycle: the fresh check and the opened handle's check share it. */
function once<T>(kind: string, key: string, run: () => Promise<T>): Promise<T> {
  const k = `${kind}|${key}|${generation}`;
  const had = observed.get(k);
  if (had) return had as Promise<T>;
  const p = run().catch((err) => {
    observed.delete(k);
    throw err;
  });
  observed.set(k, p);
  return p;
}

/**
 * One chat of `where`'s kind kept for the proof's repeated observations under `scope` (the setting or kind that
 * owns it): the observers below read the saved value on this same held chat, as a page keeps its chat open across
 * saves, instead of making a new chat (and writing its mode, or the overseer's switch) for every observation. A
 * type change on an overseer's single conversation is saved again before the chat is read.
 */
const heldChats = new Map<string, string>();
const heldOverseerTypes = new Map<Where, "uniichat" | "zoomable" | undefined>();
async function heldChat(env: ProofEnv, scope: string, where: Where, type?: "uniichat" | "zoomable"): Promise<string> {
  const key = `${scope}|${where}|${type ?? ""}`;
  const had = heldChats.get(key);
  if (had) {
    if (where !== "chat" && type && heldOverseerTypes.get(where) !== type) {
      const route = where === "overseer" ? "/api/overseer/memory" : `/api/projects/${encodeURIComponent(await projectId(env))}/overseer/memory`;
      const res = await env.request(route, json("PUT", { on: true, type }));
      if (!res.ok) throw new Error(`its memory switch: ${res.status} ${await res.text()}`);
      heldOverseerTypes.set(where, type);
    }
    return had;
  }
  const path = await aChat(env, where, type);
  heldChats.set(key, path);
  if (where !== "chat" && type) heldOverseerTypes.set(where, type);
  return path;
}

let sent = 0;
/** One message into the held chat at `path`, as a page sends it, and its turn to its end: the message's own words. */
async function aMessage(path: string, long = false): Promise<string> {
  const { acquireChat } = await import("../../chat-manager");
  const chat = await acquireChat(path);
  const words = `Proof message ${++sent}.${long ? " Keep this in mind for later.".repeat(20) : " Please keep this note in mind for now, nothing else."}`;
  const errors: string[] = [];
  const ended = watch(path, chat, turnEnd, "the turn's end");
  chat.handle({ send: (m: { type?: string; message?: string }) => void (m.type === "error" && errors.push(String(m.message))) } as never, { type: "prompt", text: words } as never);
  try {
    await ended.done;
  } finally {
    ended.stop();
  }
  if (errors.length) throw new Error(`the message: ${errors.join("; ")}`);
  return words;
}
const quiet = (m: import("../../../shared/chat-runtime").ChatStateMirror) => !m.running && !m.starting && !m.compacting && m.queue.web === 0;
async function engineOf(path: string): Promise<Engine> {
  return (await (await import("../../chat-manager")).acquireChat(path)).memory.engine();
}

/** The budget the chat's next turn is given (UniiChat), in KB: its view's size as the extension hands it to the engine. */
async function turnBudget(path: string): Promise<number | null> {
  return once("turnBudget", path, async () => {
    const engine = await engineOf(path);
    const since = handed.length;
    await aMessage(path);
    return handed.slice(since).find((r) => r.engine === engine && r.at === "turn")?.size ?? null;
  });
}
/** The budget the chat's next compaction is given (Zoomable), in KB: a message and then a note longer than the
 *  world's keep-recent threshold (10 tokens), so the first message is the part to compact. */
async function compactionBudget(path: string): Promise<number | null> {
  return once("compactionBudget", path, async () => {
    await aMessage(path);
    await aMessage(path);
    const { acquireChat } = await import("../../chat-manager");
    const chat = await acquireChat(path);
    const engine = chat.memory.engine();
    const since = handed.length;
    const answers: { type?: string; message?: string }[] = [];
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for the compaction's end")), 10_000);
      const ended = () => {
        clearTimeout(timer);
        resolve();
      };
      chat.handle({ send: (m: { type?: string }) => (answers.push(m), m.type === "compacted" || m.type === "compact_refused" || m.type === "error" ? ended() : undefined) } as never, { type: "compact", id: `proof-compact-${++sent}` } as never);
    });
    const got = handed.slice(since).find((r) => r.engine === engine && r.at === "compaction")?.size;
    if (got === undefined) throw new Error(`no compaction asked the engine: ${JSON.stringify(answers.filter((m) => m.type !== "compacted")).slice(0, 300)}`);
    return got;
  });
}
/** The type the chat's next turn runs on: UniiChat's view asked for, else Zoomable's history as it is. */
async function typeAtTurn(path: string): Promise<string> {
  return once("typeAtTurn", path, async () => {
    const engine = await engineOf(path);
    const since = handed.length;
    await aMessage(path);
    return handed.slice(since).some((r) => r.engine === engine && r.at === "turn") ? "uniichat" : "zoomable";
  });
}

/** The model asked to summarize the chat's next long message, and its reasoning; null when none could run. */
async function summarizedWith(path: string): Promise<{ model: string; effort: string } | null> {
  return once("summarizedWith", path, async () => {
    const words = await aMessage(path, true);
    await (await engineOf(path)).idle();
    const marker = JSON.stringify(words).slice(1, 40);
    const a = asked.filter((x) => x.prompt.includes(marker)).at(-1);
    return a ? { model: a.model, effort: a.effort } : null;
  });
}

// ---- the bindings ------------------------------------------------------------------------------------------

const WHERE: Record<Where, string> = { chat: "open-chats", overseer: "overseer", "project-overseer": "project-overseer" };
/** A pick this world can run: the proof's own pi models (the default is Claude Code, off here). */
const runs = (v: WorkerChoice | null | undefined): { model: string; effort: string } | null => (v && v.backend === "pi" && v.model.startsWith("proof-pi/") ? { model: v.model, effort: v.effort ?? "off" } : null);

function summarizerBinding(slot: "primary" | "fallback", values: readonly (WorkerChoice | null)[]): SettingBinding {
  const place = (where: Where) => ({
    seam: `server/memory/chat.ts summarizeForChat (${slot}, a ${where}'s ChatMemory engine) → server/memory/summarizer.ts summarize → the model asked`,
    observe: async (env: ProofEnv) => summarizedWith(await heldChat(env, "summarizer", where)),
    expect: runs,
    // A chat held before the save asks the saved summarizer at its next summary.
    opened: { take: (env: ProofEnv) => heldChat(env, "summarizer", where), observe: (h: unknown) => summarizedWith(h as string) },
  });
  return {
    values,
    save: (v, env) => saveMemory(env, (s) => ((s.summarizer as Record<string, unknown>)[slot] = v)),
    prepare: async () => void generation++,
    places: Object.fromEntries((Object.keys(WHERE) as Where[]).map((w) => [WHERE[w], place(w)])),
  };
}

function sizeBinding(type: "uniichat" | "zoomable"): SettingBinding<number> {
  const budget = type === "uniichat" ? turnBudget : compactionBudget;
  const hook = type === "uniichat" ? "context → MemoryEngine.turnView" : "session_before_compact → MemoryEngine.compactionSummary";
  const own: Record<Where, string> = { chat: "server/memory/chat.ts ChatMemory.choice (its record's type)", overseer: "server/chat-manager.ts overseerMemoryNow (its switch's type)", "project-overseer": "server/chat-manager.ts overseerMemoryNow (its switch's type)" };
  const place = (where: Where) => ({
    seam: `${own[where]} → server/harness/pi/memory.ts ${hook}: the size handed over`,
    observe: async (env: ProofEnv) => budget(await heldChat(env, type, where, type)),
    expect: (v: number) => v,
    // A chat held before the save is given the saved size at its next turn or compaction.
    opened: { take: (env: ProofEnv) => heldChat(env, type, where, type), observe: (h: unknown) => budget(h as string) },
  });
  return {
    save: (v, env) => saveMemory(env, (s) => (s.sizes = { ...s.sizes, [type]: v })),
    prepare: async () => void generation++,
    places: Object.fromEntries((Object.keys(WHERE) as Where[]).map((w) => [WHERE[w], place(w)])),
  };
}

// ---- the type new chats start on ---------------------------------------------------------------------------

let playbooks = 0;
/** A playbook the chat at `path` already holds: its block, as a scheduled run's first fire sent it, in a message of its. */
async function heldPlaybook(env: ProofEnv, path: string): Promise<{ id: string; dir: string; entry: string }> {
  const id = `proof-memory-playbook-${++playbooks}`;
  const dir = join(env.agentDir, "proof-memory-playbooks", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "PLAYBOOK.md"), `---\ntitle: Proof ${id}\n---\n\nProve the memory type.\n`);
  const bundle = { id, dir, entry: "PLAYBOOK.md" };
  const { playbookPayload } = await import("../../playbook-payload");
  const { acquireChat } = await import("../../chat-manager");
  const chat = await acquireChat(path);
  const ended = watch(path, chat, turnEnd, "the block taken");
  chat.handle({ send: () => {} } as never, { type: "prompt", text: playbookPayload(bundle, null).block } as never);
  try {
    await ended.done;
  } finally {
    ended.stop();
  }
  return bundle;
}
let payload: ((path: string | null, bundle: { id: string; dir: string; entry: string }) => Promise<{ block: string }>) | undefined;
/** How the next scheduled fire's block loads the playbook into the chat (server/schedule-routes.ts payloadFor, the keeper's own). */
async function nextLoad(h: { path: string; bundle: { id: string; dir: string; entry: string } }): Promise<string | null> {
  payload ??= (await import("../../schedule-routes")).startScheduleKeeper(async () => new Response("{}")).deps.payload as typeof payload;
  return /load="([a-z]+)"/.exec((await payload!(h.path, h.bundle)).block)?.[1] ?? null;
}
/** One chat holding a playbook, made once per world: a chat that already holds it is the handle the opened proof keeps. */
const playedPlaybooks = new WeakMap<ProofEnv, Promise<{ path: string; bundle: { id: string; dir: string; entry: string } }>>();
const withPlaybook = (env: ProofEnv) => {
  let held = playedPlaybooks.get(env);
  if (!held) {
    held = (async () => {
      const path = await aChat(env, "chat");
      return { path, bundle: await heldPlaybook(env, path) };
    })();
    playedPlaybooks.set(env, held);
  }
  return held;
};

/** A chat with memory on and no choice of its own that no one holds now (its page closed). */
async function aColdChat(env: ProofEnv): Promise<string> {
  const path = await aChat(env, "chat");
  await aMessage(path);
  await (await import("../../chat-manager")).disposeHeldChat(path, "the settings proof let it go");
  return path;
}
/** That chat's memory outline as the Session pane reads it: its type, and whether it lists lines (UniiChat's view; Zoomable's are its compactions', none yet). */
async function coldOutline(env: ProofEnv, path: string): Promise<{ type: string; lines: boolean }> {
  const out = (await (await env.request(`/api/memory?path=${encodeURIComponent(path)}`)).json()) as { type: string; lines: unknown[] };
  return { type: out.type, lines: out.lines.length > 0 };
}

const NEW_CHATS_TYPE: SettingBinding<"uniichat" | "zoomable"> = {
  save: (v, env) => saveMemory(env, (s) => (s.default = { type: v })),
  prepare: async () => void generation++,
  places: {
    "new-chats": [
      {
        seam: "server/memory/chat.ts ChatMemory.choiceNow (no record: the saved default) → server/harness/pi/memory.ts context: the type a turn runs",
        observe: async (env) => typeAtTurn(await heldChat(env, "new-chats", "chat")),
        expect: (v) => v,
        // A chat with no choice of its own, made before the save, runs the saved type from its next message.
        opened: { take: (env) => heldChat(env, "new-chats", "chat"), observe: (h) => typeAtTurn(h as string) },
      },
      {
        seam: "server/schedule-routes.ts payloadFor → server/playbook-payload.ts playbookPayload (memoryReplacesHistory): the load of a playbook the chat holds",
        observe: async (env) => nextLoad(await withPlaybook(env)),
        // UniiChat's view replaces the history the block was in: the playbook goes whole again.
        expect: (v) => (v === "uniichat" ? "full" : "unchanged"),
        opened: { take: withPlaybook, observe: (h) => nextLoad(h as { path: string; bundle: { id: string; dir: string; entry: string } }) },
      },
    ],
    "open-chats": {
      seam: "GET /api/memory → server/memory/routes.ts coldOutline (choiceOf, no record): the outline's type and lines",
      observe: async (env) => coldOutline(env, await aColdChat(env)),
      expect: (v) => ({ type: v, lines: v === "uniichat" }),
      opened: { take: aColdChat, observe: (h, env) => coldOutline(env, h as string) },
    },
  },
};

const PICKS: readonly (WorkerChoice | null)[] = [
  { backend: "pi", model: PROOF_PI_MODEL, effort: "off" },
  { backend: "pi", model: PROOF_PI_OTHER, effort: "low" },
];

export const MEMORY_BINDINGS = {
  "memory.summarizer": summarizerBinding("primary", PICKS),
  // The primary stays the default, Claude Code, off here: the fallback is asked.
  "memory.fallback": summarizerBinding("fallback", [...PICKS, null]),
  "memory.size-uniichat": sizeBinding("uniichat"),
  "memory.size-zoomable": sizeBinding("zoomable"),
  "memory.new-chats-type": NEW_CHATS_TYPE,
} satisfies Record<string, SettingBinding>;
