import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { isServer, Portal } from "solid-js/web";
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { ChatsFolderInfo, ChatsFolderMove, ChatsFolderPreview } from "../../shared/chats-folder";
import type { UpdateNotes, UpdatesRunning, UpdatesState, UpdateStep, UpdateTarget } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, FormStatus, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { GENERAL } from "../../shared/settings/general";
import type { WholeRule } from "../../shared/form-rules";
import type { Action } from "../../shared/settings/declare";
import { BRANCH_PART, GENERAL_FORM_OPTIONS, GENERAL_WORDS, releaseTagChoices, TAG_PART } from "../lib/settings-forms/general";
import { agentCpuForm, browserForm, chatHomesForm, contextForm, endReviewForm, teamBriefingForm, updatesForm } from "../lib/general-draft";
import { agentCpuInfo } from "../lib/general-state";
import { coresWord, driftLine, firstCeiling, MERGE_QUEUE_HINT } from "../lib/agent-cpu";
import { cancelChatsFolderMove, moveChatsFolder, previewChatsFolder } from "../lib/api";
import {
  chatsFolderInfo,
  folderUnknown,
  folderWarning,
  liveSyncWarning,
  MOVE_CHATS_QUESTION,
  moveFraction,
  moveProgressLine,
  moveRunning,
  noteChatsFolder,
  previewLine,
  refreshChatsFolder,
} from "../lib/chats-folder";
import { relativeTime, tildePath } from "../lib/format";
import type { IconName } from "../lib/icon-names";
import { openMarkdown } from "../lib/markdown-viewer";
import {
  healthStartedAt,
  NO_SERVICE_HINT,
  restartedLine,
  restartBlockView,
  restartConfirmText,
  runsLabel,
  serviceCheckCommand,
  UPGRADE_HINT,
  upgradeConfirmText,
  waitForRestart,
  type RestartPhase,
} from "../lib/restart";
import { createAction } from "../lib/settings-kit/actions";
import { createDisclosure } from "../lib/settings-kit/disclosures";
import { route } from "../lib/settings-kit/http";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import {
  goBackConfirm,
  goBackLabel,
  goBackWhyNot,
  KIND_LABEL,
  offerOf,
  recentJob,
  refreshUpdates,
  resultLine,
  runningLine,
  sameSource,
  settingsAttention,
  setUpdatesState,
  sourceName,
  upgradedLine,
  upgradeLabel,
  updatesState,
  withdrawnTitle,
} from "../lib/updates";
import { announce, copyText, home, toast } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/general";
import { PageView, type PageWords } from "./form/page";
import { ChoiceSelectSurface } from "./form/choice-select";
import { DisclosureRow } from "./form/disclosure-row";
import { NumberRow, SwitchRow, TextRow } from "./form/rows";
import { ChoiceFromRow } from "./form/choice-from";
import { ButtonRow } from "./form/button-row";
import { NUMBER_ROW_DRAWER } from "./form/number-row";
import { Steps } from "./form/steps";
import { StatusPanel, type StatusTone } from "./form/status-panel";
import { FolderPicker } from "./FolderPicker";
import { Banner, CopyButton, trapFocus } from "./ui";
import "./GeneralSettings.css";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
const clause = (text: string): string => text.trim().replace(/[.!]+$/, "");
const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
/**
 * A placement or step of a declared action (its parity part `<base>#<part>`): the declaration's own fields under the
 * part's id and label, with no question of its own (it acts where its row already is). Never a cast: the kit maker
 * takes the declaration as it is drawn here.
 */
function partAction(base: Action, id: string, label: string): Action {
  const { confirm: _confirm, confirmBy: _by, confirmOptions: _options, confirmGate: _gate, ...rest } = base;
  return { ...rest, id, label };
}
/** The folder holding `p`: where Change… starts browsing, beside the chats folder in force. */
const parentOf = (p: string): string => p.replace(/\/[^/]+\/?$/, "") || "/";

const SWITCH_HINT = "Off by default. On, all agents together, with their background jobs, project services and the merge queue's checks, may use at most the cores you set. The Sova server isn't limited.";

// ---- The screen's own UI state (module signals: one General screen at a time; R1's named states set them) --------

// The screen's own UI state: one General screen at a time. The shipped module owns the state and its setters; R1's
// named states and fixtures live in GeneralSettings.r1.test.helper.tsx, never here.
const [restartPhase, setRestartPhase] = createSignal<RestartPhase>("idle");
const [restartLate, setRestartLate] = createSignal(false);
/** Closing the screen stops the restart wait (GEN-080): set by GeneralPanel's cleanup, cleared on its mount. */
let restartStopped = false;
const [listing, setListing] = createSignal(false);
const [listError, setListError] = createSignal<string | null>(null);
const [readingNotes, setReadingNotes] = createSignal(false);
const [dialogOpen, setDialogOpen] = createSignal<string | null>(null);
const [dialogPicking, setDialogPicking] = createSignal(true);
const [dialogFolder, setDialogFolder] = createSignal("");
const [dialogPreview, setDialogPreview] = createSignal<ChatsFolderPreview | null>(null);
const [dialogPreviewError, setDialogPreviewError] = createSignal<string | null>(null);
const [dialogStarted, setDialogStarted] = createSignal(false);
const [dialogSending, setDialogSending] = createSignal(false);
const [pendingUpgrade, setPendingUpgrade] = createSignal<{ target: string; back: boolean } | null>(null);
/** Bumped when a visit starts or ends: an old visit's restart wait stops for good, even after a new visit opens. */
let restartVisit = 0;
/** Ends the current restart wait's health read at once when the visit ends (so the action finishes, never stays busy). */
let stopRestartHealth: (() => void) | null = null;

/**
 * Clears General's own temporary UI state (GEN-080, the desk's visit rule): called when a visit starts and when it ends
 * (leaving General or closing Settings), so a restart wait, the move dialog with its listing and errors, notes reading
 * and a pending upgrade never carry over to the next visit.
 */
export function resetGeneralVisit(): void {
  restartVisit++;
  restartStopped = true;
  stopRestartHealth?.();
  stopRestartHealth = null;
  setRestartPhase("idle");
  setRestartLate(false);
  setListing(false);
  setListError(null);
  setReadingNotes(false);
  setDialogOpen(null);
  setDialogPicking(true);
  setDialogFolder("");
  setDialogPreview(null);
  setDialogPreviewError(null);
  setDialogStarted(false);
  setDialogSending(false);
  setPendingUpgrade(null);
}

/** The screen's own state setters, for the live actions and the screen's tests (the fixtures live in a test helper). */
export const generalUiSetters = {
  setRestartPhase,
  setRestartLate,
  stopRestartWait: (on: boolean): void => void (restartStopped = on),
  setListing,
  setListError,
  setReadingNotes,
  setDialogOpen,
  setDialogPicking,
  setDialogFolder,
  setDialogPreview,
  setDialogPreviewError,
  setDialogStarted,
  setDialogSending,
  setPendingUpgrade,
} as const;

