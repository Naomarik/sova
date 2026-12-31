/**
 * Settings → General's browser settings, proven (shared/settings/general.ts) at the page: each saved as the screen's
 * control saves it (src/components/SettingsDialog.tsx: setRecentCount, setCompressWork, setShowSummaries,
 * setRowHoverCard), on this browser's storage (the proof's stand-in localStorage). Two places each: the use the page
 * makes of it now (the sidebar's Recent rows, a transcript's working runs, a board row drawn with Solid's SSR build as
 * src/lib/session-board-row.test.ts draws it, a sidebar row's tooltip), and what a page loading next starts with (the
 * module loaded again, as a new page loads it, reading this browser's storage). Page modules are imported when a place
 * first acts.
 */
import { mkdirSync, readdirSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOTHING_OPEN, type ProofEnv, type SettingBinding } from "../engine.test.helper";
import type { Exec } from "../../project-services/drivers";
import type { SessionSummary } from "../../../shared/protocol";
import { json, PROOF_PI_BASE } from "../harness.test.helper";
import { check } from "../../../shared/form-rules";
import { GENERAL } from "../../../shared/settings/general";
import { installWorkerNice, readWorkerNice } from "../../process-priority";
import { workerNice } from "../../../pi-config/extensions/subagents/priority.ts";
import { writeWorkerNice } from "../../web-settings";
import { UPDATES_ACTIONS, UPDATES_BINDINGS } from "./updates.test.helper";
import { MOVE_CHATS } from "./chats-folder.test.helper";
import { endReviewOn } from "../../../pi-config/extensions/mode/end-review.ts";

const done = () => new Response("{}");
/**
 * Lets a chat the proof made go, once nothing more observes it: a chat left held and pristine is rebuilt by another
 * setting's save (server/projects/skills-chats.ts refreshFolderChats), which only made those saves slower here. The
 * session file it wrote stays on disk, which is the place's own observation.
 */
async function release(path: string): Promise<void> {
  const { closeChat } = await import("../../chat-handle");
  await closeChat(path, "the settings proof let it go").catch(() => {});
}
/** A page drawn before the save redraws from the page's signal: Solid's server build here draws once. */
/**
 * An already-open page at a moment that follows at once: the page's own reactive read (this process's module, the one
 * the page loaded) is taken before the save and read again after it. Solid's reactive build is proven in
 * src/lib/general-open-page.browser.test.ts: a render effect held on each reading follows the screen's own form save.
 */
const openPage = <O>(read: () => Promise<O>) => ({
  take: async () => ({ opened: await read() }),
  observe: async (_h: unknown) => read(),
});

/** A page loading next: the module loaded again (its own copy, as a new page has), reading this browser's storage. */
let pages = 0;
const nextPage = <M>(spec: string): Promise<M> => import(`${spec}?next-page=${++pages}`) as Promise<M>;

// ---- Sessions in Recent ----------------------------------------------------------------------------------------

/** 25 ordinary sessions, each active a minute after the one before: more than the most Recent shows. */
const SESSIONS: SessionSummary[] = Array.from(
  { length: 25 },
  (_, i) => ({ id: `s${i}`, path: `/proof/sessions/s${i}.jsonl`, cwd: "/proof", title: `S${i}`, createdAt: "2026-12-01T00:00:00.000Z", lastActiveAt: new Date(Date.parse("2026-12-01T00:00:00.000Z") + i * 60_000).toISOString(), model: null, live: null, origin: "web" }) as unknown as SessionSummary,
);
type Recent = typeof import("../../../src/lib/recent");
/** The Recent region's rows as the sidebar takes them (src/components/Sidebar.tsx and src/lib/recent-preload.ts: sidebarRecent over its hits). */
const recentRows = (r: Recent): number => r.sidebarRecent(SESSIONS).length;

// ---- Compress thinking & tool calls ----------------------------------------------------------------------------

type Compression = typeof import("../../../src/lib/work-compression");
/**
 * Three working rows, a reply, then two more: how a transcript groups them, and whether an empty text block draws
 * (src/components/Thread.tsx: workRuns for its settled and streaming rows, drawsWhenCompressed for each block).
 */
async function runsOf(c: Compression): Promise<string> {
  const runs = c.workRuns([true, true, true, false, true, true], []).map((r) => (r ? String(r.steps) : "card")).join(" ");
  return `${runs}; an empty text block ${c.drawsWhenCompressed({ type: "text", text: "" }) ? "draws" : "draws nothing"}`;
}
const runsExpect = (v: boolean) => (v ? "3 3 3 card 2 2; an empty text block draws nothing" : "card card card card card card; an empty text block draws");

// ---- Summary line ----------------------------------------------------------------------------------------------

