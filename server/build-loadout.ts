import { randomUUID } from "node:crypto";
import { createNewChatFile } from "./chat-homes/place";
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { NewSessionFile } from "./harness/pi/state";
import { WORKTREES } from "./harness/state-kinds";
import { readAlignScan } from "./align-state";
import { acquireChatHandle, isSessionBusy, onAgentSettled, setOpeningChoice } from "./chat-handle";
import { noteBuildMerged } from "./build-merged";
import { OrgError } from "./org-error";
import { workingSubagents } from "./live";
import { hostOf, isOrgHostOpen, onOrgChange, onOrgHostOpened, openEngineIds, type Effect, type OrgHostApi } from "./org-engine";
import type { Envelope } from "./org-envelope";
import { canonicalPath } from "./paths";
import { carryOnCut } from "./draft-carry";
import { jobKept, jobOfBuild, jobSeed } from "./chat-job";
import { projectOf, projectOverseerPaths, readPoState } from "./project-overseer-store";
import { buildSid, engineOf, projectHost } from "./projects/spaces";
import type { CodingModeSwitch, ProjectCodingMode } from "../shared/project-overseer";
import { cutWorktree, gitRootOf, holdsNothing, mayRemove, mergeBack, readWorktree, removeWorktree, worktreePathOf, type GitRoot, type WorktreeReading, type WorktreeRecord } from "./project-worktrees";
import { folderTrail, type Look, notLanded, sessionUnlanded, MISSING_AND_LOST, type Trail, type Unlanded, UNREAD, usedBy } from "./session-unlanded";
import { commonDirOfTree, repoRefsToken } from "./worktrees";
import { teardownCopyOf } from "./project-services/checkout-teardown";
import { mainMoved } from "./project-services/on-merge";
import { runGit } from "../pi-config/extensions/worktrees/git.ts";
import type { TrackedWorktree, WorktreesActive } from "../pi-config/extensions/worktrees/state.ts";
import { readBranch } from "./harness/pi/reader";
import { markSeen } from "./seen";
import { cleanSessionTitle, readSessionTitles } from "./session-titles";
import { getSessionSummary, indexedSessionPaths } from "./sessions-index";
import { validateNewSessionCwd } from "./targets";
import { addWebSession } from "./web-sessions";
import { worktreesOf } from "./worktrees-state";
import { forgetBuildWorktrees, rememberBuildWorktree, rememberedBuildWorktree } from "./build-worktree-paths";
import { markOwned } from "./write-guard";
import { asksToConfirmBrief, PLAYBOOK_RUN_KINDS } from "./project-coding-mode";

/**
 * A project's coding sessions (builds) on the build statechart (`build/<p>/<sid>`, design §3.8;
 * §app.project-overseer/coding-worktrees, /new-coding-session): the statechart owns each one's setup, turn,
 * worktree, branch and merge; this module runs its effects (the worktree and session file, the mode,
 * the first prompt, a prompt, Merge Branch, Remove Worktree), gives it the runtime's and git's facts,
 * and reads its rows back in the shape the pages and routes use. Nothing here is written to a file
 * of its own: the session file and worktree folder are this host's, found by id and by branch.
 */

export { buildSid };

export type BuildKind = "coding" | "operator-coding";

/** A build as the pages read it: the statechart's data, with this host's session file. */
export interface BuildRow {
  sessionId: string;
  kind: BuildKind;
  createdAt: string;
  /** The session file on this host, when it is here. */
  path?: string;
  /** Its worktree (`path` resolved on this host by `withWorktreePath`). */
  worktree?: Omit<WorktreeRecord, "path"> & { path?: string };
  /** The operator's Merge Branch, as recorded (a merge git can't show any more). */
  merged?: { at: string; commit: string };
  /** When Remove Worktree removed it. */
  removed?: string;
  /** Remove Worktree deleted the branch too, which it does only for one wholly in its target (`landedAsRecorded`). */
  branchDeleted?: boolean;
  /** Why it runs in the root itself (a tail: "it isn't a Git repository."). */
  inRoot?: string;
  /** Started with `worktree: "later"` and no worktree adopted yet: it runs in the project root until its session makes one. */
  later?: true;
  /** When its worktree was adopted (a `later` build's, made by its session's own `worktree` tool): its path is that tool's. */
  adoptedAt?: string;
  /** Its title when it started (the one given, else the prompt's first line). */
  title?: string;
  /** An `operator-coding` build the global Overseer started for the operator (§app.overseer/org-attribution). */
  via?: "overseer";
  /** The Project verbs playbook's run (statechart kind `onboard`, §app.project-runtime/onboard), with who started it. */
  onboard?: { startedBy: "overseer" | "operator" };
  gap?: string;
  item?: string;
  decisions?: string[];
  /** An Overseer started it with no \`already_agreed\`: its first prompt asks the operator to confirm the brief
      (§app.project-overseer/confirm-brief), so its alignment questions are the operator's alone. */
  confirmBrief?: true;
  /** The runtime's facts as the statechart last heard them. */
  turn: "idle" | "working" | "failed";
  workers: number;
  /** Setup: not started (the sentence), its mode not set, its first prompt refused. */
  notStarted?: string;
  modeNotSet?: boolean;
  promptError?: string;
  configuration: string[];
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isoOf = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? new Date(v).toISOString() : typeof v === "string" ? v : "");

/** Session files made here since the index last looked (the index finds them later). */
const fresh = new Map<string, string>();

/** Tests: builds started at a state (org-test-fixtures.seedBuild), whose effects touch no git and no file. */
interface Seeded {
  worktreePath?: string;
  made: Record<string, unknown>;
  merge?: Record<string, unknown>;
  remove?: Record<string, unknown>;
}
const seeded = new Map<string, Seeded>();
export function seedBuildEffectsForTest(sessionId: string, s: Seeded & { path?: string }): void {
  seeded.set(sessionId, s);
  if (s.path) fresh.set(sessionId, s.path);
}

/** Who started a build: a Project verbs run by who really did (its statechart's kind is neither of the two), else
    `coding` the project's overseer and `operator-coding` the operator. The project page and the session list read this one rule. */
export const buildStartedBy = (r: Pick<BuildRow, "kind" | "onboard">): "overseer" | "operator" =>
  r.onboard ? r.onboard.startedBy : r.kind === "coding" ? "overseer" : "operator";

/** A build's session file on this host, or null (another host's, or gone). */
export function buildSessionPath(sessionId: string): string | null {
  const p = indexedSessionPaths().get(sessionId) ?? fresh.get(sessionId);
  return p && existsSync(p) ? p : null;
}

/** What the record says of a build whose branch is gone (never of one git can't read, which may hold new commits): a recorded merge, or a branch Remove
    Worktree deleted as wholly in its target. Not one git last read with no commits of its own (the statechart's branch
    state, kept as it was once the branch is gone): that one was removed, and nothing of it landed. */
export const landedAsRecorded = (r: Pick<StatechartBuildRow, "merged" | "branchDeleted" | "configuration">): boolean =>
  !!r.merged || (!!r.branchDeleted && !r.configuration.includes("no-commits"));