/**
 * Lists the releases this copy can install (POST /api/updates/releases), once: while it runs the Release row says so,
 * and a failure is said there and not asked again by itself, only when a source is picked again or on the next visit.
 */
export async function listReleases(t: Transport): Promise<void> {
  if (listing() || listError() !== null) return;
  setListing(true);
  try {
    const a = await route<UpdatesState>(t, "/api/updates/releases", { method: "POST" });
    if (!a.ok) throw new Error(a.message);
    setUpdatesState(a.body);
  } catch (err) {
    setListError(sentence(errText(err)));
  } finally {
    setListing(false);
  }
}

// ---- The composite parts of Update from and Agents' CPU (made once: the form binds each part once) -------------

/** 1 to the computer's cores: the rule follows the last answer's core count (4096 until read, as the declaration). */
const CPU_CORES_RULE: WholeRule = {
  kind: "whole",
  label: "Cores",
  min: 1,
  get max() {
    return Math.max(1, agentCpuInfo()?.cores ?? 4096);
  },
};

const CPU_ENABLED: PartSpec<number | null, boolean> = {
  key: "enabled",
  label: "Limit agents' CPU",
  kind: "switch",
  read: (whole) => typeof whole === "number",
  toValue: (whole, on) => (on ? (typeof whole === "number" ? whole : firstCeiling(agentCpuInfo()?.cores ?? 1)) : null),
};

const CPU_CORES: PartSpec<number | null, number> = {
  key: "cores",
  label: "Agents may use at most",
  kind: "number",
  rule: CPU_CORES_RULE,
  read: (whole) => (typeof whole === "number" ? whole : undefined),
  toValue: (_, n) => n,
};

// ---- Bespoke G3 editors ---------------------------------------------------------------------------------------

/** Agents' CPU: the one declared ceiling, drawn as its switch and (when on) its number, both parts of its field. */
export function AgentCpuEditor(p: EditorProps<"general.agent-cpu">): JSX.Element {
  const field = p.fields["general.agent-cpu"];
  const form = field.form;
  const part = <P,>(spec: PartSpec<number | null, P>): PartBinding<P> => p.part("general.agent-cpu", spec);
  // While the ceiling's own save runs both controls are off with the saving reason (GEN-032, Kit item 119): the wrapped
  // part binding reports it, so the switch and the number box draw aria-disabled and ignore input. The save belongs to
  // the whole ceiling, so its result is said once on general.agent-cpu#failed (Kit item 94), never on each part row.
  const saving = (): boolean => form.saving() || field.atOnce()?.state === "saving";
  const wrap = <P,>(base: PartBinding<P>): PartBinding<P> => ({
    ...base,
    disabled: () => base.disabled() ?? (saving() ? "Saving…" : null),
    atOnce: () => null,
  });
  const enabled = wrap(part(CPU_ENABLED));
  const cores = wrap(part(CPU_CORES));
  const info = (): AgentCpuState | null => (form.loaded() ? agentCpuInfo() : null);
  const on = (): boolean => {
    const v = field.value();
    if (typeof v === "number") return true;
    if (v === null) return !field.dirty() && typeof info()?.maxCores === "number";
    return false;
  };
  const busy = (): boolean => !filed().loaded() && filed().loadError() === null;
  const filed = (): FormStatus => form;
  const failure = (): string | null => {
    const s = field.atOnce();
    return s?.state === "failed" ? s.failure.message : null;
  };
  const drift = (): string | null => {
    const s = agentCpuInfo();
    return s && form.loaded() ? driftLine(s) : null;
  };
  const words = {
    get hint() {
      return info()?.available !== false ? SWITCH_HINT : undefined;
    },
  };
  return (
    <div class="settings-general-notes" data-item="general.agent-cpu" aria-busy={busy() ? "true" : undefined}>
      <div class="form-list">
        <SwitchRow field={enabled} copy={words} />
        <Show when={on()}>
          <NumberRow field={cores} copy={{ unit: `of ${coresWord(info()?.cores ?? 1)}` }} />
        </Show>
      </div>
      <Show when={failure()}>
        {(m) => (
          <p class="field-error" id="setting-general.agent-cpu-failed" role="alert" data-item="general.agent-cpu#failed">
            {sentence(m())}
          </p>
        )}
      </Show>
      <Show when={drift()}>{(d) => <p class="field-hint" data-item="general.agent-cpu#drift">{d()}</p>}</Show>
      <p class="field-hint" data-item="general.agent-cpu#merge-queue-note">
        {MERGE_QUEUE_HINT}
      </p>
      <span class="visually-hidden" data-item="general.agent-cpu#announce" />
    </div>
  );
}

const SOURCE_OPTIONS = [
  ["stable", "Stable releases"],
  ["master", "Latest changes (master)"],
  ["branch", "A branch"],
  ["release", "A specific release"],
] as const;

/**
 * The Updates form, one list (G3, GEN-064…GEN-075). Update from is a select over the four sources, each picking its own
 * value of the declared field; Branch is a kit text row over its part, and Release the kit's select over its tag part
 * through Kit 67's choicesFrom row and the page's release-choices view, or a row that says why there is no list. A
 * stored tag outside the live list draws as its raw, selected #outside option.
 *
 * Upgrade automatically is off with today's note while the draft's source is a held release, and off with the copy's
 * own reason on a check-only copy (GEN-075, as today). The kit row has no screen-driven enabled condition: the field
 * binding is wrapped so it is disabled with its reason and drawn unchecked while holding, and its pick is ignored
 * while held or check-only.
 */