/** An Agents board row (src/components/SessionBoardRow.tsx), drawn as src/lib/session-board-row.test.ts draws one. */
let drawn: { SessionBoardRow: unknown; createSessionListState: () => unknown } | undefined;
async function drawnBoardRow(): Promise<string> {
  if (!drawn) {
    // @ts-expect-error untyped .mjs import
    const { importSsr } = await import("../../../src/lib/align-card-ssr.mjs");
    const ssr = (file: string) => importSsr(new URL(`../../../src/components/${file}`, import.meta.url), (s: string) => import.meta.resolve(s));
    drawn = { SessionBoardRow: (await ssr("SessionBoardRow.tsx")).SessionBoardRow, createSessionListState: (await ssr("SessionList.tsx")).createSessionListState };
  }
  const solid = await import("solid-js");
  const { renderToString } = await import("solid-js/web");
  const { SessionBoardRow, createSessionListState } = drawn;
  const session = { id: "s-board", path: "/proof/sessions/board.jsonl", cwd: "/proof", title: "Board row", createdAt: "2026-12-01T00:00:00.000Z", lastActiveAt: "2026-12-01T00:00:00.000Z", model: null, live: null, origin: "web" };
  const row = { session, agent: null, state: "idle", reason: null, word: "Idle", live: false, working: 0, total: 0, teams: [], lastActive: Date.parse("2026-12-01T00:00:00.000Z"), branches: [] };
  const ctx = { now: Date.parse("2026-12-02T00:00:00.000Z"), list: createSessionListState(), renaming: () => false, setRenaming() {}, spendOf: () => null, rateOf: () => null, tokensReported: false, detailsPath: null, onOpenDetails() {}, onOpenAgents() {}, onOpenSubagents() {}, onRefresh() {}, onArchiveChanged() {} };
  return renderToString(() => solid.createComponent(SessionBoardRow as never, { row, ctx, group: "idle", whereLine: () => "proof" } as never));
}
/** Whether the row draws its summary line (a session with none says "No summary yet" there). */
const summaryLine = async (): Promise<boolean> => (await drawnBoardRow()).includes("No summary yet");

// ---- Session details on hover ----------------------------------------------------------------------------------

type HoverCard = typeof import("../../../src/lib/row-hover-card");
/** A sidebar row part's tooltip (src/lib/row-card-scope.ts useRowTip inside the sidebar's RowCardScope), on a device that hovers. */
async function sidebarTip(): Promise<string> {
  const solid = await import("solid-js");
  const { renderToString } = await import("solid-js/web");
  const { RowCardScope, useRowTip } = await import("../../../src/lib/row-card-scope");
  (await import("../../../src/lib/row-hover-card")).noteHoverDevice(true);
  const html = renderToString(() => solid.createComponent(RowCardScope.Provider, { value: true, get children() { return useRowTip()("the row's title") ?? "no tooltip"; } }));
  return html.includes("no tooltip") ? "the card says it" : "its own tooltip";
}

// ---- Chat homes ------------------------------------------------------------------------------------------------

/**
 * Chat homes (Sova's settings.json storage.chatHomes), saved as the screen's switch saves it (src/components/
 * ChatStorageSetting.tsx: PUT /api/settings with its storage). Where each new chat's conversation is written: in a
 * home of its own (server/chat-homes/root.ts isHomeSessionFile), or in pi's folder for its cwd as before homes.
 */
