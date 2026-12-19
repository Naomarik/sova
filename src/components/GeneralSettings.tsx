import { createEffect, createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { isServer, Portal } from "solid-js/web";
import type { AgentCpuState } from "../../shared/agent-cpu";
import type { ChatsFolderInfo, ChatsFolderMove, ChatsFolderPreview } from "../../shared/chats-folder";
import type { UpdateNotes, UpdatesRunning, UpdatesState, UpdateStep, UpdateTarget } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, FormStatus, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { GENERAL } from "../../shared/settings/general";
import type { WholeRule } from "../../shared/form-rules";
import type { Action } from "../../shared/settings/declare";
import { GENERAL_FORM_OPTIONS, GENERAL_WORDS } from "../lib/settings-forms/general";
import { agentCpuForm, browserForm, chatHomesForm, contextForm, updatesForm } from "../lib/general-draft";
import { agentCpuInfo, repairRecentField } from "../lib/general-state";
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
import { openMarkdown } from "../lib/markdown-viewer";
import {
  healthStartedAt,
  NO_SERVICE_HINT,
  restartedLine,
  restartBlockView,
  restartConfirmText,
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
  releaseChoices,
  releaseOptionLabel,
  resultLine,
  runningLine,
  sameSource,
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
import { CompositeChoice } from "./form/composite-choice";
import { DisclosureRow } from "./form/disclosure-row";
import { ButtonRow, ChoiceRow, NumberRow, SwitchRow, TextRow } from "./form/rows";
import { FolderPicker } from "./FolderPicker";
import { Banner, CopyButton, trapFocus } from "./ui";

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

const RECENT_HINT = "The top of the sidebar lists this many sessions, the ones that moved last. They stay in Folders, your projects, and the Archive too. 3–20, 5 by default.";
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

export { repairRecentField } from "../lib/general-state";

// ---- The composite parts of Update from and Agents' CPU (made once: the form binds each part once) -------------

const BRANCH_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "branch-name",
  label: "Branch",
  kind: "text",
  rule: { kind: "custom", label: "Branch", issue: (raw) => (!raw ? "Name the branch." : /\s|\.\.|^[-/]|[~^:?*[\\]/.test(raw) ? `${raw} isn't a branch name git takes.` : null) },
  read: (w) => (w?.kind === "branch" ? (w.branch ?? "") : ""),
  toValue: (_, branch) => ({ kind: "branch", branch }),
};

const TAG_PART: PartSpec<{ kind: string; branch?: string; tag?: string }, string> = {
  key: "tag",
  label: "Release",
  kind: "choice",
  choices: [] as string[],
  read: (w) => (w?.kind === "release" ? (w.tag ?? "") : ""),
  toValue: (_, tag) => ({ kind: "release", tag }),
};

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

/** Sessions in Recent: the kit number row, its blur repair and announcement (GEN-003, GEN-004). */
export function RecentCountEditor(p: EditorProps<"general.recent-count">): JSX.Element {
  const field = p.fields["general.recent-count"];
  return (
    <div data-item="general.recent-count#repair" onFocusOut={() => field.form.loaded() && repairRecentField(field)}>
      <NumberRow field={field} copy={{ hint: RECENT_HINT }} />
    </div>
  );
}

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
  return (
    <div>
      <fieldset class="field row-group settings-agent-cpu" data-item="general.agent-cpu" aria-busy={busy() ? "true" : undefined}>
        <SwitchRow field={enabled} />
        <Show when={on()}>
          <NumberRow field={cores} copy={{ unit: `of ${coresWord(info()?.cores ?? 1)}` }} />
        </Show>
        <Show when={failure()}>
          {(m) => (
            <span class="field-error row-failed" id="setting-general.agent-cpu-failed" role="alert" data-item="general.agent-cpu#failed">
              {sentence(m())}
            </span>
          )}
        </Show>
        <Show when={info()?.available !== false}>
          <p class="field-hint">{SWITCH_HINT}</p>
        </Show>
        <p class="field-hint" data-item="general.agent-cpu#merge-queue-note">
          {MERGE_QUEUE_HINT}
        </p>
        <Show when={drift()}>{(d) => <p class="field-hint" data-item="general.agent-cpu#drift">{d()}</p>}</Show>
        <span class="visually-hidden" data-item="general.agent-cpu#announce" />
      </fieldset>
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
 * Update from (G3, GEN-064…GEN-073): the four options are the kit's composite choice (item 47) over the declared
 * field, each a round card picking its own value; Branch is a kit text row over its part, and Release lists the
 * eligible releases as kit choice cards over its tag part, with the listing / no-release / list-error lines today's
 * screen says. The release list's choices are still pushed into the part's spec at render time (the interim named for
 * Kit item 67, not on the tip): the tag part is one binding, its choices refreshed in place before the row draws.
 */
export function UpdateSourceEditor(p: EditorProps<"general.update-source">): JSX.Element {
  const field = p.fields["general.update-source"];
  const form = field.form;
  const part = <P,>(spec: PartSpec<any, P>): PartBinding<P> => p.part("general.update-source", spec as never);
  const value = () => field.value() ?? { kind: "stable" };
  const kind = () => value().kind;
  const tag = () => (kind() === "release" ? (value().tag ?? "") : "");
  const readBusy = () => !form.loaded() && form.loadError() === null;
  const releases = () => updatesState()?.releases;
  const tagPart = part(TAG_PART);
  const branchPart = part(BRANCH_PART);
  const eligible = () => releaseChoices(releases()?.releases, tag()).filter((r) => !r.disabled);
  const optionValue = (key: (typeof SOURCE_OPTIONS)[number][0]) =>
    key === "branch"
      ? { kind: "branch", branch: kind() === "branch" ? (value().branch ?? "") : "" }
      : key === "release"
        ? { kind: "release", tag: kind() === "release" ? (value().tag ?? "") : "" }
        : { kind: key };
  const options = SOURCE_OPTIONS.map(([key, label]) => ({
    key,
    label,
    is: (v: { kind: string } | undefined) => v?.kind === key,
    value: optionValue(key),
  }));
  const releaseHintText = (): string | null => {
    if (listing()) return "Listing the releases this copy can install…";
    if (listError() || releases()?.error) return null;
    if (!releases() || releases()!.releases.length === 0) return null;
    const why = goBackWhyNot(updatesState()?.running.kind ?? "installer");
    const base = "The 10 newest releases this copy can install. Saving holds the one you choose; it installs nothing.";
    return why ? `${base} ${why}` : base;
  };
  return (
    <div class="stack-3 settings-general-source" data-item="general.update-source" aria-busy={readBusy() ? "true" : undefined}>
      <CompositeChoice field={field} options={options} />
      <p class="field-hint">Always Sova's own repository. Changing it installs nothing.</p>
      <Show when={kind() === "branch"}>
        <TextRow field={branchPart} copy={{ placeholder: "feat/name", hint: "Save Changes looks it up in Sova's repository." }} />
      </Show>
      <Show when={kind() === "release"}>
        <Show
          when={releases() && releases()!.releases.length > 0}
          fallback={
            <>
              <p class="field-hint" data-item="general.update-source#listing">
                {listing() ? "Listing releases…" : !tag() ? "Choose a release" : null}
              </p>
              <Show when={listError() || releases()?.error}>
                {(e) => (
                  <p class="field-error" data-item="general.update-source#list-error">
                    Couldn't list the releases. {e()}
                  </p>
                )}
              </Show>
              <Show when={releases() && releases()!.releases.length === 0}>
                <p class="field-hint" data-item="general.update-source#no-release">
                  No release this copy can install was found.
                </p>
              </Show>
              <Show when={releaseHintText()}>{(h) => <p class="field-hint">{h()}</p>}</Show>
            </>
          }
        >
          <Show keyed when={releases()}>
            {(l) => {
              // Fill the part's choices in place before the choice cards render (same spec, one binding).
              const tags = eligible().map((r) => r.tag);
              const choices = TAG_PART.choices as string[];
              if (choices.length !== tags.length || choices.some((x, i) => x !== tags[i])) {
                choices.length = 0;
                choices.push(...tags);
              }
              const words = Object.fromEntries(l.releases.map((r) => [r.tag, { label: releaseOptionLabel(r) }]));
              return (
                <>
                  <ChoiceRow field={tagPart} copy={{ choices: words } as never} />
                  <Show when={!tag()}>
                    <p class="field-hint" data-item="general.update-source#listing">
                      Choose a release
                    </p>
                  </Show>
                  <Show when={listError() || releases()?.error}>
                    {(e) => (
                      <p class="field-error" data-item="general.update-source#list-error">
                        Couldn't list the releases. {e()}
                      </p>
                    )}
                  </Show>
                  <Show when={releaseHintText()}>{(h) => <p class="field-hint">{h()}</p>}</Show>
                </>
              );
            }}
          </Show>
        </Show>
      </Show>
      <Show when={form.problem()}>{(pr) => <span class="field-error" data-item="general.update-source#problems">{pr()}</span>}</Show>
    </div>
  );
}

/**
 * Upgrade automatically: the kit switch row, off with today's note while the draft's source is a held release, and off
 * with the copy's own reason on a check-only copy (GEN-075, as today). The kit row has no screen-driven enabled
 * condition: the field binding is wrapped so it is disabled with its reason and drawn unchecked while holding, and its
 * pick is ignored while held or check-only.
 */
export function AutoUpgradeEditor(p: EditorProps<"general.auto-upgrade">): JSX.Element {
  const field = p.fields["general.auto-upgrade"];
  const form = field.form as unknown as FormBinding<any>;
  const source = () => form.field("general.update-source" as never).value() as { kind?: string } | undefined;
  const holds = (): boolean => source()?.kind === "release";
  const copyWhyNot = (): string | null => {
    const r = updatesState()?.running;
    return r && !r.canUpgrade ? (r.whyNot ?? "This copy can't upgrade itself.") : null;
  };
  const why = (): string | null => (holds() ? "Off while you hold a release." : copyWhyNot());
  const shown: FieldBinding<boolean> = {
    ...field,
    disabled: () => field.disabled() ?? why(),
    value: () => (holds() ? false : field.value()),
    pick: (v) => {
      if (holds() || updatesState()?.running.canUpgrade === false) return;
      field.pick(v);
    },
  };
  return (
    <div data-item="general.auto-upgrade" aria-busy={!form.loaded() && form.loadError() === null ? "true" : undefined}>
      <SwitchRow
        field={shown}
        copy={holds() ? {} : { hint: "When a check finds an update, we install it and restart Sova. Chats keep running and move to the new code when they're idle." }}
      />
    </div>
  );
}

/** General's bespoke editors, by the page's editor names. */
export const GENERAL_EDITORS = {
  "recent-count": RecentCountEditor,
  "agent-cpu": AgentCpuEditor,
  "update-source": UpdateSourceEditor,
  "auto-upgrade": AutoUpgradeEditor,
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

  const listReleases = async (): Promise<void> => {
    if (listing()) return;
    setListing(true);
    setListError(null);
    try {
      const a = await route<UpdatesState>(t, "/api/updates/releases", { method: "POST" });
      if (!a.ok) throw new Error(a.message);
      setUpdatesState(a.body);
    } catch (err) {
      setListError(errText(err));
    } finally {
      setListing(false);
    }
  };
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
    const i = info();
    return (
      <div class="settings-field chats-folder" role="group" aria-labelledby="chats-folder-label">
        <div class="chats-folder-row">
          <div data-item="general.chats-folder#path">
            <div class="chats-folder-main" data-item="general.chats-folder">
              <span class="field-label" id="chats-folder-label">
                Chats folder
              </span>
              <Show when={i} fallback={<span class="text-muted">Reading…</span>}>
                {(fi) => (
                  <Show when={!folderUnknown(fi())} fallback={<span class="text-muted">Not known</span>}>
                    <code class="chats-folder-path">{shown(fi().path)}</code>
                  </Show>
                )}
              </Show>
            </div>
          </div>
          <Show when={info() && !folderUnknown(info()) && !info()!.locked}>
            <CopyButton label="Copy Path" text={() => shown(info()!.path)} onCopy={(text) => copyText(text, "Copied the path.")} />
            <ButtonRow action={changeAct} />
          </Show>
        </div>
        <Show when={i}>
          {(fi) => (
            <p class="field-hint">
              <Show when={fi().source === "env"} fallback="Every chat's home is kept here, its helpers' conversations and records with it. Chats from before chat homes stay in pi's own folder.">
                {fi().locked}
              </Show>
            </p>
          )}
        </Show>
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
              <ButtonRow action={cancelPreviewAct} />
              <div data-item={moveChatsAct.error() ? "general.move-chats#refused" : undefined}>
                <ButtonRow action={moveChatsAct} />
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
          return (
            <div class="stack-5 settings-general-server">
              <div data-item="general.version#line">
                <div class="settings-updates-running" data-item="general.version">
                  <span class="settings-updates-version">{runningLine(rr())}</span>
                  <Show when={rr().head}>
                    <code class="settings-updates-sha">{rr().head!.slice(0, 7)}</code>
                  </Show>
                  <span class="chip">{KIND_LABEL[rr().kind]}</span>
                </div>
              </div>
              <Show when={rr().startedAt}>
                <div data-item="general.server#line">
                  <p class="field-hint" data-item="general.server">Started {relativeTime(rr().startedAt!)}</p>
                </div>
              </Show>
              <Show when={v()}>
                {(vv) => (
                  <>
                    <Show when={vv().button} fallback={<p class="field-hint" data-item="general.restart#unavailable">{vv().hint}</p>}>
                      {(b) => (
                        <>
                          <div data-item={restartAct.error() ? "general.restart#error" : "general.restart#action"}>
                            <ButtonRow action={restartAct} label={b().label} confirmCopy={{ confirm: "Restart Now", cancel: "Cancel" }} />
                          </div>
                          <Show when={vv().hint}>
                            {(h) => (
                              <p class="field-hint" data-item={upgrading() ? "general.restart#unavailable" : undefined}>
                                {h()}
                              </p>
                            )}
                          </Show>
                        </>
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
                  </>
                )}
              </Show>
            </div>
          );
        }}
      </Show>
    );
  };

  const Updates = (): JSX.Element => {
    const s = () => updatesState();
    const running = () => s()?.job?.state === "running";
    return (
      <Show when={ready() && s()}>
        {(st) => {
          const offer = () => offerOfNow(st());
          const back = () => backOf(st());
          const withdrawn = () => withdrawnOf(st());
          const held = () => heldWithdrawnOf(st());
          const notice = () => upgradedLine(st().job, Date.now());
          const copyPath = () => {
            const j = st().job;
            return j && j.back && j.state !== "running" && recentJob(j, Date.now()) && j.settingsCopy ? j.settingsCopy : null;
          };
          return (
            <div class="stack-5 settings-general-updates">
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
              <Show when={!st().running.canUpgrade && st().running.whyNot}>
                <p class="field-hint">{st().running.whyNot}</p>
              </Show>
              <div class="settings-updates-status" aria-live="polite">
                <div data-item="general.check-now#status">
                  <p class="settings-updates-checked">{checkedLine(st())}</p>
                  <Show when={!st().checking && !checkNow.running() && resultOf(st())}>
                    {(r) => <p class="settings-updates-result">{resultLine(r(), st().settings.source)}</p>}
                  </Show>
                </div>
                <Show when={resultOf(st())?.state === "back" && !back() && goBackWhyNot(st().running.kind)}>
                  {(why) => <p class="field-hint">{why()}</p>}
                </Show>
                <Show when={st().autoRefusal}>
                  <p class="field-hint" data-item="general.auto-upgrade#refused">
                    Upgrade automatically didn't start: {st().autoRefusal}
                  </p>
                </Show>
                <Show when={notice() || copyPath()}>
                  <div data-item="general.version#last-upgrade">
                    <Show when={notice()}>
                      {(line) => (
                        <p class="settings-updates-checked" data-item="general.version#upgrade-notice">
                          {line()}
                        </p>
                      )}
                    </Show>
                    <Show when={copyPath()}>
                      {(path) => (
                        <p class="field-hint">
                          Your settings from before going back are saved in <code>{path()}</code>.{" "}
                          <CopyButton label="Copy Path" text={() => path()} onCopy={(text) => copyText(text, "Copied the path.")} />
                        </p>
                      )}
                    </Show>
                  </div>
                </Show>
              </div>

              <Show when={!running() && offer()}>
                {(tgt) => (
                  <div class="settings-updates-offer">
                    <Show when={tgt().notesUrl && !(tgt().version && st().notesAvailable)}>
                      <a class="settings-updates-link" data-item="general.version#release-notes" href={tgt().notesUrl!} target="_blank" rel="noreferrer">
                        {tgt().version ? "Release Notes" : "See the Changes"}
                      </a>
                    </Show>
                    <div data-item={upgradeAct.error() ? "general.check-now#error" : "general.upgrade#offer"}>
                      <ButtonRow
                        action={upgradeAct}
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
                  </div>
                )}
              </Show>

              <Show when={st().job}>
                {(job) => (
                  <Show
                    when={job().state === "running"}
                    fallback={
                      <Show when={job().state !== "succeeded" && recentJob(job(), Date.now())}>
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
                      </Show>
                    }
                  >
                    <div class="settings-updates-progress" role="status" data-item="general.upgrade#progress">
                      <p>
                        {job().back ? "Going back to" : "Upgrading to"} {job().to.label}
                        {job().step === "rolling-back" ? " · putting the previous version back" : ""}
                      </p>
                      <ol class="settings-updates-steps">
                        <For each={STEPS}>
                          {(x) => {
                            const at = () => STEPS.findIndex((y) => y.step === job().step);
                            const mineStep = STEPS.findIndex((y) => y.step === x.step);
                            return (
                              <li classList={{ done: mineStep < at(), now: mineStep === at() }} aria-current={mineStep === at() ? "step" : undefined}>
                                {x.label}
                              </li>
                            );
                          }}
                        </For>
                      </ol>
                    </div>
                  </Show>
                )}
              </Show>

              <div class="settings-updates-actions stack-2">
                <div data-item={checkNow.error() ? "general.check-now#error" : "general.check-now#action"}>
                  <ButtonRow action={checkNow} />
                </div>
                <DisclosureRow disclosure={notesDisclosure} />
              </div>
            </div>
          );
        }}
      </Show>
    );
  };

  const views: Record<string, () => JSX.Element> = {
    "chats-folder": () => <Show when={ready()}>{(ChatsFolder as () => JSX.Element)()}</Show>,
    server: Server,
    updates: Updates,
  };

  return {
    views,
    actions: { checkNow, upgradeAct, restartAct, readNotesAct, changeAct, resumeAct, chooseAnotherAct, cancelMoveAct, cancelPreviewAct, moveChatsAct },
    disclosure: notesDisclosure,
  };
}

const SCREEN = screenOver([updatesForm, browserForm, chatHomesForm, contextForm, agentCpuForm], pageTransport);

/** General's own parts, by the page's view names. */
export const GENERAL_VIEWS = SCREEN.views;
/** Every action binding the screen draws (views included), so the page's visit end clears their errors and confirms. */
export const GENERAL_ACTIONS = SCREEN.actions;

/**
 * Settings → General (tab id `general`, §app.settings-dialog/general): this browser's preferences, this host's
 * new-chat settings, chats folder and CPU ceiling, its server and its updates. Drawn by the Settings kit from its
 * page (src/lib/settings-pages/general.ts) over its five forms (general-draft.ts): four immediate and Updates staged
 * ("Updates" in the footer), so every control is a kit row over a field binding. Read when the tab opens.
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
  createEffect(() => {
    if (!updatesForm.loaded()) return;
    const d = updatesForm.field("general.update-source").value();
    if (d?.kind !== "release") return;
    const st = updatesState();
    if (st && !st.releases && !listing()) {
      const w = pageTransport;
      void (async () => {
        try {
          const a = await route<UpdatesState>(w, "/api/updates/releases", { method: "POST" });
          if (a.ok) setUpdatesState(a.body);
        } catch {
          // the editor's own list shows the failure when a read is asked for
        }
      })();
    }
    if (!d.tag) {
      const here = st?.releases?.releases.find((r) => r.running && !r.withdrawn);
      if (here) updatesForm.field("general.update-source").pick({ kind: "release", tag: here.tag });
    }
  });
  return (
    <PageView
      page={PAGE}
      forms={[updatesForm, browserForm, chatHomesForm, contextForm, agentCpuForm]}
      words={GENERAL_WORDS}
      views={GENERAL_VIEWS}
      editors={GENERAL_EDITORS}
      actions={GENERAL_ACTIONS}
    />
  );
}

export { GENERAL_FORM_OPTIONS };