export function UpdatesEditor(p: EditorProps<"general.update-source" | "general.auto-check" | "general.auto-upgrade">): JSX.Element {
  const field = p.fields["general.update-source"];
  const upgrade = p.fields["general.auto-upgrade"];
  const form = field.form as unknown as FormBinding<any>;
  const part = <P,>(spec: PartSpec<any, P>): PartBinding<P> => p.part("general.update-source", spec as never);
  const value = (): { kind: string; tag?: string } => field.value() ?? { kind: "stable" };
  const kind = () => value().kind;
  const tag = () => (kind() === "release" ? (value().tag ?? "") : "");
  const readBusy = () => !form.loaded() && form.loadError() === null;
  const releases = () => updatesState()?.releases;
  const listed = () => (releases()?.releases.length ?? 0) > 0;
  const failedList = () => listError() ?? releases()?.error ?? null;
  const tagPart = part(TAG_PART);
  const branchPart = part(BRANCH_PART);
  const pickSource = (key: string): void => {
    if (key === kind()) return;
    field.pick((key === "branch" ? { kind: "branch", branch: "" } : key === "release" ? { kind: "release", tag: "" } : { kind: key }) as never);
    // A new pick asks for the releases again. After the pick: cleared before it, leaving a refused list would ask too.
    setListError(null);
  };
  const releaseCopy = {
    choicesFrom: "release-choices",
    as: "select" as const,
    get hint() {
      const why = goBackWhyNot(updatesState()?.running.kind ?? "installer");
      const base = "The 10 newest releases this copy can install. Saving holds the one you choose; it installs nothing.";
      return why ? `${base} ${why}` : base;
    },
  };

  const holds = (): boolean => kind() === "release";
  const copyWhyNot = (): string | null => {
    const r = updatesState()?.running;
    return r && !r.canUpgrade ? (r.whyNot ?? "This copy can't upgrade itself.") : null;
  };
  const why = (): string | null => (holds() ? "Off while you hold a release." : copyWhyNot());
  const shownUpgrade: FieldBinding<boolean> = {
    ...upgrade,
    disabled: () => upgrade.disabled() ?? why(),
    value: () => (holds() ? false : upgrade.value()),
    pick: (v) => {
      if (holds() || updatesState()?.running.canUpgrade === false) return;
      upgrade.pick(v);
    },
  };
  const upgradeCopy = {
    get hint() {
      return holds() ? undefined : "When a check finds an update, we install it and restart Sova. Chats keep running and move to the new code when they're idle.";
    },
  };
  return (
    <div class="form-list">
      <div data-item="general.update-source" aria-busy={readBusy() ? "true" : undefined}>
        <ChoiceSelectSurface
          field={field}
          options={() => SOURCE_OPTIONS.map(([key, label]) => ({ key, label, mark: `general.update-source#${key}`, selected: kind() === key }))}
          onPick={pickSource}
          hint={() => "Always Sova's own repository. Changing it installs nothing."}
        />
        <Show when={kind() === "branch"}>
          <TextRow field={branchPart} copy={{ placeholder: "feat/name", hint: "Save Changes looks it up in Sova's repository." }} />
          {/* A blank branch is said as soon as A branch is picked; a typed one the field refuses says so itself. */}
          <Show when={branchPart.problem() === null && form.problem()}>
            {(pr) => (
              <p class="field-error settings-updates-row-error" data-item="general.update-source#problems">
                {pr().replace(/^Updates: /, "")}
              </p>
            )}
          </Show>
        </Show>
        <Show when={kind() === "release"}>
          <div data-item="general.update-source#listing">
            <Show
              when={listed()}
              fallback={
                <div class="form-row">
                  <div class="form-row-text">
                    <span class="form-row-label">{TAG_PART.label}</span>
                    <Show when={listing() || !tag()}>
                      <span class="form-row-hint">{listing() ? "Listing releases…" : "Choose a release"}</span>
                    </Show>
                    <Show when={releases() && !failedList()}>
                      <span class="form-row-hint" data-item="general.update-source#no-release">
                        No release this copy can install was found.
                      </span>
                    </Show>
                  </div>
                  <div class="form-row-control">
                    <span class="form-row-value">{tag()}</span>
                  </div>
                </div>
              }
            >
              <ChoiceFromRow field={tagPart} copy={releaseCopy} page={{ forms: [form], views: GENERAL_VIEWS }} />
            </Show>
            <Show when={failedList()}>
              {(e) => (
                <p class="field-error settings-updates-row-error" data-item="general.update-source#list-error">
                  Couldn't list the releases. {e()}
                </p>
              )}
            </Show>
          </div>
        </Show>
      </div>
      <SwitchRow field={p.fields["general.auto-check"]} copy={{ hint: "Once a day, whether or not Sova is open in a browser." }} />
      <SwitchRow field={shownUpgrade} copy={upgradeCopy} />
    </div>
  );
}

/** General's bespoke editors, by the page's editor names. */
export const GENERAL_EDITORS = {
  "agent-cpu": AgentCpuEditor,
  updates: UpdatesEditor,
};

/** How a job's steps are named in its progress list (GEN-059). */
const STEPS: { step: UpdateStep; label: string }[] = [
  { step: "downloading", label: "Downloading" },
  { step: "installing", label: "Installing" },
  { step: "building", label: "Building" },
  { step: "restarting", label: "Restarting" },
  { step: "verifying", label: "Checking" },
];

/**
 * The screen's own parts over its five forms: the views (Chats folder and its move dialog; Server with its version
 * line and Restart confirm; Updates' status, offer and confirms) and the actions made with createAction over the
 * page's transport. What the server answered last (updatesState, chatsFolderInfo, agentCpuInfo) is the saved state
 * the views read; the forms' fields are the draft. Nothing is drawn until the forms are read.
 */