type Layout = "its own home" | "pi's folder";
const layoutOf = async (path: string): Promise<Layout> => ((await import("../../chat-homes/root")).isHomeSessionFile(path) ? "its own home" : "pi's folder");
const homesExpect = (v: boolean): Layout => (v ? "its own home" : "pi's folder");
const homesCwd = (env: ProofEnv) => {
  const d = join(env.agentDir, "proof-homes-cwd");
  mkdirSync(d, { recursive: true });
  return d;
};
/** A new chat as the page makes one (POST /api/sessions). */
async function aNewChat(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: homesCwd(env) }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  return out.path;
}
/** New Coding Session in a project, its worktree later (POST /api/projects/<id>/overseer/coding): a build's session file. */
async function aCodingSession(env: ProofEnv): Promise<string> {
  const { theWorld } = await import("./organizations.test.helper");
  const id = (await theWorld(env)).projectId;
  const res = await env.request(`/api/projects/${encodeURIComponent(id)}/overseer/coding`, json("POST", { worktree: "later" }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a coding session: ${res.status} ${out.error}`);
  return out.path;
}
/** A finished chat in pi's folder (a question and its answer), written ten minutes ago: what a fork copies from. */
let finished = 0;
function aFinishedChat(env: ProofEnv): string {
  const dir = join(env.agentDir, "sessions", "--proof-homes--");
  mkdirSync(dir, { recursive: true });
  const id = `0197a000-0000-7000-8000-${String(++finished).padStart(12, "0")}`;
  const path = join(dir, `2026-12-01T00-00-00-000Z_${id}.jsonl`);
  const at = (n: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString();
  writeFileSync(path, [
    { type: "session", version: 3, id, timestamp: at(0), cwd: homesCwd(env) },
    { type: "message", id: "u1", parentId: null, timestamp: at(1), message: { role: "user", content: [{ type: "text", text: "question" }], timestamp: 0 } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at(2), message: { role: "assistant", content: [{ type: "text", text: "answer" }], stopReason: "stop", timestamp: 0 } },
  ].map((l) => `${JSON.stringify(l)}\n`).join(""));
  utimesSync(path, Date.now() / 1000 - 600, Date.now() / 1000 - 600);
  return path;
}
/** A fork of a finished chat at its answer, as the page's Fork asks (POST /api/sessions/fork). */
async function aFork(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions/fork", json("POST", { path: aFinishedChat(env), entryId: "a1" }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a fork: ${res.status} ${out.error}`);
  return out.path;
}

/**
 * A worker of the chat at `parent`, started as the chat host's registry starts one (server/chat-workers.ts, the
 * real registry's records: no folder of its own), its process faked: where its conversation is written, and whether
 * its record is beside it in the home.
 */
let workers = 0;
async function aWorkerOf(env: ProofEnv, parent: string): Promise<string> {
  const { WorkerRegistry } = await import("../../chat-workers");
  const { homeOfSessionFile } = await import("../../chat-homes/root");
  const procs = {
    start: async (rec: { chatId: string }) => ({
      mirror: { sessionId: rec.chatId, running: false, starting: false, compacting: false, model: null, thinking: "low", worker: { proc: `p${++workers}`, lastSettled: null } },
      at: { pid: 1000 + workers, unit: "u" },
      closed: false,
      call: async (method: string) => (method === "send" ? { queued: false, turnId: null } : method === "feedSince" ? { gap: true } : null),
      sendWorker: () => {},
    }),
    stop: async () => {},
  };
  const reg = new WorkerRegistry(procs as never, { openParent: async () => {}, logResume: () => {}, archived: () => false, autoResume: () => false });
  const cwd = homesCwd(env);
  const ref = await reg.start({
    key: `proof-homes:${++workers}`,
    spec: { kind: "worker", parent: { sessionId: "proof-parent", path: parent, workerId: `ag_${workers}` }, cwd, model: "zai/glm-5.3", thinking: "low", builtins: null, extensions: [], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true },
    session: { new: { dir: join(env.agentDir, "sessions", "--proof-homes-workers--") } },
    task: null,
  } as never);
  const home = homeOfSessionFile(ref.sessionFile);
  const recordBeside = !!home && existsSync(join(home, "workers")) && readdirSync(join(home, "workers")).some((f) => f.includes(ref.chatId));
  return `${await layoutOf(ref.sessionFile)}${recordBeside ? ", its record beside it" : ""}`;
}
const workerExpect = (v: boolean) => (v ? "its own home, its record beside it" : "pi's folder");
/** A thing made before the save: where it is written stays where it was. */
const madeBefore = (make: (env: ProofEnv) => Promise<string>) => ({
  take: make,
  observe: async (path: unknown) => {
    const said = await layoutOf(path as string);
    await release(path as string);
    return said;
  },
});

// ---- New context files and skills start on ---------------------------------------------------------------------

/**
 * Whether a context file no one has decided loads into a new chat (context-approval.json), saved as the screen's
 * switch saves it (src/lib/api.ts setContextApproval: PUT /api/settings/context-approval). The folder's AGENTS.md
 * holds a marker; the place is a new chat's first turn: whether the marker is in the model request it sends.
 */
const MARKER = "PROOF-CONTEXT-MARKER-7f3a";
const withContextFile = (dir: string): string => (mkdirSync(dir, { recursive: true }), writeFileSync(join(dir, "AGENTS.md"), `# Proof\n\n${MARKER}\n`), dir);
const loaded = (v: boolean) => (v ? "its context file loaded" : "its context file off");
const markerIn = (body: string) => loaded(body.includes(MARKER));
/** A new chat in a folder of its own with an undecided AGENTS.md (POST /api/sessions). */
async function aChatBesideAFile(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: withContextFile(join(env.agentDir, "proof-context-cwd")) }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  return out.path;
}
/** New Coding Session in a project whose root holds an undecided AGENTS.md. */
async function aCodingSessionBesideAFile(env: ProofEnv): Promise<string> {
  const { theWorld } = await import("./organizations.test.helper");
  const { readProject } = await import("../../projects/spaces");
  withContextFile(readProject((await theWorld(env)).projectId).root);
  return aCodingSession(env);
}
/** New chats start on the proof's own pi model (its address answers nothing: a turn fails offline once its request is made), Claude Code off. */
function onTheProofModel(env: ProofEnv): void {
  const [provider, model] = PROOF_PI_BASE.split("/");
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: provider, defaultModel: model, defaultThinkingLevel: "off", retry: { enabled: false } }));
  writeFileSync(join(env.agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: ["claude-code"], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
}
let proofTurns = 0;
/**
 * One message into the chat at `path`, as the page's send reaches it (chat.handle prompt, the same call profiles'
 * proof helper makes), and its turn's model request body: the request goes to the proof's offline model address and
 * fails there at once. The observation is that request's own text, so only the request is waited for (a promise the
 * fetch stub answers), never the mirror polled. Each turn's chat is new (or, for a handle, re-held after dispose), so
 * nothing waits for a previous turn's end.
 */
async function aTurnRequest(path: string): Promise<string> {
  const { acquireChat } = await import("../../chat-manager");
  const chat = await acquireChat(path);
  const was = globalThis.fetch;
  const text = `Go on. (proof turn ${++proofTurns})`;
  let body: string | undefined;
  let heard!: (b: string) => void;
  let heardTimer: ((err: Error) => void) | undefined;
  const timer = setTimeout(() => heardTimer?.(new Error(`the turn's model request never came: ${text}`)), 10_000);
  timer.unref?.();
  const heardBody = new Promise<string>((resolve, reject) => {
    heard = (b) => {
      clearTimeout(timer);
      resolve(b);
    };
    heardTimer = reject;
  });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/") && body === undefined) {
      const sent = typeof init?.body === "string" ? init.body : await new Request(input as Request, init).text();
      if (sent.includes(text)) {
        body = sent;
        heard(sent);
      }
    }
    return was(input, init);
  }) as typeof fetch;
  try {
    chat.handle({ send: () => {} } as never, { type: "prompt", text } as never);
    return await heardBody;
  } finally {
    globalThis.fetch = was;
  }
}
/** A turn of the chat at `path`: whether the folder's context file is in the model request it sends. */
const aTurnOf = async (_env: ProofEnv, path: string) => markerIn(await aTurnRequest(path));
/**
 * A chat whose first message went before the save: its next turn, on a build made after it. (One opened but not sent yet is still a new chat: its
 * build reads the switch again at its first send, and the save tells such chats, server/projects/skills-chats.ts.)
 */
