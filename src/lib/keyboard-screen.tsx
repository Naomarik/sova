/**
 * Settings → Keyboard's live wiring: the one DOM-free factory the screen and its tests both use, over the screen's
 * one immediate form (src/lib/settings-forms/keyboard.ts), the pure edits of src/lib/keyboard-edits.ts and the
 * client source src/lib/keyboard-sets.ts. No storage or network here: the form's read and write are the only paths
 * (the pick is this browser's, stored through the client source; the sets are the host's, saved through the route).
 *
 * What the screen draws, by the page's parts (all Kit 142 parts are declared and used):
 * - editor `keyboard-set` over `keyboard.set`: Kit's choice row (a native select) over optionsFrom keyboard.sets
 *   (each option marked keyboard.set#<id>), saved in this browser with no request, off while naming or reading.
 * - views `set-notices` (the newer, damaged, stale and fallback notices with Dismiss; the changed-defaults line with
 *   Show Them / Show All Keys and the Dismiss button of the declared action) and `set-actions` (New Set / Rename Set
 *   local openers, the naming form's primary Kit ButtonRow submits, Delete Set on Kit ButtonRow with Kit's confirm
 *   filled from live values, focusableWhenDisabled on the last set with its visible reason).
 * - editor `key-rows` over `keyboard.sets`: the Find an action search, the grouped action rows (one `form.part` per
 *   action, the key button recording through the keyboard rules, No Key shown only while that row's recorder listens
 *   and kept through a pointer click's focus change), declared-part Reset / Take It From ButtonRows with Kit 101
 *   template labels, and the judged-key confirm raised by KeyRecorderRow through Kit's RowConfirm (`keyboard.sets`
 *   confirmBy; marks #confirm, #now, #cancel and the clash #swap wrapper; Reset Anyway included).
 * - view `reset-all`: Reset All Keys on Kit ButtonRow with Kit's confirm and a live-filled question; Undo as the
 *   declared keyboard.reset-all#undo part ButtonRow with its undo icon.
 *
 * Per-item temporary state (the open naming form, a confirm, a recording, a judged key, the Show Them filter and the
 * search) lives here and resets when the set in force changes (`syncSet`, called by the screen's effect and each
 * handler), when the screen is left or Settings closes (`reset`, the screen component's cleanup). Cancelling a row
 * confirm for another item (another row recording, Delete/Reset open, set switch, visit end) never moves focus; only
 * the person's Cancel (or a direct dismissJudged) focuses the row.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { defaultChordOf, type KeyId, type KeyRow } from "../commands/keys";
import { SET_NAME_MAX, defaultKeyboardSets, type KeyboardSet, type KeyboardSetPick, type KeyboardSets } from "../../shared/keyboard-sets";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, PartBinding, PartSpec, RowConfirmBinding, Transport } from "../../shared/settings-kit";
import { KeyRecorderRow, type KeyRecorderConfirm } from "../components/form/key-recorder";
import { RowConfirm } from "../components/form/row-confirm";
import { ChoiceOptionsFromRow } from "../components/form/choice-options-from";
import { readLineId, rowBusy } from "../components/form/rows";
import { ButtonRow } from "../components/form/button-row";
import { SearchField, TextField } from "../components/form";
import { Banner, Icon } from "../components/ui";
import { formatChord } from "./key-bindings";
import {
  canResetAll,
  changedIn,
  clashSentence,
  deleteRefusal,
  dismissMoved,
  judgeRecording,
  judgeReset,
  keepKey,
  movedLine,
  movedNote,
  movedRows,
  NOT_MOVED_LINE,
  pendingKey,
  recordingQuestion,
  resetKey,
  rowNote,
  setKey,
  shownGroups,
  standingClashes,
  tellsMoved,
  type Recording,
} from "./keyboard-edits";
import {
  activeSet,
  activeSetId,
  applyKeyboardSetsAnswer,
  chordIn,
  clearKeyboardNotice,
  clearKeyChangeRequest,
  confirmedSets,
  DAMAGED_LINE,
  forgetPick,
  keyChangeRequest,
  keyboardNotice,
  keysReadOnly,
  NEWER_LINE,
  offerResetUndo,
  openedOnRemembered,
  REBINDABLE,
  rowOf,
  STALE_LINE,
  undoableReset,
} from "./keyboard-sets";
import { makeKeyboardActions } from "./keyboard-actions";
import { clearActionConfirms } from "./settings-kit/actions";
import { createActionPart } from "./settings-kit/action-part";
import { createRowConfirm } from "./settings-kit/row-confirm";
import type { Cells } from "./settings-kit/cells";
import { plainCells } from "./settings-kit/cells";
import { solidCells } from "./settings-kit/solid";
import { same } from "./settings-kit/form";
import { KEYBOARD } from "../../shared/settings/keyboard";
import { announce } from "./ui-state";
import { keyPlatform } from "./type-anywhere";

/** What a test may replace, beside the forms and the transport. */
export interface KeyboardOverrides {
  actions?: Partial<Record<string, ActionBinding>>;
  /** The wait a held first key runs for a sequence (default SEQUENCE_MS, 1.5 s): tests shorten it. */
  sequenceMs?: number;
}

type Naming = { mode: "new" | "rename"; text: string; error: string | null };
type ViewCtx = { forms?: readonly FormBinding<any>[]; reading?: () => boolean };

