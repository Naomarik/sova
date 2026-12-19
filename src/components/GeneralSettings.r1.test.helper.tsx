// Test-side module for General's R1 render check (src/lib/settings-kit-r1-general.test.ts) and the screen's tests:
// re-exports the screen's words, view factories and editors from the shipped module, and supplies the named states and
// their fixtures built on the screen's own live screenOver over the forms R1 made. Never shipped in the app chunk.
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { ChatsFolderInfo, ChatsFolderMove, ChatsFolderPreview } from "../../shared/chats-folder";
import type { UpdateCheckResult, UpdateJob, UpdateRelease, UpdateReleaseList, UpdatesRunning, UpdatesSettings, UpdatesState, UpdateTarget } from "../../shared/protocol";
import type { ActionBinding, FormBinding } from "../../shared/settings-kit";
import type { RestartPhase } from "../lib/restart";
import { GENERAL } from "../../shared/settings/general";
import { announceCpuSaved } from "../lib/settings-forms/general";
import { noteAgentCpu } from "../lib/general-state";
import { noteChatsFolder } from "../lib/chats-folder";
import { createAction } from "../lib/settings-kit/actions";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { setUpdatesState } from "../lib/updates";
import { repairRecentField } from "../lib/general-state";
import { GENERAL_EDITORS, GENERAL_FORM_OPTIONS, GENERAL_VIEWS, generalUiSetters, screenOver } from "./GeneralSettings";
import { GENERAL_WORDS } from "../lib/settings-forms/general";

export { GENERAL_EDITORS, GENERAL_FORM_OPTIONS, GENERAL_VIEWS, GENERAL_WORDS };

export interface GeneralUi {
  restart?: Partial<{ phase: RestartPhase; late: boolean; error: string | null }>;
  updates?: Partial<{ confirming: boolean; listing: boolean; listError: string | null; readingNotes: boolean }>;
  folder?: Partial<{
    open: string | null;
    picking: boolean;
    folder: string;
    preview: ChatsFolderPreview | null;
    previewError: string | null;
    started: boolean;
    sending: boolean;
    error: string | null;
  }>;
}

/** Puts the screen's own transient state where a named state says (through the shipped module's own setters). */
function noteGeneralUi(ui: GeneralUi = {}): void {
  const s = generalUiSetters;
  s.setRestartPhase(ui.restart?.phase ?? "idle");
  s.setRestartLate(ui.restart?.late ?? false);
  s.setRestartError(ui.restart?.error ?? null);
  s.setConfirming(ui.updates?.confirming ?? false);
  s.setListing(ui.updates?.listing ?? false);
  s.setListError(ui.updates?.listError ?? null);
  s.setReadingNotes(ui.updates?.readingNotes ?? false);
  s.setDialogOpen(ui.folder?.open ?? null);
  s.setDialogPicking(ui.folder?.picking ?? true);
  s.setDialogFolder(ui.folder?.folder ?? ui.folder?.open ?? "");
  s.setDialogPreview(ui.folder?.preview ?? null);
  s.setDialogPreviewError(ui.folder?.previewError ?? null);
  s.setDialogStarted(ui.folder?.started ?? false);
  s.setDialogSending(ui.folder?.sending ?? false);
  s.setDialogError(ui.folder?.error ?? null);
  s.setPendingUpgrade(null);
}

const ISO = "2026-12-01T10:00:00Z";
const HEAD = "a".repeat(40);
const SHA = "b".repeat(40);

