import { createSignal } from "solid-js";
import type { MergeQueueView } from "../../shared/merge-queue";
import type { LandHow } from "../../shared/merge-queue";
import type { MergeQueueSettings, ScanLevel } from "../../shared/merge-queue-settings";
import type { InLine } from "./queue-switch";

/** One project the Project picker lists, as GET /api/projects answers it. */
export interface MqProject {
  id: string;
  name: string;
  root: string;
}

/** What a save that landed said, and the request's link when one opened. */
export interface MqSaveOutcome {
  text: string;
  link?: { href: string; label: string };
}

/** What Settings → Merge Queue reads beside its forms, and the visit's temporary state. R1 named states override any
    key (MergeQueueOverride); the live page has none (override null → the live signals). No DOM. */
export interface LiveState {
  started: boolean;
  projects: MqProject[] | null;
  projectsError: string | null;
  picked: string | null;
  view: MergeQueueView | null;
  queueLoading: boolean;
  queueError: string | null;
  busy: boolean;
  confirmBusy: boolean;
  askSwitch: string | null;
  asking: InLine | null;
  switchBusy: boolean;
  switchOutcome: string | null;
  switchRefused: string | null;
  landPicked: LandHow | null;
  landWhere: "computer" | "project";
  landStatus: string | null;
  landError: string | null;
  scanPicked: ScanLevel | null;
  scanWhere: "computer" | "project";
  scanStatus: string | null;
  scanError: string | null;
  setupRunning: boolean;
  setupOpened: string | null;
  setupError: string | null;
  showAllChecks: boolean;
  folder: "review" | "thread" | null;
  modelChoosing: "review" | "thread" | null;
  modelError: { which: "review" | "thread"; message: string } | null;
  lastSave: MqSaveOutcome | null;
  saveError: string | null;
  pendingBusy: boolean;
  pendingError: string | null;
}
export type MergeQueueOverride = Partial<LiveState>;

const INITIAL: LiveState = {
  started: false,
  projects: null,
  projectsError: null,
  picked: null,
  view: null,
  queueLoading: true,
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
};

const [live, setLive] = createSignal<LiveState>(INITIAL);
const [override, setOverride] = createSignal<MergeQueueOverride | null>(null);
export const mergeQueueOverride = override;
export const setMergeQueueOverride = (next: MergeQueueOverride | null): void => void setOverride(next);

/** One key: a named state's override when it sets it, else the live signal. */
const now = <K extends keyof LiveState>(k: K): LiveState[K] => {
  const o = override();
  return (o && Object.hasOwn(o, k) ? o[k] : live()[k]) as LiveState[K];
};
const setK = <K extends keyof LiveState>(k: K, v: LiveState[K]): void => void setLive((s) => ({ ...s, [k]: v }));

export const setStarted = (v: boolean): void => setK("started", v);
/** A visit's or a switch's temporary state back to its start (desk 3): statuses, pending choices, folders, models. */
const VISIT = {
  askSwitch: null, asking: null, switchBusy: false, switchOutcome: null, switchRefused: null,
  landPicked: null, landWhere: "computer", landStatus: null, landError: null,
  scanPicked: null, scanWhere: "computer", scanStatus: null, scanError: null,
  setupRunning: false, setupOpened: null, setupError: null, showAllChecks: false, folder: null,
  modelChoosing: null, modelError: null, lastSave: null, saveError: null, pendingBusy: false, pendingError: null, busy: false,
} satisfies Partial<LiveState>;
export const resetVisit = (): void => void setLive((s) => ({ ...s, ...VISIT }));
export const setProjects = (v: MqProject[] | null): void => setK("projects", v);
export const setProjectsError = (v: string | null): void => setK("projectsError", v);
export const setPicked = (v: string | null): void => setK("picked", v);
export const setQueueView = (v: MergeQueueView | null): void => setK("view", v);
export const setQueueLoading = (v: boolean): void => setK("queueLoading", v);
export const setQueueError = (v: string | null): void => setK("queueError", v);
export const setBusy = (v: boolean): void => setK("busy", v);
export const setAskSwitch = (v: string | null): void => setK("askSwitch", v);
export const setAsking = (v: InLine | null): void => setK("asking", v);
export const setSwitchBusy = (v: boolean): void => setK("switchBusy", v);
export const setSwitchOutcome = (v: string | null): void => setK("switchOutcome", v);
export const setSwitchRefused = (v: string | null): void => setK("switchRefused", v);
export const setLandPicked = (v: LandHow | null): void => setK("landPicked", v);
export const setLandWhere = (v: "computer" | "project"): void => setK("landWhere", v);
export const setLandStatus = (v: string | null): void => setK("landStatus", v);
export const setLandError = (v: string | null): void => setK("landError", v);
export const setScanPicked = (v: ScanLevel | null): void => setK("scanPicked", v);
export const setScanWhere = (v: "computer" | "project"): void => setK("scanWhere", v);
export const setScanStatus = (v: string | null): void => setK("scanStatus", v);
export const setScanError = (v: string | null): void => setK("scanError", v);
export const setSetupRunning = (v: boolean): void => setK("setupRunning", v);
export const setSetupOpened = (v: string | null): void => setK("setupOpened", v);
export const setSetupError = (v: string | null): void => setK("setupError", v);
export const setShowAllChecks = (v: boolean): void => setK("showAllChecks", v);
export const setFolder = (v: "review" | "thread" | null): void => setK("folder", v);
export const setModelChoosing = (v: "review" | "thread" | null): void => setK("modelChoosing", v);
export const setModelError = (v: { which: "review" | "thread"; message: string } | null): void => setK("modelError", v);
export const setLastSave = (v: MqSaveOutcome | null): void => setK("lastSave", v);
export const setSaveError = (v: string | null): void => setK("saveError", v);
export const setPendingBusy = (v: boolean): void => setK("pendingBusy", v);
export const setPendingError = (v: string | null): void => setK("pendingError", v);

