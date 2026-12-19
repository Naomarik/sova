import { createSignal } from "solid-js";
import type { ExtensionReview, ExtensionsInstalled } from "../../shared/extension-loader";

/**
 * Settings → Extensions' standing and its screen-local state, outside the component so the R1 render check's named
 * states (src/components/ExtensionsSettings.states.ts) can put the screen in a state and draw the same views and
 * editors. Solid signals: views and editors read them reactively; the named states set them.
 */

/** The last GET /api/extensions/installed answer: the list the views and editors draw. */
const [answer, setAnswer] = createSignal<ExtensionsInstalled | null>(null);
export const extensionsAnswer = answer;
export function noteExtensionsAnswer(next: ExtensionsInstalled | null): void {
  setAnswer(next);
}

/** The review-failure line at the list level (EXT-010): Review on a row whose entry couldn't be inspected. */
const [rowError, setRowError] = createSignal<string | null>(null);
export const extensionsRowError = rowError;
export const setExtensionsRowError = setRowError;

/** What inspecting the chosen folder answered. */
export type InspectState = { state: "loading" } | { state: "ok"; review: ExtensionReview } | { state: "error"; reason: string } | null;

/** The inline add flow: closed, showing its folder step, or showing its review step. */
export type FolderAdd = { step: "folder"; forId?: string; changed?: boolean; picked?: string; browsing?: boolean; inspect?: InspectState };
export type ReviewAdd = {
  step: "review";
  mode: "install" | "approve" | "folder";
  review: ExtensionReview;
  folder?: string;
  forId?: string;
  changed?: boolean;
};
export type AddState = { step: "closed" } | FolderAdd | ReviewAdd;

const [add, setAdd] = createSignal<AddState>({ step: "closed" });
export const extensionsAdd = add;
export const setExtensionsAdd = setAdd;
export function closeAdd(): void {
  setAdd({ step: "closed" });
}

/** The review panel's inline failure (EXT-042), cleared when the flow closes or another press starts. */
const [flowError, setFlowError] = createSignal<string | null>(null);
export const extensionsFlowError = flowError;
export const setExtensionsFlowError = setFlowError;

/** Whether newer code is on this computer and this copy can restart itself (Needs a Newer Sova's Restart Sova). */
const [restartAvailable, setRestartAvailable] = createSignal(false);
export const extensionsRestartAvailable = restartAvailable;
export const setExtensionsRestartAvailable = setRestartAvailable;

/** Per-row UI state: a press's busy state, its error line, the open removal confirm and the log's lines. */
export interface RowUi {
  busy?: boolean;
  error?: string | null;
  confirm?: boolean;
  deleteData?: boolean;
  log?: string[] | null;
}
const [rowUi, setRowUi] = createSignal<Readonly<Record<string, RowUi>>>({});
export const extensionsRowUi = rowUi;
export const rowUiOf = (key: string): RowUi => rowUi()[key] ?? {};
export function patchRowUi(key: string, patch: Partial<RowUi>): void {
  setRowUi((all) => ({ ...all, [key]: { ...(all[key] ?? {}), ...patch } }));
}

/** The resolvers of open inline removal confirmations, by row key (not reactive: the panel shows through state). */
const confirms = new Map<string, (yes: boolean) => void>();

/** Opens a row's removal confirmation: the action's ask() waits on the person's answer. */
export function openConfirm(key: string, resolve: (yes: boolean) => void): void {
  confirms.get(key)?.(false);
  confirms.set(key, resolve);
  patchRowUi(key, { confirm: true, error: null });
}

/** The person's answer in a row's removal confirmation (Keep: false; Remove: true). */
export function replyConfirm(key: string, yes: boolean): void {
  const resolve = confirms.get(key);
  confirms.delete(key);
  if (!yes) patchRowUi(key, { confirm: false });
  resolve?.(yes);
}

/**
 * What the live screen lends the module-level views and editors: refresh the list, announce a landed change, and
 * the way into Settings → General at Server. No-ops until the tab mounts (and in the R1 render check).
 */
export const extensionsScreen = {
  refresh: (): void => {},
  announce: (_text: string): void => {},
  openGeneralServer: (): void => {},
};

/** Back to the closed, quiet state with no standing: the starting point of every named R1 state. */
export function resetExtensionsScreen(): void {
  setAnswer(null);
  setRowError(null);
  setAdd({ step: "closed" });
  setRowUi({});
  setFlowError(null);
  setRestartAvailable(false);
  confirms.clear();
}
