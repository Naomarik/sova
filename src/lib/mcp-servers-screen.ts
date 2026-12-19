/**
 * Settings → MCP Servers' screen side, DOM-free: the one live factory (`createMcpServersLive`) the component, the
 * screen's tests and the R1 named states all build. Every outside call is injected: the transport, the kit's cells,
 * the list read (`fetchServers`: getMcpServers in the page, a stand-in in tests), a timer for the 30 s list refresh
 * and the 1.5 s sign-in poll, and the browser tab the sign-in page opens in.
 *
 * The two immediate forms (shared/settings-forms/mcp-servers.ts) own every save: the Add/Edit draft form and the
 * cards form over each row's New Chats switch, Use {tool} switches, saved secrets and sign-in address. The actions
 * (Add and Check, Save and Check, Approve, Check Again, Remove, Remove secret) call the same route functions the
 * forms and the proof call (mcpApi). The when-line is blank (ruling 8); all words come from src/lib/mcp.ts.
 */
import { createEffect, onCleanup, onMount } from "solid-js";
import type { McpServerRow, McpServers, McpSignIn } from "../../shared/mcp";
import type { Action } from "../../shared/settings/declare";
import type { ActionBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { MCP_SERVERS } from "../../shared/settings/mcp-servers";
import { APPROVE_CHANGED, nameTaken, pastedName, removeQuestion, signInTitle, waitingLine, type AddWay } from "./mcp";
import {
  ADD_ADDRESS_PART,
  ADD_COMMAND_PART,
  ADD_NAME_PART,
  ADD_PASTE_PART,
  ADD_SECRET_NAME_PART,
  ADD_SECRET_PART,
  secretPart,
  signInAddressPart,
  type AddDraft,
} from "./mcp-servers-parts";
import { createAction } from "./settings-kit/actions";
import type { Cell, Cells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import {
  mcpApi,
  postAddServer,
  putEditServer,
  MCP_ROWS_FORM,
  MCP_SERVERS_FORM,
} from "./settings-forms/mcp-servers";

/** How often the open panel reads the list again (MCP-002), and how often a sign-in in flight is polled (MCP-068). */
export const MCP_POLL_MS = 30_000;
export const SIGN_IN_POLL_MS = 1_500;

/** The Add/Edit form's state: closed, showing the inline form, or showing the result row after a submission. */
export type AddState = { step: "closed" } | { step: "form"; mode: "add" | "edit"; way: AddWay; editing?: McpServerRow } | { step: "result"; row: McpServerRow };

/** A sign-in dialog's state: which row's, its flow, an inline failure reason, and whether a finish is being sent. */
export interface SignInState {
  rowId: string;
  flow: McpSignIn | null;
  error: string | null;
  sending: boolean;
}

/** Per-card UI state: opened, a press running, checking, its remove confirmation, its error, its secret to replace. */
export interface RowUi {
  opened?: boolean;
  busy?: boolean;
  checking?: boolean;
  confirm?: boolean;
  error?: string | null;
  replacing?: readonly string[];
}

export interface McpState {
  answer: Cell<McpServers | null>;
  add: Cell<AddState>;
  addError: Cell<string | null>;
  nameError: Cell<string | null>;
  busyForm: Cell<"add" | "save" | null>;
  rowUi: Cell<Readonly<Record<string, RowUi>>>;
  signIn: Cell<SignInState | null>;
}

/** What the live screen needs from outside itself. */
export interface McpDeps {
  transport: Transport;
  cells: Cells;
  /** The computer's servers now: getMcpServers in the page, a stand-in in tests. */
  fetchServers: () => Promise<McpServers>;
  /** Call fn every ms; answers the cancel. */
  every: (ms: number, fn: () => void) => () => void;
  /** A blank tab for Open Sign-in Page (component: window.open("about:blank", "_blank")), or null when blocked. */
  openBlank: () => { navigate(url: string): void; close(): void } | null;
}

/** What the screen's views and editors read and call. */
export interface McpViewSource {
  answer(): McpServers | null;
  add(): AddState;
  addError(): string | null;
  nameError(): string | null;
  busyForm(): "add" | "save" | null;
  rowUi(id: string): RowUi;
  opened(id: string): boolean;
  signIn(): SignInState | null;
  /** The last read's rows (empty before the first answer). */
  servers(): readonly McpServerRow[];
  pressAddServer(): void;
  pressEdit(row: McpServerRow): void;
  pressCancelForm(): void;
  pressCloseResult(): void;
  setWay(way: AddWay): void;
  /** Whether Add and Check / Save and Check may send now (complete, valid, not sending). */
  canSend(): boolean;
  /** Kit action button bindings (ButtonRow over createAction) for the screen's declared actions. */
  addAction(): ActionBinding;
  editAction(row: McpServerRow): ActionBinding;
  approveAction(row: McpServerRow): ActionBinding;
  checkAction(row: McpServerRow): ActionBinding;
  removeAction(row: McpServerRow): ActionBinding;
  removeSecretAction(row: McpServerRow, name: string): ActionBinding;
  /** Paste from Another Tool fills Name automatically only when the pasted definition names exactly one server. */
  applyPastedName(): void;
  pressAdd(): Promise<void>;
  pressSaveEdit(): Promise<void>;
  toggleRow(row: McpServerRow): void;
  openRow(id: string): void;
  pressApprove(row: McpServerRow): Promise<void>;
  pressCheck(row: McpServerRow): Promise<void>;
  pressRemove(row: McpServerRow): Promise<void>;
  replyConfirm(row: McpServerRow, yes: boolean): void;
  pressRemoveSecret(row: McpServerRow, name: string): Promise<void>;
  pressSaveSecret(row: McpServerRow, name: string): Promise<void>;
  pressReplaceSecret(row: McpServerRow, name: string): void;
  pressCancelReplaceSecret(row: McpServerRow, name: string): void;
  openSignIn(row: McpServerRow): void;
  closeSignIn(): void;
  pressOpenPage(row: McpServerRow): Promise<void>;
  pressFinish(row: McpServerRow): Promise<void>;
  onFormKeyDown(e: FormKeyEvent): void;
  signInTitle(name: string): string;
  pressEscapeSignIn(): void;
}

/** The keyboard event fields the form and dialog key handlers read (DOM-free for the tests). */
export interface FormKeyEvent {
  key: string;
  target?: { tagName?: string } | null;
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

/**
 * What a key press in the Add/Edit form does: Escape dismisses the form (MCP-008); Enter in a one-line box submits it
 * (Add and Check / Save and Check), while a Paste box keeps Enter for a new line and a focused button keeps its own
 * press. Null: leave the key to the box.
 */
export function formKeyAction(key: string, tagName?: string): "cancel" | "submit" | null {
  if (key === "Escape") return "cancel";
  if (key !== "Enter") return null;
  if (tagName && tagName.toUpperCase() === "TEXTAREA") return null;
  if (tagName && tagName.toUpperCase() === "BUTTON") return null;
  return "submit";
}

export interface McpServersLive {
  source: McpViewSource;
  formServers: FormBinding<"mcp-servers.servers">;
  formRows: FormBinding<"mcp-servers.new-chats" | "mcp-servers.tools" | "mcp-servers.secrets" | "mcp-servers.sign-ins">;
  state: McpState;
  /** Read both forms and the list, then refresh the list on the timer while the panel is open. */
  open(): Promise<void>;
  /** Stop the timers (the panel closed). */
  dispose(): void;
  /** Read the list and the rows form again now. */
  refresh(): void;
  noteAnswer(next: McpServers | null): void;
  setAdd(next: AddState): void;
  setAddError(reason: string | null): void;
  setNameError(reason: string | null): void;
  patchRow(id: string, patch: Partial<RowUi>): void;
  setSignIn(next: SignInState | null): void;
  reset(): void;
}

const done: SaveOutcome = { status: "saved", notes: [] };
const failed = (message: string): SaveOutcome => ({ status: "failed", message, partial: false });
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** A local action button over a declared action: same id and mark, its own label and no kit confirm UI (the screen
 * draws the confirm's own line and buttons where today's screen has them). */
const localAction = (decl: (typeof MCP_SERVERS)[keyof typeof MCP_SERVERS], label?: string): Action =>
  ({ ...decl, ...(label ? { label } : {}), confirm: undefined, confirmBy: undefined }) as Action;

/** What a sign-in title is: "Sign in to {name}". */
export { signInTitle };

/** What the screen assembly needs: the live factory's deps plus the row a way-in asked to open (`wantedRow`). */
export interface McpScreenDeps extends McpDeps {
  /** The server id a chat's note asked to open ("Open Its Settings"), or null. */
  wantedRow(): string | null;
  /** Forget the asked-for row once it is opened. */
  clearWantedRow(): void;
  /** Bring the opened row into view (the component scrolls the DOM; tests stand it in). */
  scrollToRow(id: string): void;
}

/**
 * Settings → MCP Servers' whole assembly, DOM-free: the live factory plus the screen's lifecycle — reads both forms
 * and the list on mount, stops every timer and cancels a sign-in in flight on cleanup, and opens the row a way-in
 * asked for (calling clearWantedRow and scrollToRow). The component calls this once with Sova's own transport,
 * cells, list read, timer, tab opener, wanted-row signal and scroll; the assembly test calls the same function with
 * stand-ins and proves each is reached. Must be called under a reactive owner (component or solid.createRoot).
 */
export function createMcpServersScreen(deps: McpScreenDeps): McpServersLive {
  const live = createMcpServersLive(deps);
  onMount(() => void live.open());
  onCleanup(() => live.dispose());
  createEffect(() => {
    const want = deps.wantedRow();
    if (!want) return;
    const row = live.source.servers().find((r) => r.id === want);
    if (!row) return;
    live.source.openRow(row.id);
    deps.clearWantedRow();
    deps.scrollToRow(row.id);
  });
  // Paste from Another Tool fills Name when the pasted definition names exactly one server (MCP-071): the effect
  // watches the paste box's text and lets the live factory fill (or keep) Name.
  const paste = live.formServers.part("mcp-servers.servers", ADD_PASTE_PART);
  createEffect(() => {
    paste.text();
    live.source.applyPastedName();
  });
  return live;
}

export function createMcpServersLive(deps: McpDeps): McpServersLive {
  const state: McpState = {
    answer: deps.cells.cell<McpServers | null>(null),
    add: deps.cells.cell<AddState>({ step: "closed" }),
    addError: deps.cells.cell<string | null>(null),
    nameError: deps.cells.cell<string | null>(null),
    busyForm: deps.cells.cell<"add" | "save" | null>(null),
    rowUi: deps.cells.cell<Readonly<Record<string, RowUi>>>({}),
    signIn: deps.cells.cell<SignInState | null>(null),
  };
  /** A write that landed on one of the screen's routes refreshes the standing list (a switch just changed a row). */
  let refreshAfterWrite: () => void = () => {};
  const watchedTransport: Transport = async (path, init) => {
    const res = await deps.transport(path, init);
    if (res.ok && init?.method && init.method !== "GET" && path.startsWith("/api/mcp")) queueMicrotask(() => refreshAfterWrite());
    return res;
  };
  const formServers = createForm(MCP_SERVERS_FORM, watchedTransport, deps.cells);
  const formRows = createForm(MCP_ROWS_FORM, watchedTransport, deps.cells);

  const rowUiIn = (all: Readonly<Record<string, RowUi>>, id: string): RowUi => all[id] ?? {};
  const rowUi = (id: string): RowUi => rowUiIn(state.rowUi.get(), id);
  const patchRow = (id: string, patch: Partial<RowUi>): void => {
    state.rowUi.set({ ...state.rowUi.get(), [id]: { ...rowUiIn(state.rowUi.get(), id), ...patch } });
  };
  const servers = (): readonly McpServerRow[] => state.answer.get()?.servers ?? [];
  const replaceRow = (row: McpServerRow): void => {
    const now = state.answer.get();
    if (!now) return;
    state.answer.set({ servers: now.servers.map((r) => (r.id === row.id ? row : r)) });
  };

  const noteAnswer = (next: McpServers | null): void => {
    state.answer.set(next);
  };

  const readServers = async (): Promise<void> => {
    try {
      noteAnswer(await deps.fetchServers());
    } catch {
      /* the last good answer stays (MCP-003) */
    }
  };

  refreshAfterWrite = () => {
    void readServers();
  };

  let stopPoll: (() => void) | null = null;
  let stopSignInPoll: (() => void) | null = null;
  const stopSignInTimer = (): void => {
    stopSignInPoll?.();
    stopSignInPoll = null;
  };

  const refreshAsync = async (): Promise<void> => {
    await Promise.all([readServers(), formRows.load().catch(() => {})]);
  };
  const refresh = (): void => {
    void refreshAsync();
  };

  // ---- the Add/Edit form -----------------------------------------------------------------------------------------

  const part = <P,>(spec: PartSpec<unknown[], P>): PartBinding<P> => formServers.part("mcp-servers.servers", spec);
  const draftText = (): AddDraft => ({
    name: part(ADD_NAME_PART).text(),
    address: part(ADD_ADDRESS_PART).text(),
    command: part(ADD_COMMAND_PART).text(),
    paste: part(ADD_PASTE_PART).text(),
    secretName: part(ADD_SECRET_NAME_PART).text(),
    secret: part(ADD_SECRET_PART).text(),
  });
  const takenNames = (): string[] => servers().map((r) => r.name);

  /** Whether Add and Check / Save and Check may send now (MCP-022/023: complete, valid and not sending). */
  const canSendNow = (): boolean => {
    const st = state.add.get();
    if (st.step !== "form") return false;
    const ps = [part(ADD_NAME_PART), part(ADD_ADDRESS_PART), part(ADD_COMMAND_PART), part(ADD_PASTE_PART), part(ADD_SECRET_NAME_PART)];
    if (ps.some((p) => p.problem() !== null)) return false;
    const d = draftText();
    if (st.mode === "add") {
      const name = d.name.trim();
      if (!name || nameTaken(name, takenNames()) !== null) return false;
    }
    if (st.way === "command" && d.secret && !d.secretName.trim()) return false;
    return st.way === "address" ? !!d.address.trim() : st.way === "command" ? !!d.command.trim() : !!d.paste.trim();
  };

  /** A refusal of Add/Save and Check: a reserved or taken name on the Name box, anything else in the form. */
  const refuseForm = (a: { message: string; code?: string }): void => {
    if (a.code === "reserved" || a.code === "exists") state.nameError.set(a.message);
    else state.addError.set(a.message);
  };
  const clearDraft = (): void => {
    formServers.discard();
    state.addError.set(null);
    state.nameError.set(null);
  };

  const pressAddServer = (): void => {
    if (state.add.get().step !== "closed") return;
    closeAllConfirms();
    if (state.signIn.get()) closeSignIn();
    clearDraft();
    state.add.set({ step: "form", mode: "add", way: "address" });
  };
  const pressEdit = (row: McpServerRow): void => {
    closeAllConfirms();
    if (state.signIn.get()) closeSignIn();
    clearDraft();
    state.add.set({ step: "form", mode: "edit", way: row.kind, editing: row });
    if (row.kind === "address") part(ADD_ADDRESS_PART).input(row.edit?.address ?? "");
    else {
      part(ADD_COMMAND_PART).input(row.edit?.command ?? "");
      if (row.edit?.secretName) part(ADD_SECRET_NAME_PART).input(row.edit.secretName);
    }
  };
  const pressCancelForm = (): void => {
    state.add.set({ step: "closed" });
    clearDraft();
  };
  const pressCloseResult = (): void => {
    state.add.set({ step: "closed" });
  };
  const setWay = (way: AddWay): void => {
    const st = state.add.get();
    if (st.step !== "form") return;
    if (st.mode === "edit" && way === "paste") return;
    state.add.set({ ...st, way });
  };

  const rowById = (id: string): McpServerRow | undefined => state.answer.get()?.servers.find((r) => r.id === id);
  const readingRows = (): boolean => !formRows.loaded() && formRows.loadError() === null;

  // The declared actions' kit bindings (ButtonRow over createAction), cached per row/target so a row keeps its own
  // running/error state.
  const editBindings = new Map<string, ActionBinding>();
  const approveBindings = new Map<string, ActionBinding>();
  const checkBindings = new Map<string, ActionBinding>();
  const removeBindings = new Map<string, ActionBinding>();
  const removeSecretBindings = new Map<string, ActionBinding>();
  let addBindingCache: ActionBinding | null = null;
  const clearActionBindings = (): void => {
    addBindingCache = null;
    editBindings.clear();
    approveBindings.clear();
    checkBindings.clear();
    removeBindings.clear();
    removeSecretBindings.clear();
  };

  function addAction(): ActionBinding {
    if (!addBindingCache) {
      addBindingCache = createAction(
        MCP_SERVERS["mcp-servers.add-server"],
        async (t): Promise<SaveOutcome> => {
          const st = state.add.get();
          if (st.step !== "form" || st.mode !== "add") return { status: "skipped", why: "clean" };
          if (!canSendNow()) return { status: "skipped", why: "invalid" };
          state.addError.set(null);
          state.nameError.set(null);
          const a = await postAddServer(t, st.way, draftText());
          if (!a.ok) {
            refuseForm(a);
            return { status: "skipped", why: "clean" };
          }
          clearDraft();
          state.add.set({ step: "result", row: a.body });
          await refreshAsync();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => (!formServers.loaded() && formServers.loadError() === null ? "" : !canSendNow() || state.busyForm.get() !== null ? "" : null) },
      );
    }
    return addBindingCache;
  }

  const pressAdd = async (): Promise<void> => {
    const st = state.add.get();
    if (st.step !== "form" || st.mode !== "add" || state.busyForm.get() !== null) return;
    if (!canSendNow()) return;
    state.busyForm.set("add");
    try {
      await addAction().press(() => Promise.resolve(true));
    } finally {
      state.busyForm.set(null);
    }
  };

  function editAction(row: McpServerRow): ActionBinding {
    let b = editBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      b = createAction(
        MCP_SERVERS["mcp-servers.edit-server"],
        async (t): Promise<SaveOutcome> => {
          const st = state.add.get();
          if (st.step !== "form" || st.mode !== "edit") return { status: "skipped", why: "clean" };
          if (!canSendNow()) return { status: "skipped", why: "invalid" };
          state.addError.set(null);
          state.nameError.set(null);
          const current = rowById(rowId) ?? row;
          const way = current.kind === "command" ? "command" : "address";
          const a = await putEditServer(t, rowId, way, draftText());
          if (!a.ok) {
            refuseForm(a);
            return { status: "skipped", why: "clean" };
          }
          clearDraft();
          state.add.set({ step: "result", row: a.body });
          await refreshAsync();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => (!formServers.loaded() && formServers.loadError() === null ? "" : !canSendNow() || state.busyForm.get() !== null ? "" : null) },
      );
      editBindings.set(row.id, b);
    }
    return b;
  }

  const pressSaveEdit = async (): Promise<void> => {
    const st = state.add.get();
    if (st.step !== "form" || st.mode !== "edit" || !st.editing || state.busyForm.get() !== null) return;
    if (!canSendNow()) return;
    state.busyForm.set("save");
    try {
      await editAction(st.editing).press(() => Promise.resolve(true));
    } finally {
      state.busyForm.set(null);
    }
  };

  /** Paste fills Name when the pasted definition names exactly one server and Name is still empty (MCP-071). */
  const applyPastedName = (): void => {
    const st = state.add.get();
    if (st.step !== "form" || st.mode !== "add" || st.way !== "paste") return;
    const named = pastedName(part(ADD_PASTE_PART).text());
    if (named && !part(ADD_NAME_PART).text().trim()) part(ADD_NAME_PART).input(named);
  };

  const onFormKeyDown = (e: FormKeyEvent): void => {
    if (state.add.get().step !== "form") return;
    const what = formKeyAction(e.key, e.target?.tagName);
    if (!what) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    if (what === "cancel") pressCancelForm();
    else if (state.add.get().step === "form" && (state.add.get() as { mode: string }).mode === "add") void pressAdd();
    else void pressSaveEdit();
  };

  // ---- the cards ------------------------------------------------------------------------------------------------

  const toggleRow = (row: McpServerRow): void => patchRow(row.id, { opened: !rowUi(row.id).opened });
  const openRow = (id: string): void => patchRow(id, { opened: true });

  const rowWhy = (id: string, extra?: () => string | null): string | null =>
    readingRows() ? "" : rowUi(id).busy || rowUi(id).checking ? "" : (extra?.() ?? null);

  function approveAction(row: McpServerRow): ActionBinding {
    let b = approveBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      b = createAction(
        localAction(MCP_SERVERS["mcp-servers.approve"]),
        async (t): Promise<SaveOutcome> => {
          const current = rowById(rowId) ?? row;
          patchRow(rowId, { busy: true, error: null });
          const a = await mcpApi.approve(t, rowId, current.entry.version);
          patchRow(rowId, { busy: false });
          if (!a.ok) {
            if (a.code === "changed" && a.row) replaceRow(a.row);
            const message = a.code === "changed" ? APPROVE_CHANGED : sentence(a.message);
            patchRow(rowId, { error: message });
            return { status: "skipped", why: "clean" };
          }
          replaceRow(a.body);
          await refreshAsync();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => rowWhy(rowId) },
      );
      approveBindings.set(row.id, b);
    }
    return b;
  }
  const pressApprove = async (row: McpServerRow): Promise<void> => {
    if (rowUi(row.id).busy) return;
    await approveAction(row).press(() => Promise.resolve(true));
  };

  function checkAction(row: McpServerRow): ActionBinding {
    let b = checkBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      b = createAction(
        MCP_SERVERS["mcp-servers.check"],
        async (t): Promise<SaveOutcome> => {
          patchRow(rowId, { checking: true, busy: true, error: null });
          const a = await mcpApi.check(t, rowId);
          patchRow(rowId, { checking: false, busy: false });
          if (!a.ok) {
            patchRow(rowId, { error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          replaceRow(a.body);
          await formRows.load().catch(() => {});
          return done;
        },
        deps.transport,
        deps.cells,
        { busy: "Checking…", disabled: () => rowWhy(rowId, () => (rowById(rowId)?.checking ? "" : null)) },
      );
      checkBindings.set(row.id, b);
    }
    return b;
  }
  const pressCheck = async (row: McpServerRow): Promise<void> => {
    if (rowUi(row.id).busy || row.checking) return;
    await checkAction(row).press(() => Promise.resolve(true));
  };

  const confirms = new Map<string, (yes: boolean) => void>();
  /** Close every open inline confirmation (declined): switching server or leaving the screen resets it. */
  const closeAllConfirms = (): void => {
    for (const [id, resolve] of [...confirms]) {
      confirms.delete(id);
      patchRow(id, { confirm: false });
      resolve(false);
    }
  };
  const openConfirm = (id: string, resolve: (yes: boolean) => void): void => {
    closeAllConfirms();
    confirms.set(id, resolve);
    patchRow(id, { confirm: true, error: null });
  };
  const replyConfirm = (row: McpServerRow, yes: boolean): void => {
    const resolve = confirms.get(row.id);
    confirms.delete(row.id);
    if (!yes) patchRow(row.id, { confirm: false });
    resolve?.(yes);
  };
  function removeAction(row: McpServerRow): ActionBinding {
    let b = removeBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      b = createAction(
        localAction(MCP_SERVERS["mcp-servers.remove-server"]),
        async (t): Promise<SaveOutcome> => {
          const yes = await new Promise<boolean>((resolve) => {
            openConfirm(rowId, (ok) => {
              if (ok) patchRow(rowId, { busy: true });
              resolve(ok);
            });
          });
          if (!yes) return { status: "skipped", why: "clean" };
          patchRow(rowId, { busy: true, error: null });
          const a = await mcpApi.remove(t, rowId);
          if (!a.ok) {
            patchRow(rowId, { busy: false, error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          patchRow(rowId, { busy: false, confirm: false });
          await refreshAsync();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => rowWhy(rowId) },
      );
      removeBindings.set(row.id, b);
    }
    return b;
  }
  const pressRemove = async (row: McpServerRow): Promise<void> => {
    if (rowUi(row.id).busy || rowUi(row.id).confirm) return;
    if (state.signIn.get()) closeSignIn();
    await removeAction(row).press(() => Promise.resolve(true));
  };

  function removeSecretAction(row: McpServerRow, name: string): ActionBinding {
    const key = `${row.id}\0${name}`;
    let b = removeSecretBindings.get(key);
    if (!b) {
      const rowId = row.id;
      const secretName = name;
      b = createAction(
        localAction(MCP_SERVERS["mcp-servers.remove-secret"], "Remove"),
        async (t): Promise<SaveOutcome> => {
          patchRow(rowId, { busy: true, error: null });
          const a = await mcpApi.removeSecret(t, rowId, secretName);
          patchRow(rowId, { busy: false });
          if (!a.ok) {
            patchRow(rowId, { error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          replaceRow(a.body);
          await formRows.load().catch(() => {});
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => rowWhy(rowId) },
      );
      removeSecretBindings.set(key, b);
    }
    return b;
  }
  const pressRemoveSecret = async (row: McpServerRow, name: string): Promise<void> => {
    if (rowUi(row.id).busy) return;
    await removeSecretAction(row, name).press(() => Promise.resolve(true));
  };

  const secretPartOf = (rowId: string, name: string) => formRows.part("mcp-servers.secrets", secretPart(rowId, name));
  const pressReplaceSecret = (row: McpServerRow, name: string): void => {
    const cur = rowUi(row.id).replacing ?? [];
    if (cur.includes(name)) return;
    patchRow(row.id, { replacing: [...cur, name] });
  };
  const pressCancelReplaceSecret = (row: McpServerRow, name: string): void => {
    secretPartOf(row.id, name).input("");
    patchRow(row.id, { replacing: (rowUi(row.id).replacing ?? []).filter((n) => n !== name) });
  };
  const pressSaveSecret = async (row: McpServerRow, name: string): Promise<void> => {
    if (rowUi(row.id).busy) return;
    const binding = secretPartOf(row.id, name);
    const value = String(binding.value() ?? binding.text()).trim();
    if (!value) return;
    patchRow(row.id, { busy: true, error: null });
    try {
      const out = await formRows.save();
      if (out.status === "saved") {
        patchRow(row.id, { replacing: (rowUi(row.id).replacing ?? []).filter((n) => n !== name) });
        await refreshAsync();
      }
    } finally {
      patchRow(row.id, { busy: false });
    }
  };

  // ---- the sign-in dialog ----------------------------------------------------------------------------------------

  const signInAddress = (rowId: string) => formRows.part("mcp-servers.sign-ins", signInAddressPart(rowId));

  const takeSignIn = (rowId: string, next: McpSignIn): void => {
    const cur = state.signIn.get();
    if (!cur || cur.rowId !== rowId) return;
    if (next.state === "done") {
      stopSignInTimer();
      state.signIn.set(null);
      signInAddress(rowId).input("");
      replaceRow(next.row);
      void refreshAsync();
    } else if (next.state === "failed") {
      state.signIn.set({ ...cur, flow: next, error: sentence(next.error), sending: false });
    } else {
      state.signIn.set({ ...cur, flow: next, error: next.state === "waiting" ? null : cur.error, sending: false });
    }
  };

  const tickSignIn = async (): Promise<void> => {
    const cur = state.signIn.get();
    if (!cur) return;
    const st = cur.flow?.state;
    if (st !== "waiting" && st !== "starting") return;
    const a = await mcpApi.readSignIn(deps.transport, cur.rowId);
    if (!a.ok) return;
    takeSignIn(cur.rowId, a.body);
  };

  const openSignIn = (row: McpServerRow): void => {
    closeAllConfirms();
    if (state.signIn.get()) closeSignIn();
    stopSignInTimer();
    state.signIn.set({ rowId: row.id, flow: null, error: null, sending: false });
    stopSignInPoll = deps.every(SIGN_IN_POLL_MS, () => void tickSignIn());
  };
  const closeSignIn = (): void => {
    const cur = state.signIn.get();
    if (!cur) return;
    stopSignInTimer();
    state.signIn.set(null);
    const st = cur.flow?.state;
    if (st === "waiting" || st === "starting") void mcpApi.cancelSignIn(deps.transport, cur.rowId);
    signInAddress(cur.rowId).input("");
  };
  const pressEscapeSignIn = (): void => {
    closeSignIn();
  };
  const pressOpenPage = async (row: McpServerRow): Promise<void> => {
    const cur = state.signIn.get();
    if (!cur || cur.rowId !== row.id) return;
    if (cur.flow?.state === "starting") return;
    const known = cur.flow?.state === "waiting" ? cur.flow.url : null;
    const handle = deps.openBlank();
    if (known) {
      handle?.navigate(known);
      return;
    }
    state.signIn.set({ ...cur, error: null, flow: { state: "starting" } });
    const a = await mcpApi.startSignIn(deps.transport, row.id);
    const now = state.signIn.get();
    if (!now || now.rowId !== row.id) {
      handle?.close();
      return;
    }
    if (!a.ok) {
      handle?.close();
      state.signIn.set({ ...cur, flow: null, error: sentence(a.message), sending: false });
      return;
    }
    if (a.body.state === "waiting") handle?.navigate(a.body.url);
    else handle?.close();
    takeSignIn(row.id, a.body);
  };
  const pressFinish = async (row: McpServerRow): Promise<void> => {
    const cur = state.signIn.get();
    if (!cur || cur.rowId !== row.id || cur.sending) return;
    const address = signInAddress(row.id).text().trim();
    if (!address) return;
    state.signIn.set({ ...cur, sending: true, error: null });
    const a = await mcpApi.finishSignIn(deps.transport, row.id, address);
    const now = state.signIn.get();
    if (!now || now.rowId !== row.id) return;
    if (!a.ok) {
      state.signIn.set({ ...now, sending: false, error: sentence(a.message) });
      return;
    }
    state.signIn.set({ ...now, sending: false });
    takeSignIn(row.id, a.body);
  };

  const source: McpViewSource = {
    answer: () => state.answer.get(),
    add: () => state.add.get(),
    addError: () => state.addError.get(),
    nameError: () => state.nameError.get(),
    busyForm: () => state.busyForm.get(),
    rowUi,
    opened: (id) => rowUi(id).opened === true,
    signIn: () => state.signIn.get(),
    servers,
    pressAddServer,
    pressEdit,
    pressCancelForm,
    pressCloseResult,
    setWay,
    canSend: canSendNow,
    addAction,
    editAction,
    approveAction,
    checkAction,
    removeAction,
    removeSecretAction,
    applyPastedName,
    pressAdd,
    pressSaveEdit,
    toggleRow,
    openRow,
    pressApprove,
    pressCheck,
    pressRemove,
    replyConfirm,
    pressRemoveSecret,
    pressSaveSecret,
    pressReplaceSecret,
    pressCancelReplaceSecret,
    openSignIn,
    closeSignIn,
    pressOpenPage,
    pressFinish,
    onFormKeyDown,
    signInTitle,
    pressEscapeSignIn,
  };

  return {
    source,
    formServers,
    formRows,
    state,
    async open() {
      await Promise.all([formServers.load(), formRows.load(), readServers()]);
      stopPoll?.();
      stopPoll = deps.every(MCP_POLL_MS, () => void readServers());
    },
    dispose() {
      stopPoll?.();
      stopPoll = null;
      if (state.signIn.get()) closeSignIn();
      stopSignInTimer();
      state.signIn.set(null);
      closeAllConfirms();
      state.add.set({ step: "closed" });
      state.addError.set(null);
      state.nameError.set(null);
      state.busyForm.set(null);
      state.rowUi.set({});
      clearActionBindings();
      formServers.reset();
      formRows.reset();
    },
    refresh,
    noteAnswer,
    setAdd: (next) => state.add.set(next),
    setAddError: (reason) => state.addError.set(reason),
    setNameError: (reason) => state.nameError.set(reason),
    patchRow,
    setSignIn: (next) => state.signIn.set(next),
    reset() {
      stopSignInTimer();
      confirms.clear();
      state.answer.set(null);
      state.add.set({ step: "closed" });
      state.addError.set(null);
      state.nameError.set(null);
      state.busyForm.set(null);
      state.rowUi.set({});
      state.signIn.set(null);
      clearActionBindings();
    },
  };
}
