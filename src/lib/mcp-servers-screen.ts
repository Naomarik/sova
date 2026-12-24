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
import type { ActionBinding, ActionPartBinding, FormBinding, FormSpec, PartBinding, PartSpec, SaveOutcome, Transport, Values } from "../../shared/settings-kit";
import { MCP_SERVERS } from "../../shared/settings/mcp-servers";
import { APPROVE_CHANGED, nameTaken, pastedName, signInTitle, waitingLine, type AddWay } from "./mcp";
import {
  ADD_ADDRESS_PART,
  ADD_COMMAND_PART,
  ADD_NAME_PART,
  ADD_PASTE_PART,
  ADD_SECRET_NAME_PART,
  ADD_SECRET_PART,
  clearDraftTexts,
  recordOf,
  secretPart,
  signInAddressPart,
  startDraftFrom,
  type AddDraft,
} from "./mcp-servers-parts";
import { clearActionConfirms, createAction } from "./settings-kit/actions";
import { createActionPart } from "./settings-kit/action-part";
import type { Cell, Cells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import {
  mcpApi,
  postAddServer,
  putEditServer,
  rowValuesOf,
  MCP_ROWS_FORM,
  MCP_SERVERS_FORM,
} from "./settings-forms/mcp-servers";
import type { RowIdsOf } from "./settings-forms/mcp-servers";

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

/** Per-card UI state: opened, a press running, checking, its error, its secret to replace. */
export interface RowUi {
  opened?: boolean;
  busy?: boolean;
  checking?: boolean;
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
  /** Kit action-part bindings (ButtonRow over createActionPart) for the sign-in and secret part buttons. */
  saveSecretAction(row: McpServerRow, name: string): ActionPartBinding;
  cancelSignInAction(row: McpServerRow): ActionPartBinding;
  openPageAction(row: McpServerRow): ActionPartBinding;
  finishAction(row: McpServerRow): ActionPartBinding;
  /** Paste from Another Tool fills Name automatically only when the pasted definition names exactly one server. */
  applyPastedName(): void;
  pressAdd(): Promise<void>;
  pressSaveEdit(): Promise<void>;
  toggleRow(row: McpServerRow): void;
  openRow(id: string): void;
  pressReplaceSecret(row: McpServerRow, name: string): void;
  pressCancelReplaceSecret(row: McpServerRow, name: string): void;
  openSignIn(row: McpServerRow): void;
  closeSignIn(): void;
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
  const formServers = createForm(MCP_SERVERS_FORM, deps.transport, deps.cells);

  /** The one list read: it sets the standing list the cards draw (the cards form reads it with no request — P3). */
  const readListNow = async (): Promise<void> => {
    state.answer.set(await deps.fetchServers());
  };
  /** The standing rows follow the switch records a write landed: only New Chats and Use {tool} flags changed. */
  const syncRowsFromValues = (values: Values<RowIdsOf>): void => {
    const now = state.answer.get();
    if (!now) return;
    const newChats = recordOf(values["mcp-servers.new-chats"]);
    const tools = recordOf(values["mcp-servers.tools"]);
    state.answer.set({
      servers: now.servers.map((r) => ({
        ...r,
        ...(typeof newChats[r.id] === "boolean" ? { newChats: newChats[r.id] as boolean } : {}),
        ...(Array.isArray(tools[r.id]) ? { tools: r.tools.map((t) => ({ ...t, on: !(tools[r.id] as string[]).includes(t.name) })) } : {}),
      })),
    });
  };
  /**
   * The screen's cards form: the read hands the standing list's values when one is held (no request; the 30 s read
   * and every write's answer keep it current) and reads the list once when none is (the open read; a failed open's
   * Try Again then brings the cards at once — P2). Its write patches only the changed switches and takes each
   * answer's row, with no list read after (P3). The module's MCP_ROWS_FORM keeps its own transport read for the
   * standalone proof and the generated R2 suite.
   */
  const screenRowsSpec: FormSpec<RowIdsOf> = {
    ...MCP_ROWS_FORM,
    read: async () => {
      const known = state.answer.get();
      if (known) return { values: rowValuesOf(known) };
      await readListNow();
      return { values: rowValuesOf(state.answer.get()!) };
    },
    write: async (t, next, fresh) => {
      const out = await MCP_ROWS_FORM.write(t, next, fresh);
      if (out.ok) syncRowsFromValues(out.read.values);
      else if (out.partial) await readListNow().catch(() => {});
      return out;
    },
  };
  const formRows = createForm(screenRowsSpec, deps.transport, deps.cells);
  /** Keep the cards form's switch values in step with the standing list after an action's own answer (no request). */
  const syncRowsForm = (): Promise<void> => formRows.load().catch(() => {});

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

  let stopPoll: (() => void) | null = null;
  let stopSignInPoll: (() => void) | null = null;
  const stopSignInTimer = (): void => {
    stopSignInPoll?.();
    stopSignInPoll = null;
  };

  /** A standing read (the 30 s timer, `refresh`): the list once; on success the cards form's switches follow it. */
  const readListAndForm = async (): Promise<void> => {
    try {
      await readListNow();
    } catch {
      /* the last good answer stays (MCP-003) */
      return;
    }
    await syncRowsForm();
  };
  const refresh = (): void => {
    void readListAndForm();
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
    startDraftFrom();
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
    startDraftFrom(row.kind === "address" ? { address: row.edit?.address ?? "" } : { command: row.edit?.command ?? "", secretName: row.edit?.secretName ?? "" });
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
  const saveSecretBindings = new Map<string, ActionPartBinding>();
  const cancelSignInBindings = new Map<string, ActionPartBinding>();
  const openPageBindings = new Map<string, ActionPartBinding>();
  const finishBindings = new Map<string, ActionPartBinding>();
  let addBindingCache: ActionBinding | null = null;
  const clearActionBindings = (): void => {
    addBindingCache = null;
    editBindings.clear();
    approveBindings.clear();
    checkBindings.clear();
    removeBindings.clear();
    removeSecretBindings.clear();
    saveSecretBindings.clear();
    cancelSignInBindings.clear();
    openPageBindings.clear();
    finishBindings.clear();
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
          // Add and Check: the POST and one list read (today's count, P3); the result row shows either way.
          try {
            await readListNow();
          } catch {
            /* the result row still shows; the next read catches up */
          }
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => (!formServers.loaded() && formServers.loadError() === null ? "" : !canSendNow() ? "" : null) },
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
          // Save and Check: the PUT's answer is the row; no list read after it (P3).
          replaceRow(a.body);
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => (!formServers.loaded() && formServers.loadError() === null ? "" : !canSendNow() ? "" : null) },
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

  /**
   * Why a row's action can't be pressed now: the screen is still reading, or another control on the row is busy while
   * this binding isn't the one running. A button's own write is createAction's `running()`: ButtonRow draws it
   * aria-disabled and ignores input (Kit 119), so focus stays on the acted-on control instead of being blurred by a
   * native disabled attribute.
   */
  const rowWhy = (id: string, own?: () => boolean, extra?: () => string | null): string | null => {
    if (readingRows()) return "";
    if (rowUi(id).busy || rowUi(id).checking) return own?.() ? null : "";
    return extra?.() ?? null;
  };

  function approveAction(row: McpServerRow): ActionBinding {
    let b = approveBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      let self!: ActionBinding;
      b = createAction(
        MCP_SERVERS["mcp-servers.approve"],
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
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        // The waiting row already shows the declaration's question (waitingLine) above Approve: the screen's own
        // data drew it, so the binding asks nothing through the kit confirm (item 65's question may be null).
        { disabled: () => rowWhy(rowId, () => self.running()), question: () => null },
      );
      self = b;
      approveBindings.set(row.id, b);
    }
    return b;
  }
  function checkAction(row: McpServerRow): ActionBinding {
    let b = checkBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      let self!: ActionBinding;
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
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        { busy: "Checking…", disabled: () => rowWhy(rowId, () => self.running(), () => (rowById(rowId)?.checking ? "" : null)) },
      );
      self = b;
      checkBindings.set(row.id, b);
    }
    return b;
  }

  /** Close every open remove confirmation (Kit's confirm, item 65, lives on the binding): switching server, opening the
   * Add/Edit form or the sign-in dialog, or leaving the screen resets it. */
  const closeAllConfirms = (): void => {
    clearActionConfirms([...removeBindings.values()]);
  };
  function removeAction(row: McpServerRow): ActionBinding {
    let b = removeBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      let self!: ActionBinding;
      const base = createAction(
        MCP_SERVERS["mcp-servers.remove-server"],
        async (t): Promise<SaveOutcome> => {
          patchRow(rowId, { busy: true, error: null });
          const a = await mcpApi.remove(t, rowId);
          if (!a.ok) {
            patchRow(rowId, { busy: false, error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          patchRow(rowId, { busy: false });
          // Remove, confirmed: the DELETE and one list read (today's count, P3).
          try {
            await readListNow();
          } catch {
            /* the next read catches up */
          }
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        // Kit's confirm (items 65/101): the declared question with {name} filled; McpSettings.tsx's ButtonRow draws it
        // with this screen's marks and words (Remove / Keep).
        { disabled: () => rowWhy(rowId, () => self.running()), values: { name: row.name } },
      );
      // One confirm at a time: pressing Remove on another server closes any confirm already open. The binding keeps
      // its identity (Kit keys its look, error and confirm resets on this very object).
      const press = base.press;
      base.press = (ask) => {
        for (const [id, other] of removeBindings) if (id !== rowId) clearActionConfirms([other]);
        return press(ask);
      };
      b = base;
      self = b;
      removeBindings.set(row.id, b);
    }
    return b;
  }

  function removeSecretAction(row: McpServerRow, name: string): ActionBinding {
    const key = `${row.id}\0${name}`;
    let b = removeSecretBindings.get(key);
    if (!b) {
      const rowId = row.id;
      const secretName = name;
      let self!: ActionBinding;
      b = createAction(
        MCP_SERVERS["mcp-servers.remove-secret"],
        async (t): Promise<SaveOutcome> => {
          patchRow(rowId, { busy: true, error: null });
          const a = await mcpApi.removeSecret(t, rowId, secretName);
          patchRow(rowId, { busy: false });
          if (!a.ok) {
            patchRow(rowId, { error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          replaceRow(a.body);
          await syncRowsForm();
          return done;
        },
        deps.transport,
        deps.cells,
        { disabled: () => rowWhy(rowId, () => self.running()) },
      );
      self = b;
      removeSecretBindings.set(key, b);
    }
    return b;
  }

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
  function saveSecretAction(row: McpServerRow, name: string): ActionPartBinding {
    const key = `${row.id}\0${name}`;
    let b = saveSecretBindings.get(key);
    if (!b) {
      const rowId = row.id;
      const secretName = name;
      let self!: ActionPartBinding;
      b = createActionPart(
        MCP_SERVERS["mcp-servers.secrets"],
        "save",
        async (t): Promise<SaveOutcome> => {
          if (rowUi(rowId).busy) return { status: "skipped", why: "busy" };
          const binding = secretPartOf(rowId, secretName);
          const value = String(binding.value() ?? binding.text()).trim();
          if (!value) return { status: "skipped", why: "invalid" };
          patchRow(rowId, { busy: true, error: null });
          try {
            // Only Save Secret sends a secret: its own PUT (the box's text is never a form value, Desk 3 P1); the route
            // answers the row, so no list read follows (P3).
            const a = await mcpApi.saveSecret(t, rowId, secretName, value);
            if (!a.ok) {
              patchRow(rowId, { error: sentence(a.message) });
              return { status: "skipped", why: "clean" };
            }
            binding.input("");
            patchRow(rowId, { replacing: (rowUi(rowId).replacing ?? []).filter((n) => n !== secretName) });
            replaceRow(a.body);
            await syncRowsForm();
            return done;
          } finally {
            patchRow(rowId, { busy: false });
          }
        },
        deps.transport,
        deps.cells,
        {
          disabled: () => {
            const why = rowWhy(rowId, () => self.running());
            if (why !== null) return why;
            const binding = secretPartOf(rowId, secretName);
            return String(binding.value() ?? binding.text()).trim() ? null : "";
          },
        },
      );
      self = b;
      saveSecretBindings.set(key, b);
    }
    return b;
  }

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
      void syncRowsForm();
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
  function cancelSignInAction(row: McpServerRow): ActionPartBinding {
    let b = cancelSignInBindings.get(row.id);
    if (!b) {
      b = createActionPart(
        MCP_SERVERS["mcp-servers.sign-ins"],
        "cancel",
        async (): Promise<SaveOutcome> => {
          closeSignIn();
          return done;
        },
        deps.transport,
        deps.cells,
      );
      cancelSignInBindings.set(row.id, b);
    }
    return b;
  }
  function openPageAction(row: McpServerRow): ActionPartBinding {
    let b = openPageBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      let self!: ActionPartBinding;
      b = createActionPart(
        MCP_SERVERS["mcp-servers.sign-ins"],
        "open-page",
        async (t): Promise<SaveOutcome> => {
          const cur = state.signIn.get();
          if (!cur || cur.rowId !== rowId) return { status: "skipped", why: "clean" };
          if (cur.flow?.state === "starting") return { status: "skipped", why: "busy" };
          const known = cur.flow?.state === "waiting" ? cur.flow.url : null;
          const handle = deps.openBlank();
          if (known) {
            handle?.navigate(known);
            return done;
          }
          state.signIn.set({ ...cur, error: null, flow: { state: "starting" } });
          const a = await mcpApi.startSignIn(t, rowId);
          const now = state.signIn.get();
          if (!now || now.rowId !== rowId) {
            handle?.close();
            return { status: "skipped", why: "clean" };
          }
          if (!a.ok) {
            handle?.close();
            state.signIn.set({ ...cur, flow: null, error: sentence(a.message), sending: false });
            return { status: "skipped", why: "clean" };
          }
          if (a.body.state === "waiting") handle?.navigate(a.body.url);
          else handle?.close();
          takeSignIn(rowId, a.body);
          return done;
        },
        deps.transport,
        deps.cells,
        {
          disabled: () => {
            const cur = state.signIn.get();
            if (!cur || cur.rowId !== rowId) return "";
            if (cur.flow?.state !== "starting") return null;
            return self.running() ? null : "";
          },
        },
      );
      self = b;
      openPageBindings.set(row.id, b);
    }
    return b;
  }
  function finishAction(row: McpServerRow): ActionPartBinding {
    let b = finishBindings.get(row.id);
    if (!b) {
      const rowId = row.id;
      let self!: ActionPartBinding;
      b = createActionPart(
        MCP_SERVERS["mcp-servers.sign-ins"],
        "finish",
        async (t): Promise<SaveOutcome> => {
          const cur = state.signIn.get();
          if (!cur || cur.rowId !== rowId) return { status: "skipped", why: "clean" };
          if (cur.sending) return { status: "skipped", why: "busy" };
          const address = signInAddress(rowId).text().trim();
          if (!address) return { status: "skipped", why: "invalid" };
          state.signIn.set({ ...cur, sending: true, error: null });
          const a = await mcpApi.finishSignIn(t, rowId, address);
          const now = state.signIn.get();
          if (!now || now.rowId !== rowId) return { status: "skipped", why: "clean" };
          if (!a.ok) {
            state.signIn.set({ ...now, sending: false, error: sentence(a.message) });
            return { status: "skipped", why: "clean" };
          }
          state.signIn.set({ ...now, sending: false });
          takeSignIn(rowId, a.body);
          return done;
        },
        deps.transport,
        deps.cells,
        {
          busy: "Signing In…",
          disabled: () => {
            const cur = state.signIn.get();
            if (!cur || cur.rowId !== rowId) return "";
            if (cur.sending) return self.running() ? null : "";
            return signInAddress(rowId).text().trim() ? null : "";
          },
        },
      );
      self = b;
      finishBindings.set(row.id, b);
    }
    return b;
  }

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
    saveSecretAction,
    pressReplaceSecret,
    pressCancelReplaceSecret,
    openSignIn,
    closeSignIn,
    cancelSignInAction,
    openPageAction,
    finishAction,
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
      // One list read on open (the rows form's read: the standing list is empty, so it asks `fetchServers` once and
      // the cards draw from that same answer — P3). The 30 s timer reads the list once and keeps the form in step.
      await Promise.all([formServers.load(), formRows.load()]);
      stopPoll?.();
      stopPoll = deps.every(MCP_POLL_MS, () => void readListAndForm());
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
      clearDraftTexts();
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
      closeAllConfirms();
      state.answer.set(null);
      state.add.set({ step: "closed" });
      state.addError.set(null);
      state.nameError.set(null);
      state.busyForm.set(null);
      state.rowUi.set({});
      state.signIn.set(null);
      clearActionBindings();
      clearDraftTexts();
    },
  };
}
