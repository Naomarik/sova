// Settings → Merge Queue's DOM-free wiring: the live factory the page and the tests share. It reads the projects list
// and the picked project's queue view, makes the screen's three forms and their hold, and holds every action the views
// and editors press (the queue switch's confirm, the landing and scan pending choices and overrides, the setup chat,
// the models, the own-confirm project save and its waiting save). No DOM.
import { createSignal, type Accessor } from "solid-js";
import type { ProjectSummary } from "../../shared/projects";
import type { ScanLevel } from "../../shared/merge-queue-settings";
import type { ActionBinding, FormBinding, Transport } from "../../shared/settings-kit";
import type { Action } from "../../shared/settings/declare";
import type { Cells } from "./settings-kit/cells";
import { createHeld, type Held } from "./settings-kit/held";
import { createForm, type ScreenFormOptions } from "./settings-kit/form";
import { createAction } from "./settings-kit/actions";
import { mqRoute, refusalOf, type ProjectIds } from "./merge-queue-form";
import type { LandHow } from "./merge-queue-requests";
import * as S from "./merge-queue-state";
import {
  MERGE_QUEUE_COMPUTER_FORM,
  MERGE_QUEUE_FORM_OPTIONS,
  MERGE_QUEUE_PROJECT_FORM,
  MERGE_QUEUE_SWITCH_FORM,
  setQueueChangedNotifier,
  scopedTransport,
  type MqScope,
} from "./settings-forms/merge-queue";
import { joinHold } from "./settings-draft";
import { projectLockNow } from "./settings-forms/merge-queue";
import { closeSettings } from "./settings-nav";
import { sortProjects } from "./projects";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { announce as appAnnounce } from "./ui-state";
import { onMergeChanged } from "./merge-queue-change";
import { setSaveError } from "./merge-queue-state-lazy";

/** One project the Project picker lists. */
export interface MqProjectRow {
  id: string;
  name: string;
  root: string;
}

/** The page's own reads and side effects, injected so tests run the same wiring on a stand-in. */
export interface MergeQueueLiveDeps {
  transport: Transport;
  cells: Cells;
  notify?: () => void;
  closeSettings?: () => void;
  navigate?: (hash: string) => void;
  announce?: (text: string) => void;
  join?: (held: Held) => () => void;
}

export interface MergeQueueForms {
  switchForm: FormBinding<"merge-queue.on">;
  computerForm: FormBinding<"merge-queue.land-here" | "merge-queue.scan-here" | "merge-queue.review-model" | "merge-queue.thread-model">;
  projectForm: FormBinding<ProjectIds>;
  held: Held;
}

export interface MergeQueueLive extends MergeQueueForms {
  forms(): MergeQueueForms;
  /** The declared actions the page draws (ButtonRow): the setup chat and the save-to-project trigger. */
  setupAction: ActionBinding;
  saveTrigger: ActionBinding;
  open(projectId?: string | null): Promise<void>;
  /** Stop watching the queue's change feed and clear the visit's temporary state; staged edits stay. */
  leave(): void;
  reload(): Promise<void>;
  pickProject(next: string): Promise<void>;
  keepEditing(): void;
  discardAndSwitch(): Promise<void>;
  cancelSwitchOff(): void;
  confirmSwitchOff(): Promise<void>;
  pickLand(how: LandHow): void;
  setLandWhere(where: "computer" | "project"): void;
  saveLandComputer(): Promise<void>;
  saveLandProject(): Promise<void>;
  clearLandOverride(): Promise<void>;
  cancelLand(): void;
  pickScan(level: ScanLevel): void;
  setScanWhere(where: "computer" | "project"): void;
  saveScanComputer(): Promise<void>;
  saveScanProject(): Promise<void>;
  clearScanOverride(): Promise<void>;
  cancelScan(): void;
  openSetupChat(): Promise<void>;
  toggleShowAll(): void;
  toggleFolder(which: "review" | "thread"): void;
  toggleModelPicker(which: "review" | "thread"): void;
  useNewChatModel(which: "review" | "thread"): Promise<void>;
  discardProject(): void;
  openConfirm(): void;
  cancelConfirm(): void;
  confirmProjectSave(): Promise<void>;
  cancelPendingSave(): Promise<void>;
  dispose(): void;
}

