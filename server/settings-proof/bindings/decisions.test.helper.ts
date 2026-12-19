/**
 * Settings → Decisions, proven (shared/settings/decisions.ts). Saved the way the screen saves: the whole
 * decisions settings as loaded, one field changed, through PUT /api/settings/decisions. The places:
 * - decisions (the checks themselves): who the server's one decision chain asks, in order
 *   (server/decide-runtime.ts decisionRuntime().chain.status(), the chain every feature's check goes
 *   through: attention flags, message labels, reconcile, the merge follow-up);
 * - open-chats: whether a message you type in a chat is labelled (server/message-labeller.ts, driven
 *   through the server's own wiring, server/message-labeller-wiring.ts, with only the decision model
 *   and the session list replaced): only messages sent while the switch is on are;
 * - open-chats, also: a queued message's press, a program's message, a Land press and a button's press are
 *   recorded only while it is on (server/message-labels.ts);
 * - usage: a chat's Time Spent shows Your Messages only while it is on, and the usage view's Time Spent tab
 *   offers Your Messages only while it is on (server/usage-routes.ts, through the usage helper in-process).
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { EventEmitter } from "node:events";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { join } from "node:path";
import type { DecisionSettings, SessionSummary, WorkerChoice } from "../../../shared/protocol";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_MODEL } from "../harness.test.helper";
import { scratchRoot } from "../../test-scratch";

/** Save one field of the Decisions form as Save Changes does: the settings as loaded, that field changed. */
async function saveForm(env: ProofEnv, change: (s: DecisionSettings) => void): Promise<Response> {
  const info = (await (await env.request("/api/settings/decisions")).json()) as { settings: DecisionSettings };
  const s = structuredClone(info.settings);
  change(s);
  return env.request("/api/settings/decisions", json("PUT", s));
}

/** A stored Jev key, written by its owner (no check against Jev: the unit tier fetches nothing). */
async function keyed(): Promise<void> {
  (await import("../../decide-secret")).writeJevKey("fake-jev-key".padEnd(24, "x"));
}

/** Who the chain asks now, in order: each provider's id. */
async function asked(): Promise<string[]> {
  return askedBy(await runtime());
}
const runtime = async () => (await import("../../decide-runtime")).decisionRuntime();
const askedBy = (rt: unknown): string[] => (rt as Awaited<ReturnType<typeof runtime>>).chain.status().providers.map((p) => p.id);
/** The server's one runtime, held from before the save: it must follow the next check, not keep what it read first. */
const longLived = { take: runtime, observe: async (rt: unknown) => askedBy(rt) };

