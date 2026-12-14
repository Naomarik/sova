import { removeTree } from "../worktree-remove";
import { processEnded } from "../worktree-retire-gate";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { connect } from "node:net";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import {
  adoptedService,
  CONTRACT_FILE,
  closureOf,
  DefinitionError,
  envPart,
  isDeployVerb,
  isMergeVerb,
  isReleaseVerb,
  isVerb,
  ordered,
  parseDefinition,
  portsFor,
  READ_VERBS,
  render,
  selectorsProblem,
  serviceOrder,
  FAILURE_MESSAGE_MAX,
  FAILURES_MAX,
  type AnyVerb,
  type Check,
  type DataDecl,
  type DataView,
  type ErrorCode,
  type InstanceState,
  type InstanceSummary,
  type LinkView,
  type LogLine,
  type ProjectDef,
  type ServiceDecl,
  type ServiceView,
  type Step,
  type StepKind,
  type TestFailure,
  type TestsReport,
  type VerbResult,
} from "../../shared/project-contract";
import { checkoutPortsAt, numberedPorts, overLimitSentence, slotLayoutOf, unavailableSentence, type CopyLimit } from "../../shared/project-slots";
import { COPY_SLOT_TOP } from "../../shared/project-contract";
import { inheritedEnv } from "./env-allow";
import { countsAsRunning, limitInForce, runningCopies } from "./copy-limit";
import type { PortOwner } from "../port-owner";
import { startStaticServe, staticServes, StaticServeError, stopStaticServe } from "../preview-serve";
import { projectOf } from "../project-root";
import { observed, readRunFacts } from "../spec-observations";
import { copyContentsArgv } from "./copy-tree";
import { adoptedLogs, adoptedPids, adoptedStatus, DriverError, giveUpDetail, ownMemoryOf, RESTART_BURST, type AdoptedStatus, type Driver, type OnceSpec, type UnitSpec, type UnitStatus } from "./drivers";
import { assess, forgetLimit, freshRecord, LIMIT_BUSY_TICK_MS, LIMIT_TICK_MS, limitUnits, readLimit, restartingOf, sameCount, watchBusy, writeLimit } from "./restart-limit";
import { UNIT_LOOK_DELAY_MS, type UnitWatch, type UnitWatchFactory } from "./unit-watch";
import type { GiveUpView, RestartingView } from "../../shared/project-contract";
import type { ArchiveCopy, ArchiveCopyService } from "../../shared/projects";
import { hostPortOwner } from "./proctable";
import type { NoteFacts } from "./note";
import { RESTART_DELAY_SEC, scheduleRestart, SELF_APPLY_REFUSAL, serverCheckout, serverStart } from "./self-host";
import { portsStopped } from "../link-reach/stopped";
import { checkShare, instanceOfLink, linksOf, revokeLinks, ShareFailure, shareInstance, shareRefusal } from "./share";
import { publishedPorts, publisherOf, type ContainerQuery } from "./container-ports";
import { leftovers, leftoversReason, type Leftovers } from "../worktree-leftovers";
import {
  dataRootOf,
  hostVars,
  instanceLockFile,
  mutateRegistry,
  newInstanceId,
  pickSlot,
  readRegistry,
  sharedIdOf,
  stateHash,
  tryLock,
  type InstanceRecord,
  type SharedRecord,
} from "./store";
import { defHashOf } from "./def-hash";
import { noteTimerWork } from "../idle-readout";

/**
 * The verbs (§app/project-services): one engine in the server implements every verb from the
 * project's declaration, and every caller (routes, CLI, the session tool, the Overseers' tool) gets
 * its one result shape. Converges towards a desired state, so each verb is idempotent; one lock per
 * instance, a second caller gets `busy`.
 */

// ---- callers and requests -------------------------------------------------------------------------

export type Caller =
  /** `notPage`: a route's caller that isn't the user's own page (a script, a chat's terminal): it never restarts this server.
      `fromChat`: the operator's route called by a process a chat runs (its `x-sova-caller` key): never the operator's
      acts on a release: a chat's own scripts never act as the operator there. `fromCard`: a command a card in the page ran (its code, not Sova's own control):
      never the user's act on the merge queue. */
  | { kind: "operator"; confirm?: boolean; notPage?: boolean; fromChat?: true; fromCard?: true }
  /** `approved`: whether the user's click that opened this turn approved `verb` on that copy (§app.overseer/copies).
      `word`: whether the user started this turn (typed or a click), read per call; absent: never. `working`: whether
      the conversation (session id) that started a copy is working now; absent: always (a click is needed). */
  | { kind: "overseer"; id: string; approved?: CopyApproval; word?: () => boolean; working?: CreatorWorking }
  /** `act`: its project statechart's act for a verb that is not a read (§app.project-overseer/tools), which holds the
      level; the engine checks none. `approved`, `word`, `working`: as the Overseer's, for its own project's copies. */
  | { kind: "project-overseer"; id: string; root: string; act: VerbAct; deployAct?: true; releaseAct?: true; approved?: CopyApproval; word?: () => boolean; working?: CreatorWorking }
  /** The client's Project Assistant (al_1, al_3): deploy.request any time; deploy.plan and deploy.run only from inside its
      project's released `deploy/run` act (`deployAct`), checked against its column of powers. `up`: only `up` of that one
      instance (a copy the owner's versions list holds, which its start_version checked); `upMain`: only a bare `up` of
      the main checkout while it has no copy (the Current version's, made then); either only once `act` (its project
      statechart's `services/run`) is taken. */
  | { kind: "assistant"; id: string; root: string; deployAct?: true; releaseAct?: true; up?: string; upMain?: true; act?: VerbAct }
  | { kind: "session"; id: string; root: string | null; own: string[] }
  | { kind: "conform"; id: string }
  /** A chat's design coordinator: `status` of any project; `up` and `down` only when `granted`, which only
      the server sets, as the user's click on its card runs exactly the request the card named. Never the main checkout. */
  | { kind: "design-coordinator"; id: string; granted?: true }
  /** Sova itself, on no one's request: `on-merge` reloads the main checkout's copy when main moves (§app.project-services/on-merge). Apply only. */
  | { kind: "system"; id: string };

/** Whether the click that opened the caller's turn approved `verb` on the copy `rec` (a card row listing it, whose chosen
    label names that verb; §app.overseer/copies). Read per call: it holds only in that turn. */
export type CopyApproval = (verb: "teardown" | "reset" | "down", rec: InstanceRecord) => boolean;

/** Whether the conversation `sessionId` (a copy's starter, `session:<id>`) is working now: false once it is finished
    (idle) or archived (§app.overseer/copies). */
export type CreatorWorking = (sessionId: string) => Promise<boolean>;

/** The conversation that started a copy (its `createdBy` `session:<id>`), or null: the operator, an overseer, conformance. */
export const starterSession = (createdBy: string): string | null => (createdBy.startsWith("session:") ? createdBy.slice("session:".length) || null : null);

/** The refusal of a teardown or reset of a copy the caller did not start, outside a click that approved it. */
export const copyClickRefusal = (verb: string, createdBy: string): string =>
  `${verb} of a copy you did not start (${createdBy}'s) runs only in the turn the user's click on a card listing it opens, while the conversation that started it is still working: ask with sova_card, listing it under copies with a ${verb === "teardown" ? "Tear Down" : "Reset"} choice`;

/** The refusal of a teardown or reset of a copy the caller did not start, outside a turn the user started. */
export const copyWordRefusal = (verb: string, createdBy: string): string =>
  `${verb} of a copy you did not start (${createdBy}'s) runs only on the user's word, in a turn they started: ask them (once its conversation is finished their word is enough; while it works, ask with sova_card, listing it under copies with a ${verb === "teardown" ? "Tear Down" : "Reset"} choice)`;

/** The share refusal for the global Overseer outside a turn the user started (§app.project-services/share). */
export const OVERSEER_SHARE_UNATTENDED = "share runs only in a turn the user started: ask them";

/** Who gets a share link's URL in a result (§app.project-services/share): the operator and both Overseers, never a coding session. */
export const seesLinkUrls = (c: Caller): boolean => c.kind === "operator" || c.kind === "overseer" || c.kind === "project-overseer";

/**
 * Resolves once the project statechart took the verb's act; throws its refusal otherwise. `share`'s act
 * (`services/share`, people-facing) may be held, or taken with its effect already minting the link
 * (§app.project-services/share): it says which.
 */
export type VerbAct = (verb: AnyVerb, instance: string | null, detail?: { endpoint: string; days?: number }) => Promise<void | VerbActOutcome>;
export type VerbActOutcome = { held: string } | { done: { id: string } };

/** A statechart's refusal of the project overseer's act: passed through to the tool as it was thrown, never a result. */
class ActRefused extends Error {
  constructor(readonly refusal: unknown) {
    super("act refused");
  }
}

/** The project overseer's act for `verb`, after the engine's own checks and before anything changes. */
export async function actFor(caller: Caller, verb: AnyVerb, instance: string | null, detail?: { endpoint: string; days?: number }): Promise<void | VerbActOutcome> {
  // revoke only takes something away: no act, never held (§app.project-services/share).
  if ((READ_VERBS as readonly string[]).includes(verb) || verb === "revoke") return;
  const act = caller.kind === "project-overseer" ? caller.act : caller.kind === "assistant" ? caller.act : undefined;
  if (!act) return;
  try {
    return await act(verb, instance, detail);
  } catch (err) {
    throw new ActRefused(err);
  }
}

/** Rethrow a statechart's refusal as it was thrown. */
export function passRefusal(err: unknown): void {
  if (err instanceof ActRefused) throw err.refusal;
}

export const callerTag = (c: Caller): string => (c.kind === "operator" ? "operator" : `${c.kind}:${c.id}`);

export interface VerbRequest {
  project?: string;
  instance?: string;
  checkout?: string;
  branch?: string;
  from?: string;
  slot?: number;
  services?: string[];
  restart?: boolean;
  lines?: number;
  keepData?: boolean;
  /** teardown, in-process only (retirement, which removes the folder itself right after): leave a cut worktree in place. */
  keepWorktree?: boolean;
  /** down, with the project and no instance or checkout: the project's shared services alone, needing no copy (the
      operator, confirmed; the running-copies list's down of them). Not on the tools or the command line. */
  shared?: boolean;
  resources?: string[];
  ref?: string;
  /** The operator's confirm (stopping a shared service). */
  confirm?: boolean;
  /** test: the selectors appended to the test command (none: the whole suite). */
  select?: string[];
  /** share/revoke: the endpoint, `<service>.<port>`. */
  endpoint?: string;
  /** share: how many days the link lasts. */
  days?: number;
  /** revoke: one link, by id. */
  link?: string;
}

export class VerbFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly extra: { step?: string; service?: string } = {},
  ) {
    super(message);
    this.name = "VerbFailure";
  }
}

const REQUEST_KEYS: Record<keyof VerbRequest, "string" | "number" | "boolean" | "strings"> = {
  project: "string",
  instance: "string",
  checkout: "string",
  branch: "string",
  from: "string",
  slot: "number",
  services: "strings",
  restart: "boolean",
  lines: "number",
  keepData: "boolean",
  keepWorktree: "boolean",
  shared: "boolean",
  resources: "strings",
  ref: "string",
  confirm: "boolean",
  select: "strings",
  endpoint: "string",
  days: "number",
  link: "string",
};

/** A request body, checked strictly: unknown keys and wrong types are `invalid-request`. */
export function parseRequest(body: unknown): VerbRequest {
  if (body === undefined || body === null) return {};
  if (typeof body !== "object" || Array.isArray(body)) throw new VerbFailure("invalid-request", "the request is a JSON object");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    if (v === undefined || v === null) continue;
    const want = REQUEST_KEYS[k as keyof VerbRequest];
    if (!want) throw new VerbFailure("invalid-request", `unknown request key "${k}"`);
    const ok =
      want === "strings" ? Array.isArray(v) && v.every((x) => typeof x === "string" && x) : want === "number" ? typeof v === "number" && Number.isInteger(v) && v >= 0 : typeof v === want && (want !== "string" || v !== "");
    if (!ok) throw new VerbFailure("invalid-request", `"${k}" must be ${want === "strings" ? "a list of names" : want === "number" ? "a whole number" : `a ${want}`}`);
    out[k] = v;
  }
  return out as VerbRequest;
}

// ---- small helpers ----------------------------------------------------------------------------------

type GitRun = (args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr: string }>;
export const realGit: GitRun = (args, cwd) =>
  new Promise((done) => {
    execFile("git", args, { cwd, timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0, stdout: String(stdout), stderr: String(stderr) });
    });
  });

const firstLine = (s: string) => s.trim().split("\n")[0]?.trim() || "failed";
const canonical = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** The variables a service or hook process inherits from the server: nothing secret (env-allow.ts). */
const baseEnv = (): Record<string, string> => inheritedEnv();

function tcpOpen(port: number, timeoutMs = 1_000): Promise<boolean> {
  return new Promise((done) => {
    const s = connect({ host: "127.0.0.1", port });
    const end = (ok: boolean) => {
      s.destroy();
      done(ok);
    };
    s.setTimeout(timeoutMs, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
}

async function httpOk(port: number, path: string, timeoutMs = 2_000): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(timeoutMs), redirect: "manual" });
    await r.body?.cancel().catch(() => undefined);
    return r.status < 500;
  } catch {
    return false;
  }
}

/**
 * A test runner's `SOVA_OUT` (§app.project-services/test): counts when it wrote numeric `passed` and `failed`,
 * with optional `errors`, `skipped` and `failures` (at most 50, each message cut to 2000); null otherwise.
 */
export function readTestOut(file: string): { passed: number; failed: number; errors: number; skipped: number; failures: TestFailure[] } | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
  const passed = n(o.passed);
  const failed = n(o.failed);
  if (passed === null || failed === null) return null;
  const failures: TestFailure[] = [];
  for (const f of Array.isArray(o.failures) ? o.failures : []) {
    if (failures.length >= FAILURES_MAX) break;
    if (!f || typeof f !== "object" || typeof (f as { name?: unknown }).name !== "string") continue;
    const x = f as Record<string, unknown>;
    failures.push({
      name: String(x.name).slice(0, 500),
      ...(typeof x.message === "string" ? { message: x.message.slice(0, FAILURE_MESSAGE_MAX) } : {}),
      ...(typeof x.file === "string" ? { file: x.file.slice(0, 500) } : {}),
      ...(n(x.line) !== null ? { line: n(x.line)! } : {}),
    });
  }
  return { passed, failed, errors: n(o.errors) ?? 0, skipped: n(o.skipped) ?? 0, failures };
}

// ---- the engine -----------------------------------------------------------------------------------

/** How a readiness probe reaches a port of this host: its loopback by default; tests fake it. */
export interface Readiness {
  tcp(port: number): Promise<boolean>;
  http(port: number, path: string): Promise<boolean>;
}
export const hostReadiness: Readiness = { tcp: (port) => tcpOpen(port), http: (port, path) => httpOk(port, path) };

