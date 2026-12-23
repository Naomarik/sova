import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import type { MergeRun, MergeTrial } from "../../shared/merge-queue";
import { CONTRACT_FILE } from "../../shared/project-contract";
import type { RuntimeRunReview } from "../../shared/project-runtime";
import type { PlaybookReviewFact } from "./playbook-review";
import type { SetupChatView, SetupHistoryItem, SetupOpened, SetupOpening, SetupProposal, SetupState, SetupStatus, SetupTrial, SetupTrialCheck } from "../../shared/setup-chat";
import { SETUP_FROM, SETUP_FROM_WORDS, SETUP_ID_LINE, SETUP_NOTE, setupStartLine, type SetupFrom } from "../../shared/setup-start";
import { setSetupNoteSource } from "../merge-queue/card-note";
import { isArchived } from "../archived-sessions";
import { attentionChanged } from "../attention-memo";
import { OrgError } from "../org-error";
import type { Envelope } from "../org-envelope";
import { realGit } from "../project-services/engine";
import { chatRecordStore, historyLine, recordsChat, type ChatRecord } from "./chat-record";
import { SETUP_PLAYBOOK_ID } from "./onboard";
import { playbookDirsIn, playbookPointerText } from "../../shared/playbooks";
import { PLAYBOOK_ENTRIES } from "../../shared/protocol";
import { projectArchived, readProject } from "./spaces";
import { fsWork } from "../idle-readout";

/**
 * The Setup chat (§app.project-setup/chat, /start): one standing chat per project, title "Setup · {folder}". It is a
 * verb playbook run of `project-setup` (proposes: pipeline): a coding session of kind onboard on its own worktree and
 * branch, whose proposal the tab reads from the branch (server/projects/runtime.ts) and the user lands. Set Up with a
 * Chat and Change Setup open the chat the project has; only when it has none open is a new one started. Its instructions
 * reach it out of view (§app.project-setup/context): a hidden note naming the playbook (read from its folder, never
 * inlined) plus the project, its current setup and its earlier setup chats (its memory). On a part that isn't set up it
 * starts at once with one short visible message; otherwise it opens quietly and waits for the user (§app.project-setup/start).
 * When the manual changes, a standing chat is told out of view to read it again before its next turn.
 *
 * Start Fresh archives the open chat. While its run's proposal is still open, the new chat carries on in the same
 * worktree and branch (the proposal stays the old run's, so Land and Merge Branch still find it); once that run has
 * ended, a new run is started on a fresh branch.
 *
 * The record is `<state>/setup-chats.json`: per project, its current chat and the earlier ones.
 */

export interface SetupCurrent {
  sessionId: string;
  path: string;
  startedAt: string;
  /** The verb playbook run whose proposal this chat carries: its own session, or (after Start Fresh) the earlier one's. */
  run: string;
  branch?: string;
  worktree?: string;
  /** The playbook folder its instructions name (recorded at its start; older chats: read from their first message). */
  playbook?: string;
  /** The manual's hash when the chat last read it (setupManualHash): a change tells it to read it again. */
  playbookHash?: string;
}

const store = chatRecordStore<SetupCurrent, SetupHistoryItem>("setup-chats.json");

export const setupRecordOf = (projectId: string): ChatRecord<SetupCurrent, SetupHistoryItem> => store.of(projectId);
const saveRecord = store.save;

/** Every session file that is or was a project's Setup chat (the current one, and each one Start Fresh or an end
 *  replaced): Needs you never brings one back once it is archived. */
export function setupChatPaths(): Set<string> {
  // The store's read (its stamp; the file read again only when it changed), measured for the idle read-out.
  const done = fsWork();
  const out = new Set<string>();
  try {
    collectSetupPaths(out);
  } finally {
    done("project setup chats read", 1);
  }
  return out;
}

/** Whether `sessionId` is or was a project's Setup chat. */
export const isSetupChat = (sessionId: string): boolean => Object.values(store.all()).some((r) => recordsChat(r, sessionId));

function collectSetupPaths(out: Set<string>): void {
  for (const r of Object.values(store.all())) {
    if (r?.current?.path) out.add(r.current.path);
    for (const h of Array.isArray(r?.history) ? r.history : []) if (h?.path) out.add(h.path);
  }
}

export const setupTitle = (root: string, name: string): string => `Setup · ${basename(root) || name}`;