/** The hold of an own-confirm project form: reads the form's one hold (this module makes it and joins it). */
export const mergeQueueHeldOf = (form: FormBinding<any>): Held => createHeld(form);

const messageOf = (err: unknown): string => (err instanceof TypeError ? "The Sova server isn't reachable." : refusalOf(err));

/**
 * The live Merge Queue screen in one DOM-free factory: the same forms, hold, reads and actions the page shows, over
 * injected transport, cells and side effects. Breaking any live read, action or state write makes a test go red.
 */
export function createMergeQueueLive(deps: MergeQueueLiveDeps): MergeQueueLive {
  const { cells, transport } = deps;
  const announce = deps.announce ?? appAnnounce;
  const leaveSettings = deps.closeSettings ?? closeSettings;
  const navigate = deps.navigate ?? ((hash: string) => void (typeof location !== "undefined" && (location.hash = hash)));
  const rawNotify = deps.notify ?? (() => {});
  let ownBump = 0;
  const notify = (): void => {
    ownBump++;
    try {
      rawNotify();
    } finally {
      ownBump--;
    }
  };
  setQueueChangedNotifier(notify);
  let generation = 0;
  let leaveHold: () => void = () => {};
  let scopeProject: string | null = null;

  const makeForms = (scope: MqScope): MergeQueueForms => {
    const t = scopedTransport(scope, transport);
    let list: readonly FormBinding<any>[] = [];
    const opts: ScreenFormOptions = (spec, forms) => MERGE_QUEUE_FORM_OPTIONS(spec, forms);
    const switchForm = createForm(MERGE_QUEUE_SWITCH_FORM, t, cells, opts(MERGE_QUEUE_SWITCH_FORM, () => list)) as FormBinding<"merge-queue.on">;
    const computerForm = createForm(MERGE_QUEUE_COMPUTER_FORM, t, cells, opts(MERGE_QUEUE_COMPUTER_FORM, () => list)) as MergeQueueForms["computerForm"];
    const projectForm = createForm(MERGE_QUEUE_PROJECT_FORM, t, cells, opts(MERGE_QUEUE_PROJECT_FORM, () => list)) as FormBinding<ProjectIds>;
    list = [switchForm, computerForm, projectForm];
    const held = createHeld(projectForm);
    leaveHold();
    leaveHold = deps.join ? deps.join(held) : joinHold(held);
    scopeProject = scope.id || null;
    return { switchForm, computerForm, projectForm, held };
  };
  const [formsSignal, setForms] = createSignal<MergeQueueForms>(makeForms({ id: "", root: "" }));
  const currentForms = (): MergeQueueForms => formsSignal();
  const swapForms = (scope: MqScope): MergeQueueForms => {
    const next = makeForms(scope);
    setForms(next);
    return next;
  };

  const clearVisit = (): void => S.resetVisit();

  /** Loads the three forms; a re-read keeps a failed save's or model pick's reason (the Kit clears the form's own). */
  const loadForms = async (f: MergeQueueForms = currentForms(), keepFailures = true): Promise<void> => {
    if (keepFailures) {
      const priorSave = S.saveErrorNow() ?? f.projectForm.error()?.message ?? null;
      if (priorSave !== null) setSaveError(priorSave);
      const priorModel = S.modelErrorNow();
      if (!priorModel) {
        for (const which of ["review", "thread"] as const) {
          const a = f.computerForm.field(`merge-queue.${which}-model` as never).atOnce();
          if (a?.state === "failed") {
            S.setModelError({ which, message: a.failure.message });
            break;
          }
        }
      }
    }
    await Promise.all([f.switchForm.load(), f.computerForm.load(), f.projectForm.load()]);
  };

  // Today's subscription: the old screen re-read the queue view on every mergeChanged bump
  // (bffc7920f:src/components/settings/MergeQueueSettings.tsx:148). The factory subscribes while a screen is open
  // and unsubscribes on leaving or disposing; the re-read rebases staged edits through the forms' own load.
  let stopWatch: (() => void) | null = null;
  const watch = (): void => {
    if (stopWatch) return;
    stopWatch = onMergeChanged(() => {
      if (ownBump > 0) return;
      if (S.projectsNow() === null || !S.currentProjectNow()) return;
      void loadForms(currentForms(), true);
    });
  };
  const unwatch = (): void => {
    if (!stopWatch) return;
    stopWatch();
    stopWatch = null;
  };

  const readProjects = async (): Promise<MqProjectRow[]> => {
    const a = await mqRoute<{ projects?: ProjectSummary[] }>(transport, "/api/projects");
    if (!a.ok) throw new Error(a.message);
    return sortProjects(a.body.projects ?? []).live.map((p) => ({ id: p.id, name: p.name, root: p.root }));
  };

  const openProject = async (proj: MqProjectRow): Promise<void> => {
    clearVisit();
    S.setPicked(proj.id);
    if (scopeProject !== proj.id) {
      currentForms().held.discard();
      swapForms({ id: proj.id, root: proj.root });
    }
    S.setQueueView(null);
    S.setQueueLoading(true);
    S.setQueueError(null);
    await loadForms(currentForms(), false);
  };

  const open = async (projectId?: string | null): Promise<void> => {
    const gen = ++generation;
    S.setStarted(true);
    clearVisit();
    watch();
    S.setQueueView(null);
    S.setProjects(null);
    S.setProjectsError(null);
    S.setQueueLoading(true);
    S.setQueueError(null);
    let list: MqProjectRow[];
    try {
      list = await readProjects();
    } catch (err) {
      if (gen !== generation) return;
      S.setProjects([]);
      S.setProjectsError(messageOf(err));
      S.setQueueLoading(false);
      return;
    }
    if (gen !== generation) return;
    S.setProjects(list);
    const want = projectId ?? S.pickedNow();
    const current = list.find((p) => p.id === want) ?? list[0] ?? null;
    S.setPicked(current?.id ?? null);
    if (!current) {
      S.setQueueLoading(false);
      return;
    }
    if (scopeProject !== current.id) {
      currentForms().held.discard();
      swapForms({ id: current.id, root: current.root });
    }
    await loadForms(currentForms(), false);
  };

  const reload = async (): Promise<void> => {
    await loadForms(currentForms(), true);
  };

  const leave = (): void => {
    unwatch();
    S.resetVisit();
  };

  const keepEditing = (): void => S.setAskSwitch(null);

  // ---- the queue switch ----
  const cancelSwitchOff = (): void => S.setAsking(null);
  const act = () => import(/* user-action */ "./merge-queue-actions");
  const withCtx = () => ({ id: S.currentProjectNow()?.id ?? "", transport, notify, reload, busy: S.busyNow() });
  const switchCtx = () => ({
    currentId: S.currentProjectNow()?.id ?? null,
    dirty: currentForms().projectForm.dirty(),
    openProject,
    discardDraft: () => currentForms().held.discard(),
  });

  // ---- landing and scan: pick and cancel on the page; saves and overrides in the interaction chunk ----
  const cancelFlow = (which: "land" | "scan"): void => {
    const setPicked = which === "land" ? S.setLandPicked : S.setScanPicked;
    const setError = which === "land" ? S.setLandError : S.setScanError;
    const setStatus = which === "land" ? S.setLandStatus : S.setScanStatus;
    setPicked(null);
    setError(null);
    setStatus(null);
  };
  const pickLand = (how: LandHow): void => {
    const effective = S.viewNow()?.settings?.how?.effective ?? "local";
    S.setLandError(null);
    S.setLandStatus(null);
    S.setLandPicked(how === effective ? null : how);
  };
  const pickScan = (level: ScanLevel): void => {
    const effective = S.viewNow()?.settings?.landing.scan.effective ?? "names-and-secrets";
    S.setScanError(null);
    S.setScanStatus(null);
    S.setScanPicked(level === effective ? null : level);
  };

  // ---- the setup chat (declared action merge-queue.setup-chat) ----
  const setupAction = createAction(
    MERGE_QUEUE["merge-queue.setup-chat"],
    async (tr) => (await act()).runSetup(tr, { id: S.currentProjectNow()?.id ?? "", announce, leaveSettings, navigate }),
    transport,
    cells,
    { busy: "Opening…", disabled: () => (currentForms().projectForm.loaded() ? null : "Not read yet.") },
  );
  const openSetupChat = async (): Promise<void> => {
    await setupAction.press(() => Promise.resolve(true));
  };

  const toggleShowAll = (): void => S.setShowAllChecks(!S.showAllChecksNow());
  const toggleFolder = (which: "review" | "thread"): void => S.setFolder(S.folderNow() === which ? null : which);
  const toggleModelPicker = (which: "review" | "thread"): void => {
    S.setModelError(null);
    S.setModelChoosing(S.modelChoosingNow() === which ? null : which);
  };
  // ---- the own-confirm project save: its trigger (declared action merge-queue.save-project), confirm, waiting save ----
  const saveTriggerDecl: Action = { ...MERGE_QUEUE["merge-queue.save-project"], confirm: undefined, confirmBy: undefined };
  const saveTrigger = createAction(
    saveTriggerDecl,
    async () => {
      currentForms().held.begin();
      return { status: "skipped", why: "clean" };
    },
    transport,
    cells,
    {
      disabled: (): string | null => {
        const f = currentForms().projectForm;
        if (!f.loaded()) return "Not read yet.";
        const lock = projectLockNow();
        if (lock) return lock;
        if (f.problem()) return f.problem();
        return f.dirty() ? null : "No changes to save.";
      },
    },
  );
  const discardProject = (): void => {
    currentForms().held.discard();
    S.setLandStatus(null);
    S.setLandError(null);
    S.setScanStatus(null);
    S.setScanError(null);
    S.setLastSave(null);
    setSaveError(null);
  };
  const openConfirm = (): void => void currentForms().held.begin();
  const cancelConfirm = (): void => currentForms().held.cancel();
  const confirmProjectSave = (): Promise<void> => act().then((m) => m.confirmProjectSave(currentForms(), notify));
  const cancelPendingSave = (): Promise<void> =>
    act().then((m) => m.cancelPendingSave({ id: S.currentProjectNow()?.id ?? "", transport, notify, reload, pendingBusy: S.pendingBusyNow() }));

  const initial = currentForms();
  return {
    switchForm: initial.switchForm,
    computerForm: initial.computerForm,
    projectForm: initial.projectForm,
    held: initial.held,
    forms: currentForms,
    setupAction,
    saveTrigger,
    open,
    leave,
    reload,
    pickProject: (next) => act().then((m) => m.pickProject(next, switchCtx())),
    keepEditing,
    discardAndSwitch: () => act().then((m) => m.discardAndSwitch({ ...switchCtx(), next: S.askSwitchNow() })),
    cancelSwitchOff,
    confirmSwitchOff: () => act().then((m) => m.confirmSwitchOff(withCtx())),
    pickLand,
    setLandWhere: S.setLandWhere,
    saveLandComputer: () => act().then((m) => m.saveComputer("land", currentForms())),
    saveLandProject: () => act().then((m) => m.saveProject("land", currentForms())),
    clearLandOverride: () => act().then((m) => m.clearOverride("land", withCtx())),
    cancelLand: () => cancelFlow("land"),
    pickScan,
    setScanWhere: S.setScanWhere,
    saveScanComputer: () => act().then((m) => m.saveComputer("scan", currentForms())),
    saveScanProject: () => act().then((m) => m.saveProject("scan", currentForms())),
    clearScanOverride: () => act().then((m) => m.clearOverride("scan", withCtx())),
    cancelScan: () => cancelFlow("scan"),
    openSetupChat,
    toggleShowAll,
    toggleFolder,
    toggleModelPicker,
    useNewChatModel: (which) => act().then((m) => m.useNewChatModel(which, currentForms(), announce)),
    discardProject,
    openConfirm,
    cancelConfirm,
    confirmProjectSave,
    cancelPendingSave,
    dispose(): void {
      unwatch();
      leaveHold();
      const f = currentForms();
      f.switchForm.reset();
      f.computerForm.reset();
      f.projectForm.reset();
      S.resetVisit();
    },
  };
}
