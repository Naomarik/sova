// Sova's chat mode engine (§chat.mode-menu/sova-runs-modes): the major modes (normal, Delegate, Create)
// and the minor modes (align, spec, vis, memory, project and personal modes) of one chat or worker,
// lifted from the hub of the pi mode extension (since removed) with no change in what the model sees: the
// same `mode` prompt section, the same hidden notes at the same moments, the same entries, the same
// tools at the same times. Only the terminal's surfaces (status line, palette, shortcuts, the align
// viewer and widget, `/mode status`, `/mode default`) are gone.
//
// Harness-neutral: the engine speaks ModePort (the runtime) and ModeCtx (one event's context), both in
// port.ts; server/harness/pi/modes.ts wires pi's events to the methods below. The pure modules (state,
// prompt, minor, align, routing, spec-guard, project-*) are the extension's own, imported, never copied,
// so an older extension and this engine read and write the same formats.
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ALIGN_NUDGE_MESSAGE,
  ALIGN_NUDGE_TEXT,
  ALIGN_STATE_MESSAGE,
  ALIGN_TOOL,
  alignStateNote,
  askRecord,
  looksLikeUncapturedPlan,
  marksChangeRequest,
  openDocsOf,
  coordinatorCardText,
  reviewRequestMessage,
  workerCardPlan,
  workerCardText,
  withRecord,
  type AlignDocument,
  type AlignReviewerSlot,
  type AlignReviewPhase,
  type LegacyAlignDoc,
} from "../../pi-config/extensions/mode/align.ts";
import type { AlignToolHost } from "../../pi-config/extensions/mode/align-tool.ts";
import { foldToolNames } from "../../pi-config/extensions/mode/slim-tools.ts";
import { reviewStartText } from "../../pi-config/extensions/mode/review-prompt.ts";
import { delegateKey, type DelegateBackend } from "../../pi-config/extensions/mode/delegate.ts";
import { CARD_RECORD_EVENT, type CardAnswer, type CardRecordAsk, MODE_WORKER_DISCOVER_EVENT, MODE_WORKER_EVENT, parseModeWorkerDiscoverEvent, WORKER_ROLE_DISCOVER_EVENT, WORKER_ROLE_EVENT, type ModeWorkerEvent } from "../../pi-config/extensions/mode/events.ts";
import {
  adoptableMinorModes,
  isMinorMode,
  MINOR_MODES,
  MINOR_SURFACES,
  normalizeMinorModes,
  parseMinorFlag,
  visToolsWanted,
  webMinorRefusal,
  workerMinorModes,
  type MinorMode,
} from "../../pi-config/extensions/mode/minor.ts";
import type { AlignEagerness, AlignStyle } from "../../pi-config/extensions/mode/align-settings.ts";
import { alignInForce, alignValues } from "../align-settings";
import { applyModeSection, buildAlignEagernessNote, buildAlignStyleNote, buildEndReviewNote, buildModeNote, buildProjectModeNote, buildSpecWriterPrompt, composePrompt, composeWorkerPrompt, DEFAULT_ROUTES, withReplyShape, workerProjectModes } from "../../pi-config/extensions/mode/prompt.ts";
import { discoverProjectModes, readProjectMode } from "../../pi-config/extensions/mode/project-discovery.ts";
import { PROJECT_MODE_PREFIX, PROJECT_MODES_DIR, projectModeArg, projectToolName, type ProjectModeListing, type ProjectModeProblem, type ProjectModeRef, type ProjectModeSnapshot, type ProjectModeTool } from "../../pi-config/extensions/mode/project-format.ts";
import { isApproved } from "../../pi-config/extensions/mode/project-tools-approval.ts";
import { projectToolDefinitions, withdrawnDefinition, type OwnedCopy, type OwnedToolRun } from "../../pi-config/extensions/mode/project-tools.ts";
import { SANDBOX_DISCOVER_EVENT, SANDBOX_STATE_EVENT } from "../../pi-config/extensions/sandbox/state.ts";
import { agentSlotReason, backendsOf, routeAll, routeNotice, routeWriter, slotNotice, usable, type ChoiceStatus, type Discovery, type ProfileRoute, type SlotRoute } from "../../pi-config/extensions/mode/routing.ts";
import { SPEC_WRITER_LABEL, specBackends, specKey } from "../../pi-config/extensions/mode/spec.ts";
import { NO_HELPER_PROFILE_FLAG, OFF_PROFILE_ID, pickableHelpers, profilesReader, resolveSubagents, type ResolvedSubagents } from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { readConnectedAccounts } from "../../pi-config/extensions/subagents/builtin-profiles.ts";
import { AGREED_STATE_ENV, AgreedWatch, roomBeside } from "../../pi-config/extensions/mode/agreed-watch.ts";
import { AGREED_PROCEDURE_FILE, CensusHook, driftNote, LANDED_FILE_ENV, SpecWriteGuard, toolText, writeLanded } from "../../pi-config/extensions/mode/spec-guard.ts";
import { endReviewOn } from "../../pi-config/extensions/mode/end-review.ts";
import {
  activeOf,
  DEFAULT_MODES,
  hasMinor,
  insideSova,
  isDefaultMode,
  loadState,
  MODE_DISCOVER_EVENT,
  MODE_NOTE_TYPE,
  MODE_STATE_EVENT,
  modeSwitch,
  orchestrates,
  parseMode,
  projectModesOf,
  webModeRefusal,
  withMinor,
  withProjectMode,
  type Mode,
  type ModeActive,
  type ModeNoteDetails,
} from "../../pi-config/extensions/mode/state.ts";
import { FIREWORKS_PROVIDER, namedModel, providerWord } from "../../shared/fireworks";
import type { OwnerState } from "./extension-modes";
import type { HiddenNote, ModeCtx, ModePort } from "./port";
import { ToolLaunch } from "./tool-launch";

/** remote/workers.ts: a session on a target announces itself; asking makes it announce again. */
const REMOTE_SESSION_EVENT = "remote:session";
const REMOTE_DISCOVER_EVENT = "remote:discover";

/** How long one backend's discovery stands (index.ts DISCOVERY_TTL_MS). */
const DISCOVERY_TTL_MS = { models: 10 * 60 * 1000, error: 60 * 1000, missing: 0 } as const;
const discoveryTtl = (discovery: Discovery): number =>
  "models" in discovery ? DISCOVERY_TTL_MS.models : discovery.missing ? DISCOVERY_TTL_MS.missing : DISCOVERY_TTL_MS.error;

/** Tools removed from the orchestrator while strict delegate is on. */
const STRICT_REMOVED_TOOLS = new Set(["edit", "write"]);

/**
 * Leaving strict: the tools strict removed go back where the snapshot had them, and every other tool stays
 * as it is now, so one activated or removed since strict began keeps its change (§chat.mode-menu/strict).
 */
function withStrictRemoved(current: readonly string[], snapshot: readonly string[]): string[] {
  const next = [...current];
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const name = snapshot[i]!;
    if (!STRICT_REMOVED_TOOLS.has(name) || next.includes(name)) continue;
    const later = snapshot.slice(i + 1).find((other) => next.includes(other));
    next.splice(later === undefined ? next.length : next.indexOf(later), 0, name);
  }
  return next;
}
/** The launch flags Sova passes per hosted session (index.ts REVIEW_FLAG, VISUALS_FLAG). */
export const REVIEW_FLAG = "adversarial-review";
export const VISUALS_FLAG = "align-visuals";
/** Set by Sova for its own machine-facing chats (the merge thread, its reviewers, the release thread): no reply shape in their mode section. */
export const REPLY_SHAPE_OFF_FLAG = "reply-shape-off";
/** Sova's own chats (the merge thread, its reviewers, release chats, the Overseer): no helper profile unless this
    computer's default file names one, never the built-in fallback the connected accounts give. The subagents
    extension reads the same flag. */
export { NO_HELPER_PROFILE_FLAG };

/** A switch's marker, without the snapshot recordSwitch adds (index.ts SwitchMarker). */
type SwitchMarker = { mode: Mode } | { minor: MinorMode; on: boolean } | { project: string; on: boolean } | { strict: boolean };
type ModeMarker = SwitchMarker & { active?: ModeActive; head?: MinorMode[]; projectHead?: ProjectModeRef[] };

/** "A", "A and B", "A, B and C". */
const choiceList = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "none") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Why a worker can't run, as a person reads it (the reviewer's card, the routing notices): the route's own reason, a
    Fireworks model and its provider by their names. The agent's copy (agentSlotReason) keeps the ids. */
const shownReason = ({ choice, reason }: ChoiceStatus): string | undefined =>
  reason?.replaceAll(choice.model, () => namedModel(choice.model)).replace(`Provider ${FIREWORKS_PROVIDER} is `, `Provider ${providerWord(FIREWORKS_PROVIDER)} is `);
