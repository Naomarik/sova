import { statSync } from "node:fs";
import { basename } from "node:path";
import type { InstanceSummary, ServiceView, VerbResult } from "../../shared/project-contract";
import type { ProjectRuntimeView, RuntimeOrphan, RuntimePlaybook, RuntimePlaybookState, RuntimeProof, RuntimeService, RuntimeStanding } from "../../shared/project-runtime";
import { buildSessionPath, readBuild, probeBuild, withWorktreePath } from "../build-loadout";
import type { Envelope } from "../org-envelope";
import { hostOf, isOrgHostOpen, onOrgChange, onOrgHostOpened, type Effect, type OrgHostApi, type SessionInfo } from "../org-engine";
import { isArchived } from "../archived-sessions";
import { OrgError } from "../org-error";
import { branchFacts, observeRuntime, type BranchFacts, type ProofFact, type RuntimeFacts } from "../project-services/observe";
import { onMergeNotes, startOnMergeTick, withOnMerge } from "../project-services/on-merge";
import { deployNotes } from "../project-services/deploy";
import { projectEngine } from "../project-services/routes";
import type { AskedBy } from "../asked-by";
import { landThroughQueue, mergeCodingWorktree, startOnboardSession, type StartedCoding } from "../project-overseer";
import { projectRootOf } from "../project-root";
import { realGit } from "../project-services/engine";
import { readWorktree } from "../project-worktrees";
import { gitRefsStamp } from "../worktrees";
import { conformStampsFile } from "../project-services/conform";
import { ONBOARD_PLAYBOOK_ID, onboardRefusalCached, onboardRunMode, onboardStart } from "./onboard";
import { branchReview, DEFAULT_PLAYBOOK_LABEL, memoryIn, playbookReviewOf, proposesOf, runLive } from "./playbook-review";
import { runtimeFeed, type FeedRow } from "./runtime-feed";
import { ALREADY_RUNNING, carryPathOf, verbsChatPathOfRun, verbsCurrentOf, type VerbsCurrent } from "./verbs-chat";
import { engineOf, engineOrThrow, listProjects, operatorEnvelopeOf, projectArchivedWhy, readProject, runtimeSid } from "./spaces";
import { fsWork, idlePeriod, noteTimerWork } from "../idle-readout";

/**
 * The host side of the software registry (§app/project-runtime): `runtime/<p>`, a host-local project-layer
 * statechart. Here: starting it for every project as its engine opens, the facts it is told
 * (`runtime/observed`, from the engine's read of main's HEAD, sent only when they changed), its effect
 * (`conform`), the page's read (the registry joined with the engine's live status and the feed),
 * the merge of a proposed run and the Project verbs playbook's start (`verbs/onboard` on the project).
 */

const SYSTEM = { by: "system" } as unknown as Envelope;
/** The playbook region's states while a run is live (its build watched, a new run refused). */
const LIVE_RUN = new Set(["running", "waiting", "proposed"]);
const OBSERVE_EVERY_MS = idlePeriod(5 * 60_000);
const SETTLE_MS = 500;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const ms = (iso: string | number | undefined | null): number | null => (typeof iso === "number" ? iso : iso ? Date.parse(iso) || null : null);
const iso = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? new Date(v).toISOString() : typeof v === "string" ? v : "");

// ---- the facts ------------------------------------------------------------------------------------------

/** A proof as the statechart keeps it: its time in ms (the standing rule takes the newest). */
function proofFact(p: ProofFact | null): Record<string, unknown> | null {
  if (!p) return null;
  return { hash: p.hash, suite: p.suite, pass: p.pass, at: ms(p.at), ...(p.failed ? { failed: p.failed } : {}), ...(p.memory ? { memory: p.memory } : {}) };
}

/** `runtime/observed`'s payload from the engine's read: lists, never path-keyed maps (keys are case-converted on the way in). */
export function observedPayload(f: RuntimeFacts): Record<string, unknown> {
  return {
    commit: f.commit,
    def: f.def,
    software: f.software.map((s) => ({ name: s.name, kind: s.kind, scope: s.scope, ports: s.ports, requires: s.requires, ...(s.isolation ? { isolation: s.isolation } : {}) })),
    data: f.data.map((r) => ({ name: r.name, kind: r.kind, sensitive: r.sensitive })),
    sources: { paths: f.sources.paths, files: f.sources.paths.map((path) => ({ path, sha: f.sources.files[path] ?? null })), fingerprint: f.sources.fingerprint },
    proof: proofFact(f.proof),
    suite: f.suite,
  };
}

export function branchPayload(b: BranchFacts): Record<string, unknown> {
  return { ref: b.ref, commit: b.commit, def: b.def, proof: proofFact(b.proof), deploy: b.deploy, release: b.release, pipeline: b.pipeline ?? null };
}

/** The payload last sent per project (only a change is sent). */
const sent = new Map<string, string>();

/** The registry's session of the project, when its engine is open and the session exists. */
function runtimeOf(projectId: string): { host: OrgHostApi; sid: string } | null {
  const engine = engineOf(projectId);
  if (!engine || !isOrgHostOpen(engine)) return null;
  const host = hostOf(engine);
  const sid = runtimeSid(projectId);
  return host.configuration(sid) ? { host, sid } : null;
}