let chats = 0;
/** A chat's session file, made before anything is typed in it. */
function openChat(env: ProofEnv): string {
  const dir = join(env.agentDir, "sessions", "--proof-labels--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-label-${++chats}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: new Date().toISOString(), cwd: join(env.agentDir, "proof-cwd") })}\n`);
  return path;
}
/** Type a message in that chat now, then let the labeller run one pass: was it asked to label it? */
async function typedAndLabelled(path: string, env: ProofEnv, terminal = false): Promise<boolean> {
  const sent = Date.now() + 1000;
  const id = `m${sent}`;
  appendFileSync(path, `${JSON.stringify({ type: "message", id, parentId: null, timestamp: new Date(sent).toISOString(), message: { role: "user", timestamp: sent, content: [{ type: "text", text: "make the header smaller" }] } })}\n`);
  const { MessageLabeller } = await import("../../message-labeller");
  const { messageLabellerDeps } = await import("../../message-labeller-wiring");
  const { createFakeProvider } = await import("../../decide-fake");
  const model = createFakeProvider({ id: "jev", reply: { label: { probabilities: { specifying: 0, directing: 0, reworking: 0, asking: 1, unsorted: 0 } } } });
  const row = { id: path, path, cwd: join(env.agentDir, "proof-cwd"), lastActiveAt: new Date(sent).toISOString(), origin: terminal ? "external" : "web", live: null, archived: false } as unknown as SessionSummary;
  // A terminal session: started outside Sova and not held here.
  const labeller = new MessageLabeller({ ...messageLabellerDeps(), provider: () => model, list: async () => [row], row: async () => row, held: () => !terminal, now: () => sent + 1000 });
  await labeller.tick();
  return model.calls.some((c) => c.purpose === "message-label");
}

let recorded = 0;
/**
 * In a chat already open, a queued message's press, a program's message, a Land press and a button's press,
 * each recorded the way the server records them (server/message-labels.ts): which of them were kept.
 */
async function recordsKept(path: string): Promise<string[]> {
  const ml = await import("../../message-labels");
  const session = path.split("_").pop()!.replace(/\.jsonl$/, "");
  const before = ml.messageLabelStore().read(session);
  const n = ++recorded;
  const now = Date.now();
  ml.recordPress(path, `press-${n}`, now - 5000, now);
  ml.recordProgram(path, `program-${n}`);
  ml.recordLand(session, now + n);
  ml.recordActed(path, `answer ${n}`, now);
  const after = ml.messageLabelStore().read(session);
  return [
    ...(after.presses.size > before.presses.size ? ["press"] : []),
    ...(after.program.size > before.program.size ? ["program"] : []),
    ...(after.lands.length > before.lands.length ? ["land"] : []),
    ...(after.acted.length > before.acted.length ? ["acted"] : []),
  ];
}
const ALL_RECORDS = ["press", "program", "land", "acted"];

/**
 * The usage helper answering in-process, built as the child builds it (server/usage-helper/service.ts) on
 * the scratch agent dir: the route's outer port. A helper made before a save is the long-lived one.
 */
async function usageHelper(env: ProofEnv): Promise<unknown> {
  const { createService } = await import("../../usage-helper/service");
  const { chatStateRoot } = await import("../../state-root");
  const root = join(env.agentDir, "usage-proof", String(++recorded));
  mkdirSync(join(root, "sova"), { recursive: true });
  return createService({ usageRoot: join(root, "usage", "v1"), stateDir: join(root, "sova", "usage-ledger"), pricesPath: join(root, "sova", "model-prices.json"), labelsDir: join(chatStateRoot(), "message-labels"), log: () => {}, prices: { enabled: false } });
}
/** The Time Spent tab as the page loads it (GET /api/usage/time), through that helper: is Your Messages offered? */
async function yourMessagesOffered(helper: unknown, env: ProofEnv): Promise<boolean> {
  const svc = helper as { answer(req: Record<string, unknown>): Promise<unknown> };
  const { setUsageAsker } = await import("../../usage-helper/client");
  setUsageAsker(async (op, params) => ({ status: 200, body: Buffer.from(JSON.stringify(await svc.answer({ ...params, op }))) }));
  try {
    const res = await env.request("/api/usage/time?range=7d");
    if (!res.ok) throw new Error(`GET /api/usage/time: ${res.status} ${await res.text()}`);
    return ((await res.json()) as { messages: { enabled: boolean } }).messages.enabled;
  } finally {
    setUsageAsker(null);
  }
}

const HAIKU: WorkerChoice = { backend: "claude-code", model: "claude-haiku-4-5", effort: "low" };
/** A second claude-code pick that differs from HAIKU in model and effort both. */
const OPUS_HIGH: WorkerChoice = { backend: "claude-code", model: "claude-opus-5-5", effort: "high" };
/** A pi pick (the other branch of server/decide-llm.ts: pi's model runtime, not a `claude` run). */
const PI_MEDIUM: WorkerChoice = { backend: "pi", model: PROOF_PI_MODEL, effort: "medium" };

/**
 * The decision runtime as the server builds it (server/decide-runtime.ts createDecisionRuntime: its own
 * settings and key readers), with only its outer ports faked: Jev unreachable, and `claude` a recording stand-in
 * that answers. One canned check through it: which model and effort the fallback ran, or null if none ran.
 */
type Ran = { backend: string; model: string; effort: string | null };
async function fallbackRuntime(env: ProofEnv): Promise<{ rt: { provider: { decide(r: unknown): Promise<unknown> } }; runs: Ran[] }> {
  const { createDecisionRuntime } = await import("../../decide-runtime");
  const runs: Ran[] = [];
  const at = (args: string[], flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1]! : null);
  // pi's model runtime: every model known, authed and reasoning, each completion recorded with the model and
  // the reasoning it was asked for.
  const runtime = {
    getModel: (provider: string, id: string) => ({ id, provider, reasoning: true }),
    hasConfiguredAuth: () => true,
    completeSimple: async (model: { id: string; provider: string }, _ctx: unknown, options?: { reasoning?: string }) => {
      runs.push({ backend: "pi", model: `${model.provider}/${model.id}`, effort: options?.reasoning ?? "off" });
      return { content: [{ type: "text", text: JSON.stringify({ asks: { p: 0.9 } }) }], stopReason: "stop", usage: { input: 1, output: 1 } };
    },
  };
  const spawn = ((_bin: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => void };
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    runs.push({ backend: "claude-code", model: at(args, "--model")!, effort: at(args, "--effort") });
    child.stdin.on("finish", () => {
      child.stdout.end(JSON.stringify({ type: "result", is_error: false, result: "", structured_output: { asks: { p: 0.9 } } }));
      setImmediate(() => child.emit("close", 0));
    });
    child.stdin.resume();
    return child;
  }) as unknown as typeof import("node:child_process").spawn;
  const rt = createDecisionRuntime({
    fetch: (async () => {
      throw new Error("Jev unreachable (the proof's stand-in)");
    }) as unknown as typeof fetch,
    llm: { claudeBin: "claude", spawn, runtime: async () => runtime as never, agentDir: () => env.agentDir },
    callsFile: null,
    log: () => {},
  });
  return { rt, runs };
}
async function fallbackRan(h: Awaited<ReturnType<typeof fallbackRuntime>>): Promise<Ran | null> {
  const before = h.runs.length;
  try {
    await h.rt.provider.decide({ purpose: "attention", state: { assistant_last: "Shall I push?" }, questions: { asks: { type: "boolean", instructions: "Does it ask?" } } });
  } catch {
    // Nobody could answer: nothing ran.
  }
  return h.runs[before] ?? null;
}
/** What a pick runs as: its backend, its model (stored canonical, and handed on as stored) and its effort. */
const ranAs = (v: WorkerChoice | null): Ran | null => (v ? { backend: v.backend, model: v.model, effort: v.effort ?? null } : null);