const running = (o: Partial<UpdatesRunning> = {}): UpdatesRunning => ({
  head: HEAD,
  startedHead: HEAD,
  version: null,
  baseVersion: "v0.3.2",
  pastBase: 86,
  branch: "master",
  kind: "developer",
  canUpgrade: true,
  whyNot: null,
  startedAt: ISO,
  canRestart: true,
  restartWhyNot: null,
  restartUnit: { manager: "systemd", name: "sova-runtime.service" },
  diskAhead: null,
  ...o,
});
const SETTINGS: UpdatesSettings = { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false };
const updates = (o: Partial<UpdatesState> = {}): UpdatesState => ({
  settings: SETTINGS,
  running: running(),
  lastCheck: null,
  checking: false,
  checksOff: false,
  nextCheckAt: null,
  job: null,
  available: false,
  autoRefusal: null,
  notesAvailable: false,
  releases: null,
  ...o,
});
const target = (o: Partial<UpdateTarget> = {}): UpdateTarget => ({
  sha: SHA,
  label: "v0.19.0",
  version: "v0.19.0",
  count: 4,
  subject: "Release v0.19.0",
  notes: null,
  notesUrl: "https://example.com/notes",
  ...o,
});
const checked = (result: UpdateCheckResult, o: Partial<UpdatesState> = {}): UpdatesState => {
  const settings = o.settings ?? SETTINGS;
  return updates({ available: true, lastCheck: { at: "2026-12-01T11:00:00Z", ok: true, source: settings.source, head: HEAD, result }, ...o });
};
const job = (o: Partial<UpdateJob> = {}): UpdateJob => ({
  id: "j1",
  kind: "developer",
  from: { sha: HEAD, label: "master" },
  to: { sha: SHA, label: "v0.19.0" },
  auto: false,
  startedAt: ISO,
  step: "downloading",
  state: "running",
  detail: null,
  logPath: "/tmp/updates/j1.log",
  endedAt: null,
  ...o,
});
const folder = (o: Partial<ChatsFolderInfo> = {}): ChatsFolderInfo => ({ path: "/home/u/chats", source: "marker", exists: true, ...o });
const move = (o: Partial<ChatsFolderMove> = {}): ChatsFolderMove => ({
  id: "m1",
  from: "/home/u/chats",
  to: "/home/u/new-chats",
  phase: "copying",
  startedAt: ISO,
  chats: 2,
  files: 14,
  bytes: 1000,
  copiedFiles: 7,
  copiedBytes: 500,
  ...o,
});
const preview = (o: Partial<ChatsFolderPreview> = {}): ChatsFolderPreview => ({ target: "/home/u/new-chats", chats: 2, files: 14, bytes: 1_200_000, free: 120_000_000_000, ...o });
const release = (tag: string, o: Partial<UpdateRelease> = {}): UpdateRelease => ({ tag, sha: SHA, date: "2026-10-14", newest: false, running: false, older: false, withdrawn: null, notesUrl: null, ...o });
const cpu = (o: Partial<AgentCpuState> = {}): AgentCpuState => ({ available: true, why: null, cores: 8, maxCores: null, inForce: null, ...o });

/** A button whose press hangs (the state shows it running and its busy words). */
const hanging = (decl: object, busy: string, question?: () => string): ActionBinding => {
  const a = createAction(decl as never, () => new Promise<never>(() => {}), pageTransport, solidCells, { busy, ...(question ? { question } : {}), disabled: () => null });
  void a.press(async () => true);
  return a;
};
const hangingCheck = () => hanging(GENERAL["general.check-now"], "Checking…");
const hangingUpgrade = () => hanging(GENERAL["general.upgrade"], "Starting…", () => "");

interface Fx {
  updates?: UpdatesState | null;
  folder?: ChatsFolderInfo | null;
  cpu?: AgentCpuState | null;
  ui?: GeneralUi;
  edit?: (forms: readonly FormBinding<any>[]) => void;
  actions?: (forms: readonly FormBinding<any>[]) => Partial<Record<string, ActionBinding>> | Promise<Partial<Record<string, ActionBinding>>>;
}

function state(shows: readonly string[], fx: Fx) {
  return {
    shows,
    async enter({ forms }: { forms: readonly FormBinding<any>[] }) {
      noteGeneralUi(fx.ui ?? {});
      setUpdatesState(fx.updates ?? null);
      noteChatsFolder(fx.folder ?? null);
      noteAgentCpu(fx.cpu ?? null);
      fx.edit?.(forms);
      const actions = await fx.actions?.(forms);
      const screen = screenOver(forms, pageTransport, actions ?? {});
      return { views: screen.views, ...(actions ? { actions } : {}) };
    },
  };
}

const updatesForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Updates")!;
const cpuForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Agents' CPU")!;
const browserForm = (forms: readonly FormBinding<any>[]) => forms.find((f) => f.label === "Sidebar and transcript")!;
const pickSource = (source: { kind: string; branch?: string; tag?: string }) => (forms: readonly FormBinding<any>[]) =>
  updatesForm(forms).field("general.update-source" as never).pick(source as never);