// ---- what the chat is told first ------------------------------------------------------------------------

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The facts the hidden note is made of. */
export interface SetupContextFacts {
  /** The project's id: the opening view reads the project's setup by it. */
  projectId?: string;
  name: string;
  root: string;
  target: string;
  served: boolean;
  /** The project's merge queue is switched off on this computer (served.ts isOff). */
  off?: boolean;
  /** The target's `.sova/project.json`, raw; null when it has none; a string when it isn't JSON. */
  definition: Record<string, unknown> | string | null;
  /** The release playbook's step ids on the target, when it has a release setup. */
  releaseSteps: string[];
  history: SetupHistoryItem[];
  /** Start Fresh while a proposal was open: the branch and folder this chat carries on in. */
  carryOn?: { branch?: string; worktree?: string; from: string };
  why?: string;
  /** Which part the user came from: the chat starts there. */
  from?: SetupFrom;
  /** The chat's own worktree (a new run): where it commits. */
  worktree?: { branch: string; target: string };
  /** How the chat opens (startsAtOnce): with Sova's kickoff, or quietly, waiting for the user. */
  opens?: "quiet" | "at-once";
}

export { SETUP_FROM, type SetupFrom };

/** Which part of the setup each place is. */
const PART_OF: Record<SetupFrom, keyof SetupState> = { "merge-queue": "merge", settings: "merge", releases: "release", deploy: "deploy" };

/** The one short message a chat that starts at once is sent, by the part it starts with. */
export const SETUP_KICKOFF: Readonly<Record<keyof SetupState | "all", string>> = {
  merge: "Set up how branches land (the merge checks).",
  release: "Set up releases.",
  deploy: "Set up deploys.",
  all: "Set up this project's pipeline.",
};

/**
 * Whether a new Setup chat starts at once (§app.project-setup/start): the part the user came from isn't set up, nothing
 * is set up yet, or a note says what to do; then its first message (the kickoff). Null: it opens quietly and does no
 * work until the user writes. Pure.
 */
export function startsAtOnce(f: Pick<SetupContextFacts, "definition" | "served" | "from" | "why">): string | null {
  const set = setUpOf(f.definition, f.served);
  if (f.from && !set[PART_OF[f.from]]) return SETUP_KICKOFF[PART_OF[f.from]];
  if (!set.merge && !set.release && !set.deploy) return SETUP_KICKOFF.all;
  if (f.why?.trim()) return f.why.trim();
  return null;
}

/** What the hidden note says the chat is, before the order to read the playbook. */
export const SETUP_NOTE_WHO = "You are this project's Setup chat. The user never sees this note: their chat shows one line, \"Setup chat started\", that opens it.";

/** The block that says how the chat opened. Pure. */
function opensWords(opens: "quiet" | "at-once"): string {
  return opens === "quiet"
    ? "Sova showed the user the current setup in a few lines, one line of landing health over the last 30 days and four choices (Review How Landing Is Going, Change the Merge Checks, Change Releases or Deploy, Draw the Current Setup). Do nothing until they write; then start from what they ask."
    : "Sova sent the first message for the user, after this note: start there.";
}