let turns = 0;
/** A chat whose turn just ended with a question to the person: its session file and the row the list gives it. */
function aFinishedTurn(env: ProofEnv, origin: "web" | "external" = "web"): SessionSummary {
  const dir = join(env.agentDir, "sessions", "--proof-attention--");
  mkdirSync(dir, { recursive: true });
  const id = `proof-attention-${++turns}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  const ms = Date.now() - 1000;
  const at = new Date(ms).toISOString();
  const cwd = join(env.agentDir, "proof-cwd");
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: ms, content: [{ type: "text", text: "make the header smaller" }] } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at, message: { role: "assistant", timestamp: ms, stopReason: "stop", content: [{ type: "text", text: "Done. Shall I push it?" }] } },
  ];
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return { id, path, cwd, title: "Header", lastActiveAt: at, origin, live: null, archived: false } as unknown as SessionSummary;
}
/**
 * The attention signals as the server builds them (server/attention-signals-wiring.ts), the decision chain, the list and
 * the live records replaced: one long-lived instance, as the server's.
 */
async function attentionPass(env: ProofEnv, terminal = false) {
  const { AttentionSignals } = await import("../../attention-signals");
  const { attentionSignalsDeps } = await import("../../attention-signals-wiring");
  const { createFakeProvider } = await import("../../decide-fake");
  const model = createFakeProvider({ id: "jev", reply: { asks: { p: 0.9 } } });
  const rows: SessionSummary[] = [];
  const at = (path: string) => rows.find((r) => r.path === path);
  const signals = new AttentionSignals({
    ...attentionSignalsDeps(),
    provider: () => model,
    list: async () => rows,
    row: async (path) => at(path),
    summary: async (path) => at(path) ?? null,
    lastReply: (path) => (at(path) ? { at: Date.parse(at(path)!.lastActiveAt), stopReason: "stop" } : undefined),
    held: () => !terminal,
    liveRecords: () => [],
    changed: () => {},
  });
  return { signals, model, rows, terminal };
}
/** A new turn ends in a chat, and the pass looks: was the decision model asked whether it needs the person? */
async function askedAboutTurn(h: Awaited<ReturnType<typeof attentionPass>>, env: ProofEnv): Promise<boolean> {
  const row = aFinishedTurn(env, h.terminal ? "external" : "web");
  h.rows.push(row);
  const before = h.model.calls.length;
  await h.signals.tick();
  return h.model.calls.slice(before).some((c) => c.purpose === "attention");
}

/** A chat's session file holding these entries after its first message. */
function aChatWith(env: ProofEnv, kind: string, entries: Record<string, unknown>[]): string {
  const dir = join(env.agentDir, "sessions", `--proof-${kind}--`);
  mkdirSync(dir, { recursive: true });
  const id = `proof-${kind}-${++turns}`;
  const path = join(dir, `2026-12-18T00-00-00-000Z_${id}.jsonl`);
  const at = new Date().toISOString();
  let parent = "u1";
  const lines = [
    { type: "session", version: 3, id, timestamp: at, cwd: join(env.agentDir, "proof-cwd") },
    { type: "message", id: "u1", parentId: null, timestamp: at, message: { role: "user", timestamp: Date.now(), content: [{ type: "text", text: "plan the cleanup" }] } },
    ...entries.map((e, i) => {
      const line = { id: `e${i}`, parentId: parent, timestamp: at, ...e };
      parent = line.id;
      return line;
    }),
  ];
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return path;
}
/** A chat whose alignment card has open questions (the align tool's result, as the mode writes it). */
async function aChatWithOpenCard(env: ProofEnv): Promise<string> {
  const { applyAlignCall } = await import("../../../pi-config/extensions/mode/align.ts");
  const q = (topic: string) => ({ topic, ask: `What about ${topic}?`, options: [{ label: "Drop it", tradeoff: "Gone for good" }, { label: "Keep it", tradeoff: "Nothing changes" }], recommendation: { choice: "Keep it", why: "safer" } });
  const doc = applyAlignCall([], { ops: [{ op: "create", title: "Cleanup", summary: "Drop old tables.", questions: [q("a"), q("b")] }] }, { now: new Date().toISOString(), readFile: () => "" }).details.doc!;
  return aChatWith(env, "triage", [{ type: "message", message: { role: "toolResult", toolCallId: "c1", toolName: "align", isError: false, content: [{ type: "text", text: "ok" }], details: { v: 1, doc, changes: [], line: "" }, timestamp: Date.now() } }]);
}
/** A chat whose worker just reported its task done (the subagent-complete note). */
const aChatWithWorkerReport = (env: ProofEnv): string =>
  aChatWith(env, "checks", [{ type: "custom_message", customType: "subagent-complete", display: true, content: "### ag_01 (builder) — waiting · task success\nModel: zai/glm-5.3 · thinking: low\n\nAll done, tests pass." }]);
/** The page asks a route about that chat (GET /api/sessions/<route>?path=…): was Jev sent a check? */
async function routeAsked(env: ProofEnv, route: string, path: string): Promise<boolean> {
  const { sentToJev } = await import("../jev-stand-in.test.helper");
  return (await sentToJev(async () => (await env.request(`/api/sessions/${route}?path=${encodeURIComponent(path)}`)).text())) > 0;
}
/**
 * A chat whose team of workers has gone quiet, as the stall scan records it (the signals store), and its row: one per
 * proof world, made before the saves it is read across (the digest reads every listed chat).
 */
const stalledTeams = new Map<string, SessionSummary>();
/**
 * That world's stalled team, listed: made once, the list told as the session folder's watch tells it. The digest's memo is
 * dropped once when it is made, since its arrival is not what this proves; after that, only a save drops it.
 */
async function theStalledTeam(env: ProofEnv): Promise<SessionSummary> {
  let row = stalledTeams.get(env.agentDir);
  if (!row) {
    stalledTeams.set(env.agentDir, (row = aFinishedTurn(env)));
    (await import("../../list-generation")).sessionsChanged();
    (await import("../../attention-memo")).attentionChanged();
  }
  await stillStalled(row);
  return row;
}
/** The stall scan finds that team quiet still (another place's pass may have run the scan over its own list meanwhile). */
async function stillStalled(row: SessionSummary): Promise<void> {
  const { updateSignals } = await import("../../signals-store");
  const now = Date.now();
  updateSignals((d) => void (d.stalls[row.id] = { since: now - 20 * 60_000, at: now, names: ["ag_01"] }));
}
/**
 * The Overseer's digest as a turn's sova_attention reads it (server/overseer-tools.ts deps.digest → server/overseer.ts
 * attentionDigest with no list of its own), so through its ~3 s memo: is that chat's stalled team in it? A memo that
 * outlived a save would answer what was read before it.
 */
async function stallInDigest(row: SessionSummary): Promise<boolean> {
  const { attentionDigest } = await import("../../overseer");
  return (await attentionDigest()).items.some((i) => i.kind === "team-stalled" && i.path === row.path);
}
/** A chat whose last reply the attention pass found asking the person (the signals store), as its path. */
async function anAskingChat(env: ProofEnv): Promise<string> {
  const row = aFinishedTurn(env);
  await stillAsking(row.path);
  return row.path;
}
/**
 * The attention pass's verdict on that chat's last reply stands (another place's pass may have pruned the store to its
 * own list meanwhile), and the list is told, as the session folder's watch tells it.
 */
async function stillAsking(path: string, tell = true): Promise<void> {
  const id = path.split("_").pop()!.replace(/\.jsonl$/, "");
  const { updateSignals } = await import("../../signals-store");
  const now = Date.now();
  updateSignals((d) => void (d.sessions[id] ??= { turnId: "a1", replyAt: now - 1000, at: now, provider: "jev", model: "proof", answers: { asks_user: { type: "boolean", p: 0.95 } }, schema: 3 } as never));
  if (tell) (await import("../../list-generation")).sessionsChanged();
}
/** The session list as a window reads it (server/sessions-index.ts listSessions): does that chat's row carry the asks-you mark? */
async function rowMarked(path: string): Promise<boolean> {
  const { listSessions } = await import("../../sessions-index");
  const row = (await listSessions()).find((r) => r.path === path);
  if (!row) throw new Error(`the chat isn't listed: ${path}`);
  return !!row.signals?.kinds.includes("asks-you");
}
/** A message typed and labelled in that chat; does its Time Spent tab show Your Messages? */
async function yourMessagesShown(path: string, env: ProofEnv): Promise<boolean> {
  await typedAndLabelled(path, env);
  return (await (await import("../../time-spent-routes")).readTimeSpent(path)).messages !== undefined;
}
let merges = 0;
/** The merge follow-ups as the server builds them (server/attention-signals-wiring.ts mergeFollowUpDeps): one, long-lived. */
const followUps = async () => new (await import("../../merge-followup")).MergeFollowUps((await import("../../attention-signals-wiring")).mergeFollowUpDeps());
/** A merge lands and the chat replied after it: was Jev sent the follow-up check? */
async function followUpAsked(f: Awaited<ReturnType<typeof followUps>>, env: ProofEnv, terminal = false): Promise<boolean> {
  const { sentToJev } = await import("../jev-stand-in.test.helper");
  const n = ++merges;
  const input = {
    sessionId: `proof-merge-${n}`,
    cardId: `card-${n}`,
    cwd: join(env.agentDir, "proof-cwd"),
    terminal,
    card: { branch: "feat/x", target: "master", commits: 1, added: 3, removed: 1 },
    reply: { id: `r${n}`, at: Date.now(), text: "Merged. Next I should update the docs for the new flag." },
    routine: { restart_pending: false, push_pending: false, cleanup: 0 },
  };
  return (await sentToJev(() => f.check(input))) > 0;
}