/** The playbook's build, probed by git so its branch state reaches it (as the project page's read does). */
async function probePlaybookBuild(projectId: string, root: string, sessionId: string): Promise<string | null> {
  const row = readBuild(projectId, sessionId);
  if (!row) return null;
  const wt = await withWorktreePath(row, root);
  if (!wt) return null;
  const w = await readWorktree(wt.worktree, root);
  const engine = engineOf(projectId);
  if (engine) await probeBuild(projectId, `build/${projectId}/${sessionId}`, row, w).catch(() => {});
  return wt.worktree.branch;
}

const inflight = new Map<string, Promise<void>>();

/** Read main's facts (and the live playbook branch's) and tell the registry when they changed. */
export function observe(projectId: string): Promise<void> {
  const prev = inflight.get(projectId);
  if (prev) return prev;
  const p = (async () => {
    const at = runtimeOf(projectId);
    if (!at) return;
    const root = readProject(projectId, { icons: false }).root;
    if (!root) return;
    // What this read rests on, taken before it and kept once it succeeded: the tick reads the project again only once
    // that moved (a failed read is read again at the next pass).
    const stamp = tickStamp(root);
    tickSeen.delete(projectId);
    const payload = observedPayload(await observeRuntime(root));
    const d = obj(at.host.data(at.sid));
    const pb = obj(d.playbook);
    if (LIVE_RUN.has(str(d.playbookState)) && str(pb.sessionId)) {
      const branch = (await probePlaybookBuild(projectId, root, str(pb.sessionId))) || str(pb.branch);
      if (branch) payload.branchFacts = branchPayload(await branchFacts(root, branch));
    }
    const key = JSON.stringify(payload);
    if (sent.get(projectId) !== key) {
      await at.host.act(at.sid, "runtime/observed", payload, SYSTEM);
      sent.set(projectId, key);
    }
    if (stamp !== null) tickSeen.set(projectId, stamp);
  })()
    .catch((err) => console.warn(`[runtime] ${projectId}: not observed: ${err instanceof Error ? err.message : String(err)}`))
    .finally(() => inflight.delete(projectId));
  inflight.set(projectId, p);
  return p;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Observe soon (several changes in a row read once). */
function observeSoon(projectId: string): void {
  if (timers.has(projectId)) return;
  const t = setTimeout(() => {
    timers.delete(projectId);
    void observe(projectId);
  }, SETTLE_MS);
  t.unref?.();
  timers.set(projectId, t);
}

// ---- the engine's hooks ---------------------------------------------------------------------------------

/** Start the registry of every project the engine holds that has none yet (projects born before it), then read. */
async function startRegistries(host: OrgHostApi): Promise<void> {
  for (const s of host.sessions("project")) {
    const projectId = str(s.data.id);
    if (!projectId) continue;
    const sid = runtimeSid(projectId);
    try {
      if (!host.configuration(sid)) await host.start(sid, "runtime", { projectId, root: str(s.data.root) }, { by: "system" });
      sent.delete(projectId);
      observeSoon(projectId);
    } catch (err) {
      console.warn(`[runtime] ${projectId}: no registry: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

function conformResult(r: VerbResult, hash: string): Record<string, unknown> {
  const c = r.conform;
  if (!c) return { hash, pass: false, at: Date.now(), failed: { check: r.error?.step ?? "run", detail: r.error?.message ?? "Conformance did not run." } };
  const bad = c.checks.find((x) => !x.ok);
  return {
    hash: c.defHash || hash,
    suite: c.suiteVersion,
    pass: c.pass,
    at: Date.now(),
    ...(!c.pass ? { failed: { check: bad?.id ?? r.error?.step ?? "run", detail: bad?.detail ?? r.error?.message ?? "" } } : {}),
    ...(c.memory ? { memory: c.memory } : {}),
  };
}

function registerRuntimeEffects(host: OrgHostApi): void {
  // runtime: entering conforming: the full conformance on main.
  host.effects.register("conform", async (e: Effect) => {
    const projectId = str(host.data(e.sessionId)?.projectId);
    const root = readProject(projectId, { icons: false }).root;
    const r = await projectEngine().run("conform", { project: root }, { kind: "operator" });
    observeSoon(projectId);
    return conformResult(r, str(e.hash));
  });
}

/** Registry starts in flight (a test waits them out with settleRuntimeForTest). */
const starting = new Set<Promise<void>>();
function startRegistriesTracked(host: OrgHostApi): void {
  const p = startRegistries(host).finally(() => starting.delete(p));
  starting.add(p);
}

onOrgHostOpened((host) => {
  registerRuntimeEffects(host);
  queueMicrotask(() => startRegistriesTracked(host));
});

// A registry's own move or its playbook build's: read again (an unchanged read sends nothing).
onOrgChange((engine, change) => {
  if (!isOrgHostOpen(engine)) return;
  const host = hostOf(engine);
  const projects = new Set<string>();
  for (const sid of change.sessions) {
    if (sid.startsWith("project/")) {
      const id = str(host.data(sid)?.id);
      if (id && !host.configuration(runtimeSid(id))) startRegistriesTracked(host);
    } else if (sid.startsWith("runtime/") || sid.startsWith("build/")) {
      const pid = str(host.data(sid)?.projectId);
      if (!pid) continue;
      // Any other build may be the Setup chat's: its proposal (Needs you, the banner) is read again soon.
      if (sid.startsWith("build/") && obj(host.data(runtimeSid(pid))?.playbook).sid !== sid) {
        setupSoon(pid);
        continue;
      }
      // The standing Project verbs chat's run, ended: a turn starting in it (or its new commits) brings it back.
      if (sid.startsWith("build/")) void reattachVerbsRun(pid, sid);
      projects.add(pid);
    }
  }
  for (const pid of projects) observeSoon(pid);
});

const setupTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Read the project's Setup proposal again soon (several moves in a row read once). The project page's read of its
    builds calls it too: a Setup branch's head may move with the same git counts, which steps no build. */
export function setupSoon(projectId: string): void {
  if (setupTimers.has(projectId)) return;
  const t = setTimeout(() => {
    setupTimers.delete(projectId);
    void import("./setup-chat").then((m) => m.refreshSetupReview(projectId)).catch(() => undefined);
  }, SETTLE_MS);
  t.unref?.();
  setupTimers.set(projectId, t);
}

/** What a project's tick reading rests on, read without Git: its main checkout's HEAD and the branch it names, master,
    main and packed-refs (worktrees.ts gitRefsStamp), and the conformance stamps (its proof). null: nothing pins it. */
function tickStamp(root: string): string | null {
  const refs = root ? gitRefsStamp(root, ["refs/heads/master", "refs/heads/main"]) : null;
  if (refs === null) return null;
  try {
    const st = statSync(conformStampsFile(), { bigint: true });
    // Not stamp-memo's stampOf: no ctime here, so a chmod or a link-count change alone reads nothing again.
    return `${refs}\0${st.ino}:${st.size}:${st.mtimeNs}`;
  } catch {
    return `${refs}\0absent`;
  }
}
const tickSeen = new Map<string, string>();

/** A project the tick must read whatever its main's refs say: a playbook run is live (its build branch moves by itself)
    or a Setup chat is open (its proposal is read from its branch). */
async function tickAlways(projectId: string): Promise<boolean> {
  const at = runtimeOf(projectId);
  if (at && LIVE_RUN.has(str(obj(at.host.data(at.sid)).playbookState))) return true;
  return (await import("./setup-chat")).setupChatOpen(projectId);
}

/** One pass of the 5-minute tick (observe records what each read rested on): each project whose main moved (or that can't be stamped, or that tickAlways names) is
    observed and its Setup proposal read again; the others cost a few stats and no Git (idle CPU a8). The stamp is taken
    before the read, so a move during it is read on the next pass. How many projects were read. */
export async function runtimeTickPass(): Promise<number> {
  // The tick's file-system calls, as an upper bound (it awaits a project's observe when its stamps moved), over its projects.
  const done = fsWork();
  let projects = 0;
  try {
    return await tickPass(() => projects++);
  } finally {
    done("project tick", projects);
  }
}

async function tickPass(counted: () => void): Promise<number> {
  let n = 0;
  for (const p of listProjects({ icons: false })) {
    counted();
    const stamp = tickStamp(p.root);
    if (stamp !== null && tickSeen.get(p.id) === stamp && !(await tickAlways(p.id).catch(() => true))) continue;
    if (stamp === null) tickSeen.delete(p.id);
    if (tickSeen.size > 1000) tickSeen.delete(tickSeen.keys().next().value!);
    void observe(p.id);
    setupSoon(p.id);
    n++;
  }
  if (n) noteTimerWork("project runtime tick");
  return n;
}

let tick: ReturnType<typeof setInterval> | null = null;
/** Every 5 minutes, the facts of every project whose main moved (§app.project-services/on-merge's HEAD check too). */
export function startRuntimeTick(): void {
  if (tick) return;
  startOnMergeTick();
  tick = setInterval(() => void runtimeTickPass().catch(() => undefined), OBSERVE_EVERY_MS);
  tick.unref?.();
}

// ---- the page's read ------------------------------------------------------------------------------------

function proofView(v: unknown): RuntimeProof | null {
  const p = obj(v);
  if (!p.hash) return null;
  return {
    hash: str(p.hash),
    suite: Number(p.suite) || 0,
    pass: p.pass === true,
    at: iso(p.at),
    ...(p.failed ? { failed: { check: str(obj(p.failed).check), detail: str(obj(p.failed).detail) } } : {}),
    ...(p.memory ? { memory: p.memory as RuntimeProof["memory"] } : {}),
  };
}

/** The proof that counts for main's hash (the standing rule's: current suite, newest). */
function countingProof(d: Record<string, unknown>): RuntimeProof | null {
  const hash = str(obj(d.def).hash);
  const ok = (p: Record<string, unknown>) => p.hash === hash && p.suite === d.suite;
  const c = [obj(d.proof), obj(d.conformResult)].filter(ok).sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  return proofView(c.at(-1));
}

const labelOf = (i: InstanceSummary): string => i.branch || basename(i.checkout);

/** Each declared service with its live state per instance, and what still runs that left the definition. */
function joinLive(software: Record<string, unknown>[], instances: InstanceSummary[], proof: RuntimeProof | null): { services: RuntimeService[]; orphans: RuntimeOrphan[] } {
  const declared = new Set(software.map((s) => str(s.name)));
  const orphans: RuntimeOrphan[] = [];
  const live = new Map<string, RuntimeService["live"]>();
  const sharedSeen = new Set<string>();
  for (const inst of instances)
    for (const sv of inst.services as ServiceView[]) {
      if (!declared.has(sv.name) || /no longer in (the|any) definition/.test(sv.detail ?? "")) {
        orphans.push({ name: sv.name, instance: inst.instance, label: labelOf(inst), state: sv.state });
        continue;
      }
      if (sv.scope === "shared") {
        if (sharedSeen.has(sv.name)) continue;
        sharedSeen.add(sv.name);
      }
      const rows = live.get(sv.name) ?? [];
      rows.push({ instance: sv.scope === "shared" ? "shared" : inst.instance, label: sv.scope === "shared" ? "shared" : labelOf(inst), state: sv.state, ...(typeof sv.rssBytes === "number" ? { rssBytes: sv.rssBytes } : {}) });
      live.set(sv.name, rows);
    }
  const services = software.map((s): RuntimeService => {
    const name = str(s.name);
    const mem = memoryIn(proof, name);
    return {
      name,
      kind: (str(s.kind) || "process") as RuntimeService["kind"],
      scope: (str(s.scope) || "checkout") as RuntimeService["scope"],
      ports: Array.isArray(s.ports) ? (s.ports as { name: string; port: number }[]) : [],
      requires: Array.isArray(s.requires) ? (s.requires as string[]) : [],
      ...(s.isolation ? { isolation: s.isolation as RuntimeService["isolation"] } : {}),
      live: live.get(name) ?? [],
      ...(mem ? { memory: mem } : {}),
    };
  });
  return { services, orphans };
}

export { ALREADY_RUNNING } from "./verbs-chat";

/** `verbs`: the project's open Project verbs chat as peekVerbsChat read it (undefined: unread, the record as it is). */
function playbookView(host: OrgHostApi, d: Record<string, unknown>, verbs?: VerbsCurrent | null): RuntimePlaybook | null {
  const pb = obj(d.playbook);
  if (!pb.sessionId) return null;
  const bf = obj(pb.branchFacts);
  const bdef = obj(bf.def);
  const path = buildSessionPath(str(pb.sessionId));
  // A deploy-setup run proposes its deploy recipe, a release-setup run its release setup, each with a hash of its own.
  const proposes = proposesOf(pb.proposes);
  const deploy = proposes === "deploy" ? obj(bf.deploy) : proposes === "release" ? obj(bf.release) : proposes === "pipeline" ? obj(bf.pipeline) : null;
  const build = obj(host.data(str(pb.sid)));
  // A Project verbs chat carrying on this run's branch (Start Fresh with commits) is the session the run is read from.
  const carry = verbs === undefined ? verbsChatPathOfRun(str(pb.sessionId)) : carryPathOf(verbs, str(pb.sessionId));
  return {
    sessionId: str(pb.sessionId),
    playbookId: str(pb.playbookId) || "project-verbs",
    label: str(pb.label) || DEFAULT_PLAYBOOK_LABEL,
    proposes,
    ...(d.playbookState === "waiting" && typeof pb.questions === "number" && pb.questions > 0 ? { questions: pb.questions } : {}),
    ...(carry ? { path: carry } : path ? { path } : {}),
    ...(str(pb.title) ? { title: str(pb.title) } : str(host.data(str(pb.sid))?.title) ? { title: str(host.data(str(pb.sid))?.title) } : {}),
    ...(str(pb.why) ? { why: str(pb.why) } : {}),
    startedBy: pb.startedBy === "overseer" ? "overseer" : "operator",
    startedAt: iso(pb.at),
    ...(str(pb.result) ? { result: str(pb.result) } : {}),
    ...(str(pb.branch) ? { branch: str(pb.branch) } : {}),
    ...(str(build.target) ? { target: str(build.target) } : {}),
    ...(str(bf.commit) ? { commit: str(bf.commit) } : {}),
    ...(deploy
      ? deploy.hash
        ? { branchHash: str(deploy.hash) }
        : {}
      : bdef.state === "present"
        ? { branchHash: str(bdef.hash), branchProof: proofView(bf.proof) }
        : {}),
  };
}

/** A live run's strip (its session now) and, while proposed, what its branch proposes (§app.project-runtime/run-progress, /run-report). */
async function withRun(pb: RuntimePlaybook | null, state: string, root: string): Promise<RuntimePlaybook | null> {
  if (!pb || !LIVE_RUN.has(state)) return pb;
  const live = await runLive(pb.path);
  const review =
    state === "proposed" && pb.branch
      ? await branchReview(root, pb.branch, pb.branchProof ?? null, pb.proposes === "deploy", undefined, pb.proposes === "release", pb.proposes === "pipeline").catch(() => undefined)
      : undefined;
  return { ...pb, ...(live ? { live } : {}), ...(review ? { review } : {}) };
}

/**
 * An onboard build of the project whose run is still open, whatever the runtime's playbook region says: its turn
 * working, its turn ended on open alignment questions, or its branch holding commits not merged; never one merged,
 * removed, retired, not started or archived. The runtime can lose a run it still has (a turn's end heard twice, the
 * first without its questions, ends it as "no change"), and a second start would then hide this one's proposal. A
 * build that ended with no change but whose chat is still open (not archived, its worktree there, not merged) holds a
 * new start too (`ended: true`): its interview may be asking in plain chat, and only archiving it starts over. Pure.
 */
export function openOnboardRun(builds: readonly SessionInfo[], projectId: string, archived: (sessionId: string) => boolean): { sessionId: string; title: string; ended?: true } | null {
  const closed = ["merged", "tree-removed", "retired", "not-started"];
  for (const b of builds) {
    const d = b.data;
    if (!b.running || d.kind !== "onboard" || d.projectId !== projectId) continue;
    if (b.configuration.some((c) => closed.includes(c)) || archived(str(d.sessionId))) continue;
    const live = d.turn === "working" || (typeof d.questions === "number" && d.questions > 0) || b.configuration.includes("unmerged") || b.configuration.includes("new-since-merge");
    return { sessionId: str(d.sessionId), title: str(d.title) || str(d.sessionId), ...(live ? {} : { ended: true as const }) };
  }
  return null;
}

/** Why Set Up with a Chat / Change Setup… can't start or open the project's Project verbs chat, or undefined: the
    start's own refusals (archived, the folder elsewhere or missing, no Git, the playbook missing, no model), read
    before any press from the same rule (onboard.ts onboardRefusal) so the line and a press say the same sentence. */
export async function onboardWhyOf(projectId: string, verbs?: VerbsCurrent | null): Promise<string | undefined> {
  const archived = projectArchivedWhy(projectId);
  if (archived) return archived;
  // An open chat is opened by the press, whatever a new start would need (verbs-chat.ts openVerbsChat).
  if (verbs === undefined ? await peekVerbsChat(projectId) : verbs) return undefined;
  return (await onboardRefusalCached(projectId)) ?? undefined;
}

/** The project's open Project verbs chat, as a press finds it, read without writing its record (verbs-chat.ts
    peekCurrentChat); undefined before the routes exist or when it can't be read. */
async function peekVerbsChat(projectId: string): Promise<VerbsCurrent | null | undefined> {
  try {
    const [{ verbsDeps }, { peekCurrentChat }] = await Promise.all([import("./runtime-routes"), import("./verbs-chat")]);
    return await peekCurrentChat(projectId, verbsDeps());
  } catch {
    return undefined;
  }
}

/** Who the next turn of a project's Project verbs chat is from (an overseer's start delivered to it), by project. */
const expected = new Map<string, { run: string; startedBy: "operator" | "overseer"; why?: string }>();

/** An overseer's start was delivered to the open chat: its turn, once it starts, is the run again with its why. */
export function expectVerbsTurn(projectId: string, run: string, by: { startedBy: "operator" | "overseer"; why?: string }): void {
  expected.set(projectId, { run, ...by });
}

const reattaching = new Set<string>();

/**
 * The standing Project verbs chat's run ended (no change, or its branch merged) and the chat goes on
 * (§app.project-runtime/onboard): a turn starting in it, or new commits on its branch, bring the registry's playbook
 * region back to that run (`playbook/started` again for the same build; the engine's link/moved at once reads where
 * the build is). Never while its branch is still merged into the target, which would end the run again at once: then
 * its new commits bring it back. Only the project's current chat's run, and only when the region is idle.
 */
export async function reattachVerbsRun(projectId: string, buildSid: string): Promise<boolean> {
  const at = runtimeOf(projectId);
  if (!at || reattaching.has(projectId)) return false;
  const d = obj(at.host.data(at.sid));
  const pb = obj(d.playbook);
  if (str(d.playbookState) !== "idle" || str(pb.sid) !== buildSid || !["no-change", "merged"].includes(str(pb.result))) return false;
  const cur = verbsCurrentOf(projectId);
  if (!cur || cur.run !== str(pb.sessionId)) return false;
  const b = obj(at.host.data(buildSid));
  const branch = str(b.branchState);
  if (branch === "merged" || !(b.turn === "working" || branch === "unmerged" || branch === "new-since-merge")) return false;
  const by: { startedBy: "operator" | "overseer"; why?: string } = expected.get(projectId)?.run === cur.run ? expected.get(projectId)! : { startedBy: "operator" };
  expected.delete(projectId);
  reattaching.add(projectId);
  try {
    const payload = {
      sid: buildSid,
      sessionId: str(pb.sessionId),
      startedBy: by.startedBy,
      playbookId: str(pb.playbookId) || ONBOARD_PLAYBOOK_ID,
      label: str(pb.label) || DEFAULT_PLAYBOOK_LABEL,
      proposes: proposesOf(pb.proposes),
      ...(str(pb.title) ? { title: str(pb.title) } : {}),
      ...(by.why ? { why: by.why } : {}),
    };
    return (await at.host.act(at.sid, "playbook/started", payload, SYSTEM)).taken;
  } catch (err) {
    console.warn(`[runtime] ${projectId}: the Project verbs run was not followed again: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  } finally {
    reattaching.delete(projectId);
  }
}

/** The live title of a running playbook (the "already running" refusal), or null. */
function liveRun(host: OrgHostApi, d: Record<string, unknown>): string | null {
  if (!LIVE_RUN.has(str(d.playbookState))) return null;
  const pb = obj(d.playbook);
  return str(pb.title) || str(host.data(str(pb.sid))?.title) || str(pb.sessionId);
}

/** The registry as the page reads it (after a fresh read of main). */
export async function readRuntime(projectId: string, opts: { observe?: boolean } = {}): Promise<ProjectRuntimeView> {
  engineOrThrow(projectId);
  if (opts.observe !== false) {
    // A read already in flight may have looked before the change this caller expects to see: let it
    // finish, then join or start one that began after this call.
    await inflight.get(projectId);
    await observe(projectId);
  }
  const at = runtimeOf(projectId);
  if (!at) throw new OrgError("This project's software registry is not open on this host.", 409);
  const d = obj(at.host.data(at.sid));
  const cfg = at.host.configuration(at.sid) ?? [];
  const root = readProject(projectId).root;
  let instances: InstanceSummary[] = [];
  try {
    instances = (await projectEngine().run("status", { project: root }, { kind: "operator" })).instances ?? [];
  } catch {}
  const proof = countingProof(d);
  const { services, orphans } = joinLive(Array.isArray(d.software) ? (d.software as Record<string, unknown>[]) : [], instances, proof);
  const def = obj(d.def);
  const reg = obj(d.registered);
  // Why the button can't start or open the Project verbs chat, read before any press from the start's own refusals.
  // Read only (the page polls this): the record is brought in line by the presses and the chat's own read.
  const verbs = await peekVerbsChat(projectId);
  const onboardWhy = await onboardWhyOf(projectId, verbs ?? null);
  const rows = at.host.log.rows({ session: at.sid }) as unknown as FeedRow[];
  return {
    projectId,
    standing: ((["unregistered", "conforming", "registered", "stale", "failed"] as const).find((s) => cfg.includes(s)) ?? "unregistered") as RuntimeStanding,
    playbookState: LIVE_RUN.has(str(d.playbookState)) ? (d.playbookState as RuntimePlaybookState) : "idle",
    def: def.state ? { state: def.state as "absent" | "invalid" | "present", ...(def.hash ? { hash: str(def.hash) } : {}), ...(def.error ? { error: str(def.error) } : {}) } : null,
    commit: str(d.commit) || null,
    suite: typeof d.suite === "number" ? d.suite : null,
    services,
    orphans,
    data: (Array.isArray(d.data) ? (d.data as Record<string, unknown>[]) : []).map((r) => ({ name: str(r.name), kind: r.kind === "hook" ? ("hook" as const) : ("dir" as const), sensitive: r.sensitive === true })),
    sources: Array.isArray(obj(d.sources).paths) ? (obj(d.sources).paths as string[]) : [],
    drift: cfg.includes("stale") && Array.isArray(obj(d.drift).paths) ? (obj(d.drift).paths as string[]) : null,
    proof,
    registered: reg.hash ? { hash: str(reg.hash), suite: Number(reg.suite) || 0, commit: str(reg.commit) || null, at: iso(reg.at) } : null,
    playbook: await withRun(playbookView(at.host, d, verbs), String(d.playbookState), root),
    can: {
      onboard: !onboardWhy,
      ...(onboardWhy ? { onboardWhy } : {}),
    },
    feed: withOnMerge(runtimeFeed(rows), [...onMergeNotes(root), ...deployNotes(root)]),
  };
}

// ---- the operator's acts --------------------------------------------------------------------------------

/** A refusal of a registry act, with its own status. */
export class RuntimeRefusal extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

export const NO_RUN_PROPOSED = "No playbook run is proposed.";
const CHANGED_SINCE = "The definition changed since it was shown: look again.";
const DEPLOY_CHANGED_SINCE = "The deploy recipe changed since it was shown: look again.";
const RELEASE_CHANGED_SINCE = "The release setup changed since it was shown: look again.";
const PIPELINE_CHANGED_SINCE = "The proposed setup changed since it was shown: look again.";
const BRANCH_MOVED = "The branch has a newer commit than the one shown: look again.";

/** What Merge Branch answers: the registry, read again; on a refused merge, `refused` says why. */
export interface MergeRunOutcome {
  view: ProjectRuntimeView;
  merged: boolean;
  /** The project's merge queue is set up: the branch was approved at its head there (Land), not merged. */
  queued?: true;
  refused?: string;
}

/**
 * Merge Branch on a proposed run (§app.project-runtime/merge): refused when `hash` is no longer the one its branch
 * proposes, then Merge Branch on its session with every refusal of its own.
 */
export async function mergeRun(projectId: string, hash: string, commit?: string): Promise<MergeRunOutcome> {
  await readRuntime(projectId);
  const review = playbookReviewOf(projectId);
  // The Setup chat's proposal merges only through its own route (the user's click): never here.
  if (!review || review.setup) throw new RuntimeRefusal(NO_RUN_PROPOSED, 409);
  // Never main's hash by mistake: only the one the branch proposes now.
  if (!review.hash || review.hash !== hash) throw new RuntimeRefusal(review.proposes === "deploy" ? DEPLOY_CHANGED_SINCE : review.proposes === "release" ? RELEASE_CHANGED_SINCE : review.proposes === "pipeline" ? PIPELINE_CHANGED_SINCE : CHANGED_SINCE, 409);
  // A setup branch merges (or lands) only once a trial of its exact head passed (§app.project-setup/land-gate): the
  // head the merge takes now, which must be the one shown.
  const root = readProject(projectId).root;
  const head = (await realGit(["rev-parse", "--verify", "--quiet", `refs/heads/${review.branch}^{commit}`], root)).stdout.trim();
  if (head && (commit ?? review.commit) && head !== (commit ?? review.commit)) throw new RuntimeRefusal(BRANCH_MOVED, 409);
  const wire = await import("../merge-queue/wire");
  const untried = await wire.setupUntriedAt(root, head);
  // Can't tell: refused. Served: Land runs the dry run first; unserved: Merge Branch needs a passing one.
  if (untried === wire.TRIAL_UNREADABLE || untried === (await import("../merge-queue/setup-branch")).SETUP_UNREADABLE) throw new RuntimeRefusal(untried, 409);
  try {
    // Once the project's merge queue is set up, Merge Branch is Land: approved at the branch head in the queue.
    // It pins the tip the proposal was read at (the screen's, else the review's), never a later one.
    if (await landThroughQueue(projectId, readProject(projectId).root, review.sessionId, commit ?? review.commit)) return { view: await readRuntime(projectId), merged: false, queued: true };
    if (untried) throw new RuntimeRefusal(untried, 409);
    await mergeCodingWorktree(projectId, review.sessionId);
  } catch (err) {
    if (!(err instanceof OrgError)) throw err;
    return { view: await readRuntime(projectId), merged: false, refused: err.message };
  }
  return { view: await readRuntime(projectId), merged: true };
}

/** What starting the playbook needs stamped on `verbs/onboard`: the host's refusal (its own, else a live run) and the standing. */
export async function onboardStamp(projectId: string, input: OnboardInput) {
  const start = await onboardStart(projectId, input);
  const at = runtimeOf(projectId);
  const d = at ? obj(at.host.data(at.sid)) : {};
  const engine = engineOf(projectId);
  const builds = engine && isOrgHostOpen(engine) ? hostOf(engine).sessions("build") : [];
  const open = openOnboardRun(builds, projectId, isArchived);
  const running = (at ? liveRun(at.host, d) : null) ?? (open && !open.ended ? open.title : null);
  const standing = at ? ((["unregistered", "conforming", "registered", "stale", "failed"] as const).find((s) => (at.host.configuration(at.sid) ?? []).includes(s)) ?? null) : null;
  // A run that ended with no change, its chat still open, holds nothing: the start goes to that chat (verbs-chat.ts).
  const invalid = start.invalid || (running ? ALREADY_RUNNING(running) : "");
  // The verb playbook the run is keyed by (§app.project-runtime/verb-playbooks).
  const who = { playbookId: start.playbookId, label: start.label, proposes: start.proposes };
  return { start, extra: { ...who, ...(input.why?.trim() ? { why: input.why.trim() } : {}), ...(invalid ? { invalid, invalidStatus: 409 } : {}), ...(standing ? { runtimeStanding: standing } : {}) } };
}

export interface OnboardInput {
  why?: string;
  model?: string;
  thinking?: string;
  /** A verb playbook's id (default project-verbs). */
  playbook?: string;
  /** The host's context after the playbook's turn (the Setup chat's, server/projects/setup-chat.ts). */
  context?: string;
  title?: string;
}

/**
 * Run the Project verbs playbook on the project (`verbs/onboard`, §app.project-runtime/onboard): a coding session
 * of kind onboard in its own worktree, whose first prompt is the playbook's turn. `envelope`: the overseer's act
 * (its level and limits); else the operator's.
 */
export async function startOnboard(projectId: string, input: OnboardInput, envelope?: Envelope, asked?: AskedBy): Promise<StartedCoding> {
  const { start, extra } = await onboardStamp(projectId, input);
  // The Setup chat runs normal + align only, never the host's other minor modes (spec would set it to spec the project).
  const mode = onboardRunMode(start.playbookId);
  return startOnboardSession(projectId, { prompt: start.prompt, title: start.title, model: start.model, thinking: start.thinking, envelope: envelope ?? operatorEnvelopeOf(projectId), extra, ...(mode ? { mode } : {}), ...(asked ? { asked } : {}) });
}

/** The registered project whose root holds `path` (the global Overseer names a project by a path in it), or a 404. */
export async function projectByPath(path: string): Promise<string> {
  if (!path) throw new OrgError("Name the project (project: an absolute path inside it).", 400);
  const root = (await projectRootOf(path)) ?? path;
  const hit = listProjects({ icons: false }).find((p) => p.root === root);
  if (!hit) throw new OrgError(`${root} is not a registered project: the playbook runs only on a project.`, 404);
  return hit.id;
}

const STANDING_WORDS: Record<RuntimeStanding, string> = {
  unregistered: "Unregistered: main declares no software yet (.sova/project.json is missing).",
  conforming: "Checking: conformance is running on main.",
  registered: "Registered and current.",
  stale: "Out of date: the stack changed since the software was registered.",
  failed: "Failed.",
};

/** sova_project's Software block: the standing in words, each service, proof, drift and the playbook's run. */
export function softwareLines(v: ProjectRuntimeView): string[] {
  const h = (x: string) => x.replace(/^sha256:/, "").slice(0, 12);
  const out = [`Standing: ${STANDING_WORDS[v.standing]}`];
  if (v.standing === "failed")
    out.push(v.def?.state === "invalid" ? `The definition on main is invalid: ${v.def.error ?? ""}` : `Conformance failed at ${v.proof?.failed?.check ?? "run"}: ${v.proof?.failed?.detail ?? ""}`);
  if (v.drift?.length) out.push(`Changed since registration: ${v.drift.join(", ")}`);
  for (const s of v.services) out.push(`- ${s.name} · ${s.kind} · ${s.scope}${s.isolation ? ` · ${s.isolation.method}` : ""}${s.live.length ? ` (running: ${s.live.map((l) => `${l.label} ${l.state}`).join(", ")})` : ""}`);
  for (const o of v.orphans) out.push(`- ${o.name}: still running in ${o.label} but no longer declared`);
  if (v.proof) out.push(`Proven: ${v.proof.pass ? "passed" : "failed"} at ${h(v.proof.hash)} (suite v${v.proof.suite}), ${v.proof.at}.`);
  if (v.playbook)
    out.push(
      `${v.playbook.label} playbook: ${v.playbookState === "idle" ? `last run ${v.playbook.result ?? "ended"}` : v.playbookState === "proposed" ? `proposes ${v.playbook.proposes === "deploy" ? "a deploy recipe" : v.playbook.proposes === "release" ? "a release setup" : v.playbook.proposes === "pipeline" ? "the project's setup" : "a definition"} on ${v.playbook.branch ?? "its branch"} (the operator merges it)` : v.playbookState === "waiting" ? "waits on the operator's answers to its open questions" : "running"} (session ${v.playbook.sessionId}, started by ${v.playbook.startedBy}).`,
    );
  if (["unregistered", "stale", "failed"].includes(v.standing) && v.playbookState === "idle") out.push("At L3 you may start the playbook once: sova_project_verbs onboard {why}. Never merge.");
  return out;
}

/** sova_project_verbs onboard's answer, as the model reads it. */
export function onboardAnswer(made: StartedCoding): { text: string; details: Record<string, unknown> } {
  if (made.held) return { text: `Held: the Project verbs playbook waits until ${new Date(made.held.until).toISOString()} so the operator can cancel it; it goes ahead then unless cancelled.`, details: { held: made.held.id } };
  const where = made.worktree ? ` on the branch ${made.worktree.branch}` : "";
  return {
    text: `Started the Project verbs playbook (coding session ${made.sessionId})${where}. It proposes a definition on its branch; the operator merges it.${made.notPrompted ? ` ${made.notPrompted}` : ""}`,
    details: { onboard: { sessionId: made.sessionId, ...(made.worktree ? { branch: made.worktree.branch } : {}) } },
  };
}

/** Tests: forget what was sent. */
export function resetRuntimeForTest(): void {
  sent.clear();
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  for (const t of setupTimers.values()) clearTimeout(t);
  setupTimers.clear();
}

/** Tests: run every Setup read a settle timer holds now, and wait for them. */
export async function settleSetupForTest(): Promise<void> {
  const due = [...setupTimers.keys()];
  for (const pid of due) {
    clearTimeout(setupTimers.get(pid));
    setupTimers.delete(pid);
  }
  const m = await import("./setup-chat");
  await Promise.all(due.map((pid) => m.refreshSetupReview(pid)));
}

/**
 * Tests: do now what the registries would do later, and wait until none has work left: every registry
 * start in flight, every read a settle timer holds (run at once, not after SETTLE_MS) and every read
 * in flight, again until quiet. A test that hashes the state root calls this first, so no write from a
 * project made in its set-up lands after the hash.
 */
export async function settleRuntimeForTest(): Promise<void> {
  await Promise.resolve(); // a host opened just now queues its registry start as a microtask
  while (starting.size || timers.size || inflight.size) {
    await Promise.allSettled([...starting]);
    const due = [...timers.keys()];
    for (const pid of due) {
      clearTimeout(timers.get(pid));
      timers.delete(pid);
    }
    await Promise.allSettled([...due.map((pid) => observe(pid)), ...inflight.values()]);
  }
}
