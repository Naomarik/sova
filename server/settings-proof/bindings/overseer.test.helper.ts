/**
 * Settings → Overseer, proven (shared/settings/overseer.ts). Saved the way the screen saves: the whole
 * settings as loaded, one field changed, through PUT /api/settings/overseer. The places:
 * - Resume interrupted sessions, open chats: a chat whose process died mid-run is continued once, a few
 *   seconds on (the chat host's death handling, server/chat-host.ts died under the crash rule,
 *   server/chat-runtime/crash.ts, then server/overseer.ts resumeCrashedChat, the delay run on mock timers;
 *   the send itself is stopped at the step it takes first, so nothing is sent);
 * - Resume interrupted sessions, workers: a worker whose process died mid-run is reopened and told to continue
 *   (server/chat-workers.ts WorkerRegistry.died under the one crash rule, server/chat-runtime/crash.ts, with the
 *   worker processes faked).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, mock } from "node:test";
import type { OverseerSettings, OverseerSettingsInfo, WorkerChoice } from "../../../shared/protocol";
import { CARDS_NOTE_MESSAGE } from "../../../shared/overseer-card";
import type { OverseerSettingsRead } from "../../../src/lib/overseer-quick-actions";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

const HAIKU_LOW: WorkerChoice = { backend: "claude-code", model: "claude-haiku-4-5", effort: "low" };

/** Save one field of the Overseer form as Save does: the settings as loaded, that field changed. */
async function saveForm(env: ProofEnv, change: (s: OverseerSettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/overseer")).json()) as { settings: OverseerSettings };
  const s = structuredClone(info.settings);
  change(s);
  return env.request("/api/settings/overseer", json("PUT", s));
}

let made = 0;
/** A chat's session file in a project folder, with one exchange in it: a chat that exists before anything dies. */
function aChat(env: ProofEnv): string {
  const cwd = join(env.agentDir, "proof-project");
  const dir = join(env.agentDir, "sessions", "--proof-resume--");
  mkdirSync(dir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  const id = `proof-resume-${++made}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  const at = new Date().toISOString();
  writeFileSync(
    path,
    [
      { type: "session", version: 3, id, timestamp: at, cwd },
      { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "build it" }] } },
    ]
      .map((l) => JSON.stringify(l))
      .join("\n") + "\n",
  );
  return path;
}

/**
 * The server's chat host (server/chat-host.ts ChatHostRouter), its chat processes faked (no driver starts
 * anything, no link connects), with the server's own crash resume (server/overseer.ts resumeCrashedChat) in which
 * only the first step, opening the chat to mark its next run a resume, is replaced: recorded and stopped there,
 * so nothing is sent. A host made before a save is the long-lived one.
 */
async function aHost(env: ProofEnv) {
  const { ChatHostRouter } = await import("../../chat-host");
  const { FakeDriver } = await import("../../chat-runtime/fake-driver");
  const { resumeCrashedChat } = await import("../../overseer");
  const dir = join(env.agentDir, "proof-host", String(++made));
  mkdirSync(dir, { recursive: true });
  const asked: string[] = [];
  /** Resumes the host scheduled (its crash rule let them through). */
  const scheduled = { n: 0 };
  let ended: (() => void) | null = null;
  const router = new ChatHostRouter(1000 + made, "proof", {
    driver: new FakeDriver(),
    connect: (async () => {
      throw new Error("no chat process in the settings proof");
    }) as never,
    supervisor: { registryDir: () => join(dir, "registry"), deathsFile: () => join(dir, "deaths.jsonl"), socketPath: (id: string, suffix?: string) => join(dir, `${id}${suffix ?? ""}.sock`), isChatProcess: () => false },
    bun: () => null,
    resumeCrashed: (path, since, _before, done) => {
      scheduled.n++;
      resumeCrashedChat(
        path,
        since,
        async (p) => {
          asked.push(p);
          throw new Error("stopped by the settings proof before the send");
        },
        () => (done?.(), ended?.()),
      );
    },
  });
  hosts.push(router);
  return { router, asked, scheduled, whenEnded: () => new Promise<void>((r) => (ended = r)) };
}
const hosts: { detach(): void }[] = [];
/** Every host the proof made lets its (fake) chats go when the test file ends. */
after(() => hosts.splice(0).forEach((h) => h.detach()));

/** A chat of that host dies with a run in flight (its in-flight marker on disk, as its process left it): is it continued? */
async function chatResumed(host: Awaited<ReturnType<typeof aHost>>, env: ProofEnv): Promise<boolean> {
  const path = aChat(env);
  const id = path.split("_").pop()!.replace(/\.jsonl$/, "");
  const { inflightDir } = await import("../../chat-runtime/inflight");
  const { RESUME_DELAY_MS } = await import("../../auto-resume");
  mkdirSync(inflightDir(), { recursive: true });
  writeFileSync(join(inflightDir(), `${encodeURIComponent(id)}.json`), JSON.stringify({ v: 1, path, since: Date.now() - 1000 }));
  const before = host.asked.length;
  const resumesBefore = host.scheduled.n;
  const ended = host.whenEnded();
  const outer = clock.on;
  const t0 = Date.now();
  clockOn(["setTimeout", "Date"], t0);
  let scheduled = false;
  try {
    const at = new Date().toISOString();
    (host.router as unknown as { died(d: unknown): void }).died({ chatId: id, sessionPath: path, exit: 1, signal: null, logTail: [], at, endedAt: at });
    mock.timers.tick(RESUME_DELAY_MS);
    scheduled = host.scheduled.n > resumesBefore;
  } finally {
    // Back to the caller's clock as it was, with real timers: the sessions it counts as running stand for ones
    // that run on, so the delay mustn't age them out of their first seconds.
    if (outer) clockOn(["Date"], t0);
    else clockOff();
  }
  // Refused by the crash rule: nothing was scheduled, so nothing ends; else wait for the resume to end.
  if (scheduled) await Promise.race([ended, new Promise((r) => setTimeout(r, 200))]);
  return host.asked.length > before;
}

/** The proof's clock: node:test's mock timers, on for a step at a time. */
const clock = { on: false };
function clockOn(apis: ("Date" | "setTimeout")[], now: number): void {
  if (clock.on) mock.timers.reset();
  mock.timers.enable({ apis, now });
  clock.on = true;
}
function clockOff(): void {
  if (clock.on) mock.timers.reset();
  clock.on = false;
}
let lastEnd = 0;
/**
 * With `running` sessions the Overseer started already counted as running (each as a schedule's start
 * counts it, server/overseer.ts countStarted: running for its first seconds), one more at a time: how many
 * are running when `allowed` first says no, up to MOST. On a clock of its own, moved on afterwards past
 * those first seconds, so they count for nothing after it (and are let go, as the server lets them go).
 */
async function runningWhenRefused(env: ProofEnv, allowed: () => Promise<boolean>): Promise<number> {
  const ov = await import("../../overseer");
  const { STARTING_GRACE_MS } = ov;
  clockOn(["Date"], Math.max(Date.now(), lastEnd) + STARTING_GRACE_MS + 1000);
  try {
    let n = 0;
    for (; n < MOST; n++) {
      if (!(await allowed())) break;
      ov.countStarted(join(env.agentDir, "proof-running", `s${++made}.jsonl`));
    }
    return n;
  } finally {
    lastEnd = Date.now();
    clockOn(["Date"], lastEnd + STARTING_GRACE_MS + 1000);
    ov.freeRunSlots();
    lastEnd = Date.now();
    clockOff();
  }
}

/** Fake worker processes: each start a handle that records its calls; nothing is spawned. */
function fakeWorkerProcs() {
  const handles: { calls: string[] }[] = [];
  let n = 0;
  const procs = {
    start: async (rec: { chatId: string; spec: { model?: string | null } }) => {
      const h = {
        mirror: { sessionId: rec.chatId, running: false, starting: false, compacting: false, model: null, thinking: "low", worker: { proc: `p${++n}`, lastSettled: null } },
        at: { pid: 1000 + n, unit: "u" },
        closed: false,
        calls: [] as string[],
        call: async (method: string) => (h.calls.push(method), method === "send" ? { queued: false, turnId: null } : method === "feedSince" ? { gap: true } : null),
        sendWorker: () => {},
      };
      handles.push(h);
      return h;
    },
    stop: async () => {},
  };
  return { procs, handles };
}

/** A worker registry as the server builds it for the crash rule (its own setting reader), with a worker running. */
async function aWorker(env: ProofEnv) {
  const { WorkerRegistry } = await import("../../chat-workers");
  const { procs, handles } = fakeWorkerProcs();
  const dir = join(env.agentDir, "proof-workers", String(++made));
  mkdirSync(dir, { recursive: true });
  const logged: (string | undefined)[] = [];
  const listeners: (() => void)[] = [];
  const onLogged = () => listeners.splice(0).forEach((r) => r());
  const reg = new WorkerRegistry(procs as never, { dir: () => join(dir, "workers"), openParent: async () => {}, logResume: (_args, why) => (logged.push(why), onLogged()) });
  const ref = await reg.start({
    key: `proof:${made}`,
    spec: { kind: "worker", parent: { sessionId: "sid", path: join(dir, "parent.jsonl"), workerId: "ag_01" }, cwd: dir, model: "zai/glm-5.3", thinking: "low", builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true },
    session: { new: { dir: join(dir, "sessions") } },
    task: null,
  } as never);
  return { reg, ref, handles, logged, listeners };
}
/** That worker's process died mid-run: is it reopened and told to continue? Waits for the registry's own resume
    log (its last step, or the refusal's synchronous one), never a poll: the resume is over when it is logged. */
async function workerResumed(w: Awaited<ReturnType<typeof aWorker>>): Promise<boolean> {
  const before = w.handles.length;
  const loggedBefore = w.logged.length;
  const settled = new Promise<void>((resolve) => {
    if (w.logged.length > loggedBefore) resolve();
    else w.listeners.push(resolve);
  });
  w.reg.died({ chatId: w.ref.chatId, sessionPath: w.ref.sessionFile, unit: "u", cause: "crashed", exit: null, signal: "KILL", logTail: [], at: new Date().toISOString() } as never, { since: Date.now() - 1000 } as never);
  await Promise.race([settled, new Promise<void>((r) => setTimeout(r, 200))]);
  return w.handles.slice(before).some((h) => h.calls.includes("markResuming") && h.calls.includes("send"));
}

// ---- the Overseer's own tools, called as its chat's process calls them -------------------------------------

/**
 * The Overseer as its chat's process reaches the server: its special host (server/overseer.ts) adopts a
 * conversation and serves it its tools; a message from the person enters (`user.entered`, which renews the
 * per-message budget); each tool call is delivered as the process delivers it (server/chat-handle.ts
 * deliverServerToolCall), attended. Its outer ports are faked: the routes its acts call (a refusal, so no act
 * lands) and the chat's own runtime (an empty branch; `agent_spawn` records the explorer it was asked for).
 */
export interface Conversation {
  path: string;
  spawns: { backend: unknown; model: unknown; effort: unknown }[];
}
let calls = 0;
/**
 * One conversation per proof env, reused for Overseer's own places: each tool call reads the settings afresh and
 * userMessage renews the per-message budget, so a conversation kept from the first save makes every later check
 * go through the same open chat (it proves more, not less: a value cached at the conversation's start fails).
 */
const conversationByEnv = new WeakMap<ProofEnv, Promise<Conversation>>();
function conversationFor(env: ProofEnv): Promise<Conversation> {
  let c = conversationByEnv.get(env);
  if (!c) conversationByEnv.set(env, (c = aConversation(env)));
  return c;
}
export async function aConversation(env: ProofEnv): Promise<Conversation> {
  const ov = await import("../../overseer");
  ov.setOverseerDispatch(async (route, init) => {
    const body = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
    // An organization made (so the act that takes an organization write keeps it); every other act refused.
    if (route === "/api/orgs" && init?.method === "POST") {
      const name = String((JSON.parse(String(init.body ?? "{}")) as { name?: unknown }).name ?? "Org");
      return body(201, { id: `org-${++made}`, name, dir: join(env.agentDir, "orgs", String(made)) });
    }
    return body(409, { error: "refused by the settings proof" });
  });
  const dir = join(env.agentDir, "sessions", "--proof-overseer--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-overseer-${++made}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: new Date().toISOString(), cwd: env.agentDir })}\n`);
  const { specialHostOf } = await import("../../chat-handle");
  await (specialHostOf("overseer") as unknown as { adopt(p: string): Promise<void> }).adopt(path);
  return { path, spawns: [] };
}
/** The person's next message enters the conversation: a new per-message budget. */
export async function userMessage(c: Conversation): Promise<void> {
  const { specialHostOf } = await import("../../chat-handle");
  await (specialHostOf("overseer") as unknown as { runEvent(p: string, e: unknown): Promise<void> | void }).runEvent(c.path, { type: "user.entered" });
}
/** One tool call as the chat's process delivers it: its refusal's words, or "ok". */
async function toolCall(c: Conversation, name: string, params: unknown, clicked?: { card: string; branch: unknown[] }): Promise<string> {
  const r = await toolOutcome(c, name, params, clicked);
  return r.ok ? "ok" : r.text;
}
/** The same call's outcome: what the tool answered (its text and details), or its refusal's words. */
export async function toolOutcome(c: Conversation, name: string, params: unknown, clicked?: { card: string; branch: unknown[] }): Promise<{ ok: boolean; text: string; details?: Record<string, unknown> }> {
  const { deliverServerToolCall } = await import("../../chat-handle");
  const n = ++calls;
  const chat = {
    branch: () => clicked?.branch ?? [],
    entries: () => [],
    append: async () => "e",
    tool: (t: string) =>
      t === "agent_spawn"
        ? { execute: async (_id: string, p: { backend: unknown; model: unknown; effort: unknown }) => (c.spawns.push({ backend: p.backend, model: p.model, effort: p.effort }), { content: [{ type: "text", text: "not started (settings proof)" }], details: {} }) }
        : undefined,
  };
  const r = await deliverServerToolCall({ effectId: `proof-${n}`, chatId: c.path, toolCallId: `proof-${n}`, name, params, attended: true, own: true, card: clicked?.card ?? null } as never, { signal: undefined, onUpdate: undefined, ctx: undefined, chat } as never);
  if (!r.ok) return { ok: false, text: String((r as { error: { message: string } }).error.message) };
  const res = r.result as { content?: { type: string; text?: string }[]; details?: Record<string, unknown> };
  return { ok: true, text: (res.content ?? []).map((b) => b.text ?? "").join(""), ...(res.details ? { details: res.details } : {}) };
}

/** How many of a kind of act the Overseer gets through in one message from the person before its limit refuses, up to MOST. */
const MOST = 4;
async function actsBeforeLimit(c: Conversation, act: (c: Conversation) => Promise<string>): Promise<number> {
  await userMessage(c);
  for (let done = 0; done < MOST; done++) if (/^Limit reached/.test(await act(c))) return done;
  return MOST;
}
let ideas = 0;
/** One act of each limited kind, each stopped at its outer port after the limit let it through. */
const ACTS = {
  create: (c: Conversation) => toolCall(c, "sova_create_session", { cwd: dirname(c.path), prompt: "hi" }),
  prompt: async (c: Conversation) => toolCall(c, "sova_send", { session: await aTarget(c), text: "go on" }),
  archive: (c: Conversation) => toolCall(c, "sova_archive", { sessions: ["no-such-session"] }),
  explore: async (c: Conversation) => {
    const { addIdea } = await import("../../overseer-ideas");
    const id = `§proof/idea-${++ideas}`;
    addIdea({ id, title: "An idea", text: "To plan." });
    return toolCall(c, "sova_idea", { op: "explore", id });
  },
  link: (c: Conversation) => toolCall(c, "sova_link", { members: [{ session: "a" }, { host: "peer-x", session: "b" }] }),
  org: (c: Conversation) => toolCall(c, "sova_org", { op: "create", name: `Proof Org ${++made}` }),
  // A gathering session started with a person, approved by the person's click on the confirm card that names them.
  gather: async (c: Conversation) => {
    const w = await gatherWorld();
    return toolCall(c, "sova_gather", { op: "start", org: w.orgId, project: w.projectId, to: w.personId, public_title: "Proof", goal: "Prove the limit", question: "Anything?", why: "The settings proof." }, w.clicked);
  },
  // An installed extension's command marked for the Overseer (no program: its health needs no request); its run is
  // sent through the Overseer's request port, which the proof's dispatch answers and nothing runs.
  ext: async (c: Conversation) => (await anExtension(), toolCall(c, "sova_ext", { op: "run", command: "ext.proof-ext.ping" })),
};

/**
 * An explorer launched before the save: the choice the Overseer's sova_idea explore gave agent_spawn at its launch
 * (the worker hand-off seam). A saved change reaches explorers started after it, never one already launched.
 */
async function launchedExplorer(env: ProofEnv): Promise<WorkerChoice> {
  const c = await conversationFor(env);
  await userMessage(c);
  await ACTS.explore(c);
  const spawn = c.spawns.at(-1);
  if (!spawn) throw new Error("sova_idea explore spawned no explorer");
  return { backend: spawn.backend as WorkerChoice["backend"], model: spawn.model as string, effort: spawn.effort as string };
}
let extWritten = false;
async function anExtension(): Promise<void> {
  if (extWritten) return;
  const { extensionsFile } = await import("../../extensions");
  const dist = join(dirname(extensionsFile()), "proof-ext", "dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(extensionsFile(), JSON.stringify({ version: 1, extensions: [{ id: "proof-ext", title: "Proof Ext", dist, commands: [{ name: "ping", label: "Ping", overseer: true }] }] }));
  extWritten = true;
}
/** An organization with a project and an active person, and a run opened by a click on a confirm card naming both. */
let gathering: Promise<{ orgId: string; projectId: string; personId: string; clicked: { card: string; branch: unknown[] } }> | undefined;
function gatherWorld() {
  gathering ??= (async () => {
    const orgs = await import("../../orgs");
    const { scratchRoot } = await import("../../test-scratch");
    const root = scratchRoot("sova-proof-gather-");
    const org = await orgs.createOrg({ name: "Gather Proof", dir: join(root, "ws") });
    mkdirSync(join(root, "proj"), { recursive: true });
    const project = await orgs.addProject(org.id, { name: "Gather Proof", root: join(root, "proj") });
    const person = await orgs.addPerson(org.id, { name: "Gil Proof", role: "Data" });
    const { applyCardCall } = await import("../../../shared/overseer-card");
    const { historyOf } = await import("../../harness/pi/reader");
    const items = [
      { kind: "project", id: project.id, orgId: org.id, name: project.name, orgName: org.name },
      { kind: "person", id: person.id, orgId: org.id, name: person.name, orgName: org.name, status: "active" },
    ];
    const created = applyCardCall([], { ops: [{ op: "create", title: "Start?", options: [{ label: "Start", reply: "Start it." }, { label: "Cancel" }] }] }, { now: new Date().toISOString(), prepared: { items, hrefs: [], clickOnly: true } } as never).details;
    const user = (text: string) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
    const result = { type: "message", message: { role: "toolResult", toolCallId: "k1", toolName: "sova_card", details: created } };
    return { orgId: org.id, projectId: project.id, personId: person.id, clicked: { card: "c_1", branch: historyOf([user("start one with Gil"), result, user("c_1 a: Start it.")] as never) as unknown[] } };
  })();
  return gathering;
}
const targets = new Map<string, string>();
/** A session the Overseer may message, beside its conversation. */
async function aTarget(c: Conversation): Promise<string> {
  const have = targets.get(c.path);
  if (have) return have;
  const id = `proof-target-${++made}`;
  const at = new Date().toISOString();
  writeFileSync(
    join(dirname(c.path), `2026-12-18T00-00-00-000Z_${id}.jsonl`),
    [{ type: "session", version: 3, id, timestamp: at, cwd: dirname(c.path) }, { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "hi" }] } }].map((l) => JSON.stringify(l)).join("\n") + "\n",
  );
  targets.set(c.path, id);
  return id;
}