/** The time readiness and port-release waits and the restart-limit watch count in: the wall clock by default; tests step a fake one. */
export interface EngineClock {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** Run `fn` once `ms` have passed on this clock; the answer cancels it. Without one, a real timer (unref'd). */
  timer?(ms: number, fn: () => unknown): () => void;
}
/** A real timer that never keeps the process up. */
const realTimer = (ms: number, fn: () => unknown): (() => void) => {
  const t = setTimeout(() => void fn(), ms);
  t.unref?.();
  return () => clearTimeout(t);
};
export const wallClock: EngineClock = { now: () => Date.now(), sleep: async (ms) => void (await sleep(ms)), timer: realTimer };

export interface EngineDeps {
  driver: Driver;
  git?: GitRun;
  portOwner?: (port: number) => PortOwner;
  /** Run a container engine command (`docker rm -f …`); tests fake it. */
  containerExec?: (engine: string, args: string[]) => Promise<number>;
  /** Ask a container engine (`docker port …`, `inspect`, `ps`) and read its output; tests fake it. */
  containerQuery?: ContainerQuery;
  /** Poll interval for readiness waits. */
  pollMs?: number;
  /** The readiness probes on this host; tests fake them. */
  readiness?: Readiness;
  /** The clock of readiness and port-release waits; tests fake it. */
  clock?: EngineClock;
  /** Whether a shared endpoint's process port takes a connection (default: share.ts's loopback dial); tests fake it. */
  dial?: (port: number) => Promise<boolean>;
  /** The checkout the running server was loaded from (§app.project-services/self-host); tests set it. */
  selfCheckout?: () => string | null;
  /** The registered project whose root this is, or null (§app.project-services/share); tests fake it. */
  projectIdOf?: (root: string) => Promise<string | null>;
  /** Every port this Sova process binds or names (server/project-previews.ts sovaPorts); tests fake it. */
  sovaPorts?: () => Promise<ReadonlySet<number>>;
  /** An adopted unit's status, read only (§app.project-services/adopt); tests fake it. */
  adoptedStatus?: (unit: string) => Promise<AdoptedStatus>;
  /** Schedule an adopted unit's delayed restart: null when scheduled, else why not; tests fake it. */
  scheduleRestart?: (unit: string) => Promise<string | null>;
  /** Whether the registered project at this root is archived (§app.organizations/archive); tests fake it. */
  projectArchived?: (root: string) => Promise<boolean>;
  /** Every start and end of this state root's service units, told as it happens (unit-watch.ts, the services slice's
      cgroup folder): made when the restart-limit watch starts under systemd. While it is armed the watch looks only on
      an event, a start by hand, and every LIMIT_BUSY_TICK_MS while a unit fails or is in a try; never at the idle tick.
      None (tests, the routes' engine off Linux), or lost: a look every LIMIT_TICK_MS, as before. */
  unitWatch?: UnitWatchFactory;
}

/** The verbs an archived project refuses on its copies (§app.organizations/archive): nothing new starts in it (reset
    starts again what it stopped). down, status, logs and teardown still run, so what still runs can be stopped. */
export const ARCHIVED_REFUSES = ["create", "up", "apply", "test", "reset"] as const;
export const ARCHIVED_REFUSAL = "This project is archived; unarchive it first";

/** A service's unit state as a running copy's service lists it, or null: not running nor waiting to restart. */
const liveState = (st: Pick<UnitStatus, "state" | "detail">): ArchiveCopyService["state"] | null =>
  st.state === "active" ? "running" : st.state === "activating" ? (/auto-restart/.test(st.detail ?? "") ? "restarting" : "starting") : null;

/** Everything one verb run knows. */
interface Run {
  verb: AnyVerb;
  caller: Caller;
  req: VerbRequest;
  project: string | null;
  rec: InstanceRecord | null;
  def: ProjectDef | null;
  defError: DefinitionError | null;
  defHash: string | null;
  steps: Step[];
  extra: Partial<Pick<VerbResult, "instances" | "lines" | "checks" | "conform" | "tests" | "links">>;
  /** The caller's abort (a cancelled tool call): a test run is stopped with it. */
  signal?: AbortSignal;
}

/** Who holds a port, as one service sees it: nobody, its own, or someone it must not touch. */
/** `unreadable`: held by a listener this user can't read and no container claims (root's docker-proxy reads so): not provably foreign. */
export type PortClaim = { held: false } | { held: true; own: boolean; who: string; unreadable?: true };

/** The scope a process runs in: an instance, or the project's shared services. */
interface Scope {
  id: string;
  project: string;
  checkout: string;
  branch: string | null;
  slot: number;
  ports: Record<string, Record<string, number>>;
  data: Record<string, string>;
  /** The project's shared services' scope. */
  shared?: boolean;
}

/** Whether a definition runs any process (a cmd service, a setup step, a data or probe hook), rather than only static folders. */
const runsProcesses = (def: ProjectDef) => def.services.some((s) => s.static === undefined) || def.setup.length > 0 || def.data.some((d) => d.kind === "hook") || !!def.hooks.probe;

const scopeOf = (rec: InstanceRecord): Scope => ({
  id: rec.id,
  project: rec.project,
  checkout: rec.checkout,
  branch: rec.branch,
  slot: rec.slot,
  ports: rec.ports,
  data: rec.data,
});

export class ProjectEngine {
  readonly driver: Driver;
  private readonly git: GitRun;
  /** Who listens on a port of this host (conform reads it too). */
  readonly portOwner: (port: number) => PortOwner;
  private readonly containerExec: (engine: string, args: string[]) => Promise<number>;
  private readonly containerQuery: ContainerQuery;
  private readonly pollMs: number;
  private readonly readiness: Readiness;
  private readonly clock: EngineClock;
  private readonly dial: ((port: number) => Promise<boolean>) | undefined;
  private readonly selfCheckout: () => string | null;
  private readonly projectIdOf: (root: string) => Promise<string | null>;
  private readonly sovaPorts: () => Promise<ReadonlySet<number>>;
  private readonly adoptedStatus: (unit: string) => Promise<AdoptedStatus>;
  private readonly scheduleRestart: (unit: string) => Promise<string | null>;
  private readonly projectArchived: (root: string) => Promise<boolean>;
  private sharedChain = new Map<string, Promise<unknown>>();
  /** Per unit: bumped by each start or stop by hand, so the restart-limit watch never acts on a count a verb just cleared. */
  private limitEpoch = new Map<string, number>();
  /** Cancels the watch's next look. */
  private limitTimer: (() => void) | null = null;
  private limitOn = false;
  /** The watch's last look could not read its units' state (the server log says so once per change). */
  private limitBlind = false;
  private limitLooking = false;
  private limitPoked = false;
  /** When the watch's next look is due (ms on the engine's clock), while one is planned. */
  private limitDue: number | null = null;
  /** A unit started or ended during a look: another look follows it. */
  private limitAgain = false;
  private readonly unitWatchOf: UnitWatchFactory | undefined;
  /** The service units' events, once the watch runs under systemd. */
  private limitEvents: UnitWatch | null = null;
  /** The conformance runner (server/project-services/conform.ts), wired at startup. */
  conformer: ((body: unknown, caller: Caller) => Promise<VerbResult>) | null = null;
  /** The deploy verbs (server/project-services/deploy.ts), wired at startup. */
  deployer: ((verb: string, body: unknown, caller: Caller, opts: { signal?: AbortSignal }) => Promise<VerbResult>) | null = null;
  /** The merge queue's verbs (server/merge-queue/routes.ts), wired at startup. */
  merger: ((verb: string, body: unknown, caller: Caller) => Promise<VerbResult>) | null = null;
  /** The release verbs (server/project-services/release.ts), wired at startup. */
  releaser: ((verb: string, body: unknown, caller: Caller) => Promise<VerbResult>) | null = null;