/** Its title: the one given, else the prompt's first line; none with neither (New Coding Session). */
const titleOf = (d: Record<string, unknown>): string => str(d.title) || (str(d.prompt) ? cleanSessionTitle((str(d.prompt).split("\n")[0] ?? "").slice(0, 80)) ?? "" : "");

/** A build as the statechart alone says it: what a row reads without looking for its session file. */
export type StatechartBuildRow = Omit<BuildRow, "path">;

function rowOf(configuration: string[], d: Record<string, unknown>): BuildRow {
  const path = buildSessionPath(str(d.sessionId));
  return rowFrom(configuration, d, path ? { path } : {});
}

function rowFrom<Located extends Pick<BuildRow, "path">>(configuration: string[], d: Record<string, unknown>, located: Located): StatechartBuildRow & Located {
  const sessionId = str(d.sessionId);
  const merged = isObj(d.merged) && typeof d.merged.commit === "string" ? { at: isoOf(d.merged.at), commit: d.merged.commit } : undefined;
  return {
    sessionId,
    kind: d.kind === "operator-coding" ? "operator-coding" : "coding",
    createdAt: isoOf(d.createdAt),
    ...located,
    ...(typeof d.branch === "string" && d.branch ? { worktree: { branch: d.branch, base: str(d.base), target: str(d.target), ...(seeded.get(sessionId)?.worktreePath ? { path: seeded.get(sessionId)!.worktreePath } : {}) } } : {}),
    ...(merged ? { merged } : {}),
    ...(d.removedAt != null ? { removed: isoOf(d.removedAt) } : {}),
    ...(d.branchDeleted === true ? { branchDeleted: true } : {}),
    ...(typeof d.inRoot === "string" && d.inRoot ? { inRoot: d.inRoot } : {}),
    ...(d.later === true && !(typeof d.branch === "string" && d.branch) ? { later: true as const } : {}),
    ...(d.adoptedAt != null ? { adoptedAt: isoOf(d.adoptedAt) } : {}),
    ...(titleOf(d) ? { title: titleOf(d) } : {}),
    ...(d.via === "overseer" ? { via: "overseer" as const } : {}),
    ...(d.kind === "onboard" ? { onboard: { startedBy: d.startedBy === "overseer" ? ("overseer" as const) : ("operator" as const) } } : {}),
    ...(typeof d.gap === "string" && d.gap ? { gap: d.gap } : {}),
    ...(typeof d.item === "string" && d.item ? { item: d.item } : {}),
    ...(Array.isArray(d.decisions) && d.decisions.length ? { decisions: d.decisions as string[] } : {}),
    ...(asksToConfirmBrief(d.prompt) ? { confirmBrief: true as const } : {}),
    turn: d.turn === "working" || d.turn === "failed" ? d.turn : "idle",
    workers: typeof d.workers === "number" ? d.workers : 0,
    ...(typeof d.notStarted === "string" && d.notStarted ? { notStarted: d.notStarted } : {}),
    ...(d.modeNotSet != null && d.modeNotSet !== false ? { modeNotSet: true } : {}),
    ...(typeof d.promptError === "string" && d.promptError ? { promptError: d.promptError } : {}),
    configuration,
  };
}