export const projectsNow = (): MqProject[] | null => now("projects");
export const projectsErrorNow = (): string | null => now("projectsError");
export const pickedNow = (): string | null => now("picked");
export const viewNow = (): MergeQueueView | null => now("view");
export const queueLoadingNow = (): boolean => now("queueLoading");
export const queueErrorNow = (): string | null => now("queueError");
export const busyNow = (): boolean => now("busy");
export const confirmBusyNow = (): boolean => now("confirmBusy");
export const askSwitchNow = (): string | null => now("askSwitch");
export const askingNow = (): InLine | null => now("asking");
export const switchBusyNow = (): boolean => now("switchBusy");
export const switchOutcomeNow = (): string | null => now("switchOutcome");
export const switchRefusedNow = (): string | null => now("switchRefused");
export const landPickedNow = (): LandHow | null => now("landPicked");
export const landWhereNow = (): "computer" | "project" => now("landWhere");
export const landStatusNow = (): string | null => now("landStatus");
export const landErrorNow = (): string | null => now("landError");
export const scanPickedNow = (): ScanLevel | null => now("scanPicked");
export const scanWhereNow = (): "computer" | "project" => now("scanWhere");
export const scanStatusNow = (): string | null => now("scanStatus");
export const scanErrorNow = (): string | null => now("scanError");
export const setupRunningNow = (): boolean => now("setupRunning");
export const setupOpenedNow = (): string | null => now("setupOpened");
export const setupErrorNow = (): string | null => now("setupError");
export const showAllChecksNow = (): boolean => now("showAllChecks");
export const folderNow = (): "review" | "thread" | null => now("folder");
export const modelChoosingNow = (): "review" | "thread" | null => now("modelChoosing");
export const modelErrorNow = (): { which: "review" | "thread"; message: string } | null => now("modelError");
export const lastSaveNow = (): MqSaveOutcome | null => now("lastSave");
export const saveErrorNow = (): string | null => now("saveError");
export const pendingBusyNow = (): boolean => now("pendingBusy");
export const pendingErrorNow = (): string | null => now("pendingError");

/** The picked project's settings, when the queue view carries them. */
export const settingsNow = (): MergeQueueSettings | null => viewNow()?.settings ?? null;

/** The current project from the projects list and the picked id (or the first). */
export const currentProjectNow = (): MqProject | null => {
  const list = projectsNow() ?? [];
  return list.find((p) => p.id === pickedNow()) ?? list[0] ?? null;
};

/** Whether the screen has opened; a named state's override counts as opened. */
export const startedNow = (): boolean => override() !== null || live().started;

/** Whether the projects list is being read (null: not yet answered). */
export const projectsLoadingNow = (): boolean => startedNow() && projectsNow() === null && projectsErrorNow() === null;

/** The live setters the forms write (the page's own instance). */
export const mergeQueueLiveState = { setQueueView, setQueueLoading, setQueueError, setSaveError };

/** Tests: forget every live signal and any override, as a fresh page load has them. */
export function resetMergeQueueState(): void {
  setOverride(null);
  setLive(INITIAL);
}