const RUNNING_SERVER = updates({ running: running({ startedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), diskAhead: { commits: 2, dirty: false } }) });

export const GENERAL_STATES = {
  // ---- Sidebar and transcript ----------------------------------------------------------------------------------
  "recent repaired": state(["general.recent-count#repair"], {
    edit: (forms) => {
      const f = browserForm(forms).field("general.recent-count" as never) as never as { input(raw: string): void };
      f.input("999");
      repairRecentField(f as never);
    },
  }),

  // ---- Chats folder --------------------------------------------------------------------------------------------
  "folder known": state(["general.chats-folder#path", "general.move-chats#change"], { folder: folder() }),
  "folder env": state(["general.chats-folder#path"], {
    folder: folder({ path: "/srv/chats", source: "env", env: "SOVA_CHAT_HOMES", locked: "Set by SOVA_CHAT_HOMES on this host." }),
  }),
  "folder missing": state(["general.chats-folder#path", "general.chats-folder#missing"], { folder: folder({ path: "/mnt/chats", exists: false }) }),
  "folder unknown": state(["general.chats-folder#path", "general.chats-folder#unknown"], {
    folder: folder({ path: "/home/u/.pi/agent/sova/chat-homes.json", exists: false, pointer: { file: "/home/u/.pi/agent/sova/chat-homes.json", state: "damaged" } }),
  }),
  "move running": state(["general.chats-folder#path", "general.move-chats#progress"], { folder: folder({ move: move() }) }),
  "move interrupted": state(["general.chats-folder#path", "general.move-chats#stopped", "general.move-chats#resume"], {
    folder: folder({ move: move({ phase: "interrupted" }) }),
  }),
  "move failed": state(["general.chats-folder#path", "general.move-chats#error"], { folder: folder({ move: move({ phase: "failed", error: "Not enough room in the new folder." }) }) }),
  "move done": state(["general.chats-folder#path", "general.chats-folder#moved-from"], {
    folder: folder({ move: move({ phase: "done", finishedAt: ISO }) }),
  }),
  "dialog open": state(["general.move-chats#confirm", "general.move-chats#escape", "general.move-chats#cancel-preview"], {
    folder: folder(),
    ui: { folder: { open: "/home/u/new-chats", picking: false, folder: "/home/u/chats" } },
  }),
  "dialog preview": state(
    ["general.move-chats#confirm", "general.move-chats#escape", "general.move-chats#choose-another", "general.move-chats#preview", "general.move-chats#sync-warning", "general.move-chats", "general.move-chats#cancel-preview"],
    {
      folder: folder(),
      ui: { folder: { open: "/home/u/new-chats", picking: false, folder: "/home/u/new-chats", preview: preview({ liveSync: "Dropbox" }) } },
    },
  ),
  "dialog refused": state(["general.move-chats#refused", "general.move-chats#confirm"], {
    folder: folder(),
    ui: { folder: { open: "/home/u/chats/inner", picking: false, folder: "/home/u/chats/inner", preview: preview({ target: "/home/u/chats/inner", chats: 1, files: 2, bytes: 100, free: null, refusal: "That folder is inside the chats folder." }) } },
  }),
  "dialog moving": state(
    ["general.move-chats#confirm", "general.move-chats#escape", "general.move-chats#copying", "general.move-chats#cancel"],
    {
      folder: folder({ move: move() }),
      ui: { folder: { open: "/home/u/new-chats", picking: false, folder: "/home/u/new-chats", started: true } },
    },
  ),
  "dialog done": state(["general.move-chats#confirm", "general.move-chats#done"], {
    folder: folder({ move: move({ phase: "done", finishedAt: ISO }) }),
    ui: { folder: { open: "/home/u/new-chats", picking: false, folder: "/home/u/new-chats", started: true } },
  }),
  "dialog cancelled": state(["general.move-chats#confirm", "general.move-chats#cancelled"], {
    folder: folder({ move: move({ phase: "cancelled", finishedAt: ISO }) }),
    ui: { folder: { open: "/home/u/new-chats", picking: false, folder: "/home/u/new-chats", started: true } },
  }),

  // ---- Agents' CPU ---------------------------------------------------------------------------------------------
  "agent cpu on": state(["general.agent-cpu", "general.agent-cpu#merge-queue-note"], { cpu: cpu({ maxCores: 4, inForce: 4 }) }),
  "agent cpu drift": state(["general.agent-cpu", "general.agent-cpu#merge-queue-note", "general.agent-cpu#drift"], { cpu: cpu({ maxCores: 4, inForce: 2 }) }),
  "agent cpu unavailable": state(["general.agent-cpu", "general.agent-cpu#merge-queue-note"], {
    cpu: cpu({ available: false, why: "Only Sova's installed service sets this; this copy runs outside a systemd service." }),
  }),
  "agent cpu saved off": state(["general.agent-cpu", "general.agent-cpu#announce"], {
    cpu: cpu(),
    edit: () => announceCpuSaved({ maxCores: null, cores: 8 }),
  }),

  // ---- Server --------------------------------------------------------------------------------------------------
  "server running": state(["general.server", "general.version", "general.restart"], { updates: RUNNING_SERVER }),
  "restart confirm": state(["general.restart#confirm", "general.restart#now", "general.restart#cancel"], {
    updates: RUNNING_SERVER,
    ui: { restart: { phase: "confirm" } },
  }),
  "restart waiting": state(["general.restart", "general.restart#waiting", "general.restart#wait-rule"], {
    updates: RUNNING_SERVER,
    ui: { restart: { phase: "waiting" } },
  }),
  "restart late": state(["general.restart", "general.restart#waiting", "general.restart#wait-rule", "general.restart#not-back"], {
    updates: RUNNING_SERVER,
    ui: { restart: { phase: "waiting", late: true } },
  }),
  "restart error": state(["general.restart", "general.restart#error"], {
    updates: RUNNING_SERVER,
    ui: { restart: { error: "Couldn't restart Sova: the service didn't answer. Nothing was restarted." } },
  }),
  "restart no service": state(["general.restart#unavailable"], {
    updates: updates({ running: running({ restartUnit: null, canRestart: false, restartWhyNot: null }) }),
  }),
  "restart upgrading": state(["general.restart#unavailable", "general.restart", "general.upgrade#progress"], {
    updates: updates({ running: running(), job: job({ step: "building" }) }),
  }),

  // ---- Updates -------------------------------------------------------------------------------------------------
  "updates not checked": state(["general.check-now#status", "general.check-now", "general.auto-check", "general.auto-upgrade"], { updates: updates() }),
  "updates checks off": state(["general.check-now#status", "general.check-now"], { updates: updates({ checksOff: true }) }),
  "updates checking": state(["general.check-now#status", "general.check-now"], {
    updates: updates({ checking: true }),
    actions: () => ({ "general.check-now": hangingCheck() }),
  }),
  "check error": state(["general.check-now#status", "general.check-now", "general.check-now#error"], {
    updates: updates(),
    actions: async () => {
      const a = createAction(
        GENERAL["general.check-now"] as never,
        async () => ({ status: "failed", message: "Couldn't check for updates. Nothing was changed.", partial: false }),
        pageTransport,
        solidCells,
        { disabled: () => null },
      );
      await a.press(async () => true);
      return { "general.check-now": a };
    },
  }),
  "offer available": state(["general.upgrade", "general.version#release-notes", "general.check-now#status"], {
    updates: checked({ state: "available", target: target() }),
  }),
  "offer changes": state(["general.upgrade", "general.version#release-notes"], {
    updates: checked({ state: "available", target: target({ label: "feat/x", version: null, count: 12, subject: "Fix it", notesUrl: "https://example.com/compare" }) }, { settings: { source: { kind: "master" }, autoCheck: true, autoUpgrade: false } }),
  }),
  "upgrade confirm": state(["general.upgrade#confirm", "general.upgrade#now"], {
    updates: checked({ state: "available", target: target() }),
    ui: { updates: { confirming: true } },
  }),
  "upgrade starting": state(["general.upgrade#now"], {
    updates: checked({ state: "available", target: target() }),
    ui: { updates: { confirming: true } },
    actions: () => ({ "general.upgrade": hangingUpgrade() }),
  }),
  "back confirm": state(["general.upgrade#confirm-back", "general.upgrade#back-now", "general.version#read-notes"], {
    updates: checked(
      { state: "back", target: target({ label: "v0.18.2", version: "v0.18.2", count: null, subject: null, notesUrl: null }), leaving: ["v0.19.0", "v0.18.3"], predates: false, message: "" },
      { available: false, notesAvailable: true, running: running({ kind: "installer", version: "v0.19.0", branch: null, pastBase: 0 }) },
    ),
    ui: { updates: { confirming: true } },
  }),
  "back starting": state(["general.upgrade#back-now"], {
    updates: checked(
      { state: "back", target: target({ label: "v0.18.2", version: "v0.18.2", count: null, subject: null, notesUrl: null }), leaving: ["v0.19.0", "v0.18.3"], predates: false, message: "" },
      { available: false, notesAvailable: true, running: running({ kind: "installer", version: "v0.19.0", branch: null, pastBase: 0 }) },
    ),
    ui: { updates: { confirming: true } },
    actions: () => ({ "general.upgrade": hangingUpgrade() }),
  }),
  "job running": state(["general.upgrade#progress"], { updates: updates({ job: job() }) }),
  "job failed": state(["general.upgrade#failed"], {
    updates: updates({ job: job({ state: "failed", step: "building", detail: "The build failed.", auto: true, endedAt: new Date().toISOString() }) }),
  }),
  "last upgrade": state(["general.version#last-upgrade", "general.version#upgrade-notice"], {
    updates: updates({
      running: running({ kind: "installer", version: "v0.19.0", branch: null, pastBase: 0 }),
      job: job({ state: "succeeded", step: "done", back: true, to: { sha: SHA, label: "v0.18.2" }, settingsCopy: "/home/u/.pi/agent/sova/updates/before-j1", endedAt: new Date().toISOString() }),
    }),
  }),
  withdrawn: state(["general.version#withdrawn"], {
    updates: checked({
      state: "withdrawn",
      tag: "v0.19.0",
      why: "data loss",
      at: ISO,
      target: target({ label: "v0.18.3", version: "v0.18.3", count: null, subject: null, notesUrl: null }),
      message: "v0.19.0 is back on v0.18.3.",
    }),
  }),
  "held withdrawn": state(["general.version#held-withdrawn"], {
    updates: checked(
      { state: "hold-withdrawn", tag: "v0.18.2", why: "data loss", at: ISO, target: target({ count: null, subject: null, notesUrl: null }), message: "v0.19.0 is the newest release you can move to." },
      { available: false, settings: { source: { kind: "release", tag: "v0.18.2" }, autoCheck: true, autoUpgrade: false } },
    ),
  }),
  "auto refused": state(["general.auto-upgrade#refused"], { updates: updates({ autoRefusal: "v0.19.0 was put back last time, so it isn't installed again automatically. Upgrade by hand to try it again." }) }),
  "notes available": state(["general.version#built-in-notes"], { updates: updates({ notesAvailable: true }) }),
  "release list": state(["general.update-source", "general.update-source#release", "general.update-source#listing", "general.auto-upgrade"], {
    updates: updates({
      releases: {
        at: ISO,
        releases: [release("v0.19.0", { newest: true }), release("v0.18.2", { running: true, date: "2026-09-01" }), release("v0.17.0", { withdrawn: { why: "bad build", at: ISO }, date: "2026-08-01" })],
      } satisfies UpdateReleaseList,
    }),
    edit: pickSource({ kind: "release", tag: "" }),
  }),
  "release listing": state(["general.update-source", "general.update-source#listing"], {
    updates: updates({ releases: null }),
    ui: { updates: { listing: true } },
    edit: pickSource({ kind: "release", tag: "" }),
  }),
  "release no release": state(["general.update-source", "general.update-source#listing", "general.update-source#no-release"], {
    updates: updates({ releases: { at: ISO, releases: [] } }),
    edit: pickSource({ kind: "release", tag: "" }),
  }),
  "release error": state(["general.update-source", "general.update-source#listing", "general.update-source#list-error"], {
    updates: updates({ releases: null }),
    ui: { updates: { listError: "the repository isn't reachable" } },
    edit: pickSource({ kind: "release", tag: "" }),
  }),
  "branch source": state(["general.update-source"], {
    updates: updates(),
    edit: pickSource({ kind: "branch", branch: "feat/x" }),
  }),
} as const;