export function screenOver(forms: readonly FormBinding<any>[], t: Transport, actionsOverride: Partial<Record<string, ActionBinding>> = {}) {
  const updates = forms.find((f) => f.label === "Updates")!;
  const chatHomes = forms.find((f) => f.label === "Chat homes")!;
  const context = forms.find((f) => f.label === "Context files and skills")!;
  const cpu = forms.find((f) => f.label === "Agents' CPU")!;
  const browser = forms.find((f) => f.label === "Sidebar and transcript")!;
  const ready = (): boolean => updates.loaded() && chatHomes.loaded() && context.loaded() && cpu.loaded() && browser.loaded();
  const waiting = (): string | null => (ready() ? null : "Not read yet.");

  const info = () => chatsFolderInfo();
  const move = () => info()?.move;
  const mine = () => dialogStarted() && !!move();
  const dialogRunning = () => mine() && moveRunning(move());
  const readyPreview = () => {
    const p = dialogPreview();
    return p && !p.refusal ? p : null;
  };
  const shown = (p: string) => tildePath(p, home());

  const fail = (a: { message: string }): SaveOutcome => ({ status: "failed", message: a.message, partial: false });

  // ---- Actions (made with createAction; a named state may hand its own binding) --------------------------------

  let checkNow: ActionBinding;
  let upgradeAct: ActionBinding;
  let restartAct: ActionBinding;
  let readNotesAct: ActionBinding;

  const checkDisabled = (): string | null => {
    const w = waiting();
    if (w) return w;
    const st = updatesState();
    if (!st) return "Updates aren't read yet.";
    if (st.checksOff) return "Checks are off on this server.";
    if (!st.running.head) return "This copy doesn't run from a git checkout, so it can't check for updates.";
    if (st.checking || checkNow.running()) return "Checking…";
    if (st.job?.state === "running" || upgradeAct?.running()) return "An upgrade is running.";
    return null;
  };
  checkNow =
    actionsOverride?.["general.check-now"] ??
    createAction(
      GENERAL["general.check-now"],
      async (tr) => {
        const a = await route<UpdatesState>(tr, "/api/updates/check", { method: "POST" });
        if (!a.ok) return { status: "failed", message: `${sentence(a.message)} Nothing was changed.`, partial: false };
        setUpdatesState(a.body);
        const c = a.body.lastCheck;
        announce(c?.ok && c.result ? resultLine(c.result, a.body.settings.source) : (c?.error ?? "Checked."));
        return { status: "saved", notes: [] };
      },
      t,
      solidCells,
      { busy: "Checking…", disabled: checkDisabled },
    );

  upgradeAct =
    actionsOverride?.["general.upgrade"] ??
    createAction(
      GENERAL["general.upgrade"],
      async (tr) => {
        const p = pendingUpgrade();
        if (!p) return { status: "failed", message: "There's no update on offer for what runs now. Check again.", partial: false };
        const a = await route<UpdatesState>(tr, "/api/updates/apply", { method: "POST", body: { target: p.target, confirm: true, ...(p.back ? { goingBack: true } : {}) } });
        if (!a.ok) return { status: "failed", message: `${sentence(a.message)} Nothing was changed.`, partial: false };
        setUpdatesState(a.body);
        announce(p.back ? "Going back started." : "The upgrade started.");
        return { status: "saved", notes: [] };
      },
      t,
      solidCells,
      {
        busy: "Starting…",
        // The question today's screens ask: the upgrade's one paragraph, or going back's own lines (GEN-054, GEN-056).
        question: () => {
          const st = updatesState();
          const tgt = st ? offerOfNow(st) : null;
          if (!st || !tgt) return "";
          const b = backOf(st);
          setPendingUpgrade({ target: tgt.sha, back: !!b });
          return b
            ? goBackConfirm({ target: tgt.label, running: st.running.version, leaving: b.leaving, predates: b.predates })
            : upgradeConfirmText(tgt.label);
        },
        disabled: () => waiting() ?? (upgradeAct.running() ? "Starting…" : updatesState()?.job?.state === "running" ? "An upgrade is running." : null),
      },
    );

  /** Reads the release notes (GET /api/updates/notes) once, shared by Read Their Notes and the built-in disclosure. */
  const readNotesDoc = async (tr: Transport): Promise<UpdateNotes> => {
    setReadingNotes(true);
    try {
      const a = await route<UpdateNotes>(tr, "/api/updates/notes");
      if (!a.ok) throw new Error(a.message);
      return a.body;
    } finally {
      setReadingNotes(false);
    }
  };

  // Read Their Notes: a declared action inside the Go Back confirm (GEN-058), read into the reading window as today.
  readNotesAct =
    actionsOverride?.["general.version#read-notes"] ??
    createAction(
      partAction(GENERAL["general.upgrade"], "general.version#read-notes", "Read Their Notes"),
      async (tr) => {
        try {
          const doc = await readNotesDoc(tr);
          openMarkdown({ title: doc.title, ...(doc.subtitle !== undefined ? { subtitle: doc.subtitle } : {}), markdown: doc.markdown });
        } catch (err) {
          toast(`Couldn't read the release notes. ${sentence(errText(err))}`);
        }
        return { status: "saved", notes: [] };
      },
      t,
      solidCells,
      { disabled: () => (readingNotes() || upgradeAct.running() ? "Reading the release notes…" : null) },
    );

  // Restart Sova (GEN-038…GEN-044): its confirm is the kit's inline confirm over today's lines, Restart Now / Cancel.
  restartAct =
    actionsOverride?.["general.restart"] ??
    createAction(
      GENERAL["general.restart"],
      async (tr) => {
        const visit = restartVisit;
        const stoppedNow = (): boolean => restartStopped || visit !== restartVisit;
        const stopped = new Promise<null>((resolve) => {
          stopRestartHealth = () => resolve(null);
        });
        const health = (): Promise<string | null> => (stoppedNow() ? Promise.resolve(null) : Promise.race([healthStartedAt(), stopped]));
        const r = updatesState()?.running ?? null;
        setRestartPhase("sending");
        setRestartLate(false);
        const from = (await health()) ?? r?.startedAt ?? null;
        if (visit !== restartVisit) return { status: "saved", notes: [] };
        if (!from) {
          setRestartPhase("idle");
          return { status: "failed", message: "Couldn't restart Sova: it didn't say when it started, so we couldn't tell when it's back. Nothing was restarted.", partial: false };
        }
        const a = await route<{ scheduled: boolean }>(tr, "/api/updates/restart", { method: "POST" });
        if (visit !== restartVisit) return { status: "saved", notes: [] };
        if (!a.ok) {
          setRestartPhase("idle");
          return { status: "failed", message: `Couldn't restart Sova: ${clause(a.message)}. Nothing was restarted.`, partial: false };
        }
        setRestartPhase("waiting");
        const at = await waitForRestart({
          before: from,
          health,
          wait: (ms) => new Promise((r) => setTimeout(r, ms)),
          now: () => Date.now(),
          onLate: () => setRestartLate(true),
          stopped: stoppedNow,
        });
        stopRestartHealth = null;
        if (!at || visit !== restartVisit) return { status: "saved", notes: [] };
        await refreshUpdates();
        if (visit !== restartVisit) return { status: "saved", notes: [] };
        setRestartLate(false);
        setRestartPhase("done");
        return { status: "saved", notes: [] };
      },
      t,
      solidCells,
      {
        busy: "Restarting…",
        question: () => restartConfirmText(updatesState()?.running ?? { diskAhead: null }),
        disabled: () => {
          const w = waiting();
          if (w) return w;
          const st = updatesState();
          if (!st) return "Updates aren't read yet.";
          const v = restartBlockView(st.running, st.job?.state === "running", restartPhase());
          if (!v.button?.disabled) return null;
          if (st.job?.state === "running") return UPGRADE_HINT;
          if (restartPhase() === "sending" || restartPhase() === "waiting") return "Restarting…";
          return st.running.restartWhyNot ?? NO_SERVICE_HINT;
        },
      },
    );

  const moveAction = (id: string, label: string, run: () => Promise<SaveOutcome>, disabled: () => string | null = () => null): ActionBinding =>
    actionsOverride?.[id] ??
    createAction(partAction(GENERAL["general.move-chats"], id, label), async () => run(), t, solidCells, {
      disabled: () => waiting() ?? disabled(),
    });

  let previewSeq = 0;
  const pick = (path: string): void => {
    setDialogFolder(path);
    setDialogPreviewError(null);
    const at = ++previewSeq;
    setDialogPreview(null);
    void previewChatsFolder(path).then(
      (pr) => at === previewSeq && setDialogPreview(pr),
      (err) => at === previewSeq && setDialogPreviewError(errText(err)),
    );
  };
  const openDialog = (start: string): void => {
    // Set the folder and the rest of the dialog's state before opening it: FolderPicker reads its start prop once
    // when it mounts, so opening first mounted it with the old (empty) folder and landed on Home.
    setDialogFolder(start);
    setDialogPicking(true);
    setDialogPreview(null);
    setDialogPreviewError(null);
    setDialogStarted(false);
    setDialogSending(false);
    setDialogOpen(start);
  };
  const closeDialog = (): void => {
    if (dialogRunning()) return;
    setDialogOpen(null);
    setDialogPicking(true);
    setDialogPreview(null);
    setDialogPreviewError(null);
    setDialogStarted(false);
    setDialogSending(false);
  };

  const changeAct = moveAction(
    "general.move-chats#change",
    "Change…",
    async () => {
      const i = info();
      if (i) openDialog(i.move?.phase === "interrupted" ? i.move.to : parentOf(i.path));
      return { status: "saved", notes: [] };
    },
    () => info()?.locked ?? (info() ? null : "Not read yet."),
  );
  const resumeAct = moveAction("general.move-chats#resume", "Resume Move", async () => {
    if (move()) openDialog(move()!.to);
    return { status: "saved", notes: [] };
  });
  const chooseAnotherAct = moveAction("general.move-chats#choose-another", "Choose Another Folder", async () => {
    setDialogPicking(true);
    return { status: "saved", notes: [] };
  });
  // One binding for both placements: Cancel leaves the move before it starts; Done closes the result (Kit item 82's
  // per-placement label, "Done", on the ButtonRow in the dialog's foot).
  const cancelPreviewAct = moveAction(
    "general.move-chats#cancel-preview",
    "Cancel",
    async () => {
      closeDialog();
      return { status: "saved", notes: [] };
    },
    () => (dialogRunning() ? "Cancelling is a move still running." : null),
  );
  const cancelMoveAct = moveAction(
    "general.move-chats#cancel",
    "Cancel Move",
    async () => {
      try {
        await cancelChatsFolderMove();
        await refreshChatsFolder();
        return { status: "saved", notes: [] };
      } catch (err) {
        return { status: "failed", message: errText(err), partial: false };
      }
    },
    () => (move()?.phase === "switching" ? "Checking the last changes and switching to the new folder…" : null),
  );
  const moveChatsAct = moveAction(
    "general.move-chats",
    "Move Chats",
    async () => {
      const p = readyPreview();
      if (!p || dialogSending()) return { status: "skipped", why: "clean" };
      setDialogSending(true);
      try {
        await moveChatsFolder(dialogFolder());
        setDialogStarted(true);
        for (;;) {
          const i = await refreshChatsFolder();
          if (!moveRunning(i?.move)) break;
          await new Promise((r) => setTimeout(r, 500));
        }
        return { status: "saved", notes: [] };
      } catch (err) {
        return { status: "failed", message: errText(err), partial: false };
      } finally {
        setDialogSending(false);
      }
    },
    () => (dialogSending() ? "Starting the move." : !readyPreview() ? "Choose a folder that can be moved here." : null),
  );

  // ---- Updates actions & words ----------------------------------------------------------------------------------

  const current = (s: UpdatesState) => {
    const c = s.lastCheck;
    if (!c) return null;
    return sameSource(c.source, s.settings.source) && c.head === s.running.head ? c : null;
  };
  const resultOf = (s: UpdatesState) => {
    const c = current(s);
    return c?.ok && c.result ? c.result : null;
  };
  const offeredOf = (s: UpdatesState) => offerOf(s, resultOf(s));
  const backOf = (s: UpdatesState) => {
    const r = resultOf(s);
    return offeredOf(s)?.back && r?.state === "back" ? r : null;
  };
  const offerOfNow = (s: UpdatesState) => offeredOf(s)?.target ?? null;
  const withdrawnOf = (s: UpdatesState) => {
    const r = resultOf(s);
    return r?.state === "withdrawn" ? r : null;
  };
  const heldWithdrawnOf = (s: UpdatesState) => {
    const r = resultOf(s);
    return r?.state === "hold-withdrawn" ? r : null;
  };
  const offerLabelOf = (tgt: UpdateTarget, s: UpdatesState) => (backOf(s) || withdrawnOf(s) ? goBackLabel(tgt) : heldWithdrawnOf(s) ? `Move to ${tgt.label}` : upgradeLabel(s.settings.source, tgt, s.running));
  const checkedLine = (s: UpdatesState): string => {
    if (s.checking || checkNow.running()) return "Checking…";
    const c = s.lastCheck;
    if (!c) return s.checksOff ? "Checks are off on this server." : "Not checked yet.";
    const when = relativeTime(c.at);
    if (!c.ok) return `Checked ${when}: ${c.error ?? "the check failed."}`;
    if (!current(s)) return `Not checked against ${sourceName(s.settings.source)} yet.`;
    return `Checked ${when}.`;
  };
  /** The built-in Release Notes (GEN-062): a fact part's disclosure (Kit item 87) reading the same notes document. */
  const notesDisclosure = createDisclosure(
    GENERAL["general.version"],
    "built-in-notes",
    async (tr) => {
      const doc = await readNotesDoc(tr);
      return { title: doc.title, ...(doc.subtitle !== undefined ? { subtitle: doc.subtitle } : {}), markdown: doc.markdown };
    },
    t,
    {
      label: "Release Notes",
      failed: "Couldn't read the release notes.",
      offered: () => updatesState()?.notesAvailable === true,
      disabled: () => (readingNotes() ? "Reading the release notes…" : null),
    },
  );

  // ---- Views ----------------------------------------------------------------------------------------------------

  const ChatsFolder = (): JSX.Element => {
    const known = () => info() !== null && info() !== undefined && !folderUnknown(info());
    return (
      <div role="group" aria-labelledby="settings-general-chats-folder-title">
        <StatusPanel
          icon="folder"
          mark="general.chats-folder#path"
          title={
            <span data-item="general.chats-folder">
              <Show when={info()} fallback="Reading…">
                <Show when={known()} fallback="Not known">
                  <code class="chats-folder-path">{shown(info()!.path)}</code>
                </Show>
              </Show>
            </span>
          }
          meta={
            known() &&
            (info()!.source === "env"
              ? info()!.locked
              : "Every chat's home is kept here, its helpers' conversations and records with it. Chats from before chat homes stay in pi's own folder.")
          }
          actions={
            <Show when={known() && !info()!.locked}>
              <CopyButton label="Copy Path" text={() => shown(info()!.path)} onCopy={(text) => copyText(text, "Copied the path.")} />
              <ButtonRow action={changeAct} />
            </Show>
          }
        >
          <Show when={folderWarning(info(), shown)}>
            {(w) => (
              <div data-item={info()?.pointer ? "general.chats-folder#unknown" : "general.chats-folder#missing"}>
                <Banner tone="warn" title={w().title} body={w().body} />
              </div>
            )}
          </Show>
          <Show when={moveRunning(move()) && dialogOpen() === null}>
            <p class="field-hint" role="status" data-item="general.move-chats#progress">
              Moving your chats to <code>{shown(move()!.to)}</code>. {moveProgressLine(move()!)}
            </p>
          </Show>
          <Show when={move()?.phase === "interrupted"}>
            <div data-item="general.move-chats#stopped">
              <Banner
                tone="warn"
                title="The move stopped partway."
                body={
                  <>
                    Sova stopped while your chats were being copied to <code>{shown(move()!.to)}</code>. They're still in <code>{shown(move()!.from)}</code>, and Resume Move goes on from the files already checked.
                  </>
                }
                action={<ButtonRow action={resumeAct} />}
              />
            </div>
          </Show>
          <Show when={move()?.phase === "failed"}>
            <div data-item="general.move-chats#error">
              <Banner tone="error" title="Your chats didn't move." body={move()!.error} />
            </div>
          </Show>
          <Show when={move()?.phase === "done" && move()!.finishedAt}>
            <p class="field-hint" data-item="general.chats-folder#moved-from">
              Moved from <code>{shown(move()!.from)}</code> {relativeTime(move()!.finishedAt!)}. That folder is still there, untouched; delete it yourself once you've checked your chats.
            </p>
          </Show>
        </StatusPanel>
        <Show when={dialogOpen() !== null}>
          <MoveDialog />
        </Show>
      </div>
    );
  };

  const MoveDialog = (): JSX.Element => {
    const m = move;
    const running = dialogRunning;
    const picking = dialogPicking;
    const preview = dialogPreview;
    const p = readyPreview();
    const modal = (
      <>
        <div class="scrim chats-folder-scrim" onClick={closeDialog} />
        <div
          class="modal chats-folder-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chats-folder-title"
          data-item="general.move-chats#escape"
          ref={(el) => trapFocus(el)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              closeDialog();
            }
          }}
        >
          <div class="modal-head">
            <h2 class="modal-title" id="chats-folder-title" data-item="general.move-chats#confirm">
              {MOVE_CHATS_QUESTION}
            </h2>
          </div>
          <div class="modal-body stack">
            <Show
              when={!mine()}
              fallback={
                <div class="chats-folder-progress" role="status" aria-live="polite">
                  <Show when={m()}>
                    {(mv) => (
                      <>
                        <p>
                          To <code>{shown(mv().to)}</code>
                        </p>
                        <Show when={moveRunning(mv())}>
                          <div class="meter" data-item="general.move-chats#copying">
                            <p class="meter-head">
                              <span class="meter-label">{moveProgressLine(mv())}</span>
                              <span class="meter-value">{moveFraction(mv())}%</span>
                            </p>
                            <div class="meter-track" aria-hidden="true">
                              <span class="meter-fill" style={{ width: `${moveFraction(mv())}%` }} />
                            </div>
                            <p class="meter-context">
                              {mv().chats} {mv().chats === 1 ? "chat" : "chats"} · every chat stopped until the move is done
                            </p>
                          </div>
                        </Show>
                        <Show when={mv().phase === "done"}>
                          <div data-item="general.move-chats#done">
                            <Banner
                              tone="success"
                              title={`Your chats are in ${shown(mv().to)} now.`}
                              body={mv().error ? `${mv().error}` : `They open from there. The old folder, ${shown(mv().from)}, is still there with nothing deleted.`}
                            />
                          </div>
                        </Show>
                        <Show when={mv().phase === "cancelled"}>
                          <div data-item="general.move-chats#cancelled">
                            <Banner tone="info" title="Move cancelled." body={`Your chats stay in ${shown(mv().from)}, and the partial copy is gone.`} />
                          </div>
                        </Show>
                        <Show when={mv().phase === "failed"}>
                          <div data-item="general.move-chats#error">
                            <Banner tone="error" title="Your chats didn't move." body={mv().error} />
                          </div>
                        </Show>
                      </>
                    )}
                  </Show>
                </div>
              }
            >
              <p class="field-hint">Choose a folder on this computer. Every chat stops while its files are copied and checked, then opens from the new folder. Nothing in the old folder is deleted.</p>
              <Show
                when={picking()}
                fallback={
                  <>
                    <p class="text-mono chats-folder-picked">{shown(dialogFolder())}</p>
                    <ButtonRow action={chooseAnotherAct} />
                  </>
                }
              >
                <FolderPicker start={dialogFolder()} recents={[]} emptyHint="You can still move your chats here." onPick={pick} onClose={() => setDialogPicking(false)} />
              </Show>
              <div aria-live="polite" class="stack-2">
                <Show when={preview()}>
                  {(pv) => (
                    <>
                      <div data-item="general.move-chats#preview">
                        <p class="chats-folder-target">
                          <span class="field-label">New folder</span>
                          <code>{shown(pv().target)}</code>
                        </p>
                        <Show when={!pv().refusal || pv().chats > 0}>
                          <p class="field-hint">{previewLine(pv())}</p>
                        </Show>
                        <Show when={pv().liveSync && !pv().refusal}>
                          <div data-item="general.move-chats#sync-warning">
                            <Banner tone="warn" title={liveSyncWarning(pv().liveSync!)} />
                          </div>
                        </Show>
                      </div>
                      <Show when={pv().refusal}>
                        <div data-item="general.move-chats#refused">
                          <p class="field-error">{pv().refusal}</p>
                        </div>
                      </Show>
                    </>
                  )}
                </Show>
              </div>
            </Show>
            <Show when={dialogPreviewError()}>
              {(e) => (
                <div data-item="general.move-chats#refused">
                  <p class="field-error">{e()}</p>
                </div>
              )}
            </Show>
          </div>
          <div class="modal-foot">
            <span class="modal-spacer" />
            <Show
              when={!mine()}
              fallback={
                <Show
                  when={running()}
                  fallback={<ButtonRow action={cancelPreviewAct} label="Done" />}
                >
                  <ButtonRow action={cancelMoveAct} />
                </Show>
              }
            >
              <ButtonRow action={cancelPreviewAct} look="quiet" />
              <div data-item={moveChatsAct.error() ? "general.move-chats#refused" : undefined}>
                <ButtonRow action={moveChatsAct} look="primary" />
              </div>
            </Show>
          </div>
        </div>
      </>
    );
    return isServer ? modal : <Portal>{modal}</Portal>;
  };

  const Server = (): JSX.Element => {
    const s = () => updatesState();
    const r = () => s()?.running ?? null;
    const upgrading = () => s()?.job?.state === "running";
    const view = (rr: UpdatesRunning) => restartBlockView(rr, upgrading(), restartPhase());
    return (
      <Show when={ready() && r()}>
        {(rr) => {
          const v = () => view(rr());
          const runs = () => runsLabel(rr().branch, rr().startedHead ?? rr().head);
          return (
            <StatusPanel
              icon="terminal"
              mark="general.server#line"
              title={<span data-item="general.server">{rr().startedAt ? `Started ${relativeTime(rr().startedAt!)}` : "Sova"}</span>}
              meta={runs() && <span class="text-mono">{runs()}</span>}
              actions={
                <Show when={v().button}>
                  {(b) => (
                    <div data-item={restartAct.error() ? "general.restart#error" : "general.restart#action"}>
                      <ButtonRow action={restartAct} label={b().label} confirmCopy={{ confirm: "Restart Now", cancel: "Cancel" }} />
                    </div>
                  )}
                </Show>
              }
            >
              <Show when={v().hint}>
                {(h) => (
                  <p class="field-hint" data-item={!v().button || upgrading() ? "general.restart#unavailable" : undefined}>
                    {h()}
                  </p>
                )}
              </Show>
              <div class="settings-server-status" role="status" aria-live="polite" data-item={restartPhase() === "waiting" ? "general.restart#wait-rule" : undefined}>
                <Show when={restartPhase() === "waiting"}>
                  <p data-item="general.restart#waiting">Sova is restarting. Waiting for it to answer…</p>
                </Show>
                <Show when={restartPhase() === "done"}>
                  <p>{restartedLine(rr())}</p>
                </Show>
              </div>
              <Show when={restartPhase() === "waiting" && restartLate()}>
                <div data-item="general.restart#not-back">
                  <Banner
                    tone="warn"
                    title="Sova hasn't come back after a minute."
                    body={
                      <>
                        Check its service from a terminal: <code>{serviceCheckCommand(rr().restartUnit!)}</code>. We keep asking, and say so here when it answers.
                      </>
                    }
                  />
                </div>
              </Show>
            </StatusPanel>
          );
        }}
      </Show>
    );
  };

  /** The Updates panel's one state: its shape, its line, and the quieter line under it when that says more. */
  const updateState = (s: UpdatesState): { icon: IconName; tone: StatusTone; line: string; checked: string | null } => {
    const checked = checkedLine(s);
    const j = s.job;
    if (j?.state === "running") {
      const line = `${j.back ? "Going back to" : "Upgrading to"} ${j.to.label}${j.step === "rolling-back" ? " · putting the previous version back" : ""}`;
      return { icon: "progress", tone: "accent", line, checked: null };
    }
    if (s.checking || checkNow.running()) return { icon: "progress", tone: "accent", line: checked, checked: null };
    const r = resultOf(s);
    if (r) {
      const line = resultLine(r, s.settings.source);
      if (r.state === "withdrawn" || r.state === "hold-withdrawn") return { icon: "alert-triangle", tone: "warn", line, checked };
      if (r.state === "up-to-date") return { icon: "check-circle", tone: "success", line, checked };
      return { icon: r.state === "available" ? "bell" : "info", tone: r.state === "available" ? "accent" : "quiet", line, checked };
    }
    if (s.lastCheck && !s.lastCheck.ok) return { icon: "alert-circle", tone: "error", line: checked, checked: null };
    return { icon: s.checksOff ? "info" : "clock", tone: "quiet", line: checked, checked: null };
  };

  const Updates = (): JSX.Element => {
    const s = () => updatesState();
    const running = () => s()?.job?.state === "running";
    return (
      <Show when={ready() && s()}>
        {(st) => {
          const offer = () => (running() ? null : offerOfNow(st()));
          const back = () => backOf(st());
          const withdrawn = () => withdrawnOf(st());
          const held = () => heldWithdrawnOf(st());
          const now = () => updateState(st());
          const notice = () => upgradedLine(st().job, Date.now());
          const notesLink = () => {
            const tgt = offer();
            return tgt?.notesUrl && !(tgt.version && st().notesAvailable) ? { href: tgt.notesUrl, label: tgt.version ? "Release Notes" : "See the Changes" } : null;
          };
          const failedJob = () => {
            const j = st().job;
            return j && j.state !== "running" && j.state !== "succeeded" && recentJob(j, Date.now()) ? j : null;
          };
          const copyPath = () => {
            const j = st().job;
            return j && j.back && j.state !== "running" && recentJob(j, Date.now()) && j.settingsCopy ? j.settingsCopy : null;
          };
          return (
            <StatusPanel
              icon={now().icon}
              tone={now().tone}
              mark="general.check-now#status"
              live
              title={now().line}
              meta={
                (now().checked || notesLink()) && (
                  <>
                    {now().checked}
                    <Show when={notesLink()}>
                      {(l) => (
                        <>
                          {" "}
                          <a data-item="general.version#release-notes" href={l().href} target="_blank" rel="noreferrer">
                            {l().label}
                          </a>
                        </>
                      )}
                    </Show>
                  </>
                )
              }
              actions={
                <>
                  <Show when={offer()}>
                    {(tgt) => (
                      <div data-item={upgradeAct.error() ? "general.check-now#error" : "general.upgrade#offer"}>
                        <ButtonRow
                          action={upgradeAct}
                          look={back() ? "destructive" : "primary"}
                          label={offerLabelOf(tgt(), st())}
                          confirmCopy={
                            back()
                              ? { confirm: "Go Back Now", cancel: "Cancel", name: `Confirm going back to ${tgt().label}`, parts: { question: "confirm-back", yes: "back-now" } }
                              : { confirm: "Upgrade Now", cancel: "Cancel" }
                          }
                          confirmAction={back() && st().notesAvailable ? readNotesAct : undefined}
                          confirmActionBeforeCancel
                        />
                      </div>
                    )}
                  </Show>
                  <div data-item={checkNow.error() ? "general.check-now#error" : "general.check-now#action"}>
                    <ButtonRow action={checkNow} />
                  </div>
                  <DisclosureRow disclosure={notesDisclosure} />
                </>
              }
              foot={
                <span class="cluster" data-item="general.version#line">
                  <span class="settings-updates-version" data-item="general.version">
                    {runningLine(st().running)}
                  </span>
                  <Show when={st().running.head}>
                    <code>{st().running.head!.slice(0, 7)}</code>
                  </Show>
                  <span class="chip">{KIND_LABEL[st().running.kind]}</span>
                </span>
              }
            >
              <Show when={running()}>
                <Steps
                  across
                  live
                  label={now().line}
                  mark="general.upgrade#progress"
                  steps={STEPS.map((x, i) => {
                    const at = STEPS.findIndex((y) => y.step === st().job?.step);
                    return { id: x.step, label: x.label, state: i < at ? "done" : i === at ? "running" : "pending" };
                  })}
                />
              </Show>
              <Show when={withdrawn()}>
                {(w) => (
                  <div data-item="general.version#withdrawn">
                    <Banner
                      tone="warn"
                      title={withdrawnTitle(w())}
                      body={`This copy runs a release that was taken back ${relativeTime(w().at)}. Nothing changes on its own${offer() ? `; ${goBackLabel(w().target)} moves it to the release before.` : "."}`}
                    />
                  </div>
                )}
              </Show>
              <Show when={held()}>
                {(w) => (
                  <div data-item="general.version#held-withdrawn">
                    <Banner
                      tone="warn"
                      title={withdrawnTitle(w())}
                      body={`You chose to hold this release. It was taken back ${relativeTime(w().at)}. Nothing changes on its own${offer() ? `; Move to ${w().target!.label} installs that release and holds it instead.` : "."}`}
                    />
                  </div>
                )}
              </Show>
              <Show when={failedJob()}>
                {(job) => (
                  <div data-item="general.upgrade#failed">
                    <Banner
                      tone={job().state === "rolled-back" ? "warn" : "error"}
                      title={job().detail ?? job().state}
                      body={
                        <>
                          {job().auto ? "Started by Upgrade automatically. " : ""}Log: <code>{job().logPath}</code>
                        </>
                      }
                    />
                  </div>
                )}
              </Show>
              <Show when={!st().running.canUpgrade && st().running.whyNot}>
                <p class="field-hint">{st().running.whyNot}</p>
              </Show>
              <Show when={resultOf(st())?.state === "back" && !back() && goBackWhyNot(st().running.kind)}>
                {(why) => <p class="field-hint">{why()}</p>}
              </Show>
              <Show when={st().autoRefusal}>
                <p class="field-hint" role="status" data-item="general.auto-upgrade#refused">
                  Upgrade automatically didn't start: {st().autoRefusal}
                </p>
              </Show>
              <Show when={notice() || copyPath()}>
                <div class="settings-updates-last" role="status" data-item="general.version#last-upgrade">
                  <Show when={notice()}>
                    {(line) => (
                      <p class="field-hint" data-item="general.version#upgrade-notice">
                        {line()}
                      </p>
                    )}
                  </Show>
                  <Show when={copyPath()}>
                    {(path) => (
                      <div class="settings-updates-copy">
                        <p class="field-hint">
                          Your settings from before going back are saved in <code>{path()}</code>.
                        </p>
                        <CopyButton iconOnly label="Copy Path" text={() => path()} onCopy={(text) => copyText(text, "Copied the path.")} />
                      </div>
                    )}
                  </Show>
                </div>
              </Show>
            </StatusPanel>
          );
        }}
      </Show>
    );
  };

  const views: Record<string, (ctx?: { forms: readonly FormBinding<any>[] }) => unknown> = {
    "chats-folder": () => (
      <Show when={ready()}>
        <ChatsFolder />
      </Show>
    ),
    server: Server,
    updates: Updates,
    "updates-dot": () => (
      <Show when={settingsAttention().general}>
        <span class="update-dot" aria-hidden="true" />
        <span class="visually-hidden"> · update available</span>
      </Show>
    ),
    "release-choices": (ctx?: { forms: readonly FormBinding<any>[] }) => {
      const v = (ctx?.forms ?? forms).find((f) => f.label === "Updates")?.field("general.update-source").value() as { kind?: string; tag?: string } | undefined;
      return [...(v?.kind === "release" && !v.tag ? [{ value: "", label: "Choose a release" }] : []), ...releaseTagChoices()];
    },
  };

  return {
    views,
    actions: { checkNow, upgradeAct, restartAct, readNotesAct, changeAct, resumeAct, chooseAnotherAct, cancelMoveAct, cancelPreviewAct, moveChatsAct },
    disclosure: notesDisclosure,
  };
}

