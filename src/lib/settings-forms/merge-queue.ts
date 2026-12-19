import type { VerbResult } from "../../../shared/project-contract";
import type { MergeQueueView } from "../../../shared/merge-queue";
import type { FormRead, FormSpec, ScreenForm, Transport, Values } from "../../../shared/settings-kit";
import { MERGE_QUEUE } from "../../../shared/settings/merge-queue";
import { computerValuesOf, hasOriginOf, mqRoute, projectValuesOf, type ComputerIds, type ProjectIds } from "../merge-queue-form";
import { mergeQueueLiveState, viewNow, busyNow, pendingBusyNow } from "../merge-queue-state";
import { knowDeclarations } from "../settings-kit/declarations";
import type { ScreenFormOptions } from "../settings-kit/form";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(MERGE_QUEUE);

/** The project a form's transport is scoped to: its id (the settings routes) and its root path (the queue view). */
export interface MqScope {
  id: string;
  root: string;
}
const scopes = new WeakMap<Transport, MqScope>();
/** A transport carrying one project's scope, for the page's live forms and the tests' forms. */
export function scopedTransport(scope: MqScope, t: Transport): Transport {
  const s: Transport = (path, init) => t(path, init);
  scopes.set(s, scope);
  return s;
}
export const setTransportScope = (t: Transport, scope: MqScope): void => void scopes.set(t, scope);
export const scopeOf = (t: Transport): MqScope => {
  const s = scopes.get(t);
  if (!s) throw new Error("settings: this merge queue transport has no project scope");
  return s;
};

/** The screen's changed-notice: the live factory plugs in the queue's own refresh after a save, switch or clear. */
let notifyChanged: () => void = () => {};
export function setQueueChangedNotifier(fn: () => void): void {
  notifyChanged = fn;
}
export const queueChanged = (): void => {
  try {
    notifyChanged();
  } catch {
    // a listener's failure never fails a save
  }
};

/** The last queue view each transport read, for the form writes' outcome words. */
const lastViews = new WeakMap<Transport, MergeQueueView>();
export const lastViewOf = (t: Transport): MergeQueueView | undefined => lastViews.get(t);

/**
 * The form's own write reads afresh before sending (Kit writeOnce); a screen action that already holds the screen's
 * last read lets that one read come from it, so an ordinary save sends the write and the one re-read after it
 * (today's two requests), not a second queue read in front. Consumed once, immediately.
 */
let cachedPreRead = false;
export function withCachedPreRead<T>(fn: () => T): T {
  cachedPreRead = true;
  try {
    return fn();
  } finally {
    cachedPreRead = false;
  }
}
const takeCached = (t: Transport): MergeQueueView | undefined => {
  if (!cachedPreRead) return undefined;
  cachedPreRead = false;
  return lastViews.get(t);
};

/** One read of the queue view shared by the screen's forms (POST /api/project-services/merge.status), as today. */
const sharedRead = new WeakMap<Transport, Promise<MergeQueueView>>();
export function readQueueView(t: Transport): Promise<MergeQueueView> {
  let pending = sharedRead.get(t);
  if (!pending) {
    const asked = (async () => {
      const a = await mqRoute<VerbResult>(t, "/api/project-services/merge.status", { method: "POST", body: { project: scopeOf(t).root } });
      if (!a.ok) throw new Error(a.message);
      const view = a.body.merge?.view;
      if (!view) throw new Error("The queue gave no answer.");
      lastViews.set(t, view);
      const st = mergeQueueLiveState;
      st.setQueueView(view);
      st.setQueueLoading(false);
      st.setQueueError(null);
      return view;
    })()
      .catch((err: unknown) => {
        const said = err instanceof Error ? err.message : String(err);
        mergeQueueLiveState.setQueueLoading(false);
        mergeQueueLiveState.setQueueError(said);
        throw err;
      })
      .finally(() => {
        if (sharedRead.get(t) === asked) sharedRead.delete(t);
      });
    sharedRead.set(t, asked);
    pending = asked;
  }
  return pending;
}
/** A write ends the sharing first: no read asked after a save takes an answer from before it. */
export const endReadSharing = (t: Transport): void => void sharedRead.delete(t);