  constructor(deps: EngineDeps) {
    this.driver = deps.driver;
    this.git = deps.git ?? realGit;
    this.portOwner = deps.portOwner ?? ((p) => hostPortOwner(p));
    this.containerExec =
      deps.containerExec ??
      ((engine, args) =>
        new Promise((done) => {
          execFile(engine, args, { timeout: 60_000 }, (err) => done(err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 127) : 0));
        }));
    this.containerQuery =
      deps.containerQuery ??
      ((engine, args) =>
        new Promise((done) => {
          execFile(engine, args, { timeout: 30_000, encoding: "utf8" }, (err, stdout) =>
            done({ code: err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 127) : 0, stdout: String(stdout ?? "") }),
          );
        }));
    this.pollMs = deps.pollMs ?? 250;
    this.readiness = deps.readiness ?? hostReadiness;
    this.clock = deps.clock ?? wallClock;
    this.unitWatchOf = deps.unitWatch;
    this.dial = deps.dial;
    this.selfCheckout = deps.selfCheckout ?? serverCheckout;
    this.projectIdOf =
      deps.projectIdOf ??
      (async (root) => {
        const { listProjects } = await import("../projects/spaces");
        return listProjects({ icons: false }).find((p) => p.root === root)?.id ?? null;
      });
    this.sovaPorts = deps.sovaPorts ?? (async () => (await import("../project-previews")).sovaPorts());
    this.adoptedStatus = deps.adoptedStatus ?? ((unit) => adoptedStatus(unit));
    this.scheduleRestart = deps.scheduleRestart ?? ((unit) => scheduleRestart(unit));
    this.projectArchived =
      deps.projectArchived ??
      (async (root) => {
        try {
          const { listProjects } = await import("../projects/spaces");
          return !!listProjects({ icons: false }).find((p) => p.root === root)?.archived;
        } catch {
          return false;
        }
      });
  }

  unitOf(scopeId: string, service: string): string {
    return `sova-svc-${stateHash()}-${scopeId}-${service}`;
  }
  hookUnitOf(scopeId: string, step: string): string {
    return `sova-hook-${stateHash()}-${scopeId}-${step}`;
  }
  /** Every unit name of this state root starts with it. */
  unitPrefix(): string {
    return `sova-svc-${stateHash()}-`;
  }

  // ---- entry --------------------------------------------------------------------------------------

  /** Run one verb for `caller`. Every outcome is a result, but the project overseer's refused act, which throws as the statechart refused it. */
  async run(verb: string, body: unknown, caller: Caller, opts: { signal?: AbortSignal } = {}): Promise<VerbResult> {
    const run: Run = { verb: (isVerb(verb) ? verb : "status") as AnyVerb, caller, req: {}, project: null, rec: null, def: null, defError: null, defHash: null, steps: [], extra: {}, ...(opts.signal ? { signal: opts.signal } : {}) };
    let release: (() => void) | null = null;
    if (caller.kind !== "design-coordinator") {
      if (verb === "conform" && this.conformer) return this.conformer(body, caller);
      if (isDeployVerb(verb) && this.deployer) return this.deployer(verb, body, caller, opts);
      if (isMergeVerb(verb) && this.merger) return this.merger(verb, body, caller);
      if (isReleaseVerb(verb) && this.releaser) return this.releaser(verb, body, caller);
    }
    try {
      if (!isVerb(verb)) throw new VerbFailure("invalid-request", `unknown verb "${verb}"`);
      if (caller.kind === "design-coordinator" && verb !== "status" && verb !== "up" && verb !== "down") throw new VerbFailure("forbidden", `a design coordinator only reads status and, once the user confirms on its card, starts or stops a copy; never ${verb}`);
      run.req = parseRequest(body);
      if (isDeployVerb(verb)) throw new VerbFailure("unsupported", `${verb} runs through the deployer, which this engine has not got`);
      if (isMergeVerb(verb)) throw new VerbFailure("unsupported", `${verb} runs through the merge queue, which this engine has not got`);
      if (isReleaseVerb(verb)) throw new VerbFailure("unsupported", `${verb} runs through the releaser, which this engine has not got`);
      await this.resolveTarget(run);
      if (run.verb === "teardown" && !run.rec) return await this.result(run);
      // An archived project starts nothing (§app.organizations/archive), whoever asks.
      if ((ARCHIVED_REFUSES as readonly string[]).includes(run.verb) && (await this.projectArchived(run.project!))) throw new VerbFailure("refused-archived", ARCHIVED_REFUSAL);
      this.authorize(run, await this.starterWorking(run));
      // Every check a share makes runs before its act: a refused share never reaches the statechart.
      if (run.verb === "share") await this.shareChecks(run);
      const outcome = await actFor(caller, run.verb, run.rec?.id ?? null, run.verb === "share" ? { endpoint: run.req.endpoint!, ...(run.req.days !== undefined ? { days: run.req.days } : {}) } : undefined);
      if (outcome && "held" in outcome) {
        run.steps.push({ id: "share", kind: "link", result: "skipped", ms: 0, detail: outcome.held });
        return await this.result(run);
      }
      if (outcome && "done" in outcome) {
        // The act's effect made the link (shareFromAct): read back, never made twice.
        run.extra.links = linksOf(run.rec!.id, { withUrl: seesLinkUrls(caller) }).filter((l) => l.id === outcome.done.id);
        run.steps.push({ id: "share", kind: "link", result: "done", ms: 0, detail: `shared ${run.req.endpoint}` });
        return await this.result(run);
      }
      if (!(READ_VERBS as readonly string[]).includes(verb) && verb !== "conform" && verb !== "revoke") {
        const lock = tryLock(instanceLockFile(run.project!, this.targetKey(run)));
        if ("heldBy" in lock) throw new VerbFailure("busy", `another verb is running on this instance (pid ${lock.heldBy}); try again when it ends`);
        release = lock.release;
        // Re-read under the lock: the holder before us may have changed it.
        if (run.rec) run.rec = readRegistry().instances.find((i) => i.id === run.rec!.id) ?? null;
      }
      await this.dispatch(run);
      return await this.result(run);
    } catch (err) {
      passRefusal(err);
      const f = err instanceof VerbFailure ? err : err instanceof DefinitionError ? new VerbFailure("invalid-definition", err.message) : new VerbFailure("start-failed", err instanceof Error ? err.message : String(err));
      return await this.result(run, f);
    } finally {
      release?.();
    }
  }

  /** The checkout a create/up without an instance aims at; the lock key before the instance exists. */
  private targetKey(run: Run): string {
    if (run.rec) return run.rec.checkout;
    return (run as Run & { target?: string }).target ?? run.project!;
  }

  // ---- resolving ------------------------------------------------------------------------------------

  private async resolveTarget(run: Run): Promise<void> {
    const { req } = run;
    const reg = readRegistry();
    if (run.verb === "revoke" && req.link) {
      const of = instanceOfLink(req.link);
      if (!of) throw new VerbFailure("not-found", `no share link ${req.link}`);
      if (req.instance && req.instance !== of) throw new VerbFailure("not-found", `share link ${req.link} is not ${req.instance}'s`);
      req.instance = of;
    }
    if (req.shared && (run.verb !== "down" || req.instance || req.checkout || !req.project))
      throw new VerbFailure("invalid-request", "shared is down of the project's shared services alone: name the project, and no instance or checkout");
    if (req.instance) {
      const rec = reg.instances.find((i) => i.id === req.instance);
      if (!rec) {
        // An absent instance is teardown's done state; for everything else it is not found.
        if (run.verb === "teardown") {
          if (req.project) run.project = await this.projectRoot(req.project);
          return;
        }
        throw new VerbFailure("not-found", `no instance ${req.instance}`);
      }
      if (req.project && (await this.projectRoot(req.project)) !== rec.project) throw new VerbFailure("not-found", `instance ${req.instance} is not in ${req.project}`);
      run.project = rec.project;
      run.rec = rec;
    } else {
      if (!req.project && !req.checkout) throw new VerbFailure("invalid-request", "name the project (a path inside it) or an instance");
      run.project = await this.projectRoot(req.project ?? req.checkout!);
      if (run.verb === "create" || run.verb === "up" || run.verb === "test") {
        const target = await this.targetCheckout(run);
        (run as Run & { target?: string }).target = target.checkout;
        run.rec = reg.instances.find((i) => i.project === run.project && i.checkout === target.checkout) ?? null;
      } else if (req.shared) {
        // The shared services' down: no copy, the main checkout's definition.
      } else if (["down", "apply", "reset", "teardown", "logs", "share", "revoke"].includes(run.verb)) {
        if (!req.checkout) throw new VerbFailure("invalid-request", `${run.verb} needs an instance (or the checkout it runs)`);
        const checkout = canonical(req.checkout);
        run.rec = reg.instances.find((i) => i.project === run.project && i.checkout === checkout) ?? null;
        if (!run.rec && run.verb !== "teardown") throw new VerbFailure("not-found", `no instance runs ${checkout}`);
      }
    }
    // The definition: the instance's own checkout's, else the main checkout's.
    const from = run.rec?.checkout ?? (run as Run & { target?: string }).target ?? run.project!;
    if (run.verb !== "conform") this.loadDefinition(run, from);
  }

  private async projectRoot(path: string): Promise<string> {
    if (!isAbsolute(path)) throw new VerbFailure("invalid-request", "the project is an absolute path");
    const p = await projectOf(path);
    if (p.state !== "ok") throw new VerbFailure("not-found", p.state === "none" ? `no project at ${path}` : p.message);
    return p.root;
  }

  /** Where create/up aim: an adopted checkout, a branch's worktree (cut when missing), or the main checkout. */
  private async targetCheckout(run: Run): Promise<{ checkout: string; branch: string | null; cut: boolean; exists: boolean }> {
    const { req } = run;
    const project = run.project!;
    if (req.checkout && req.branch) throw new VerbFailure("invalid-request", "give checkout or branch, not both");
    if (req.checkout) {
      if (!existsSync(req.checkout)) throw new VerbFailure("not-found", `${req.checkout} doesn't exist`);
      const top = await this.git(["rev-parse", "--show-toplevel"], req.checkout);
      const checkout = top.code === 0 ? canonical(top.stdout.trim()) : canonical(req.checkout);
      if ((await this.projectRoot(checkout)) !== project) throw new VerbFailure("invalid-request", `${checkout} is not a checkout of ${project}`);
      return { checkout, branch: await this.branchOf(checkout), cut: false, exists: true };
    }
    if (req.branch) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(req.branch) || req.branch.includes("..")) throw new VerbFailure("invalid-request", "branch is a plain branch name");
      const existing = await this.worktreeOfBranch(project, req.branch);
      if (existing) return { checkout: existing, branch: req.branch, cut: false, exists: true };
      const slug = req.branch.replace(/^sova\//, "").replace(/[^A-Za-z0-9._-]+/g, "-");
      return { checkout: join(dirname(project), ".worktrees", `${basename(project)}-${slug}`), branch: req.branch, cut: true, exists: false };
    }
    return { checkout: project, branch: await this.branchOf(project), cut: false, exists: true };
  }

  private async branchOf(checkout: string): Promise<string | null> {
    const r = await this.git(["symbolic-ref", "--quiet", "--short", "HEAD"], checkout);
    return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
  }

  private async worktreeOfBranch(project: string, branch: string): Promise<string | null> {
    const r = await this.git(["worktree", "list", "--porcelain"], project);
    let path: string | null = null;
    for (const line of r.stdout.split("\n")) {
      if (line.startsWith("worktree ")) path = line.slice(9);
      else if (line === `branch refs/heads/${branch}` && path) return canonical(path);
    }
    return null;
  }

  loadDefinition(run: Run, checkout: string): void {
    const file = join(checkout, CONTRACT_FILE);
    try {
      if (!existsSync(file)) {
        if ((checkout === (run as Run & { target?: string }).target && run.req.branch && !existsSync(checkout)) || run.verb === "conform") return;
        throw new DefinitionError("$", `no ${CONTRACT_FILE} in ${checkout}`);
      }
      this.setDefinition(run, readFileSync(file, "utf8"));
    } catch (err) {
      if (!(err instanceof DefinitionError)) throw err;
      run.defError = err;
    }
  }

  setDefinition(run: Run, text: string): void {
    run.def = parseDefinition(text);
    run.defHash = defHashOf(run.def);
  }

  /** No supervisor, no process verbs (§app.project-services/supervisor): refused before anything changes. */
  private async supervised(def: ProjectDef | null): Promise<void> {
    if (!def || !runsProcesses(def)) return;
    const d = await this.driver.available();
    if (!d.ok) throw new VerbFailure("unsupported", `${d.detail}: this host can't run a project's processes`);
  }

  /** The definition, valid, or the refusal. */
  private need(run: Run): ProjectDef {
    if (run.defError) throw new VerbFailure("invalid-definition", run.defError.message);
    if (!run.def) throw new VerbFailure("invalid-definition", `no ${CONTRACT_FILE}`);
    return run.def;
  }

  // ---- who may call what (§app.project-services/callers) --------------------------------------------

  /**
   * Sova hosting itself (§app.project-services/self-host): on the server's own checkout, a verb that
   * stops or restarts slot 0 is the operator's, confirmed. Busy chats don't hold it: each runs in a
   * process of its own and outlives the server (§app/chat-processes).
   */
  private selfHosted(run: Run): void {
    this.adoptedSlot0(run);
    const rec = run.rec;
    if (!rec || rec.slot !== 0 || !["apply", "down", "reset", "teardown"].includes(run.verb)) return;
    const self = this.selfCheckout();
    if (!self || self !== run.project || this.adoptedIn(run)) return;
    const what = `${run.verb} of the main checkout stops or restarts the Sova server's own checkout (${self})`;
    if (run.caller.kind !== "operator") throw new VerbFailure("needs-confirm", `${what}: the operator does it, confirmed (sova-project ${run.verb} … --confirm)`);
    if (run.verb === "apply" && run.caller.notPage) throw new VerbFailure("forbidden", SELF_APPLY_REFUSAL);
    if (!run.req.confirm) throw new VerbFailure("needs-confirm", `${what}: confirm it (sova-project ${run.verb} … --confirm)`);
  }

  /** The service slot 0 adopts when `run` aims at slot 0 (its instance, or the main checkout before one exists), else null (§app.project-services/adopt). */
  private adoptedIn(run: Run): ServiceDecl | null {
    const s = run.def ? adoptedService(run.def) : null;
    if (!s) return null;
    const slot0 = run.rec ? run.rec.slot === 0 : (run as Run & { target?: string }).target === run.project;
    return slot0 ? s : null;
  }

  /**
   * An adopted slot 0 (§app.project-services/adopt): Sova never starts or stops its unit, so up, down,
   * reset and teardown are refused; apply, which schedules its restart, keeps the self-host rule for
   * every caller and project: the operator, confirmed.
   */
  private adoptedSlot0(run: Run): void {
    const s = this.adoptedIn(run);
    if (!s) return;
    const unit = s.adopt!.unit;
    if (["up", "down", "reset", "teardown"].includes(run.verb))
      throw new VerbFailure("refused-slot0", `slot 0's ${s.name} is the adopted unit ${unit}, which Sova never starts or stops: apply schedules its restart (the operator, confirmed)`);
    if (run.verb !== "apply") return;
    const what = `apply of slot 0 restarts the adopted unit ${unit}`;
    if (run.caller.kind !== "operator") throw new VerbFailure("needs-confirm", `${what}: the operator does it, confirmed (sova-project apply … --confirm)`);
    if (run.caller.notPage && this.selfCheckout() === run.project) throw new VerbFailure("forbidden", SELF_APPLY_REFUSAL);
    if (!run.req.confirm) throw new VerbFailure("needs-confirm", `${what}: confirm it (sova-project apply … --confirm)`);
  }

  /** Whether the conversation that started the copy a reset or teardown aims at is working now (§app.overseer/copies):
      read only for an Overseer's call on a copy it did not start; a copy no conversation started is not. */
  private async starterWorking(run: Run): Promise<boolean> {
    const { caller, rec } = run;
    if ((caller.kind !== "overseer" && caller.kind !== "project-overseer") || !rec || (run.verb !== "reset" && run.verb !== "teardown")) return false;
    if (rec.createdBy === callerTag(caller)) return false;
    const sid = starterSession(rec.createdBy);
    if (!sid) return false;
    if (!caller.working) return true;
    return caller.working(sid).catch(() => true);
  }

  private authorize(run: Run, starterWorking = false): void {
    this.selfHosted(run);
    const { caller, verb } = run;
    const sharedNamed = verb === "down" && (!!run.req.shared || (!!run.req.services?.length && !!run.def && run.req.services.some((n) => run.def!.services.find((s) => s.name === n)?.scope === "shared")));
    const confirmShared = "stopping a shared service stops it for every instance of the project: the operator does it (sova-project down … --confirm)";
    // A copy with an active share link (§app.project-services/share): its down is confirmed, by the operator only.
    const linked = verb === "down" && !!run.rec ? linksOf(run.rec.id, { activeOnly: true }).length : 0;
    const confirmLinked = `this copy has ${linked} active share link${linked === 1 ? "" : "s"}, which will show the not-running page while it is down: the operator confirms it (sova-project down … --confirm), or revoke the link first`;
    if (verb === "share") {
      if (caller.kind === "operator" && !run.req.confirm)
        throw new VerbFailure("needs-confirm", "a share link lets anyone who has it use this copy as if they were on this computer: confirm it (sova-project share … --confirm)");
      // The global Overseer shares in a turn the user started, on everyone's limits (shareChecks, after this).
      if (caller.kind === "overseer" && caller.word?.() !== true) throw new VerbFailure("needs-confirm", OVERSEER_SHARE_UNATTENDED);
      if (caller.kind === "session") throw new VerbFailure("forbidden", "a coding session never shares a copy: the operator does, from the project's Running Copies tab");
      if (caller.kind === "conform") throw new VerbFailure("forbidden", "conformance never shares a copy");
    }
    if (caller.kind === "operator") {
      if (sharedNamed && !run.req.confirm) throw new VerbFailure("needs-confirm", confirmShared);
      if (linked && !run.req.confirm) throw new VerbFailure("needs-confirm", confirmLinked);
      return;
    }
    if (caller.kind === "conform") return;
    if (caller.kind === "system") {
      if (verb !== "apply" && !(READ_VERBS as readonly string[]).includes(verb)) throw new VerbFailure("forbidden", `Sova runs only apply on its own (${caller.id}), never ${verb}`);
      return;
    }
    // A chat's design coordinator: reads every project; starts or stops a copy only on the user's click.
    if (caller.kind === "design-coordinator") {
      if (verb === "status") return;
      if (!caller.granted) throw new VerbFailure("needs-confirm", `${verb} of a copy asks the user first, on the Creative Director's card`);
      const checkout = run.rec?.checkout ?? (run as Run & { target?: string }).target ?? null;
      if (!checkout || checkout === run.project || run.rec?.slot === 0) throw new VerbFailure("forbidden", "a Creative Director never starts or stops the main checkout");
      if (sharedNamed) throw new VerbFailure("needs-confirm", confirmShared);
      if (linked) throw new VerbFailure("needs-confirm", confirmLinked);
      return;
    }
    const project = run.project!;
    const read = (READ_VERBS as readonly string[]).includes(verb);
    if (caller.kind === "project-overseer" || caller.kind === "session") {
      if (caller.root !== project) throw new VerbFailure("forbidden", `this caller acts only on its own project${caller.root ? ` (${caller.root})` : ""}`);
    }
    if (read) return;
    const createdByCaller = !!run.rec && run.rec.createdBy === callerTag(caller);
    if (sharedNamed) throw new VerbFailure("needs-confirm", confirmShared);
    if (caller.kind === "overseer" || caller.kind === "project-overseer") {
      // The user's word (a turn they started, typed or a click) stops any copy, and tears down or resets one whose
      // starting conversation is finished or archived; while it still works, only a click on a card listing the copy
      // does (§app.overseer/copies). Never slot 0 of a copy it did not start. A project overseer's level is its
      // statechart's act (run() sends it once these checks pass).
      const rec = run.rec;
      const word = caller.word?.() === true;
      const clicked = (v: "teardown" | "reset" | "down") => !!rec && rec.slot !== 0 && caller.approved?.(v, rec) === true;
      if (linked && !word && !clicked("down"))
        throw new VerbFailure(
          "needs-confirm",
          `this copy has ${linked} active share link${linked === 1 ? "" : "s"}, which will show the not-running page while it is down: stop it only on the user's word, in a turn they started (ask them; its data and links are kept), or revoke the link first`,
        );
      if ((verb === "reset" || verb === "teardown") && rec && !createdByCaller) {
        if (rec.slot === 0) throw new VerbFailure("needs-confirm", `${verb} of a project's main copy (slot 0) you did not start is the operator's`);
        if (clicked(verb)) return;
        if (!word) throw new VerbFailure("needs-confirm", copyWordRefusal(verb, rec.createdBy));
        if (starterWorking) throw new VerbFailure("needs-confirm", `${copyClickRefusal(verb, rec.createdBy)} (its conversation is still working)`);
      }
      return;
    }
    if (linked) throw new VerbFailure("needs-confirm", confirmLinked);
    // The Project Assistant runs no verb on running copies but `up` of the one listed copy its start_version named, once
    // its project's services/run act is taken (actFor, after these checks).
    if (caller.kind === "assistant") {
      if (verb === "up" && caller.up && caller.act && run.rec && run.rec.id === caller.up && run.rec.project === caller.root && !run.req.checkout && !run.req.branch) return;
      // The Current version's copy, when the main checkout has none (§app.project-assistant/tools): a bare up makes it.
      const target = (run as Run & { target?: string }).target;
      if (verb === "up" && caller.upMain && caller.act && !run.rec && project === caller.root && target === project && !run.req.instance && !run.req.checkout && !run.req.branch) return;
      throw new VerbFailure("forbidden", "the Project Assistant runs no verb on running copies but up of the version it was asked to start");
    }
    // A coding session.
    if (verb === "conform") return;
    const checkout = run.rec?.checkout ?? (run as Run & { target?: string }).target ?? null;
    // A bare create/up/test from the main checkout: name the session's own worktrees rather than refuse it blind.
    const bare = !run.req.instance && !run.req.checkout && !run.req.branch && (verb === "create" || verb === "up" || verb === "test");
    const trees = caller.own.filter((c) => c !== project);
    if (bare && checkout === project && trees.length)
      throw new VerbFailure("invalid-request", `${verb} names no checkout and this session runs in the main checkout, which is never a session's: name one of its worktrees with checkout (${trees.join(", ")})`);
    if (!checkout || checkout === project || !caller.own.includes(checkout))
      throw new VerbFailure("forbidden", "a session acts only on instances of its own worktrees (never the main checkout)");
    if ((verb === "reset" || verb === "teardown") && run.rec && !createdByCaller) throw new VerbFailure("needs-confirm", `${verb} of an instance this session did not create is the operator's`);
  }

  // ---- dispatch ----------------------------------------------------------------------------------------

  private async dispatch(run: Run): Promise<void> {
    switch (run.verb) {
      case "create":
        return void (await this.create(run));
      case "up":
        return this.up(run);
      case "down":
        return run.rec ? this.down(run) : this.downShared(run);
      case "apply":
        return this.apply(run);
      case "status":
        return this.status(run);
      case "logs":
        return this.logs(run);
      case "doctor":
        return this.doctor(run);
      case "reset":
        return this.reset(run);
      case "teardown":
        return this.teardown(run);
      case "test":
        return this.test(run);
      case "share":
        return this.share(run);
      case "revoke":
        return this.revoke(run);
      case "conform":
        throw new VerbFailure("unsupported", "conform runs through the conformance runner");
      default:
        throw new VerbFailure("unsupported", `${run.verb} is not supported yet`);
    }
  }

  private async step<T>(run: Run, id: string, kind: StepKind, fn: () => Promise<{ result: "done" | "skipped"; detail?: string; fingerprint?: string; value?: T }>): Promise<T | undefined> {
    const t0 = Date.now();
    try {
      const r = await fn();
      run.steps.push({ id, kind, result: r.result, ms: Date.now() - t0, ...(r.detail ? { detail: r.detail } : {}), ...(r.fingerprint ? { fingerprint: r.fingerprint } : {}) });
      return r.value;
    } catch (err) {
      const f = err instanceof VerbFailure ? err : new VerbFailure("start-failed", err instanceof Error ? err.message : String(err));
      run.steps.push({ id, kind, result: "failed", ms: Date.now() - t0, detail: f.message });
      if (!f.extra.step) (f.extra as { step?: string }).step = id;
      throw f;
    }
  }

  private save(rec: InstanceRecord): void {
    mutateRegistry((r) => {
      const i = r.instances.findIndex((x) => x.id === rec.id);
      if (i < 0) return;
      // The give-ups are the restart-limit watch's and the clears' alone: a verb's copy of the record never writes them.
      const { giveUps: _mine, ...rest } = rec;
      const kept = r.instances[i]!.giveUps;
      r.instances[i] = { ...rest, ...(kept && Object.keys(kept).length ? { giveUps: kept } : {}) };
    });
  }

  // ---- env and templates ----------------------------------------------------------------------------

  private vars(def: ProjectDef, scope: Scope): Record<string, string> {
    const v: Record<string, string> = {
      slot: String(scope.slot),
      instance: scope.id,
      project: scope.project,
      checkout: scope.checkout,
      main: scope.project,
      branch: scope.branch ?? "",
      data: dataRootOf(scope.id),
    };
    for (const d of def.data) v[`data.${d.name}`] = scope.data[d.name] ?? this.dataPath(d, scope);
    const all = this.allPorts(def, scope);
    for (const [svc, ps] of Object.entries(all)) for (const [k, n] of Object.entries(ps)) v[`ports.${svc}.${k}`] = String(n);
    for (const [k, val] of Object.entries(hostVars(scope.project))) v[`host.${k}`] = val;
    for (const h of def.host) v[`host.${h}`] ??= "";
    return v;
  }

  /** Every port the scope sees: its own (checkout services) and the project's shared ones. */
  private allPorts(def: ProjectDef, scope: Scope): Record<string, Record<string, number>> {
    const fixed = portsFor(def, scope.slot);
    const out: Record<string, Record<string, number>> = {};
    for (const s of def.services) out[s.name] = s.scope === "shared" ? (fixed[s.name] ?? {}) : (scope.ports[s.name] ?? fixed[s.name] ?? {});
    return out;
  }

  private env(def: ProjectDef, scope: Scope, extra: { service?: ServiceDecl; verb?: string; step?: string; out?: string } = {}): Record<string, string> {
    const vars = this.vars(def, scope);
    const e: Record<string, string> = {
      ...baseEnv(),
      SOVA_V: "1",
      SOVA_PROJECT: scope.project,
      SOVA_INSTANCE: scope.id,
      SOVA_SLOT: String(scope.slot),
      SOVA_CHECKOUT: scope.checkout,
      SOVA_MAIN: scope.project,
      SOVA_BRANCH: scope.branch ?? "",
      SOVA_DATA: dataRootOf(scope.id),
    };
    for (const [svc, ps] of Object.entries(this.allPorts(def, scope))) for (const [k, n] of Object.entries(ps)) e[`SOVA_PORT_${envPart(svc)}_${envPart(k)}`] = String(n);
    if (extra.service) {
      for (const [k, n] of Object.entries(this.allPorts(def, scope)[extra.service.name] ?? {})) e[`SOVA_PORT_${envPart(k)}`] = String(n);
      for (const [k, t] of Object.entries(extra.service.env)) e[k] = render(t, vars);
    }
    if (extra.verb) e.SOVA_VERB = extra.verb;
    if (extra.step) e.SOVA_STEP = extra.step;
    if (extra.out) e.SOVA_OUT = extra.out;
    return e;
  }

  private dataPath(d: DataDecl, scope: Scope): string {
    return d.kind === "dir" && d.path ? join(scope.checkout, d.path) : join(dataRootOf(scope.id), d.name);
  }

  // ---- hooks (setup, build, data hooks, reload cmd, probe) -----------------------------------------------

  /** Run `argv` once as its own unit; exit 0 or `hook-failed`. */
  async hook(def: ProjectDef, scope: Scope, stepId: string, argv: string[], timeoutSec: number, verb: string, cwd = scope.checkout): Promise<Record<string, string>> {
    const vars = this.vars(def, scope);
    const outFile = join(dataRootOf(scope.id), ".out", `${stepId}.json`);
    mkdirSync(dirname(outFile), { recursive: true });
    rmSync(outFile, { force: true });
    const spec: UnitSpec & { timeoutSec: number } = {
      unit: this.hookUnitOf(scope.id, stepId),
      argv: argv.map((a) => render(a, vars)),
      cwd,
      env: this.env(def, scope, { verb, step: stepId, out: outFile }),
      timeoutSec,
    };
    const r = await this.driver.runOnce(spec);
    // The supervisor's own failure: the hook never ran, so it has no exit.
    if (r.launchError) throw new VerbFailure("hook-failed", `${stepId} could not be started: ${r.launchError}`, { step: stepId });
    if (r.timedOut) throw new VerbFailure("hook-failed", `${stepId} timed out after ${timeoutSec}s`, { step: stepId });
    if (r.code !== 0) throw new VerbFailure("hook-failed", `${stepId} exited with ${r.code}`, { step: stepId });
    try {
      const out = JSON.parse(readFileSync(outFile, "utf8")) as Record<string, unknown>;
      const flat: Record<string, string> = {};
      for (const [k, v] of Object.entries(out)) if (typeof v === "string") flat[k] = v;
      return flat;
    } catch {
      return {};
    }
  }

  private fingerprint(scope: Scope, argv: string[], inputs: string[]): string {
    const parts = [JSON.stringify(argv)];
    for (const f of inputs) {
      try {
        parts.push(`${f}:${sha(readFileSync(join(scope.checkout, f), "utf8"))}`);
      } catch {
        parts.push(`${f}:missing`);
      }
    }
    return `sha256:${sha(parts.join("\n")).slice(0, 32)}`;
  }

  // ---- create --------------------------------------------------------------------------------------------

  /** `precheck` refuses a definition before anything is made (test: one that declares no test command). */
  private async create(run: Run, precheck?: (def: ProjectDef) => void): Promise<InstanceRecord> {
    const project = run.project!;
    if (run.rec) {
      const def = this.need(run);
      precheck?.(def);
      await this.supervised(def);
      await this.provisionUnlessAdopted(run, def, run.rec);
      return run.rec;
    }
    const target = await this.targetCheckout(run);
    // The definition is read before anything is made: from the branch's commit when
    // the worktree does not exist yet.
    if (!target.exists) {
      const ref = (await this.git(["rev-parse", "--verify", "--quiet", `refs/heads/${target.branch}^{commit}`], project)).code === 0 ? target.branch! : (run.req.from ?? "HEAD");
      const shown = await this.git(["show", `${ref}:${CONTRACT_FILE}`], project);
      if (shown.code !== 0) throw new VerbFailure("invalid-definition", `no ${CONTRACT_FILE} at ${ref}`);
      run.defError = null;
      try {
        this.setDefinition(run, shown.stdout);
      } catch (err) {
        if (err instanceof DefinitionError) throw new VerbFailure("invalid-definition", err.message);
        throw err;
      }
    }
    const def = this.need(run);
    precheck?.(def);
    await this.supervised(def);
    const main = target.checkout === project;
    if (!main && run.req.slot === 0) throw new VerbFailure("refused-slot0", "slot 0 is the main checkout's");
    if (main && run.req.slot !== undefined && run.req.slot !== 0) throw new VerbFailure("invalid-request", "the main checkout is slot 0");
    // Places come from the fixed range; the limit counts running copies only; the port numbering is the
    // main checkout's saved definition's (§app.project-services/instances).
    const limit = limitInForce(project, def);
    const conforming = run.caller.kind === "conform";
    // This definition's places: the usable slots of 1 to 16 and its scratch slots (§app.project-services/instances).
    const layout = slotLayoutOf(def, limit.numbering);
    const [scratchA, scratchB] = layout.scratch;
    const scratchWords = `slots ${scratchA} and ${scratchB} are conformance's scratch slots`;
    if (!main && !conforming && run.req.slot !== undefined) {
      if (layout.scratch.includes(run.req.slot)) throw new VerbFailure("invalid-request", `slot ${run.req.slot} is not given to a copy: ${scratchWords}; copies take 1 to ${COPY_SLOT_TOP}`);
      if (run.req.slot > COPY_SLOT_TOP) throw new VerbFailure("invalid-request", `slot is at most ${COPY_SLOT_TOP}: copies take 1 to ${COPY_SLOT_TOP}, and ${scratchWords}`);
      const off = layout.unavailable.find((u) => u.slot === run.req.slot);
      if (off) throw new VerbFailure("invalid-request", `${unavailableSentence(off)} No copy takes it; ask for another slot, or none`);
    }
    const numbered = (slot: number) => numberedPorts(def, limit.numbering, slot);
    const checkoutPorts = (slot: number) => checkoutPortsAt(def, limit.numbering, slot);
    // No slot's allocation gives an adopted unit's port (§app.project-services/adopt).
    const adopted = adoptedService(def);
    const adoptedPorts = new Set(adopted ? Object.values(adopted.adopt!.ports) : []);
    const listening = (p: number): boolean | string => {
      if (adoptedPorts.has(p)) return `slot 0's adopted unit ${adopted!.adopt!.unit}`;
      const o = this.portOwner(p);
      return o === "none" ? false : o === "unknown" ? "a process this user can't read" : `pid ${o.pid}${o.cwd ? ` (${o.cwd})` : ""}`;
    };
    const rec = await this.step(run, "slot", "slot", async () => {
      const made = mutateRegistry((r) => {
        const dup = r.instances.find((i) => i.project === project && i.checkout === target.checkout);
        if (dup) return { rec: dup, fresh: false };
        // Only running copies count; the main checkout's and conformance's scratch copies never do.
        if (!main && !conforming) this.refuseOverLimit(runningCopies(r, project), limit);
        const copies = r.instances.filter((i) => i.project === project && i.slot !== 0 && !i.createdBy.startsWith("conform:")).sort((x, y) => x.slot - y.slot);
        const held = copies.length ? copies.map((i) => `slot ${i.slot} (${i.branch ?? i.id}, ${countsAsRunning(i) ? "running" : "stopped"})`).join(", ") : "none";
        const nextAction = "Tear down a copy this session made; otherwise ask the user to free a place with Teardown on the Running Copies tab.";
        const pick = main ? pickSlot(r, project, checkoutPorts, [], () => false, 0) : pickSlot(r, project, checkoutPorts, layout.ordinary, listening, run.req.slot);
        if ("refused" in pick)
          throw new VerbFailure(
            "slots-blocked",
            run.req.slot !== undefined
              ? `${pick.refused} (the project's copies hold: ${held}). ${nextAction}`
              : `no usable slot of 1 to ${COPY_SLOT_TOP} is free for a copy (${scratchWords}${layout.unavailable.length ? `; ${layout.unavailable.map(unavailableSentence).join(" ").replace(/\.$/, "")}` : ""}; the project's copies hold: ${held}): ${pick.refused.replace(/^no free slot: /, "")}. ${nextAction}`,
          );
        const all = numbered(pick.slot);
        const ports: Record<string, Record<string, number>> = {};
        for (const s of def.services) if (s.scope === "checkout" && Object.keys(s.ports).length) ports[s.name] = all[s.name] ?? {};
        const rec: InstanceRecord = {
          id: newInstanceId(project),
          project,
          checkout: target.checkout,
          branch: target.branch,
          slot: pick.slot,
          generation: 0,
          createdBy: callerTag(run.caller),
          createdAt: new Date().toISOString(),
          cutWorktree: target.cut,
          desired: {},
          prints: {},
          data: {},
          ports,
        };
        r.instances.push(rec);
        return { rec, fresh: true };
      });
      return { result: made.fresh ? "done" : "skipped", detail: `slot ${made.rec.slot}`, value: made.rec };
    });
    run.rec = rec!;
    if (target.cut) {
      await this.step(run, "worktree", "worktree", async () => {
        if (existsSync(target.checkout)) throw new VerbFailure("invalid-request", `${target.checkout} already exists`);
        const branchExists = (await this.git(["rev-parse", "--verify", "--quiet", `refs/heads/${target.branch}`], project)).code === 0;
        const args = branchExists ? ["worktree", "add", "--", target.checkout, target.branch!] : ["worktree", "add", "-b", target.branch!, "--", target.checkout, run.req.from ?? "HEAD"];
        const r = await this.git(args, project);
        if (r.code !== 0) {
          mutateRegistry((reg) => {
            reg.instances = reg.instances.filter((i) => i.id !== run.rec!.id);
          });
          run.rec = null;
          throw new VerbFailure("invalid-request", `git worktree add failed: ${firstLine(r.stderr || r.stdout)}`);
        }
        return { result: "done", detail: `${target.branch} at ${target.checkout}` };
      });
      run.rec.checkout = canonical(target.checkout);
      this.save(run.rec);
    }
    await this.provisionUnlessAdopted(run, def, run.rec);
    return run.rec;
  }

  /**
   * Refuse `cap-reached` when `running` (the project's running copies, the one about to start left out)
   * already number the limit in force (§app.project-services/instances): at it, or above it after a lowering.
   */
  private refuseOverLimit(running: InstanceRecord[], limit: CopyLimit): void {
    const sentence = overLimitSentence(running.length, limit.cap);
    if (!sentence) return;
    const names = running.map((i) => `slot ${i.slot} (${i.branch ?? i.id}, ${i.id})`).join(", ");
    throw new VerbFailure("cap-reached", `${sentence} Running: ${names}. The limit of ${limit.cap} is ${limit.from}; the Running Copies tab changes it.`);
  }

  /** An adopted slot 0 runs no setup and no data step: its unit is set up outside Sova (§app.project-services/adopt). */
  private async provisionUnlessAdopted(run: Run, def: ProjectDef, rec: InstanceRecord): Promise<void> {
    const s = rec.slot === 0 ? adoptedService(def) : null;
    if (!s) return this.provision(run, def, rec, false);
    if (def.setup.length || def.data.length) run.steps.push({ id: "setup", kind: "setup", result: "skipped", ms: 0, detail: `slot 0 is the adopted unit ${s.adopt!.unit}: nothing is set up here` });
  }

  /** Data resources (skipped when they exist) then setup steps (skipped when their fingerprint holds); `force` redoes both. */
  private async provision(run: Run, def: ProjectDef, rec: InstanceRecord, force: boolean, only?: string[]): Promise<void> {
    const scope = scopeOf(rec);
    mkdirSync(dataRootOf(rec.id), { recursive: true });
    for (const d of def.data) {
      if (only && !only.includes(d.name)) continue;
      await this.step(run, `data:${d.name}`, "data", async () => {
        if (!force && rec.data[d.name] && this.dataExists(d, rec)) return { result: "skipped", detail: rec.data[d.name] };
        const own = this.ownSource(def, rec, d);
        const ref = await this.provisionOne(def, rec, d);
        if (own && rec.data[d.name] === ref) return { result: "skipped", detail: `${ref} (its own folder: nothing copied)` };
        rec.data[d.name] = ref;
        this.save(rec);
        return { result: "done", detail: ref };
      });
    }
    for (const s of def.setup) {
      await this.step(run, `setup:${s.id}`, "setup", async () => {
        const argv = s.run.map((a) => render(a, this.vars(def, scopeOf(rec))));
        const fp = this.fingerprint(scope, argv, s.inputs);
        if (!force && rec.prints[s.id] === fp) return { result: "skipped", fingerprint: fp };
        await this.hook(def, scopeOf(rec), `setup-${s.id}`, s.run, s.timeout, run.verb);
        rec.prints[s.id] = fp;
        this.save(rec);
        return { result: "done", fingerprint: fp };
      });
    }
  }

  private dataExists(d: DataDecl, rec: InstanceRecord): boolean {
    if (d.kind === "hook") return !!rec.data[d.name];
    const p = rec.data[d.name];
    return !!p && existsSync(p);
  }

  /**
   * A `dir` resource whose `from` is the resource itself (the main checkout of `"from": "${main}/<path>"`, `path` the
   * same folder): it is main's own data, never copied onto itself and never removed (§app.project-services/contract).
   */
  private ownSource(def: ProjectDef, rec: InstanceRecord, d: DataDecl | undefined): string | null {
    if (!d || d.kind !== "dir" || d.from === "empty") return null;
    const scope = scopeOf(rec);
    let src: string;
    try {
      src = render(d.from, this.vars(def, scope));
    } catch {
      return null;
    }
    const path = this.dataPath(d, scope);
    return canonical(src) === canonical(path) ? path : null;
  }

  private async provisionOne(def: ProjectDef, rec: InstanceRecord, d: DataDecl): Promise<string> {
    const scope = scopeOf(rec);
    const own = this.ownSource(def, rec, d);
    if (own) {
      if (!existsSync(own) || !statSync(own).isDirectory()) throw new VerbFailure("not-found", `data.${d.name}.from: ${own} is this checkout's own folder, and it is not there`);
      return own;
    }
    if (d.kind === "hook") {
      const out = await this.hook(def, scope, `data-${d.name}-provision`, d.provision, d.timeout, "provision");
      return out.ref ?? `hook:${d.name}`;
    }
    const path = this.dataPath(d, scope);
    if (d.path) {
      // Asked as a folder (trailing slash): a `.agent/` pattern matches only folders, and it does not exist yet.
      const ig = await this.git(["check-ignore", "-q", "--", `${d.path}/`], rec.checkout);
      if (ig.code !== 0) throw new VerbFailure("invalid-definition", `data.${d.name}.path (${d.path}) must be ignored by git in the checkout`);
    }
    if (d.from === "empty") {
      mkdirSync(path, { recursive: true });
      return path;
    }
    const src = render(d.from, this.vars(def, scope));
    if (!existsSync(src) || !statSync(src).isDirectory()) throw new VerbFailure("not-found", `data.${d.name}.from: ${src} is not a folder`);
    mkdirSync(path, { recursive: true });
    const code = await this.containerExecLike("cp", copyContentsArgv(src, path));
    if (code !== 0) throw new VerbFailure("hook-failed", `copying ${src} to ${path} failed (exit ${code})`);
    return path;
  }

  private containerExecLike(file: string, args: string[]): Promise<number> {
    return new Promise((done) => execFile(file, args, { timeout: 600_000 }, (err) => done(err ? 1 : 0)));
  }

  private async deprovisionOne(def: ProjectDef | null, rec: InstanceRecord, name: string): Promise<void> {
    const d = def?.data.find((x) => x.name === name);
    const ref = rec.data[name];
    // The checkout's own data, copied from nowhere else: kept, whatever asks (reset of the main checkout).
    if (def && this.ownSource(def, rec, d)) {
      delete rec.data[name];
      this.save(rec);
      return;
    }
    if (d?.kind === "hook") await this.hook(def!, scopeOf(rec), `data-${d.name}-deprovision`, d.deprovision, d.timeout, "deprovision");
    else if (ref && isAbsolute(ref) && (ref.startsWith(dataRootOf(rec.id) + "/") || ref.startsWith(rec.checkout + "/"))) rmSync(ref, { recursive: true, force: true });
    delete rec.data[name];
    this.save(rec);
  }

  // ---- services ----------------------------------------------------------------------------------------

  private kindOf(s: ServiceDecl): ServiceView["kind"] {
    return s.static !== undefined ? "static" : s.container ? "container" : "process";
  }

  /** The project's shared services' scope. */
  private sharedScope(_def: ProjectDef | null, project: string): Scope {
    return { id: sharedIdOf(project), project, checkout: project, branch: null, slot: 0, ports: {}, data: {}, shared: true };
  }

  private async isActive(unit: string, s: ServiceDecl): Promise<{ active: boolean; pid: number | null }> {
    if (s.static !== undefined) return { active: staticServes().some((x) => x.id === unit), pid: staticServes().some((x) => x.id === unit) ? process.pid : null };
    const st = await this.driver.status(unit);
    return { active: st.state === "active" || st.state === "activating", pid: st.pid };
  }

  /** One readiness probe; `ms` it took. */
  private async probe(def: ProjectDef, scope: Scope, s: ServiceDecl, unit: string): Promise<{ probe: string; ok: boolean; ms: number }> {
    const t0 = Date.now();
    const ports = this.allPorts(def, scope)[s.name] ?? {};
    if (s.static !== undefined) return { probe: "serve", ok: staticServes().some((x) => x.id === unit), ms: 0 };
    if (s.ready && "http" in s.ready) {
      const port = ports[s.ready.http]!;
      return { probe: `http :${port}${s.ready.path}`, ok: await this.readiness.http(port, s.ready.path), ms: Date.now() - t0 };
    }
    const portName = s.ready && "tcp" in s.ready ? s.ready.tcp : Object.keys(ports)[0];
    if (portName !== undefined) {
      const port = ports[portName]!;
      return { probe: `tcp :${port}`, ok: await this.readiness.tcp(port), ms: Date.now() - t0 };
    }
    const st = await this.driver.status(unit);
    return { probe: "running", ok: st.state === "active", ms: Date.now() - t0 };
  }

  private async waitReady(run: Run, def: ProjectDef, scope: Scope, s: ServiceDecl, unit: string): Promise<void> {
    const timeoutSec = s.ready?.timeout ?? 60;
    await this.step(run, `ready:${s.name}`, "ready", async () => {
      const until = this.clock.now() + timeoutSec * 1000;
      const bare = !s.ready && !Object.keys(s.ports).length && s.static === undefined;
      const started = this.clock.now();
      for (;;) {
        if (s.static === undefined) {
          const st = await this.driver.status(unit);
          if (st.state !== "active" && st.state !== "activating") {
            const tail = (await this.driver.logs(unit, 5)).map((l) => l.text).join(" | ");
            throw new VerbFailure("start-failed", `${s.name} stopped (${st.detail ?? st.state}${st.exit !== undefined && st.exit !== null ? `, exit ${st.exit}` : ""})${tail ? `: ${tail}` : ""}`, { service: s.name });
          }
        }
        const p = await this.probe(def, scope, s, unit);
        // Ready only once every declared port is its own too: one opened after the probed one (an nREPL after
        // the HTTP server) is waited for; one a foreign process holds fails at once.
        const ports = p.ok ? await this.portsUnheld(def, scope, s) : { foreign: null, waiting: [] };
        if (ports.foreign) throw new VerbFailure("port-held", `${ports.foreign}; Sova never stops it`, { service: s.name });
        if (p.ok && !ports.waiting.length && (!bare || this.clock.now() - started >= 1_000)) return { result: "done", detail: p.probe };
        if (this.clock.now() > until)
          throw new VerbFailure("not-ready", `${s.name} was not ready within ${timeoutSec}s (${p.probe}${p.ok ? ` answered, but nothing listens on ${ports.waiting.join(", ")}` : ""})`, { service: s.name });
        await this.clock.sleep(this.pollMs);
      }
    });
  }

  /**
   * `s`'s declared ports nothing listens on yet, and the first one a provably foreign holder has (null: none). A
   * listener this user can't read that no container claims counts as listening: it may be the service's own
   * engine's proxy before the engine reports the port, and up's start already refused a foreign holder.
   */
  private async portsUnheld(def: ProjectDef, scope: Scope, s: ServiceDecl): Promise<{ foreign: string | null; waiting: string[] }> {
    const waiting: string[] = [];
    for (const [k, port] of Object.entries(this.allPorts(def, scope)[s.name] ?? {})) {
      const c = await this.claimOf(def, scope, s, port);
      if (!c.held) waiting.push(`${s.name}.${k} (${port})`);
      else if (!c.own && !c.unreadable) return { foreign: `${s.name}.${k} needs port ${port}, which ${c.who} holds`, waiting };
    }
    return { foreign: null, waiting };
  }

  /** A holder of one of `s`'s ports that is not the instance's own refuses the start (never stopped). */
  private async preflight(def: ProjectDef, scope: Scope, s: ServiceDecl): Promise<void> {
    for (const [k, port] of Object.entries(this.allPorts(def, scope)[s.name] ?? {})) {
      const c = await this.claimOf(def, scope, s, port);
      if (!c.held || c.own) continue;
      throw new VerbFailure("port-held", `${s.name}.${k} needs port ${port}, which ${c.who} holds; Sova never stops it`, { service: s.name });
    }
  }

  /** The container `s` runs as in `scope`, if it is a container service. */
  private containerOf(def: ProjectDef, scope: Scope, s: ServiceDecl): { engine: string; name: string } | null {
    return s.container ? { engine: s.container.engine, name: render(s.container.name, this.vars(def, scope)) } : null;
  }

  /**
   * Who holds `port` of service `s` (§app.project-services/up). Its own: its unit's process (the
   * server, for a static service), or, for a container service, its container whenever the engine
   * says it publishes the port, whatever process listens (docker-proxy, rootlessport, pasta, Docker
   * Desktop) or none at all. Anything else is foreign, named by pid or by the container of one of
   * the definition's engines that publishes the port.
   */
  private async claimOf(def: ProjectDef, scope: Scope, s: ServiceDecl, port: number): Promise<PortClaim> {
    const o = this.portOwner(port);
    const unit = this.unitOf(scope.id, s.name);
    if (typeof o === "object" && (s.static !== undefined ? o.pid === process.pid : this.driver.owns(unit, o.pid))) return { held: true, own: true, who: `its own process (pid ${o.pid})` };
    if (typeof o === "object" && s.adopt && scope.slot === 0 && (await adoptedPids(s.adopt.unit)).includes(o.pid)) return { held: true, own: true, who: `its adopted unit ${s.adopt.unit} (pid ${o.pid})` };
    const mine = this.containerOf(def, scope, s);
    if (mine && (await publishedPorts(this.containerQuery, mine.engine, mine.name)).has(port)) return { held: true, own: true, who: `its own container ${mine.name}` };
    let other: string | null = null;
    for (const engine of new Set(def.services.flatMap((x) => (x.container ? [x.container.engine] : [])))) {
      const name = await publisherOf(this.containerQuery, engine, port);
      if (name) {
        other = `container ${name}`;
        break;
      }
    }
    if (o === "none") return other ? { held: true, own: false, who: other } : { held: false };
    const pid = o === "unknown" ? "a process this user can't read" : `pid ${o.pid} (${o.cwd})`;
    return { held: true, own: false, who: other ? `${other} (${o === "unknown" ? "its listener unreadable" : `pid ${o.pid}`})` : pid, ...(o === "unknown" && !other ? { unreadable: true as const } : {}) };
  }

  /** `claimOf` for conform: a declared port of `rec`'s checkout service `service`. */
  async portClaim(rec: InstanceRecord, def: ProjectDef, service: string, port: number): Promise<PortClaim> {
    const s = def.services.find((x) => x.name === service);
    if (!s) return { held: this.portOwner(port) !== "none", own: false, who: `an undeclared service ${service}` };
    return this.claimOf(def, scopeOf(rec), s, port);
  }

  /** Whether anything listens on `port` on this host. */
  portHeld(port: number): boolean {
    return this.portOwner(port) !== "none";
  }

  private async removeContainer(def: ProjectDef, scope: Scope, s: ServiceDecl): Promise<void> {
    if (!s.container) return;
    const name = render(s.container.name, this.vars(def, scope));
    await this.containerExec(s.container.engine, ["rm", "-f", name]);
  }

  /** Keep the container an instance's service is about to run as in its record (a down after the service left the definition removes it by this name). */
  private noteContainer(run: Run, def: ProjectDef, scope: Scope, s: ServiceDecl): void {
    const c = this.containerOf(def, scope, s);
    const rec = run.rec;
    if (!c || !rec || rec.id !== scope.id) return;
    const was = rec.containers?.[s.name];
    if (was?.engine === c.engine && was.name === c.name) return;
    rec.containers = { ...(rec.containers ?? {}), [s.name]: c };
    this.save(rec);
  }

  /** The services `rec` still records that `def` no longer declares as checkout services (every one, with no definition). */
  private removedOf(rec: InstanceRecord, def: ProjectDef | null): string[] {
    return Object.keys(rec.desired).filter((n) => !def?.services.some((s) => s.name === n && s.scope === "checkout"));
  }

  /**
   * Stop `name`, a service `rec` records that its definition no longer declares (§app.project-services/down):
   * by its unit's name and by the container name its last start recorded, then mark it stopped.
   */
  private async stopRemoved(run: Run, rec: InstanceRecord, name: string, why: string): Promise<void> {
    const unit = this.unitOf(rec.id, name);
    const wanted = rec.desired[name] === "running";
    rec.desired[name] = "stopped";
    this.save(rec);
    await this.step(run, `stop:${name}`, "stop", async () => {
      const did: string[] = [];
      if (staticServes().some((x) => x.id === unit)) {
        await stopStaticServe(unit);
        did.push("static serve stopped");
      } else {
        const st = await this.driver.status(unit);
        if (st.state !== "missing") await this.driver.stop(unit);
        this.forgetCount(unit);
        if (st.state !== "missing" && st.state !== "inactive") did.push(unit);
      }
      const c = rec.containers?.[name];
      if (c && (await this.containerExec(c.engine, ["rm", "-f", c.name])) === 0) {
        did.push(`container ${c.name} removed`);
        rec.containers = { ...rec.containers };
        delete rec.containers[name];
        this.save(rec);
      }
      return did.length || wanted ? { result: "done", detail: `${why}: ${did.join(", ") || "marked stopped"}` } : { result: "skipped", detail: why };
    });
  }

  /**
   * The project's shared services its record names that no definition declares any more
   * (§app.project-services/down): neither the main checkout's nor any registered instance's. None while
   * any of those definitions is unreadable: a branch that still declares one may be what runs it.
   */
  private sharedRemovedOf(project: string): string[] {
    const sh = readRegistry().shared.find((x) => x.project === project);
    if (!sh || !Object.keys(sh.desired).length) return [];
    const checkouts = new Set([project, ...readRegistry().instances.filter((i) => i.project === project).map((i) => i.checkout)]);
    const declared = new Set<string>();
    for (const c of checkouts) {
      let def: ProjectDef;
      try {
        def = parseDefinition(readFileSync(join(c, CONTRACT_FILE), "utf8"));
      } catch {
        return [];
      }
      for (const s of def.services) if (s.scope === "shared") declared.add(s.name);
    }
    return Object.keys(sh.desired).filter((n) => !declared.has(n));
  }

  /** Stop each shared service of `project` that is in no definition any more and still runs or is still wanted; its names. */
  private async stopSharedRemoved(run: Run, project: string): Promise<string[]> {
    const out: string[] = [];
    const id = sharedIdOf(project);
    for (const name of this.sharedRemovedOf(project)) {
      const unit = this.unitOf(id, name);
      const st = await this.driver.status(unit);
      const alive = st.state !== "missing" && st.state !== "inactive";
      const wanted = readRegistry().shared.find((x) => x.project === project)?.desired[name] === "running";
      if (!alive && !wanted) continue;
      mutateRegistry((r) => {
        const sh = r.shared.find((x) => x.project === project);
        if (sh) sh.desired[name] = "stopped";
      });
      const ports = Object.values(readRegistry().shared.find((x) => x.project === project)?.ports[name] ?? {});
      await this.step(run, `stop:${name}`, "stop", async () => {
        if (st.state !== "missing") await this.driver.stop(unit);
        this.forgetCount(unit);
        // As after any stop: its ports released before anything starts on them (at most 5 s).
        for (const until = this.clock.now() + 5_000; ports.some((p) => this.portOwner(p) !== "none") && this.clock.now() < until; ) await this.clock.sleep(50);
        return { result: "done", detail: `shared, no longer in any definition: ${alive ? unit : "marked stopped"}` };
      });
      out.push(name);
    }
    return out;
  }

  /** Before up or apply: stop every service the record still wants or still runs that left the definition. */
  private async stopRemovedDue(run: Run, rec: InstanceRecord, def: ProjectDef): Promise<string[]> {
    const out: string[] = [];
    for (const name of this.removedOf(rec, def)) {
      const unit = this.unitOf(rec.id, name);
      const st = staticServes().some((x) => x.id === unit) ? null : await this.driver.status(unit);
      const alive = !st || (st.state !== "missing" && st.state !== "inactive");
      if (rec.desired[name] !== "running" && !alive && !rec.containers?.[name]) continue;
      await this.stopRemoved(run, rec, name, `${name} is no longer in the definition`);
      out.push(name);
    }
    return out;
  }

  private async startService(run: Run, def: ProjectDef, scope: Scope, s: ServiceDecl): Promise<void> {
    const unit = this.unitOf(scope.id, s.name);
    const port = Object.values(this.allPorts(def, scope)[s.name] ?? {})[0];
    await this.step(run, `start:${s.name}`, "start", async () => {
      if (s.static !== undefined) {
        try {
          const root = join(scope.checkout, s.static);
          await startStaticServe({ id: unit, root, port: port! });
          return { result: "done", detail: `serving ${root} on 127.0.0.1:${port}` };
        } catch (err) {
          if (err instanceof StaticServeError && err.code === "port-taken") await this.preflight(def, scope, s);
          throw new VerbFailure("start-failed", err instanceof Error ? err.message : String(err), { service: s.name });
        }
      }
      await this.preflight(def, scope, s);
      await this.removeContainer(def, scope, s);
      this.noteContainer(run, def, scope, s);
      const vars = this.vars(def, scope);
      const spec: UnitSpec = { unit, argv: s.cmd!.map((a) => render(a, vars)), cwd: join(scope.checkout, s.cwd), env: this.env(def, scope, { service: s }) };
      // A start by hand runs it again with a fresh count, its give-up cleared (§app.project-services/supervisor).
      this.freshCount(unit);
      try {
        await this.driver.start(spec);
      } catch (err) {
        throw new VerbFailure("start-failed", err instanceof DriverError ? err.message : String(err), { service: s.name });
      }
      return { result: "done", detail: unit };
    });
    await this.waitReady(run, def, scope, s, unit);
  }

  private async stopService(run: Run, def: ProjectDef | null, scope: Scope, name: string, s?: ServiceDecl): Promise<void> {
    const unit = this.unitOf(scope.id, name);
    await this.step(run, `stop:${name}`, "stop", async () => {
      if (staticServes().some((x) => x.id === unit)) {
        await stopStaticServe(unit);
        return { result: "done", detail: "static serve stopped" };
      }
      const st = await this.driver.status(unit);
      const had = st.state !== "missing";
      if (had) await this.driver.stop(unit);
      // A stop by hand (down) clears the restart limit's count and give-up.
      this.forgetCount(unit);
      if (s?.container && def) await this.removeContainer(def, scope, s);
      if (had && s && def) await this.portsReleased(def, scope, s);
      return had && st.state !== "inactive" ? { result: "done", detail: unit } : { result: "skipped" };
    });
    // A port carried to another network for a localhost link is let go once the service is no longer wanted running.
    portsStopped(Object.values(scope.ports[name] ?? {}));
  }

  /**
   * After stopping its own process, wait (at most 5 s) until the service's ports have no listener
   * and its container publishes none of them: a socket can outlive its process by a moment, and an
   * engine can keep a removed container's ports a moment longer, which a start right after would
   * take for a foreign holder.
   */
  private async portsReleased(def: ProjectDef, scope: Scope, s: ServiceDecl): Promise<void> {
    const ports = Object.values(this.allPorts(def, scope)[s.name] ?? {});
    const mine = this.containerOf(def, scope, s);
    const until = this.clock.now() + 5_000;
    for (;;) {
      const published = mine ? await publishedPorts(this.containerQuery, mine.engine, mine.name) : new Set<number>();
      const owner = this.portOwner;
      if (!ports.some((p) => published.has(p) || owner(p) !== "none") || this.clock.now() >= until) return;
      await this.clock.sleep(50);
    }
  }

  /** Bring the project's shared services `names` up, one caller at a time per project. */
  private async upShared(run: Run, def: ProjectDef, names: ServiceDecl[]): Promise<void> {
    if (!names.length) return;
    const project = run.project!;
    const prev = this.sharedChain.get(project) ?? Promise.resolve();
    const job = prev.catch(() => undefined).then(async () => {
      const scope = this.sharedScope(def, project);
      mutateRegistry((r) => {
        let sh = r.shared.find((x) => x.project === project);
        if (!sh) {
          sh = { project, id: scope.id, desired: {}, ports: {} } satisfies SharedRecord;
          r.shared.push(sh);
        }
        for (const s of names) {
          sh.desired[s.name] = "running";
          sh.ports[s.name] = portsFor(def, 0)[s.name] ?? {};
        }
      });
      for (const s of names) {
        const unit = this.unitOf(scope.id, s.name);
        const a = await this.isActive(unit, s);
        if (a.active && (await this.probe(def, scope, s, unit)).ok) {
          run.steps.push({ id: `start:${s.name}`, kind: "start", result: "skipped", ms: 0, detail: `shared, ready (pid ${a.pid})` });
          continue;
        }
        if (a.active) await this.waitReady(run, def, scope, s, unit);
        else await this.startService(run, def, scope, s);
      }
    });
    this.sharedChain.set(project, job);
    await job;
  }

  // ---- verbs -------------------------------------------------------------------------------------------

  private async up(run: Run): Promise<void> {
    const rec = run.rec ?? (await this.create(run));
    run.rec = rec;
    const def = this.need(run);
    await this.supervised(def);
    // Without a list, every checkout service but the on-demand ones (§app.project-services/up).
    const names = run.req.services?.length ? run.req.services : def.services.filter((s) => s.scope === "checkout" && s.start === "up").map((s) => s.name);
    for (const n of names) if (!def.services.some((s) => s.name === n)) throw new VerbFailure("invalid-request", `no service "${n}"`);
    await this.bringUp(run, rec, def, names);
  }

  /** Start `names` and what they require (shared first), each waiting for its readiness; what already runs is left alone. */
  private async bringUp(run: Run, rec: InstanceRecord, def: ProjectDef, names: string[]): Promise<void> {
    const adopted = rec.slot === 0 ? adoptedService(def) : null;
    if (adopted && closureOf(def, names).some((s) => s.name === adopted.name))
      throw new VerbFailure("refused-slot0", `slot 0's ${adopted.name} is the adopted unit ${adopted.adopt!.unit}, which Sova never starts`, { service: adopted.name });
    await this.stopRemovedDue(run, rec, def);
    await this.stopSharedRemoved(run, rec.project);
    const wanted = closureOf(def, names);
    await this.upShared(run, def, wanted.filter((s) => s.scope === "shared"));
    const scope = scopeOf(rec);
    const own = wanted.filter((s) => s.scope === "checkout");
    const anyRunning = (await Promise.all(def.services.filter((s) => s.scope === "checkout").map((s) => this.isActive(this.unitOf(rec.id, s.name), s)))).some((a) => a.active);
    // A copy that runs nothing yet starts only under the limit (§app.project-services/instances): the count
    // and its claim (its services wanted running) are one registry write, so two callers can't both pass.
    if (own.length && rec.slot !== 0 && run.caller.kind !== "conform" && !rec.createdBy.startsWith("conform:")) {
      const limit = limitInForce(rec.project, def);
      mutateRegistry((r) => {
        const mine = r.instances.find((i) => i.id === rec.id);
        if (!mine || countsAsRunning(mine)) return;
        this.refuseOverLimit(runningCopies(r, rec.project, rec.id), limit);
        for (const s of own) mine.desired[s.name] = "running";
        Object.assign(rec.desired, mine.desired);
      });
    }
    let bumped = false;
    for (const s of own) {
      rec.desired[s.name] = "running";
      this.save(rec);
      const unit = this.unitOf(rec.id, s.name);
      const a = await this.isActive(unit, s);
      if (a.active) {
        const p = await this.probe(def, scope, s, unit);
        if (p.ok) {
          run.steps.push({ id: `start:${s.name}`, kind: "start", result: "skipped", ms: 0, detail: `ready (pid ${a.pid})` });
          continue;
        }
        await this.waitReady(run, def, scope, s, unit);
        continue;
      }
      if (!anyRunning && !bumped) {
        bumped = true;
        rec.generation += 1;
        this.save(rec);
      }
      await this.startService(run, def, scope, s);
    }
  }

  /**
   * test (§app.project-services/test): bring up what the test command requires, then run it once with the
   * selectors appended, as a waited-for unit in the instance; a run that did not pass is `tests-failed`.
   */
  private async test(run: Run): Promise<void> {
    const select = run.req.select ?? [];
    const bad = selectorsProblem(select);
    if (bad) throw new VerbFailure("invalid-request", `select: ${bad}`);
    const precheck = (d: ProjectDef) => {
      if (!d.test) throw new VerbFailure("unsupported", "This project declares no test command");
    };
    if (run.def) precheck(run.def);
    const rec = run.rec ?? (await this.create(run, precheck));
    run.rec = rec;
    const def = this.need(run);
    precheck(def);
    await this.supervised(def);
    const t = def.test!;
    if (t.requires.length) await this.bringUp(run, rec, def, t.requires);
    const scope = scopeOf(rec);
    const unit = this.hookUnitOf(rec.id, "test");
    const outFile = join(dataRootOf(rec.id), ".out", "test.json");
    mkdirSync(dirname(outFile), { recursive: true });
    rmSync(outFile, { force: true });
    const vars = this.vars(def, scope);
    const env = { ...this.env(def, scope, { verb: "test", step: "test", out: outFile }), SOVA_TEST_SELECT: JSON.stringify(select) };
    const t0 = Date.now();
    // The project's own test run is a trusted runner of its named tests: what it observed is kept at once, at the
    // checkout's revision, and only when no tracked file is modified there (spec-observations.ts).
    const seen = { projectId: await this.projectIdOf(rec.project).catch(() => null), checkout: scope.checkout, factsOf: (x: { code: number | null; timedOut?: boolean; aborted?: boolean }) => ({ report: readRunFacts(outFile), exit: x.timedOut || x.aborted ? null : x.code }) };
    const r = await observed(seen, () => this.driver.runOnce({ unit, argv: [...t.run.map((a) => render(a, vars)), ...select], cwd: scope.checkout, env, timeoutSec: t.timeout, ...(run.signal ? { signal: run.signal } : {}) }));
    const counts = readTestOut(outFile);
    const exit = r.code;
    const pass = !r.timedOut && !r.aborted && exit === 0 && (counts?.failed ?? 0) === 0 && (counts?.errors ?? 0) === 0;
    const report: TestsReport = {
      select,
      pass,
      passed: counts?.passed ?? null,
      failed: counts?.failed ?? null,
      errors: counts?.errors ?? null,
      skipped: counts?.skipped ?? null,
      failures: counts?.failures ?? [],
      exit,
      timedOut: r.timedOut,
      ms: r.ms,
      peakBytes: r.peakBytes ?? null,
    };
    run.extra.tests = report;
    run.extra.lines = (await this.driver.logs(unit, 100, t0)).map((l) => ({ t: l.t, service: "test", text: l.text }));
    const bad2 = counts ? counts.failed + counts.errors : 0;
    const why = r.launchError
      ? `the test command could not be started: ${r.launchError}`
      : r.timedOut
        ? `timed out after ${t.timeout}s`
        : r.aborted
          ? "the test run was stopped: the call was cancelled"
          : counts && bad2 > 0
            ? `${bad2} of ${counts.passed + bad2} failed`
            : `the test command exited with ${exit}`;
    const shown = select.length ? select.join(" ") : "the whole suite";
    run.steps.push({ id: "test", kind: "test", result: pass ? "done" : "failed", ms: r.ms, detail: pass ? `${shown}: passed${counts ? ` (${counts.passed} passed, ${counts.skipped} skipped)` : ""}` : `${shown}: ${why}` });
    if (!pass) throw new VerbFailure("tests-failed", why, { step: "test" });
  }

  private async down(run: Run): Promise<void> {
    const rec = run.rec!;
    const def = run.def;
    await this.supervised(def);
    const known = def ? serviceOrder(def) : [];
    // What the record still names that the definition no longer declares is stopped too: nothing of it comes back later.
    const removed = this.removedOf(rec, def);
    const names = run.req.services?.length ? run.req.services : [...removed, ...known.filter((s) => s.scope === "checkout").map((s) => s.name)];
    for (const n of names) if (!known.some((s) => s.name === n) && !removed.includes(n)) throw new VerbFailure("invalid-request", `no service "${n}"`);
    for (const n of removed.filter((x) => names.includes(x))) await this.stopRemoved(run, rec, n, def ? `${n} is no longer in the definition` : "definition unreadable");
    const order = [...known].reverse().filter((s) => names.includes(s.name) && !removed.includes(s.name));
    for (const s of order) {
      if (s.scope === "shared") {
        await this.stopService(run, def, this.sharedScope(def!, rec.project), s.name, s);
        mutateRegistry((r) => {
          const sh = r.shared.find((x) => x.project === rec.project);
          if (sh) sh.desired[s.name] = "stopped";
        });
        continue;
      }
      rec.desired[s.name] = "stopped";
      this.save(rec);
      await this.stopService(run, def, scopeOf(rec), s.name, s);
    }
    if (!run.req.services?.length) await this.stopSharedRemoved(run, rec.project);
  }

  /**
   * down of the project's shared services alone, with no copy to go through (`shared`; §app.project-services/down):
   * each stops, keeping its data, and is marked stopped so reconcile leaves it. Allowed while the project is archived,
   * so what still runs in one can be stopped. The operator's, confirmed (authorize).
   */
  private async downShared(run: Run): Promise<void> {
    const project = run.project!;
    const def = run.def;
    await this.supervised(def);
    const declared = def ? serviceOrder(def).filter((s) => s.scope === "shared") : [];
    const recorded = Object.keys(readRegistry().shared.find((x) => x.project === project)?.desired ?? {});
    // What the record names that the definition doesn't declare (or all of it, with no readable definition) goes first.
    const undeclared = recorded.filter((n) => !declared.some((s) => s.name === n));
    const all = [...undeclared, ...[...declared].reverse().map((s) => s.name)];
    const names = run.req.services?.length ? run.req.services : all;
    for (const n of names) if (!all.includes(n)) throw new VerbFailure("invalid-request", `no shared service "${n}"`);
    const scope = this.sharedScope(def, project);
    for (const name of all.filter((n) => names.includes(n))) {
      mutateRegistry((r) => {
        const sh = r.shared.find((x) => x.project === project);
        if (sh) sh.desired[name] = "stopped";
      });
      await this.stopService(run, def, scope, name, declared.find((s) => s.name === name));
    }
  }

  private async apply(run: Run): Promise<void> {
    const rec = run.rec!;
    const def = this.need(run);
    const adopted = this.adoptedIn(run);
    if (adopted) return this.applyAdopted(run, def, rec, adopted);
    await this.supervised(def);
    const scope = scopeOf(rec);
    const names = run.req.services?.length ? run.req.services : def.services.filter((s) => s.scope === "checkout").map((s) => s.name);
    for (const n of names) if (!def.services.some((s) => s.name === n)) throw new VerbFailure("invalid-request", `no service "${n}"`);
    await this.stopRemovedDue(run, rec, def);
    for (const s of serviceOrder(def).filter((x) => names.includes(x.name) && x.scope === "checkout")) {
      const unit = this.unitOf(rec.id, s.name);
      if (!(await this.isActive(unit, s)).active) {
        run.steps.push({ id: `reload:${s.name}`, kind: "reload", result: "skipped", ms: 0, detail: "not running (up starts it)" });
        continue;
      }
      if (s.build) {
        const b = s.build;
        await this.step(run, `build:${s.name}`, "build", async () => {
          const argv = b.run.map((a) => render(a, this.vars(def, scope)));
          const fp = this.fingerprint(scope, argv, b.inputs);
          if (rec.prints[`build:${s.name}`] === fp) return { result: "skipped", fingerprint: fp };
          await this.hook(def, scope, `build-${s.name}`, b.run, b.timeout, "apply", join(scope.checkout, s.cwd));
          rec.prints[`build:${s.name}`] = fp;
          this.save(rec);
          return { result: "done", fingerprint: fp };
        });
      }
      const how = run.req.restart && s.static === undefined ? "restart" : s.reload;
      if (how === "none") {
        run.steps.push({ id: `reload:${s.name}`, kind: "reload", result: "skipped", ms: 0, detail: s.static !== undefined ? "static files are live" : "reload is none" });
        continue;
      }
      await this.step(run, `reload:${s.name}`, "reload", async () => {
        if (how === "restart") {
          await this.driver.stop(unit);
          await this.removeContainer(def, scope, s);
          await this.portsReleased(def, scope, s);
          this.preflight(def, scope, s);
          this.noteContainer(run, def, scope, s);
          const vars = this.vars(def, scope);
          this.freshCount(unit);
          await this.driver.start({ unit, argv: s.cmd!.map((a) => render(a, vars)), cwd: join(scope.checkout, s.cwd), env: this.env(def, scope, { service: s }) });
          return { result: "done", detail: "restarted" };
        }
        if ("signal" in how) {
          await this.driver.signal(unit, how.signal);
          return { result: "done", detail: `SIG${how.signal}` };
        }
        await this.hook(def, scope, `reload-${s.name}`, how.cmd, 120, "apply", join(scope.checkout, s.cwd));
        return { result: "done", detail: "reload command" };
      });
      await this.waitReady(run, def, scope, s, unit);
    }
  }

  /**
   * apply on an adopted slot 0 (§app.project-services/adopt): its build when declared and changed, then,
   * in place of a reload, the unit's restart scheduled RESTART_DELAY_SEC from now. Nothing is
   * waited for: the server can't watch a restart that may be its own.
   */
  private async applyAdopted(run: Run, def: ProjectDef, rec: InstanceRecord, s: ServiceDecl): Promise<void> {
    const unit = s.adopt!.unit;
    if (run.req.services?.length && !run.req.services.includes(s.name)) throw new VerbFailure("invalid-request", `slot 0 runs only the adopted ${s.name}`);
    const st = await this.adoptedStatus(unit);
    if (st.state === "missing") throw new VerbFailure(st.detail ? "unsupported" : "not-found", st.detail ?? `the adopted unit ${unit} is not loaded: install it first`, { service: s.name });
    if (s.build) {
      const b = s.build;
      const scope = scopeOf(rec);
      await this.step(run, `build:${s.name}`, "build", async () => {
        const argv = b.run.map((a) => render(a, this.vars(def, scope)));
        const fp = this.fingerprint(scope, argv, b.inputs);
        if (rec.prints[`build:${s.name}`] === fp) return { result: "skipped", fingerprint: fp };
        await this.supervised(def);
        await this.hook(def, scope, `build-${s.name}`, b.run, b.timeout, "apply", join(scope.checkout, s.cwd));
        rec.prints[`build:${s.name}`] = fp;
        this.save(rec);
        return { result: "done", fingerprint: fp };
      });
    }
    await this.step(run, `restart:${s.name}`, "reload", async () => {
      const why = await this.scheduleRestart(unit);
      if (why) throw new VerbFailure("unsupported", `the restart of ${unit} could not be scheduled (${why}): nothing restarts; restart it outside Sova`, { service: s.name });
      return { result: "done", detail: `restart scheduled: ${unit} restarts in ${RESTART_DELAY_SEC} s` };
    });
  }

  private async reset(run: Run): Promise<void> {
    const rec = run.rec!;
    const def = this.need(run);
    await this.supervised(def);
    const only = run.req.resources;
    for (const n of only ?? []) if (!def.data.some((d) => d.name === n)) throw new VerbFailure("invalid-request", `no data resource "${n}"`);
    if (!def.data.length) {
      run.steps.push({ id: "data", kind: "data", result: "skipped", ms: 0, detail: "no data declared" });
      return;
    }
    const checkoutSvcs = def.services.filter((s) => s.scope === "checkout");
    const running: string[] = [];
    for (const s of checkoutSvcs) if ((await this.isActive(this.unitOf(rec.id, s.name), s)).active) running.push(s.name);
    for (const s of [...serviceOrder(def)].reverse().filter((x) => running.includes(x.name))) await this.stopService(run, def, scopeOf(rec), s.name, s);
    for (const d of def.data) {
      if (only && !only.includes(d.name)) continue;
      await this.step(run, `deprovision:${d.name}`, "data", async () => {
        const own = this.ownSource(def, rec, d);
        if (own) return { result: "skipped", detail: `kept ${own}: its from is the folder itself` };
        await this.deprovisionOne(def, rec, d.name);
        return { result: "done" };
      });
    }
    await this.provision(run, def, rec, true, only);
    if (running.length) {
      const scope = scopeOf(rec);
      for (const s of closureOf(def, running).filter((x) => x.scope === "checkout")) await this.startService(run, def, scope, s);
    }
  }

  private async teardown(run: Run): Promise<void> {
    const rec = run.rec;
    if (!rec) return;
    if (rec.slot === 0) throw new VerbFailure("refused-slot0", "slot 0 is the main checkout: teardown never removes it");
    // Its links end first, siblings included, so a later copy in this slot never answers one (§app.project-services/share).
    if (linksOf(rec.id).length)
      await this.step(run, "links", "link", async () => {
        const r = revokeLinks({ instance: rec.id });
        return r.changed ? { result: "done", detail: `revoked ${r.links.length} share link${r.links.length === 1 ? "" : "s"}` } : { result: "skipped", detail: "no active share link" };
      });
    const def = run.defError ? null : run.def;
    await this.down(run);
    if (!run.req.keepData) {
      for (const name of Object.keys(rec.data))
        await this.step(run, `deprovision:${name}`, "data", async () => {
          await this.deprovisionOne(def, rec, name);
          return { result: "done" };
        });
      rmSync(dataRootOf(rec.id), { recursive: true, force: true });
    } else if (Object.keys(rec.data).length) run.steps.push({ id: "data", kind: "data", result: "skipped", ms: 0, detail: `kept: ${Object.values(rec.data).join(", ")}` });
    if (rec.cutWorktree && !run.req.keepWorktree && existsSync(rec.checkout)) {
      await this.step(run, "worktree", "worktree", async () => {
        // What git's own remove would delete silently: ignored files that can't be rebuilt and nested
        // repositories keep it, as with Clean Up Merged (server/worktree-leftovers.ts). A failed read keeps it.
        const held = await leftovers(rec.checkout).catch((err: Error): Leftovers => ({ dirty: [], ignored: [], nested: [], rebuildable: [], unreadable: `Its files couldn't be read: ${err.message}` }));
        const why = leftoversReason(held);
        if (why) return { result: "skipped", detail: `kept ${rec.checkout}: ${why}` };
        // The one removal step (§chat.worktrees/cleanup). A copy's teardown always keeps the branch.
        const r = await removeTree({ path: rec.checkout, main: rec.project, git: this.git, proof: async (cut) => (await import("../worktree-retire")).leftoverProofHere(rec.checkout, rec.project, rec.branch ?? undefined, cut) });
        if (r.state === "removed") return { result: "done", detail: `removed ${rec.checkout}${r.finished ? " (git stopped part way; what was left was proved safe and finished)" : ""} (branch ${rec.branch} kept)` };
        return { result: "skipped", detail: r.state === "held" ? `git forgot ${rec.checkout} but files stayed: ${r.reason}` : `kept ${rec.checkout}: ${r.reason}` };
      });
    }
    await this.step(run, "slot", "slot", async () => {
      mutateRegistry((r) => {
        r.instances = r.instances.filter((i) => i.id !== rec.id);
      });
      return { result: "done", detail: `slot ${rec.slot} freed` };
    });
    run.rec = null;
    (run as Run & { tornDown?: InstanceRecord }).tornDown = rec;
  }

  // ---- share and revoke (§app.project-services/share) --------------------------------------------------

  /** The share's input as this run has it. */
  private async shareInput(run: Run) {
    const def = this.need(run);
    const rec = run.rec;
    if (!rec) throw new VerbFailure("invalid-request", "share needs an instance (or the checkout it runs)");
    return {
      rec,
      def,
      projectId: await this.projectIdOf(rec.project),
      endpoint: run.req.endpoint,
      days: run.req.days,
      // preview-links.json keeps `operator` or `session:<id>` (the project overseer's conversation), strictly.
      createdBy: run.caller.kind === "operator" ? "operator" : `session:${run.caller.id}`,
      serveOf: (s: ServiceDecl) => this.unitOf(rec.id, s.name),
      ...(this.dial ? { dial: this.dial } : {}),
    };
  }

  private async shareChecks(run: Run): Promise<void> {
    try {
      await checkShare(await this.shareInput(run));
    } catch (err) {
      if (err instanceof ShareFailure) throw new VerbFailure(err.code, err.message);
      throw err;
    }
  }

  private async share(run: Run): Promise<void> {
    try {
      const { link, changed } = await shareInstance({ ...(await this.shareInput(run)), sovaPorts: await this.sovaPorts() });
      run.steps.push({ id: "share", kind: "link", result: changed ? "done" : "skipped", ms: 0, detail: `${link.endpoint} until ${link.expiresAt}` });
      const { url, ...rest } = link;
      run.extra.links = [seesLinkUrls(run.caller) && url ? { ...rest, url } : rest];
    } catch (err) {
      if (err instanceof ShareFailure) throw new VerbFailure(err.code, err.message);
      throw err;
    }
  }

  private async revoke(run: Run): Promise<void> {
    const rec = run.rec;
    if (!rec) throw new VerbFailure("invalid-request", "revoke needs a link, or an instance (or the checkout it runs)");
    try {
      const r = revokeLinks(run.req.link ? { link: run.req.link } : { instance: rec.id, ...(run.req.endpoint ? { endpoint: run.req.endpoint } : {}) });
      run.steps.push({ id: "revoke", kind: "link", result: r.changed ? "done" : "skipped", ms: 0, detail: r.changed ? `revoked ${r.links.length} share link${r.links.length === 1 ? "" : "s"}` : "no active share link" });
      run.extra.links = r.links;
    } catch (err) {
      if (err instanceof ShareFailure) throw new VerbFailure(err.code, err.message);
      throw err;
    }
  }

  /** What status says about sharing a copy: its definition's endpoints, and why it can't be shared (null: it can). */
  private async shareFacts(run: Run): Promise<InstanceSummary["share"]> {
    if (!run.def) return { endpoints: [], refused: run.defError ? run.defError.message : "no definition" };
    const refused = shareRefusal(run.def) ?? ((await this.projectIdOf(run.project!)) ? null : "Only a registered project's copies can be shared.");
    return { endpoints: run.def.share?.endpoints ?? [], refused };
  }

  /** Which supervisor adapter is in use, why, and whether it serves this definition. */
  private async supervisorCheck(def: ProjectDef | null): Promise<Check> {
    const drv = await this.driver.available();
    return { id: "supervisor", ok: drv.ok || !def || !runsProcesses(def), detail: `${this.driver.id}: ${drv.detail}` };
  }

  private async status(run: Run): Promise<void> {
    run.extra.checks = [await this.supervisorCheck(run.def)];
    if (run.rec) run.extra.links = linksOf(run.rec.id, { activeOnly: true, withUrl: seesLinkUrls(run.caller) });
    if (run.rec || run.req.instance) return;
    // A whole project: every instance.
    const reg = readRegistry();
    const out: InstanceSummary[] = [];
    for (const rec of reg.instances.filter((i) => i.project === run.project)) {
      const sub: Run = { ...run, rec, def: null, defError: null, defHash: null, steps: [], extra: {} };
      this.loadDefinition(sub, rec.checkout);
      const services = await this.observe(sub);
      out.push({
        instance: rec.id,
        slot: rec.slot,
        generation: rec.generation,
        checkout: rec.checkout,
        branch: rec.branch,
        state: this.stateOf(sub, services),
        services,
        createdBy: rec.createdBy,
        links: linksOf(rec.id, { activeOnly: true, withUrl: seesLinkUrls(run.caller) }),
        share: await this.shareFacts(sub),
      });
    }
    out.sort((a, b) => a.slot - b.slot);
    run.extra.instances = out;
  }

  private async logs(run: Run): Promise<void> {
    const rec = run.rec!;
    const lines = Math.min(Math.max(run.req.lines ?? 100, 1), 500);
    const names = run.req.services?.length ? run.req.services : run.def ? run.def.services.filter((s) => s.scope === "checkout").map((s) => s.name) : Object.keys(rec.desired);
    const out: LogLine[] = [];
    const adopted = rec.slot === 0 && run.def ? adoptedService(run.def) : null;
    for (const n of names) {
      // An adopted unit's journal, read as any systemd unit's; on macOS its agent's output file (§app.project-services/adopt).
      const got = adopted?.name === n ? await adoptedLogs(adopted.adopt!.unit, lines) : await this.driver.logs(this.unitOf(rec.id, n), lines);
      for (const l of got) out.push({ t: l.t, service: n, text: l.text });
    }
    // Oldest first: by time where the driver has it, else each service's own order.
    const stable = out.map((l, i) => ({ l, i }));
    stable.sort((a, b) => (a.l.t && b.l.t ? a.l.t.localeCompare(b.l.t) : 0) || a.i - b.i);
    run.extra.lines = stable.map((x) => x.l).slice(-lines);
  }

  private async doctor(run: Run): Promise<void> {
    const checks: Check[] = [];
    const add = (id: string, ok: boolean, detail: string) => checks.push({ id, ok, detail });
    add("definition", !run.defError && !!run.def, run.defError ? run.defError.message : run.def ? `valid (${run.defHash})` : `no ${CONTRACT_FILE}`);
    checks.push(await this.supervisorCheck(run.def));
    if (run.def) {
      const def = run.def;
      const programs = new Set<string>();
      for (const s of def.services) if (s.cmd) programs.add(s.cmd[0]!);
      for (const st of def.setup) programs.add(st.run[0]!);
      for (const s of def.services) if (s.container) programs.add(s.container.engine);
      for (const p of programs) {
        if (p.includes("${")) continue;
        const found = p.includes("/") ? existsSync(isAbsolute(p) ? p : join(run.rec?.checkout ?? run.project!, p)) : (process.env.PATH ?? "").split(":").some((d) => d && existsSync(join(d, p)));
        add(`program:${p}`, found, found ? "found" : `${p} is not on the server's PATH`);
      }
      const hv = hostVars(run.project!);
      for (const h of def.host) add(`host:${h}`, h in hv, h in hv ? "set" : `set it in ${CONTRACT_FILE}'s host overlay (<state root>/project-services/host.json)`);
      const scope: Scope = run.rec ? scopeOf(run.rec) : { id: "doctor", project: run.project!, checkout: run.project!, branch: null, slot: 0, ports: {}, data: {} };
      for (const d of def.data)
        if (d.kind === "dir" && d.from !== "empty") {
          const src = render(d.from, this.vars(def, scope));
          add(`data:${d.name}`, existsSync(src), existsSync(src) ? `${src} exists` : `${src} doesn't exist`);
        }
      if (run.rec) {
        for (const s of def.services) {
          const sc = s.scope === "shared" ? this.sharedScope(def, run.project!) : scope;
          for (const [k, port] of Object.entries(this.allPorts(def, sc)[s.name] ?? {})) {
            const c = await this.claimOf(def, sc, s, port);
            add(`port:${s.name}.${k}`, !c.held || c.own, c.held ? `${port} held by ${c.who}` : `${port} free`);
          }
        }
      }
    }
    run.extra.checks = checks;
  }

  // ---- observing -------------------------------------------------------------------------------------

  /** Every service of the instance as it is now. */
  async observe(run: Run): Promise<ServiceView[]> {
    const rec = run.rec;
    if (!rec) return [];
    const def = run.def;
    if (!def) {
      const out: ServiceView[] = [];
      for (const name of Object.keys(rec.desired)) {
        const unit = this.unitOf(rec.id, name);
        const st = await this.driver.status(unit);
        out.push({ name, scope: "checkout", kind: "process", state: st.state === "active" ? "degraded" : st.state === "failed" ? "failed" : "stopped", unit, pid: st.pid, ports: rec.ports[name] ?? {}, detail: "definition unreadable" });
      }
      return out;
    }
    const out: ServiceView[] = [];
    const scope = scopeOf(rec);
    for (const s of def.services) {
      if (s.adopt && rec.slot === 0) {
        out.push(await this.observeAdopted(def, rec, s));
        continue;
      }
      const sc = s.scope === "shared" ? this.sharedScope(def, rec.project) : scope;
      const unit = this.unitOf(sc.id, s.name);
      const ports = this.allPorts(def, sc)[s.name] ?? {};
      const kind = this.kindOf(s);
      if (s.static !== undefined) {
        const serving = staticServes().some((x) => x.id === unit);
        out.push({ name: s.name, scope: s.scope, kind, state: serving ? "ready" : this.heldElsewhere(sc, s, ports) ? "external" : "stopped", unit, pid: serving ? process.pid : null, ports, ...(serving ? { ready: { probe: "serve", ok: true, ms: 0 } } : {}) });
        continue;
      }
      const st = await this.driver.status(unit);
      const limit = await this.limitView(unit, st);
      if (limit.giveUp) {
        // Given up: failed through Sova's restarts until a start or down clears it, whatever its unit reads (stopped, unloaded).
        out.push({ name: s.name, scope: s.scope, kind, state: "failed", unit, pid: null, ports, detail: giveUpDetail(limit.giveUp), gaveUp: true, giveUp: limit.giveUp });
      } else if (st.state === "active" || st.state === "activating") {
        const p = await this.probe(def, sc, s, unit);
        // A process service's own memory now, as the resource monitor measures it (a container's lives in its engine, not its unit).
        const rss = kind === "process" ? ownMemoryOf(this.driver.pids(unit)) : null;
        // `restarting` between tries and while a try's run comes up, never once it is ready and serving.
        out.push({ name: s.name, scope: s.scope, kind, state: p.ok ? "ready" : st.state === "activating" ? "starting" : "degraded", unit, pid: st.pid, ports, ready: p, ...(rss !== null ? { rssBytes: rss } : {}), ...(limit.restarting && !p.ok ? { restarting: limit.restarting } : {}) });
      } else {
        const state = st.state === "failed" ? "failed" : this.heldElsewhere(sc, s, ports) ? "external" : "stopped";
        out.push({ name: s.name, scope: s.scope, kind, state, unit, pid: null, ports, ...(st.detail && st.state === "failed" ? { detail: st.detail } : {}), ...(limit.restarting && st.state === "failed" ? { restarting: limit.restarting } : {}) });
      }
    }
    // What the definition no longer declares but still runs is never hidden (§app.project-services/status-logs).
    for (const name of this.removedOf(rec, def)) {
      const unit = this.unitOf(rec.id, name);
      const serving = staticServes().some((x) => x.id === unit);
      const st = serving ? { state: "active" as const, pid: process.pid } : await this.driver.status(unit);
      if (st.state !== "active" && st.state !== "activating") continue;
      out.push({ name, scope: "checkout", kind: serving ? "static" : rec.containers?.[name] ? "container" : "process", state: "degraded", unit, pid: st.pid, ports: rec.ports[name] ?? {}, detail: "no longer in the definition" });
    }
    for (const name of this.sharedRemovedOf(rec.project)) {
      const unit = this.unitOf(sharedIdOf(rec.project), name);
      const st = await this.driver.status(unit);
      if (st.state !== "active" && st.state !== "activating") continue;
      out.push({ name, scope: "shared", kind: "process", state: "degraded", unit, pid: st.pid, ports: readRegistry().shared.find((x) => x.project === rec.project)?.ports[name] ?? {}, detail: "shared, no longer in any definition" });
    }
    return out;
  }

  /**
   * Every copy of `project` that runs or waits to restart, and its shared services that do (§app.organizations/archive):
   * what an archive waits for, each with the down that stops it. Slot 0's adopted unit is listed but runs outside Sova:
   * no down, and it never holds an archive up.
   */
  async liveCopies(project: string): Promise<ArchiveCopy[]> {
    const reg = readRegistry();
    const recs = reg.instances.filter((i) => i.project === project).sort((a, b) => a.slot - b.slot);
    const out: ArchiveCopy[] = [];
    const unitState = async (unit: string, s?: ServiceDecl): Promise<ArchiveCopyService["state"] | null> => {
      if (s?.static !== undefined || staticServes().some((x) => x.id === unit)) return staticServes().some((x) => x.id === unit) ? "running" : null;
      return liveState(await this.driver.status(unit));
    };
    for (const rec of recs) {
      const def = this.bare(rec).def;
      const adopted = rec.slot === 0 && def ? adoptedService(def) : null;
      const services: ArchiveCopyService[] = [];
      const names = def ? def.services.filter((s) => s.scope === "checkout").map((s) => s.name) : Object.keys(rec.desired);
      for (const name of [...names, ...this.removedOf(rec, def)]) {
        const s = def?.services.find((x) => x.name === name);
        if (adopted && s === adopted) {
          const state = liveState(await this.adoptedStatus(adopted.adopt!.unit));
          if (state) services.push({ name, state, adopted: true });
          continue;
        }
        const state = await unitState(this.unitOf(rec.id, name), s);
        if (state) services.push({ name, state });
      }
      if (!services.length) continue;
      const base = { instance: rec.id, name: rec.slot === 0 ? "Main copy" : (rec.branch ?? basename(rec.checkout)), branch: rec.branch, checkout: rec.checkout, slot: rec.slot, services };
      // A slot 0 that adopts a unit is never Sova's to stop (its down is refused, §app.project-services/adopt): it runs outside Sova.
      if (adopted) out.push({ ...base, adopted: true, down: null });
      else out.push({ ...base, adopted: false, down: { instance: rec.id, confirm: true } });
    }
    const sh = reg.shared.find((x) => x.project === project);
    if (sh) {
      const main = { verb: "status", caller: { kind: "operator" }, req: {}, project, rec: null, def: null, defError: null, defHash: null, steps: [], extra: {} } as Run;
      this.loadDefinition(main, project);
      const declared = main.def?.services.filter((s) => s.scope === "shared") ?? [];
      const names = [...new Set([...declared.map((s) => s.name), ...Object.keys(sh.desired)])];
      const services: ArchiveCopyService[] = [];
      for (const name of names) {
        const state = await unitState(this.unitOf(sh.id, name), declared.find((s) => s.name === name));
        if (state) services.push({ name, state });
      }
      // The project's shared down, which needs no copy: it stops them in an archived project with none too.
      if (services.length) out.push({ instance: null, name: "Shared services", branch: null, checkout: project, slot: null, services, adopted: false, down: { project, shared: true, confirm: true } });
    }
    return out;
  }

  /** Slot 0's adopted unit as it is now, read only: its readiness on the unit's own ports, and when it started (§app.project-services/adopt). */
  private async observeAdopted(def: ProjectDef, rec: InstanceRecord, s: ServiceDecl): Promise<ServiceView> {
    const unit = s.adopt!.unit;
    const ports = { ...s.adopt!.ports };
    const st = await this.adoptedStatus(unit);
    const self = this.selfCheckout() === rec.project;
    const head = self ? serverStart().head : null;
    const about = `adopted unit${self ? " (this server)" : ""}${st.startedAt ? `, started ${st.startedAt}` : ""}${head ? ` at ${head.slice(0, 12)}` : ""}`;
    const base = { name: s.name, scope: s.scope, kind: "process" as const, unit, pid: st.pid, ports };
    if (st.state !== "active" && st.state !== "activating") return { ...base, state: st.state === "failed" ? "failed" : "stopped", detail: st.detail && st.state !== "inactive" ? `${about}: ${st.detail}` : about };
    const t0 = Date.now();
    let probe = "running";
    let ok = st.state === "active";
    const tcp = s.ready && "tcp" in s.ready ? s.ready.tcp : Object.keys(ports)[0];
    if (s.ready && "http" in s.ready) {
      probe = `http :${ports[s.ready.http]}${s.ready.path}`;
      ok = await this.readiness.http(ports[s.ready.http]!, s.ready.path);
    } else if (tcp !== undefined) {
      probe = `tcp :${ports[tcp]}`;
      ok = await this.readiness.tcp(ports[tcp]!);
    }
    return { ...base, state: ok ? "ready" : st.state === "activating" ? "starting" : "degraded", ready: { probe, ok, ms: Date.now() - t0 }, detail: about, ...(st.rssBytes !== null ? { rssBytes: st.rssBytes } : {}) };
  }

  private heldElsewhere(scope: Scope, s: ServiceDecl, ports: Record<string, number>): boolean {
    const owner = this.portOwner;
    return Object.values(ports).some((p) => owner(p) !== "none");
  }

  private stateOf(run: Run, services: ServiceView[]): InstanceState {
    const rec = run.rec;
    if (!rec) return "absent";
    const own = services.filter((s) => s.scope === "checkout");
    // An adopted slot 0's unit is always wanted: the operator runs it (§app.project-services/adopt).
    const adopted = rec.slot === 0 && run.def ? adoptedService(run.def)?.name : undefined;
    const desired = own.filter((s) => rec.desired[s.name] === "running" || s.name === adopted);
    const active = own.filter((s) => s.state === "ready" || s.state === "starting" || s.state === "degraded");
    if (!desired.length) return active.length ? "degraded" : "stopped";
    return desired.every((s) => s.state === "ready") ? "running" : "degraded";
  }

  private dataViews(run: Run): DataView[] {
    const rec = run.rec;
    if (!rec || !run.def) return [];
    return run.def.data.map((d) => ({ name: d.name, kind: d.kind, ref: rec.data[d.name] ?? "", exists: this.dataExists(d, rec) }));
  }

  private async result(run: Run, failure?: VerbFailure): Promise<VerbResult> {
    const services = await this.observe(run).catch(() => []);
    const rec = run.rec;
    const gone = (run as Run & { tornDown?: InstanceRecord }).tornDown;
    const changed = run.steps.some((s) => s.result === "done" && s.kind !== "check" && s.kind !== "ready" && s.kind !== "test");
    // A copy stopped: what it held may be free now (§chat.worktrees/retirement).
    if (changed && (run.verb === "down" || run.verb === "teardown")) processEnded("copy");
    // Only doctor's checks decide `ok`; status carries the supervisor's as a note.
    const checksOk = run.verb !== "doctor" || !run.extra.checks || run.extra.checks.every((c) => c.ok);
    return ordered({
      v: 1,
      verb: run.verb,
      project: run.project,
      instance: rec?.id ?? gone?.id ?? run.req.instance ?? null,
      slot: rec?.slot ?? null,
      generation: rec?.generation ?? null,
      checkout: rec?.checkout ?? gone?.checkout ?? null,
      branch: rec?.branch ?? gone?.branch ?? null,
      ok: !failure && checksOk,
      changed,
      state: this.stateOf(run, services),
      steps: run.steps,
      services,
      data: this.dataViews(run),
      links: [],
      ...run.extra,
      ...(failure ? { error: { code: failure.code, message: failure.message, ...failure.extra } } : {}),
      defHash: run.defHash,
      at: new Date().toISOString(),
    });
  }

  // ---- the instance note (§app.project-services/instance-note) -------------------------------------------

  /** What the note says about `checkout`: null for a main checkout, a folder outside a project, or one with no definition. */
  async noteFacts(checkout: string): Promise<NoteFacts | null> {
    const c = canonical(checkout);
    const p = await projectOf(c);
    if (p.state !== "ok" || p.root === c) return null;
    const file = join(c, CONTRACT_FILE);
    if (!existsSync(file)) return null;
    let def: ProjectDef;
    try {
      def = parseDefinition(readFileSync(file, "utf8"));
    } catch (err) {
      return { kind: "invalid", checkout: c, problem: err instanceof Error ? err.message : String(err) };
    }
    const rec = readRegistry().instances.find((i) => i.project === p.root && i.checkout === c);
    if (!rec) return { kind: "no-instance", checkout: c };
    const scope = scopeOf(rec);
    const vars = this.vars(def, scope);
    const here = this.allPorts(def, scope);
    const main = portsFor(def, 0);
    const ports: Extract<NoteFacts, { kind: "instance" }>["ports"] = [];
    for (const s of def.services)
      for (const [k, port] of Object.entries(here[s.name] ?? {})) {
        const url = s.ready && "http" in s.ready && s.ready.http === k ? `http://127.0.0.1:${port}${s.ready.path}` : undefined;
        ports.push({ key: `${s.name}.${k}`, port, main: main[s.name]?.[k] ?? port, ...(url ? { url } : {}), shared: s.scope === "shared" });
      }
    return {
      kind: "instance",
      checkout: c,
      branch: rec.branch,
      project: rec.project,
      instance: rec.id,
      slot: rec.slot,
      ports,
      services: def.services.map((s) => ({ name: s.name, ...(s.about ? { about: render(s.about, vars) } : {}), onDemand: s.start === "on-demand" })),
      data: def.data.map((d) => ({ name: d.name, ref: rec.data[d.name] ?? this.dataPath(d, scope) })),
      test: def.test ? { smoke: def.test.smoke } : null,
    };
  }

  // ---- conformance helpers ----------------------------------------------------------------------------

  /** The instance with its definition loaded (no verb, no lock). */
  private bare(rec: InstanceRecord): Run {
    const run: Run = { verb: "status", caller: { kind: "operator" }, req: {}, project: rec.project, rec, def: null, defError: null, defHash: null, steps: [], extra: {} };
    this.loadDefinition(run, rec.checkout);
    return run;
  }

  /** Run every setup step of `id` once more, ignoring fingerprints: null when each exited 0, else why not. */
  async rerunSetup(id: string): Promise<string | null> {
    const rec = readRegistry().instances.find((i) => i.id === id);
    if (!rec) return `no instance ${id}`;
    const run = this.bare(rec);
    if (!run.def) return "definition unreadable";
    for (const s of run.def.setup) {
      try {
        await this.hook(run.def, scopeOf(rec), `setup-${s.id}`, s.run, s.timeout, "conform");
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    }
    return null;
  }

  /** The `probe` hook in `rec`'s scope with `args` (`write <token>`, `read <token>`): its exit code, or null without a probe. */
  async probeHook(rec: InstanceRecord, args: string[]): Promise<number | null> {
    const run = this.bare(rec);
    const probe = run.def?.hooks.probe;
    if (!run.def || !probe) return null;
    const scope = scopeOf(rec);
    const vars = this.vars(run.def, scope);
    const r = await this.driver.runOnce({
      unit: this.hookUnitOf(scope.id, "probe"),
      argv: [...probe.run.map((a) => render(a, vars)), ...args],
      cwd: scope.checkout,
      env: this.env(run.def, scope, { verb: "conform", step: "probe" }),
      timeoutSec: probe.timeout,
    });
    return r.timedOut || r.launchError ? -1 : r.code;
  }

  /** The folders `def`'s dir resources copy, as the main checkout would render them. */
  dataSources(def: ProjectDef, project: string): string[] {
    const scope: Scope = { id: "conform", project, checkout: project, branch: null, slot: slotLayoutOf(def, limitInForce(project, def).numbering).scratch[0], ports: {}, data: {} };
    return def.data.flatMap((d) => (d.kind === "dir" && d.from !== "empty" ? [render(d.from, this.vars(def, scope))] : []));
  }

  /** Container names `rec`'s definition gives its services (for leak checks). */
  containersOf(rec: InstanceRecord): { engine: string; name: string }[] {
    const run = this.bare(rec);
    if (!run.def) return [];
    const vars = this.vars(run.def, scopeOf(rec));
    const declared = run.def.services.filter((s) => s.container && s.scope === "checkout").map((s) => ({ engine: s.container!.engine, name: render(s.container!.name, vars) }));
    const recorded = Object.values(rec.containers ?? {}).filter((c) => !declared.some((d) => d.engine === c.engine && d.name === c.name));
    return [...declared, ...recorded];
  }

  // ---- the restart limit (§app.project-services/supervisor) -------------------------------------------

  /** A start by hand: the unit's count starts from nothing and its give-up is cleared; the watch looks again soon. */
  private freshCount(unit: string): void {
    this.limitEpoch.set(unit, (this.limitEpoch.get(unit) ?? 0) + 1);
    this.setGiveUp(unit, null);
    writeLimit(unit, freshRecord(this.clock.now()));
    this.limitSoon();
  }
  /** A stop by hand (down): nothing of its count or give-up is kept. */
  private forgetCount(unit: string): void {
    this.limitEpoch.set(unit, (this.limitEpoch.get(unit) ?? 0) + 1);
    this.setGiveUp(unit, null);
    forgetLimit(unit);
  }

  /** The copy (an instance or a project's shared services) and the service a unit of this state root is, from the registry. */
  private ownerOf(unit: string, reg = readRegistry()): { kind: "instance" | "shared"; id: string; service: string } | null {
    const prefix = this.unitPrefix();
    if (!unit.startsWith(prefix)) return null;
    let best: { kind: "instance" | "shared"; id: string; service: string } | null = null;
    for (const [kind, id] of [...reg.instances.map((i) => ["instance", i.id] as const), ...reg.shared.map((x) => ["shared", x.id] as const)])
      if (unit.startsWith(`${prefix}${id}-`) && (!best || id.length > best.id.length)) best = { kind, id, service: unit.slice(prefix.length + id.length + 1) };
    return best;
  }
  /** Its give-up, from Sova's record of its copy (a unit no copy records: its count's record). */
  private giveUpOf(unit: string): GiveUpView | null {
    const reg = readRegistry();
    const o = this.ownerOf(unit, reg);
    if (!o) return readLimit(unit)?.giveUp ?? null;
    const rec = o.kind === "instance" ? reg.instances.find((i) => i.id === o.id) : reg.shared.find((x) => x.id === o.id);
    return rec?.giveUps?.[o.service] ?? null;
  }
  /** Record (or, with null, clear) a unit's give-up in its copy's record. */
  private setGiveUp(unit: string, g: GiveUpView | null): void {
    const o = this.ownerOf(unit);
    if (!o) return;
    mutateRegistry((r) => {
      const rec = o.kind === "instance" ? r.instances.find((i) => i.id === o.id) : r.shared.find((x) => x.id === o.id);
      if (!rec || (!g && !rec.giveUps?.[o.service])) return;
      const next = { ...rec.giveUps };
      if (g) next[o.service] = g;
      else delete next[o.service];
      if (Object.keys(next).length) rec.giveUps = next;
      else delete rec.giveUps;
    });
  }

  /**
   * What the restart limit says of `unit` now (§app.project-services/status-logs): its give-up (Sova's record of
   * the copy, the detached driver's unit record, or systemd's start limit hit), else the try it waits for or is in.
   * A read: the count is the watch's to write.
   */
  private async limitView(unit: string, st: UnitStatus): Promise<{ restarting?: RestartingView; giveUp?: GiveUpView }> {
    const given = this.giveUpOf(unit);
    if (given) return { giveUp: given };
    if (st.giveUp) return { giveUp: st.giveUp };
    const rec = readLimit(unit);
    const lines = async () => (await this.driver.logs(unit, 5)).map((l) => l.text);
    if (st.restarts) {
      const a = assess(rec, st.restarts, this.clock.now());
      if (a.reached) return { giveUp: { rule: a.reached.rule, tries: a.reached.tries, at: new Date(a.reached.at).toISOString(), exit: a.reached.exit, lines: await lines() } };
      const restarting = restartingOf(a.rec.inRow);
      return restarting ? { restarting } : {};
    }
    // A start limit hit that a driver reports with no facts to count from.
    if (st.gaveUp) return { giveUp: { rule: "system-limit", tries: RESTART_BURST, at: new Date(this.clock.now()).toISOString(), exit: st.exit ?? null, lines: await lines() } };
    const restarting = st.failuresInRow !== undefined ? restartingOf(st.failuresInRow) : undefined;
    return restarting ? { restarting } : {};
  }

  /**
   * One look of the restart-limit watch over this state hash's own service units (one `systemctl show` for all
   * of them): each one's count moves on from systemd's facts, and a unit that reached the limit is given up on:
   * the give-up recorded first, then its unit stopped, so a server stopped in between finishes the stop at its
   * next look. `busy`: a unit is failing or in a try, so the next look comes sooner. systemd only: the detached
   * driver's own watch holds its units to the same limit. `said`: for the server log, when the watch can't read its
   * units' state (`systemctl show` failed) and when it can again, once per change.
   */
  async limitTick(): Promise<{ did: string[]; busy: boolean; said: string[]; unwatched?: boolean }> {
    const did: string[] = [];
    const said: string[] = [];
    let busy = false;
    if (this.driver.id !== "systemd" || !this.driver.restartFacts) return { did, busy, said };
    noteTimerWork("services restart-limit watch");
    const prefix = this.unitPrefix();
    const loaded = (await this.driver.units(prefix)).filter((u) => u.startsWith(prefix));
    const epochs = new Map(loaded.map((u) => [u, this.limitEpoch.get(u) ?? 0]));
    const facts = await this.driver.restartFacts(loaded);
    if (!facts) {
      if (!this.limitBlind) said.push(`can't read the state of ${loaded.length} service unit${loaded.length === 1 ? "" : "s"} (systemctl show failed): nothing is counted until it can`);
      this.limitBlind = true;
      return { did, busy, said };
    }
    if (this.limitBlind) said.push("reads its service units' state again");
    this.limitBlind = false;
    // A unit running outside the watched slice (started elsewhere, by an older Sova) is never told: looked at on the tick.
    const events = this.limitEvents;
    const unwatched = !!events && loaded.some((u) => facts.get(u)?.pid != null && !events.covers(u));
    const untouched = (unit: string) => (this.limitEpoch.get(unit) ?? 0) === epochs.get(unit);
    const now = this.clock.now();
    for (const unit of loaded) {
      const st = facts.get(unit);
      if (!st?.restarts || !untouched(unit)) continue;
      const given = this.giveUpOf(unit);
      if (given) {
        if (st.state !== "inactive" && st.state !== "missing") {
          await this.driver.stop(unit);
          did.push(`${unit}: stopped (${giveUpDetail(given)})`);
        }
        continue;
      }
      const rec = readLimit(unit);
      const a = assess(rec, st.restarts, now);
      if (a.reached) {
        const lines = (await this.driver.logs(unit, 5)).map((l) => l.text);
        if (!untouched(unit)) continue;
        const giveUp: GiveUpView = { rule: a.reached.rule, tries: a.reached.tries, at: new Date(a.reached.at).toISOString(), exit: a.reached.exit, lines };
        // Recorded in its copy's record before the stop: a server stopped in between finishes the stop at its next look.
        if (this.ownerOf(unit)) {
          this.setGiveUp(unit, giveUp);
          writeLimit(unit, a.rec);
        } else writeLimit(unit, { ...a.rec, giveUp });
        await this.driver.stop(unit);
        did.push(`${unit}: ${giveUpDetail(giveUp)}`);
        continue;
      }
      if (!sameCount(rec, a.rec)) writeLimit(unit, a.rec);
      if (watchBusy(a.rec, st.restarts, now)) busy = true;
    }
    // A count of a unit no longer loaded has nothing left to count (a start's record waits a minute for its unit); a
    // give-up kept there (a unit no copy records) stays until a start or down.
    for (const unit of limitUnits(prefix)) {
      if (epochs.has(unit)) continue;
      const r = readLimit(unit);
      if (r && !r.giveUp && now - r.at > 60_000) forgetLimit(unit);
    }
    return { did, busy, said, ...(unwatched ? { unwatched } : {}) };
  }

  /**
   * At a server start, once the supervisor is chosen: the restart-limit watch first, then reconcile. A service the
   * startup pass brings back, or finds already failing, is counted from then on, however long the pass waits on
   * others' readiness. Returns what reconcile did.
   */
  async startup(): Promise<string[]> {
    this.startLimitWatch();
    return this.reconcile();
  }

  /** Start the restart-limit watch (at a server start, before reconcile): a look now, then every LIMIT_BUSY_TICK_MS
      while a unit is failing or in a try; otherwise, with the units' events armed, at each unit's start or end
      (UNIT_LOOK_DELAY_MS after it), else every LIMIT_TICK_MS; on the engine's clock. */
  startLimitWatch(): void {
    if (this.limitOn) return;
    this.limitOn = true;
    void this.limitLoop();
  }
  private async limitLoop(): Promise<void> {
    this.limitTimer = null;
    this.limitDue = null;
    let busy = false;
    let unwatched = false;
    // A look that failed or couldn't read its units' state counted nothing: the next waits for no event, it comes at
    // the idle tick.
    let failed = false;
    this.limitLooking = true;
    try {
      const t = await this.limitTick();
      busy = t.busy;
      unwatched = !!t.unwatched;
      for (const d of t.did) console.log(`[project-services] restart limit: ${d}`);
      for (const s of t.said) console.warn(`[project-services] restart limit watch: ${s}`);
    } catch (err) {
      failed = true;
      console.error("[project-services] restart limit watch:", err instanceof Error ? err.message : err);
    } finally {
      this.limitLooking = false;
    }
    if (!this.limitOn) return;
    // Another supervisor chosen (the detached driver keeps its own count): nothing to look at, ever.
    if (this.driver.id !== "systemd" && this.driver.id !== "none") return this.limitQuiet();
    // Events made only now (the driver is known after the first look): a look under them, which sees what they cover.
    const again = this.limitEventsOn() || this.limitAgain;
    this.limitAgain = false;
    if (busy || this.limitPoked) this.limitSchedule(LIMIT_BUSY_TICK_MS);
    else if (again) this.limitSchedule(UNIT_LOOK_DELAY_MS);
    else if (this.limitEvents?.armed && !unwatched && !failed && !this.limitBlind) this.limitQuiet();
    else this.limitSchedule(LIMIT_TICK_MS);
    this.limitPoked = false;
  }
  private limitSchedule(ms: number): void {
    this.limitTimer?.();
    const look = () => this.limitLoop();
    this.limitDue = this.clock.now() + ms;
    this.limitTimer = this.clock.timer ? this.clock.timer(ms, look) : realTimer(ms, look);
  }
  /** No look planned: the next comes with a unit's start or end, or a start by hand. */
  private limitQuiet(): void {
    this.limitTimer?.();
    this.limitTimer = null;
    this.limitDue = null;
  }
  /** The units' events, made once the watch runs under systemd (the driver is known after the first look): whether
      they were made now. */
  private limitEventsOn(): boolean {
    if (this.limitEvents || !this.unitWatchOf || this.driver.id !== "systemd") return false;
    this.limitEvents = this.unitWatchOf({
      onChange: () => this.limitEvent(),
      onArmed: (armed, why) => {
        if (!this.limitOn) return;
        if (armed) {
          console.log(`[project-services] restart limit watch: service unit events are back (${why}); it looks at each start and end again`);
          this.limitEvent();
        } else {
          console.warn(`[project-services] restart limit watch: service unit events stopped (${why}); it looks every ${LIMIT_TICK_MS / 1000} s until they are back`);
          if (!this.limitLooking && this.limitTimer === null) this.limitSchedule(LIMIT_TICK_MS);
        }
      },
    });
    if (!this.limitEvents.armed) console.warn(`[project-services] restart limit watch: no service unit events here${this.limitEvents.why ? ` (${this.limitEvents.why})` : ""}; it looks every ${LIMIT_TICK_MS / 1000} s`);
    return true;
  }
  /** A unit started or ended: a look UNIT_LOOK_DELAY_MS later (one planned sooner stands; one under way is followed by another). */
  private limitEvent(): void {
    if (!this.limitOn) return;
    if (this.limitLooking) {
      this.limitAgain = true;
      return;
    }
    this.limitWithin(UNIT_LOOK_DELAY_MS);
  }
  /** A look within `ms`: one already planned sooner stands. */
  private limitWithin(ms: number): void {
    if (this.limitDue !== null && this.limitDue - this.clock.now() <= ms) return;
    this.limitSchedule(ms);
  }
  /** A start: the next look comes within LIMIT_BUSY_TICK_MS, not at the idle tick (watchBusy keeps it so for a while). */
  private limitSoon(): void {
    if (!this.limitOn) return;
    if (this.limitLooking) this.limitPoked = true;
    else this.limitWithin(LIMIT_BUSY_TICK_MS);
  }
  stopLimitWatch(): void {
    this.limitOn = false;
    this.limitTimer?.();
    this.limitTimer = null;
    this.limitDue = null;
    this.limitEvents?.close();
    this.limitEvents = null;
  }

  // ---- reconcile (§app.project-services/reconcile) ------------------------------------------------------

  /** Bring every instance back to its desired state after a server start. Returns what it did. A service that gave up
      restarting (its start limit, §app.project-services/supervisor) is left failed until someone starts it, and an archived
      project's copies are never started (what still runs in it keeps running, §app.organizations/archive). */
  async reconcile(): Promise<string[]> {
    const did: string[] = [];
    const reg = readRegistry();
    const archivedOf = new Map<string, Promise<boolean>>();
    const archived = (project: string) => {
      if (!archivedOf.has(project)) archivedOf.set(project, this.projectArchived(project).catch(() => false));
      return archivedOf.get(project)!;
    };
    const gaveUp = async (unit: string, s: ServiceDecl) => s.static === undefined && !!(await this.limitView(unit, await this.driver.status(unit))).giveUp;
    // This server as its own project's adopted slot 0: nothing to start, its start noted (§app.project-services/adopt).
    for (const rec of reg.instances.filter((i) => i.slot === 0 && i.project === this.selfCheckout())) {
      const s = this.bare(rec).def;
      const adopted = s ? adoptedService(s) : null;
      if (!adopted) continue;
      const { startedAt, head } = serverStart();
      did.push(`${rec.id}: ${adopted.adopt!.unit} is this server, started ${startedAt} at ${head ?? "no commit"}`);
    }
    const touched = new Set<string>();
    for (const rec of reg.instances) {
      const want = Object.entries(rec.desired);
      if (!want.length) continue;
      const lock = tryLock(instanceLockFile(rec.project, rec.checkout));
      if ("heldBy" in lock) continue;
      try {
        const run: Run = { verb: "up", caller: { kind: "operator" }, req: {}, project: rec.project, rec, def: null, defError: null, defHash: null, steps: [], extra: {} };
        this.loadDefinition(run, rec.checkout);
        if (!run.def) {
          did.push(`${rec.id}: left alone (${run.defError ? "definition invalid" : `no ${CONTRACT_FILE}`})`);
          continue;
        }
        const def = run.def;
        const scope = scopeOf(rec);
        // A start from nothing is a new generation, whoever starts it.
        const own = def.services.filter((x) => x.scope === "checkout");
        const anyActive = (await Promise.all(own.map((s) => this.isActive(this.unitOf(rec.id, s.name), s)))).some((a) => a.active);
        const isArchived = await archived(rec.project);
        // What this pass will start: wanted, not running, not given up, in a project that is not archived.
        const held = new Map<string, string>();
        for (const s of own) {
          if (rec.desired[s.name] !== "running") continue;
          if (isArchived) held.set(s.name, "the project is archived");
          else if (await gaveUp(this.unitOf(rec.id, s.name), s)) held.set(s.name, "it gave up restarting; it starts again on up");
        }
        const due = own.some((s) => rec.desired[s.name] === "running" && !held.has(s.name));
        if (!anyActive && due) {
          rec.generation += 1;
          this.save(rec);
        }
        for (const s of serviceOrder(def).filter((x) => x.scope === "checkout")) {
          const unit = this.unitOf(rec.id, s.name);
          const a = await this.isActive(unit, s);
          if (rec.desired[s.name] === "running" && !a.active && held.has(s.name)) {
            did.push(`${rec.id}: left ${s.name} ${isArchived ? "stopped" : "failed"} (${held.get(s.name)})`);
          } else if (rec.desired[s.name] === "running" && !a.active) {
            if (s.scope === "checkout") for (const r of s.requires) touched.add(`${rec.project}\0${r}`);
            try {
              await this.startService(run, def, scope, s);
              did.push(`${rec.id}: started ${s.name}`);
            } catch (err) {
              did.push(`${rec.id}: ${s.name} failed to start (${err instanceof Error ? err.message : String(err)})`);
            }
          } else if (rec.desired[s.name] !== "running" && a.active) {
            await this.stopService(run, def, scope, s.name, s);
            did.push(`${rec.id}: stopped ${s.name}`);
          }
        }
        // Never started: a service that left the definition; its unit (and container) are stopped, and it is marked stopped.
        try {
          for (const name of await this.stopRemovedDue(run, rec, def)) did.push(`${rec.id}: stopped ${name} (no longer in the definition)`);
        } catch (err) {
          did.push(`${rec.id}: a service no longer in the definition failed to stop (${err instanceof Error ? err.message : String(err)})`);
        }
      } finally {
        lock.release();
      }
    }
    for (const sh of reg.shared) {
      const run: Run = { verb: "up", caller: { kind: "operator" }, req: {}, project: sh.project, rec: null, def: null, defError: null, defHash: null, steps: [], extra: {} };
      try {
        for (const name of await this.stopSharedRemoved(run, sh.project)) did.push(`${sh.id}: stopped ${name} (shared, no longer in any definition)`);
      } catch (err) {
        did.push(`${sh.id}: a shared service no longer in any definition failed to stop (${err instanceof Error ? err.message : String(err)})`);
      }
      this.loadDefinition(run, sh.project);
      if (!run.def) continue;
      const wanted = run.def.services.filter((s) => s.scope === "shared" && sh.desired[s.name] === "running");
      const names: ServiceDecl[] = [];
      for (const s of wanted) {
        const unit = this.unitOf(sh.id, s.name);
        if ((await this.isActive(unit, s)).active) names.push(s);
        else if (await archived(sh.project)) did.push(`${sh.id}: left ${s.name} stopped (the project is archived)`);
        else if (await gaveUp(unit, s)) did.push(`${sh.id}: left ${s.name} failed (it gave up restarting; it starts again on up)`);
        else names.push(s);
      }
      try {
        await this.upShared(run, run.def, names);
        if (run.steps.some((s) => s.result === "done")) did.push(`${sh.id}: started shared services`);
      } catch (err) {
        did.push(`${sh.id}: shared services failed (${err instanceof Error ? err.message : String(err)})`);
      }
    }
    await this.driver.adopt?.();
    return did;
  }
}