const SCREEN = screenOver([updatesForm, browserForm, chatHomesForm, contextForm, teamBriefingForm, endReviewForm, agentCpuForm], pageTransport);

/** General's own parts, by the page's view names. */
export const GENERAL_VIEWS = SCREEN.views;
/** The row drawers PageView needs: Kit 66's number drawer for Sessions in Recent's blur repair (GEN-004). */
export const GENERAL_ROW_DRAWERS = { number: NUMBER_ROW_DRAWER };
/** Every action binding the screen draws (views included), so the page's visit end clears their errors and confirms. */
export const GENERAL_ACTIONS = SCREEN.actions;

/**
 * Settings → General (tab id `general`, §app.settings-dialog/general): this browser's preferences, this host's
 * new-chat settings, chats folder, team briefing mode and CPU ceiling, its server and its updates. Drawn by the
 * Settings kit from its page (src/lib/settings-pages/general.ts) over its six forms (general-draft.ts): four
 * immediate and Updates and How the coordinator briefs staged, so every control is a kit row over a field binding.
 * Read when the tab opens.
 */
/**
 * What opening the screen reads: today's own five reads (Updates, Sova's settings, context-approval, agents' CPU, and
 * the chats folder) and the chats-folder poll (half a second while a move runs, else every 30 s). Answers the stop.
 */