/** Where the proof's chats run (each session's cwd), and the folder that holds the reconciler's project. */
const proofCwd = (): string => join(process.env.PI_CODING_AGENT_DIR!, "proof-cwd");
let reconRootDir: string | undefined;
const reconRoot = (): string => (reconRootDir ??= scratchRoot("sova-proof-reconcile-"));
/** The project's reconciler compares (its operator's request): did the run say the project's folder is excluded? */
async function reconcileExcluded(w: { orgId: string; projectId: string }): Promise<boolean> {
  const info = await (await import("../../reconcile")).reconcileProject(w.orgId, w.projectId);
  return /excluded/.test(info.lastRun?.error ?? "");
}

/** An organization with a project, its reconciler open: made once. */
let reconWorld: Promise<{ orgId: string; projectId: string }> | undefined;
function aReconciler(): Promise<{ orgId: string; projectId: string }> {
  reconWorld ??= (async () => {
    const orgs = await import("../../orgs");
    const root = reconRoot();
    const org = await orgs.createOrg({ name: "Reconcile Proof", dir: join(root, "ws") });
    mkdirSync(join(root, "proj"), { recursive: true });
    const project = await orgs.addProject(org.id, { name: "Reconcile Proof", root: join(root, "proj") });
    return { orgId: org.id, projectId: project.id };
  })();
  return reconWorld;
}
/**
 * The operator asks the project's reconciler to compare its decisions (POST …/reconcile's call): refused while the switch
 * is off, else run (with no provider ready, the run ends at once and records why).
 */