const startedBefore = (make: (env: ProofEnv) => Promise<string>) => ({
  take: async (env: ProofEnv) => {
    const path = await (await import("./profiles.test.helper")).hold(await make(env));
    await aTurnOf(env, path);
    return path;
  },
  // Its next turn on a build made after the save (the chat let go and opened again): its first message fixed what loads.
  observe: async (path: unknown, env: ProofEnv) => {
    const p = path as string;
    await (await import("../../chat-manager")).disposeHeldChat(p, "the settings proof let it go");
    const held = await (await import("./profiles.test.helper")).hold(p);
    const said = await aTurnOf(env, held);
    await release(held);
    return said;
  },
});

// ---- Limit agents' CPU ----------------------------------------------------------------------------------------

/**
 * The agents' CPU ceiling (agent-cpu.json maxCores), saved as the section saves it (src/components/AgentCpuSettings.tsx:
 * PUT /api/settings/agent-cpu { maxCores }). The server's AgentCpu is the one Sova's installed service has
 * (server/agent-cpu.ts: Linux, its unit sova-runtime.service, 4096 cores so the declared rule's edges save), with a
 * stand-in systemd (systemctl --user and systemd-run) that holds what is set on each slice, as systemd does.
 */
const TREE_OF = async () => (await import("../../agent-slices")).sliceTree({});
/** What systemd holds on each slice: CPUQuotaPerSecUSec and CPUWeight as `systemctl show` prints them. */
let slices = new Map<string, { quota: string; weight: string }>();
const sliceOf = (name: string) => (slices.has(name) ? slices : slices.set(name, { quota: "infinity", weight: "[not set]" })).get(name)!;
const said = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const standInSystemd: Exec = async (file, args) => {
  if (file === "systemd-run" && args[0] === "--version") return said("systemd 258 (258)\n");
  if (file !== "systemctl" || args[0] !== "--user") return { code: 1, stdout: "", stderr: `the proof's systemd has no ${file} ${args.join(" ")}` };
  const [verb, ...rest] = args.slice(1);
  if (verb === "show" && rest[0] === "--property=Version") return said("Version=258\n");
  if (verb === "show") return said(`CPUWeight=${sliceOf(rest[0]!).weight}\nCPUQuotaPerSecUSec=${sliceOf(rest[0]!).quota}\n`);
  if (verb === "start" || verb === "stop") return said("");
  if (verb === "set-property" && rest[0] === "--runtime") {
    const it = sliceOf(rest[1]!);
    for (const a of rest.slice(2)) {
      const [k, v] = a.split("=") as [string, string];
      if (k === "CPUWeight") it.weight = v;
      if (k === "CPUQuota") it.quota = v === "" ? "infinity" : `${Number(v.replace("%", "")) / 100}s`;
    }
    return said("");
  }
  return { code: 1, stdout: "", stderr: `the proof's systemd has no ${verb}` };
};
/** The cores systemd holds a slice to, or null: none. */
const coresOn = (slice: string): number | null => (sliceOf(slice).quota === "infinity" ? null : Number(sliceOf(slice).quota.replace(/s$/, "")));
/** Sova's installed service's AgentCpu on the stand-in systemd (each made fresh, as a server's start makes it). */
const installedCpu = async () =>
  new (await import("../../agent-cpu")).AgentCpu({
    exec: standInSystemd,
    env: {},
    platform: "linux",
    cores: () => 4096,
    ownCgroup: () => "0::/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service\n",
    legacyBusy: () => false,
    ppid: () => 4321,
  });
/** A ceiling systemd holds that no save of the proof makes (what a start must replace with the saved one). */
const STALE_CORES = 3;
/**
 * The merge queue's steps, run as the queue runs them (server/merge-queue/cpu-limit.ts runInLimit, its program stood in
 * for, held open until the proof ends it). Its parts are set once, in the binding's prepare, never while a step runs
 * (setChecksLimitForTest resets its count of running steps).
 */