const SMALL = new Set(["a", "an", "and", "the", "to", "or", "of", "in", "on", "for"]);
/** Words a Title Case button keeps lower case, past its first word. */
const titleCase = (s: string) => s.replace(/\b([a-z])([a-z']*)/g, (w, c: string, rest: string, at: number) => (at > 0 && SMALL.has(w) ? w : c.toUpperCase() + rest));
const keysWord = (n: number) => `${n} ${n === 1 ? "key" : "keys"}`;
/** Whether a focus target is (inside) the row's No Key ButtonRow, walking parents in both DOM and shim nodes. */
function insideNoKey(node: Node | null): boolean {
  for (let cur = node as (Node & { parent?: Node | null }) | null; cur; cur = ((cur as { parentNode?: Node | null }).parentNode ?? (cur as { parent?: Node | null }).parent ?? null) as (Node & { parent?: Node | null }) | null) {
    if ((cur as HTMLElement).getAttribute?.("data-item") === "keyboard.sets#no-key") return true;
  }
  return false;
}

/** "A", "A and B", "A, B, and C". */
const listOf = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`);
export interface KeyboardState {
  words: { readFailed: string; get readUnchanged(): string; saveFailed: string; saveUnchanged: string };
  actions: Record<string, ActionBinding>;
  /** Each key row's judged-key confirm binding (Kit 142), for PageView's visit end and R1. */
  confirms: Record<string, RowConfirmBinding>;
  reset(): void;
  syncSet(): void;
  renderPick(field: FieldBinding<KeyboardSetPick | null>): JSX.Element;
  renderKeyRows(field: FieldBinding<KeyboardSet[]>, part: EditorProps<"keyboard.sets">["part"]): JSX.Element;
  renderNotices(): JSX.Element;
  renderSetActions(): JSX.Element;
  renderResetAll(): JSX.Element;
  // The temporary state and the handlers, for tests and named states.
  naming(): Naming | null;
  setNaming(v: Naming | null): void;
  confirming(): "delete" | "reset-all" | null;
  judged(): { id: KeyId; r: Recording; reset?: boolean } | null;
  /** The row the person is on. */
  focusRow(id: KeyId | null): void;
  focused(): KeyId | null;
  /** The row whose key recorder is listening (Kit 100b's onRecording); No Key shows only on that row, with a key. */
  recording(): KeyId | null;
  setRecording(id: KeyId | null): void;
  /** KeyRecorderRow's onRecording(id, on), and the test/named-state way to drive it. */
  recordingChange(id: KeyId, on: boolean): void;
  only(): ReadonlySet<KeyId> | null;
  query(): string;
  setQuery(q: string): void;
  /** Judge `chord` for `id` as the key-recorder row records it: sets the refusal, warning or clash under the row. */
  judgeKey(id: KeyId, chord: string): void;
  removeKey(id: KeyId): Promise<void>;
  resetRow(id: KeyId): Promise<void>;
  keepKeyWith(id: KeyId, others: readonly KeyRow[]): Promise<void>;
  accept(id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>, resetArg?: boolean): Promise<void>;
  dismissJudged(id: KeyId): void;
  /** Raise the judged-key kit confirm under `id` (Reset Anyway uses a reset Recording with no chord). */
  raiseJudged(id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>, reset?: boolean): void;
  startNew(): void;
  startRename(): void;
  submitName(): Promise<void>;
  /** The naming form's keys: Enter in the name box submits it, Escape cancels without saving. */
  nameKeyDown(e: { key: string; target?: { id?: string } | null; stopPropagation?(): void; preventDefault?(): void }): void;
  openDelete(): void;
  openResetAll(): void;
  undoAll(): Promise<void>;
  showThem(): void;
  showAll(): void;
  dismissTold(): void;
  dismissNotice(): void;
  pursueKeyChange(): boolean;
}

/** Each form's state, by its binding: an editor is handed its fields only, and finds the screen's state here. */
const SCREENS = new WeakMap<object, KeyboardState>();
const screenFor = (form: FormBinding<any>): KeyboardState => SCREENS.get(form) ?? keyboardScreen([form], undefined, solidCells);

/** What a row's key part stores: `set` saves the recorded chord, `reset` puts this release's default back. */
type Op = { mode: "set" | "reset"; swap: boolean };

/**
 * The screen's one factory: `forms` holds the Keyboard form (made by makeKeyboardForm), `t` the page's transport,
 * `cells` Solid's signals in the page and plain cells in the tests. The state is kept by the form, so PageView's
 * views and editors find the same state through the form they are handed.
 */
export function keyboardScreen(forms: readonly FormBinding<any>[], t?: Transport, cells: Cells = plainCells, o: KeyboardOverrides = {}): KeyboardState {
  const form = forms.find((f) => (f.spec.settings as readonly string[]).includes("keyboard.sets")) ?? forms[0]!;
  const transport: Transport = t ?? (async () => new Response("{}"));
  const mac = keyPlatform.mac;

  const setsField = (): FieldBinding<KeyboardSet[]> => form.field("keyboard.sets" as never) as unknown as FieldBinding<KeyboardSet[]>;
  const pickField = (): FieldBinding<KeyboardSetPick | null> => form.field("keyboard.set" as never) as unknown as FieldBinding<KeyboardSetPick | null>;
  const doc = (): KeyboardSets => ({ sets: setsField().value() ?? defaultKeyboardSets().sets });
  const pickId = (): string | null => pickField().value()?.id ?? null;
  const set = (): KeyboardSet => activeSet(doc(), pickId());
  const fmt = (chord: string | null): string => formatChord(chord, mac);
  const keyOf = (id: KeyId): KeyRow => rowOf(id)!;
  const reading = (): boolean => !form.loaded() && form.loadError() === null;
  const line = (): string | undefined => (reading() ? readLineId("keyboard") : undefined);
  /** Ids of more text describing a native button: the page's reading line while the form reads, then `more`. */
  const described = (...more: (string | false | null | undefined)[]): string | undefined => [line(), ...more].filter(Boolean).join(" ") || undefined;
  const busyLock = (): string | null => setsField().disabled();

  // ---- temporary per-item state ----
  const [naming, setNaming] = createSignal<Naming | null>(null);

  const [focusedRow, setFocusedRow] = createSignal<KeyId | null>(null);
  const [recordingRow, setRecordingRow] = createSignal<KeyId | null>(null);
  const [stoppingRow, setStoppingRow] = createSignal<KeyId | null>(null);
  const [manualConfirm, setManualConfirm] = createSignal<{ id: KeyId; r: Extract<Recording, { kind: "clash" | "ok" }>; reset: boolean } | null>(null);
  const [noKeyHit, setNoKeyHit] = createSignal<KeyId | null>(null);
  const [judged, setJudged] = createSignal<{ id: KeyId; r: Recording; reset?: boolean } | null>(null);
  const [only, setOnly] = createSignal<ReadonlySet<KeyId> | null>(null);
  const [query, setQuery] = createSignal("");
  const [resetting, setResetting] = createSignal(false);
  const [actionFailure, setActionFailure] = createSignal<string | null>(null);

  const focusRowButton = (id: KeyId): void => {
    if (typeof document === "undefined") return;
    (document.querySelector(`[data-item="keyboard.sets#${id}"] button`) as HTMLElement | null)?.focus?.();
  };
  const focusId = (id: string) => {
    if (typeof document !== "undefined") queueMicrotask(() => document.getElementById(id)?.focus());
  };
  /** Focus the Reset All Keys opener (Kit's confirm cancel drops focus otherwise). */
  const focusResetAll = (): void => {
    if (typeof document === "undefined") return;
    queueMicrotask(() => (document.querySelector('[data-item="keyboard.reset-all"] button') as HTMLElement | null)?.focus?.());
  };

  const confirms: Record<string, RowConfirmBinding> = {};
  for (const r of REBINDABLE) confirms[`keyboard.sets#confirm:${r.id}`] = createRowConfirm(KEYBOARD["keyboard.sets"], cells);
  const confirmFor = (id: KeyId): RowConfirmBinding => confirms[`keyboard.sets#confirm:${id}`]!;
  /** Rows whose confirm was answered by a drawn button (Cancel or yes), not cancelled from the screen. */
  const deliberateAnswer = new Set<KeyId>();
  /** Cancels every open row confirm from the screen, without moving focus (another item is taking over). */
  const cancelRowConfirms = (): void => {
    for (const b of Object.values(confirms)) if (b.asking() !== null) b.cancel();
    setManualConfirm(null);
    setJudged(null);
  };
  /** The binding KeyRecorderRow draws: its drawn answer is marked deliberate so Cancel can focus the row. */
  const recorderBinding = (id: KeyId): RowConfirmBinding => {
    const inner = confirmFor(id);
    return {
      ...inner,
      answer: (reply) => {
        deliberateAnswer.add(id);
        inner.answer(reply);
      },
    };
  };

  const resetAllState = (): void => {
    const rec = recordingRow();
    if (rec !== null) setStoppingRow(rec); // the kit row stops its capture session when its field turns off
    cancelRowConfirms();
    setFocusedRow(null);
    setRecordingRow(null);
    setNoKeyHit(null);
    setNaming(null);
    clearActionConfirms(Object.values(actions));
    setOnly(null);
    setQuery("");
    setResetting(false);
  };
  const recordingChange = (id: KeyId, on: boolean): void => {
    if (on) {
      setStoppingRow(null);
      setNoKeyHit(null);
      cancelRowConfirms(); // another row's confirm closes without moving focus or stopping this recording
      setRecordingRow(id);
    } else {
      if (stoppingRow() === id) setStoppingRow(null);
      // The recorder's focus-out runs before the row's own focus-out (which may move focus to No Key): clear the
      // recording on the next microtask, once the row's handler has kept No Key for the click/Tab landing.
      if (recordingRow() === id) {
        // Chrome runs a keydown handler's microtasks before its default Tab focus move, so wait a task (0 ms):
        // the focus-out with its relatedTarget reaches the row and keeps No Key before the recording clears.
        setTimeout(() => {
          if (recordingRow() === id) setRecordingRow(null);
        }, 0);
      }
    }
  };
  let seenSet = `${activeSetId() ?? ""} ${keysReadOnly()}`;
  const syncSet = (): void => {
    const now = `${activeSetId() ?? ""} ${keysReadOnly()}`;
    if (now === seenSet) return;
    seenSet = now;
    resetAllState();
  };

  // ---- what a release changed ----
  const movedIds = (): ReadonlySet<KeyId> => new Set<KeyId>(keysReadOnly() ? [] : movedRows(set(), mac).map((r) => r.id));
  const told = (): boolean => movedIds().size > 0 && tellsMoved(set());
  const narrowedLine = () => `Showing the ${keysWord(only()?.size ?? 0)} whose default Sova has changed.`;
  const NARROWED_HINT = "Show All Keys brings the others back.";

  // ---- row parts: one per action row, over keyboard.sets ----
  const ops = new Map<KeyId, Op>();
  const partSpecs = new Map<KeyId, PartSpec<KeyboardSet[], string | null>>();
  const partsBound = new Map<KeyId, PartBinding<string | null>>();
  const partSpec = (id: KeyId): PartSpec<KeyboardSet[], string | null> => {
    let spec = partSpecs.get(id);
    if (!spec) {
      const row = keyOf(id);
      spec = {
        key: id,
        label: row.label,
        kind: "text",
        read: (whole) => chordIn(activeSet({ sets: whole ?? defaultKeyboardSets().sets }, pickId()), row, mac),
        toValue: (whole, chord) => {
          const d: KeyboardSets = { sets: whole ?? defaultKeyboardSets().sets };
          const s = activeSet(d, pickId());
          const op = ops.get(id) ?? { mode: "set", swap: false };
          return (op.mode === "reset" ? resetKey(d, s.id, id, { swap: op.swap, mac }) : setKey(d, s.id, id, chord, { swap: op.swap, mac })).sets;
        },
      };
      partSpecs.set(id, spec);
    }
    return spec;
  };
  const editorPart = (id: KeyId): PartBinding<string | null> | null => partsBound.get(id) ?? null;
  /** The sets the edit `mode`/`swap` makes (the same pure edit the part's toValue stores): to check a save landed. */
  const editedDoc = (id: KeyId, mode: "set" | "reset", swap: boolean, chord: string | null): KeyboardSet[] => {
    const d = doc();
    const s = set();
    return (mode === "reset" ? resetKey(d, s.id, id, { swap, mac }) : setKey(d, s.id, id, chord, { swap, mac })).sets;
  };
  const pickPart = (part: PartBinding<string | null>, id: KeyId, mode: "set" | "reset", swap: boolean, chord: string | null): void => {
    ops.set(id, { mode, swap });
    try {
      part.pick(chord);
    } finally {
      ops.set(id, { mode: "set", swap: false });
    }
  };
  /** Await the save the edit began and say `said` only when it landed (a stale save reloads and says its own line). */
  const landedSaid = async (expected: KeyboardSet[], said?: string): Promise<boolean> => {
    const out = await form.save();
    if (out.status !== "saved") return false;
    const c = confirmedSets();
    const landed = !!c && same(c.document.sets, expected);
    if (landed && said) announce(said);
    return landed;
  };

  // ---- recording and judged keys (Kit 100's row + Kit 142's RowConfirm raised from keyboard.sets' confirmBy) ----
  /** The confirm's words and marks for a judged key (warning or taken key, recorded or reset). */
  const confirmSpec = (id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>, reset: boolean): { question: string; yes: string; parts?: { actions: "swap" } } | null => {
    const row = keyOf(id);
    const question = recordingQuestion(r, set(), chordIn(set(), row, mac), mac);
    if (!question) return null;
    const yes = r.kind === "clash" ? (r.swaps ? "Swap Keys" : "Use It Here") : reset && r.chord === null ? "Reset Anyway" : "Use It Anyway";
    return { question, yes, ...(r.kind === "clash" ? { parts: { actions: "swap" as const } } : {}) };
  };
  /** Raise the kit's row confirm for a judged key under `id` (one ask at a time). */
  const raiseJudged = (id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>, reset = false): void => {
    const binding = confirmFor(id);
    if (binding.asking() !== null) return;
    const spec = confirmSpec(id, r, reset);
    setActionFailure(null);
    syncSet();
    setJudged({ id, r, reset });
    const mine = { id, r, reset };
    setManualConfirm(mine);
    void binding.ask(spec?.question ?? recordingQuestion(r, set(), null, mac) ?? "").then((reply) => {
      if (manualConfirm() !== mine) return; // a newer confirm (or a cancel) replaced this ask
      const yes = typeof reply === "boolean" ? reply : reply.yes;
      setManualConfirm(null);
      if (yes) void accept(id, r, reset);
      else dismissJudged(id);
    });
  };
  /** KeyRecorderRow's confirm for one row: a free key picks straight away; a refused key says why; warned/taken keys ask. */
  const recConfirm = (id: KeyId): KeyRecorderConfirm => ({
    binding: recorderBinding(id),
    ask: (chord) => {
      syncSet();
      setActionFailure(null);
      const row = keyOf(id);
      const r = judgeRecording(set(), id, chord);
      if (r.kind === "same") {
        announce(`${row.label} keeps ${fmt(chord)}.`);
        return null;
      }
      if (r.kind === "refused") {
        setJudged({ id, r });
        return null;
      }
      if (r.kind === "ok" && !r.warn) return null;
      const spec = confirmSpec(id, r, false);
      if (!spec) return null;
      setJudged({ id, r });
      return { question: spec.question, yes: spec.yes, ...(spec.parts ? { parts: spec.parts } : {}) };
    },
    onConfirmed: (chord) => {
      deliberateAnswer.delete(id);
      const r = judgeRecording(set(), id, chord);
      if (r.kind === "clash" || (r.kind === "ok" && r.warn)) void accept(id, r, false);
      else void recorded(id, chord);
    },
    onCancel: () => {
      if (deliberateAnswer.delete(id)) dismissJudged(id);
      else {
        if (manualConfirm()?.id === id) setManualConfirm(null);
        setJudged(null);
      }
    },
  });
  /** A chord captured by the key-recorder row: judged first; a refused, warned or taken key asks under the row. */
  const recorded = async (id: KeyId, chord: string): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const s = set();
    const row = keyOf(id);
    const r = judgeRecording(s, id, chord);
    if (r.kind === "same") return void announce(`${row.label} keeps ${fmt(chord)}.`);
    if (r.kind === "refused") return void setJudged({ id, r });
    if (r.kind === "clash" || (r.kind === "ok" && r.warn)) return void raiseJudged(id, r, false);
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "set", false, r.chord);
    pickPart(part, id, "set", false, r.chord);
    await landedSaid(next, `${row.label} is now ${fmt(r.chord)}.`);
  };
  const judgeKey = (id: KeyId, chord: string): void => {
    void recorded(id, chord);
  };

  // ---- row edits ----
  const removeKey = async (id: KeyId): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const row = keyOf(id);
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "set", false, null);
    pickPart(part, id, "set", false, null);
    await landedSaid(next, `${row.label} has no key now.`);
  };
  const resetSaid = (row: KeyRow) => `${row.label} is on Sova's default now: ${fmt(defaultChordOf(row, mac)) || "no key"}.`;
  const resetRow = async (id: KeyId): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const row = keyOf(id);
    const r = judgeReset(set(), id);
    if (r && (r.kind === "clash" || (r.kind === "ok" && r.warn))) return raiseJudged(id, r as Extract<Recording, { kind: "clash" | "ok" }>, true);
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "reset", false, null);
    pickPart(part, id, "reset", false, null);
    await landedSaid(next, resetSaid(row));
    focusRowButton(id); // its Reset has gone
  };
  const keepKeyWith = async (id: KeyId, others: readonly KeyRow[]): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const next = keepKey(doc(), set().id, id, mac).sets;
    setsField().pick(next);
    await landedSaid(next, `${others.map((o) => o.label).join(" and ")} ${others.length === 1 ? "has" : "have"} no key now.`);
    focusRowButton(id);
  };
  const accept = async (id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>, resetArg?: boolean): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const reset = resetArg ?? judged()?.reset === true;
    const binding = confirmFor(id);
    if (binding.asking() !== null) binding.cancel();
    if (manualConfirm()?.id === id) setManualConfirm(null);
    setJudged(null);
    const row = keyOf(id);
    const swap = r.kind === "clash" && r.swaps;
    const chord = reset ? null : r.chord;
    const mode: "set" | "reset" = reset ? "reset" : "set";
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, mode, swap, chord);
    pickPart(part, id, mode, swap, chord);
    await landedSaid(next, reset ? resetSaid(row) : `${row.label} is now ${fmt(chord)}.`);
    focusRowButton(id);
  };
  const dismissJudged = (id: KeyId): void => {
    const binding = confirmFor(id);
    if (binding.asking() !== null) binding.cancel();
    if (manualConfirm()?.id === id) setManualConfirm(null);
    setJudged(null);
    focusRowButton(id);
  };

  // ---- the declared actions, run through the form (shared runs: src/lib/keyboard-actions.ts) ----
  const actions = makeKeyboardActions({
    form,
    transport,
    cells,
    ...(o.actions ? { overrides: o.actions } : {}),
    naming,
    setNaming,
    resetting,
    setResetting,
    setJudged: (v) => setJudged(v),
    setActionFailure,
    told,
    focusId,
    clearKeyConfirms: () => cancelRowConfirms(),
  });

  const startNew = (): void => {
    syncSet();
    cancelRowConfirms();
    clearActionConfirms(Object.values(actions));
    setNaming({ mode: "new", text: "", error: null });
  };
  const startRename = (): void => {
    syncSet();
    cancelRowConfirms();
    clearActionConfirms(Object.values(actions));
    setNaming({ mode: "rename", text: set().name, error: null });
  };
  const submitName = async (): Promise<void> => {
    syncSet();
    const n = naming();
    if (!n) return;
    if (n.mode === "new") await actions["keyboard.new-set"]!.press(() => Promise.resolve(true));
    else await actions["keyboard.rename-set"]!.press(() => Promise.resolve(true));
  };
  const nameKeyDown = (e: { key: string; target?: { id?: string } | null; stopPropagation?(): void; preventDefault?(): void }): void => {
    if (e.key === "Escape") {
      e.stopPropagation?.();
      setNaming(null);
      return;
    }
    if (e.key === "Enter" && e.target?.id === "kb-set-name") {
      e.preventDefault?.();
      void submitName();
    }
  };
  /** Open a kit confirm from the factory (R1 named states and tests): a press whose ask waits. The UI's ButtonRow asks. */
  const openDelete = (): void => {
    syncSet();
    if (deleteRefusal(doc())) return;
    setNaming(null);
    void actions["keyboard.delete-set"]!.press(() => new Promise<never>(() => {}));
  };
  const openResetAll = (): void => {
    syncSet();
    if (!canResetAll(set())) return;
    setNaming(null);
    void actions["keyboard.reset-all"]!.press(() => new Promise<never>(() => {}));
  };
  const undoAll = async (): Promise<void> => {
    setActionFailure(null);
    syncSet();
    const before = undoableReset();
    const d = doc();
    const s = set();
    if (!before || !d) return;
    setJudged(null);
    const next: KeyboardSet[] = d.sets.map((x) => (x.id === before.id ? before : x));
    setsField().pick(next);
    const out = await form.save();
    if (out.status === "saved") {
      const c = confirmedSets();
      if (c && same(c.document.sets, next)) announce(`${s.name} has its keys back.`);
    } else {
      offerResetUndo(before);
    }
    focusResetAll();
  };

  const showThem = (): void => {
    syncSet();
    setQuery("");
    setOnly(new Set(movedIds()));
    announce(`${narrowedLine()} ${NARROWED_HINT}`);
  };
  const showAll = (): void => {
    syncSet();
    const there = told();
    setOnly(null);
    announce("Showing every key.");
    if (!there) focusId("kb-search");
  };
  const dismissTold = (): void => {
    const s = set();
    if (!s) return;
    dismissMoved(s);
    announce("Hidden in this browser until Sova's defaults change again.");
    focusId("kb-set");
  };
  const dismissNotice = (): void => clearKeyboardNotice();

  const pursueKeyChange = (): boolean => {
    const id = keyChangeRequest();
    if (!id || !form.loaded()) return false;
    clearKeyChangeRequest();
    setQuery("");
    setOnly(null);
    if (typeof setTimeout === "function")
      setTimeout(() => {
        if (typeof document === "undefined") return;
        const rowEl = document.querySelector(`[data-item="keyboard.sets#${id}"]`) as HTMLElement | null;
        rowEl?.scrollIntoView?.({ block: "center" });
        const b = rowEl?.querySelector("button") as HTMLButtonElement | null;
        b?.focus?.();
        b?.click?.(); // the key-recorder row starts listening on its button
      }, 0);
    return true;
  };

  // ---- what the views and editors draw ----
  const failureText = (): string | null => {
    const err = form.error();
    const failed = setsField().atOnce();
    // Item 184 (q14): a partial save's words are the kit's (reason then "Your other changes were saved."), never
    // "Nothing changed."; the failure's own message already carries them.
    if (err && failed?.state === "failed") return `Couldn't save that. ${failed.failure.message}${failed.failure.partial ? "" : " Nothing changed."}`;
    const kept = actionFailure();
    return kept ? `Couldn't save that. ${kept} Nothing changed.` : null;
  };
  const noticeMark = (text: string): string | undefined => (text === DAMAGED_LINE ? "keyboard.sets#damaged" : text === STALE_LINE ? "keyboard.sets#stale" : undefined);
  const renderPick = (field: FieldBinding<KeyboardSetPick | null>): JSX.Element => {
    // Kit 142: Kit's choice row (a native select) over keyboard.set's optionsFrom (keyboard.sets -> keyboard.set);
    // saved in this browser with no request, off while naming.
    const row = {
      ...field,
      disabled: () => field.disabled() ?? (naming() !== null ? "Finish naming the set first." : null),
      pick: (v: KeyboardSetPick | null) => {
        field.pick(v);
        if (v) announce(`${v.name} is in force in this browser now.`);
      },
      atOnce: () => {
        const a = field.atOnce();
        return a?.state === "failed" ? null : a;
      },
    };
    return <ChoiceOptionsFromRow field={row as FieldBinding<KeyboardSetPick | null>} copy={{ as: "select", hint: "Sets are shared by every device; the one you pick is in force in this browser." }} />;
  };

  const renderNotices = (): JSX.Element => (
    <>
      <Show when={keysReadOnly()}>
        <div data-item="keyboard.sets#newer">
          <Banner tone="warn" title={NEWER_LINE} />
        </div>
      </Show>
      <Show when={keyboardNotice()}>
        {(text) => (
          <div data-item={noticeMark(text())}>
            <Banner
              tone="info"
              title={text()}
              action={
                <button type="button" class="button button-sm button-ghost" data-local="Dismiss Notice" data-item="keyboard.sets#dismiss-notice" disabled={busyLock() !== null} aria-describedby={described()} onClick={dismissNotice}>
                  Dismiss
                </button>
              }
            />
          </div>
        )}
      </Show>
      <Show when={told()}>
        <div data-item="keyboard.dismiss-moved#notice">
          <Banner
            tone="info"
            title={movedLine(movedIds().size, set().name)}
            body={NOT_MOVED_LINE}
            action={
              <div class="kb-name-actions">
                <Show
                  when={only()}
                  fallback={
                    <button type="button" class="button button-sm" data-local="Show Them" data-item="keyboard.sets#show-moved" disabled={busyLock() !== null} aria-describedby={described()} onClick={showThem}>
                      Show Them
                    </button>
                  }
                >
                  <button type="button" class="button button-sm" data-local="Show All Keys" data-item="keyboard.sets#show-all" disabled={busyLock() !== null} aria-describedby={described()} onClick={showAll}>
                    Show All Keys
                  </button>
                </Show>
                <ButtonRow action={actions["keyboard.dismiss-moved"]!} />
              </div>
            }
          />
        </div>
      </Show>
      <Show when={only() && !told()}>
        <div class="kb-line">
          <p>{narrowedLine()}</p>
          <button type="button" class="button button-sm" data-local="Show All Keys" data-item="keyboard.sets#show-all" disabled={busyLock() !== null} aria-describedby={described()} onClick={showAll}>
            Show All Keys
          </button>
        </div>
      </Show>
    </>
  );

  const renderSetActions = (): JSX.Element => {
    const box = {
      get id() {
        return "kb-set-name";
      },
      get label() {
        return naming()?.mode === "new" ? "Name of the new set" : "New name";
      },
      get hint() {
        return naming()?.mode === "new" ? `It starts as a copy of ${set().name}.` : undefined;
      },
      get value() {
        return naming()?.text ?? "";
      },
      get error() {
        return naming()?.error ?? null;
      },
      get maxLength() {
        return SET_NAME_MAX;
      },
      onInput: (text: string) => {
        const n = naming();
        if (n) setNaming({ ...n, text, error: null });
      },
      ref: (el: HTMLInputElement) =>
        queueMicrotask(() => {
          el.focus();
          el.select();
        }),
    };
    return (
      <>
        <Show when={failureText()}>
          {(text) => (
            <p class="field-error" role="alert" data-item="keyboard.sets#failed">
              {text()}
            </p>
          )}
        </Show>
        <Show when={!keysReadOnly()}>
          <div class="form-actions kb-set-actions" data-item="keyboard.rename-set#cluster">
            <button type="button" class="button button-sm" title="Make a new set from a copy of this one" data-local="New Set" data-item="keyboard.new-set#start" disabled={busyLock() !== null} aria-describedby={described()} onClick={startNew}>
              <Icon name="plus" small />
              New Set
            </button>
            <button type="button" class="button button-sm" title="Rename this set" data-local="Rename Set" data-item="keyboard.rename-set" disabled={busyLock() !== null} aria-describedby={described()} onClick={startRename}>
              <Icon name="pencil" small />
              Rename Set
            </button>
            {/* KEY-022 (Kit 142): off on the last set but focusable (aria-disabled, no native disabled) with its reason. */}
            <ButtonRow
              action={actions["keyboard.delete-set"]!}
              look="destructive"
              size="sm"
              title={deleteRefusal(doc()) ?? "Delete this set"}
              confirmCopy={{ name: "Delete this set" }}
              focusableWhenDisabled={!reading()}
            />
          </div>
          <Show when={deleteRefusal(doc())}>
            {(why) => (
              <p class="field-hint" id="kb-delete-why">
                {why()}
              </p>
            )}
          </Show>
        </Show>
        <Show when={naming()}>
          {(n) => (
            <div data-item="keyboard.new-set#form">
            <form
              class="kb-name"
              data-item="keyboard.new-set"
              onSubmit={(e) => {
                e.preventDefault();
                void submitName();
              }}
              onKeyDown={(e) => nameKeyDown(e)}
            >
              <div data-item="keyboard.new-set#input">
                <TextField {...box} />
              </div>
              <div class="kb-name-actions">
                <Show
                  when={n().mode === "new"}
                  fallback={<ButtonRow action={actions["keyboard.rename-set"]!} label="Rename Set" look="primary" size="sm" />}
                >
                  <ButtonRow action={actions["keyboard.new-set"]!} label="Create Set" look="primary" size="sm" />
                </Show>
                <button type="button" id="kb-set-cancel" class="button button-sm button-ghost" data-local="Cancel Naming" data-item="keyboard.new-set#cancel" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </div>
            </form>
            </div>
          )}
        </Show>
      </>
    );
  };

  const undoAct = createActionPart(
    KEYBOARD["keyboard.reset-all"],
    "undo",
    async () => {
      await undoAll();
      return { status: "skipped", why: "clean" };
    },
    transport,
    cells,
    {
      hidden: () => undoableReset()?.id !== set().id,
      disabled: () => busyLock(),
    },
  );
  const renderResetAll = (): JSX.Element => (
    <Show when={!keysReadOnly()}>
      <div class="kb-foot" data-item="keyboard.reset-all#foot">
        <div class="kb-reset-row">
          <ButtonRow
            action={actions["keyboard.reset-all"]!}
            size="sm"
            title={canResetAll(set()) ? `Put every key in ${set().name} on Sova's defaults` : `Every key in ${set().name} is Sova's default, on every system.`}
            confirmCopy={{ name: "Reset all keys" }}
          />
        </div>
        <Show when={undoableReset()?.id === set().id}>
          <div class="kb-line">
            <p>{`Every key in ${set().name} is on Sova's defaults now.`}</p>
            <ButtonRow action={undoAct} title={`Give ${set().name} back the keys it had`} />
          </div>
        </Show>
      </div>
    </Show>
  );

  const searchBox = {
    get id() {
      return "kb-search";
    },
    get label() {
      return "Find an action";
    },
    get placeholder() {
      return "Find an action or a key";
    },
    get value() {
      return query();
    },
    get disabled() {
      return reading();
    },
    get describedBy() {
      return line();
    },
    onInput: (text: string) => setQuery(text),
  };

  const renderKeyRows = (field: FieldBinding<KeyboardSet[]>, part: EditorProps<"keyboard.sets">["part"]): JSX.Element => {
    const bind = (id: KeyId): PartBinding<string | null> => {
      const b = part("keyboard.sets", partSpec(id)) as PartBinding<string | null>;
      partsBound.set(id, b);
      return b;
    };
    const groups = () => shownGroups(set(), query(), mac, { only: only() });
    const searched = () => only()?.size ?? REBINDABLE.length;
    const standing = () => standingClashes(set(), mac);
    const moved = () => movedIds();
    const list = () => standing();
    return (
      <div class="field kb-find" data-item="keyboard.sets" aria-labelledby="kb-keys-label" aria-busy={rowBusy(field)}>
        <span class="visually-hidden" id="kb-keys-label">
          Keys
        </span>
        <div data-item="frame:keyboard#search">
          <SearchField {...searchBox} />
        </div>
        <Show
          when={groups().length > 0}
          fallback={
            <p class="field-hint" data-item="frame:keyboard#empty">
              {searched()} {searched() === 1 ? "action" : "actions"}. None matches "{query().trim()}".
            </p>
          }
        >
          <div data-item="keyboard.sets#rows">
            {/* By group name string, as today: a save or a search keystroke redraws a row's key, not the row. */}
            <For each={groups().map((x) => x.group)}>
              {(groupName) => {
                const g = () => groups().find((x) => x.group === groupName)!;
                return (
                <div class="kb-group" role="group" aria-labelledby={`kb-group-${groupName.replace(/\W+/g, "-")}`}>
                  <h4 class="text-eyebrow kb-group-head" id={`kb-group-${groupName.replace(/\W+/g, "-")}`}>
                    {groupName}
                  </h4>
                  <ul class="list kb-list form-list-dense">
                    {/* By id, so a save redraws a row's key, not the row: focus stays where it was. */}
                    <For each={g().rows.map((x) => x.row.id)}>
                      {(id) => {
                        const row = keyOf(id);
                        const p = bind(id);
                        const fid = `setting-keyboard.sets#${id}`;
                        const j = () => (judged()?.id === id ? judged()! : null);
                        const chord = () => p.value() ?? null;
                        const changed = () => changedIn(set(), row, mac);
                        const note = () => rowNote(row, chord(), mac);
                        const clashing = () => (j() ? null : (list().get(id) ?? null));
                        const back = () => {
                          const c = defaultChordOf(row, mac);
                          return c ? fmt(c) : "no key";
                        };
                        const backLabel = () => `Back to ${fmt(defaultChordOf(row, mac)) || "No Key"}`;
                        // The key-recorder row (Kit item 100) captures the chord and calls pick: the screen judges it first.
                        // The form's one failure line owns a failed save: no per-part raw "failed" line under the row.
                        const recField = {
                          ...p,
                          pick: (v: string | null) => void recorded(id, v ?? ""),
                          disabled: () => p.disabled() ?? (stoppingRow() === id ? "The keyboard set changed." : null),
                          atOnce: () => {
                            const a = p.atOnce();
                            return a?.state === "failed" ? null : a;
                          },
                        };
                        const recConf = recConfirm(id);
                        const okRun = (fn: () => Promise<void>) => async () => {
                          await fn();
                          return { status: "skipped" as const, why: "clean" as const };
                        };
                        const noKeyAct = createActionPart(KEYBOARD["keyboard.sets"], "no-key", okRun(() => removeKey(id)), transport, cells, {
                          hidden: () => !((recordingRow() === id || noKeyHit() === id) && chord() !== null),
                          disabled: () => p.disabled(),
                        });
                        return (
                          <li
                            class="list-row kb-row"
                            onFocusIn={() => setFocusedRow(id)}
                            onFocusOut={(e) => {
                              const next = e.relatedTarget as Node | null;
                              // Tab from the key button to No Key (or a pointer click on it): keep No Key through the
                              // recorder's focus-out, even if the row already redrew before this bubbled handler ran.
                              if (insideNoKey(next)) {
                                setNoKeyHit(id);
                                return;
                              }
                              if (e.currentTarget.contains(next)) return;
                              if (focusedRow() === id) setFocusedRow(null);
                              setNoKeyHit((h) => (h === id ? null : h));
                            }}
                          >
                            <KeyRecorderRow
                              field={recField}
                              copy={{ hint: row.does }}
                              buttonMark="keyboard.sets#entry"
                              onRecording={(on) => recordingChange(id, on)}
                              confirm={recConf}
                            />
                            <Show when={note()}>
                              {(n) => (
                                <p class="list-meta kb-row-note">
                                  <span class="row-note" data-item="keyboard.sets#text-box-note">
                                    {n()}
                                  </span>
                                </p>
                              )}
                            </Show>
                            <Show when={moved().has(id)}>
                              <p class="list-meta kb-row-note">
                                <span class="row-note" data-item="keyboard.dismiss-moved#row-notes">
                                  {movedNote(row, mac)}
                                </span>
                              </p>
                            </Show>
                            <div
                              class="kb-row-keys"
                              onPointerDown={() => {
                                if (noKeyAct && (recordingRow() === id || noKeyHit() === id)) setNoKeyHit(id);
                              }}
                              onClick={() => setNoKeyHit(null)}
                            >
                              <ButtonRow action={noKeyAct} look="quiet" title={`${row.label} gets no key`} />
                              <Show when={changed() && !keysReadOnly() && p.disabled() === null && recordingRow() !== id}>
                                <For each={[`${id}|${moved().has(id) ? backLabel() : "Reset"}`]}>
                                  {() => {
                                    const vals: Readonly<Record<string, string>> | undefined = moved().has(id) ? { default: fmt(defaultChordOf(row, mac)) || "No Key" } : undefined;
                                    const act = createActionPart(KEYBOARD["keyboard.sets"], "reset", okRun(() => resetRow(id)), transport, cells, {
                                      ...(vals ? { values: vals } : {}),
                                      disabled: () => p.disabled(),
                                    });
                                    return <ButtonRow action={act} title={moved().has(id) ? `Put ${row.label} on Sova's default` : `Back to ${back()}`} />;
                                  }}
                                </For>
                              </Show>
                            </div>
                            <Show when={clashing()}>
                              {(others) => (
                                <div class="kb-judged">
                                  <p class="kb-clash" data-item="keyboard.sets#clashes">
                                    {clashSentence({ kind: "clash", chord: chord() ?? "", others: others(), swaps: false }, set(), mac)} Only one of them runs here. Taking it leaves{" "}
                                    {listOf(others().map((o) => o.label))} with no key on every system.
                                  </p>
                                  <div class="kb-name-actions">
                                    <For each={[`${id}|${others().length}|${others().map((o) => o.id).join(",")}`]}>
                                      {() => {
                                        const vals: Readonly<Record<string, string>> | undefined =
                                          others().length === 1 ? { action: titleCase(others()[0]!.label) } : others().length >= 3 ? { count: String(others().length) } : undefined;
                                        const act = createActionPart(KEYBOARD["keyboard.sets"], "take", okRun(() => keepKeyWith(id, others())), transport, cells, {
                                          ...(vals ? { values: vals } : {}),
                                          disabled: () => p.disabled(),
                                        });
                                        return <ButtonRow action={act} />;
                                      }}
                                    </For>
                                  </div>
                                </div>
                              )}
                            </Show>
                            <Show when={manualConfirm()?.id === id ? manualConfirm() : null}>
                              {(m) => {
                                const spec = () => confirmSpec(id, m().r, m().reset);
                                return (
                                  <RowConfirm
                                    binding={confirmFor(id)}
                                    confirmLabel={spec()?.yes ?? "Use It Anyway"}
                                    copy={spec()?.parts ? { parts: spec()!.parts! } : undefined}
                                  />
                                );
                              }}
                            </Show>
                            <Show when={j()?.r.kind === "refused" ? (j()!.r as Extract<Recording, { kind: "refused" }>) : null}>
                              {(ref) => (
                                <div class="kb-judged">
                                  <p class="field-error" role="alert" data-item="keyboard.sets#refused">
                                    {ref().why} {row.label} keeps {chord() ? fmt(chord()) : "no key"}.
                                  </p>
                                </div>
                              )}
                            </Show>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </div>
                );
              }}
            </For>
          </div>
        </Show>
      </div>
    );
  };

  const state: KeyboardState = {
    actions,
    confirms,
    words: {
      readFailed: "Your keyboard sets couldn't be read.",
      get readUnchanged() {
        return openedOnRemembered ? "The keys this browser used last are in force." : "Sova's default keys are in force.";
      },
      saveFailed: "Couldn't save that.",
      saveUnchanged: "Nothing changed.",
    },
    reset() {
      resetAllState();
      setActionFailure(null);
      seenSet = `${activeSetId() ?? ""} ${keysReadOnly()}`;
    },
    syncSet,
    renderPick,
    renderKeyRows,
    renderNotices,
    renderSetActions,
    renderResetAll,
    naming,
    setNaming,
    confirming: () => (actions["keyboard.delete-set"]!.asking() ? "delete" : actions["keyboard.reset-all"]!.asking() ? "reset-all" : null),
    judged,
    focusRow: (id: KeyId | null) => setFocusedRow(id),
    focused: focusedRow,
    recording: recordingRow,
    setRecording: (id: KeyId | null) => {
      if (id === null) {
        const cur = recordingRow();
        if (cur !== null) {
          setRecordingRow(null);
          if (stoppingRow() === cur) setStoppingRow(null);
        }
      } else recordingChange(id, true);
    },
    recordingChange,
    only,
    query,
    setQuery,
    judgeKey,
    removeKey,
    resetRow,
    keepKeyWith,
    accept,
    dismissJudged,
    raiseJudged,
    startNew,
    startRename,
    submitName,
    nameKeyDown,
    openDelete,
    openResetAll,
    undoAll,
    showThem,
    showAll,
    dismissTold,
    dismissNotice,
    pursueKeyChange,
  };
  SCREENS.set(form, state);
  return state;
}

/** The screen's own parts that save nothing, by the page's view names: each resolves the state of the form it is drawn over. */
export const KEYBOARD_VIEWS = {
  "set-notices": (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderNotices(),
  "set-actions": (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderSetActions(),
  "reset-all": (ctx?: ViewCtx) => screenFor(ctx?.forms?.[0] ?? (undefined as never)).renderResetAll(),
} satisfies Record<string, (ctx?: ViewCtx) => JSX.Element>;

/** The screen's bespoke editors, by the page's editor names: each over the form its fields come from. */
export const KEYBOARD_EDITORS = {
  "keyboard-set": (p: EditorProps<"keyboard.set">) => screenFor(p.fields["keyboard.set"].form as FormBinding<any>).renderPick(p.fields["keyboard.set"]),
  "key-rows": (p: EditorProps<"keyboard.sets">) => screenFor(p.fields["keyboard.sets"].form as FormBinding<any>).renderKeyRows(p.fields["keyboard.sets"], p.part),
} satisfies Record<string, (p: EditorProps<any>) => JSX.Element>;
