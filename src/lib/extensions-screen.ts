import { createEffect, createMemo, on, onCleanup } from "solid-js";
import type { ExtensionInspect, ExtensionReview, ExtensionRow, ExtensionsInstalled } from "../../shared/extension-loader";
import type { ActionBinding, ConfirmAnswer, ConfirmOptionAsk, FormBinding, SaveOutcome, SettingIdsOf, Transport } from "../../shared/settings-kit";
import { EXTENSIONS } from "../../shared/settings/extensions";
import { removeQuestion, reviewTitle } from "../../shared/extension-questions";
import { getExtensionsInstalled, getUpdates } from "./api";
import { extensionListChanged } from "./extension-list-refresh";
import { ensureHome } from "./home-folder";
import { asksCards, EXT_APPROVE_CHANGED, onToast, throughWords } from "./extensions-settings";
import { createAction } from "./settings-kit/actions";
import type { Cell, Cells } from "./settings-kit/cells";
import { createForm, same } from "./settings-kit/form";
import { route, type RouteAnswer } from "./settings-kit/http";
import { pageTransport, solidCells } from "./settings-kit/solid";
import { announce as appAnnounce, toast as appToast } from "./ui-state";
import { devValueOf, EXTENSIONS_FORM, installedEntries, installedValueOf, trustValueOf, editsValueOf } from "./settings-forms/extensions";

/** How often the tab reads the installed list again while it is open. */
export const EXTENSIONS_POLL_MS = 3000;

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
  /** "Turn on development mode" is ticked: unticked in every new review, and never offered for a chosen folder. */
  dev?: boolean;
};
export type AddState = { step: "closed" } | FolderAdd | ReviewAdd;

/** Per-row UI state: a press's busy state, its error line, the open removal confirm (its declared options and each
 * box's value) and the log's lines. */
export interface RowUi {
  busy?: boolean;
  error?: string | null;
  confirm?: boolean;
  confirmOptions?: readonly ConfirmOptionAsk[];
  confirmChosen?: Readonly<Record<string, boolean>>;
  log?: string[] | null;
}

/** What the live screen keeps, as cells (Solid's signals in the component, plain cells in tests and R1 states). */
export interface ExtensionsState {
  answer: Cell<ExtensionsInstalled | null>;
  rowError: Cell<string | null>;
  add: Cell<AddState>;
  flowError: Cell<string | null>;
  restartAvailable: Cell<boolean>;
  rowUi: Cell<Readonly<Record<string, RowUi>>>;
  /** The resolvers of open inline removal confirmations, by row key (not reactive: the panel shows through state). */
  confirms: Map<string, (answer: ConfirmAnswer) => void>;
}

export function createExtensionsState(cells: Cells): ExtensionsState {
  return {
    answer: cells.cell<ExtensionsInstalled | null>(null),
    rowError: cells.cell<string | null>(null),
    add: cells.cell<AddState>({ step: "closed" }),
    flowError: cells.cell<string | null>(null),
    restartAvailable: cells.cell(false),
    rowUi: cells.cell<Readonly<Record<string, RowUi>>>({}),
    confirms: new Map(),
  };
}

const rowUiIn = (all: Readonly<Record<string, RowUi>>, key: string): RowUi => all[key] ?? {};

/** What the Updates button reads and offers: newer code is here and this copy can restart itself. */
export interface UpdatesAnswer {
  running?: { diskAhead?: unknown; canRestart?: boolean } | null;
}

/**
 * What the live Extensions screen needs from outside itself: its transport, the list fetch, the folder/entry
 * inspection, the updates probe, a timer for the list's refresh, and how it announces a landed change. Every one is
 * injected, so the whole wiring runs without a DOM.
 */
export interface ExtensionsDeps {
  transport: Transport;
  cells: Cells;
  /** The installed list now (component: getExtensionsInstalled; tests: a stand-in). */
  fetchInstalled: () => Promise<ExtensionsInstalled>;
  /** getUpdates() for Needs a Newer Sova (component: getUpdates; tests: a stand-in). */
  updates: () => Promise<UpdatesAnswer | null>;
  /** Call fn every ms while the screen is open; returns a cancel. */
  every: (ms: number, fn: () => void) => () => void;
  /** Announce a landed change (component: toast + the app's live region; tests: a spy). */
  announce: (text: string) => void;
  /** Switch to Settings → General at Server (Restart Sova / Open Updates). */
  openGeneralServer: () => void;
  /** The app's extension-list refresh signal (component: extensionListChanged). */
  listChanged?: () => void;
  /** Inspect a folder or an installed entry (default: POST /api/extensions/inspect over the transport). */
  inspect?: (what: { folder?: string; id?: string }) => Promise<RouteAnswer<ExtensionInspect>>;
}