/** The project's builds, oldest first; a build whose worktree could not be made is none (nothing started). */
export function readBuilds(projectId: string): BuildRow[] {
  if (!engineOf(projectId)) return [];
  return projectHost(projectId)
    .sessions("build")
    .filter((s) => s.data.projectId === projectId && !s.configuration.includes("not-started") && s.running)
    .map((s) => rowOf(s.configuration, s.data))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Every build an engine holds, with its project. No session file: a listing reads this per pass, and
    finding each row's file would walk the whole index for an answer no reader of these rows wants. */
export type EngineBuildsReader = (engine: string) => (StatechartBuildRow & { projectId: string })[];

/** `readEngineBuilds` for one listing pass: its project and org lookups share one reading of each
    engine, gone with the pass: nothing is kept for the next one, so a step is never read late. */
export function engineBuildsReader(): EngineBuildsReader {
  const read = new Map<string, (StatechartBuildRow & { projectId: string })[]>();
  return (engine) => {
    let rows = read.get(engine);
    if (!rows) read.set(engine, (rows = readEngineBuilds(engine)));
    return rows;
  };
}

export function readEngineBuilds(engine: string): (StatechartBuildRow & { projectId: string })[] {
  if (!isOrgHostOpen(engine)) return [];
  return hostOf(engine)
    .sessions("build")
    .filter((s) => !s.configuration.includes("not-started") && s.running)
    .map((s) => ({ ...rowFrom(s.configuration, s.data, {}), projectId: str(s.data.projectId) }));
}

/** One build of the project, or null. */
export function readBuild(projectId: string, sessionId: string): BuildRow | null {
  if (!engineOf(projectId)) return null;
  const host = projectHost(projectId);
  const sid = buildSid(projectId, sessionId);
  const d = host.data(sid);
  return d ? rowOf(host.configuration(sid) ?? [], d) : null;
}

/** Its worktree folder on this host: beside the repository's top, named after its branch (as cutWorktree made it); an
    adopted one's is where its session's `worktree` tool made it, as that tool recorded it. `top`: the repository's top
    level when the caller has read it already (one read for a whole list), else read here. */
export async function withWorktreePath<Row extends StatechartBuildRow>(row: Row, root: string, top?: string): Promise<(Row & { worktree: WorktreeRecord }) | null> {
  if (!row.worktree) return null;
  if (row.worktree.path) return row as Row & { worktree: WorktreeRecord };
  if (row.adoptedAt) {
    // Read from its conversation once, then remembered on this host (build-worktree-paths.ts).
    // A remembered folder that is gone is looked up again (its session may have made it again elsewhere), unless
    // Remove Worktree removed it: a finished build's conversation is never read for it.
    const kept = rememberedBuildWorktree(row.sessionId, row.worktree.branch);
    if (kept && (row.removed || existsSync(kept))) return { ...row, worktree: { ...row.worktree, path: kept } };
    const own = await ownTreeOf(row.sessionId, row.worktree.branch);
    if (!own && kept) return { ...row, worktree: { ...row.worktree, path: kept } };
    if (own) {
      rememberBuildWorktree(row.sessionId, row.worktree.branch, own.path);
      return { ...row, worktree: { ...row.worktree, path: own.path } };
    }
  }
  if (top === undefined) {
    const repo = await gitRootOf(root);
    top = "reason" in repo ? root : repo.top;
  }
  return { ...row, worktree: { ...row.worktree, path: worktreePathOf(top, row.worktree.branch) } };
}

/** At server start, once every engine that may hold a build is open (`engines`: each registered project's and
    org's): the remembered worktrees of builds no engine holds any more (their project gone) are forgotten, so
    build-worktrees.json never only grows. Nothing is forgotten unless the list of engines is known whole (`whole`:
    the projects list and the org index each read cleanly, or are absent) and every one of them opened: a build of an
    engine that is damaged, unlisted or didn't open is unknown, never gone; so is one in an engine that reports a
    problem (a snapshot that didn't load is not listed). */
export function pruneBuildWorktrees(engines: readonly string[], whole: boolean): string[] {
  if (!whole || engines.some((e) => !isOrgHostOpen(e))) return [];
  if (openEngineIds().some((e) => hostOf(e).problems().length > 0)) return [];
  const held = new Set<string>();
  for (const engine of openEngineIds()) for (const s of hostOf(engine).sessions("build")) held.add(str(s.data.sessionId));
  return forgetBuildWorktrees((id) => held.has(id));
}

// ---- starting one ------------------------------------------------------------------------------------

/** A fresh session id for a build the host starts (the statechart's own drive names its own). */
export const newBuildSessionId = (): string => randomUUID();

const waiters = new Set<{ engine: string; sid: string; done: () => void }>();

const setupEnded = (host: Pick<OrgHostApi, "configuration">, sid: string): boolean => {
  const c = host.configuration(sid);
  return !c || c.includes("ready") || c.includes("not-started");
};

onOrgChange((engine, change) => {
  for (const w of waiters) {
    if (w.engine !== engine || !change.sessions.includes(w.sid)) continue;
    if (setupEnded(hostOf(engine), w.sid)) {
      waiters.delete(w);
      w.done();
    }
  }
});

/** Until the build's setup has ended (ready, or not started): its worktree, session file, mode and first prompt. */
export function buildSetupEnded(projectId: string, sid: string, ms = 120_000): Promise<void> {
  const engine = engineOf(projectId);
  if (!engine || setupEnded(hostOf(engine), sid)) return Promise.resolve();
  return new Promise((done, fail) => {
    const w = {
      engine,
      sid,
      done: () => {
        clearTimeout(t);
        done();
      },
    };
    const t = setTimeout(() => {
      waiters.delete(w);
      fail(new Error("The coding session's setup did not finish."));
    }, ms);
    t.unref?.();
    waiters.add(w);
  });
}

/** A web session's file with a given id, in `cwd`, as POST /api/sessions writes one (its cwd checked the same way).
    `seed`: the state records it starts with, written with the file, so the first runtime to open it reads them. */
async function makeSessionFile(cwd: string, sessionId: string, seed?: NewSessionFile["seed"]): Promise<string> {
  const cwdError = await validateNewSessionCwd(cwd);
  if (cwdError) throw new Error(cwdError);
  // Its own home while the Chat homes switch is on (§app.chat-homes/new-chats).
  const path = canonicalPath(createNewChatFile({ cwd: resolve(cwd), id: sessionId, ...(seed?.length ? { seed } : {}) }).path);
  markOwned(path);
  addWebSession(sessionId);
  markSeen(sessionId);
  return path;
}
let sessionMaker = makeSessionFile;
/** Tests: where a build's session file is made (a stub runtime's), or null for the real one. */
export function setBuildSessionMakerForTest(fn: ((cwd: string, sessionId: string, seed?: NewSessionFile["seed"]) => Promise<string>) | null): void {
  sessionMaker = fn ?? makeSessionFile;
}

/**
 * The worktree Sova cut for a build, as its session's own `worktree` tool records one it creates: the session's
 * `worktrees` entry (pi-config/extensions/worktrees). The session list's merge readiness reads a branch only from
 * that entry (merge-readiness.ts factsOf), so without it the branch never reads Ready to land; with it the session's
 * tool, its chat's Worktrees window and the project page all name the same tree.
 */
export const cutTreeEntry = (w: WorktreeRecord, sessionId: string, at = Date.now()): WorktreesActive => ({
  version: 1,
  trees: [{ path: w.path, branch: w.branch, base: w.base, baseBranch: w.target, status: "active", session: sessionId, how: "created", at }],
});

/** A new session file with the build's id, in `cwd` (as POST /api/sessions makes one), opened on its model and thinking.
    `cut`: the worktree Sova cut for it, recorded in the file as it is made (before its runtime opens it and its
    `worktree` tool restores its set). */
async function createBuildSession(cwd: string, sessionId: string, d: Record<string, unknown>, cut?: WorktreeRecord): Promise<string> {
  const have = buildSessionPath(sessionId);
  if (have) return have;
  // A chat for a job of Sova's own (the Setup chat, a verb playbook's run) carries it from the start (chat-job.ts).
  const job = jobOfBuild(sessionId) ?? (PLAYBOOK_RUN_KINDS.includes(str(d.kind)) ? "verbs" : undefined);
  const seed: NewSessionFile["seed"] = [...(job ? [jobSeed(job)] : []), ...(cut ? [[WORKTREES, cutTreeEntry(cut, sessionId)] as const] : [])];
  const path = await sessionMaker(cwd, sessionId, seed.length ? seed : undefined);
  jobKept(sessionId);
  fresh.set(sessionId, path);
  let choice = { model: typeof d.model === "string" && d.model ? d.model : null, thinking: typeof d.thinking === "string" && d.thinking ? d.thinking : null };
  // A build the item statechart started itself (L3) names no model: the project's coding model, as Start coding gives it.
  if (!choice.model) {
    const def = await (await import("./project-overseer")).buildDefaults(str(d.projectId));
    choice = { model: def.model, thinking: choice.thinking ?? def.thinking };
  }
  // Opened on its model and thinking from the start (its file never records the default first);
  // set again only when the open didn't take them (a model without auth, an unknown level).
  setOpeningChoice(path, choice);
  const chat = await acquireChatHandle(path);
  const cur = chat.mirror.model?.ref ?? null;
  if (choice.model && choice.model !== cur) {
    await chat.setModel(choice.model);
    if (choice.thinking) await chat.setThinking(choice.thinking);
  }
  return path;
}

// ---- the statechart's effects -----------------------------------------------------------------------------

/** `customType` of the note a coding session started with no prompt gets: its worktree paragraph. */
export const CODING_WORKTREE_NOTE = "sova-coding-worktree";

/** What a mode switch left a coding session on: when it applies, its mode, and its subagent profile's name. */
export interface CodingModeApplied {
  applies: "now" | "after-turn";
  /** What the session is on: Create when the operator picked it there, which no Overseer can name. */
  mode: Omit<ProjectCodingMode, "mode"> & { mode: string };
  profile: string | null;
}

/**
 * Set a coding session's mode and pin it (§app.project-overseer/coding-mode): the mode extension's
 * own handler (applyMode) over what it names (a partial switch keeps the rest of the session's own
 * mode), then the `mode` entry Sova writes itself, so the session keeps this mode whatever mode.json
 * says later, then the subagent profile it names, picked for this session only. Throws when any of it
 * can't be done: the caller then sends no prompt. Says when the switch applies (a running turn
 * finishes in the old mode) and what the session is on.
 */
export async function applyCodingMode(path: string, mode: CodingModeSwitch): Promise<CodingModeApplied> {
  // A named profile with session powers, approved and named in the operator's turn: its session half is written whole,
  // by the Overseer, before the mode below (which the call may have named over the profile's) is applied and pinned.
  if (mode.profileStart) {
    const r = await (await import("./session-profile-routes")).applyProfile(path, { source: mode.profileStart.source as never, id: mode.profileStart.id }, "overseer");
    if (!r.ok) throw new OrgError(`its profile was not set: ${r.error}`, 409);
  }
  const chat = await acquireChatHandle(path);
  const patch = { ...(mode.mode ? { mode: mode.mode } : {}), ...(mode.minorModes ? { minorModes: mode.minorModes as never } : {}) };
  if (Object.keys(patch).length || mode.subagentProfile === undefined) {
    const plan = await chat.applyMode(patch);
    if (plan !== "command")
      throw new OrgError(plan === "unsupported" ? "it has no modes" : "it is open in another writer (a terminal, or a process Sova doesn't know)", 409);
    if (!(await chat.pinMode())) throw new OrgError("its mode entry could not be written", 409);
  }
  // A named profile switches its whole Models part, checked first, all or nothing (§chat.profiles/switch); never its
  // tools or powers. `subagent_profile`: only the helpers.
  let profile: string | null;
  if (mode.profile !== undefined) {
    const r = await (await import("./profile-switch")).switchChatProfile(path, mode.profile);
    if (!r.ok) throw new OrgError(`its profile was not switched: ${r.error}`, r.status === 404 ? 400 : 409);
    profile = (r.applies === "after-turn" ? r.state.pending?.name : r.state.current.name) ?? mode.profile;
  } else profile = mode.subagentProfile !== undefined ? (await chat.switchSubagentProfile(mode.subagentProfile)).current.name : (await chat.subagentProfileInfo()).current.name;
  const now = chat.mirror.mode;
  return { applies: chat.mirror.running ? "after-turn" : "now", mode: { mode: now.mode, minorModes: [...now.minorModes] }, profile: profile ?? null };
}

function sessionOf(host: OrgHostApi, e: Effect): { d: Record<string, unknown>; projectId: string; sessionId: string } {
  const d = host.data(e.sessionId) ?? {};
  return { d, projectId: str(d.projectId), sessionId: str(d.sessionId) };
}

/** The project overseer's conversation id, for the mark on a message its sova_send hands in: the effect's session is a
    build (its `projectId`) or the project statechart (its `id`). Undefined when it can't be read: the mark then names none. */
function projectOverseerIdOf(host: OrgHostApi, e: Effect): string | undefined {
  const d = host.data(e.sessionId) ?? {};
  const projectId = str(d.projectId) || str(d.id);
  try {
    return projectId ? (readPoState(projectOverseerPaths(projectId))?.current ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

function pathOrThrow(sessionId: string): string {
  const path = buildSessionPath(sessionId);
  if (!path) throw new Error("On another host: its worktree is there.");
  return path;
}

/** The worktree's slug: its given title, else the prompt's first words (as the session starts). */
/** The branch's name: a title given, else the prompt's first 8 words (as master). A build's own title that is not just its
    prompt's first line was given too (the item statechart's "Build §gap/…"). */
const slugTitle = (sessionId: string, d: Record<string, unknown>): string => {
  const prompt = str(d.prompt);
  const given = str(d.title) && str(d.title) !== cleanSessionTitle((prompt.split("\n")[0] ?? "").slice(0, 80)) ? str(d.title) : "";
  return readSessionTitles()[sessionId] || given || prompt.split(/\s+/).slice(0, 8).join(" ") || str(d.title);
};

/** Starts whose worktree note is given another way (the Setup chat's hidden note carries the paragraph), by project and
 *  title: each mark skips one note. */
const noteGivenElsewhere = new Map<string, number>();
const noteKey = (projectId: string, title: string) => `${projectId}\0${cleanSessionTitle(title)}`;

/** The next promptless start of `projectId` titled `title` gets no visible worktree note: its caller gives the chat the
 *  same paragraph out of view (§app.project-setup/context). Returns the undo, for a start that failed. */
export function worktreeNoteElsewhere(projectId: string, title: string): () => void {
  const k = noteKey(projectId, title);
  noteGivenElsewhere.set(k, (noteGivenElsewhere.get(k) ?? 0) + 1);
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    const n = (noteGivenElsewhere.get(k) ?? 0) - 1;
    if (n > 0) noteGivenElsewhere.set(k, n);
    else noteGivenElsewhere.delete(k);
  };
}

/** Takes one mark for this build: true when its note is given elsewhere. */
function takeNoteElsewhere(projectId: string, title: string): boolean {
  const k = noteKey(projectId, title);
  const n = noteGivenElsewhere.get(k) ?? 0;
  if (!n) return false;
  if (n > 1) noteGivenElsewhere.set(k, n - 1);
  else noteGivenElsewhere.delete(k);
  return true;
}

/** A note goes in only between turns (a running turn refuses it): now, or when the session's running turn settles. */
async function noteBetweenTurns(path: string, sessionId: string, text: string): Promise<void> {
  const chat = await acquireChatHandle(path);
  const write = async () => {
    if (!(await chat.appendNote(CODING_WORKTREE_NOTE, text))) console.warn(`[build] ${sessionId}: its worktree note could not be written`);
  };
  if (!chat.mirror.running) return write();
  const off = onAgentSettled((p) => {
    if (p !== chat.path) return;
    // After the settle's own listeners (a prompt handed over inside it runs on): a turn running again waits for its end.
    setTimeout(() => {
      if (chat.closed) return off();
      if (chat.mirror.running) return;
      off();
      void write();
    }, 0);
  });
}

export function registerBuildEffects(host: OrgHostApi, engine: string): void {
  host.effects.register("make-worktree", async (e) => {
    const { d, projectId, sessionId } = sessionOf(host, e);
    // The last moment to ask, for every way a gap's build starts (a held one starts minutes after it was queued).
    const item = d.item ? host.sessions("item").find((s) => s.data.id === d.item && s.data.projectId === projectId)?.id : undefined;
    const held = item ? await askGapAgain(projectId, item) : null;
    if (held) throw new Error(`an earlier build of its gap may have left work: ${held}`);
    const seed = seeded.get(sessionId);
    if (seed) return seed.made;
    const project = projectOf(projectId);
    const folder = typeof d.folder === "string" && d.folder ? d.folder : project.root;
    const repo = await gitRootOf(project.root);
    if ("reason" in repo) {
      await createBuildSession(folder, sessionId, d);
      return { inRoot: repo.reason };
    }
    // worktree "later": nothing is cut and nothing named; the session's own `worktree` tool names its worktree later.
    if (d.worktree === "later") {
      await createBuildSession(folder, sessionId, d);
      return { later: true };
    }
    const cut = await cutWorktree(repo as GitRoot, folder, slugTitle(sessionId, d));
    // A Build from a conversation's draft: the draft goes into the worktree before the session starts.
    await carryOnCut(sessionId, (repo as GitRoot).top, cut.worktree.path, cut.worktree.branch);
    try {
      await createBuildSession(cut.cwd, sessionId, d, cut.worktree);
    } catch (err) {
      // Nothing runs in it: the worktree goes again (it holds nothing).
      await removeWorktree(cut.worktree, project.root).catch(() => {});
      throw err;
    }
    return { branch: cut.worktree.branch, base: cut.worktree.base, target: cut.worktree.target };
  });

  host.effects.register("set-mode", async (e) => {
    const { projectId, sessionId } = sessionOf(host, e);
    if (seeded.has(sessionId)) return {};
    try {
      // F20: a build started with no mode named (a statechart's own drive): the project's, as Start coding gives it.
      const mode = (e.mode as ProjectCodingMode | null | undefined) ?? (await (await import("./project-overseer")).buildDefaults(projectId)).mode;
      await applyCodingMode(pathOrThrow(sessionId), mode);
    } catch (err) {
      // The session stays, listed and counted; its first turn never runs in a mode it wasn't given.
      console.warn(`[build] ${sessionId}: mode not set: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
    return {};
  });

  host.effects.register("first-prompt", async (e) => {
    const { sessionId } = sessionOf(host, e);
    if (seeded.has(sessionId)) return {};
    const path = pathOrThrow(sessionId);
    const r = await (await import("./session-prompt")).promptSession(path, str(e.prompt));
    if (!r.ok) throw new Error(r.error);
    return {};
  });

  // New Coding Session: nothing is sent (the operator writes the first message); the commit paragraph goes in first, as a note.
  // An adopted worktree's (worktree "later") may be adopted mid-turn, by the page's read: its note goes in once the turn ends.
  host.effects.register("worktree-note", async (e) => {
    const { d, projectId, sessionId } = sessionOf(host, e);
    if (seeded.has(sessionId)) return {};
    if (str(d.title) && takeNoteElsewhere(projectId, str(d.title))) return {};
    await noteBetweenTurns(pathOrThrow(sessionId), sessionId, str(e.text));
    return {};
  });

  // sova_send: its mode first when asked (mid-turn, after the running turn), then the text. A build's own
  // session, or (`session`, the project statechart's act) a coding session in the project root that is no build.
  host.effects.register("prompt", async (e) => {
    const overseer = await import("./session-prompt");
    const path = typeof e.session === "string" ? await overseer.pathOfId(e.session) : pathOrThrow(sessionOf(host, e).sessionId);
    if (!path) throw new Error("That session is not on this host.");
    const applied = e.mode ? await applyCodingMode(path, e.mode as CodingModeSwitch) : null;
    // The project overseer's message, marked as an Overseer's (§app.overseer/sent-marker): never the operator's answer.
    const r = await overseer.promptSession(path, str(e.text), { delivery: "followUp", projectOverseer: { id: projectOverseerIdOf(host, e) } });
    if (!r.ok) throw new Error(r.error);
    return { queued: r.queued, ...(applied ? { modeApplies: applied.applies, modeNow: applied.mode, profile: applied.profile } : {}) };
  });

  host.effects.register("merge", async (e) => {
    const { d, projectId, sessionId } = sessionOf(host, e);
    const seed = seeded.get(sessionId)?.merge;
    if (seed) return seed;
    const root = projectOf(projectId).root;
    const row = await withWorktreePath(rowOf(host.configuration(e.sessionId) ?? [], d), root);
    if (!row) throw new Error("It runs in the project root.");
    // Its title as the page shows it: a rename, the one it started with, the listing's (its first message), its branch.
    const path = buildSessionPath(sessionId);
    const listed = path ? (await getSessionSummary(path).catch(() => null))?.title : undefined;
    const title = readSessionTitles()[sessionId] || titleOf(d) || (listed && listed !== "Untitled" ? listed : "") || row.worktree.branch;
    // A target the project's merge queue manages takes branches only through the queue (Land), never a direct merge.
    const target = row.worktree.target ?? "master";
    if (await (await import("./merge-queue/wire")).queueManages(root, target)) throw new Error(`${target} takes branches only through the merge queue: Land the branch instead (nothing was merged).`);
    const m = await mergeBack(row.worktree, root, title);
    noteBuildMerged(sessionId, true);
    // Main moved: its copy's onMerge services reload now, never holding up the merge (§app.project-services/on-merge).
    void mainMoved(root, undefined, { merged: true }).catch((err) => console.warn(`[on-merge] ${root}: ${err instanceof Error ? err.message : String(err)}`));
    return { commit: m.sha };
  });

  host.effects.register("remove-worktree", async (e) => {
    const { d, projectId, sessionId } = sessionOf(host, e);
    const seed = seeded.get(sessionId)?.remove;
    if (seed) return seed;
    const root = projectOf(projectId).root;
    const row = await withWorktreePath(rowOf(host.configuration(e.sessionId) ?? [], d), root);
    if (!row) throw new Error("It runs in the project root.");
    // Its running copy goes first, with its links (§app.project-overseer/coding-worktrees); a teardown that fails removes
    // nothing. A worktree holding what git can't bring back (uncommitted, ignored work, a nested repository) is refused
    // by removeWorktree before its copy is touched, unless Remove Anyway confirmed exactly that.
    if (await mayRemove(row.worktree.path)) await teardownCopyOf(row.worktree.path);
    // What its branch holds is heard now: once the branch is gone nothing can tell a landed one from an empty one.
    let read = await readWorktree(row.worktree, root);
    if (read.error) read = await readWorktree(row.worktree, root, undefined, { again: true });
    await probeBuild(projectId, e.sessionId, row, read).catch((err) => console.warn(`[build] ${sessionId}: not probed before its removal: ${err instanceof Error ? err.message : String(err)}`));
    // Every commit made in the folder, on whatever branch: its log goes with it.
    const commits = folderTrail(row.worktree, root);
    const out = await removeWorktree(row.worktree, root);
    // Work that landed, when the read before couldn't say so: the deletion proved it.
    if (out.held === "landed" && !read.merged) await probeBuild(projectId, e.sessionId, row, { ...read, state: "merged", merged: true, branch: true, inTarget: true, unread: undefined, uncounted: true }).catch(() => {});
    // What its session left, for its gap (rules/item.cljc build-came-to-nothing?): asked once the folder is gone, and what
    // it rests on kept with the build, since the branch, the log and the session's file may be gone when it is asked again.
    const gone = out.branchDeleted && !!out.held;
    const after = gone ? { ...read, branch: false, unread: undefined, uncounted: undefined } : await readWorktree(row.worktree, root, undefined, { again: true });
    const file = buildSessionPath(sessionId);
    const trail: Trail = { own: out.held === "nothing", commits: await notLanded(commits, { root, ...row.worktree }), used: file ? await usedBy(file).catch(() => null) : null };
    const left = await leftBy(projectId, e.sessionId, row, after, { ...host.data(e.sessionId), gitTrail: trail }, true);
    // Said deleted only where git shows it gone.
    return { branchDeleted: gone || (out.branchDeleted && !after.branch && !after.unread), empty: left.clear, why: left.clear ? null : left.why, trail };
  });

  // After a restart no turn runs: every build whose statechart still says one hears it ended, cold ones included (a
  // build not resumed yet would keep "working" forever: F-049/F-050's twin for coding sessions).
  void (async () => {
    for (const s of host.sessions("build")) {
      if (s.running && s.data.turn === "working") await turnEnded(host, s.id, {});
    }
  })().catch((err) => console.warn(`[build] ${engine}: resuming turns: ${err instanceof Error ? err.message : String(err)}`));
}
onOrgHostOpened(registerBuildEffects);

const SYSTEM = { by: "system" } as unknown as Envelope;

/** A build's turn ended, naming the session's given title (its history headline says it; never the prompt's line). */
function turnEnded(host: OrgHostApi, sid: string, data: Record<string, unknown>) {
  const title = str(host.data(sid)?.title);
  return host.act(sid, "turn/ended", { ...data, ...(title ? { title } : {}) }, SYSTEM);
}

// ---- facts ---------------------------------------------------------------------------------------------

/** The build a session file is, in any open engine: its engine, project and statechart id. */
export function buildOfSession(sessionId: string): { engine: string; projectId: string; sid: string } | null {
  for (const engine of openEngineIds()) {
    for (const s of hostOf(engine).sessions("build")) {
      if (s.data.sessionId === sessionId) return { engine, projectId: str(s.data.projectId), sid: s.id };
    }
  }
  return null;
}

/** Whether a session is a verb playbook's run, by its build's kind. */
export function isPlaybookRun(sessionId: string): boolean {
  const b = buildOfSession(sessionId);
  return b !== null && PLAYBOOK_RUN_KINDS.includes(str(hostOf(b.engine).data(b.sid)?.kind));
}

/** The runtime's facts now (working, its workers) to the build's statechart, before an act that checks them. */
export async function syncBuildTurn(projectId: string, sid: string, path: string | null): Promise<void> {
  const host = projectHost(projectId);
  const d = host.data(sid);
  // A Project verbs chat that carries on an earlier run's branch (Start Fresh with commits) is that run's session now.
  const carry = d ? (await import("./projects/verbs-chat")).verbsChatPathOfRun(str(d.sessionId)) : null;
  if (carry) path = carry;
  if (!d || !path) return;
  const working = isSessionBusy(path);
  const workers = workingSubagents(path);
  if (working && d.turn !== "working") await host.act(sid, "turn/started", {}, SYSTEM);
  if (!working && d.turn === "working") {
    await adoptWorktree(projectId, sid, str(d.sessionId));
    await probeAtTurnEnd(projectId, sid, str(d.sessionId));
    await turnEnded(host, sid, { questions: await openQuestionsAt(path) });
  }
  if (workers !== (typeof d.workers === "number" ? d.workers : 0)) await host.act(sid, "workers/changed", { n: workers }, SYSTEM);
}

/** The build a hosted session file is, with its engine (fresh ones first, then the index). */
async function buildOfPath(path: string): Promise<{ engine: string; projectId: string; sid: string } | null> {
  const want = canonicalPath(path);
  for (const [id, p] of [...fresh, ...indexedSessionPaths()]) if (canonicalPath(p) === want) return buildOfSession(id);
  return carriedBuildOf(path);
}

/** The run a Project verbs chat carries on (Start Fresh with commits, server/projects/verbs-chat.ts): its turns are that
    run's build's turns. Null for any other session file. */
async function carriedBuildOf(path: string): Promise<{ engine: string; projectId: string; sid: string } | null> {
  const run = (await import("./projects/verbs-chat")).verbsRunOfPath(path);
  return run ? buildOfSession(run) : null;
}

/** A build's turn started (agent_start, F21): its statechart says working from now, so the Pipeline shows it and the
    at-once cap counts it while the turn runs. */
export async function noteBuildStarted(path: string): Promise<void> {
  const hit = await buildOfPath(path);
  if (!hit) return;
  const host = hostOf(hit.engine);
  if (host.data(hit.sid)?.turn !== "working") await host.act(hit.sid, "turn/started", {}, SYSTEM);
}

/** Every build of the project on this host: its runtime's facts now (working, workers) to its statechart, before an act
    that counts them (the at-once coding cap, F21). */
export async function syncProjectBuilds(projectId: string): Promise<void> {
  if (!engineOf(projectId)) return;
  for (const s of projectHost(projectId).sessions("build")) {
    if (s.data.projectId !== projectId || !s.running) continue;
    await syncBuildTurn(projectId, s.id, buildSessionPath(str(s.data.sessionId)));
  }
}

/** Git's facts about a build's branch just before its turn's end is heard, so what the turn committed counts: a verb
    playbook's run that committed ends proposed, never "no change" for want of a read since (§app.project-runtime/onboard). */
async function probeAtTurnEnd(projectId: string, sid: string, sessionId: string): Promise<void> {
  try {
    const row = readBuild(projectId, sessionId);
    const wt = row ? await withWorktreePath(row, projectOf(projectId).root) : null;
    if (wt) await probeBuild(projectId, sid, wt, await readWorktree(wt.worktree, projectOf(projectId).root));
  } catch (err) {
    console.warn(`[build] ${sessionId}: not probed at its turn's end: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The open alignment questions a session waits on the operator for (§chat.alignment/session-mark), at a turn's end:
    a verb playbook's run that asks waits (§app.project-runtime/onboard). 0 when none, or the file can't be read. */
async function openQuestionsAt(path: string): Promise<number> {
  try {
    return (await readAlignScan(path, statSync(path).size, null)).summary?.openQuestions ?? 0;
  } catch {
    return 0;
  }
}

// ---- worktree "later": adopting the worktree its session makes -----------------------------------------------

/** The git common directory of the checkout at `dir`: one per repository, whichever of its worktrees asks. Null when none. */
async function commonDirOf(dir: string): Promise<string | null> {
  if (!existsSync(dir)) return null;
  const r = await runGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], dir);
  return r.code === 0 && r.stdout.trim() ? canonicalPath(r.stdout.trim()) : null;
}

/** Each build session's last reading of its `worktrees` entry, with the file's stamp then: a conversation is read
    whole, so it is read again only once its file changed (a `later` build waiting to adopt is asked on each page read). */
const treesRead = new Map<string, { stamp: string; trees: WorktreesActive | undefined }>();
const TREES_READ_MAX = 512;
export const sessionTreesStats = { reads: 0, kept: 0 };

/** A build's session's tracked worktrees (its `worktrees` entry), read from its file on this host. */
async function sessionTrees(sessionId: string): Promise<WorktreesActive | undefined> {
  const path = buildSessionPath(sessionId);
  if (!path) return undefined;
  let stamp: string;
  try {
    const st = statSync(path, { bigint: true });
    stamp = `${st.ino}:${st.size}:${st.mtimeNs}`;
  } catch {
    return undefined;
  }
  const hit = treesRead.get(path);
  if (hit && hit.stamp === stamp) {
    sessionTreesStats.kept++;
    return hit.trees;
  }
  sessionTreesStats.reads++;
  let trees: WorktreesActive | undefined;
  try {
    trees = worktreesOf(await readBranch(path));
  } catch {
    return undefined;
  }
  treesRead.delete(path);
  treesRead.set(path, { stamp, trees });
  if (treesRead.size > TREES_READ_MAX) treesRead.delete(treesRead.keys().next().value!);
  return trees;
}

/** The tree its session recorded for `branch` (whatever its status since: a detach after adoption changes nothing). */
async function ownTreeOf(sessionId: string, branch: string): Promise<TrackedWorktree | null> {
  return (await sessionTrees(sessionId))?.trees.find((t) => t.session === sessionId && t.branch === branch) ?? null;
}

/**
 * The worktree a `later` build adopts: the first its session made itself with the `worktree` tool (created by this
 * session, not attached nor inherited; active or merged, never dropped) in the project's repository (the same git
 * common directory as the root). Null when there is none yet.
 */
export async function adoptableTree(set: WorktreesActive | undefined, sessionId: string, root: string): Promise<TrackedWorktree | null> {
  const own = (set?.trees ?? [])
    .filter((t) => t.session === sessionId && t.how === "created" && (t.status === "active" || t.status === "merged"))
    .sort((a, b) => a.at - b.at);
  if (!own.length) return null;
  const repo = await commonDirOf(root);
  if (!repo) return null;
  for (const t of own) if ((await commonDirOf(t.path)) === repo) return t;
  return null;
}

/**
 * A `later` build with no worktree yet adopts the one its session made, once: its branch, base and base branch as the
 * tool recorded them, never renamed; with no base branch recorded, the branch the root has checked out now. True when
 * the statechart took it. Called at the end of each of its turns and on each read of the project page.
 */
export async function adoptWorktree(projectId: string, sid: string, sessionId: string): Promise<boolean> {
  if (!engineOf(projectId)) return false;
  const host = projectHost(projectId);
  const d = host.data(sid);
  if (!d || d.later !== true || (typeof d.branch === "string" && d.branch)) return false;
  try {
    const root = projectOf(projectId).root;
    const tree = await adoptableTree(await sessionTrees(sessionId), sessionId, root);
    if (!tree) return false;
    let target = tree.baseBranch;
    if (!target) {
      const repo = await gitRootOf(root);
      if ("reason" in repo) return false;
      target = repo.branch;
    }
    const taken = (await host.act(sid, "worktree/adopted", { branch: tree.branch, base: tree.base, target }, SYSTEM)).taken;
    if (taken) rememberBuildWorktree(sessionId, tree.branch, tree.path);
    return taken;
  } catch (err) {
    console.warn(`[build] ${sessionId}: its worktree was not adopted: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** A build's turn ended (agent_settled): the statechart hears the turn (and its end), so the overseer is told of its own. */
export async function noteBuildSettled(path: string, failed: boolean): Promise<void> {
  const want = canonicalPath(path);
  for (const [id, p] of [...fresh, ...indexedSessionPaths()]) {
    if (canonicalPath(p) !== want) continue;
    const hit = buildOfSession(id);
    if (!hit) return;
    const host = hostOf(hit.engine);
    if (host.data(hit.sid)?.turn !== "working") await host.act(hit.sid, "turn/started", {}, SYSTEM);
    // The worktree its turn made (worktree "later") first, so the probe reads its branch.
    await adoptWorktree(hit.projectId, hit.sid, id);
    await probeAtTurnEnd(hit.projectId, hit.sid, id);
    await turnEnded(host, hit.sid, { failed, questions: await openQuestionsAt(p) });
    return;
  }
  const carried = await carriedBuildOf(path);
  if (!carried) return;
  const host = hostOf(carried.engine);
  const sessionId = str(host.data(carried.sid)?.sessionId);
  if (host.data(carried.sid)?.turn !== "working") await host.act(carried.sid, "turn/started", {}, SYSTEM);
  await probeAtTurnEnd(carried.projectId, carried.sid, sessionId);
  await turnEnded(host, carried.sid, { failed, questions: await openQuestionsAt(path) });
}

/** The statechart's data each `git/probe` payload key lands in (build.cljc: the tree and branch regions, `probe-ops`). */
const PROBE_DATA: Record<string, string> = { tree: "tree", branch: "branchState", ahead: "gitAhead", dirty: "gitDirty", branchGone: "gitBranchGone", empty: "gitEmpty", why: "gitWhy", noTarget: "gitNoTarget", error: "gitError" };

/** The statechart already holds every fact of this probe (its tree and branch states, its git data): hearing it again
    would move nothing. Read from the statechart itself, never from what was sent last, so whatever else moved its
    reading (another act, a replay, a restart from its snapshot) gets the next probe delivered. */
export function probeHeld(data: Record<string, unknown> | null, payload: Record<string, unknown>): boolean {
  if (!data) return false;
  return Object.entries(payload).every(([k, v]) => k in PROBE_DATA && (data[PROBE_DATA[k]!] ?? null) === v);
}

/** Git's facts about a build's worktree and branch (the page's read) to its statechart, only when they would change
    its reading: an unchanged probe adds no history row (§app.project-overseer/coding-worktrees). */
export async function probeBuild(projectId: string, sid: string, row: BuildRow, w: WorktreeReading, opts: { again?: boolean; pass?: PagePass } = {}): Promise<void> {
  const tree = row.removed ? "removed" : w.state === "missing" ? "missing" : "open";
  // Uncounted, git's ancestry still says whether it holds work its target lacks. Where that is unknown too, what was last
  // heard of the branch stands: never "no commits". The folder is no question to git.
  const holds = !!w.lacks;
  const branch = !w.branch || w.unread ? undefined : w.merged ? "merged" : row.merged && (w.unmerged > 0 || holds) ? "new-since-merge" : w.ahead > 0 || holds ? "unmerged" : w.uncounted ? undefined : "no-commits";
  const host = projectHost(projectId);
  const data = host.data(sid);
  // A removed build: whether its session left nothing that hasn't landed, which frees its gap, or what keeps it.
  const left = row.removed && row.worktree && !row.merged && !w.merged && data && data.branchState !== "merged" ? await leftBy(projectId, sid, row, w, data, !!opts.again, opts.pass) : null;
  const missing = tree === "missing" && row.worktree?.path ? { why: historyLost(sid, row.worktree as WorktreeRecord, projectOf(projectId).root) ? MISSING_AND_LOST : null } : {};
  const payload: Record<string, unknown> = { tree, ...missing, ...(left ? { empty: left.clear, why: left.clear ? null : left.why } : {}), ...(w.noTarget || data?.gitNoTarget === true ? { noTarget: !!w.noTarget } : {}), ...(w.uncounted ? {} : { ahead: w.ahead }), ...(w.error && !w.dirty ? {} : { dirty: w.dirty }), ...(w.unread ? {} : { branchGone: !w.branch }), ...(branch ? { branch } : {}), ...(w.error ? { error: w.error } : {}) };
  if (probeHeld(data, payload)) return;
  await host.act(sid, "git/probe", payload, SYSTEM);
}

const stamp = (p: string | null | undefined): string => {
  try {
    const st = statSync(p ?? "", { bigint: true });
    return `${st.ino}:${st.size}:${st.mtimeNs}`;
  } catch {
    return "none";
  }
};

/** Whether each missing folder's history is lost, asked again only once git's list of worktrees moved. */
const lostKept = new Map<string, { token: string; lost: boolean }>();

/** A build whose folder is missing: its history went too, so removing its worktree won't settle what it left. */
function historyLost(sid: string, w: WorktreeRecord, root: string): boolean {
  const common = commonDirOfTree(root);
  const token = `${w.path}\0${w.base}\0${common ? stamp(join(common, "worktrees")) : ""}`;
  const hit = lostKept.get(sid);
  if (hit?.token === token) return hit.lost;
  const lost = !folderTrail(w, root);
  lostKept.delete(sid);
  lostKept.set(sid, { token, lost });
  if (lostKept.size > 512) lostKept.delete(lostKept.keys().next().value!);
  return lost;
}

/** The page's last look at each repository, for every build a read asks about and every read at once, while no ref, worktree
    or stash moved: by its common git dir. */
const looks = new Map<string, { token: string; look: Look }>();

/** What a read of the page reads once for all its builds, as old as that read: a ref that moves meanwhile is the next one's. */
export type PagePass = { refs: Map<string, unknown>; stamps: Map<string, string>; builds?: BuildRow[]; look?: Look };
export const pagePass = (): PagePass => ({ refs: new Map(), stamps: new Map() });

/** The last sure answer for each removed build, while what it rests on stands: the page reads every build at each poll. */
const leftKept = new Map<string, { token: string; value: Unlanded }>();

/** The commits each build's own folder made: kept with a removed one, else read from its folder's log. */
async function madeByBuilds(projectId: string, root: string, top: string, builds: readonly BuildRow[]): Promise<Map<string, string[]>> {
  const made = new Map<string, string[]>();
  for (const b of builds) {
    if (!b.worktree) continue;
    const at = b.removed ? null : (await withWorktreePath(b, root, top))?.worktree;
    const commits = at ? folderTrail(at, top) : trailOf(projectHost(projectId).data(buildSid(projectId, b.sessionId))?.gitTrail)?.commits;
    if (commits?.made.length) made.set(b.sessionId, commits.made);
  }
  return made;
}

/** What a removed build's session left that hasn't landed (session-unlanded.ts), asked again only once a ref, a worktree
    or its session's file moved; `again`: asked now, whatever is kept (a next build is about to start on it). */
async function leftBy(projectId: string, sid: string, row: BuildRow, w: WorktreeReading, data: Record<string, unknown>, again = false, pass: PagePass = pagePass()): Promise<Unlanded> {
  const wt = row.worktree!;
  const root = projectOf(projectId).root;
  const file = buildSessionPath(row.sessionId);
  const trail = trailOf(data.gitTrail);
  const repo = await gitRootOf(root);
  if ("reason" in repo) return UNREAD;
  const common = commonDirOfTree(repo.top);
  const refs = repoRefsToken(repo.top, pass.refs);
  const once = (p: string): string => pass.stamps.get(p) ?? pass.stamps.set(p, stamp(p)).get(p)!;
  const whole = JSON.stringify([refs, common && once(join(common, "worktrees")), common && once(join(common, "logs/refs/stash"))]);
  const token = refs && common ? JSON.stringify([whole, stamp(file), trail, w.branch, w.unread, w.uncounted, w.head]) : null;
  const hit = leftKept.get(sid);
  if (!again && token && hit?.token === token) return hit.value;
  // A start and a removal ask everything now; a read of the page shares one look among its builds.
  let look: Look | undefined;
  if (!again && refs && common) {
    if (!pass.look && looks.get(common)?.token !== whole) {
      looks.delete(common);
      looks.set(common, { token: whole, look: new Map() });
      if (looks.size > 8) looks.delete(looks.keys().next().value!);
    }
    look = pass.look ??= looks.get(common)!.look;
  }
  const all = (pass.builds ??= readBuilds(projectId));
  const key = `made ${projectId}`;
  // Not read: none is known to be another build's, which only holds more.
  const made = (look?.get(key) as Promise<Map<string, string[]>> | undefined) ?? madeByBuilds(projectId, root, repo.top, all).catch(() => (look?.delete(key), new Map<string, string[]>()));
  look?.set(key, made);
  const othersMade = new Set([...(await made)].flatMap(([id, shas]) => (id === row.sessionId ? [] : shas)));
  const value: Unlanded =
    w.unread || (w.branch && w.uncounted) // unread, its branch may be there, whatever `branch` says
      ? UNREAD
      : await sessionUnlanded({
          root: repo.top,
          branch: wt.branch,
          base: wt.base,
          target: wt.target,
          sessionId: row.sessionId,
          file,
          since: Date.parse(row.createdAt) || 0,
          ...(w.branch ? { own: holdsNothing(w, wt.base) } : {}),
          trail,
          othersMade,
          others: all.flatMap((b) => (b.sessionId !== row.sessionId && b.worktree ? [b.worktree.branch] : [])),
          ...(look ? { look } : {}),
          page: !again,
        }).catch((err): Unlanded => (console.warn(`[build] ${row.sessionId}: what it left couldn't be read: ${err instanceof Error ? err.message : String(err)}`), UNREAD));
  leftKept.delete(sid);
  if (token && (value.clear || value.sure)) leftKept.set(sid, { token, value });
  if (leftKept.size > 512) leftKept.delete(leftKept.keys().next().value!);
  return value;
}

/** A removed build's branch, deleted with its worktree, was proved to hold no commit of its own then. */
export const removedEmpty = (projectId: string, sessionId: string): boolean => {
  const d = projectHost(projectId).data(buildSid(projectId, sessionId));
  return !!trailOf(d?.gitTrail)?.own && d?.branchState === "no-commits";
};

/** The trail a removal kept with its build; null: it was removed before one was kept. */
function trailOf(v: unknown): Trail | null {
  if (!isObj(v)) return null;
  const list = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
  const c = isObj(v.commits) && Array.isArray(v.commits.made) && Array.isArray(v.commits.moved) ? v.commits : null;
  return { own: v.own === true, commits: c && { made: list(c.made), moved: list(c.moved) }, used: isObj(v.used) ? { branches: list(v.used.branches), folders: list(v.used.folders), own: list(v.used.own), files: list(v.used.files) } : null };
}

/**
 * A gap's removed builds, asked again just before its next build starts, landed ones too: a commit may have been made
 * since, or while the removal ran, on a branch one of them left, with no page read to hear of it. The statechart hears
 * each answer; returns why one now holds the gap, or null. Throws when a build can't be asked about: the caller starts
 * nothing. `item`: the gap's statechart session.
 */
export async function askGapAgain(projectId: string, item: string): Promise<string | null> {
  const host = hostOf(engineOf(projectId) ?? "");
  const builds = host.data(item)?.builds;
  let why: string | null = null;
  for (const sid of isObj(builds) ? Object.keys(builds) : []) {
    const row = readBuild(projectId, str(host.data(sid)?.sessionId));
    if (!row?.removed || row.notStarted) continue;
    const root = projectOf(projectId).root;
    const at = await withWorktreePath(row, root);
    if (!at) continue;
    const w = await readWorktree(at.worktree, root, undefined, { again: true });
    await probeBuild(projectId, sid, at, w, { again: true });
    const now = host.data(sid);
    const landed = now?.branchState === "merged" || (row.merged && now?.branchState !== "new-since-merge");
    if (landed ? !w.unread : now?.gitEmpty === true && now?.branchState === "no-commits") continue;
    const said = landed ? "Git couldn't be read" : now?.branchState === "no-commits" ? str(now?.gitWhy) : "";
    why ??= said || `${at.worktree.branch} has commits that haven't landed`;
  }
  return why;
}

/** Tests: forget every reading of a conversation's worktrees (a restart's memory). */
export function forgetSessionTreesForTest(): void {
  treesRead.clear();
}

/** Tests: forget the session files made here. */
export function resetBuildsForTest(): void {
  fresh.clear();
  treesRead.clear();
  seeded.clear();
  waiters.clear();
}