/** A per-message limit, proven by how many such acts one message from the person lets through. */
function capBinding(key: keyof OverseerSettings["caps"], act: (c: Conversation) => Promise<string>, tool: string): SettingBinding<number> {
  return {
    // The declaration's own edges (0 and 1,000) are tried too; 1 proves the limit is the value saved, not just on/off.
    values: [1],
    save: (v, env) => saveForm(env, (s) => (s.caps[key] = v)),
    places: {
      overseer: {
        seam: `server/overseer.ts its host's caps() → server/overseer-tools.ts TurnLimits.take, in ${tool}`,
        observe: async (env) => actsBeforeLimit(await conversationFor(env), act),
        expect: (v: number) => Math.min(v, MOST),
        // A conversation open before the save goes by the new limit from the person's next message.
        opened: { take: conversationFor, observe: (h) => actsBeforeLimit(h as Conversation, act) },
      },
    },
  };
}

/** The Overseer's current conversation (opened in this process, as the server opens it). */
async function currentConversation(): Promise<string> {
  return (await (await import("../../overseer")).ensureOverseer()).path;
}

/**
 * What the Overseer's conversation opens with (its special host's spec(), server/overseer.ts): the model and
 * thinking a new conversation runs on, and a conversation with nothing sent yet, which a save reopens.
 */
