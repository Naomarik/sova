// Settings → Merge Queue's named states for rule R1's render check: the states the kit's own (read, reading, read
// failed, save failed, saving, saved in part, saved with notes) don't reach — the project bar's loading, errors and
// empty list, not set up and unreadable, the setup chat's states, the unsaved-switch confirm, the waiting banner,
// the switch's confirm and outcomes, the off note, the landing and scan pending choices and overrides, the checks
// captions, Show Fewer and a bad time limit, the open folders, a picked model and a failed model save, a project
// without an origin, the where-it-checks shapes, and the proposed-changes list, confirm and outcomes. The live screen
// has none of these overrides, and none of these fixtures ships: they live in this test helper (desk rule: no test
// states in screen modules). The live wiring (words, views, editors, form options) is re-exported from the component
// the page renders, never copied.
import type { ActionBinding, EditorProps, FormBinding } from "../../shared/settings-kit";
import type { MergeQueueView } from "../../shared/merge-queue";
import type { MergeQueueSettings } from "../../shared/merge-queue-settings";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { makeFieldEditors, mergeQueueCheckParts } from "../components/MergeQueueFieldEditors";
import type { ProjectIds } from "./merge-queue-form";
import { setMergeQueueOverride, type MergeQueueOverride } from "./merge-queue-state";
import { mergeQueueHeldOf } from "./merge-queue-screen";

export { MERGE_QUEUE_WORDS, MERGE_QUEUE_VIEWS, MERGE_QUEUE_FORM_OPTIONS } from "../components/MergeQueueSettings";
import { MERGE_QUEUE_EDITORS as LAZY_EDITORS, MERGE_QUEUE_VIEWS, makeProjectBar, makeQueueNote } from "../components/MergeQueueSettings";
import { MergeQueueQueueNote, MergeQueueUnsavedConfirm, MergeQueueOverrideSave } from "../components/MergeQueueClickParts";
import { Proposed } from "../components/MergeQueueProposed";