/** What the screen's views and editors read and call: the standing, the add flow, per-row UI and every action. */
export interface ExtensionsViewSource {
  answer(): ExtensionsInstalled | null;
  rowError(): string | null;
  add(): AddState;
  flowError(): string | null;
  restartAvailable(): boolean;
  rowUi(key: string): RowUi;
  addStart: ActionBinding;
  reviewBusy(): boolean;
  inspectFolder(path: string): Promise<void>;
  pickAnotherFolder(): void;
  closePicker(): void;
  openReview(): void;
  closeAdd(): void;
  /** Tick or untick "Turn on development mode" in the open review. */
  setReviewDev(on: boolean): void;
  pressReviewPrimary(): Promise<void>;
  pressReview(row: ExtensionRow): Promise<void>;
  pressStart(row: ExtensionRow): Promise<void>;
  pressRestart(row: ExtensionRow): Promise<void>;
  pressChooseFolder(row: ExtensionRow): Promise<void>;
  pressRemove(row: ExtensionRow): Promise<void>;
  pressUpdates(row: ExtensionRow): Promise<void>;
  toggleLog(row: ExtensionRow): Promise<void>;
  replyConfirm(key: string, yes: boolean): void;
  setConfirmOption(key: string, option: string, on: boolean): void;
  /** The kit's action buttons (ButtonRow over createAction): each action's own binding with its parity mark. */
  reviewButton(row: ExtensionRow): ActionBinding;
  startButton(row: ExtensionRow): ActionBinding;
  restartButton(row: ExtensionRow): ActionBinding;
  logButton(row: ExtensionRow): ActionBinding;
  chooseFolderButton(row: ExtensionRow): ActionBinding;
  removeButton(row: ExtensionRow): ActionBinding;
  updatesButton(row: ExtensionRow): ActionBinding;
  confirmRemoveButton(key: string): ActionBinding;
  folderReviewButton: ActionBinding;
  installButton: ActionBinding;
  approveButton: ActionBinding;
}

/** The live screen: its source, its form and the lifecycle/state hooks the component and tests share. */
export interface ExtensionsLive {
  source: ExtensionsViewSource;
  form: FormBinding<SettingIdsOf<"extensions">>;
  state: ExtensionsState;
  /** Read the form and the list now, then keep the list fresh on the injected timer. */
  open(): Promise<void>;
  /** Stop the timer (the tab closed). */
  dispose(): void;
  /** Read the list again and tell the app its extensions may have changed. */
  refresh(): void;
  /** Say a landed change through the screen's announcement (the app's toast and live region). */
  announce(text: string): void;
  /** Read GET /api/extensions/installed into the standing (a failure keeps the last answer). */
  readInstalled(): Promise<void>;
  /** The standing, for the R1 named states. */
  noteAnswer(next: ExtensionsInstalled | null): void;
  setRowError(reason: string | null): void;
  setAdd(next: AddState): void;
  setFlowError(reason: string | null): void;
  setRestartAvailable(on: boolean): void;
  patchRow(key: string, patch: Partial<RowUi>): void;
  reset(): void;
}

const done: SaveOutcome = { status: "saved", notes: [] };
const failed = (message: string, partial = false): SaveOutcome => ({ status: "failed", message, partial });
const refused = (a: Extract<RouteAnswer<unknown>, { ok: false }>): SaveOutcome => ({
  status: a.outcome,
  message: a.message,
  partial: false,
  ...(a.status ? { http: a.status } : {}),
});
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);
const extPath = (id: string, tail = ""): string => `/api/extensions/${encodeURIComponent(id)}${tail}`;

/** A declared action as the screen presses it: a local part's copy strips the declaration's ask, a declared action keeps it. */
const partOf = (decl: (typeof EXTENSIONS)[keyof typeof EXTENSIONS], id: string, label: string) =>
  ({ ...decl, id, label, confirm: undefined, confirmBy: undefined }) as never;