async function reconcileAsked(w: { orgId: string; projectId: string }): Promise<"refused" | "ran"> {
  const { reconcileProject } = await import("../../reconcile");
  try {
    await reconcileProject(w.orgId, w.projectId);
    return "ran";
  } catch (e) {
    if ((e as { status?: number }).status === 409) return "refused";
    throw e;
  }
}

/** Every check that sends a session's text on, for the gating settings (the attention checks and the labels). */
const gatedOn = async (env: ProofEnv) => {
  await keyed();
  const res = await saveForm(env, (s) => ((s.features.attention = true), (s.features.messageLabels = true), (s.features.reconcile = true)));
  if (!res.ok) throw new Error(`the features weren't switched on: ${await res.text()}`);
};
type Pass = Awaited<ReturnType<typeof attentionPass>>;
type FollowUps = Awaited<ReturnType<typeof followUps>>;

const KEY_A = "proof-jev-key-aaaaaaaaaaaaaaaa";
const KEY_B = "proof-jev-key-bbbbbbbbbbbbbbbb";
/** One check through the server's decision chain (server/decide-runtime.ts decisions()): the key Jev was asked with, or null when Jev wasn't asked. */
async function keyJevGets(rt?: unknown): Promise<string | null> {
  const { jevKeys, sentToJev } = await import("../jev-stand-in.test.helper");
  const runtime = (rt ?? (await runtime_())) as Awaited<ReturnType<typeof runtime_>>;
  const sent = await sentToJev(() => runtime.provider.decide({ purpose: "probe", state: { message: "Shall I push?" }, questions: { asks_user: { type: "boolean", instructions: "Does it ask?" } } }).catch(() => null));
  return sent ? jevKeys[jevKeys.length - 1]! : null;
}
const runtime_ = async () => (await import("../../decide-runtime")).decisionRuntime();
const putKey = (key: unknown, env: ProofEnv) => env.request("/api/settings/decisions/key", json("PUT", { key }));
/** Jev switched on (another setting's proof may have left it off). */
async function jevOn(env: ProofEnv): Promise<void> {
  const res = await saveForm(env, (s) => (s.jev.enabled = true));
  if (!res.ok) throw new Error(`Jev wasn't switched on: ${await res.text()}`);
}
/** A key stored as Save Key stores one (no Jev check: written by its owner), or none. */
async function storedKey(key: string | null): Promise<void> {
  const secret = await import("../../decide-secret");
  if (key) secret.writeJevKey(key);
  else secret.deleteJevKey();
}
/** Asked iff the chats' folder isn't excluded. */
const sentUnlessExcluded = (v: string[]) => !v.includes(proofCwd());