// The real proposed-changes panel (the app loads it lazily; the render check needs its code compiled).
const REAL_VIEWS = { ...MERGE_QUEUE_VIEWS, proposed: (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => Proposed(ctx), "queue-note": makeQueueNote((p) => MergeQueueQueueNote(p)), "project-bar": makeProjectBar((p) => MergeQueueUnsavedConfirm(p)) };
// The real field editors (the app loads them lazily; the render check needs their code compiled).
const EAGER_EDITORS = makeFieldEditors((p) => MergeQueueOverrideSave(p));
export const MERGE_QUEUE_EDITORS = {
  ...LAZY_EDITORS,
  land: (props: EditorProps<"merge-queue.land" | "merge-queue.land-here">) => EAGER_EDITORS.MergeQueueLandEditor(props),
  scan: (props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">) => EAGER_EDITORS.MergeQueueScanEditor(props),
  checks: (props: EditorProps<"merge-queue.checks">) => EAGER_EDITORS.MergeQueueChecksEditor(props),
  "review-model": (props: EditorProps<"merge-queue.review-model">) => EAGER_EDITORS.MergeQueueReviewModelEditor(props),
  "thread-model": (props: EditorProps<"merge-queue.thread-model">) => EAGER_EDITORS.MergeQueueThreadModelEditor(props),
};

const SHA = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b";
const OPUS = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };
const check = (id: string, optional = false) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const CHECKS = [check("unit"), check("e2e"), check("lint"), check("types"), check("smoke", true)];

const PROJECTS = [
  { id: "prj_1", name: "Proof", root: "/w/proj" },
  { id: "prj_2", name: "Other", root: "/w/other" },
];

function settingsOf(over: Partial<MergeQueueSettings> = {}): MergeQueueSettings {
  return {
    at: SHA,
    projectFileDiffers: false,
    landing: { target: "master", push: false, names: { setUp: true, count: 14 }, scan: { effective: "names-and-secrets", from: "default" } },
    checks: { mode: "declared", list: CHECKS },
    setup: { steps: [] },
    review: {
      on: true,
      kit: ".sova/playbook-config/review",
      files: ["PLAYBOOK.md"],
      folder: { label: "Review instructions", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/review" } },
      model: { picked: null, effective: OPUS },
      canTurnOn: true,
    },
    thread: {
      model: { picked: null, effective: OPUS },
      playbooks: [
        { label: "Sova's method", source: { kind: "builtin", id: "merge-queue-method" } },
        { label: "This project's playbook", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/merge-queue" }, differsFromFolder: true },
      ],
    },
    fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
    how: { effective: "local", from: "project", project: "local" },
    ...over,
  };
}

function viewOf(s: MergeQueueSettings, over: Partial<MergeQueueView> = {}): MergeQueueView {
  return {
    project: "prj_1",
    root: "/w/proj",
    target: s.landing.target,
    batch: 1,
    state: "idle",
    checks: "declared",
    review: true,
    served: true,
    checking: [],
    waiting: [],
    needsYou: [],
    needsFix: [],
    recent: [],
    heads: { target: SHA, hasOrigin: true },
    at: SHA,
    settings: s,
    ...over,
  };
}

function baseOverride(s: MergeQueueSettings, viewOver: Partial<MergeQueueView> = {}, ex: MergeQueueOverride = {}): MergeQueueOverride {
  return {
    projects: PROJECTS,
    projectsError: null,
    picked: "prj_1",
    view: viewOf(s, viewOver),
    queueLoading: false,
    queueError: null,
    busy: false,
    confirmBusy: false,
    askSwitch: null,
    asking: null,
    switchBusy: false,
    switchOutcome: null,
    switchRefused: null,
    landPicked: null,
    landWhere: "computer",
    landStatus: null,
    landError: null,
    scanPicked: null,
    scanWhere: "computer",
    scanStatus: null,
    scanError: null,
    setupRunning: false,
    setupOpened: null,
    setupError: null,
    showAllChecks: false,
    folder: null,
    modelChoosing: null,
    modelError: null,
    lastSave: null,
    saveError: null,
    pendingBusy: false,
    pendingError: null,
    ...ex,
  };
}

const projectFormOf = (forms: readonly FormBinding<any>[]): FormBinding<ProjectIds> =>
  forms.find((f) => (f.spec.settings as readonly string[]).includes("merge-queue.land"))!;

const runningSetup: ActionBinding = {
  decl: MERGE_QUEUE["merge-queue.setup-chat"],
  press: async () => ({ status: "skipped", why: "busy" }),
  running: () => true,
  error: () => null,
  disabled: () => null,
  asking: () => null,
  typed: () => "",
  input: () => {},
};

/** A declared part the named state has running (R1's rule: only a button the state declares running may be aria-busy). */
const runningPart = (id: string): ActionBinding => ({
  decl: { id } as never,
  press: async () => ({ status: "skipped", why: "busy" }),
  running: () => true,
  error: () => null,
  disabled: () => null,
  asking: () => null,
  typed: () => "",
  input: () => {},
});

interface Named {
  shows?: readonly string[];
  settings?: Partial<MergeQueueSettings>;
  view?: Partial<MergeQueueView>;
  override?: MergeQueueOverride;
  edit?: (forms: readonly FormBinding<any>[]) => void | Promise<void>;
  actions?: Record<string, ActionBinding>;
}

function named(spec: Named) {
  return {
    shows: spec.shows ?? [],
    async enter(ctx: { forms: readonly FormBinding<any>[] }) {
      const s = settingsOf(spec.settings ?? {});
      setMergeQueueOverride({ ...baseOverride(s, spec.view ?? {}), ...(spec.override ?? {}) });
      await spec.edit?.(ctx.forms);
      return { views: REAL_VIEWS, ...(spec.actions ? { actions: spec.actions } : {}) };
    },
  };
}

const stageSquash = (forms: readonly FormBinding<any>[]): void => {
  projectFormOf(forms).field("merge-queue.squash").pick(true);
};
const pickChecks = (forms: readonly FormBinding<any>[]): void => {
  projectFormOf(forms).field("merge-queue.checks").pick(CHECKS);
};
const pickReviewModel = (forms: readonly FormBinding<any>[]): void => {
  const f = forms.find((x) => (x.spec.settings as readonly string[]).includes("merge-queue.review-model")) as FormBinding<"merge-queue.review-model">;
  f.field("merge-queue.review-model").pick({ model: "zai/glm-5.3", thinking: "high" });
};
const openConfirm = (forms: readonly FormBinding<any>[]): void => {
  stageSquash(forms);
  mergeQueueHeldOf(projectFormOf(forms)).begin();
};

export const MERGE_QUEUE_STATES: Readonly<Record<string, ReturnType<typeof named>>> = {
  loaded: named({
    shows: [
      "frame:merge-queue#scope",
      "merge-queue.source",
      "merge-queue.setup-chat",
      "merge-queue.on",
      "merge-queue.land",
      "merge-queue.land#local",
      "merge-queue.land#github-pr",
      "merge-queue.land#gitlab-mr",
      "merge-queue.land#push-branch",
      "merge-queue.scan",
      "merge-queue.scan#names-and-secrets",
      "merge-queue.scan#secrets-only",
      "merge-queue.scan#off",
      "merge-queue.names",
      "merge-queue.checks",
      "merge-queue.checks#caption",
      "merge-queue.checks#check-unit-when#every-time",
      "merge-queue.checks#check-unit-when#only-when-picked",
      "merge-queue.checks#show-more",
      "merge-queue.reuse",
      "merge-queue.fixed#longest-check",
      "merge-queue.fixed#source",
      "merge-queue.before-checks#setup",
      "merge-queue.fixed#setup-retry",
      "merge-queue.target",
      "merge-queue.squash",
      "merge-queue.push",
      "merge-queue.delete-branches",
      "merge-queue.review",
      "merge-queue.review-kit",
      "merge-queue.review-kit#open-folder",
      "merge-queue.review-model#shown",
      "merge-queue.review-model#choose",
      "merge-queue.review-model#source",
      "merge-queue.fixed#review-time-limit",
      "merge-queue.thread-model#choose",
      "merge-queue.thread-playbooks",
      "merge-queue.thread-playbooks#open-folder",
      "merge-queue.fixed#fresh-chat",
      "merge-queue.where#merge-copy",
    ],
    edit: pickChecks,
  }),
  "projects-loading": named({
    override: { projects: null, picked: null, view: null, queueLoading: false, projectsError: null },
    shows: ["frame:merge-queue#loading"],
  }),
  "queue-loading": named({ override: { view: null, queueLoading: true }, shows: ["frame:merge-queue#loading"] }),
  "projects-error": named({
    override: { projects: [], picked: null, view: null, queueLoading: false, projectsError: "The Sova server isn't reachable." },
    shows: ["frame:merge-queue#load-error"],
  }),
  "projects-empty": named({
    override: { projects: [], picked: null, view: null, queueLoading: false },
    shows: ["frame:merge-queue#empty"],
  }),
  "not-set-up": named({
    view: { served: false, checks: "test-command" },
    settings: { how: { effective: "local", from: "default", suggested: { how: "github-pr", why: "github.com" } } },
    shows: ["merge-queue.setup#not-set-up", "merge-queue.setup#suggestion", "merge-queue.setup-chat"],
  }),
  "setup-unavailable": named({
    view: { served: false, checks: "unset", invalid: "unexpected token at line 2" },
    shows: ["merge-queue.setup#unavailable", "frame:merge-queue#load-error"],
  }),
  "setup-running": named({ override: { setupRunning: true }, actions: { "merge-queue.setup-chat": runningSetup }, shows: ["merge-queue.setup-chat#opening"] }),
  "setup-opened": named({ override: { setupOpened: "Opened the setup chat." }, shows: ["merge-queue.setup-chat#opened"] }),
  "setup-started": named({ override: { setupOpened: "Started the setup chat." }, shows: ["merge-queue.setup-chat#opened"] }),
  "setup-error": named({ override: { setupError: "The setup chat can't open now." }, shows: ["merge-queue.setup-chat#error"] }),
  "unsaved-switch": named({
    override: { askSwitch: "prj_2" },
    shows: ["merge-queue.save-project#unsaved-switch", "merge-queue.save-project#keep-editing", "merge-queue.save-project#discard-and-switch"],
  }),
  "source-differs": named({ settings: { projectFileDiffers: true }, shows: ["merge-queue.source#differs"] }),
  blocked: named({ settings: { editBlocked: "Commit or discard the edit in the project folder first" }, shows: ["merge-queue.save-project#blocked"] }),
  "pending-waiting": named({
    settings: { pendingSave: { at: SHA, changes: { squash: true } } },
    shows: ["merge-queue.save-project#waiting", "merge-queue.save-project#cancel-waiting"],
  }),
  "pending-failed": named({
    settings: { pendingSave: { at: SHA, changes: { squash: true }, failed: "The target moved." } },
    shows: ["merge-queue.save-project#waiting-failed"],
  }),
  "cancel-waiting-done": named({
    override: { lastSave: { text: "Cancelled the waiting save. Nothing changed." } },
    shows: ["merge-queue.save-project#cancelled-waiting"],
  }),
  "switch-confirm": named({
    override: { asking: { waiting: 1, checking: 0, branches: ["feat/x"], openRequests: ["feat/y"] } },
    shows: ["merge-queue.on#confirm", "merge-queue.on#cancel-off", "merge-queue.on#turn-off"],
  }),
  "switch-turning-off": named({
    override: { asking: { waiting: 1, checking: 0, branches: ["feat/x"] }, switchBusy: true },
    actions: { "merge-queue.on#turn-off": runningPart("merge-queue.on#turn-off") },
    shows: ["merge-queue.on#turn-off"],
  }),
  "switch-outcome": named({
    override: { switchOutcome: "Turned the merge queue off and took 2 branches out of line." },
    shows: ["merge-queue.on#outcome"],
  }),
  "switch-refused": named({ override: { switchRefused: "A release is open." }, shows: ["merge-queue.on#refused"] }),
  off: named({ view: { off: true }, shows: ["merge-queue.on#off-note"] }),
  "land-suggested-signin": named({
    settings: {
      how: {
        effective: "github-pr",
        from: "project",
        project: "github-pr",
        suggested: { how: "gitlab-mr", why: "gitlab.com" },
        signIn: { ok: false, why: "Sign in to GitHub on this computer first (gh auth login)." },
      },
    },
    shows: ["merge-queue.land#suggested", "merge-queue.land#sign-in"],
  }),
  "land-clear-override": named({
    settings: { how: { effective: "local", from: "computer", computer: "local", project: "local" } },
    shows: ["merge-queue.land-here#clear"],
  }),
  "land-keep-computer": named({
    override: { landPicked: "push-branch", landWhere: "computer", landStatus: "Push branch only on this computer, from the next Land." },
    shows: [
      "merge-queue.land-here",
      "merge-queue.land-here#this-computer",
      "merge-queue.land-here#project-file",
      "merge-queue.land-here#save",
      "merge-queue.land-here#cancel",
      "merge-queue.land-here#status",
    ],
  }),
  "land-keep-project": named({
    override: { landPicked: "github-pr", landWhere: "project" },
    shows: ["merge-queue.land-here", "merge-queue.land-here#project-file", "merge-queue.land#save", "merge-queue.land-here#cancel"],
  }),
  "scan-clear": named({
    settings: { landing: { target: "master", push: false, names: { setUp: true, count: 14 }, scan: { effective: "off", from: "computer", computer: "off", project: "names-and-secrets" } } },
    shows: ["merge-queue.scan-here#clear"],
  }),
  "scan-keep-computer": named({
    override: { scanPicked: "off", scanWhere: "computer", scanStatus: "Scan: Off on this computer, from the next run and the next push." },
    shows: [
      "merge-queue.scan-here",
      "merge-queue.scan-here#this-computer",
      "merge-queue.scan-here#project-file",
      "merge-queue.scan-here#save",
      "merge-queue.scan-here#cancel",
      "merge-queue.scan-here#status",
    ],
  }),
  "scan-keep-project": named({
    override: { scanPicked: "secrets-only", scanWhere: "project" },
    shows: ["merge-queue.scan#save", "merge-queue.scan-here#cancel", "merge-queue.scan-here"],
  }),
  "checks-none": named({
    settings: { checks: { mode: "none", list: [] } },
    edit: (forms) => projectFormOf(forms).field("merge-queue.checks").pick("none"),
    shows: ["merge-queue.checks#caption"],
  }),
  "checks-test-command": named({ settings: { checks: { mode: "test-command", list: [] } }, shows: ["merge-queue.checks#caption"] }),
  "checks-show-fewer": named({ override: { showAllChecks: true }, edit: pickChecks, shows: ["merge-queue.checks#show-more"] }),
  "checks-invalid-minutes": named({
    shows: ["merge-queue.checks#time-limit-problem"],
    edit(forms) {
      const f = projectFormOf(forms);
      const field = f.field("merge-queue.checks");
      field.pick(CHECKS);
      const part = f.part("merge-queue.checks", mergeQueueCheckParts(field, CHECKS[0]!).minutes);
      part.input("1e");
    },
  }),
  "review-folder-open": named({ override: { folder: "review" }, shows: ["merge-queue.review-kit#open-folder"] }),
  "thread-folder-open": named({ override: { folder: "thread" }, shows: ["merge-queue.thread-playbooks#open-folder"] }),
  "thread-none": named({ settings: { thread: { model: { picked: null, effective: OPUS }, playbooks: [] } }, shows: ["merge-queue.thread-playbooks"] }),
  "review-model-picked": named({
    settings: {
      review: {
        on: true,
        kit: ".sova/playbook-config/review",
        files: ["PLAYBOOK.md"],
        folder: { label: "Review instructions", source: { kind: "project", project: "prj_1", ref: SHA, dir: ".sova/playbook-config/review" } },
        model: { picked: { model: "zai/glm-5.3", thinking: "high" }, effective: { model: "zai/glm-5.3", thinking: "high" } },
        canTurnOn: true,
      },
    },
    edit: pickReviewModel,
    shows: ["merge-queue.review-model#use-new-chat-model", "merge-queue.review-model#shown"],
  }),
  "review-model-failed": named({
    override: { modelError: { which: "review", message: "The model is turned off in Settings → Models." } },
    shows: ["merge-queue.review-model#save-error"],
  }),
  "thread-model-failed": named({
    override: { modelError: { which: "thread", message: "The model is turned off in Settings → Models." } },
    shows: ["merge-queue.review-model#save-error"],
  }),
  "no-origin": named({ view: { heads: { target: SHA, hasOrigin: false } }, shows: ["merge-queue.push"] }),
  "names-not-set-up": named({
    settings: { landing: { target: "master", push: false, names: { setUp: false, count: 0 }, scan: { effective: "names-and-secrets", from: "default" } } },
    shows: ["merge-queue.names"],
  }),
  "where-shape": named({
    settings: { shape: { submodules: true, lfs: true, lfsMissing: true } },
    shows: ["merge-queue.where#submodules", "merge-queue.where#lfs", "merge-queue.where#lfs-missing"],
  }),
  "landing-facts": named({
    settings: {
      setup: { steps: [{ id: "install" }, { id: "build", label: "Build" }] },
      install: { inputs: ["package.json"], timeoutSec: 600 },
      regenerate: { paths: ["pnpm-lock.yaml"], run: "pnpm install", timeoutSec: 300 },
    },
    shows: ["merge-queue.before-checks#install", "merge-queue.before-checks#regenerated"],
  }),
  "proposed-staged-local": named({
    edit: stageSquash,
    shows: ["merge-queue.save-project", "merge-queue.save-project#count", "merge-queue.save-project#discard"],
  }),
  "proposed-staged-github": named({
    settings: { how: { effective: "github-pr", from: "project", project: "github-pr" } },
    edit: stageSquash,
    shows: ["merge-queue.save-project"],
  }),
  "proposed-staged-gitlab": named({
    settings: { how: { effective: "gitlab-mr", from: "project", project: "gitlab-mr" } },
    edit: stageSquash,
    shows: ["merge-queue.save-project"],
  }),
  "proposed-staged-push": named({
    settings: { how: { effective: "push-branch", from: "project", project: "push-branch" } },
    edit: stageSquash,
    shows: ["merge-queue.save-project"],
  }),
  "proposed-confirm-local": named({
    edit: openConfirm,
    shows: ["merge-queue.save-project#confirm", "merge-queue.save-project#cancel", "merge-queue.save-project#commit"],
  }),
  "proposed-when-it-finishes": named({
    view: { current: { id: "mr_1", startedAt: SHA } as never },
    edit: openConfirm,
    shows: ["merge-queue.save-project#when-it-finishes"],
  }),
  "proposed-confirm-github": named({
    settings: { how: { effective: "github-pr", from: "project", project: "github-pr" } },
    edit: openConfirm,
    shows: ["merge-queue.save-project#open-pr"],
  }),
  "proposed-confirm-gitlab": named({
    settings: { how: { effective: "gitlab-mr", from: "project", project: "gitlab-mr" } },
    edit: openConfirm,
    shows: ["merge-queue.save-project#open-mr"],
  }),
  "proposed-confirm-push": named({
    settings: { how: { effective: "push-branch", from: "project", project: "push-branch" } },
    edit: openConfirm,
    shows: ["merge-queue.save-project#push-branch"],
  }),
  "proposed-saving": named({
    override: { confirmBusy: true },
    actions: { "merge-queue.save-project#commit": runningPart("merge-queue.save-project#commit") },
    edit: openConfirm,
    shows: ["merge-queue.save-project#commit"],
  }),
  "proposed-outcome-link": named({
    override: {
      lastSave: {
        text: "Opened PR #12 for the settings change. It applies once it's merged into master.",
        link: { href: "https://github.com/o/r/pull/12", label: "Open PR" },
      },
    },
    shows: ["merge-queue.save-project#outcome", "merge-queue.save-project#open-link"],
  }),
  "proposed-outcome-saved": named({
    override: { lastSave: { text: "Saved to master as 0123456." } },
    shows: ["merge-queue.save-project#outcome"],
  }),
  "project-save-error": named({
    override: { saveError: "The project folder has an uncommitted edit: commit or discard it first. Nothing was saved." },
    shows: ["frame:merge-queue#save-error"],
  }),
};