/** The live Extensions screen in one DOM-free factory: every action, the add flow's inspection, removal, restart,
 * log, refresh and announcement over injected outside calls. The component calls it with Sova's own functions; the
 * tests and the R1 named states call it with stand-ins. */
export function createExtensionsLive(deps: ExtensionsDeps): ExtensionsLive {
  const state = createExtensionsState(deps.cells);
  const form = createForm(EXTENSIONS_FORM, deps.transport, deps.cells);

  const patchRow = (key: string, patch: Partial<RowUi>): void => {
    state.rowUi.set({ ...state.rowUi.get(), [key]: { ...rowUiIn(state.rowUi.get(), key), ...patch } });
  };
  const rowUi = (key: string): RowUi => rowUiIn(state.rowUi.get(), key);

  const openConfirm = (key: string, options: readonly ConfirmOptionAsk[], resolve: (answer: ConfirmAnswer) => void): void => {
    state.confirms.get(key)?.(false);
    state.confirms.set(key, resolve);
    patchRow(key, {
      confirm: true,
      error: null,
      confirmOptions: options,
      confirmChosen: Object.fromEntries(options.map((o) => [o.key, o.default])),
    });
  };
  const replyConfirm = (key: string, yes: boolean): void => {
    const resolve = state.confirms.get(key);
    state.confirms.delete(key);
    if (!yes) {
      patchRow(key, { confirm: false });
      resolve?.(false);
      return;
    }
    resolve?.({ yes: true, options: rowUi(key).confirmChosen ?? {} });
  };
  const setConfirmOption = (key: string, option: string, on: boolean): void => {
    patchRow(key, { confirmChosen: { ...(rowUi(key).confirmChosen ?? {}), [option]: on } });
  };

  let stopTimer: (() => void) | null = null;

  const noteAnswer = (next: ExtensionsInstalled | null): void => {
    const prev = state.answer.get();
    if (next && prev && JSON.stringify(prev) === JSON.stringify(next)) return;
    if (next && prev) {
      // Keep each unchanged row's own object, as the list's poll reconciled by id, so a card isn't rebuilt every read.
      const rows = next.rows.map((r) => {
        const old = prev.rows.find((p) => p.key === r.key);
        return old && JSON.stringify(old) === JSON.stringify(r) ? old : r;
      });
      state.answer.set({ ...next, rows });
    } else {
      state.answer.set(next);
    }
    if (!next || !next.rows.some((r) => r.state === "needs-newer")) return;
    void deps.updates().then(
      (u) => state.restartAvailable.set(!!(u?.running?.diskAhead && u?.running?.canRestart)),
      () => state.restartAvailable.set(false),
    );
  };

  const readInstalled = async (): Promise<void> => {
    try {
      noteAnswer(await deps.fetchInstalled());
    } catch {
      /* the last good answer stays, as the list's poll did */
    }
  };

  const listChanged = (): void => deps.listChanged?.();
  const refresh = (): void => {
    void readInstalled();
    listChanged();
  };

  // ---- the add flow and the review panel ----------------------------------------------------------------

  const addStart = createAction(
    partOf(EXTENSIONS["extensions.add"], "extensions.add#start", "Add Extension"),
    async () => {
      state.flowError.set(null);
      state.add.set({ step: "folder", browsing: true, picked: "" });
      return done;
    },
    deps.transport,
    deps.cells,
    {
      disabled: () => {
        const a = state.answer.get();
        return !a ? "Not read yet." : a.through ? throughWords(a.through) : null;
      },
      hidden: () => state.add.get().step !== "closed" || !state.answer.get() || !!state.answer.get()?.through,
    },
  );

  let inspectSeq = 0;
  const inspect = deps.inspect ?? ((what: { folder?: string; id?: string }) => route<ExtensionInspect>(deps.transport, "/api/extensions/inspect", { method: "POST", body: what }));

  const inspectFolder = async (path: string): Promise<void> => {
    const at = state.add.get();
    if (at.step !== "folder") return;
    const mine = ++inspectSeq;
    state.flowError.set(null);
    state.add.set({ ...at, picked: path, inspect: { state: "loading" } });
    const a = await inspect({ folder: path, ...(at.forId ? { id: at.forId } : {}) });
    const now = state.add.get();
    if (mine !== inspectSeq || now.step !== "folder") return;
    if (!a.ok) state.add.set({ ...now, inspect: { state: "error", reason: sentence(a.message) } });
    else if (a.body.ok) state.add.set({ ...now, inspect: { state: "ok", review: a.body.review } });
    else state.add.set({ ...now, inspect: { state: "error", reason: sentence(a.body.reason) } });
  };

  const pickAnotherFolder = (): void => {
    const at = state.add.get();
    if (at.step !== "folder") return;
    inspectSeq++;
    state.add.set({ ...at, browsing: true, inspect: null });
  };

  const closePicker = (): void => {
    const at = state.add.get();
    if (at.step !== "folder") return;
    state.add.set({ ...at, browsing: false });
  };

  const openReview = (): void => {
    const at = state.add.get();
    if (at.step !== "folder" || at.inspect?.state !== "ok") return;
    state.flowError.set(null);
    state.add.set({
      step: "review",
      mode: at.forId ? "folder" : "install",
      review: at.inspect.review,
      ...(at.picked ? { folder: at.picked } : {}),
      ...(at.forId ? { forId: at.forId } : {}),
      ...(at.changed ? { changed: true } : {}),
    });
  };

  const closeAdd = (): void => {
    state.add.set({ step: "closed" });
  };

  const setReviewDev = (on: boolean): void => {
    const at = state.add.get();
    if (at.step === "review" && at.mode !== "folder") state.add.set({ ...at, dev: on });
  };

  const reviewNow = (): ExtensionReview | null => {
    const at = state.add.get();
    return at.step === "review" ? at.review : null;
  };

  const installAction = createAction(
    EXTENSIONS["extensions.add"],
    async (t) => {
      const at = state.add.get();
      if (at.step !== "review" || !at.folder) return failed("Nothing is being reviewed.");
      const a = await route<unknown>(t, "/api/extensions/install", { method: "POST", body: { folder: at.folder, version: at.review.version, ...(at.dev ? { dev: true } : {}) } });
      if (!a.ok) return refused(a);
      return done;
    },
    deps.transport,
    deps.cells,
    { question: () => reviewTitle("install", reviewNow()?.title ?? "") },
  );

  const approveAction = createAction(
    EXTENSIONS["extensions.approve"],
    async (t) => {
      const at = state.add.get();
      if (at.step !== "review") return failed("Nothing is being reviewed.");
      const a = await route<unknown>(t, extPath(at.review.id, "/approve"), { method: "POST", body: { version: at.review.version, ...(at.dev ? { dev: true } : {}) } });
      if (!a.ok) return refused(a);
      return done;
    },
    deps.transport,
    deps.cells,
    { question: () => reviewTitle("approve", reviewNow()?.title ?? "") },
  );

  const folderAction = createAction(
    EXTENSIONS["extensions.choose-folder"],
    async (t) => {
      const at = state.add.get();
      if (at.step !== "review" || !at.folder || !at.forId) return failed("Nothing is being reviewed.");
      const a = await route<unknown>(t, extPath(at.forId, "/folder"), { method: "POST", body: { folder: at.folder, version: at.review.version } });
      if (!a.ok) return refused(a);
      return done;
    },
    deps.transport,
    deps.cells,
    { question: () => reviewTitle("folder", reviewNow()?.title ?? "") },
  );

  const reviewAction = (mode: ReviewAdd["mode"]): ActionBinding => (mode === "install" ? installAction : mode === "approve" ? approveAction : folderAction);
  const reviewBusy = (): boolean => {
    const at = state.add.get();
    return at.step === "review" ? reviewAction(at.mode).running() : false;
  };

  const landedReview = async (review: ExtensionReview): Promise<void> => {
    refresh();
    closeAdd();
    deps.announce(onToast(review.title, asksCards(review.asks)));
  };

  const sendReviewPrimary = async (at: ReviewAdd): Promise<void> => {
    const action = reviewAction(at.mode);
    state.flowError.set(null);
    const out = await action.press(() => Promise.resolve(true));
    if (out.status === "refused" || out.status === "failed") {
      state.flowError.set(at.mode !== "install" && /changed/i.test(out.message) && !out.message.includes("What changed:") ? EXT_APPROVE_CHANGED : sentence(out.message));
      return;
    }
    if (out.status === "saved") await landedReview(at.review);
  };

  const pressReviewPrimary = async (): Promise<void> => {
    const at = state.add.get();
    if (at.step !== "review") return;
    await sendReviewPrimary(at);
  };

  // ---- the installed rows' actions and per-row UI -------------------------------------------------------

  const updatesAction = (label: string) =>
    createAction(
      partOf(EXTENSIONS["extensions.add"], "extensions.installed#restart-sova", label),
      async () => {
        deps.openGeneralServer();
        return done;
      },
      deps.transport,
      deps.cells,
    );
  const restartSova = updatesAction("Restart Sova");
  const openUpdates = updatesAction("Open Updates");

  /** Runs a row action through its kit binding: busy while it runs, its failure on the row (EXT-066). */
  const pressRow = async (
    key: string,
    action: ActionBinding,
    opts: {
      ask?: Parameters<ActionBinding["press"]>[0];
      onFailure?: (message: string) => void;
      onLanded?: () => void;
    } = {},
  ): Promise<void> => {
    if (action.running() || rowUi(key).busy) return;
    patchRow(key, { busy: true, error: null });
    const out = await action.press(opts.ask ?? (() => Promise.resolve(true)));
    if (out.status === "refused" || out.status === "failed") {
      if (opts.onFailure) opts.onFailure(out.message);
      else patchRow(key, { error: out.message });
    } else if (out.status === "saved") {
      opts.onLanded?.();
    }
    patchRow(key, { busy: false });
  };

  const inspectEntry = (row: ExtensionRow): ActionBinding =>
    createAction(
      partOf(EXTENSIONS["extensions.approve"], "extensions.approve#open", "Review"),
      async (t) => {
        const a = await route<ExtensionInspect>(t, "/api/extensions/inspect", { method: "POST", body: { id: row.id } });
        if (!a.ok) return refused(a);
        if (!a.body.ok) return failed(sentence(a.body.reason));
        state.flowError.set(null);
        state.add.set({ step: "review", mode: "approve", review: a.body.review, ...(row.state === "changed" ? { changed: true } : {}) });
        return done;
      },
      deps.transport,
      deps.cells,
    );

  const programAction = (row: ExtensionRow, action: "start" | "restart", decl: never): ActionBinding =>
    createAction(
      decl,
      async (t) => {
        const a = await route<unknown>(t, extPath(row.key, "/program"), { method: "POST", body: { action } });
        if (!a.ok) return refused(a);
        refresh();
        return done;
      },
      deps.transport,
      deps.cells,
    );

  const startAction = (row: ExtensionRow): ActionBinding => programAction(row, "start", EXTENSIONS["extensions.program"] as never);
  const restartAction = (row: ExtensionRow): ActionBinding =>
    programAction(row, "restart", partOf(EXTENSIONS["extensions.program"], "extensions.program#restart", "Restart Program") as never);

  const chooseFolderAction = (row: ExtensionRow): ActionBinding =>
    createAction(
      partOf(EXTENSIONS["extensions.choose-folder"], "extensions.choose-folder", "Choose Folder"),
      async () => {
        state.flowError.set(null);
        state.add.set({ step: "folder", forId: row.id, ...(row.state === "changed" ? { changed: true } : {}), browsing: true, picked: "" });
        return done;
      },
      deps.transport,
      deps.cells,
    );

  const removeAction = (row: ExtensionRow): ActionBinding =>
    createAction(
      EXTENSIONS["extensions.remove"],
      async (t, chosen) => {
        const a = await route<unknown>(t, extPath(row.key), { method: "DELETE", body: { deleteData: chosen["delete-data"] === true } });
        if (!a.ok) return refused(a);
        patchRow(row.key, { confirm: false });
        refresh();
        return done;
      },
      deps.transport,
      deps.cells,
      { question: () => removeQuestion(row.title) },
    );

  const pressReview = (row: ExtensionRow): Promise<void> =>
    pressRow(row.key, inspectEntry(row), {
      onFailure: (message) => {
        patchRow(row.key, { error: null });
        state.rowError.set(message);
      },
    });
  const pressStart = (row: ExtensionRow): Promise<void> => pressRow(row.key, startAction(row));
  const pressRestart = (row: ExtensionRow): Promise<void> => pressRow(row.key, restartAction(row));
  const pressChooseFolder = (row: ExtensionRow): Promise<void> => pressRow(row.key, chooseFolderAction(row));
  /** Remove's inline confirm (EXT-067…EXT-071): nothing is busy while the person decides; only a confirmed DELETE runs busy. */
  const pressRemove = async (row: ExtensionRow): Promise<void> => {
    const action = removeAction(row);
    if (action.running() || rowUi(row.key).busy) return;
    patchRow(row.key, { error: null });
    let busy = false;
    const out = await action.press(
      (_question, options) =>
        new Promise<ConfirmAnswer>((resolve) => {
          openConfirm(row.key, options, (answer) => {
            const yes = typeof answer === "boolean" ? answer : answer.yes;
            if (yes) {
              busy = true;
              patchRow(row.key, { busy: true });
            }
            resolve(answer);
          });
        }),
    );
    if (out.status === "refused" || out.status === "failed") patchRow(row.key, { error: out.message });
    if (busy) patchRow(row.key, { busy: false });
  };
  const pressUpdates = (row: ExtensionRow): Promise<void> => pressRow(row.key, state.restartAvailable.get() ? restartSova : openUpdates);

  const toggleLog = async (row: ExtensionRow): Promise<void> => {
    if (rowUi(row.key).log !== null && rowUi(row.key).log !== undefined) return void patchRow(row.key, { log: null });
    const a = await route<{ lines: { t: string; text: string }[] }>(deps.transport, extPath(row.key, "/log"));
    if (!a.ok) return void patchRow(row.key, { error: sentence(a.message) });
    patchRow(row.key, { log: a.body.lines.map((l) => l.text), error: null });
  };

  // ---- the kit's action buttons over createAction (ButtonRow) -----------------------------------------------

  /** A control that is off with no reason line of its own (Notifications' NO_WHY): disables the button without drawing a line. */
  const NO_WHY = "";
  const buttonCache = new Map<string, ActionBinding>();
  const cachedButton = (cacheKey: string, make: () => ActionBinding): ActionBinding => {
    let b = buttonCache.get(cacheKey);
    if (!b) {
      b = make();
      buttonCache.set(cacheKey, b);
    }
    return b;
  };
  const busyWhy = (rowKey: string, busy = true) => (): string | null => (!form.loaded() ? NO_WHY : busy && rowUi(rowKey).busy ? NO_WHY : null);
  const rowButton = (
    cacheKey: string,
    base: (typeof EXTENSIONS)[keyof typeof EXTENSIONS],
    id: string,
    label: string,
    rowKey: string,
    run: () => Promise<void> | void,
    busy = true,
  ): ActionBinding =>
    cachedButton(cacheKey, () =>
      createAction(
        partOf(base, id, label),
        async () => {
          await run();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: busyWhy(rowKey, busy) },
      ),
    );

  const reviewButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`review:${row.key}`, EXTENSIONS["extensions.approve"], "extensions.approve#open", "Review", row.key, () => pressReview(row));
  const startButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`start:${row.key}`, EXTENSIONS["extensions.program"], "extensions.program", "Start", row.key, () => pressStart(row));
  const restartButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`restart:${row.key}`, EXTENSIONS["extensions.program"], "extensions.program#restart", "Restart Program", row.key, () => pressRestart(row));
  const logButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`log:${row.key}`, EXTENSIONS["extensions.program"], "extensions.installed#log", "View Log", row.key, () => toggleLog(row), false);
  const chooseFolderButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`choose-folder:${row.key}`, EXTENSIONS["extensions.choose-folder"], "extensions.choose-folder", "Choose Folder", row.key, () => pressChooseFolder(row));
  const removeButton = (row: ExtensionRow): ActionBinding =>
    rowButton(`remove:${row.key}`, EXTENSIONS["extensions.remove"], "extensions.remove", "Remove", row.key, () => {
      void pressRemove(row);
    });
  const updatesButton = (row: ExtensionRow): ActionBinding =>
    cachedButton(`updates:${row.key}`, () => {
      const decl = { ...(partOf(EXTENSIONS["extensions.add"], "extensions.installed#restart-sova", "Restart Sova") as unknown as Record<string, unknown>) };
      Object.defineProperty(decl, "label", { get: () => (state.restartAvailable.get() ? "Restart Sova" : "Open Updates"), enumerable: true });
      return createAction(
        decl as never,
        async () => {
          await pressUpdates(row);
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: busyWhy(row.key) },
      );
    });
  const confirmRemoveButton = (key: string): ActionBinding =>
    cachedButton(`confirm-remove:${key}`, () =>
      createAction(
        partOf(EXTENSIONS["extensions.remove"], "extensions.remove#confirm-button", "Remove"),
        async () => {
          replyConfirm(key, true);
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: busyWhy(key) },
      ),
    );
  const folderReviewButton = cachedButton("folder-review", () =>
    createAction(
      partOf(EXTENSIONS["extensions.add"], "extensions.add#review", "Review"),
      async () => {
        openReview();
        return done;
      },
      deps.transport,
      deps.cells,
      {
        disabled: () => {
          if (!form.loaded()) return NO_WHY;
          const at = state.add.get();
          return at.step === "folder" && at.inspect?.state === "ok" ? null : NO_WHY;
        },
      },
    ),
  );
  const primaryButton = (mode: "install" | "approve"): ActionBinding =>
    cachedButton(`primary:${mode}`, () =>
      createAction(
        partOf(
          mode === "install" ? EXTENSIONS["extensions.add"] : EXTENSIONS["extensions.approve"],
          mode === "install" ? "extensions.add" : "extensions.approve",
          mode === "install" ? "Install and Turn On" : "Approve",
        ),
        async () => {
          const at = state.add.get();
          if (at.step !== "review") return done;
          await sendReviewPrimary(at);
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => (!form.loaded() ? NO_WHY : null) },
      ),
    );

  const source: ExtensionsViewSource = {
    answer: () => state.answer.get(),
    rowError: () => state.rowError.get(),
    add: () => state.add.get(),
    flowError: () => state.flowError.get(),
    restartAvailable: () => state.restartAvailable.get(),
    rowUi,
    addStart,
    reviewBusy,
    inspectFolder,
    pickAnotherFolder,
    closePicker,
    openReview,
    closeAdd,
    setReviewDev,
    pressReviewPrimary,
    pressReview,
    pressStart,
    pressRestart,
    pressChooseFolder,
    pressRemove,
    pressUpdates,
    toggleLog,
    replyConfirm,
    setConfirmOption,
    reviewButton,
    startButton,
    restartButton,
    logButton,
    chooseFolderButton,
    removeButton,
    updatesButton,
    confirmRemoveButton,
    folderReviewButton,
    installButton: primaryButton("install"),
    approveButton: primaryButton("approve"),
  };

  // ---- the standing and save reactions (DOM-free; the component passes Solid's cells) ----------------------

  // A standing read made elsewhere reaches the switches while the form holds no edit.
  createEffect(() => {
    const d = state.answer.get();
    if (!d || form.saving()) return;
    const savedInstalled = form.field("extensions.installed").saved();
    const savedTrust = form.field("extensions.link-trust").saved();
    const savedEdits = form.field("extensions.edits").saved();
    const savedDev = form.field("extensions.dev-mode").saved();
    if (savedInstalled === undefined || savedTrust === undefined || savedEdits === undefined || savedDev === undefined) return;
    if (!same(installedValueOf(d), savedInstalled) || !same(trustValueOf(d), savedTrust) || !same(editsValueOf(d), savedEdits) || !same(devValueOf(d), savedDev)) void form.load();
  });

  // A landed save refreshes the list (the answer, the states) and tells the app's extensions about the change.
  createEffect(() => {
    const a = form.field("extensions.installed").atOnce();
    const b = form.field("extensions.link-trust").atOnce();
    const c = form.field("extensions.edits").atOnce();
    const d = form.field("extensions.dev-mode").atOnce();
    if (a?.state === "saved" || b?.state === "saved" || c?.state === "saved" || d?.state === "saved") refresh();
  });

  // Turning an extension on says so: on, and whether only new chats gain its cards (EXT-048).
  let lastSaved: { id: string; off: boolean }[] | undefined;
  createEffect(() => {
    const saved = form.field("extensions.installed").saved();
    if (saved === undefined) return;
    const now = installedEntries(saved);
    if (lastSaved) {
      const before = new Map(lastSaved.map((e) => [e.id, e.off]));
      for (const e of now) {
        if (before.get(e.id) === true && e.off === false) {
          const row = state.answer.get()?.rows.find((r) => r.key === e.id);
          deps.announce(onToast(row?.title ?? e.id, row?.hasCards === true));
        }
      }
    }
    lastSaved = now;
  });

  // A program turned on here takes a moment to start: once a row's state changes, what it adds to the page comes at once.
  const states = createMemo(() => state.answer.get()?.rows.map((r) => `${r.key} ${r.state}`).join("\n"));
  createEffect(on(states, (_, before) => before !== undefined && listChanged(), { defer: true }));

  return {
    source,
    form,
    state,
    async open() {
      await Promise.all([form.load(), readInstalled()]);
      stopTimer = deps.every(EXTENSIONS_POLL_MS, () => void readInstalled());
    },
    dispose() {
      stopTimer?.();
      stopTimer = null;
    },
    refresh,
    announce: (text) => deps.announce(text),
    readInstalled,
    noteAnswer,
    setRowError: (reason) => state.rowError.set(reason),
    setAdd: (next) => state.add.set(next),
    setFlowError: (reason) => state.flowError.set(reason),
    setRestartAvailable: (on) => state.restartAvailable.set(on),
    patchRow,
    reset() {
      state.answer.set(null);
      state.rowError.set(null);
      state.add.set({ step: "closed" });
      state.rowUi.set({});
      state.flowError.set(null);
      state.restartAvailable.set(false);
      state.confirms.clear();
    },
  };
}