interface Step {
  /** Where it runs: "in <the checks' slice>" (a scope under the limit), or "plainly". */
  ran: string;
  end(): Promise<void>;
}
let starting: ((argv: string[]) => Promise<void>) | null = null;
const stepsDeps = () => ({
  exec: standInSystemd,
  platform: "linux" as const,
  sample: () => null,
  bindsTo: () => null,
  run: async (argv: string[]) => {
    const s = starting!;
    starting = null;
    await s(argv);
    return { code: 0, timedOut: false, aborted: false, ms: 1, out: "" };
  },
});
/** Start one step and wait until its program runs (the hold, if any, placed). */
async function startStep(): Promise<Step> {
  const { runInLimit } = await import("../../merge-queue/cpu-limit");
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  return new Promise<Step>((started) => {
    let done: Promise<unknown> = Promise.resolve();
    starting = async (argv) => {
      started({ ran: argv[0] === "systemd-run" ? `in ${argv.find((a) => a.startsWith("--slice="))?.slice(8)}` : "plainly", end: async () => (open(), void (await done)) });
      await gate;
    };
    done = runInLimit(["true"], { label: "proof", cwd: tmpdir(), env: {}, timeoutMs: 60_000 } as Parameters<typeof runInLimit>[1]);
  });
}
/**
 * The step running across a save (taken before it while the limit is on, at most one per save: `taken`), ended before the
 * next save's is taken; and where the last step started by the next-step place ran.
 */
let across: { step: Step; at: number } | null = null;
let saves = 0;
let lastRan = "no step yet";
const endAcross = async () => {
  const a = across;
  across = null;
  await a?.step.end();
};
/** Three quarters of the limit, at least a hundredth of a core: the agents' hold while a step runs (§app.load-priority/checks). */
const heldCores = (max: number): number => Math.max(1, Math.round(max * 75)) / 100;
/**
 * The hold a place reads (`read`), now: while the step running since before the save holds the agents, that step's (a save
 * reaches it at once); with none (the limit was off as it started, so it holds nothing), during a step started now, and
 * once that ends the hold must be lifted.
 */
async function holdNow<T>(read: () => T | Promise<T>, said: (t: T) => string): Promise<string> {
  if (across) return said(await read());
  const step = await startStep();
  const during = said(await read());
  await step.end();
  const left = coresOn((await TREE_OF()).agents);
  return left === null ? during : `${during}; still held to ${left} cores after it ended`;
}
const agentsSaid = (cores: number | null) => (cores === null ? "the agents not held" : `the agents held to ${cores} cores`);
const agentsExpect = (v: number | null) => agentsSaid(v === null ? null : heldCores(v));
const noteOf = async () => (await import("../../ws")).slowStartNote.hold();
const noteSaid = (h: { cores: number; max: number } | null) => (h ? `the note: the agents held to ${h.cores} of ${h.max} cores` : "no note");
const noteExpect = (v: number | null) => noteSaid(v === null ? null : { cores: heldCores(v), max: v });
/**
 * The slice the resource monitor measures as its "Merge queue checks" group, as the one function a server makes at its
 * start (server/agent-cpu-wiring.ts monitorChecksSlice) answers at a tick; made and asked once in the binding's prepare,
 * before every save, as the server's own is. The first tick that finds the limit on asks once whether it can apply on
 * this computer, answering no group until that answer comes.
 */
let monitorSlice: () => string | null = () => null;
const monitorSaid = (slice: string | null) => (slice === null ? "no Merge queue checks group" : `the Merge queue checks group measured on ${slice}`);
/** A step running since before the save, while the limit is on (one for the save, whichever place takes it first); off, nothing open. */
const acrossTheSave = <O>(observe: () => Promise<O>) => ({
  take: async (): Promise<unknown> => {
    if (across?.at === saves) return across.step;
    await endAcross();
    if ((await import("../../agent-cpu")).agentCpu().saved() === null) return NOTHING_OPEN;
    across = { step: await startStep(), at: saves };
    return across.step;
  },
  observe: async () => observe(),
});