const DECISIONS_SETTINGS = {
  "decisions.exclusions": {
    prepare: gatedOn,
    // The chats' folder with the project's (one excluded list), another folder, none. Read when the proof runs: the
    // folders are this run's.
    get values() {
      return [[proofCwd(), reconRoot()], ["/proof-elsewhere"], []];
    },
    save: (v: string[], env: ProofEnv) => saveForm(env, (s) => (s.exclusions = v)),
    malformed: [{ body: ["relative/folder"], error: "isn't a full path. Start it with / or ~/.", send: (b: unknown, env: ProofEnv) => saveForm(env, (s) => (s.exclusions = b as string[])) }],
    places: {
      decisions: {
        seam: "server/attention-signals.ts AttentionSignals tick (its wiring: server/attention-signals-wiring.ts attentionSignalsDeps)",
        observe: async (env: ProofEnv) => askedAboutTurn(await attentionPass(env), env),
        expect: sentUnlessExcluded,
        opened: { take: (env: ProofEnv) => attentionPass(env), observe: (h: unknown, env: ProofEnv) => askedAboutTurn(h as Pass, env) },
      },
      "open-chats": [
        {
          seam: "GET /api/sessions/align-triage → server/align-triage.ts alignTriage",
          observe: async (env: ProofEnv) => routeAsked(env, "align-triage", await aChatWithOpenCard(env)),
          expect: sentUnlessExcluded,
          opened: { take: aChatWithOpenCard, observe: (h: unknown, env: ProofEnv) => routeAsked(env, "align-triage", h as string) },
        },
        {
          seam: "server/message-labeller.ts MessageLabeller.tick over server/message-labeller-wiring.ts",
          observe: (env: ProofEnv) => typedAndLabelled(openChat(env), env),
          expect: sentUnlessExcluded,
          opened: { take: async (env: ProofEnv) => openChat(env), observe: (h: unknown, env: ProofEnv) => typedAndLabelled(h as string, env) },
        },
      ],
      workers: {
        seam: "GET /api/sessions/worker-checks → server/worker-checks.ts workerChecks",
        observe: async (env: ProofEnv) => routeAsked(env, "worker-checks", aChatWithWorkerReport(env)),
        expect: sentUnlessExcluded,
        opened: { take: async (env: ProofEnv) => aChatWithWorkerReport(env), observe: (h: unknown, env: ProofEnv) => routeAsked(env, "worker-checks", h as string) },
      },
      "merge-queue": {
        seam: "server/merge-followup.ts MergeFollowUps check (its wiring: server/attention-signals-wiring.ts mergeFollowUpDeps)",
        observe: async (env: ProofEnv) => followUpAsked(await followUps(), env),
        expect: sentUnlessExcluded,
        opened: { take: followUps, observe: (h: unknown, env: ProofEnv) => followUpAsked(h as FollowUps, env) },
      },
      usage: {
        seam: "server/time-spent-routes.ts readTimeSpent",
        observe: async (env: ProofEnv) => yourMessagesShown(openChat(env), env),
        expect: sentUnlessExcluded,
        opened: { take: async (env: ProofEnv) => openChat(env), observe: (h: unknown, env: ProofEnv) => yourMessagesShown(h as string, env) },
      },
      "gathering-sessions": {
        seam: "server/reconcile.ts reconcileProject → runReconcile (the project's folder against the excluded list)",
        observe: async () => reconcileExcluded(await aReconciler()),
        expect: (v: string[]) => v.includes(reconRoot()),
        opened: { take: aReconciler, observe: (h: unknown) => reconcileExcluded(h as { orgId: string; projectId: string }) },
      },
    },
  },
  "decisions.never-send-tui": {
    prepare: gatedOn,
    save: (v, env) => saveForm(env, (s) => (s.neverSendTui = v)),
    // Each place looks at a terminal session (started outside Sova, not held here): sent on unless the switch is on.
    places: {
      decisions: {
        seam: "server/attention-signals.ts AttentionSignals tick (its wiring: server/attention-signals-wiring.ts attentionSignalsDeps)",
        observe: async (env) => askedAboutTurn(await attentionPass(env, true), env),
        expect: (v: boolean) => !v,
        opened: { take: (env) => attentionPass(env, true), observe: (h, env) => askedAboutTurn(h as Pass, env) },
      },
      "open-chats": [
        {
          seam: "GET /api/sessions/align-triage → server/align-triage.ts alignTriage",
          observe: async (env) => routeAsked(env, "align-triage", await aChatWithOpenCard(env)),
          expect: (v: boolean) => !v,
          opened: { take: aChatWithOpenCard, observe: (h, env) => routeAsked(env, "align-triage", h as string) },
        },
        {
          seam: "server/message-labeller.ts MessageLabeller.tick over server/message-labeller-wiring.ts",
          observe: (env) => typedAndLabelled(openChat(env), env, true),
          expect: (v: boolean) => !v,
          opened: { take: async (env) => openChat(env), observe: (h, env) => typedAndLabelled(h as string, env, true) },
        },
      ],
      workers: {
        seam: "GET /api/sessions/worker-checks → server/worker-checks.ts workerChecks",
        observe: async (env) => routeAsked(env, "worker-checks", aChatWithWorkerReport(env)),
        expect: (v: boolean) => !v,
        opened: { take: async (env) => aChatWithWorkerReport(env), observe: (h, env) => routeAsked(env, "worker-checks", h as string) },
      },
      "merge-queue": {
        seam: "server/merge-followup.ts MergeFollowUps check (its wiring: server/attention-signals-wiring.ts mergeFollowUpDeps)",
        observe: async (env) => followUpAsked(await followUps(), env, true),
        expect: (v: boolean) => !v,
        opened: { take: followUps, observe: (h, env) => followUpAsked(h as FollowUps, env, true) },
      },
      usage: {
        // Labelled while it was a web chat's message; the Time Spent tab of the terminal session shows Your Messages only while the switch is off.
        seam: "server/time-spent-routes.ts readTimeSpent",
        observe: async (env) => yourMessagesShown(openChat(env), env),
        expect: (v: boolean) => !v,
        opened: { take: async (env) => openChat(env), observe: (h, env) => yourMessagesShown(h as string, env) },
      },
    },
  },
  "decisions.jev-key": {
    prepare: jevOn,
    values: [KEY_A, KEY_B],
    save: (v, env) => putKey(v, env),
    malformed: [{ body: "short", error: "That doesn't look like a Jev key.", send: (b, env) => putKey(b, env) }],
    places: {
      decisions: {
        seam: "server/decide-runtime.ts decisionRuntime().provider.decide (Jev, with the stored key)",
        observe: () => keyJevGets(),
        expect: (v: string) => v || null,
        // The server's one runtime, held from before the save: its next check sends the new key.
        opened: { take: runtime_, observe: (h) => keyJevGets(h) },
      },
    },
  },
  "decisions.attention": {
    // The chain can answer (a Jev key stored; Jev itself is the file's stand-in).
    prepare: keyed,
    save: (v, env) => saveForm(env, (s) => (s.features.attention = v)),
    places: {
      decisions: {
        seam: "server/attention-signals.ts AttentionSignals tick (its wiring: server/attention-signals-wiring.ts attentionSignalsDeps)",
        observe: async (env) => askedAboutTurn(await attentionPass(env), env),
        expect: (v: boolean) => v,
        // The server's one instance lives across saves; it goes by the switch at each pass.
        opened: { take: attentionPass, observe: (h, env) => askedAboutTurn(h as Awaited<ReturnType<typeof attentionPass>>, env) },
      },
      "open-chats": {
        seam: "GET /api/sessions/align-triage → server/align-triage.ts alignTriage",
        observe: async (env) => routeAsked(env, "align-triage", await aChatWithOpenCard(env)),
        expect: (v: boolean) => v,
        // A chat open before the save, its card not yet triaged: triaged at the next look by the switch then.
        opened: { take: aChatWithOpenCard, observe: (h, env) => routeAsked(env, "align-triage", h as string) },
      },
      workers: {
        seam: "GET /api/sessions/worker-checks → server/worker-checks.ts workerChecks",
        observe: async (env) => routeAsked(env, "worker-checks", aChatWithWorkerReport(env)),
        expect: (v: boolean) => v,
        opened: { take: async (env) => aChatWithWorkerReport(env), observe: (h, env) => routeAsked(env, "worker-checks", h as string) },
      },
      "merge-queue": {
        seam: "server/merge-followup.ts MergeFollowUps check (its wiring: server/attention-signals-wiring.ts mergeFollowUpDeps)",
        observe: async (env) => followUpAsked(await followUps(), env),
        expect: (v: boolean) => v,
        opened: { take: followUps, observe: (h, env) => followUpAsked(h as Awaited<ReturnType<typeof followUps>>, env) },
      },
      overseer: {
        seam: "server/overseer.ts attentionDigest, read through its memo as a turn's sova_attention reads it (its stalled teams)",
        observe: async (env) => stallInDigest(await theStalledTeam(env)),
        expect: (v: boolean) => v,
        // A digest read before the save, still memoised: the next read goes by the switch (the save drops the memo).
        opened: { take: async (env) => { const row = await theStalledTeam(env); await stallInDigest(row); return row; }, observe: async (h) => (await stillStalled(h as SessionSummary), stallInDigest(h as SessionSummary)) },
      },
      "session-list": {
        seam: "server/sessions-index.ts listSessions (decisionFields: a row's needs-you mark)",
        observe: async (env) => rowMarked(await anAskingChat(env)),
        expect: (v: boolean) => v,
        // A row listed before the save is marked or not by the switch at the next listing.
        opened: { take: async (env) => { const path = await anAskingChat(env); await rowMarked(path); return path; }, observe: async (h) => (await stillAsking(h as string, false), rowMarked(h as string)) },
      },
    },
  },
  "decisions.reconcile": {
    save: (v, env) => saveForm(env, (s) => (s.features.reconcile = v)),
    places: {
      "gathering-sessions": {
        seam: "server/reconcile.ts reconcileProject → syncReconcileSwitch → the reconciler statechart",
        observe: async () => reconcileAsked(await aReconciler()),
        expect: (v: boolean) => (v ? "ran" : "refused"),
        // A project's reconciler outlives a save: it goes by the switch at its next request.
        opened: { take: aReconciler, observe: (h) => reconcileAsked(h as { orgId: string; projectId: string }) },
      },
    },
  },
  "decisions.jev": {
    prepare: keyed,
    save: (v, env) => saveForm(env, (s) => (s.jev.enabled = v)),
    places: {
      decisions: { seam: "server/decide-runtime.ts decisionRuntime().chain.status()", observe: asked, expect: (v: boolean) => (v ? ["jev"] : []), opened: longLived },
    },
  },
  "decisions.fallback": {
    prepare: keyed,
    // A Suggested button only puts its pick in the form; Save Changes sends it as any other pick.
    values: [HAIKU, OPUS_HIGH, PI_MEDIUM, null],
    save: (v, env) => saveForm(env, (s) => (s.fallback = v)),
    places: {
      decisions: [
        {
          seam: "server/decide-runtime.ts decisionRuntime().chain.status()",
          observe: asked,
          expect: (v: WorkerChoice | null) => (v ? ["jev", v.backend] : ["jev"]),
          opened: longLived,
        },
        {
          // Jev can't answer: the fallback does, on the backend, model and effort saved (a `claude` run's argv, or
          // the completion pi's runtime is asked for).
          seam: "server/decide-runtime.ts createDecisionRuntime().provider.decide → server/decide-llm.ts claudeArgs, piText",
          observe: async (env) => fallbackRan(await fallbackRuntime(env)),
          expect: ranAs,
          // A runtime made before the save runs the new pick at its next check, not the one it first built.
          opened: { take: fallbackRuntime, observe: (h) => fallbackRan(h as Awaited<ReturnType<typeof fallbackRuntime>>) },
        },
      ],
    },
  },
  "decisions.message-labels": {
    save: (v, env) => saveForm(env, (s) => (s.features.messageLabels = v)),
    places: {
      "open-chats": [{
        seam: "server/message-labeller.ts MessageLabeller.tick over server/message-labeller-wiring.ts",
        observe: (env) => typedAndLabelled(openChat(env), env),
        expect: (v: boolean) => v,
        // A chat already open labels its next message by the switch as it is then.
        opened: { take: async (env) => openChat(env), observe: (h, env) => typedAndLabelled(h as string, env) },
      }, {
        // What tells your messages apart later: kept only while the switch is on.
        seam: "server/message-labels.ts recordPress, recordProgram, recordLand, recordActed",
        observe: (env) => recordsKept(openChat(env)),
        expect: (v: boolean) => (v ? ALL_RECORDS : []),
        opened: { take: async (env) => openChat(env), observe: (h) => recordsKept(h as string) },
      }],
      // The Time Spent tab's Your Messages (server/time-spent-routes.ts readTimeSpent).
      usage: [{
        seam: "server/time-spent-routes.ts readTimeSpent",
        observe: async (env) => {
          const path = openChat(env);
          await typedAndLabelled(path, env);
          const { readTimeSpent } = await import("../../time-spent-routes");
          return (await readTimeSpent(path)).messages !== undefined;
        },
        expect: (v: boolean) => v,
        // A Time Spent view of a chat already open shows its next message by the switch as it is then.
        opened: {
          take: async (env) => openChat(env),
          observe: async (h, env) => {
            await typedAndLabelled(h as string, env);
            return ((await (await import("../../time-spent-routes")).readTimeSpent(h as string)).messages !== undefined);
          },
        },
      }, {
        // The Time Spent tab offers Your Messages only while it is on: the route hands the switch to the helper.
        seam: "server/usage-routes.ts GET /api/usage/time labelsOn → server/usage-helper/service.ts time",
        observe: async (env) => yourMessagesOffered(await usageHelper(env), env),
        expect: (v: boolean) => v,
        // The helper runs for the server's life: one started before the save shows the next load by the new value.
        opened: { take: usageHelper, observe: (h, env) => yourMessagesOffered(h, env) },
      }],
    },
  },
} satisfies Record<string, SettingBinding>;