/** What building the live screen takes: the frame's link and, for tests, stand-ins for every outside call (each defaults to Sova's own). */
export interface ExtensionsScreenOptions {
  /** Switch to Settings → General at Server (Restart Sova / Open Updates): the frame's link. */
  onOpenServer?: () => void;
  transport?: Transport;
  cells?: Cells;
  fetchInstalled?: () => Promise<ExtensionsInstalled>;
  updates?: () => Promise<UpdatesAnswer | null>;
  every?: (ms: number, fn: () => void) => () => void;
  announce?: (text: string) => void;
  openGeneralServer?: () => void;
  listChanged?: () => void;
  inspect?: (what: { folder?: string; id?: string }) => Promise<RouteAnswer<ExtensionInspect>>;
  /** Learn the home folder for ~ paths (component: ensureHome; tests: a stand-in). */
  ensureHome?: () => Promise<void>;
}

export interface ExtensionsScreen {
  live: ExtensionsLive;
  form: ExtensionsLive["form"];
  source: ExtensionsViewSource;
}

/**
 * Settings → Extensions' whole wiring, DOM-free (call inside a reactive owner): the live factory (createExtensionsLive)
 * over Sova's own calls — the page's transport and Solid's cells, the installed list and updates, the timer, the toast
 * and live-region announcement, the frame's General at Server link, the app's extension-list refresh and the home
 * folder — each replaceable by a stand-in in tests. Opening learns the home folder, reads the form and the list and
 * starts the list timer; leaving stops the timer (onCleanup). The component only renders PageView over it;
 * src/lib/extensions-live.browser.test.ts drives this same function, so skipping the open read, the frame link or the
 * cleanup each turns a test red.
 */
export function createExtensionsScreen(opts: ExtensionsScreenOptions = {}): ExtensionsScreen {
  const live = createExtensionsLive({
    transport: opts.transport ?? pageTransport,
    cells: opts.cells ?? solidCells,
    fetchInstalled: opts.fetchInstalled ?? getExtensionsInstalled,
    updates: opts.updates ?? getUpdates,
    every:
      opts.every ??
      ((ms, fn) => {
        const timer = setInterval(fn, ms);
        return () => clearInterval(timer);
      }),
    announce:
      opts.announce ??
      ((text) => {
        appToast(text);
        appAnnounce(text);
      }),
    openGeneralServer: opts.openGeneralServer ?? (() => opts.onOpenServer?.()),
    listChanged: opts.listChanged ?? (() => extensionListChanged()),
    ...(opts.inspect ? { inspect: opts.inspect } : {}),
  });
  void (opts.ensureHome ?? ensureHome)();
  void live.open();
  onCleanup(() => live.dispose());
  return { live, form: live.form, source: live.source };
}