const GENERAL_SETTINGS = {
  ...UPDATES_BINDINGS,
  "general.recent-count": {
    prepare: async () => void (await import("../../../src/lib/recent")).setRecentCount(5),
    values: [7],
    save: async (v: number) => ((await import("../../../src/lib/recent")).setRecentCount(v), done()),
    places: {
      page: [
        {
          seam: "src/components/Sidebar.tsx (the Recent region, and src/lib/recent-preload.ts its preload): src/lib/recent.ts sidebarRecent, the count as set by setRecentCount",
          observe: async () => recentRows(await import("../../../src/lib/recent")),
          expect: (v: number) => v,
          opened: openPage(async () => recentRows(await import("../../../src/lib/recent"))),
        },
        {
          seam: "src/components/Sidebar.tsx on a page loading next: src/lib/recent.ts sidebarRecent, the count as the module reads this browser's storage",
          observe: async () => recentRows(await nextPage<Recent>("../../../src/lib/recent.ts")),
          expect: (v: number) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.compress-work": {
    prepare: async () => (await import("../../../src/lib/work-compression")).setCompressWork(true),
    save: async (v: boolean) => ((await import("../../../src/lib/work-compression")).setCompressWork(v), done()),
    places: {
      page: [
        {
          seam: "src/components/Thread.tsx (a transcript's working rows and blocks): src/lib/work-compression.ts workRuns and drawsWhenCompressed, as set by setCompressWork",
          observe: async () => runsOf(await import("../../../src/lib/work-compression")),
          expect: runsExpect,
          opened: openPage(async () => runsOf(await import("../../../src/lib/work-compression"))),
        },
        {
          seam: "src/components/Thread.tsx on a page loading next: src/lib/work-compression.ts workRuns and drawsWhenCompressed, as the module reads this browser's storage",
          observe: async () => runsOf(await nextPage<Compression>("../../../src/lib/work-compression.ts")),
          expect: runsExpect,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
        // Thread.tsx's second use of the switch, in its own markup: whether a streaming row is wrapped as a chain row.
        { pending: "the live row's wrap (<Show when={compressWork()}> around a streaming block): drawn only by the streaming transcript, which this world doesn't draw; future proof: a browser-conditions test rendering Thread's streaming row over a reactive compressWork read", by: "src/components/Thread.tsx" },
      ],
    },
  },
  "general.summary-line": {
    prepare: async () => (await import("../../../src/lib/summary-line")).setShowSummaries(true),
    save: async (v: boolean) => ((await import("../../../src/lib/summary-line")).setShowSummaries(v), done()),
    places: {
      page: [
        {
          seam: "src/components/SessionBoardRow.tsx (an Agents board row, drawn): its summary line under showSummaries(), as set by setShowSummaries",
          observe: summaryLine,
          expect: (v: boolean) => v,
          opened: openPage(summaryLine),
        },
        {
          seam: "src/components/SessionBoardRow.tsx on a page loading next: src/lib/summary-line.ts showSummaries as the module reads this browser's storage",
          observe: async () => (await nextPage<typeof import("../../../src/lib/summary-line")>("../../../src/lib/summary-line.ts")).showSummaries(),
          expect: (v: boolean) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.hover-details": {
    prepare: async () => (await import("../../../src/lib/row-hover-card")).setRowHoverCard(false),
    save: async (v: boolean) => ((await import("../../../src/lib/row-hover-card")).setRowHoverCard(v), done()),
    places: {
      page: [
        {
          seam: "src/lib/row-card-scope.ts useRowTip (a sidebar row's tooltip, in the sidebar's RowCardScope) over rowHoverCard(), as set by setRowHoverCard",
          observe: sidebarTip,
          expect: (v: boolean) => (v ? "the card says it" : "its own tooltip"),
          opened: openPage(sidebarTip),
        },
        {
          seam: "src/lib/row-card-scope.ts on a page loading next: src/lib/row-hover-card.ts rowHoverCard as the module reads this browser's storage",
          observe: async () => (await nextPage<HoverCard>("../../../src/lib/row-hover-card.ts")).rowHoverCard(),
          expect: (v: boolean) => v,
          opened: { none: "a page loading next reads the storage as it loads; one loaded before the save is the page above" },
        },
      ],
    },
  },
  "general.chat-homes": {
    save: (v: boolean, env) => env.request("/api/settings", json("PUT", { storage: { chatHomes: v } })),
    places: {
      "new-chats": [
        {
          seam: "server/app.ts POST /api/sessions → server/chat-homes/place.ts createNewChatFile: where the new chat's conversation is written",
          observe: async (env) => {
            const p = await aNewChat(env);
            const said = await layoutOf(p);
            await release(p);
            return said;
          },
          expect: homesExpect,
          opened: madeBefore(aNewChat),
        },
        {
          seam: "server/build-loadout.ts makeSessionFile (New Coding Session, POST /api/projects/<id>/overseer/coding): where the coding session's conversation is written",
          observe: async (env) => {
            const p = await aCodingSession(env);
            const said = await layoutOf(p);
            await release(p);
            return said;
          },
          expect: homesExpect,
          opened: madeBefore(aCodingSession),
        },
        {
          seam: "server/session-fork-routes.ts POST /api/sessions/fork → newChatPlacer: where the fork's conversation is written",
          observe: async (env) => {
            const p = await aFork(env);
            const said = await layoutOf(p);
            await release(p);
            return said;
          },
          expect: homesExpect,
          opened: madeBefore(aFork),
        },
      ],
      workers: {
        seam: "server/chat-workers.ts start → placedByParent: where a new chat's worker's conversation and record are written",
        observe: async (env) => aWorkerOf(env, await aNewChat(env)),
        expect: workerExpect,
        // A chat made before the save: its worker started after it is written where that chat's helpers always were.
        opened: { take: aNewChat, observe: (parent, env) => aWorkerOf(env, parent as string) },
      },
    },
  },
  "general.context-approval": {
    // The save tells open chats in a coalescing window a burst shares (GATHER.ms, 120 ms; product source: "tests set
    // 0"): the proof's saves each wait it otherwise, and it proves the switch at a chat's first message, not the window.
    prepare: async (env) => {
      onTheProofModel(env);
      (await import("../../projects/skills-chats")).GATHER.ms = 0;
    },
    save: (v: boolean, env) => env.request("/api/settings/context-approval", json("PUT", { allowWithoutAsking: v })),
    places: {
      "new-chats": {
        seam: "server/chat-manager.ts a new chat's build (folderRuleFor) → server/approvals.ts approvalLookupForCwd: whether an undecided context file reaches its first turn",
        observe: async (env) => {
          const p = await aChatBesideAFile(env);
          const said = await aTurnOf(env, p);
          await release(p);
          return said;
        },
        expect: loaded,
        opened: startedBefore(aChatBesideAFile),
      },
      "project-sessions": {
        seam: "server/projects/folder-rule.ts folderRuleForCwd (New Coding Session in a project) → whether the project's undecided context file reaches its first turn",
        observe: async (env) => {
          const p = await aCodingSessionBesideAFile(env);
          const said = await aTurnOf(env, p);
          await release(p);
          return said;
        },
        expect: loaded,
        opened: startedBefore(aCodingSessionBesideAFile),
      },
      overseer: {
        pending:
          "the Overseer's loadout takes its folder's rule at each build (server/overseer.ts overseerFolderRule, loader.folderRule.asking): server/settings-proof/handoff-overseer.test.ts proves the start record follows the switch (R5 layer 1); future proof: a proveOnePlace over the Overseeer's own loadout folder-rule read (a chat started by the Overseer against an undecided AGENTS.md)",
      },
    },
  },
  "general.agent-cpu": {
    prepare: async () => {
      await endAcross();
      (await import("../../merge-queue/cpu-limit")).setChecksLimitForTest(stepsDeps());
      slices.clear();
      saves = 0;
      lastRan = "no step yet";
      const cpu = await import("../../agent-cpu");
      cpu.setAgentCpuForTest(await installedCpu());
      monitorSlice = (await import("../../agent-cpu-wiring")).monitorChecksSlice();
      monitorSlice();
      await cpu.agentCpu().obstacle();
    },
    // Off, saved as the section's Off saves it.
    values: [null],
    save: (v: number | null, env) => (saves++, env.request("/api/settings/agent-cpu", json("PUT", { maxCores: v }))),
    places: {
      server: [
        {
          seam: "server/agent-cpu.ts AgentCpu.set (PUT /api/settings/agent-cpu): the CPU quota systemd holds sova.slice, the agents' ceiling, to",
          observe: async () => coresOn((await TREE_OF()).ceiling),
          expect: (v: number | null) => v,
          opened: { none: "the ceiling is one property of sova.slice that each save sets in systemd; the chats, jobs and services running in it are held by it at once, and nothing keeps a copy of it" },
        },
        {
          seam: "server/agent-cpu-wiring.ts monitorChecksSlice (server/index.ts gives it to startResourceMonitor as checksSlice, asked at each tick): the slice the monitor measures as its \"Merge queue checks\" group, from its next tick (the first after a server's first save turning the limit on asks whether it can apply here, so from the tick after)",
          // Two ticks: the first that finds the limit on, on a server that hasn't looked yet, asks once whether it can apply here.
          observe: async () => (monitorSlice(), await (await import("../../agent-cpu")).agentCpu().obstacle(), monitorSaid(monitorSlice())),
          expect: (v: number | null) => monitorSaid(v === null ? null : "sova-checks.slice"),
          opened: { none: "at each tick the monitor asks the one function its server made at the start; this place asks that very function, made before every save" },
        },
        // server/index.ts's other read: at the start, macOS only.
        { pending: "macOS only: at Sova's start with the limit saved on, what a server before it left paused under the limit runs again (server/agent-cpu-mac/ resumeLeftover); this proof's AgentCpu is Linux's; future proof: an AgentCpu with platform darwin and a stand-in throttler/paused set at applyAtStart", by: "server/index.ts" },
        {
          seam: "server/agent-cpu-wiring.ts applyAgentCpuAtStart (server/index.ts at Sova's start) on a server made now (its own AgentCpu), with systemd holding sova.slice to another ceiling: the one it holds after",
          // A server of its own on a systemd of its own, so the running server's steps and hold are left as they are.
          observe: async () => {
            const tree = await TREE_OF();
            const cpu = await import("../../agent-cpu");
            const [running, machine] = [cpu.agentCpu(), slices];
            slices = new Map();
            try {
              sliceOf(tree.ceiling).quota = `${STALE_CORES}s`;
              cpu.setAgentCpuForTest(await installedCpu());
              await (await import("../../agent-cpu-wiring")).applyAgentCpuAtStart();
              return coresOn(tree.ceiling);
            } finally {
              slices = machine;
              cpu.setAgentCpuForTest(running);
            }
          },
          expect: (v: number | null) => v,
          opened: { none: "a start applies the saved ceiling once; one before the save applied what was saved then, and the save itself reaches sova.slice at once (the place above)" },
        },
      ],
      // Looked at first after a save (its follower is declared first): the step running since before it is still
      // the only one, so a hold a save places on it is the save's own, not a new step's.
      "open-chats": {
        seam: "server/ws.ts slowStartNote.hold (a starting chat's note that the agents are held, start_slow) → server/agent-cpu.ts holdFact, while a merge queue step runs",
        observe: async () => holdNow(noteOf, noteSaid),
        expect: noteExpect,
        opened: acrossTheSave(async () => noteSaid(await noteOf())),
      },
      "merge-queue": [
        {
          seam: "server/agent-cpu.ts holdAgents (placed as a merge queue step starts under the limit; AgentCpu.set places it again): the agents' hold on sova-agents.slice while a step runs",
          observe: async () => holdNow(async () => coresOn((await TREE_OF()).agents), agentsSaid),
          expect: agentsExpect,
          opened: acrossTheSave(async () => agentsSaid(coresOn((await TREE_OF()).agents))),
        },
        // queue.ts's own read: the hold the queue's view carries while it checks (agentsHoldFor over holdFact, the place above).
        { pending: "the Checking now row's note of the agents' hold (MergeQueue's view: agentsHoldFor over AgentCpu.holdFact): shown only while a queue's run or dry run checks, which this world doesn't run; future proof: a MergeQueue view test with a checking run and holdFact set", by: "server/merge-queue/queue.ts" },
        {
          seam: "server/merge-queue/cpu-limit.ts runInLimit (a step the queue runs: a check, a setup or install step, the docs step, the page build): where the queue's latest step runs",
          observe: async () => lastRan,
          expect: (v: number | null) => (v === null ? "plainly" : "in sova-checks.slice"),
          step: {
            name: "the queue's next step",
            run: async () => {
              const step = await startStep();
              lastRan = step.ran;
              await step.end();
            },
          },
          opened: { none: "a step's place is fixed as it starts (its program runs in a scope or plainly to its end): the step running across a save is the before of the queue's next step, proven above" },
        },
      ],
    },
  },
  "general.briefing-mode": {
    // Saved as its row saves it: PUT /api/settings/team-briefing-mode with the chosen word.
    save: (v: "all" | "one", env) => env.request("/api/settings/team-briefing-mode", json("PUT", { mode: v })),
    places: {
      teams: { provenIn: "server/settings-proof/receiver-subagents-teams.test.ts", by: "pi-config/extensions/subagents/index.ts" },
    },
  },
  "general.end-review": {
    // Saved as its row saves it: PUT /api/settings/end-review with the switch's value.
    values: [false, true],
    save: (v: boolean, env) => env.request("/api/settings/end-review", json("PUT", { on: v })),
    places: {
      "open-chats": [
        {
          seam: "server/modes/engine.ts modeBlock and CensusHook.takeProcedure (endReviewOn(agentDir)): the chat's agreed-list paragraph and AGREED.md hand-over follow End review, read afresh at each use",
          observe: async (env) => endReviewOn(env.agentDir),
          expect: (v: boolean) => v,
          opened: { none: "the chat's next prompt and hand-over read the switch afresh through endReviewOn; nothing keeps a copy across a save" },
        },
        {
          seam: "server/spec-review-needed.ts draftsToReview (endReviewOn() with spec mode on), which markBranch asks: whether the done mark waits for the work's review",
          observe: async (env) => endReviewOn(env.agentDir),
          expect: (v: boolean) => v,
          opened: { none: "the done mark reads the switch afresh through endReviewOn; nothing keeps a copy across a save" },
        },
        {
          seam: "server/session-spec.ts liveSessionSpec.endReview (endReviewOn()): whether the Spec tab says an owed end check is not on record yet, or that none is needed",
          observe: async () => (await import("../../session-spec")).liveSessionSpec.endReview(),
          expect: (v: boolean) => v,
          opened: { none: "each read of the tab asks endReviewOn afresh; nothing keeps a copy across a save" },
        },
      ],
    },
  },
  "general.worker-priority": {
    // Saved through the Create chat card's own writer (writeWorkerNice, what the workers.priority card's Apply calls), refusing what the declaration's rule refuses.
    values: [0, 14, 19],
    save: (v: number) => {
      const r = check(GENERAL["general.worker-priority"].rule!, typeof v === "number" ? v : null);
      if (!r.ok) return Promise.resolve(new Response(JSON.stringify({ error: r.message }), { status: 400 }));
      writeWorkerNice(v);
      return Promise.resolve(new Response("{}", { status: 200 }));
    },
    places: {
      workers: {
        seam: "server/process-priority.ts readWorkerNice and installWorkerNice: the sova:worker-nice hook pi-config/extensions/subagents/priority.ts workerNice reads at each worker's start (and the renice line its tool commands take), and what readWorkerNice answers",
        observe: async () => {
          installWorkerNice();
          return { readWorkerNice: readWorkerNice({}), hook: workerNice() };
        },
        expect: (v: number) => ({ readWorkerNice: v, hook: v }),
        opened: { none: "the hook is read at each worker's start and each tool command (pi-config's workerNice, the sandbox prefix): nothing keeps a copy across a save" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

export const GENERAL_BINDINGS = { ...GENERAL_SETTINGS, ...UPDATES_ACTIONS, "general.move-chats": MOVE_CHATS };