/** Settings → Decisions' buttons: Save Key, Remove Key, Test Decisions. */
const DECISIONS_BUTTONS = {
  "decisions.save-key": {
    prepare: jevOn,
    press: (env) => putKey(KEY_A, env),
    places: {
      decisions: { seam: "PUT /api/settings/decisions/key → server/decide-runtime.ts (Jev checks the key, then it's stored)", arrange: () => storedKey(null), observe: () => keyJevGets(), before: null, after: KEY_A },
    },
    refusals: [
      { what: "a key Jev rejects", send: (env) => putKey("proof-key-rejected-cccccccc", env), error: "rejected" },
      { what: "a key too short", send: (env) => putKey("short", env), error: "That doesn't look like a Jev key." },
    ],
  },
  "decisions.remove-key": {
    prepare: jevOn,
    press: (env) => env.request("/api/settings/decisions/key", { method: "DELETE" }),
    places: {
      decisions: { seam: "DELETE /api/settings/decisions/key → server/decide-runtime.ts (Jev can't answer)", arrange: () => storedKey(KEY_B), observe: () => keyJevGets(), before: KEY_B, after: null },
    },
    // The screen's step: the first Remove Key shows src/lib/decision-form.ts's question beside a second Remove Key and
    // Cancel; only the second sends the press (src/components/DecisionSettings.tsx SecretKeyEditor, over the action).
    confirm: {
      seam: "src/lib/decision-form.ts REMOVE_KEY_QUESTION (src/components/DecisionSettings.tsx SecretKeyEditor asks it through the declared action) → DELETE /api/settings/decisions/key on the second Remove Key",
      step: async (answer: boolean, env: ProofEnv) => {
        const { REMOVE_KEY_QUESTION } = await import("../../../src/lib/decision-form");
        if (answer) {
          const res = await env.request("/api/settings/decisions/key", { method: "DELETE" });
          if (!res.ok) throw new Error(`the second Remove Key: ${res.status} ${await res.text()}`);
        }
        return { asked: REMOVE_KEY_QUESTION, sent: answer };
      },
    },
  },
  "decisions.test": {
    prepare: async (env) => (await jevOn(env), await storedKey(KEY_A)),
    press: (env) => env.request("/api/settings/decisions/probe", json("POST", {})),
    places: {
      decisions: {
        seam: "POST /api/settings/decisions/probe → server/decide-routes.ts probeDecisions: one canned check through the chain",
        arrange: async () => (await import("../jev-stand-in.test.helper")).jevAsked.length,
        observe: async (h) => (await import("../jev-stand-in.test.helper")).jevAsked.length - (h as number),
        before: 0,
        after: 1,
      },
    },
  },
} satisfies Record<string, ActionBinding>;

export const DECISIONS_BINDINGS = { ...DECISIONS_SETTINGS, ...DECISIONS_BUTTONS };