async function opensWith(): Promise<{ model: unknown; thinking: unknown }> {
  const { specialHostOf } = await import("../../chat-handle");
  const spec = await (specialHostOf("overseer") as unknown as { spec(p: string): Promise<{ model: unknown; thinking: unknown }> }).spec(await currentConversation());
  return { model: spec.model ?? null, thinking: spec.thinking ?? null };
}

/**
 * The Overseer's conversation, open and idle before a save, already running on a model and thinking of its own
 * (so a save switches it rather than reopening an untouched one): what its chat runs on after the save.
 */
async function heldConversation(): Promise<string> {
  const path = await currentConversation();
  const { acquireChatHandle } = await import("../../chat-handle");
  const chat = await acquireChatHandle(path);
  await chat.setModel(PROOF_PI_BASE);
  await chat.setThinking("off");
  return path;
}
async function runsOn(path: string): Promise<{ model: string | null; thinking: string | null }> {
  const { chatHandle } = await import("../../chat-handle");
  const m = chatHandle(path)?.mirror;
  return { model: m?.model?.ref ?? null, thinking: m?.thinking ?? null };
}

// ---- the Overseer's prompt and run note: what a run of it is told ----------------------------------------

/** A live part of the Overseer's prompt as a run reads it: its key in the opening values, its title in a run note. */
export interface Part {
  key: "EXTRA" | "NOTES" | "EXT";
  title: string;
  /** The bare text from the opening value (EXTRA carries its own heading there). */
  bare(opening: string): string;
}
const EXTRA_PART: Part = { key: "EXTRA", title: "The user's extra instructions for you", bare: (t) => t.replace(/^# The user's extra instructions for you\n\n/, "") };
const NOTES_PART: Part = { key: "NOTES", title: "Standing notes", bare: (t) => t };
/** The extension commands it may call (server/overseer.ts extCommandsText), proven with Settings → Extensions (extensions.installed). */
export const EXT_PART: Part = { key: "EXT", title: "Extension commands offered to you", bare: (t) => t };

type RunStart = { append: string[]; message: { content: string; details?: { opening?: Record<string, string> } } };
/** One run of the Overseer's conversation at `path`, as its special host starts it (server/overseer.ts runStart). */
async function runStart(path: string, branch: unknown[]): Promise<RunStart> {
  const { specialHostOf } = await import("../../chat-handle");
  return (specialHostOf("overseer") as unknown as { runStart(p: string, ctx: { branch(): unknown[] }): Promise<RunStart> }).runStart(path, { branch: () => branch });
}
/** A conversation of the Overseer's own (a session file of its); its chat isn't opened. */
function overseerFile(env: ProofEnv): string {
  const dir = join(env.agentDir, "sessions", "--proof-overseer-runs--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-overseer-run-${++made}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: new Date().toISOString(), cwd: env.agentDir })}\n`);
  return path;
}
/** A new conversation's first run: the part as its prompt was written with it (and found in that prompt). */
export async function newConversationReads(env: ProofEnv, part: Part): Promise<string> {
  const r = await runStart(overseerFile(env), []);
  const text = part.bare(r.message.details?.opening?.[part.key] ?? "");
  if (text && !r.append.join("\n\n").includes(text)) return `not in its prompt: ${text}`;
  return text;
}
/** A conversation that opened and ran before the save: its runs so far, as its branch keeps their notes. */
export interface Running {
  path: string;
  branch: unknown[];
  told: string;
}
export async function runningConversation(env: ProofEnv, part: Part): Promise<Running> {
  const path = overseerFile(env);
  const branch: unknown[] = [];
  const r = await runStart(path, branch);
  branch.push(noteEntry(r, branch.length));
  return { path, branch, told: part.bare(r.message.details?.opening?.[part.key] ?? "") };
}
/** The run's note as the conversation's branch keeps it (a harness note entry, never pi's raw entry). */
const noteEntry = (r: RunStart, n: number) => ({ kind: "note", id: `note-${n}`, parentId: null, at: new Date().toISOString(), noteType: CARDS_NOTE_MESSAGE, content: r.message.content, display: false, inMessage: false, details: r.message.details });
/** Its next run: the part as it now reads it (what the run note says changed, else what it was told before). */
export async function nextRunReads(c: Running, part: Part): Promise<string> {
  const r = await runStart(c.path, c.branch);
  c.branch.push(noteEntry(r, c.branch.length));
  const head = `## ${part.title} (now)\n\n`;
  const at = r.message.content.indexOf(head);
  if (at >= 0) {
    const rest = r.message.content.slice(at + head.length);
    // Up to the next part, or the note's next section ("[sessions in play] …", "Any other session …").
    const end = rest.search(/\n\n(## |\[[a-z][a-z -]*\] |Any other session)/);
    const text = end >= 0 ? rest.slice(0, end) : rest;
    c.told = text === "(now empty)" ? "" : text;
  }
  return c.told;
}
function partBinding(part: Part, save: (v: string, env: ProofEnv) => Promise<Response>, expect: (v: string) => string, seam: string): SettingBinding<string> {
  return {
    values: ["Prefer small steps.", "Ask before archiving anything."],
    save,
    places: {
      overseer: {
        seam,
        observe: (env) => newConversationReads(env, part),
        expect,
        // A conversation already open is told the new text in its next run's note (its prompt keeps its opening).
        opened: { take: (env) => runningConversation(env, part), observe: (h) => nextRunReads(h as Running, part) },
      },
    },
  };
}

// ---- proactivity: Brief Me, and the Needs you list ------------------------------------------------------

/** A session whose last turn ended in an error, never looked at: something that needs you (an act item). */
function aBlocker(env: ProofEnv): void {
  const dir = join(env.agentDir, "sessions", "--proof-blockers--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-blocker-${++made}`;
  const at = new Date().toISOString();
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: dir },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "build it" }] } },
    {
      type: "message",
      id: "a1",
      parentId: "u1",
      timestamp: at,
      message: { role: "assistant", content: [], api: "openai-completions", provider: "proof-pi", model: "thinker", stopReason: "error", errorMessage: "the provider stopped", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, timestamp: Date.now() },
    },
  ];
  writeFileSync(join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}
/**
 * What the server sends the Overseer's chat during `run`: its handle's send is the port to the chat's
 * process, replaced for that long (on the handle's class: the server may take the handle afresh), so
 * nothing reaches a model.
 */
const briefs: string[] = [];
async function withChatSendsRecorded<T>(run: () => Promise<T>): Promise<T> {
  const { acquireChatHandle } = await import("../../chat-handle");
  const h = await acquireChatHandle(await currentConversation());
  const proto = Object.getPrototypeOf(h) as { send: (m: { text: string }) => Promise<unknown> };
  const real = proto.send;
  proto.send = async (m) => (briefs.push(m.text), { queued: false, turnId: null });
  try {
    return await run();
  } finally {
    proto.send = real;
  }
}
/** The server's next check after something new needs you (its loop's tick): was the Overseer briefed? */
async function briefedAtNextCheck(env: ProofEnv): Promise<boolean> {
  const { tickNowForTest } = await import("../../overseer");
  return withChatSendsRecorded(async () => {
    await tickNowForTest({ ignoreGap: true });
    const before = briefs.length;
    aBlocker(env);
    // As a session's turn ending tells the server: the list and what needs you are read again.
    (await import("../../list-generation")).sessionsChanged();
    (await import("../../attention-memo")).attentionChanged();
    await tickNowForTest({ ignoreGap: true });
    return briefs.length > before;
  });
}

// ---- pairings: notes each way -----------------------------------------------------------------------------

/** Two chats of this host paired, as the Overseer's sova_pair pairs them (the topic store's openPair). */
async function aPairing(env: ProofEnv): Promise<{ a: string; bTopic: string; clock: number }> {
  const { topicStore } = await import("../../topics");
  const side = () => {
    const p = aChat(env);
    return { sessionId: p.split("_").pop()!.replace(/\.jsonl$/, ""), path: p, job: "works on its part" };
  };
  const a = side();
  const b = side();
  const { pair } = topicStore().openPair(a, b);
  return { a: a.sessionId, bTopic: pair.b.topic, clock: Date.now() };
}
/** One chat pushes notes to its partner (queue_push, server/topics.ts pushNote), spaced past its rate window: how many go before the pairing pauses, up to MOST. */
async function notesBeforePause(h: Awaited<ReturnType<typeof aPairing>>): Promise<number> {
  const { pushNote, PAIRING_PAUSED, PUSH_WINDOW_MS } = await import("../../topics");
  for (let sent = 0; sent < MOST; sent++) {
    h.clock += PUSH_WINDOW_MS + 1;
    const now = h.clock;
    try {
      pushNote({ sessionId: () => h.a, title: () => "Partner", now: () => now }, { topic: h.bTopic, text: `note ${sent + 1}` });
    } catch (err) {
      if ((err as Error).message === PAIRING_PAUSED) return sent;
      throw err;
    }
  }
  return MOST;
}

// ---- quick actions: the composer's list -------------------------------------------------------------------

/** The Overseer page's read of its settings, as the composer holds it: its answer, or the read's failure. */
async function pageRead(env: ProofEnv): Promise<OverseerSettingsRead> {
  const res = await env.request("/api/settings/overseer");
  if (!res.ok) return Object.assign(() => undefined, { error: new Error(await res.text()) });
  const info = (await res.json()) as OverseerSettingsInfo;
  return () => info;
}
const quickActionsLib = () => import("../../../src/lib/overseer-quick-actions");
const QA = (id: string, label: string, prompt: string): OverseerSettings["quickActions"][number] => ({ id, label, description: `${label}, from the proof.`, prompt });

// ---- the Overseer's memory -----------------------------------------------------------------------------

type MemoryNow = { on: boolean; type: string } | null;
/** The held Overseer conversation's memory as its chat answers it (server/chat-manager.ts overseerMemoryNow). */
async function heldMemory(): Promise<MemoryNow> {
  const path = await currentConversation();
  const { acquireChatHandle } = await import("../../chat-handle");
  const o = (await (await acquireChatHandle(path)).memoryOutline()) as { on: boolean; type: string } | null;
  return o ? { on: o.on, type: o.type } : null;
}
/**
 * An earlier Overseer conversation no one holds, made as the server makes one (the OVERSEER marker at its
 * head) and kept in the state's history, the current one unchanged.
 */
async function anEarlierConversation(): Promise<string> {
  const current = await currentConversation();
  const store = await import("../../overseer-store");
  const { createSessionFile } = await import("../../harness/pi/state");
  const { OVERSEER } = await import("../../harness/state-kinds");
  const made = createSessionFile({ cwd: store.overseerDir(), seed: [[OVERSEER, { v: 1 }]] } as never);
  const st = store.readOverseerState()!;
  store.writeOverseerState(store.rotateState(store.rotateState(st, made.id).state, st.current).state);
  void current;
  return made.path;
}
/** Its memory outline as the page reads it (GET /api/memory → server/memory/routes.ts, cold: no one holds it). */
async function coldMemory(path: string, env: ProofEnv): Promise<MemoryNow> {
  const res = await env.request(`/api/memory?path=${encodeURIComponent(path)}`);
  if (!res.ok) return null;
  const o = (await res.json()) as { on: boolean; type: string };
  return { on: o.on, type: o.type };
}

export const OVERSEER_BINDINGS = {
  "overseer.memory": {
    values: [{ on: false, type: "uniichat" }, { on: true, type: "zoomable" }, { on: true, type: "uniichat" }],
    save: (v, env) => env.request("/api/overseer/memory", json("PUT", v === null ? { on: true, type: "uniichat" } : { on: v.on, type: v.type })),
    places: {
      overseer: [
        {
          seam: "server/chat-manager.ts overseerMemoryNow → the held Overseer chat's memoryOutline",
          observe: heldMemory,
          expect: (v: { on: boolean; type: string } | null) => (v ? { on: v.on, type: v.type } : { on: true, type: "uniichat" }),
          // The conversation held before the save keeps memory, or not, from its next message.
          opened: { take: currentConversation, observe: heldMemory },
        },
        {
          seam: "server/memory/routes.ts GET /api/memory → coldOutline (an Overseer conversation no one holds)",
          observe: async (env) => coldMemory(await anEarlierConversation(), env),
          expect: (v: { on: boolean; type: string } | null) => (v ? { on: v.on, type: v.type } : { on: true, type: "uniichat" }),
          opened: { take: anEarlierConversation, observe: (h, env) => coldMemory(h as string, env) },
        },
      ],
    },
  },
  "overseer.quick-actions": {
    values: [[QA("tidy", "Tidy My Sessions", "Archive what's done.")], [QA("plan", "Plan The Day", "List what's next."), QA("land", "Land What's Ready", "Land each ready branch.")]],
    save: (v, env) => saveForm(env, (s) => (s.quickActions = v)),
    places: {
      overseer: {
        seam: "src/lib/overseer-quick-actions.ts createOverseerSettingsRead: offeredQuickActions over the page's read (GET /api/settings/overseer), read again when rereadsOn says (Settings closed)",
        observe: async (env) => (await quickActionsLib()).offeredQuickActions(await pageRead(env)),
        expect: (v: OverseerSettings["quickActions"]) => v,
        // The Overseer's page is open while its list is edited in Settings: closing Settings has it read again and offer the
        // new list (the reactive re-read itself: src/lib/overseer-quick-actions.browser.test.ts).
        opened: {
          take: pageRead,
          observe: async (h, env) => {
            const { offeredQuickActions, rereadsOn } = await quickActionsLib();
            return offeredQuickActions(rereadsOn(null) ? await pageRead(env) : (h as Awaited<ReturnType<typeof pageRead>>));
          },
        },
      },
    },
  },
  "overseer.pair-notes": {
    values: [2, null],
    save: (v, env) => saveForm(env, (s) => (s.pairNotesEachWay = v)),
    places: {
      "open-chats": {
        seam: "server/topics.ts pushNote (queue_push) → pairPaused at server/overseer-store.ts pairNotesSetting",
        observe: async (env) => notesBeforePause(await aPairing(env)),
        expect: (v: number | null) => (v === null ? MOST : Math.min(v, MOST)),
        // A pairing made before the save goes by the new limit from its next note.
        opened: { take: aPairing, observe: (h) => notesBeforePause(h as Awaited<ReturnType<typeof aPairing>>) },
      },
    },
  },
  "overseer.proactivity": {
    save: (v, env) => saveForm(env, (s) => (s.proactivity = v)),
    places: {
      overseer: {
        seam: "server/overseer.ts tick (its loop's check) → briefDecision → the Overseer chat's send",
        observe: briefedAtNextCheck,
        expect: (v: string) => v === "brief",
        // The loop runs for the server's life; it goes by the switch at each check.
        opened: { take: async () => null, observe: (_h, env) => briefedAtNextCheck(env) },
      },
      "session-list": {
        seam: "server/overseer.ts overseerInfo (GET /api/overseer) → src/components/Sidebar.tsx's rule, src/lib/needs-you.ts needsYouShown",
        observe: async (env) => {
          const info = (await (await env.request("/api/overseer")).json()) as { proactivity?: OverseerSettings["proactivity"] };
          const { needsYouShown } = await import("../../../src/lib/needs-you");
          return needsYouShown(info.proactivity, 1);
        },
        expect: (v: string) => v !== "off",
        opened: { none: "the page asks GET /api/overseer at each read and the server keeps no copy: nothing made before a save answers after it" },
      },
    },
  },
  "overseer.extra-instructions": partBinding(
    EXTRA_PART,
    (v, env) => saveForm(env, (s) => (s.extraSystemPrompt = v)),
    (v) => v.trim(),
    "server/overseer.ts its special host's runStart: the prompt's EXTRA part, and a run note's [changed] part",
  ),
  "overseer.notes": partBinding(
    NOTES_PART,
    (v, env) => env.request("/api/overseer/notes", json("PUT", { text: v })),
    (v) => (v.trim() ? v.trim() : "(none yet)"),
    "server/overseer.ts its special host's runStart: the prompt's NOTES part, and a run note's [changed] part",
  ),
  "overseer.model": {
    values: [PROOF_PI_MODEL, PROOF_PI_OTHER],
    save: (v, env) => saveForm(env, (s) => (s.model = v)),
    places: {
      overseer: {
        seam: "server/overseer.ts its special host's spec() (what its conversation opens with); a held one switched by applySettingsNow",
        observe: async () => (await opensWith()).model,
        expect: (v: string | null) => v,
        // The conversation open and idle before the save runs on the new model from its next turn.
        opened: { take: heldConversation, observe: async (h) => (await runsOn(h as string)).model },
      },
    },
  },
  "overseer.thinking": {
    save: (v, env) => saveForm(env, (s) => (s.thinking = v)),
    prepare: (env) => saveForm(env, (s) => (s.model = PROOF_PI_MODEL)).then(() => undefined),
    places: {
      overseer: {
        seam: "server/overseer.ts its special host's spec() (what its conversation opens with); a held one switched by applySettingsNow",
        observe: async () => (await opensWith()).thinking,
        expect: (v: string | null) => v,
        opened: { take: heldConversation, observe: async (h) => (await runsOn(h as string)).thinking },
      },
    },
  },
  "overseer.sessions-created": capBinding("createPerTurn", ACTS.create, "sova_create_session"),
  "overseer.prompts-sent": capBinding("promptsPerTurn", ACTS.prompt, "sova_send"),
  "overseer.sessions-archived": capBinding("archivesPerTurn", ACTS.archive, "sova_archive"),
  "overseer.ideas-explored": capBinding("explorePerTurn", ACTS.explore, "sova_idea explore"),
  "overseer.links-made": capBinding("linksPerTurn", ACTS.link, "sova_link"),
  "overseer.organization-changes": capBinding("orgWritesPerTurn", ACTS.org, "sova_org create"),
  "overseer.gatherings-started": capBinding("gatherPerTurn", ACTS.gather, "sova_gather start"),
  "overseer.extension-commands": capBinding("extRunsPerTurn", ACTS.ext, "sova_ext run"),
  "overseer.running-at-once": {
    // The declaration's own edges (0 and 1,000) are tried too; 1 proves the free-slot count is the value saved.
    values: [1],
    save: (v, env) => saveForm(env, (s) => (s.caps.concurrentSessions = v)),
    places: {
      // A new session needs a free slot: with N running, the next start is refused.
      overseer: {
        seam: "server/overseer.ts its host's caps() and runningStarted() → server/overseer-tools.ts TurnLimits.reserveRun, in sova_create_session",
        observe: async (env) => {
          const c = await conversationFor(env);
          return runningWhenRefused(env, async () => (await userMessage(c), !/at once/.test(await ACTS.create(c))));
        },
        expect: (v: number) => Math.min(v, MOST),
        opened: {
          take: conversationFor,
          observe: (h, env) => runningWhenRefused(env, async () => (await userMessage(h as Conversation), !/at once/.test(await ACTS.create(h as Conversation)))),
        },
      },
      // A chat whose process died resumes only into a free slot: with N running it waits.
      "open-chats": {
        seam: "server/chat-host.ts ChatHostRouter.died → server/overseer.ts resumeCrashedChat (its free slots) → server/auto-resume.ts resumeInterrupted",
        observe: async (env) => {
          const host = await aHost(env);
          return runningWhenRefused(env, () => chatResumed(host, env));
        },
        expect: (v: number) => Math.min(v, MOST),
        opened: { take: aHost, observe: (h, env) => runningWhenRefused(env, () => chatResumed(h as Awaited<ReturnType<typeof aHost>>, env)) },
      },
    },
  },
  "overseer.explorer": {
    values: [HAIKU_LOW, { backend: "pi", model: PROOF_PI_MODEL, effort: "medium" }],
    save: (v, env) => saveForm(env, (s) => (s.explorer = v)),
    places: {
      workers: {
        seam: "server/overseer.ts its host's explorer() → server/overseer-idea-tools.ts sova_idea explore → agent_spawn: the launch arguments a new explorer worker gets (and keeps)",
        observe: async (env) => {
          const c = await conversationFor(env);
          await userMessage(c);
          await ACTS.explore(c);
          return c.spawns.at(-1) ?? null;
        },
        expect: (v: WorkerChoice) => ({ backend: v.backend, model: v.model, effort: v.effort }),
        // An explorer launched before the save keeps the launch arguments it was given (next-worker: new workers
        // only): the saved change reaches explorers started after it, never one already running.
        opened: { take: (env) => launchedExplorer(env), observe: async (h) => ({ ...(h as WorkerChoice) }) },
      },
    },
  },
  "overseer.auto-resume": {
    save: (v, env) => saveForm(env, (s) => (s.autoResume = v)),
    places: {
      "open-chats": {
        seam: "server/chat-host.ts ChatHostRouter.died → server/chat-runtime/crash.ts crashSkip → server/overseer.ts resumeCrashedChat → server/auto-resume.ts resumeInterrupted",
        observe: async (env) => chatResumed(await aHost(env), env),
        expect: (v: boolean) => v,
        // A chat host running before the save, one of whose chats dies after it, goes by the switch as it is at the death.
        opened: { take: aHost, observe: (h, env) => chatResumed(h as Awaited<ReturnType<typeof aHost>>, env) },
      },
      workers: {
        seam: "server/chat-workers.ts WorkerRegistry.died → server/chat-runtime/crash.ts crashSkip",
        observe: async (env) => workerResumed(await aWorker(env)),
        expect: (v: boolean) => v,
        // A worker started before the save, whose process dies after it, goes by the switch as it is at the death.
        opened: { take: aWorker, observe: (h) => workerResumed(h as Awaited<ReturnType<typeof aWorker>>) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