/** A route as the notices about it read, its models by name. For words only: what runs, and what the agent reads, is the route itself. */
const shownRoute = <R extends SlotRoute>(route: R): R => {
  const shown = (status: ChoiceStatus): ChoiceStatus => ({ ...status, reason: shownReason(status) });
  return { ...route, use: route.use && { ...route.use, model: namedModel(route.use.model) }, primary: shown(route.primary), fallback: route.fallback && shown(route.fallback) };
};
const refsKey = (refs: readonly ProjectModeRef[]): string => refs.map((ref) => `${ref.id}@${ref.sha}`).join(",");

/** The listing with one mode's fresh read in place of what it had for that id (index.ts withListed). */
function withListed(listing: ProjectModeListing, read: ProjectModeSnapshot | ProjectModeProblem): ProjectModeListing {
  const modes = listing.modes.filter((m) => m.id !== read.id);
  const problems = listing.problems.filter((p) => p.id !== read.id);
  if ("kind" in read) {
    if (read.kind !== "no-entry" || existsSync(read.path)) problems.push(read);
  } else modes.push(read);
  const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { ...listing, modes: modes.sort(byId), problems: problems.sort(byId) };
}

/** Where a chat's modes come from: its checkout's (and, with personal modes, the user's) listing, and a fresh read of one. */
export interface ModeSource {
  listing(cwd: string): ProjectModeListing;
  /** A fresh read of `id` for a turn-on, from the folder `listing` has it in (or would). */
  read(listing: ProjectModeListing, id: string): ProjectModeSnapshot | ProjectModeProblem;
  /** Whether `copy`'s tools are approved where it came from. */
  approved(listing: ProjectModeListing, copy: Pick<ProjectModeSnapshot, "id" | "toolsHash" | "dir" | "owner">): boolean;
  /** The project root a copy's programs are told when it isn't the checkout its folder sits in (a personal mode); undefined: the default. */
  projectRoot?(copy: Pick<ProjectModeSnapshot, "dir" | "owner">, cwd: string): string | undefined;
  /** Where a copy that names an owner stands now (§chat.mode-menu/extension-mode-owner). A source without it runs none. */
  owner?(copy: OwnedCopy): OwnerState;
  /** One call of such a copy's tool: what to run now, or the refusal. */
  /** Whether the user's approvals still hold such a copy, cheaply: a reply under way asks it often. */
  held?(copy: OwnedCopy): boolean;
  ownedCall?(copy: OwnedCopy, tool: ProjectModeTool, toolName: string, signal?: AbortSignal): Promise<OwnedToolRun>;
  /** An owner's title, for the notes about its modes. */
  ownerTitle?(ext: string): string;
}

/** Today's source: the checkout's `.sova/minor-modes/` alone (index.ts). */
export const CHECKOUT_MODES: ModeSource = {
  listing: (cwd) => discoverProjectModes(cwd),
  read: (listing, id) => readProjectMode(join(listing.root!, PROJECT_MODES_DIR), id),
  approved: (listing, copy) => listing.root !== null && isApproved(listing.root, copy.id, copy.toolsHash),
};

export interface ModeEngineOptions {
  /** The agent dir (mode.json, mode-align.json, subagent profiles). */
  agentDir: string;
  /** The trusted spec tools (`<agent dir>/extensions/spec/core`). */
  specCore: () => string;
  /** Where project (and personal) modes are read. */
  modes?: ModeSource;
  /** Test-only: replaces process.env for PI_SPEC_CENSUS_HOOK and the landed file. */
  env?: NodeJS.ProcessEnv;
}

/** before_agent_start's answer: the section to write and the hidden align-state message, as index.ts returned it. */
export interface BeforeStartResult {
  message?: HiddenNote;
  systemPrompt?: string;
}

/** What agent_before_settle may answer: the nudge appended and one more request. */
export interface SettleResult {
  entries: unknown[];
  continue: true;
}

export class ModeEngine {
  readonly stateFile: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly source: ModeSource;
  private active: ModeActive;
  private head: MinorMode[] | undefined;
  private told: MinorMode[] = [];
  private guides: MinorMode[] = [];
  private projectHead: ProjectModeRef[] | undefined;
  private toldProjects: ProjectModeRef[] = [];
  private projectGuides: string[] = [];
  private snapshots = new Map<string, ProjectModeSnapshot>();
  /** The ids on in this chat that apply nothing now, and why: where their extension and the user's approvals stand (syncOwned). */
  private withheld: ReadonlyMap<string, OwnerState["state"]> = new Map();
  /** Their approved versions as syncOwned last read them: what a worker started mid-run gets, though this chat moves only between runs. */
  private ownedNow: ReadonlyMap<string, ProjectModeSnapshot> = new Map();
  private listing: ProjectModeListing = { root: null, name: "", modes: [], problems: [] };
  private sessionCwd = process.cwd();
  private sessionId = "";
  /** This chat's confinement, as its sandbox says it, and how a mode's tool runs inside it. */
  private readonly toolLaunch = new ToolLaunch({ cwd: () => this.sessionCwd, id: () => this.sessionId });
  private readonly registeredTools = new Map<string, string>();
  private running = false;
  private pick: string | undefined;
  private readonly readProfiles: ReturnType<typeof profilesReader>;
  private reviewFlag = false;
  private alignVisuals = false;
  private headStyle: AlignStyle | undefined;
  private toldStyle: AlignStyle | undefined;
  private headEagerness: AlignEagerness | undefined;
  private toldEagerness: AlignEagerness | undefined;
  private routes: readonly ProfileRoute[] = DEFAULT_ROUTES;
  private writerRoute: SlotRoute | null = null;
  private toldWriter: string | undefined;
  /** End review as the model was last told it; undefined: not known (a compaction, or a chat saved before this was kept). */
  private toldEndReview: boolean | undefined;
  /** End review as the run now under way began with it. */
  private runEndReview = true;
  /** A run is being prepared (beforeAgentStart). A run that starts without that never settles: its agent_end ends it. */
  private prepared = false;
  private woken = false;
  private discoveries: Partial<Record<DelegateBackend, Discovery>> = {};
  private readonly discoveredAt: Partial<Record<DelegateBackend, number>> = {};
  private probedKey: string | undefined;
  private inflight: { key: string; notify: boolean; done: Promise<void> } | undefined;
  private toolsSnapshot: string[] | undefined;
  private probeGeneration = 0;
  private alignDocs: AlignDocument[] = [];
  private legacyAlign: LegacyAlignDoc | null = null;
  private runAlignCalls = 0;
  private lastReplyText = "";
  private nudged = false;
  private runUserAsked = false;
  private runMarked = false;
  private workerRole = false;
  private hostPromptOptions: (() => { sections?: Record<string, string> }) | undefined;
  private remoteTarget: string | undefined;
  private alignForm: { review: boolean; visual: boolean } = { review: false, visual: false };
  private reviewRegistered = false;
  private readonly specCensus: CensusHook;
  private readonly specWrites = new SpecWriteGuard();
  /** What a worker was handed of an agreed list and its promises, and whether it changed since. */
  private readonly agreedWatch = new AgreedWatch(() => this.env[AGREED_STATE_ENV]);
  private readonly hoistedNotes = new Map<string, string[]>();
  private readonly hoistedProcedure = new Map<string, string>();
  /** The align tool's host (align-tool.ts), registered by the adapter. */
  readonly alignHost: AlignToolHost;
  /** Called once, at the first session start with the review flag on, to register `/review`. */
  onReviewNeeded: (() => void) | undefined;

  constructor(
    private readonly port: ModePort,
    private readonly opts: ModeEngineOptions,
  ) {
    this.env = opts.env ?? process.env;
    this.source = opts.modes ?? CHECKOUT_MODES;
    this.stateFile = join(opts.agentDir, "mode.json");
    this.active = activeOf(loadState(this.stateFile));
    this.readProfiles = profilesReader(opts.agentDir);
    this.specCensus = new CensusHook({ core: () => opts.specCore(), worker: () => this.workerRole, endReview: () => this.endReviewNow() });

    port.on(WORKER_ROLE_EVENT, (data) => {
      if ((data as { version?: unknown } | null)?.version === 1) this.workerRole = true;
    });
    port.emit(WORKER_ROLE_DISCOVER_EVENT, { version: 1 });

    this.alignHost = {
      docs: () => this.alignDocs,
      changed: (doc) => {
        this.alignDocs = [...this.alignDocs.filter((d) => d.id !== doc.id), doc];
        // A worker started after this call is handed the change; the switch is read at every publish, so a save needs
        // no other push.
        this.publishWorkerModes();
      },
      remoteTarget: () => this.remoteTarget,
      review: () => (this.reviewFlag ? { reviewer: () => this.reviewerSlot(), startText: reviewStartText } : undefined),
      style: () => this.alignNow().style,
      specOn: () => hasMinor(this.active, "spec"),
      putCard: (doc, cards, drops) => {
        let answer: Promise<CardAnswer> | undefined;
        port.emit(CARD_RECORD_EVENT, { version: 1, doc, cards, drops, reply: (a) => (answer = a) } satisfies CardRecordAsk);
        return answer ?? Promise.resolve({ unrecorded: "no Sova server hosts this chat" });
      },
      specProcedure: () => (this.specOn() && this.env.PI_SPEC_CENSUS_HOOK !== "0" ? this.specCensus.takeProcedure() : Promise.resolve(undefined)),
    };
  }