const PROJECT_DEFAULTS: Values<ProjectIds> = {
  "merge-queue.land": "local",
  "merge-queue.squash": false,
  "merge-queue.push": false,
  "merge-queue.delete-branches": false,
  "merge-queue.scan": "names-and-secrets",
  "merge-queue.checks": null,
  "merge-queue.reuse": true,
  "merge-queue.review": false,
};
const COMPUTER_DEFAULTS: Values<ComputerIds> = {
  "merge-queue.land-here": null,
  "merge-queue.scan-here": null,
  "merge-queue.review-model": null,
  "merge-queue.thread-model": null,
};

async function readProjectForm(t: Transport): Promise<FormRead<ProjectIds>> {
  const v = takeCached(t) ?? (await readQueueView(t));
  return { values: v.settings ? projectValuesOf(v.settings, hasOriginOf(v)) : PROJECT_DEFAULTS };
}
async function readComputerForm(t: Transport): Promise<FormRead<ComputerIds>> {
  const v = takeCached(t) ?? (await readQueueView(t));
  return { values: v.settings ? computerValuesOf(v.settings) : COMPUTER_DEFAULTS };
}
async function readSwitchForm(t: Transport): Promise<FormRead<"merge-queue.on">> {
  return { values: { "merge-queue.on": !(takeCached(t) ?? (await readQueueView(t))).off } };
}

/** The own-confirm form's write, typed by its eight project-file settings. */
export const MERGE_QUEUE_PROJECT_FORM: FormSpec<ProjectIds> & { readonly screen: "merge-queue" } = {
  screen: "merge-queue",
  label: "Merge Queue",
  save: "own-confirm",
  settings: [
    "merge-queue.land",
    "merge-queue.squash",
    "merge-queue.push",
    "merge-queue.delete-branches",
    "merge-queue.scan",
    "merge-queue.checks",
    "merge-queue.reuse",
    "merge-queue.review",
  ],
  read: readProjectForm,
  write: (t, next, fresh) => import(/* user-action */ "../merge-queue-writes").then((m) => m.writeProject(t, next, fresh)),
};

/** The this-computer form: the override choices and the two model picks, each saving at once. */
export const MERGE_QUEUE_COMPUTER_FORM: FormSpec<ComputerIds> & { readonly screen: "merge-queue" } = {
  screen: "merge-queue",
  label: "This computer",
  save: "immediate",
  settings: ["merge-queue.land-here", "merge-queue.scan-here", "merge-queue.review-model", "merge-queue.thread-model"],
  read: readComputerForm,
  write: (t, next, fresh) => import(/* user-action */ "../merge-queue-writes").then((m) => m.writeComputer(t, next, fresh)),
};

/** The queue switch: one immediate switch, kept on this computer. */
export const MERGE_QUEUE_SWITCH_FORM: FormSpec<"merge-queue.on"> & { readonly screen: "merge-queue" } = {
  screen: "merge-queue",
  label: "Queue switch",
  save: "immediate",
  settings: ["merge-queue.on"],
  read: readSwitchForm,
  write: (t, next, fresh) => import(/* user-action */ "../merge-queue-writes").then((m) => m.writeSwitch(t, next, fresh)),
};

/** Settings → Merge Queue's forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"merge-queue">[] = [MERGE_QUEUE_SWITCH_FORM, MERGE_QUEUE_COMPUTER_FORM, MERGE_QUEUE_PROJECT_FORM];

/** The project-file form's lock: the queue off, an uncommitted edit, a waiting save or the screen's own busy state. */
export function projectLockNow(): string | null {
  const v = viewNow();
  if (v?.off) return "The merge queue is off for this project.";
  const s = v?.settings;
  if (s?.editBlocked) return s.editBlocked.endsWith(".") ? s.editBlocked : `${s.editBlocked}.`;
  if (s?.pendingSave) return s.pendingSave.failed ? "The waiting save couldn't be applied." : "A save is waiting for the current branch.";
  if (pendingBusyNow()) return "Saving…";
  if (busyNow()) return "The merge queue is busy right now.";
  return null;
}

/** The screen's form options, shared by the page and R1 (ScreenFormOptions). */
export const MERGE_QUEUE_FORM_OPTIONS: ScreenFormOptions = (spec) => {
  if (spec.label === MERGE_QUEUE_PROJECT_FORM.label) return { locked: () => projectLockNow() };
  if (spec.label === MERGE_QUEUE_COMPUTER_FORM.label) return { locked: () => (viewNow()?.off ? "The merge queue is off for this project." : null) };
  return {};
};
