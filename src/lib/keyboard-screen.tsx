/**
 * Settings → Keyboard's live wiring: the one DOM-free factory the screen and its tests both use, over the screen's
 * one immediate form (src/lib/settings-forms/keyboard.ts), the pure edits of src/lib/keyboard-edits.ts and the
 * client source src/lib/keyboard-sets.ts. No storage or network here: the form's read and write are the only paths
 * (the pick is this browser's, stored through the client source; the sets are the host's, saved through the route).
 *
 * What the screen draws, by the page's parts:
 * - editor `keyboard-set` over `keyboard.set`: the read-only pick showing the set in force in this browser (Kit item
 *   24's select row is not on the kit yet, listed as a gap), named by the declaration's label.
 * - views `set-notices` (the newer, damaged, stale and fallback notices with Dismiss; the changed-defaults line with
 *   Show Them / Show All Keys and the Dismiss button of the declared action) and `set-actions` (New Set, Rename Set,
 *   Delete Set with its inline confirm and the naming form; the set actions' declared bindings run the save through
 *   the form).
 * - editor `key-rows` over `keyboard.sets`: the Find an action search, the grouped action rows (one `form.part` per
 *   action, the key button recording through the keyboard rules) and every temporary state under a row (prompts,
 *   refusals, a browser or system warning, a taken key's swap or use-here, standing clashes and Take It From).
 * - view `reset-all`: Reset All Keys with its inline confirm and Undo.
 *
 * Per-item temporary state (the open naming form, a confirm, a recording, a judged key, the Show Them filter and the
 * search) lives here and resets when the set in force changes (`syncSet`, called by the screen's effect and each
 * handler), when the screen is left or Settings closes (`reset`, the screen component's cleanup).
 *
 * Gaps (each interim listed in the screen's report): the pick is read-only (Kit 24); the key buttons and recorder are
 * native buttons inside the G3 editor until Kit 100/88; the set actions and Reset All Keys draw their own buttons
 * over the declared `createAction` bindings and show today's confirm sentences (deleteQuestion, resetAllQuestion)
 * until Kit 101 / a screen-built question for templated confirms.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { defaultChordOf, type KeyId, type KeyRow } from "../commands/keys";
import { SET_NAME_MAX, defaultKeyboardSets, type KeyboardSet, type KeyboardSetPick, type KeyboardSets } from "../../shared/keyboard-sets";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding, PartBinding, PartSpec, SaveOutcome, Transport } from "../../shared/settings-kit";
import { ButtonRow, ChangedMark, changedId, readLineId, readingId, rowBusy } from "../components/form/rows";
import { SearchField, TextField } from "../components/form";
import { Banner, Icon } from "../components/ui";
import { chordFromEvent, formatChord, SEQUENCE_MS } from "./key-bindings";
import {
  addSet,
  canResetAll,
  changedIn,
  clashSentence,
  deleteQuestion,
  deleteRefusal,
  deleteSet,
  dismissMoved,
  forgetDismissed,
  judgeRecording,
  judgeReset,
  keepKey,
  movedLine,
  movedNote,
  movedRows,
  NOT_MOVED_LINE,
  pendingKey,
  recordingQuestion,
  renameSet,
  resetAllKeys,
  resetAllQuestion,
  resetKey,
  rowNote,
  setKey,
  shownGroups,
  standingClashes,
  tellsMoved,
  waitsForSecondKey,
  type PendingInput,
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
  pickSet,
  REBINDABLE,
  rowOf,
  STALE_LINE,
  undoableReset,
} from "./keyboard-sets";
import { createAction, type ActionRun } from "./settings-kit/actions";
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

type KeyLike = { key: string; code: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; repeat?: boolean; preventDefault?(): void; stopImmediatePropagation?(): void };
type Naming = { mode: "new" | "rename"; text: string; error: string | null };
type ViewCtx = { forms?: readonly FormBinding<any>[]; reading?: () => boolean };

const SMALL = new Set(["a", "an", "and", "the", "to", "or", "of", "in", "on", "for"]);
/** Words a Title Case button keeps lower case, past its first word. */
const titleCase = (s: string) => s.replace(/\b([a-z])([a-z']*)/g, (w, c: string, rest: string, at: number) => (at > 0 && SMALL.has(w) ? w : c.toUpperCase() + rest));
const keysWord = (n: number) => `${n} ${n === 1 ? "key" : "keys"}`;
/** "A", "A and B", "A, B, and C". */
const listOf = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`);
const done: SaveOutcome = { status: "saved", notes: [] };
const skipped: SaveOutcome = { status: "skipped", why: "clean" };

export interface KeyboardState {
  words: { readFailed: string; get readUnchanged(): string; saveFailed: string; saveUnchanged: string };
  actions: Record<string, ActionBinding>;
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
  recording(): { id: KeyId; first: string | null } | null;
  judged(): { id: KeyId; r: Recording; reset?: boolean } | null;
  only(): ReadonlySet<KeyId> | null;
  query(): string;
  setQuery(q: string): void;
  startRecording(id: KeyId): void;
  /** Hold a first key for a sequence (no timer): the named states and tests show "{first} then…" with it. */
  holdFirst(id: KeyId, step: string): void;
  /** Judge `chord` for `id` as a finished recording would: sets the refusal, warning or clash under the row. */
  judgeKey(id: KeyId, chord: string): void;
  pressKey(e: KeyLike): void;
  stopRecording(): void;
  removeKey(id: KeyId): Promise<void>;
  resetRow(id: KeyId): Promise<void>;
  keepKeyWith(id: KeyId, others: readonly KeyRow[]): Promise<void>;
  accept(id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>): Promise<void>;
  dismissJudged(id: KeyId): void;
  startNew(): void;
  startRename(): void;
  submitName(): Promise<void>;
  /** The naming form's keys: Enter submits the name, Escape cancels without saving. */
  nameKeyDown(e: { key: string; stopPropagation?(): void; preventDefault?(): void }): void;
  openDelete(): void;
  openResetAll(): void;
  cancelConfirm(): void;
  confirmDelete(): Promise<void>;
  resetAll(): Promise<void>;
  confirmResetAll(): Promise<void>;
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
  const sequenceMs = o.sequenceMs ?? SEQUENCE_MS;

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
  const [confirming, setConfirming] = createSignal<"delete" | "reset-all" | null>(null);
  const [recording, setRecording] = createSignal<{ id: KeyId; first: string | null } | null>(null);
  const [judged, setJudged] = createSignal<{ id: KeyId; r: Recording; reset?: boolean } | null>(null);
  const [only, setOnly] = createSignal<ReadonlySet<KeyId> | null>(null);
  const [query, setQuery] = createSignal("");
  const [resetting, setResetting] = createSignal(false);

  const keyButtons = new Map<KeyId, HTMLButtonElement>();
  let resetAllButton: HTMLButtonElement | undefined;
  const focusId = (id: string) => {
    if (typeof document !== "undefined") queueMicrotask(() => document.getElementById(id)?.focus());
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onKeyAttached = false;
  const stopRecording = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (recording()) setRecording(null);
    if (typeof window !== "undefined" && onKeyAttached) {
      window.removeEventListener("keydown", onKey, true);
      onKeyAttached = false;
    }
  };
  const resetAllState = (): void => {
    stopRecording();
    setNaming(null);
    setConfirming(null);
    setJudged(null);
    setOnly(null);
    setQuery("");
    setResetting(false);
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

  // ---- recording ----
  const waitingWords = (first: string) => `Press a second key for a sequence, or Enter to keep ${fmt(first)}.`;
  const finish = async (id: KeyId, chord: string): Promise<void> => {
    stopRecording();
    const s = set();
    const row = keyOf(id);
    const r = judgeRecording(s, id, chord);
    if (r.kind === "same") return void announce(`${row.label} keeps ${fmt(chord)}.`);
    if (r.kind === "refused" || r.kind === "clash" || (r.kind === "ok" && r.warn)) return void setJudged({ id, r });
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "set", false, r.chord);
    pickPart(part, id, "set", false, r.chord);
    await landedSaid(next, `${row.label} is now ${fmt(r.chord)}.`);
  };
  const settle = (id: KeyId, first: string, input: PendingInput): void => {
    const next = pendingKey(first, input);
    if (next.act === "wait") return;
    if (next.act === "cancel") {
      stopRecording();
      return void announce("Nothing changed.");
    }
    void finish(id, next.chord);
  };
  const pressKey = (e: KeyLike): void => {
    const rec = recording();
    if (!rec) return;
    const step = chordFromEvent({
      key: e.key,
      code: e.code,
      altKey: e.altKey === true,
      ctrlKey: e.ctrlKey === true,
      metaKey: e.metaKey === true,
      shiftKey: e.shiftKey === true,
    });
    const tab = step === "Tab" || step === "Shift+Tab";
    if (!tab) {
      e.preventDefault?.();
      e.stopImmediatePropagation?.();
    }
    if (e.repeat && !tab) return;
    if (rec.first) return settle(rec.id, rec.first, { kind: "key", step });
    if (tab) return stopRecording();
    if (step === "Escape") {
      stopRecording();
      return void announce("Nothing changed.");
    }
    if (!step) return; // a lone modifier: wait for the key it goes with
    if (waitsForSecondKey(step)) {
      setRecording({ id: rec.id, first: step });
      announce(`${fmt(step)}. ${waitingWords(step)}`);
      clearTimeout(timer);
      timer = setTimeout(() => settle(rec.id, step, { kind: "timeout" }), sequenceMs);
      return;
    }
    void finish(rec.id, step);
  };
  function onKey(e: KeyboardEvent): void {
    pressKey(e);
  }
  const holdFirst = (id: KeyId, step: string): void => {
    syncSet();
    stopRecording();
    setJudged(null);
    setRecording({ id, first: step });
    announce(`${fmt(step)}. ${waitingWords(step)}`);
  };
  const judgeKey = (id: KeyId, chord: string): void => {
    syncSet();
    stopRecording();
    void finish(id, chord);
  };
  const startRecording = (id: KeyId): void => {
    syncSet();
    const cur = recording();
    if (cur?.id === id) {
      if (cur.first) settle(id, cur.first, { kind: "focus-out" });
      else stopRecording();
      return;
    }
    stopRecording();
    setJudged(null);
    setRecording({ id, first: null });
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", onKey, true);
      onKeyAttached = true;
    }
    announce(`Press the new key for ${keyOf(id).label}. Esc cancels.`);
  };

  // ---- row edits ----
  const removeKey = async (id: KeyId): Promise<void> => {
    syncSet();
    stopRecording();
    const row = keyOf(id);
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "set", false, null);
    pickPart(part, id, "set", false, null);
    await landedSaid(next, `${row.label} has no key now.`);
  };
  const resetSaid = (row: KeyRow) => `${row.label} is on Sova's default now: ${fmt(defaultChordOf(row, mac)) || "no key"}.`;
  const resetRow = async (id: KeyId): Promise<void> => {
    syncSet();
    const row = keyOf(id);
    const r = judgeReset(set(), id);
    if (r && (r.kind === "clash" || (r.kind === "ok" && r.warn))) return void setJudged({ id, r, reset: true });
    const part = editorPart(id);
    if (!part) return;
    const next = editedDoc(id, "reset", false, null);
    pickPart(part, id, "reset", false, null);
    await landedSaid(next, resetSaid(row));
    keyButtons.get(id)?.focus(); // its Reset has gone
  };
  const keepKeyWith = async (id: KeyId, others: readonly KeyRow[]): Promise<void> => {
    syncSet();
    const next = keepKey(doc(), set().id, id, mac).sets;
    setsField().pick(next);
    await landedSaid(next, `${others.map((o) => o.label).join(" and ")} ${others.length === 1 ? "has" : "have"} no key now.`);
    keyButtons.get(id)?.focus();
  };
  const accept = async (id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>): Promise<void> => {
    syncSet();
    const reset = judged()?.reset === true;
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
    keyButtons.get(id)?.focus();
  };
  const dismissJudged = (id: KeyId): void => {
    setJudged(null);
    keyButtons.get(id)?.focus();
  };

  // ---- the declared actions, run through the form ----
  const act = (id: keyof typeof KEYBOARD, run: ActionRun, opts: { hidden?: () => boolean } = {}): ActionBinding =>
    o.actions?.[id] ??
    createAction(KEYBOARD[id] as never, run, transport, cells, {
      disabled: () => (!form.loaded() ? (form.loadError() ?? "Not read yet.") : keysReadOnly() ? NEWER_LINE : null),
      ...(opts.hidden ? { hidden: opts.hidden } : {}),
    });

  const actions: Record<string, ActionBinding> = {};
  const newSetRun: ActionRun = async () => {
    const n = naming();
    const d = doc();
    const s = set();
    if (!n || !d || !s) return skipped;
    const r = addSet(d, n.text, s);
    if ("error" in r) {
      setNaming({ ...n, error: r.error });
      return { status: "skipped", why: "invalid" };
    }
    const id = r.id!;
    setsField().pick(r.doc.sets);
    const out = await form.save();
    if (out.status === "refused" || out.status === "failed") return out;
    const c = confirmedSets();
    const landed = !!c && same(c.document.sets, r.doc.sets);
    if (!landed) {
      if (keysReadOnly()) setNaming(null);
      return skipped; // stale: the reloaded keys show with their notice; the name to try again stays
    }
    forgetDismissed(id);
    const made = pickSet(id);
    if (made) {
      // Keep the form's pick in step with the browser pick just stored (no request: the pick is this browser's).
      pickField().pick({ id: made.id, name: made.name });
      await form.save();
      announce(`Made the set ${made.name}; it's in force in this browser now.`);
    }
    setNaming(null);
    return done;
  };
  const renameSetRun: ActionRun = async () => {
    const n = naming();
    const d = doc();
    const s = set();
    if (!n || !d || !s) return skipped;
    const r = renameSet(d, s.id, n.text);
    if ("error" in r) {
      setNaming({ ...n, error: r.error });
      return { status: "skipped", why: "invalid" };
    }
    setsField().pick(r.doc.sets);
    const out = await form.save();
    if (out.status === "refused" || out.status === "failed") return out;
    const c = confirmedSets();
    const landed = !!c && same(c.document.sets, r.doc.sets);
    if (!landed) {
      if (keysReadOnly()) setNaming(null);
      return skipped;
    }
    announce(`Renamed the set to ${activeSet(r.doc, pickId()).name}.`);
    setNaming(null);
    return done;
  };
  const deleteSetRun: ActionRun = async () => {
    const d = doc();
    const s = set();
    if (!d || !s) return skipped;
    const r = deleteSet(d, s.id);
    if ("error" in r) return { status: "refused", message: r.error, partial: false };
    const oldPick: KeyboardSetPick = { id: s.id, name: s.name };
    forgetPick();
    setsField().pick(r.doc.sets);
    const out = await form.save();
    const c = confirmedSets();
    const landed = out.status === "saved" && !!c && same(c.document.sets, r.doc.sets);
    if (!landed) {
      if (c?.document.sets.some((x) => x.id === s.id)) {
        pickField().pick(oldPick);
        await form.save();
      } else if (keysReadOnly()) setConfirming(null);
      return out.status === "refused" || out.status === "failed" ? out : skipped;
    }
    setConfirming(null);
    const now = activeSet(c!.document, pickId());
    announce(`Deleted the set ${s.name}. ${now.name} is in force in this browser now.`);
    return done;
  };
  let questionKept = "";
  const resetAllRun: ActionRun = async () => {
    const d = doc();
    const s = set();
    if (!d || !s || resetting()) return { status: "skipped", why: "busy" };
    setResetting(true);
    setJudged(null);
    try {
      const next = resetAllKeys(d, s.id).sets;
      setsField().pick(next);
      const out = await form.save();
      if (out.status === "refused" || out.status === "failed") return out;
      const c = confirmedSets();
      if (!c || !same(c.document.sets, next)) return skipped; // stale or newer: its notice says what happened
      offerResetUndo(s);
      setConfirming(null);
      announce(`Every key in ${s.name} is on Sova's defaults now.`);
      return done;
    } finally {
      setResetting(false);
    }
  };
  const dismissRun: ActionRun = async () => {
    const s = set();
    if (s) dismissMoved(s);
    announce("Hidden in this browser until Sova's defaults change again.");
    focusId("kb-set");
    return done;
  };
  actions["keyboard.new-set"] = act("keyboard.new-set", newSetRun);
  actions["keyboard.rename-set"] = act("keyboard.rename-set", renameSetRun);
  actions["keyboard.delete-set"] = act("keyboard.delete-set", deleteSetRun);
  actions["keyboard.reset-all"] = act("keyboard.reset-all", resetAllRun);
  actions["keyboard.dismiss-moved"] = act("keyboard.dismiss-moved", dismissRun, { hidden: () => !told() });

  const startNew = (): void => {
    syncSet();
    setConfirming(null);
    setNaming({ mode: "new", text: "", error: null });
  };
  const startRename = (): void => {
    syncSet();
    setConfirming(null);
    setNaming({ mode: "rename", text: set().name, error: null });
  };
  const submitName = async (): Promise<void> => {
    syncSet();
    const n = naming();
    if (!n) return;
    if (n.mode === "new") await actions["keyboard.new-set"]!.press(() => Promise.resolve(true));
    else await actions["keyboard.rename-set"]!.press(() => Promise.resolve(true));
  };
  const nameKeyDown = (e: { key: string; stopPropagation?(): void; preventDefault?(): void }): void => {
    if (e.key === "Escape") {
      e.stopPropagation?.();
      setNaming(null);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault?.();
      void submitName();
    }
  };
  const openDelete = (): void => {
    syncSet();
    if (deleteRefusal(doc())) return;
    setNaming(null);
    setConfirming("delete");
  };
  const openResetAll = (): void => {
    syncSet();
    if (!canResetAll(set())) return;
    setNaming(null);
    setConfirming("reset-all");
  };
  const cancelConfirm = (): void => {
    const was = confirming();
    setConfirming(null);
    if (was === "reset-all") resetAllButton?.focus();
  };
  const confirmDelete = async (): Promise<void> => {
    await actions["keyboard.delete-set"]!.press(() => Promise.resolve(true));
  };
  const confirmResetAll = async (): Promise<void> => {
    await actions["keyboard.reset-all"]!.press(() => Promise.resolve(true));
  };
  const undoAll = async (): Promise<void> => {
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
    resetAllButton?.focus();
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
    startRecording(id);
    if (typeof setTimeout === "function")
      setTimeout(() => {
        const b = keyButtons.get(id);
        b?.scrollIntoView?.({ block: "center" });
        b?.focus?.();
      }, 0);
    return true;
  };

  // ---- what the views and editors draw ----
  const failureText = (): string | null => {
    const err = form.error();
    if (!err) return null;
    const at = setsField().atOnce();
    if (at?.state !== "failed") return null;
    return `Couldn't save that. ${err.message} Nothing changed.`;
  };
  const noticeMark = (text: string): string | undefined => (text === DAMAGED_LINE ? "keyboard.sets#damaged" : text === STALE_LINE ? "keyboard.sets#stale" : undefined);
  const resetQuestion = (): string => {
    if (resetting() && questionKept) return questionKept;
    questionKept = resetAllQuestion(set(), mac);
    return questionKept;
  };

  const renderPick = (field: FieldBinding<KeyboardSetPick | null>): JSX.Element => (
    <fieldset class="field row-group kb-set" data-item="keyboard.set" aria-busy={rowBusy(field)}>
      <legend class="legend">Keyboard set</legend>
      <p class="kb-pick-name">{set().name}</p>
      <p class="field-hint">Sets are shared by every device; the one you pick is in force in this browser.</p>
    </fieldset>
  );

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
                <button type="button" class="button button-sm button-ghost" data-item="keyboard.sets#dismiss-notice" disabled={busyLock() !== null} aria-describedby={described()} onClick={dismissNotice}>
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
                    <button type="button" class="button button-sm" data-item="keyboard.sets#show-moved" disabled={busyLock() !== null} aria-describedby={described()} onClick={showThem}>
                      Show Them
                    </button>
                  }
                >
                  <button type="button" class="button button-sm" data-item="keyboard.sets#show-all" disabled={busyLock() !== null} aria-describedby={described()} onClick={showAll}>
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
          <button type="button" class="button button-sm" data-item="keyboard.sets#show-all" disabled={busyLock() !== null} aria-describedby={described()} onClick={showAll}>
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
          <div class="kb-set-actions" data-item="keyboard.rename-set#cluster">
            <button type="button" class="button button-sm" title="Make a new set from a copy of this one" data-item="keyboard.new-set#start" disabled={busyLock() !== null} aria-describedby={described()} onClick={startNew}>
              <Icon name="plus" small />
              New Set
            </button>
            <button type="button" class="button button-sm" title="Rename this set" data-item="keyboard.rename-set" disabled={busyLock() !== null} aria-describedby={described()} onClick={startRename}>
              <Icon name="pencil" small />
              Rename Set
            </button>
            {/* Unavailable, it stays in the Tab order with its reason under the row (aria-disabled, as elsewhere). */}
            <button
              type="button"
              class="button button-sm button-destructive"
              title={deleteRefusal(doc()) ?? "Delete this set"}
              data-item="keyboard.delete-set"
              aria-disabled={deleteRefusal(doc()) ? "true" : undefined}
              disabled={busyLock() !== null}
              aria-describedby={described(deleteRefusal(doc()) ? "kb-delete-why" : undefined)}
              onClick={openDelete}
            >
              Delete Set
            </button>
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
                <button type="submit" class="button button-sm button-primary" data-item={n().mode === "new" ? "keyboard.new-set" : "keyboard.rename-set"} disabled={(n().mode === "new" ? actions["keyboard.new-set"] : actions["keyboard.rename-set"])!.running()}>
                  {n().mode === "new" ? "Create Set" : "Rename Set"}
                </button>
                <button type="button" class="button button-sm button-ghost" data-item="keyboard.new-set#cancel" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </div>
            </form>
            </div>
          )}
        </Show>
        <Show when={confirming() === "delete"}>
          <div class="kb-confirm" role="group" aria-label="Delete this set" data-item="keyboard.delete-set#confirm">
            <p>{deleteQuestion(set())}</p>
            <div class="kb-name-actions">
              <button type="button" class="button button-sm button-destructive" disabled={actions["keyboard.delete-set"]!.running()} onClick={() => void confirmDelete()}>
                Delete Set
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={cancelConfirm}>
                Cancel
              </button>
            </div>
          </div>
        </Show>
      </>
    );
  };

  const renderResetAll = (): JSX.Element => (
    <Show when={!keysReadOnly()}>
      <div class="kb-foot" data-item="keyboard.reset-all#foot">
        <Show
          when={confirming() === "reset-all"}
          fallback={
            <>
              <button
                type="button"
                class="button button-sm"
                id="kb-reset-all"
                data-item="keyboard.reset-all"
                ref={(el) => (resetAllButton = el)}
                disabled={busyLock() !== null || !canResetAll(set())}
                aria-describedby={described()}
                title={canResetAll(set()) ? `Put every key in ${set().name} on Sova's defaults` : `Every key in ${set().name} is Sova's default, on every system.`}
                onClick={() => {
                  syncSet();
                  setNaming(null);
                  setConfirming("reset-all");
                  focusId("kb-reset-all");
                }}
              >
                Reset All Keys
              </button>
              <Show when={undoableReset()?.id === set().id}>
                <div class="kb-line">
                  <p>{`Every key in ${set().name} is on Sova's defaults now.`}</p>
                  <button type="button" class="button button-sm" data-item="keyboard.reset-all#undo" disabled={busyLock() !== null} aria-describedby={described()} title={`Give ${set().name} back the keys it had`} onClick={() => void undoAll()}>
                    <Icon name="undo" small />
                    Undo
                  </button>
                </div>
              </Show>
            </>
          }
        >
          <div class="kb-confirm" id="kb-reset-all-confirm" role="group" tabindex={-1} aria-label="Reset all keys" aria-describedby="kb-reset-all-why" data-item="keyboard.reset-all#confirm">
            <p id="kb-reset-all-why">{resetQuestion()}</p>
            <div class="kb-name-actions">
              <button type="button" class="button button-sm button-destructive" disabled={actions["keyboard.reset-all"]!.running() || resetting()} onClick={() => void confirmResetAll()}>
                Reset All Keys
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={cancelConfirm}>
                Cancel
              </button>
            </div>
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
        <Show when={failureText()}>
          {(text) => (
            <p class="field-error" role="alert" data-item="keyboard.sets#failed">
              {text()}
            </p>
          )}
        </Show>
        <Show
          when={groups().length > 0}
          fallback={
            <p class="field-hint" data-item="frame:keyboard#empty">
              {searched()} {searched() === 1 ? "action" : "actions"}. None matches "{query().trim()}".
            </p>
          }
        >
          <div data-item="keyboard.sets#rows">
            <For each={groups()}>
              {(g) => (
                <div class="kb-group" role="group" aria-labelledby={`kb-group-${g.group.replace(/\W+/g, "-")}`}>
                  <h4 class="text-eyebrow kb-group-head" id={`kb-group-${g.group.replace(/\W+/g, "-")}`}>
                    {g.group}
                  </h4>
                  <ul class="list kb-list">
                    {/* By id, so a save redraws a row's key, not the row: focus stays where it was. */}
                    <For each={g.rows.map((x) => x.row.id)}>
                      {(id) => {
                        const row = keyOf(id);
                        const p = bind(id);
                        const fid = `setting-keyboard.sets#${id}`;
                        const isRec = () => recording()?.id === id;
                        const j = () => (judged()?.id === id ? judged()! : null);
                        const chord = () => p.value() ?? null;
                        const changed = () => changedIn(set(), row, mac);
                        const note = () => rowNote(row, chord(), mac);
                        const clashing = () => (isRec() || j() ? null : (list().get(id) ?? null));
                        const back = () => {
                          const c = defaultChordOf(row, mac);
                          return c ? fmt(c) : "no key";
                        };
                        const backLabel = () => `Back to ${fmt(defaultChordOf(row, mac)) || "No Key"}`;
                        const describedByKey = () =>
                          [readingId(p), p.problem() && `${fid}-error`, p.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
                        return (
                          <li
                            class="list-row kb-row"
                            classList={{ "kb-row-recording": isRec() }}
                            data-item={`keyboard.sets#${id}`}
                            aria-labelledby={`kb-row-${id}-label`}
                            onFocusOut={(e) => {
                              if (!isRec() || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                              // Focus left the row: a held first key is kept, not dropped.
                              const first = recording()!.first;
                              if (first) settle(id, first, { kind: "focus-out" });
                              else stopRecording();
                            }}
                          >
                            <div class="list-main">
                              <p class="list-title" id={`kb-row-${id}-label`}>
                                {row.label}
                                <Show when={p.dirty()}>
                                  {" "}
                                  <ChangedMark fid={fid} />
                                </Show>
                              </p>
                              <p class="list-meta">
                                {row.does}
                                {/* What the key does to text boxes on this system (keyboard-edits rowNote). */}
                                <Show when={note()}>
                                  {(n) => (
                                    <>
                                      {" "}
                                      <span class="row-note" data-item="keyboard.sets#text-box-note">
                                        {n()}
                                      </span>
                                    </>
                                  )}
                                </Show>
                                <Show when={moved().has(id)}>
                                  {" "}
                                  <span class="row-note" data-item="keyboard.dismiss-moved#row-notes">
                                    {movedNote(row, mac)}
                                  </span>
                                </Show>
                              </p>
                            </div>
                            <div class="kb-row-keys">
                              <button
                                type="button"
                                class="button button-sm kb-key"
                                classList={{ "kb-key-none": !chord() && !isRec() }}
                                ref={(el) => void keyButtons.set(id, el)}
                                disabled={p.disabled() !== null}
                                aria-pressed={isRec()}
                                data-item={isRec() ? "keyboard.sets#recording" : "keyboard.sets#entry"}
                                aria-describedby={describedByKey()}
                                aria-label={
                                  isRec()
                                    ? recording()!.first
                                      ? `${fmt(recording()!.first)} then… for ${row.label}. ${waitingWords(recording()!.first!)}`
                                      : `Press the new key for ${row.label}`
                                    : `Change the key for ${row.label} (now ${chord() ? fmt(chord()) : "no key"})`
                                }
                                title={isRec() ? (recording()!.first ? `${waitingWords(recording()!.first!)} Esc cancels.` : "Press the new key. Esc cancels.") : "Click, then press the new key"}
                                onClick={() => startRecording(id)}
                              >
                                {isRec() ? (recording()!.first ? `${fmt(recording()!.first)} then…` : "Press a key…") : chord() ? fmt(chord()) : "No key"}
                              </button>
                              <Show when={isRec() && chord()}>
                                <button type="button" class="button button-sm button-ghost" title={`${row.label} gets no key`} data-item="keyboard.sets#no-key" onClick={() => void removeKey(id)}>
                                  No Key
                                </button>
                              </Show>
                              <Show when={!isRec() && changed() && !keysReadOnly() && p.disabled() === null}>
                                <button
                                  type="button"
                                  class="button button-sm button-ghost"
                                  data-item="keyboard.sets#reset"
                                  title={moved().has(id) ? `Put ${row.label} on Sova's default` : `Back to ${back()}`}
                                  aria-label={moved().has(id) ? `${backLabel()}: reset the key for ${row.label}` : `Reset the key for ${row.label} (back to ${back()})`}
                                  onClick={() => void resetRow(id)}
                                >
                                  <Icon name="undo" small />
                                  {moved().has(id) ? backLabel() : "Reset"}
                                </button>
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
                                    <button type="button" class="button button-sm" data-item="keyboard.sets#take" disabled={p.disabled() !== null} onClick={() => void keepKeyWith(id, others())}>
                                      {others().length === 1 ? `Take It From ${titleCase(others()[0]!.label)}` : others().length === 2 ? "Take It From Both" : `Take It From All ${others().length}`}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </Show>
                            <Show when={j()}>
                              {(cur) => {
                                const rec = () => cur().r;
                                return (
                                  <Show when={rec().kind !== "refused"}>
                                    <div class="kb-judged" data-item="keyboard.sets#confirm">
                                      <Show when={rec().kind === "ok" && (rec() as Extract<Recording, { kind: "ok" }>).warn ? (rec() as Extract<Recording, { kind: "ok" }>) : null}>
                                        {(ok) => (
                                          <>
                                            <p class="kb-clash" role="alert">
                                              {recordingQuestion(ok(), set(), chord(), mac)}
                                            </p>
                                            <div class="kb-name-actions">
                                              <button type="button" class="button button-sm" onClick={() => void accept(id, ok())}>
                                                {ok().chord === null ? "Reset Anyway" : "Use It Anyway"}
                                              </button>
                                              <button type="button" class="button button-sm button-ghost" onClick={() => dismissJudged(id)}>
                                                Cancel
                                              </button>
                                            </div>
                                          </>
                                        )}
                                      </Show>
                                      <Show when={rec().kind === "clash" ? (rec() as Extract<Recording, { kind: "clash" }>) : null}>
                                        {(c) => (
                                          <>
                                            <p class="kb-clash" role="alert">
                                              {recordingQuestion(c(), set(), chord(), mac)}
                                            </p>
                                            <div class="kb-name-actions" data-item="keyboard.sets#swap">
                                              <button type="button" class="button button-sm" onClick={() => void accept(id, c())}>
                                                {c().swaps ? "Swap Keys" : "Use It Here"}
                                              </button>
                                              <button type="button" class="button button-sm button-ghost" onClick={() => dismissJudged(id)}>
                                                Cancel
                                              </button>
                                            </div>
                                          </>
                                        )}
                                      </Show>
                                    </div>
                                  </Show>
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
              )}
            </For>
          </div>
        </Show>
      </div>
    );
  };

  const state: KeyboardState = {
    actions,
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
    confirming,
    recording,
    judged,
    only,
    query,
    setQuery,
    startRecording,
    holdFirst,
    judgeKey,
    pressKey,
    stopRecording,
    removeKey,
    resetRow,
    keepKeyWith,
    accept,
    dismissJudged,
    startNew,
    startRename,
    submitName,
    nameKeyDown,
    openDelete,
    openResetAll,
    cancelConfirm,
    confirmDelete,
    resetAll: confirmResetAll,
    confirmResetAll,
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