  /**
   * The rest of the bus: what workers get, the active state on request, the remote target and the sandbox.
   * Called by the harness after it declared the launch flags, where index.ts listened.
   */
  listen(): void {
    const port = this.port;
    port.on(MODE_WORKER_DISCOVER_EVENT, (data) => {
      const ask = parseModeWorkerDiscoverEvent(data);
      if (ask?.reply) ask.reply(this.workerModesOnRecord(ask.named));
      else if (ask) this.publishWorkerModes(ask.named);
    });
    port.on(MODE_DISCOVER_EVENT, () => this.publishActive());
    port.on(REMOTE_SESSION_EVENT, (data) => {
      const target = (data as { target?: unknown } | undefined)?.target;
      if (typeof target === "string" && target !== "") this.remoteTarget = target;
    });
    port.emit(REMOTE_DISCOVER_EVENT, { version: 1 });
    port.on(SANDBOX_STATE_EVENT, (data) => this.toolLaunch.heard(data));
    port.emit(SANDBOX_DISCOVER_EVENT, { version: 1 });
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  /** This chat's active state now (mode, strict, minor modes, project modes). */
  activeState(): ModeActive {
    return activeOf(this.active);
  }

  /** This session is a worker (the subagents marker answered). */
  isWorker(): boolean {
    return this.workerRole;
  }

  private subagents(): ResolvedSubagents {
    const s = this.readProfiles();
    return resolveSubagents(this.opts.agentDir, this.pick, s.profiles, s.default, this.port.flag(NO_HELPER_PROFILE_FLAG) === true ? null : undefined);
  }
  private readDelegate() {
    return this.subagents().delegate;
  }
  private readSpec() {
    return this.subagents().spec;
  }
  /** The Eagerness, style and Visuals in force for this chat: Settings → Alignment's one read point, over its profile. */
  private alignNow() {
    return alignValues(alignInForce(this.subagents(), this.opts.agentDir));
  }
  private alignOptions(style: AlignStyle, eagerness: AlignEagerness) {
    return { eagerness, style, visuals: this.alignVisuals };
  }
  private probedReviewer() {
    return this.reviewFlag && hasMinor(this.active, "align") && !this.workerRole ? this.subagents().reviewer : null;
  }
  private refreshPick(ctx: ModeCtx): void {
    try {
      this.pick = ctx.branch.pick();
    } catch {
      // No branch to read: keep the last pick.
    }
  }
  private writerInstruction(): string {
    return this.writerRoute ? buildSpecWriterPrompt(this.writerRoute) : "Spec writer: no worker is configured; write draft claims and evidence yourself.";
  }
  private specOn(): boolean {
    return hasMinor(this.active, "spec") && this.remoteTarget === undefined;
  }
  private censusOff(): boolean {
    return this.env.PI_SPEC_CENSUS_HOOK === "0";
  }

  // ── The prompt ───────────────────────────────────────────────────────────

  /** Adopt a command context's base prompt options (index.ts adoptHost). */
  adoptHost(get: (() => { sections?: Record<string, string> }) | undefined): void {
    if (typeof get === "function") this.hostPromptOptions = get;
  }

  /** What every `/mode` call did first: adopt the caller's base options and bring them in step. */
  private enter(ctx: ModeCtx): void {
    this.adoptHost(ctx.hostOptions());
    this.syncHostSection();
  }

  /** What workers get from now on, announced. Of a card of differences no answer counts as released here. */
  private publishWorkerModes(named: readonly string[] = []): void {
    try {
      this.port.emit(MODE_WORKER_EVENT, this.workerModes(this.alignDocs.map((doc) => withRecord(doc, undefined)), named));
    } catch {
      // Best-effort: without it, workers get no mode text.
    }
  }

  /** What the worker about to start gets, each card of differences as the record of its work has it now. */
  private async workerModesOnRecord(named: readonly string[] = []): Promise<ModeWorkerEvent> {
    const docs = this.alignDocs;
    const asked = docs.map(async (doc) => {
      if (!doc.differences || this.workerRole || (doc.phase !== "implementing" && !named.includes(doc.id))) return doc;
      const answer = doc.questions.some((q) => q.finding) ? await askRecord(this.alignHost.putCard, docs, doc) : undefined;
      return withRecord(doc, answer && "answers" in answer ? answer : undefined);
    });
    return this.workerModes(await Promise.all(asked), named);
  }

  private workerModes(docs: readonly AlignDocument[], named: readonly string[] = []): ModeWorkerEvent {
    const minors = workerMinorModes(this.active.minorModes);
    // Asked as a worker starts: one started or resumed now gets an extension's mode as it stands now, or nothing of it.
    if (!this.workerRole) this.syncOwned();
    const copies = this.workerRole
      ? []
      : projectModesOf(this.active).flatMap((ref) => {
          const copy = this.ownedNow.get(ref.id) ?? (this.withheld.has(ref.id) ? undefined : this.snapshots.get(ref.sha));
          return copy ? [copy] : [];
        });
    const projects = workerProjectModes(minors.length, copies);
    const prompt = composeWorkerPrompt(this.active, copies);
    // The plan the chat hands its workers (§chat.alignment/worker-handoff; §chat.alignment/coordinator-card):
    // standard, read at every publish, so the next worker a chat starts carries it; plans the chat named by id
    // ride on the discovery question before each start as reference only. A worker hands nothing on.
    const card = this.workerRole ? undefined : workerCardText(docs, named);
    const coordinatorCard = this.workerRole ? undefined : coordinatorCardText(docs, named);
    const plan = card === undefined && coordinatorCard === undefined ? undefined : workerCardPlan(docs, named);
    return {
      version: 1,
      minorModes: minors,
      ...(prompt === undefined ? {} : { prompt }),
      ...(projects.length > 0 ? { projectModes: projects } : {}),
      ...(card === undefined ? {} : { card }),
      ...(coordinatorCard === undefined ? {} : { coordinatorCard }),
      ...(plan === undefined ? {} : { plan }),
    };
  }

  private syncHostSection(block: string | undefined = this.modeBlock()): void {
    if (this.hostPromptOptions === undefined) return;
    let sections: Record<string, string> | undefined;
    try {
      sections = this.hostPromptOptions().sections;
    } catch {
      this.hostPromptOptions = undefined;
      return;
    }
    if (sections) applyModeSection(sections, block);
  }

  private headMinors(): MinorMode[] {
    return this.head ?? this.active.minorModes;
  }
  private headProjects(): ProjectModeRef[] {
    return this.projectHead ?? this.liveProjects();
  }
  /** The project modes that apply now: those on, less the ones withheld with their extension. */
  private liveProjects(): ProjectModeRef[] {
    return projectModesOf(this.active).filter((ref) => !this.withheld.has(ref.id));
  }

  /**
   * Bring the modes extensions bring in step with their extensions (§chat.mode-menu/extension-mode-updates): one that
   * doesn't apply (OwnerState says when) is withheld: it stays in the chat's on set, so it comes back with it. One
   * whose approved version is another than this chat's copy moves to it, between runs, with no switch off and on; until
   * then a copy the approvals no longer hold is withheld too. A changed, unapproved extension moves nothing: the
   * approved instructions stay and its tools refuse at the call.
   */
  private syncOwned(): void {
    const refs = projectModesOf(this.active);
    if (!refs.some((ref) => this.snapshots.get(ref.sha)?.owner)) {
      this.withheld = new Map();
      this.ownedNow = new Map();
      return;
    }
    const withheld = new Map<string, OwnerState["state"]>();
    const now = new Map<string, ProjectModeSnapshot>();
    const moved: string[] = [];
    for (const ref of refs) {
      const copy = this.snapshots.get(ref.sha);
      if (!copy?.owner) continue;
      let at: OwnerState | undefined;
      try {
        at = this.source.owner?.(copy);
      } catch {
        at = undefined; // It can't be read: nothing of it applies.
      }
      if (at?.state === "changed") continue;
      // Lifted below for the two that apply: `on` at once, `replaced` once this chat has moved.
      if (at?.state !== "on") withheld.set(ref.id, at?.state ?? "off");
      if (at === undefined || !("copy" in at)) continue;
      now.set(ref.id, at.copy);
      if (at.copy.sha !== ref.sha && !this.running) {
        try {
          if (!this.snapshots.has(at.copy.sha)) this.port.recordProjectCopy(at.copy);
        } catch {
          continue; // Its copy couldn't be saved: a held one stays, whose tools ask the owner anyway; another stays withheld.
        }
        this.snapshots.set(at.copy.sha, at.copy);
        this.active = { ...this.active, projectModes: projectModesOf(this.active).map((r) => (r.id === ref.id ? { id: ref.id, sha: at.copy.sha } : r)) };
        withheld.delete(ref.id);
        moved.push(ref.id);
      }
    }
    this.withheld = withheld;
    this.ownedNow = now;
    if (moved.length === 0) return;
    this.publishActive();
    for (const id of moved) this.appendSwitch({ project: id, on: true });
  }
  private copiesOf(refs: readonly ProjectModeRef[]): ProjectModeSnapshot[] {
    return refs.map((ref) => this.snapshots.get(ref.sha)).filter((copy): copy is ProjectModeSnapshot => copy !== undefined);
  }
  private activeSnapshots(): ProjectModeSnapshot[] {
    return this.copiesOf(this.liveProjects());
  }

  /** The project modes (and those of any other source) whose words and tools apply in this chat now, by id; `ext`: the extension that brings it. */
  projectsInForce(): { id: string; ext?: string }[] {
    // Asked during a reply, whose modes were settled as it began: an extension removed since is in force no more.
    return this.activeSnapshots().filter((copy) => !copy.owner || this.source.held?.(copy) === true).map((copy) => ({ id: copy.id, ...(copy.owner ? { ext: copy.owner.ext } : {}) }));
  }

  /** The `mode` section now (index.ts modeBlock): a worker's modes, or a main chat's blocks then the reply shape, which it
      has whatever its modes, unless Sova launched it without (REPLY_SHAPE_OFF_FLAG: the merge thread, its reviewers, the release thread). */
  modeBlock(): string | undefined {
    if (this.workerRole) return composeWorkerPrompt({ minorModes: this.headMinors() });
    // One read of the file, so the style and Eagerness come from the same version of it.
    const now = this.headStyle !== undefined && this.headEagerness !== undefined ? undefined : this.alignNow();
    const blocks = composePrompt(
      this.active,
      this.routes,
      this.writerRoute,
      this.headMinors(),
      this.alignOptions(this.headStyle ?? now!.style, this.headEagerness ?? now!.eagerness),
      this.copiesOf(this.headProjects()).map((copy) => copy.text),
      this.remoteTarget === undefined,
      this.endReviewNow(),
    );
    return this.port.flag(REPLY_SHAPE_OFF_FLAG) === true ? blocks : withReplyShape(blocks);
  }

  /** End review in force: a run keeps the value it began with. */
  private endReviewNow(): boolean {
    return this.running ? this.runEndReview : endReviewOn(this.opts.agentDir);
  }

  private fixHead(): void {
    if (this.head !== undefined) return;
    this.head = [...this.active.minorModes];
    this.told = [...this.head];
    this.guides = [];
    this.projectHead = this.liveProjects();
    this.toldProjects = [...this.projectHead];
    this.projectGuides = [];
    this.toldWriter = this.head.includes("spec") ? this.writerInstruction() : undefined;
    if (this.headStyle === undefined || this.headEagerness === undefined) {
      const now = this.alignNow();
      this.headStyle ??= now.style;
      this.headEagerness ??= now.eagerness;
      const aligned = this.head.includes("align") && (this.headStyle !== "default" || this.headEagerness !== "eager");
      // No prompt was sent yet: this one tells it. A reopened chat's keeps what its records say it was told.
      if (this.head.includes("spec")) this.toldEndReview = this.endReviewNow();
      if (!this.workerRole && (aligned || this.toldEndReview !== undefined)) {
        try {
          this.port.recordHead({ v: 1, style: this.headStyle, ...(this.headEagerness === "careful" ? { eagerness: this.headEagerness } : {}), ...(this.toldEndReview === undefined ? {} : { endReview: this.toldEndReview }) });
        } catch {
          // Best-effort: without it, a reopen reads this head as Default, Eager, and End review as not told yet.
        }
      }
    }
    this.toldStyle ??= this.headStyle;
    this.toldEagerness ??= this.headEagerness;
  }

  private takeNote(): HiddenNote | undefined {
    const head = this.head;
    if (head === undefined) return undefined;
    const { style, eagerness } = this.alignNow();
    const endReview = this.endReviewNow();
    const worker = this.workerRole;
    const note = worker
      ? buildModeNote(workerMinorModes(this.told), workerMinorModes(this.active.minorModes), { head: workerMinorModes(head), guides: this.guides }, null, true)
      : buildModeNote(this.told, this.active.minorModes, { head, guides: this.guides }, this.writerRoute, false, this.alignOptions(style, eagerness), this.remoteTarget === undefined, endReview);
    const instruction = this.writerInstruction();
    const routeNote =
      !worker && this.active.minorModes.includes("spec") && !head.includes("spec") && !note?.guides.includes("spec") && this.toldWriter !== instruction
        ? `Spec writer routing now applies instead of any earlier writer routing.\n\n${instruction}`
        : undefined;
    const alignGuide = note?.guides.includes("align") ?? false;
    const was = this.toldStyle ?? this.headStyle ?? "default";
    const styleNote = !worker && hasMinor(this.active, "align") && !alignGuide && was !== style ? buildAlignStyleNote(was, style) : undefined;
    const wasEagerness = this.toldEagerness ?? this.headEagerness ?? "eager";
    const eagernessNote = !worker && hasMinor(this.active, "align") && !alignGuide && wasEagerness !== eagerness ? buildAlignEagernessNote(eagerness) : undefined;
    const projectNote = worker
      ? undefined
      : buildProjectModeNote(this.toldProjects, this.liveProjects(), { head: this.projectHead ?? [], guides: this.projectGuides }, this.snapshots, (ext) => this.source.ownerTitle?.(ext) ?? ext);
    // The agreed-list paragraph is in the prompt or in a note of its own; either way a change is said once, in words
    // that replace what the chat heard before (its paragraph, or the hand-over's line).
    const saysEndReview = !worker && this.remoteTarget === undefined && this.active.minorModes.includes("spec");
    const endReviewNote = saysEndReview && !note?.guides.includes("spec") && this.toldEndReview !== endReview ? buildEndReviewNote(endReview) : undefined;
    if (!note && !routeNote && !styleNote && !eagernessNote && !endReviewNote && !projectNote) return undefined;
    if (saysEndReview) this.toldEndReview = endReview;
    if (this.active.minorModes.includes("spec")) this.toldWriter = instruction;
    const toldAlignStyle = alignGuide || styleNote !== undefined;
    if (toldAlignStyle) this.toldStyle = style;
    const toldAlignEagerness = alignGuide || eagernessNote !== undefined;
    if (toldAlignEagerness) this.toldEagerness = eagerness;
    this.told = [...this.active.minorModes];
    this.guides = normalizeMinorModes([...this.guides, ...(note?.guides ?? [])]);
    this.toldProjects = this.liveProjects();
    this.projectGuides = [...new Set([...this.projectGuides, ...(projectNote?.guides ?? [])])];
    const details: ModeNoteDetails = {
      v: 1,
      minorModes: [...this.told],
      guides: note?.guides ?? [],
      ...(this.toldProjects.length > 0 ? { projectModes: [...this.toldProjects] } : {}),
      ...(projectNote && projectNote.guides.length > 0 ? { projectGuides: projectNote.guides } : {}),
    };
    if (toldAlignStyle) Object.assign(details, { style, headStyle: this.headStyle ?? style });
    if (toldAlignEagerness) Object.assign(details, { eagerness, headEagerness: this.headEagerness ?? eagerness });
    if (saysEndReview) details.endReview = endReview;
    const content = [note?.text, projectNote?.text, routeNote, endReviewNote, styleNote, eagernessNote].filter(Boolean).join("\n\n");
    return {
      customType: MODE_NOTE_TYPE,
      // A main chat's note names its agent_ops / team_ops, as its mode section does (composePrompt).
      content: worker ? content : foldToolNames(content),
      display: false,
      details,
    };
  }

  // ── Routing (Delegate, the spec writer, the reviewer) ───────────────────────

  private recomputeRoutes(): void {
    const denial = this.port.denial();
    if (orchestrates(this.active.mode)) {
      const delegate = this.readDelegate();
      this.routes = delegate ? routeAll(delegate, this.discoveries, denial) : [];
    }
    this.writerRoute =
      (hasMinor(this.active, "spec") || this.headMinors().includes("spec")) && !this.workerRole ? routeWriter(this.readSpec(), this.discoveries, denial) : null;
  }

  private probeScope(): { key: string; backends: DelegateBackend[] } {
    const delegate = orchestrates(this.active.mode) ? (this.readDelegate() ?? undefined) : undefined;
    const spec = hasMinor(this.active, "spec") && !this.workerRole ? this.readSpec() : undefined;
    const reviewer = this.probedReviewer();
    const backends = new Set<DelegateBackend>([
      ...(delegate ? backendsOf(delegate) : []),
      ...(spec ? specBackends(spec) : []),
      ...(reviewer ? specBackends({ version: 1, writer: reviewer }) : []),
    ]);
    const key = [delegate ? delegateKey(delegate) : null, spec ? specKey(spec) : null];
    return { key: JSON.stringify(reviewer ? [...key, specKey({ version: 1, writer: reviewer })] : key), backends: [...backends] };
  }

  private probeWanted(): boolean {
    return this.probeScope().backends.length > 0;
  }

  private applyStrictTools(): void {
    const current = this.port.activeTools();
    if (this.toolsSnapshot === undefined) this.toolsSnapshot = current;
    this.port.setActiveTools(current.filter((name) => !STRICT_REMOVED_TOOLS.has(name)));
  }

  private restoreTools(): void {
    if (this.toolsSnapshot === undefined) return;
    this.port.setActiveTools(withStrictRemoved(this.port.activeTools(), this.toolsSnapshot));
    this.toolsSnapshot = undefined;
  }

  private refreshRouting(ctx: ModeCtx, notifyDegraded: boolean): Promise<void> {
    const { key, backends } = this.probeScope();
    if (this.inflight && this.inflight.key === key) {
      this.inflight.notify ||= notifyDegraded;
      return this.inflight.done;
    }
    const generation = ++this.probeGeneration;
    const run: { key: string; notify: boolean; done: Promise<void> } = { key, notify: notifyDegraded || !!this.inflight?.notify, done: Promise.resolve() };
    run.done = (async () => {
      const found = await Promise.all(backends.map(async (backend) => [backend, await ctx.discover(backend)] as const));
      if (this.inflight === run) this.inflight = undefined;
      if (generation !== this.probeGeneration || !this.probeWanted()) return;
      const now = Date.now();
      for (const [backend, discovery] of found) {
        this.discoveries = { ...this.discoveries, [backend]: discovery };
        this.discoveredAt[backend] = now;
      }
      this.probedKey = key;
      this.recomputeRoutes();
      this.syncHostSection();
      if (!run.notify) return;
      const notices = orchestrates(this.active.mode) ? this.routes.map((route) => routeNotice(shownRoute(route))).filter((line): line is string => line !== undefined) : [];
      if (notices.length > 0) ctx.notify(`Delegate routing:\n${notices.join("\n")}`, "warning");
      const writerNotice = this.writerRoute ? slotNotice(SPEC_WRITER_LABEL, shownRoute(this.writerRoute), "the agent") : undefined;
      if (writerNotice) ctx.notify(writerNotice, "warning");
    })();
    this.inflight = run;
    return run.done;
  }

  private routingStale(): boolean {
    const { key, backends } = this.probeScope();
    if (key !== this.probedKey) return true;
    const now = Date.now();
    return backends.some((backend) => {
      const discovery = this.discoveries[backend];
      return discovery === undefined || now - (this.discoveredAt[backend] ?? 0) >= discoveryTtl(discovery);
    });
  }

  private dropProbe(): void {
    ++this.probeGeneration;
    this.inflight = undefined;
  }

  private reviewerSlot(): AlignReviewerSlot | null {
    const reviewer = this.subagents().reviewer;
    if (!reviewer) return null;
    const route = routeWriter({ version: 1, writer: reviewer }, this.discoveries, this.port.denial())!;
    const primary = shownReason(route.primary);
    const why = [primary, route.fallback ? shownReason(route.fallback) : undefined].filter(Boolean).join("; ");
    return {
      use: route.use,
      via: route.via,
      retry: route.via === "primary" && route.fallback && usable(route.fallback) ? route.fallback.choice : null,
      ...(route.via === "fallback" ? { reason: primary ?? "primary unavailable" } : {}),
      ...(route.via === "none" ? { reason: `${why || "primary unavailable"}${route.fallback ? "" : "; no fallback is set"}` } : {}),
      // What the agent reads: a model the user's settings turned off is never named (the card keeps `reason`).
      ...(route.via !== "primary" ? { agentReason: agentSlotReason(route)! } : {}),
    };
  }

  // ── Switches ─────────────────────────────────────────────────────────────

  private appendSwitch(marker: SwitchMarker): void {
    const data: ModeMarker = { ...marker, active: activeOf(this.active) };
    if (this.head !== undefined && (this.head.join(",") !== this.active.minorModes.join(",") || refsKey(this.projectHead ?? []) !== refsKey(projectModesOf(this.active)))) {
      data.head = [...this.head];
      if (this.projectHead && this.projectHead.length > 0) data.projectHead = [...this.projectHead];
    }
    try {
      this.port.recordSwitch(data);
    } catch {
      // Appending is impossible before session_start; nothing else here depends on it.
    }
  }

  private publishActive(): void {
    this.port.emit(MODE_STATE_EVENT, activeOf(this.active));
  }

  /** Switch the major mode (index.ts setMode); resolves once the Delegate probe a switch into it starts has landed. */
  async setMode(next: Mode, ctx: ModeCtx): Promise<void> {
    this.enter(ctx);
    if (next === this.active.mode) return;
    const refused = webModeRefusal(next, ctx.sessionId());
    if (refused) {
      ctx.notify(`Mode not changed: ${refused}`, "warning");
      return;
    }
    const { lastMode: _left, ...rest } = this.active;
    this.active = { ...rest, ...modeSwitch(this.active, next) };
    this.publishActive();
    this.appendSwitch({ mode: next });
    this.publishWorkerModes();
    this.syncCreateGuideTool();
    if (orchestrates(next)) {
      if (this.active.strict) this.applyStrictTools();
      this.recomputeRoutes();
      this.syncHostSection();
      ctx.notify(`Mode: ${next}`, "info");
      await this.refreshRouting(ctx, true);
    } else {
      this.restoreTools();
      this.recomputeRoutes();
      this.syncHostSection();
      ctx.notify("Mode: normal", "info");
      if (this.probeWanted()) void this.refreshRouting(ctx, false);
      else this.dropProbe();
    }
  }

  /** Turn a built-in minor mode on or off (index.ts setMinor). */
  setMinor(minor: MinorMode, on: boolean, ctx: ModeCtx): void {
    this.enter(ctx);
    if (hasMinor(this.active, minor) === on) return;
    const refused = on ? webMinorRefusal(minor, ctx.sessionId()) : undefined;
    if (refused) {
      ctx.notify(`Minor mode ${minor} not turned on: ${refused}`, "warning");
      return;
    }
    this.active = withMinor(this.active, minor, on);
    this.publishActive();
    this.appendSwitch({ minor, on });
    this.publishWorkerModes();
    if (minor === "spec") this.recomputeRoutes();
    this.syncHostSection();
    if (minor === "align") this.syncAlignTool();
    if (minor === "spec") this.syncSpecReviewTool();
    if ((minor === "vis" || minor === "align") && !this.running) this.syncVisGuideTool();
    ctx.notify(`Minor mode: ${minor} ${on ? "on" : "off"}`, "info");
    if (minor === "spec") {
      if (this.probeWanted()) void this.refreshRouting(ctx, on);
      else this.dropProbe();
    }
  }

  /**
   * Turn a project (or personal, or an extension's) mode on or off (index.ts setProject). `offered`: the version (sha) the
   * switch was checked and approved for; another one is never turned on in its place. Answers why it wasn't turned on.
   */
  setProject(id: string, on: boolean, ctx: ModeCtx, offered?: string): string | undefined {
    this.enter(ctx);
    this.syncOwned();
    const current = projectModesOf(this.active).find((ref) => ref.id === id);
    // One withheld with its extension isn't on: another mode of its id may be turned on in its place.
    if ((current !== undefined && !(on && this.withheld.has(id))) === on) return;
    if (on) {
      const refuse = (why: string): string => {
        ctx.notify(`Minor mode ${id} not turned on: ${why}`, "warning");
        return `"${id}" wasn't turned on: ${why}.`;
      };
      if (this.workerRole) return refuse("a worker gets its project modes from the session that started it");
      // Read now, as the menu's is: what is offered may have changed since this chat opened.
      this.listing = this.source.listing(this.sessionCwd);
      // A chat without a checkout has only the listing's other folders (personal modes): any other id has nowhere to come from.
      if (this.listing.root === null && !this.listing.modes.some((m) => m.id === id) && !this.listing.problems.some((p) => p.id === id)) return refuse("this chat has no local checkout");
      const read = this.source.read(this.listing, id);
      const known = this.listing.modes.some((m) => m.id === id) || this.listing.problems.some((p) => p.id === id);
      this.listing = withListed(this.listing, read);
      if ("kind" in read) return refuse(read.kind === "no-entry" && !known ? `no project mode ${id} in ${this.listing.name}` : `${read.path}: ${read.error}`);
      if (offered !== undefined && read.sha !== offered) return refuse("the mode offered here changed as you turned it on. Open the menu again and check it");
      if (read.toolsHash !== "" && !this.source.approved(this.listing, read)) return refuse(read.owner ? `${id} needs approval: approve it from a Sova chat's mode menu first` : `${id} runs the project's own tools: approve it from a Sova chat's mode menu first`);
      if (!this.snapshots.has(read.sha)) {
        try {
          this.port.recordProjectCopy(read);
        } catch {
          return refuse("its copy couldn't be saved in this chat");
        }
        this.snapshots.set(read.sha, read);
      }
      this.active = withProjectMode(this.active, id, { id, sha: read.sha });
      this.syncOwned();
    } else {
      this.active = withProjectMode(this.active, id, undefined);
    }
    this.publishActive();
    this.appendSwitch({ project: id, on });
    this.publishWorkerModes();
    this.syncHostSection();
    if (!this.running) this.syncProjectTools();
    ctx.notify(`Minor mode: ${id} ${on ? "on" : "off"}`, "info");
  }

  /** Strict on or off (index.ts `/mode strict on|off`). */
  setStrict(strict: boolean, ctx: ModeCtx): void {
    this.enter(ctx);
    const changed = strict !== this.active.strict;
    if (changed) {
      this.active = { ...this.active, strict };
      this.publishActive();
      this.appendSwitch({ strict });
      if (orchestrates(this.active.mode)) {
        if (strict) this.applyStrictTools();
        else this.restoreTools();
      }
      this.syncHostSection();
    }
    const appliedNow = changed && orchestrates(this.active.mode);
    ctx.notify(`Strict mode ${strict ? "on" : "off"}${appliedNow ? ` (edit/write ${strict ? "removed from" : "restored to"} the orchestrator)` : ""}`, "info");
  }

  /** `/mode subagents <id|name>` (index.ts setSubagentProfile): a library profile or a built-in one this computer lists. */
  setSubagentProfile(arg: string, ctx: ModeCtx): void {
    this.enter(ctx);
    const { profiles: state } = this.readProfiles();
    if (state.state !== "ok") {
      ctx.notify(`Subagent profiles can't be used now: ${state.state === "malformed" ? `${state.file} is malformed` : "no profiles file"}.`, "warning");
      return;
    }
    const wanted = arg.toLowerCase();
    const choices = pickableHelpers(state.value.profiles, readConnectedAccounts(this.opts.agentDir));
    const id = wanted === OFF_PROFILE_ID ? undefined : choices.find((p) => p.id === arg || p.name.toLowerCase() === wanted)?.id;
    if (!id) {
      ctx.notify(`No profile is named "${arg}"; the profiles here are ${choiceList(choices.map((p) => p.name))}.`, "warning");
      return;
    }
    this.refreshPick(ctx);
    let entry: { customType: string; data: unknown } | null = null;
    try {
      entry = ctx.branch.pickEntry(id);
    } catch {
      entry = null;
    }
    if (entry) this.port.recordPick(entry);
    this.pick = id;
    this.recomputeRoutes();
    this.syncHostSection();
    if (this.probeWanted()) void this.refreshRouting(ctx, true);
    ctx.notify(`Subagent profile: ${this.profileLine()}`, "info");
  }

  private profileLine(): string {
    const r = this.subagents();
    const from = r.source === "pick" ? "this chat's pick" : r.source === "default" ? "the default" : "the legacy settings files";
    return `${r.name} (${from})${r.note ? ` — ${r.note}` : ""}`;
  }

  /** `/mode sync`'s replacement: adopt the base options, write the block there, republish what workers get. */
  sync(get?: () => { sections?: Record<string, string> }): void {
    this.adoptHost(get);
    this.syncHostSection();
    this.publishWorkerModes();
  }

  /** The project mode ids `/mode <id>` may name bare: those on, and the listing's usable or broken ones. */
  private projectIds(): string[] {
    const ids = new Set<string>(projectModesOf(this.active).map((ref) => ref.id));
    for (const mode of this.listing.modes) ids.add(mode.id);
    for (const problem of this.listing.problems) ids.add(problem.id);
    return [...ids];
  }

  /** Completions for typed `/mode` (index.ts, without the terminal-only arguments). */
  modeCompletions(prefix: string): { value: string; label: string }[] | null {
    const minorItems = MINOR_MODES.flatMap((minor) => [minor, `${minor} on`, `${minor} off`]);
    const usableProjects = new Set<string>([...projectModesOf(this.active).map((ref) => ref.id), ...this.listing.modes.map((m) => m.id)]);
    const projectItems = [...usableProjects].flatMap((id) => [id, `${id} on`, `${id} off`]);
    const items = [...DEFAULT_MODES, "strict on", "strict off", "subagents", ...minorItems, ...projectItems]
      .filter((value) => value.startsWith(prefix.trim()))
      .map((value) => ({ value, label: value }));
    return items.length > 0 ? items : null;
  }

  /** The usage line typed `/mode` answers with (§chat.mode-menu/typed-commands). */
  modeUsage(): string {
    return `Usage: /mode [${DEFAULT_MODES.join("|")}|strict on|strict off|subagents <profile>|${MINOR_MODES.map((minor) => `${minor} [on|off]`).join("|")}|<project mode> [on|off]|${PROJECT_MODE_PREFIX}<project mode> [on|off]]`;
  }

  /** Typed `/mode <args>` (index.ts's handler; bare, `status` and `default` answer with the usage line). */
  async modeCommand(args: string, ctx: ModeCtx): Promise<void> {
    this.enter(ctx);
    const arg = args.trim();
    if (arg === "sync") {
      this.publishWorkerModes();
      return;
    }
    if (arg === "" || arg === "status" || arg === "default") {
      ctx.notify(this.modeUsage(), "warning");
      return;
    }
    const mode = parseMode(arg);
    if (mode !== undefined) return this.setMode(mode, ctx);
    const subagentsArg = /^subagents\s+(.+)$/.exec(arg);
    if (subagentsArg) return this.setSubagentProfile(subagentsArg[1]!.trim(), ctx);
    const strictToggle = /^strict\s+(on|off)$/.exec(arg);
    if (strictToggle) return this.setStrict(strictToggle[1] === "on", ctx);
    const minorToggle = /^([a-z-]+)(?:\s+(on|off))?$/.exec(arg);
    if (minorToggle && isMinorMode(minorToggle[1])) {
      const minor = minorToggle[1];
      const on = minorToggle[2] === undefined ? !hasMinor(this.active, minor) : minorToggle[2] === "on";
      return this.setMinor(minor, on, ctx);
    }
    const projectToggle = /^(\S+)(?:\s+(on|off))?$/.exec(arg);
    if (projectToggle && !this.workerRole) this.listing = this.source.listing(this.sessionCwd);
    const projectId = projectToggle ? projectModeArg(projectToggle[1]!) : undefined;
    if (projectToggle && projectId !== undefined && (projectToggle[1]!.startsWith(PROJECT_MODE_PREFIX) || this.projectIds().includes(projectId))) {
      this.syncOwned();
      const held = this.withheld.get(projectId);
      // One that waits (its extension off, or your approval gone) isn't on: a bare name asks to turn it on, never off for good.
      const isOn = projectModesOf(this.active).some((ref) => ref.id === projectId) && (held === undefined || held === "gone" || held === "replaced");
      this.setProject(projectId, projectToggle[2] === undefined ? !isOn : projectToggle[2] === "on", ctx);
      return;
    }
    ctx.notify(`Unknown argument "${arg}". ${this.modeUsage()}`, "warning");
  }

  /** Typed `/align on|off` (the terminal's viewer, status and export are gone). */
  alignCommand(args: string, ctx: ModeCtx): void {
    this.enter(ctx);
    const arg = args.trim();
    if (arg === "on" || arg === "off") return this.setMinor("align", arg === "on", ctx);
    ctx.notify(`${arg === "" ? "" : `Unknown argument "${arg}". `}Usage: /align on|off`, "warning");
  }

  /** Typed `/review plan|implementation [al_N]` (index.ts). */
  reviewCommand(args: string, ctx: ModeCtx): void {
    const m = /^(plan|implementation|diff)(?:\s+(al_[1-9]\d*))?$/.exec(args.trim());
    if (!m) {
      ctx.notify("Usage: /review plan|implementation [al_N]", "warning");
      return;
    }
    if (!hasMinor(this.active, "align")) {
      ctx.notify("Review needs the align minor mode on (/align on)", "warning");
      return;
    }
    const phase: AlignReviewPhase = m[1] === "plan" ? "plan" : "diff";
    const open = openDocsOf(this.alignDocs);
    const id = m[2] ?? (open.length === 1 ? open[0]!.id : undefined);
    if (!id) {
      ctx.notify(open.length === 0 ? "No open alignment to review" : `Name the alignment: /review ${m[1]} ${open.map((d) => d.id).join(" | ")}`, "warning");
      return;
    }
    if (!this.alignDocs.some((d) => d.id === id)) {
      ctx.notify(`No alignment ${id} on this branch`, "warning");
      return;
    }
    this.port.sendUser(reviewRequestMessage(id, phase), !ctx.isIdle());
  }

  // ── Tools ────────────────────────────────────────────────────────────────

  private syncProjectTools(): void {
    const want = new Map<string, ProjectModeSnapshot>();
    if (!this.workerRole) for (const copy of this.activeSnapshots()) for (const tool of copy.tools) want.set(projectToolName(copy.id, tool.name), copy);
    for (const [name, copy] of want) {
      if (this.registeredTools.get(name) !== copy.sha) {
        const projectRoot = this.source.projectRoot?.(copy, this.sessionCwd);
        const definition = projectToolDefinitions(copy, {
          ...(projectRoot !== undefined ? { projectRoot } : {}),
          cwd: () => this.sessionCwd,
          ...this.toolLaunch.options,
          // An owned copy may have moved to another version since: the same owner's mode is the same mode, and the owner judges the call.
          isOn: (id) => projectModesOf(this.active).some((ref) => ref.id === id && (ref.sha === copy.sha || (copy.owner !== undefined && this.snapshots.get(ref.sha)?.owner?.ext === copy.owner.ext))),
          ...(this.source.ownedCall ? { owned: (of, tool, toolName, signal) => this.source.ownedCall!(of, tool, toolName, signal) } : {}),
        }).find((d) => d.name === name);
        try {
          if (definition) this.port.registerTool(definition);
          this.registeredTools.set(name, copy.sha);
        } catch {
          continue;
        }
      }
      this.syncTool(name, true);
    }
    const ours = new Set([...this.registeredTools.keys(), ...[...this.snapshots.values()].flatMap((copy) => copy.tools.map((tool) => projectToolName(copy.id, tool.name)))]);
    for (const name of ours) {
      if (want.has(name)) continue;
      this.syncTool(name, false);
      if (this.registeredTools.has(name) && this.registeredTools.get(name) !== "") {
        try {
          this.port.registerTool(withdrawnDefinition(name));
          this.registeredTools.set(name, "");
        } catch {
          // Its definition refuses on its own (isOn).
        }
      }
    }
  }

  private syncAlignTool(): void {
    this.syncTool(ALIGN_TOOL, hasMinor(this.active, "align"));
  }
  /** `spec_review` is a spec-mode tool, in the loadout only while Spec is on (§app.spec-lookup/spec-tool). */
  private syncSpecReviewTool(): void {
    this.syncTool("spec_review", hasMinor(this.active, "spec"));
  }
  private syncVisGuideTool(): void {
    this.syncTool(VIS_GUIDE_TOOL_NAME, visToolsWanted(this.active.minorModes, this.alignVisuals));
  }
  private syncCreateGuideTool(): void {
    this.syncTool(CREATE_GUIDE_TOOL_NAME, this.active.mode === "create");
  }

  private syncTool(tool: string, want: boolean): void {
    try {
      const fix = (tools: string[]) => (want ? (tools.includes(tool) ? tools : [...tools, tool]) : tools.filter((t) => t !== tool));
      const current = this.port.activeTools();
      const next = fix(current);
      if (next.length !== current.length) this.port.setActiveTools(next);
      if (this.toolsSnapshot !== undefined) this.toolsSnapshot = fix(this.toolsSnapshot);
    } catch {
      // Before the session exists there is no loadout to change; session_start syncs it.
    }
  }

  private syncAlignForm(): void {
    const want = { review: this.reviewFlag, visual: this.alignVisuals };
    if (want.review === this.alignForm.review && want.visual === this.alignForm.visual) return;
    this.alignForm = want;
    this.port.registerAlign(want);
  }

  private registerReview(): void {
    if (this.reviewRegistered || !this.reviewFlag) return;
    this.reviewRegistered = true;
    this.onReviewNeeded?.();
  }

  // ── Restoring ────────────────────────────────────────────────────────────

  private restoreActiveState(reason: string | undefined, ctx: ModeCtx): void {
    let next = activeOf(loadState(this.stateFile));
    next = { ...next, minorModes: adoptableMinorModes(next.minorModes) };
    let restored: ModeActive | undefined;
    try {
      restored = this.workerRole ? undefined : ctx.branch.active();
    } catch {
      restored = undefined;
    }
    if (this.workerRole) {
      // As index.ts builds it (no `version`: activeOf adds it wherever the state is published or written).
      next = { mode: "normal", strict: false, minorModes: workerMinorModes(parseMinorFlag(this.port.flag("minor"))?.minorModes ?? []) } as ModeActive;
    } else if (restored !== undefined) {
      next = restored.mode === "create" && !insideSova() ? { ...restored, mode: "delegate" } : restored;
    } else if (reason === undefined || reason === "startup") {
      const flag = this.port.flag("major");
      if (isDefaultMode(flag)) next = { ...next, mode: flag };
      const minorFlag = parseMinorFlag(this.port.flag("minor"));
      if (minorFlag) {
        const webOnly = minorFlag.minorModes.filter((minor) => MINOR_SURFACES[minor] === "web");
        next = { ...next, minorModes: minorFlag.minorModes.filter((minor) => MINOR_SURFACES[minor] !== "web") };
        if (webOnly.length > 0) ctx.notify(`--minor ${webOnly.join(", ")}: ${webOnly.map((minor) => webMinorRefusal(minor, undefined)).join("; ")}`, "warning");
        if (minorFlag.unknown.length > 0) ctx.notify(`Unknown minor mode in --minor: ${minorFlag.unknown.join(", ")} (known: ${MINOR_MODES.join(", ")})`, "warning");
      }
    }
    try {
      this.snapshots = this.workerRole ? new Map() : ctx.branch.snapshots();
    } catch {
      this.snapshots = new Map();
    }
    const runnable = projectModesOf(next).filter((ref) => this.snapshots.has(ref.sha));
    next = runnable.length > 0 ? { ...next, projectModes: runnable } : withProjectMode(next, "", undefined);
    this.active = next;
    this.publishActive();
    this.publishWorkerModes(); // Withholds what an extension that is off brought, before the head and the tools are built.
    let restoredHead: ReturnType<ModeCtx["branch"]["head"]> = { head: undefined, told: undefined, guides: [] };
    try {
      if (!this.workerRole) restoredHead = ctx.branch.head();
    } catch {
      // An unreadable branch: the head follows the active set until the next run fixes it.
    }
    this.head = restoredHead.head;
    this.told = restoredHead.told ?? [...(this.head ?? [])];
    this.guides = restoredHead.guides;
    this.projectHead = this.head === undefined ? undefined : (restoredHead.projectHead ?? []);
    this.toldProjects = this.head === undefined ? [] : (restoredHead.projectTold ?? []);
    this.projectGuides = restoredHead.projectGuides ?? [];
    this.headStyle = restoredHead.headStyle;
    this.toldStyle = restoredHead.style?.told ?? this.headStyle;
    this.headEagerness = restoredHead.headEagerness;
    this.toldEagerness = restoredHead.eagerness?.told ?? this.headEagerness;
    // By the newest note, else by the prompt already sent. Neither says: it wasn't told yet.
    this.toldEndReview = restoredHead.endReview ?? restoredHead.headEndReview;
    if (orchestrates(this.active.mode) && this.active.strict) this.applyStrictTools();
    else this.restoreTools();
    this.syncAlignTool();
    this.syncVisGuideTool();
    this.syncCreateGuideTool();
    this.syncSpecReviewTool();
    this.syncProjectTools();
    this.recomputeRoutes();
    this.syncHostSection();
    if (this.probeWanted()) void this.refreshRouting(ctx, false);
    else this.dropProbe();
  }

  private restoreAlign(ctx: ModeCtx): void {
    try {
      const fold = ctx.branch.align();
      this.alignDocs = fold.docs;
      this.legacyAlign = fold.legacy;
    } catch {
      this.alignDocs = [];
      this.legacyAlign = null;
    }
  }

  // ── pi's events, 1:1 with index.ts's handlers ────────────────────────────────

  sessionStart(reason: string | undefined, ctx: ModeCtx): void {
    this.running = false;
    let told = false;
    let agreedTold = false;
    try {
      told = ctx.branch.procedureTold();
      agreedTold = ctx.branch.procedureTold(AGREED_PROCEDURE_FILE);
    } catch {
      told = false;
      agreedTold = false;
    }
    this.specCensus.reset(told, agreedTold);
    this.agreedWatch.reset();
    this.toldWriter = undefined;
    this.reviewFlag = this.port.flag(REVIEW_FLAG) === true;
    this.registerReview();
    this.refreshPick(ctx);
    const visualsFlag = this.port.flag(VISUALS_FLAG);
    this.alignVisuals = this.workerRole ? false : visualsFlag === "on" ? true : visualsFlag === "off" ? false : this.alignNow().visuals;
    this.syncAlignForm();
    this.sessionCwd = ctx.cwd();
    this.sessionId = ctx.sessionId() ?? "";
    this.listing = this.workerRole ? { root: null, name: "", modes: [], problems: [] } : this.source.listing(ctx.cwd());
    this.restoreActiveState(reason, ctx);
    this.restoreAlign(ctx);
    // The active state published its worker text before the alignments were restored: a worker started now would
    // get a card one call old, so publish again with them.
    if (!this.workerRole) this.publishWorkerModes();
  }

  tree(ctx: ModeCtx): void {
    this.refreshPick(ctx);
    this.restoreActiveState("tree", ctx);
    this.restoreAlign(ctx);
    if (!this.workerRole) this.publishWorkerModes();
  }

  shutdown(): void {
    this.dropProbe();
    this.alignDocs = [];
    this.legacyAlign = null;
  }

  beforeAgentStart(event: { prompt?: string; systemPrompt: string; sections?: Record<string, string> }, ctx: ModeCtx): BeforeStartResult | undefined {
    this.runUserAsked = /\?\s*$/.test(event.prompt ?? "");
    this.refreshPick(ctx);
    if (orchestrates(this.active.mode) || hasMinor(this.active, "spec")) {
      const { key } = this.probeScope();
      this.recomputeRoutes();
      if (this.probeWanted() && this.routingStale()) void this.refreshRouting(ctx, this.probedKey !== undefined && key !== this.probedKey);
    }
    this.syncOwned();
    this.prepared = true;
    this.fixHead();
    this.syncVisGuideTool();
    this.syncProjectTools();
    const modeNote = this.takeNote();
    if (modeNote) this.port.note(modeNote, true);
    const block = this.modeBlock();
    this.syncHostSection(block);
    const note = hasMinor(this.active, "align") ? alignStateNote(this.alignDocs) : undefined;
    const message: BeforeStartResult = note ? { message: { customType: ALIGN_STATE_MESSAGE, content: note, display: false } } : {};
    if (event.sections) {
      applyModeSection(event.sections, block);
      return note ? message : undefined;
    }
    if (block === undefined) return note ? message : undefined;
    return { systemPrompt: `${event.systemPrompt}\n\n${block}`, ...message };
  }

  async agentStart(ctx: ModeCtx): Promise<void> {
    if (!this.running) {
      this.refreshPick(ctx);
      this.recomputeRoutes();
      this.syncOwned();
      this.runEndReview = endReviewOn(this.opts.agentDir);
      this.running = true;
      this.woken = !this.prepared;
      this.prepared = false;
      this.hoistedNotes.clear();
      this.hoistedProcedure.clear();
      if (this.specOn() && !this.censusOff()) await this.specCensus.prime(ctx.cwd());
      this.fixHead();
      const modeNote = this.takeNote();
      if (modeNote) this.port.note(modeNote, false);
    }
    this.syncHostSection();
  }

  toolExecutionStart(toolName: string, args: unknown): void {
    if (toolName === ALIGN_TOOL && marksChangeRequest(args)) this.runMarked = true;
  }

  /** index.ts's two tool_execution_end handlers, in their order: the align count, then the census close. */
  toolExecutionEnd(event: { toolName: string; toolCallId: string; isError?: boolean; result?: unknown }): void {
    if (event.toolName === ALIGN_TOOL && !event.isError) {
      const details = (event.result as { details?: { doc?: unknown; exempt?: unknown } } | undefined)?.details;
      if (details?.doc !== undefined || details?.exempt !== undefined) this.runAlignCalls++;
    }
    this.specCensus.close(event.toolCallId);
  }

  turnEnd(message: unknown): void {
    const m = message as { role?: string; content?: unknown } | undefined;
    if (!m || m.role !== "assistant" || !Array.isArray(m.content)) return;
    const blocks = m.content as { type?: string; text?: string }[];
    this.lastReplyText = blocks
      .filter((b) => b?.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n");
  }

  beforeSettle(event: { outcome?: string; entries: unknown[] }): SettleResult | undefined {
    if (!hasMinor(this.active, "align") || this.nudged || this.runAlignCalls > 0 || event.outcome !== "completed") return undefined;
    if (!this.runMarked && this.alignNow().eagerness === "careful") return undefined;
    if (!looksLikeUncapturedPlan(this.lastReplyText, { userAsked: this.runUserAsked })) return undefined;
    this.nudged = true;
    return {
      entries: [...event.entries, { type: "custom_message" as const, customType: ALIGN_NUDGE_MESSAGE, display: false, content: ALIGN_NUDGE_TEXT }],
      continue: true,
    };
  }

  /** A run the queue's wake started is over at its last message: pi never settles it. */
  agentEnd(): void {
    if (this.woken) this.running = false;
  }

  agentSettled(): void {
    this.running = false;
    this.runAlignCalls = 0;
    this.lastReplyText = "";
    this.runUserAsked = false;
    this.runMarked = false;
    this.nudged = false;
    this.syncOwned();
    this.syncVisGuideTool();
    this.syncProjectTools();
  }

  compact(): void {
    const note = hasMinor(this.active, "align") ? alignStateNote(this.alignDocs, true) : undefined;
    if (note) this.port.note({ customType: ALIGN_STATE_MESSAGE, content: note, display: false }, false);
    this.head = undefined;
    this.told = [];
    this.guides = [];
    this.projectHead = undefined;
    this.toldProjects = [];
    this.projectGuides = [];
    this.headStyle = undefined;
    this.toldStyle = undefined;
    this.headEagerness = undefined;
    this.toldEagerness = undefined;
    this.toldEndReview = undefined;
    this.specCensus.rearmProcedure();
    if (this.workerRole) this.agreedWatch.rearm();
    this.syncHostSection();
  }

  /** The background routing probe now in flight, settled: resolves once it has landed (its routes and notices
      in), at once when none runs. For tests, which otherwise could only guess when a probe is done. */
  routingSettled(): Promise<void> {
    return this.inflight?.done ?? Promise.resolve();
  }

  /** Whether the prompt head is fixed (the `context` filter drops pre-compaction notes only then; modes.ts). */
  headFixed(): boolean {
    return this.head !== undefined;
  }

  async toolCall(event: { toolCallId: string; toolName: string; input: unknown }, ctx: ModeCtx): Promise<void> {
    if (!this.workerRole) {
      try {
        ctx.branch.setAgreeSource(this.specOn());
      } catch {
        // Best-effort, as setAgreeSource is.
      }
    }
    if (!this.specOn() || this.censusOff()) return;
    await this.specWrites.before(event.toolCallId, { cwd: ctx.cwd(), toolName: event.toolName, input: event.input, signal: ctx.signal() });
    await this.specCensus.before({ id: event.toolCallId, cwd: ctx.cwd(), toolName: event.toolName, input: event.input, signal: ctx.signal() });
  }

  async toolResult(
    event: { toolCallId: string; toolName: string; input: unknown; content: unknown[]; parentToolCallId?: unknown; structuredContent?: unknown },
    ctx: ModeCtx,
  ): Promise<{ content: unknown[]; structuredContent?: unknown } | undefined> {
    if (!this.specOn() || this.censusOff()) return undefined;
    const { text: forbidden, lost } = await this.specWrites.after(event.toolCallId, { cwd: ctx.cwd(), toolName: event.toolName, input: event.input, signal: ctx.signal() });
    let commands: string[] = [];
    try {
      commands = ctx.branch.bashCommands();
    } catch {
      commands = [];
    }
    let worktreePaths: string[] = [];
    try {
      worktreePaths = ctx.branch.worktreePaths();
    } catch {
      worktreePaths = [];
    }
    const { text: census, failure, procedure } = await this.specCensus.after({
      id: event.toolCallId,
      cwd: ctx.cwd(),
      orphansSaid: lost,
      toolName: event.toolName,
      input: event.input,
      signal: ctx.signal(),
      commands,
      sessionStart: ctx.sessionStartedAt(),
      resultText: toolText(event.content),
      ...(worktreePaths.length ? { worktreePaths } : {}),
    });
    writeLanded(this.env[LANDED_FILE_ENV], this.specCensus.snapshot());
    const text = [forbidden, driftNote(event.toolName, event.input, event.content), census, failure].filter(Boolean).join("\n");
    const parent = event.parentToolCallId;
    if (typeof parent === "string" && text) this.hoistedNotes.set(parent, [...(this.hoistedNotes.get(parent) ?? []), text]);
    if (typeof parent === "string" && procedure) this.hoistedProcedure.set(parent, procedure);
    const hoisted = this.hoistedNotes.get(event.toolCallId);
    this.hoistedNotes.delete(event.toolCallId);
    const handedOver = this.hoistedProcedure.get(event.toolCallId) ?? procedure;
    this.hoistedProcedure.delete(event.toolCallId);
    const said = [[...new Set((hoisted ?? []).flatMap((t) => t.split("\n")))].join("\n"), text, handedOver ? `\n${handedOver}` : ""].filter(Boolean).join("\n");
    // Not on a call inside another: the model never reads that result.
    const agreed = this.workerRole && typeof parent !== "string" ? this.agreedWatch.note(event.toolName, event.input, ctx.cwd(), roomBeside(toolText(event.content), said)) : undefined;
    const all = [said, agreed].filter(Boolean).join("\n");
    if (!all) return undefined;
    const structured = event.structuredContent;
    return { content: [...event.content, { type: "text" as const, text: all }], ...(structured !== undefined ? { structuredContent: structured } : {}) };
  }
}

/** The guide tools' names (vis-guide-tool.ts, create-guide-tool.ts); kept here so the engine imports no tool module. */
export const VIS_GUIDE_TOOL_NAME = "vis_guide";
export const CREATE_GUIDE_TOOL_NAME = "create_guide";