/** The host's block after the playbook's head: `## This project`, `## Current setup`, `## Earlier setup chats`, `## The user's note`, `## How this chat opens`. Pure. */
export function setupContext(f: SetupContextFacts): string {
  const out = ["## This project", `- Name: ${f.name}`, ...(f.projectId ? [`${SETUP_ID_LINE}${f.projectId}`] : []), `- Folder: ${f.root}`, `- Target branch: ${f.target}`, `- Merge queue: ${f.served ? "serves it (branches land only through the queue; your proposal lands with Land)" : "not set up (your proposal is merged with Merge Branch)"}`, ""];
  if (f.worktree) out.push("## Where you work", setupWorktreeParagraph(f.worktree), "");
  out.push("## Current setup");
  if (f.definition === null) out.push(`Nothing is set up yet: ${f.target} has no ${CONTRACT_FILE}.`);
  else if (typeof f.definition === "string") out.push(`${CONTRACT_FILE} on ${f.target} is not valid JSON: ${f.definition}`);
  else {
    const d = f.definition;
    const pick = Object.fromEntries(["services", "merge", "release", "deploy", "share"].filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
    out.push(Object.keys(pick).length ? `The pipeline sections of ${CONTRACT_FILE} on ${f.target}:` : `${CONTRACT_FILE} on ${f.target} declares no services, merge, release or deploy section yet.`);
    if (Object.keys(pick).length) out.push("```json", JSON.stringify(pick, null, 2), "```");
    if (f.releaseSteps.length) out.push(`Release playbook steps (${String(obj(d.release).playbook ?? "")}): ${f.releaseSteps.join(", ")}`);
  }
  out.push("");
  if (f.carryOn) {
    out.push("## Carrying on", `The user pressed Start Fresh on the earlier Setup chat (${f.carryOn.from}). Its open proposal stays: you work in the same folder${f.carryOn.worktree ? ` (${f.carryOn.worktree})` : ""}${f.carryOn.branch ? ` on its branch ${f.carryOn.branch}` : ""}. Read that branch's commits and the earlier chat before you change anything.`, "");
  }
  out.push("## Earlier setup chats");
  if (!f.history.length) out.push("None: this is the project's first Setup chat.");
  for (const h of [...f.history].reverse()) out.push(historyLine(h));
  out.push("");
  out.push("## The user's note", f.why?.trim() || "None.");
  if (f.from) out.push("", `They came from ${SETUP_FROM_WORDS[f.from]}.`);
  if (f.opens) out.push("", "## How this chat opens", opensWords(f.opens));
  return out.join("\n");
}

/** The commit paragraph every coding chat in its own worktree is told, verbatim (project-overseer.ts
 *  codingWorktreeParagraph; a test holds the two equal). The Setup chat gets it in its hidden note instead of the visible
 *  worktree note a chat started with no message gets. Pure. */
export const setupWorktreeParagraph = (w: { branch: string; target: string }): string =>
  `You work in your own git worktree on the branch ${w.branch}. Commit your work on this branch before you end your turn: uncommitted changes can't be merged. Before you end your turn, also merge ${w.target} into your branch and resolve any conflicts.`;

async function contextFacts(projectId: string, extra: Pick<SetupContextFacts, "carryOn" | "why" | "from">): Promise<SetupContextFacts> {
  const p = readProject(projectId, { icons: false });
  const { servedByQueue, servedRule } = await import("../merge-queue/served");
  const served = await servedByQueue(p.root).catch(() => false);
  const off = await servedRule().then((r) => r.isOff(p.root)).catch(() => false);
  const target = (await targetOf(p.root)) ?? "main";
  const shown = await realGit(["show", `${target}:${CONTRACT_FILE}`], p.root);
  let definition: SetupContextFacts["definition"] = null;
  if (shown.code === 0) {
    try {
      definition = obj(JSON.parse(shown.stdout));
    } catch (err) {
      definition = err instanceof Error ? err.message : String(err);
    }
  }
  const { releaseSetupAt } = await import("./release-proposal");
  const rs = definition && typeof definition === "object" && definition.release ? await releaseSetupAt(p.root, target).catch(() => null) : null;
  return { projectId, name: p.name || p.id, root: p.root, target, served, ...(off ? { off } : {}), definition, releaseSteps: rs?.steps.map((s) => s.id) ?? [], history: setupRecordOf(projectId).history, ...extra };
}

/** The project's target branch: the merge queue's rule (the definition's merge.target, else the checkout's branch). */
async function targetOf(root: string): Promise<string | null> {
  const [{ resolveTarget }, { definitionAt }] = await Promise.all([import("../merge-queue/served"), import("../project-services/deploy-recipe")]);
  try {
    return await resolveTarget(realGit, root, (r, ref) => definitionAt(r, ref));
  } catch {
    const head = await realGit(["symbolic-ref", "--quiet", "--short", "HEAD"], root);
    return head.code === 0 ? head.stdout.trim() : null;
  }
}

// ---- the tab's read ---------------------------------------------------------------------------------------

/** One trial as the tab shows it, from its record and run. Pure. */
export function trialView(t: MergeTrial, run: MergeRun | null): SetupTrial {
  const checks: SetupTrialCheck[] = [];
  for (const s of run?.steps ?? []) {
    if (s.kind !== "check" && s.kind !== "rerun-tip") continue;
    checks.push({
      name: s.label,
      kind: s.source === "release" ? "release" : "merge",
      state: s.result === "running" ? "running" : s.result === "passed" ? "passed" : s.result === "failed" ? "failed" : s.result === "skipped" ? "skipped" : "waiting",
      durationMs: s.ms,
      run: t.run,
      step: s.id,
    });
  }
  for (const c of t.notRun ?? []) checks.push({ name: c.label, kind: "release", state: "not-run" });
  return { id: t.run, commit: t.commit, at: t.endedAt ?? t.startedAt, pass: t.verdict === "passed", state: t.verdict, ...(t.why ? { why: t.why } : {}), checks };
}

/** What the proposal is read from: the Setup branch at its head, as Git has it (never the worktree's files). */
export interface SetupBranchRead {
  branch: string;
  target: string;
  commit: string;
  /** The head's pipeline hash (observe.ts pipelineHashOf); absent: no valid definition at the head. */
  hash?: string;
  review: RuntimeRunReview | null;
}

/** The proposal from the branch's read and the queue's trials. Pure. */
export function proposalOf(b: SetupBranchRead, served: boolean, trials: readonly MergeTrial[], readRun: (id: string) => MergeRun | null, untried: string | null, files: SetupProposal["files"] = [], off = false): SetupProposal {
  const r = b.review;
  const t = trials.find((x) => x.commit === b.commit);
  const trial = t ? trialView(t, readRun(t.run)) : null;
  const problem = r?.def.state === "invalid" ? r.def.error : r?.def.state === "absent" ? `${b.branch} has no ${CONTRACT_FILE}` : r?.release?.problem;
  const why = !b.hash ? (problem ?? "its branch has no valid setup") : untried;
  return {
    branch: b.branch,
    target: b.target,
    commit: b.commit,
    served,
    ...(off ? { off: true as const } : {}),
    ...(b.hash ? { hash: b.hash } : {}),
    ...(problem ? { problem } : {}),
    services: r?.services ?? [],
    merge: r?.merge ?? null,
    ...(r?.release ? { release: r.release } : {}),
    ...(r?.deploy ? { deploy: r.deploy } : {}),
    files,
    trial,
    land: why ? { can: false, why } : { can: true },
  };
}

function setUpOf(definition: SetupContextFacts["definition"], served: boolean): SetupState {
  const d = definition && typeof definition === "object" ? definition : {};
  return { merge: served, release: !!d.release, deploy: !!d.deploy };
}

/** The project has an open Setup chat (its proposal is read from a branch that can move by itself). */
export function setupChatOpen(projectId: string): boolean {
  const done = fsWork();
  try {
    return stillOpen(setupRecordOf(projectId).current);
  } catch {
    return true;
  } finally {
    done("project setup chats read", 1);
  }
}

/** Whether the recorded chat is still the project's open one: its file here, not archived. */
function stillOpen(c: SetupCurrent | undefined): c is SetupCurrent {
  return !!c && !!c.path && existsSync(c.path) && !isArchived(c.sessionId);
}

const git1 = async (root: string, args: string[]): Promise<string> => {
  const r = await realGit(args, root);
  return r.code === 0 ? r.stdout.trim() : "";
};

/** The Setup branch's head and how many commits it has beyond the target; null when the branch is gone. */
export async function branchStateOf(root: string, branch: string, target: string): Promise<{ head: string; ahead: number } | null> {
  const head = await git1(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`]);
  if (!head) return null;
  const n = Number(await git1(root, ["rev-list", "--count", `${target}..${head}`]));
  return { head, ahead: Number.isFinite(n) ? n : 0 };
}

/** The Setup branch read at its head: its pipeline hash and review. */
async function readBranch(root: string, branch: string, target: string, head: string): Promise<SetupBranchRead> {
  const [{ branchFacts }, { branchReview }] = await Promise.all([import("../project-services/observe"), import("./playbook-review")]);
  const facts = await branchFacts(root, head).catch(() => null);
  const review = await branchReview(root, head, null, false, realGit, false, true).catch(() => null);
  return { branch, target, commit: head, ...(facts?.pipeline?.hash ? { hash: facts.pipeline.hash } : {}), review };
}

/** The open proposal of a project's Setup chat: its branch has commits beyond the target and no turn runs. */
async function openProposal(projectId: string, cur: SetupCurrent, target: string): Promise<{ read: SetupBranchRead; ahead: number } | null> {
  const root = readProject(projectId).root;
  if (!cur.branch) return null;
  const st = await branchStateOf(root, cur.branch, target);
  if (!st || st.ahead === 0) return null;
  return { read: await readBranch(root, cur.branch, target, st.head), ahead: st.ahead };
}

// ---- Needs you and the banner: the proposal as a verb playbook review (§app.project-runtime/review) -------------

const reviewCache = new Map<string, PlaybookReviewFact>();

/** The Setup chat's proposal as the attention row and the banner read it (kept from the last read); null: none. */
export function setupReviewOf(projectId: string): PlaybookReviewFact | null {
  return reviewCache.get(projectId) ?? null;
}

/** Every project's Setup proposal waiting on the operator, by its project. */
export function setupReviews(): PlaybookReviewFact[] {
  return [...reviewCache.values()];
}

function noteReview(projectId: string, cur: SetupCurrent | null, p: SetupProposal | null, since: number): void {
  const prev = reviewCache.get(projectId);
  if (!cur || !p) {
    // Needs you lists it no more: the digest's memo is dropped, so the row goes at its next read.
    if (reviewCache.delete(projectId)) attentionChanged();
    return;
  }
  const next: PlaybookReviewFact = {
    projectId,
    sessionId: cur.run,
    // Needs you lists it on the chat the user talks to now (after Start Fresh, the carry-on chat).
    path: cur.path,
    label: "Project setup",
    branch: p.branch,
    target: p.target,
    ...(p.hash ? { hash: p.hash } : {}),
    commit: p.commit,
    proposes: "pipeline",
    since,
    setup: true,
  };
  // The same proposal read again keeps its time and changes nothing Needs you shows.
  if (prev && prev.path === next.path && prev.sessionId === next.sessionId && prev.commit === next.commit && prev.hash === next.hash && prev.branch === next.branch && prev.target === next.target) return;
  reviewCache.set(projectId, next);
  attentionChanged();
}

/** Read the project's Setup chat again for Needs you and the banner (the runtime's tick and moves call it). */
export async function refreshSetupReview(projectId: string): Promise<void> {
  await readSetup(projectId).catch(() => undefined);
}

/** The Setup chat as the tabs read it (GET /api/projects/:pid/setup). */
export async function readSetup(projectId: string): Promise<SetupStatus> {
  const p = readProject(projectId, { icons: false });
  const facts = await contextFacts(projectId, {});
  const rec = setupRecordOf(projectId);
  const setUp = setUpOf(facts.definition, facts.served);
  const cur = stillOpen(rec.current) ? rec.current : null;
  let chat: SetupChatView | null = null;
  let proposal: SetupProposal | null = null;
  if (cur) {
    const { runLive } = await import("./playbook-review");
    const now = await runLive(cur.path);
    const open = now?.working ? null : await openProposal(projectId, cur, facts.target);
    if (open) {
      const wire = await import("../merge-queue/wire");
      const q = await wire.setupTrialsAt(p.root);
      const untried = await wire.setupUntriedAt(p.root, open.read.commit);
      const { changedFilesOf } = await import("../merge-queue/setup-branch");
      const files = (await changedFilesOf(realGit, p.root, facts.target, open.read.commit).catch(() => null)) ?? [];
      proposal = proposalOf(open.read, facts.served, q?.trials ?? [], q?.readRun ?? (() => null), untried, files, !!facts.off);
    }
    const state: SetupChatView["state"] = now?.working ? "working" : now?.questions ? "waiting" : proposal ? "proposed" : "idle";
    chat = {
      sessionId: cur.sessionId,
      path: cur.path,
      title: setupTitle(p.root, p.name),
      state,
      ...(now?.questions ? { questions: now.questions } : {}),
      startedAt: cur.startedAt,
      ...(cur.branch ? { branch: cur.branch } : {}),
      proposal,
      setUp,
    };
  }
  noteReview(projectId, cur, proposal, Date.now());
  const can = !p.root ? "This project has no folder." : projectArchived(projectId) ? `${p.name || p.id} is archived. Unarchive it first.` : null;
  const health = facts.served ? await landingHealth(p.root) : null;
  return { chat, setUp, can: can ? { open: false, why: can } : { open: true }, history: rec.history, opening: openingOf(facts, health) };
}

/** The opening's facts, from the target's setup (§app.project-setup/opening). Pure. */
export function openingOf(f: Pick<SetupContextFacts, "name" | "definition" | "served" | "target" | "releaseSteps">, health: { line: string } | null): SetupOpening {
  const d = f.definition && typeof f.definition === "object" ? f.definition : {};
  const checks = Array.isArray(obj(d.merge).checks) ? (obj(d.merge).checks as unknown[]).map((c) => String(obj(c).label ?? obj(c).id ?? "")).filter(Boolean) : [];
  const targets = Object.keys(obj(obj(d.deploy).targets));
  const scheme = obj(d.release).scheme;
  return {
    project: f.name,
    merge: f.served ? { target: f.target, checks, review: typeof obj(d.merge).review === "string" } : null,
    release: d.release ? { steps: f.releaseSteps.length, ...(typeof scheme === "string" && scheme ? { scheme } : {}) } : null,
    deploy: d.deploy ? { targets } : null,
    ...(health?.line ? { health: { line: health.line } } : {}),
  };
}

/** The queue's 30-day landing health line (the history summary's, so the two never disagree); null when it has none. */
async function landingHealth(root: string): Promise<{ line: string } | null> {
  try {
    const { mergeHealth } = await import("../merge-queue/digest-read");
    const h = await mergeHealth(root);
    return h?.line ? { line: h.line } : null;
  } catch {
    return null;
  }
}

// ---- Merge Branch (POST /api/projects/:pid/setup/merge) --------------------------------------------------

export const NO_SETUP_PROPOSAL = "The Setup chat proposes nothing now.";
export const SETUP_CHANGED_SINCE = "The proposed setup changed since it was shown: look again.";
export const SETUP_BRANCH_MOVED = "The branch has a newer commit than the one shown: look again.";

/** What Merge Branch on the Setup proposal needs from the server (live ones in runtime-routes.ts). */
export interface SetupMergeDeps {
  /** Land through the queue at that commit (the operator's approval); false: the queue doesn't serve the project. */
  land: (projectId: string, root: string, sessionId: string, commit: string) => Promise<boolean>;
  /** Merge the build's worktree into its target (a project the queue doesn't serve). */
  merge: (projectId: string, sessionId: string) => Promise<void>;
}

/**
 * Merge Branch on the Setup chat's proposal, the operator's alone: refused unless `hash` is the head's and `commit`
 * the head; then the land gate (a passing dry run of that head; on a served project, Land runs it first). A project the queue serves gets Land: the operator's
 * approval of that exact commit, landed by the queue; never a move of the target here. Otherwise the build's worktree
 * is merged, as Merge Branch on any run. Answers whether it was queued.
 */
export async function mergeSetup(projectId: string, hash: string, commit: string | undefined, deps: SetupMergeDeps): Promise<{ queued: boolean }> {
  const root = readProject(projectId).root;
  const rec = setupRecordOf(projectId);
  const cur = rec.current;
  const target = (await targetOf(root)) ?? "main";
  const open = cur ? await openProposal(projectId, cur, target) : null;
  if (!cur || !open) throw new OrgError(NO_SETUP_PROPOSAL, 409);
  if (!open.read.hash || open.read.hash !== hash) throw new OrgError(SETUP_CHANGED_SINCE, 409);
  if (commit && commit !== open.read.commit) throw new OrgError(SETUP_BRANCH_MOVED, 409);
  const wire = await import("../merge-queue/wire");
  const untried = await wire.setupUntriedAt(root, open.read.commit);
  // Can't tell: refused, never let through. A project the queue serves takes Land, which runs the dry run first
  // (§app.project-setup/land-gate); Merge Branch, with no line to wait in, refuses a head with no passing dry run.
  if (untried === wire.TRIAL_UNREADABLE || untried === (await import("../merge-queue/setup-branch")).SETUP_UNREADABLE) throw new OrgError(untried, 409);
  if (await deps.land(projectId, root, cur.run, open.read.commit)) return { queued: true };
  if (untried) throw new OrgError(untried, 409);
  await deps.merge(projectId, cur.run);
  return { queued: false };
}

// ---- open, reopen, Start Fresh ----------------------------------------------------------------------------

export interface OpenSetupInput {
  fresh?: boolean;
  from?: SetupFrom;
  why?: string;
  model?: string;
  thinking?: string;
}

/** What starting needs from the server (the live ones in runtime-routes.ts; tests stand them in). */
export interface SetupDeps {
  /** A coding build on its own worktree and branch, its mode given and NO first message (never a verb playbook run),
   *  nor the visible worktree note a chat started with none gets: the hidden note carries that paragraph. */
  startRun: (projectId: string, input: { title: string; model: string; thinking: string }, envelope?: Envelope) => Promise<{ sessionId: string; path: string; worktree?: { path: string; branch: string }; notPrompted?: string; held?: unknown }>;
  /** A plain chat in `cwd`, set up, with no message yet (carrying on in an earlier chat's folder). */
  startChat: (cwd: string, title: string, model?: { model: string; thinking?: string }) => Promise<{ id: string; path: string }>;
  /** Give the chat its hidden note (SETUP_NOTE) before anything else: false when it couldn't be written. */
  note: (path: string, text: string) => Promise<boolean>;
  /** Send the chat its first message (a start at once). */
  send: (path: string, text: string) => Promise<void>;
  /** Archive a chat; a refusal says why. */
  archive: (path: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** The chat's turn runs now. */
  working: (path: string) => Promise<boolean>;
  /** Remove a build's empty worktree and its branch (no commits beyond the target). */
  removeEmpty: (projectId: string, sessionId: string, branch: string) => Promise<void>;
  /** Whether the chat's playbook folder is gone (default: playbookFolderGone, below). */
  playbookGone?: (path: string) => Promise<boolean>;
  now?: () => number;
}

export const STILL_WORKING = "The Setup chat is working: wait for its turn to end (or stop it), then Start Fresh.";

export const SETUP_NOTE_UNWRITTEN = "The Setup chat started, but its instructions couldn't be written. Start Fresh to try again.";

/** The playbook folders an older chat's first message names (chats started before the folder was recorded). */
async function firstMessageDirs(path: string): Promise<string[]> {
  const { firstText, readBranch } = await import("../harness/pi/reader");
  const first = (await readBranch(path)).find((h) => h.kind === "user");
  return first ? playbookDirsIn(firstText(first) ?? "") : [];
}

const holdsPlaybook = (dir: string): boolean => PLAYBOOK_ENTRIES.some((e) => existsSync(join(dir, e)));

/**
 * Whether the chat follows a playbook folder that no longer holds a playbook: the folder recorded at its start, else
 * (an older chat) every folder its first message names, has no entry file left (a Setup chat started before Sova's own
 * playbooks moved to system-playbooks/). False when none is known or the chat can't be read.
 */
export async function playbookFolderGone(path: string, recorded?: string): Promise<boolean> {
  try {
    const dirs = recorded ? [recorded] : await firstMessageDirs(path);
    return dirs.length > 0 && dirs.every((d) => !holdsPlaybook(d));
  } catch {
    return false;
  }
}

/** The project's own setup notes, which the manual has the chat read (§app.project-setup/context). */
const ownNotesDir = (root: string): string => join(root, ".sova", "playbook-config", SETUP_PLAYBOOK_ID);

/** One hash over what the chat follows: the manual's PLAYBOOK.md and references, and the project's own setup notes. */
export async function setupManualHash(root: string, dir: string): Promise<string> {
  const { playbookHash } = await import("../merge-queue/thread");
  return playbookHash(ownNotesDir(root), dir);
}

/** The line a standing chat is told, out of view, when its manual changed since it read it (§app.project-setup/chat). */
export const setupRereadLine = (dir: string, root: string): string =>
  `The setup manual changed since you read it: read ${join(dir, "PLAYBOOK.md")} again, with the references it names (and this project's own setup notes, ${join(ownNotesDir(root), "PLAYBOOK.md")}, when it has them), before your next change.`;

/**
 * The reread line for chat `session` at its turn's start, or null: only a project's open Setup chat whose manual changed
 * since it last read it (a chat from before hashes were kept reads it once). The new hash is recorded as the line is
 * given, so it is said once. Registered with the turn-start note (merge-queue/card-note.ts).
 */
export async function setupRereadFor(session: string): Promise<string | null> {
  if (!session) return null;
  const hit = Object.entries(store.all()).find(([, r]) => r?.current?.sessionId === session);
  if (!hit) return null;
  const [projectId, r] = hit;
  const cur = r.current!;
  const root = readProject(projectId, { icons: false }).root;
  const dir = cur.playbook ?? (await firstMessageDirs(cur.path).catch(() => [] as string[])).find(holdsPlaybook);
  if (!root || !dir) return null;
  const hash = await setupManualHash(root, dir);
  if (cur.playbook && cur.playbookHash === hash) return null;
  // Saved first: two turns starting together say it once.
  const now = setupRecordOf(projectId);
  if (now.current?.sessionId !== session) return null;
  saveRecord(projectId, { ...now, current: { ...now.current, playbook: dir, playbookHash: hash } });
  return cur.playbookHash === hash ? null : setupRereadLine(dir, root);
}
setSetupNoteSource(setupRereadFor);

/** The hidden note: the playbook's head and the order to read it, then `---` and the facts. Pure. */
export function setupNoteText(playbook: { title: string; dir: string }, facts: SetupContextFacts): string {
  return `${playbookPointerText(playbook, SETUP_NOTE_WHO)}\n---\n\n${setupContext(facts)}\n`;
}

/**
 * Set Up with a Chat / Change Setup / Start Fresh (POST /api/projects/:pid/setup). The open chat is reopened. Start
 * Fresh archives it. A chat that is archived (or Start Fresh'd) leaves its branch behind: with no commits beyond the
 * target, its empty worktree and branch are removed and a new chat starts on a fresh branch; with commits, a new chat
 * carries on in its folder on that branch, and its proposal stays. Never refused as already running. An open chat whose
 * playbook folder is gone (it was started before the folder moved) is never reopened: it takes Start Fresh's path.
 */
export async function openSetup(projectId: string, input: OpenSetupInput, deps: SetupDeps, envelope?: Envelope): Promise<SetupOpened> {
  const p = readProject(projectId);
  if (projectArchived(projectId)) throw new OrgError(`${p.name || p.id} is archived. Unarchive it first.`, 409);
  const iso = () => new Date(deps.now?.() ?? Date.now()).toISOString();
  const rec = setupRecordOf(projectId);
  const cur = stillOpen(rec.current) ? rec.current : undefined;
  const fresh = !!input.fresh || (!!cur && (await (deps.playbookGone ?? ((path) => playbookFolderGone(path, cur.playbook)))(cur.path)));
  if (cur && !fresh) return { sessionId: cur.sessionId, path: cur.path, reopened: true, ...(cur.worktree && cur.branch ? { worktree: { path: cur.worktree, branch: cur.branch } } : {}) };
  const old = rec.current;
  if (cur && fresh) {
    if (await deps.working(cur.path)) throw new OrgError(STILL_WORKING, 409);
    const a = await deps.archive(cur.path);
    if (!a.ok) throw new OrgError(`The Setup chat couldn't be archived: ${a.error}`, 409);
  }
  if (old) {
    rec.history.push({ sessionId: old.sessionId, path: old.path, startedAt: old.startedAt, endedAt: iso(), why: cur && fresh ? "fresh" : "ended", ...(old.branch ? { branch: old.branch } : {}) });
    delete rec.current;
  }
  saveRecord(projectId, rec);
  const target = (await targetOf(p.root)) ?? "main";
  const st = old?.branch ? await branchStateOf(p.root, old.branch, target) : null;
  const title = setupTitle(p.root, p.name);
  const { onboardStart } = await import("./onboard");
  // The model and the host's refusals first: nothing starts when it would be refused.
  const start = await onboardStart(projectId, { playbook: SETUP_PLAYBOOK_ID, title, ...(input.model ? { model: input.model } : {}), ...(input.thinking ? { thinking: input.thinking } : {}) });
  if (start.invalid) throw new OrgError(start.invalid, 409);
  const playbook = { title: start.label, dir: start.dir ?? "" };
  const base = await contextFacts(projectId, { ...(input.why ? { why: input.why } : {}), ...(input.from ? { from: input.from } : {}) });
  const kickoff = startsAtOnce(base);
  const opens = kickoff ? ("at-once" as const) : ("quiet" as const);
  const hash = playbook.dir ? await setupManualHash(p.root, playbook.dir).catch(() => undefined) : undefined;
  // The hidden note first, then (a start at once) the one short message: the chat never runs a turn before its note.
  const brief = async (path: string, facts: SetupContextFacts) => {
    if (!(await deps.note(path, setupNoteText(playbook, facts)).catch(() => false))) throw new OrgError(SETUP_NOTE_UNWRITTEN, 409);
    if (kickoff) await deps.send(path, kickoff);
  };
  const known = { ...(playbook.dir ? { playbook: playbook.dir } : {}), ...(hash ? { playbookHash: hash } : {}) };
  // The earlier chat's branch has commits and its folder is there: the new chat carries on in it; the proposal stays.
  if (old && st && st.ahead > 0 && old.worktree && existsSync(old.worktree)) {
    const made = await deps.startChat(old.worktree, title, { model: start.model, thinking: start.thinking });
    const next: SetupCurrent = { sessionId: made.id, path: made.path, startedAt: iso(), run: old.run, ...(old.branch ? { branch: old.branch } : {}), worktree: old.worktree, ...known };
    saveRecord(projectId, { current: next, history: setupRecordOf(projectId).history });
    await brief(made.path, { ...base, carryOn: { ...(old.branch ? { branch: old.branch } : {}), worktree: old.worktree, from: old.path }, opens });
    return { sessionId: made.id, path: made.path, reopened: false, worktree: { path: old.worktree, branch: old.branch ?? "" } };
  }
  // No commits beyond the target: its empty worktree and branch go (nothing is lost), and a new chat starts.
  if (old?.branch && st && st.ahead === 0) await deps.removeEmpty(projectId, old.run, old.branch).catch(() => undefined);
  const made = await deps.startRun(projectId, { title, model: start.model, thinking: start.thinking }, envelope);
  if (made.held || !made.sessionId || !made.path) throw new OrgError("The Setup chat didn't start.", 409);
  const next: SetupCurrent = { sessionId: made.sessionId, path: made.path, startedAt: iso(), run: made.sessionId, ...(made.worktree ? { branch: made.worktree.branch, worktree: made.worktree.path } : {}), ...known };
  saveRecord(projectId, { current: next, history: setupRecordOf(projectId).history });
  await brief(made.path, { ...base, ...(made.worktree ? { worktree: { branch: made.worktree.branch, target } } : {}), opens });
  return { sessionId: made.sessionId, path: made.path, reopened: false, ...(made.worktree ? { worktree: made.worktree } : {}) };
}

/** Tests: the record file. */
export const setupRecordFileForTest = store.file;