export function openGeneral(): () => void {
  resetGeneralVisit();
  restartStopped = false;
  void updatesForm.load();
  void browserForm.load();
  void chatHomesForm.load();
  void contextForm.load();
  void teamBriefingForm.load();
  void endReviewForm.load();
  void agentCpuForm.load();
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    const i = await refreshChatsFolder();
    if (gone) return;
    timer = setTimeout(tick, moveRunning(i?.move) ? 500 : 30_000);
  };
  void tick();
  return () => {
    gone = true;
    clearTimeout(timer);
    resetGeneralVisit();
  };
}

export function GeneralPanel() {
  onMount(() => {
    const stop = openGeneral();
    onCleanup(stop);
  });
  // Any list that arrives (Check Now brings one) ends the last refusal.
  createEffect(() => {
    if (updatesState()?.releases) setListError(null);
  });
  createEffect(() => {
    if (!updatesForm.loaded()) return;
    const d = updatesForm.field("general.update-source").value();
    if (d?.kind !== "release") return;
    const st = updatesState();
    if (st && !st.releases) void listReleases(pageTransport);
    if (!d.tag) {
      const here = st?.releases?.releases.find((r) => r.running && !r.withdrawn);
      if (here) updatesForm.field("general.update-source").pick({ kind: "release", tag: here.tag });
    }
  });
  return (
    <PageView
      page={PAGE}
      forms={[updatesForm, browserForm, chatHomesForm, contextForm, teamBriefingForm, endReviewForm, agentCpuForm]}
      words={GENERAL_WORDS}
      views={GENERAL_VIEWS}
      editors={GENERAL_EDITORS}
      actions={GENERAL_ACTIONS}
      rowDrawers={GENERAL_ROW_DRAWERS}
    />
  );
}

export { GENERAL_FORM_OPTIONS };
