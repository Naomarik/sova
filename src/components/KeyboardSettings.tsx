import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show } from "solid-js";
import { defaultChordOf, type KeyId, type KeyRow } from "../commands/keys";
import { SET_NAME_MAX } from "../../shared/keyboard-sets";
import { chordFromEvent, formatChord, SEQUENCE_MS } from "../lib/key-bindings";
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
  type PendingInput,
  pendingKey,
  type Recording,
  renameSet,
  resetAllQuestion,
  resetAllSaved,
  resetKey,
  rowNote,
  setKey,
  shownGroups,
  standingClashes,
  tellsMoved,
  waitsForSecondKey,
} from "../lib/keyboard-edits";
import {
  activeSet,
  activeSetId,
  chordIn,
  clearKeyboardNotice,
  clearKeyChangeRequest,
  forgetPick,
  keyboardNotice,
  KeyboardSaveError,
  keyboardSets,
  type KeyboardSets,
  keyChangeRequest,
  keysReadOnly,
  loadKeyboardSets,
  NEWER_LINE,
  openedOnRemembered,
  pickSet,
  REBINDABLE,
  rowOf,
  saveKeyboardSets,
  undoableReset,
  undoReset,
} from "../lib/keyboard-sets";
import { keyPlatform } from "../lib/type-anywhere";
import { announce } from "../lib/ui-state";
import { SearchField, Select, TextField } from "./form";
import { Banner, Icon } from "./ui";
import "./KeyboardSettings.css";

/** Words a Title Case button keeps lower case, past its first word. */
const SMALL = new Set(["a", "an", "and", "the", "to", "or", "of", "in", "on", "for"]);

/**
 * Settings → Keyboard: the keyboard sets (lib/keyboard-sets) and every key Sova's table lets the person change. The
 * sets are shared by every device; the picker's set is the one in force in this browser, and picking one saves nothing
 * (each browser keeps its own pick). Each change to a set is saved at once; a recorded key is judged
 * first (a key the browser keeps is refused with why; one this system's browsers use, or one that would clash on the
 * other system, is warned about; a taken one says whose it is and offers a swap) and saved only when the person says so.
 * Reset is judged the same way. A clash the set already has here (made on another system) shows under both rows.
 * A set keeps the defaults it was saved with, so a release that changes one moves no key: a line above the picker and a
 * note on the row say so (Show Them narrows the list to those rows, Dismiss hides the line here), and Reset or Reset
 * All Keys, which offers Undo, brings this Sova's defaults in. Defaults shown are this system's (defaultChordOf).
 */
export function KeyboardSettingsSection() {
  const mac = keyPlatform.mac;
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [query, setQuery] = createSignal("");
  /** The name box for New Set or Rename Set, while it is open. */
  const [naming, setNaming] = createSignal<{ mode: "new" | "rename"; text: string; error: string | null } | null>(null);
  const [confirming, setConfirming] = createSignal<"delete" | "reset-all" | null>(null);
  /** The row listening for a key; `first`: a first key, waiting for a second to make a sequence. */
  const [recording, setRecording] = createSignal<{ id: KeyId; first: string | null } | null>(null);
  /** A recorded key that needs the person's word (taken) or was refused, under its row. */
  const [judged, setJudged] = createSignal<{ id: KeyId; r: Recording; /** Asked for by Reset, which saves both systems' defaults. */ reset?: boolean } | null>(null);
  /** The rows Show Them narrowed the list to, until Show All Keys: one that is reset meanwhile stays in view. */
  const [only, setOnly] = createSignal<ReadonlySet<KeyId> | null>(null);
  /** Reset All Keys is being saved: its question keeps the counts it was asked with. */
  const [resetting, setResetting] = createSignal(false);
  const keyButtons = new Map<KeyId, HTMLButtonElement>();
  let resetAllButton: HTMLButtonElement | undefined;
  let undoButton: HTMLButtonElement | undefined;
  /** Focus an element by id once it is drawn: what was pressed has gone. */
  const focusId = (id: string) => queueMicrotask(() => document.getElementById(id)?.focus());

  const load = () => {
    setLoadError(null);
    loadKeyboardSets().catch((err: Error) => setLoadError(err.message));
  };
  onMount(load);

  const doc = keyboardSets;
  const set = () => {
    const d = doc();
    return d ? activeSet(d) : null;
  };
  const fmt = (chord: string | null) => formatChord(chord, mac);

  const save = (next: KeyboardSets, said?: string): Promise<boolean> => saved(() => saveKeyboardSets(next), said);
  const saved = async (saving: () => Promise<unknown>, said?: string): Promise<boolean> => {
    setSaveError(null);
    try {
      await saving();
      if (said) announce(said);
      return true;
    } catch (err) {
      // Another window's save (its keys are shown now, with keyboardNotice's line), a newer Sova's file (its banner),
      // or a save dropped behind one of those: the page already says it. Otherwise the server's sentence.
      const kind = err instanceof KeyboardSaveError ? err.kind : "refused";
      if (kind === "refused") setSaveError(`Couldn't save that. ${(err as Error).message} Nothing changed.`);
      else if (kind !== "dropped") announce((err as Error).message);
      return false;
    }
  };

  // ---- recording ----

  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopRecording = () => {
    clearTimeout(timer);
    setRecording(null);
    window.removeEventListener("keydown", onKey, true);
  };

  const finish = (id: KeyId, chord: string) => {
    stopRecording();
    const s = set();
    const d = doc();
    if (!s || !d) return;
    const r = judgeRecording(s, id, chord);
    const row = rowOf(id)!;
    if (r.kind === "same") return void announce(`${row.label} keeps ${fmt(chord)}.`);
    if (r.kind === "ok" && !r.warn) return void save(setKey(d, s.id, id, r.chord), `${row.label} is now ${fmt(r.chord)}.`);
    setJudged({ id, r }); // taken, refused, or a key the browser uses: the person decides
  };

  /** The first key the recorder holds, on what came next (keyboard-edits pendingKey): kept, cancelled, still waiting, or
      the sequence it starts. */
  const settle = (id: KeyId, first: string, input: PendingInput) => {
    const next = pendingKey(first, input);
    if (next.act === "wait") return;
    if (next.act === "cancel") {
      stopRecording();
      return void announce("Nothing changed.");
    }
    finish(id, next.chord);
  };

  /** What the button says while it holds a first key, and what a screen reader hears once when it starts to. */
  const waitingWords = (first: string) => `Press a second key for a sequence, or Enter to keep ${fmt(first)}.`;

  function onKey(e: KeyboardEvent) {
    const rec = recording();
    if (!rec) return;
    const step = chordFromEvent(e);
    // Tab still moves focus (and ends the recording, keeping a held first key); everything else is the key being
    // recorded, and nothing else on the page sees it: not the dialog's Esc, not the app's own keys.
    const tab = step === "Tab" || step === "Shift+Tab";
    if (!tab) {
      e.preventDefault();
      e.stopImmediatePropagation();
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
      // Any key may start a sequence ("Alt+G then s", "g then x"): wait a moment for a second one. The wait running
      // out, Enter, Tab or focus leaving the row keeps this key; Esc drops it.
      setRecording({ id: rec.id, first: step });
      announce(`${fmt(step)}. ${waitingWords(step)}`);
      clearTimeout(timer);
      timer = setTimeout(() => settle(rec.id, step, { kind: "timeout" }), SEQUENCE_MS);
      return;
    }
    finish(rec.id, step);
  }

  const startRecording = (id: KeyId) => {
    const cur = recording();
    // Its own button again: a held first key is kept, as anything but Esc keeps it; with none, the recording ends.
    if (cur?.id === id) return cur.first ? settle(id, cur.first, { kind: "focus-out" }) : stopRecording();
    stopRecording();
    setJudged(null);
    setSaveError(null);
    setRecording({ id, first: null });
    window.addEventListener("keydown", onKey, true);
    const row = rowOf(id)!;
    announce(`Press the new key for ${row.label}. Esc cancels.`);
  };
  onCleanup(stopRecording);

  // "Change key…" from the palette: bring the row into view and listen for its key (also when this tab is already open).
  createEffect(() => {
    const id = keyChangeRequest();
    if (!id || !doc()) return;
    clearKeyChangeRequest();
    setQuery("");
    setOnly(null);
    setTimeout(() => {
      const b = keyButtons.get(id);
      b?.scrollIntoView({ block: "center" });
      b?.focus();
      startRecording(id);
    });
  });

  const removeKey = (id: KeyId) => {
    stopRecording();
    const s = set();
    const d = doc();
    const row = rowOf(id)!;
    if (s && d) void save(setKey(d, s.id, id, null), `${row.label} has no key now.`);
  };

  /** Reset, judged as recording the default would be: free, it's saved at once; taken, or a clash on the other system,
      the person decides under the row, as for a recorded key. */
  const reset = (id: KeyId) => {
    const s = set();
    const d = doc();
    if (!s || !d) return;
    const row = rowOf(id)!;
    const r = judgeReset(s, id);
    if (r && (r.kind === "clash" || (r.kind === "ok" && r.warn))) return void setJudged({ id, r, reset: true });
    void save(resetKey(d, s.id, id), resetSaid(row));
    keyButtons.get(id)?.focus(); // its Reset has gone
  };
  const resetSaid = (row: KeyRow) => `${row.label} is on Sova's default now: ${fmt(defaultChordOf(row, mac)) || "no key"}.`;

  /** A clash the set already has here: this row keeps its key, the others lose theirs. */
  const keep = (id: KeyId, others: readonly { label: string }[]) => {
    const s = set();
    const d = doc();
    if (!s || !d) return;
    void save(keepKey(d, s.id, id), `${others.map((o) => o.label).join(" and ")} ${others.length === 1 ? "has" : "have"} no key now.`);
    keyButtons.get(id)?.focus();
  };

  /** Saves a judged key the person said yes to: a taken one (Swap Keys, Use It Here) or one the browser uses (Use It
      Anyway). One Reset asked about is saved as a Reset. */
  const accept = (id: KeyId, r: Extract<Recording, { kind: "clash" | "ok" }>) => {
    const s = set();
    const d = doc();
    const reset = judged()?.reset;
    setJudged(null);
    const row = rowOf(id)!;
    const swap = r.kind === "clash" && r.swaps;
    if (s && d) void (reset ? save(resetKey(d, s.id, id, { swap }), resetSaid(row)) : save(setKey(d, s.id, id, r.chord, { swap }), `${row.label} is now ${fmt(r.chord)}.`));
    keyButtons.get(id)?.focus();
  };
  const dismiss = (id: KeyId) => {
    setJudged(null);
    keyButtons.get(id)?.focus();
  };

  // ---- the sets ----

  const submitName = async () => {
    const n = naming();
    const d = doc();
    const s = set();
    if (!n || !d || !s) return;
    const r = n.mode === "new" ? addSet(d, n.text, s) : renameSet(d, s.id, n.text);
    if ("error" in r) return void setNaming({ ...n, error: r.error });
    if (n.mode === "rename") {
      if (await save(r.doc, `Renamed the set to ${activeSet(r.doc).name}.`)) setNaming(null);
      return;
    }
    // A new set is this browser's pick once it is saved.
    const id = (r as { id?: string }).id!;
    if (!(await save(r.doc))) return;
    forgetDismissed(id);
    const made = pickSet(id);
    if (made) announce(`Made the set ${made.name}; it's in force in this browser now.`);
    setNaming(null);
  };

  const removeSet = async () => {
    const d = doc();
    const s = set();
    if (!d || !s) return;
    const r = deleteSet(d, s.id);
    if ("error" in r) return void setSaveError(r.error);
    // The set in force here goes, so this browser uses the first set left (said, not a fall-back from elsewhere).
    forgetPick();
    if (await save(r.doc, `Deleted the set ${s.name}. ${activeSet(r.doc).name} is in force in this browser now.`)) setConfirming(null);
    else if (doc()?.sets.some((x) => x.id === s.id)) pickSet(s.id); // not deleted: still this browser's set
  };

  const resetAll = async () => {
    const s = set();
    if (!s || resetting()) return;
    setResetting(true);
    setJudged(null);
    const done = await saved(() => resetAllSaved(s.id), resetAllSaid(s.name));
    if (done) setConfirming(null);
    setResetting(false);
    if (done) undoButton?.focus();
  };
  const resetAllSaid = (name: string) => `Every key in ${name} is on Sova's defaults now.`;
  const resetQuestion = createMemo<string>((was) => {
    const s = set();
    return resetting() || !s ? was : resetAllQuestion(s, mac);
  }, "");
  const undoAll = () => {
    const name = set()?.name;
    setJudged(null);
    void saved(undoReset, `${name} has its keys back.`);
    resetAllButton?.focus(); // Undo has gone, and there is something to reset again
  };

  // ---- defaults a release changed ----

  const moved = createMemo(() => {
    const s = set();
    return new Set<KeyId>(s && !keysReadOnly() ? movedRows(s, mac).map((r) => r.id) : []);
  });
  /** Whether the line about them shows: some are moved, and this browser hasn't dismissed these. */
  const told = createMemo(() => {
    const s = set();
    return !!s && moved().size > 0 && tellsMoved(s);
  });
  const showThem = () => {
    setQuery("");
    setOnly(new Set(moved()));
    announce(`${narrowedLine()} ${NARROWED_HINT}`);
  };
  const narrowedLine = () => `Showing the ${keys(only()?.size ?? 0)} whose default Sova has changed.`;
  const NARROWED_HINT = "Show All Keys brings the others back.";
  const showAll = () => {
    const there = told(); // the line's own button stays, with its other name
    setOnly(null);
    announce("Showing every key.");
    if (!there) focusId("kb-search");
  };
  const dismissTold = () => {
    const s = set();
    if (!s) return;
    dismissMoved(s);
    announce("Hidden in this browser until Sova's defaults change again.");
    focusId("kb-set");
  };
  // Another set in force, picked here or elsewhere, or keys that can't be changed: the whole list again, and no question
  // left open that was asked about the set before.
  const inForce = createMemo(() => `${activeSetId()} ${keysReadOnly()}`);
  createEffect(on(inForce, () => (setOnly(null), setConfirming(null), setJudged(null)), { defer: true }));

  const groups = createMemo(() => {
    const s = set();
    return s ? shownGroups(s, query(), mac, { only: only() }) : [];
  });
  /** How many actions the search looks through. */
  const searched = () => only()?.size ?? REBINDABLE.length;
  /** The clashes the set already has on this system, by row (a set made on another system can hold one). */
  const standing = createMemo(() => {
    const s = set();
    return s ? standingClashes(s, mac) : new Map<KeyId, KeyRow[]>();
  });
  const keys = (n: number) => `${n} ${n === 1 ? "key" : "keys"}`;
  /** "A", "A and B", "A, B, and C". */
  const listOf = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`);
  /** An action's name inside a button: Title Case, short words lower ("Session details" → "Session Details", "Go to the Overseer" as it is). */
  const titleCase = (s: string) => s.replace(/\b([a-z])([a-z']*)/g, (w, c: string, rest: string, at: number) => (at > 0 && SMALL.has(w) ? w : c.toUpperCase() + rest));

  return (
    <section class="settings-keyboard" aria-labelledby="settings-keyboard-title">
      <h3 class="settings-type-title" id="settings-keyboard-title">
        Keyboard
      </h3>
      <p class="field-hint">Your keys for Sova's actions. Click a key to change it. Esc, Tab and the arrows in dialogs and lists stay as they are.</p>
      <p class="field-hint">Alt keys go by where the key sits on a US keyboard, so on another layout the letter on the key can differ.</p>

      <Show when={keysReadOnly()}>
        <Banner tone="warn" title={NEWER_LINE} />
      </Show>
      <Show when={keyboardNotice()}>
        {(line) => (
          <Banner
            tone="info"
            title={line()}
            action={
              <button type="button" class="button button-sm button-ghost" onClick={clearKeyboardNotice}>
                Dismiss
              </button>
            }
          />
        )}
      </Show>

      <Show when={loadError() && !doc()}>
        <Banner
          tone="error"
          title="Your keyboard sets couldn't be read."
          body={`${loadError()} ${openedOnRemembered ? "The keys this browser used last are in force." : "Sova's default keys are in force."}`}
          action={
            <button type="button" class="button button-sm" onClick={load}>
              Try Again
            </button>
          }
        />
      </Show>

      <Show when={doc() && set()}>
        <Show when={told()}>
          <Banner
            tone="info"
            title={movedLine(moved().size, set()!.name)}
            body={NOT_MOVED_LINE}
            action={
              <div class="kb-name-actions">
                <button type="button" class="button button-sm" onClick={() => (only() ? showAll() : showThem())}>
                  {only() ? "Show All Keys" : "Show Them"}
                </button>
                <button type="button" class="button button-sm button-ghost" onClick={dismissTold}>
                  Dismiss
                </button>
              </div>
            }
          />
        </Show>

        <div class="kb-sets">
          <Select
            id="kb-set"
            class="kb-set-pick"
            label="Keyboard set"
            hint="Sets are shared by every device; the one you pick is in force in this browser."
            value={set()!.id}
            disabled={!!naming()}
            options={doc()!.sets.map((s) => ({ value: s.id, label: s.name }))}
            onChange={(id) => {
              const s = doc()!.sets.find((x) => x.id === id);
              setConfirming(null);
              setJudged(null);
              stopRecording();
              // This browser's pick only: nothing is saved, other browsers keep theirs.
              if (pickSet(id) && s) announce(`${s.name} is in force in this browser now.`);
            }}
          />
          <Show when={!keysReadOnly()}>
            <div class="kb-set-actions">
              <button type="button" class="button button-sm" title="Make a new set from a copy of this one" onClick={() => (setConfirming(null), setNaming({ mode: "new", text: "", error: null }))}>
                <Icon name="plus" small />
                New Set
              </button>
              <button type="button" class="button button-sm" title="Rename this set" onClick={() => (setConfirming(null), setNaming({ mode: "rename", text: set()!.name, error: null }))}>
                <Icon name="pencil" small />
                Rename Set
              </button>
              {/* Unavailable, it stays in the Tab order with its reason under the row (aria-disabled, as elsewhere). */}
              <button
                type="button"
                class="button button-sm button-destructive"
                aria-disabled={deleteRefusal(doc()!) ? "true" : undefined}
                aria-describedby={deleteRefusal(doc()!) ? "kb-delete-why" : undefined}
                title={deleteRefusal(doc()!) ?? "Delete this set"}
                onClick={() => !deleteRefusal(doc()!) && (setNaming(null), setConfirming("delete"))}
              >
                Delete Set
              </button>
            </div>
          </Show>
        </div>
        <Show when={!keysReadOnly() && deleteRefusal(doc()!)}>
          {(why) => (
            <p class="field-hint" id="kb-delete-why">
              {why()}
            </p>
          )}
        </Show>

        <Show when={naming()}>
          {(n) => (
            <form
              class="kb-name"
              onSubmit={(e) => {
                e.preventDefault();
                void submitName();
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setNaming(null);
                }
              }}
            >
              <TextField
                id="kb-set-name"
                label={n().mode === "new" ? "Name of the new set" : "New name"}
                hint={n().mode === "new" ? `It starts as a copy of ${set()!.name}.` : undefined}
                value={n().text}
                error={n().error}
                maxLength={SET_NAME_MAX}
                ref={(el: HTMLInputElement) => queueMicrotask(() => el.focus())}
                onInput={(text) => setNaming({ ...n(), text, error: null })}
              />
              <div class="kb-name-actions">
                <button type="submit" class="button button-sm button-primary">
                  {n().mode === "new" ? "Create Set" : "Rename Set"}
                </button>
                <button type="button" class="button button-sm button-ghost" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
        </Show>

        <Show when={confirming() === "delete"}>
          <div class="kb-confirm" role="group" aria-label="Delete this set">
            <p>{deleteQuestion(set()!)}</p>
            <div class="kb-name-actions">
              <button type="button" class="button button-sm button-destructive" onClick={() => void removeSet()}>
                Delete Set
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={() => setConfirming(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Show>

        <Show when={saveError()}>{(e) => <p class="field-error" role="alert">{e()}</p>}</Show>

        <SearchField id="kb-search" label="Find an action" placeholder="Find an action or a key" value={query()} onInput={setQuery} />

        {/* Show Them's way back once the line above the picker is gone (dismissed, or every row reset). */}
        <Show when={only() && !told()}>
          <div class="kb-line">
            <p>{narrowedLine()}</p>
            <button type="button" class="button button-sm" onClick={showAll}>
              Show All Keys
            </button>
          </div>
        </Show>

        <Show when={groups().length > 0} fallback={<p class="field-hint">{searched()} {searched() === 1 ? "action" : "actions"}. None matches "{query().trim()}".</p>}>
          <For each={groups().map((g) => g.group)}>
            {(group) => (
              <div class="kb-group" role="group" aria-labelledby={`kb-group-${group.replace(/\W+/g, "-")}`}>
                <h4 class="text-eyebrow kb-group-head" id={`kb-group-${group.replace(/\W+/g, "-")}`}>
                  {group}
                </h4>
                <ul class="list kb-list">
                  {/* By id, so a save redraws a row's key, not the row: focus stays where it was. */}
                  <For each={groups().find((g) => g.group === group)?.rows.map((x) => x.row.id) ?? []}>
                    {(id) => {
                      const row = rowOf(id)!;
                      const r = {
                        row,
                        get chord() {
                          const s = set();
                          return s ? chordIn(s, row) : defaultChordOf(row, mac);
                        },
                        get changed() {
                          const s = set();
                          return !!s && changedIn(s, row);
                        },
                      };
                      /** This system's default, as Reset puts it back. */
                      const back = () => {
                        const c = defaultChordOf(row, mac);
                        return c ? fmt(c) : "no key";
                      };
                      /** Reset's name on a row whose default a release changed. */
                      const backLabel = () => `Back to ${fmt(defaultChordOf(row, mac)) || "No Key"}`;
                      const isRec = () => recording()?.id === id;
                      const j = () => (judged()?.id === id ? judged()!.r : null);
                      /** The rows this one already clashes with here, while nothing else is said under it. */
                      const clashing = () => (isRec() || j() ? null : (standing().get(id) ?? null));
                      return (
                        <li
                          class="list-row kb-row"
                          classList={{ "kb-row-recording": isRec() }}
                          onFocusOut={(e) => {
                            if (!isRec() || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                            // Focus left the row: a held first key is kept, not dropped.
                            const first = recording()!.first;
                            if (first) settle(id, first, { kind: "focus-out" });
                            else stopRecording();
                          }}
                        >
                          <div class="list-main">
                            <p class="list-title">{r.row.label}</p>
                            <p class="list-meta">
                              {r.row.does}
                              {/* What the key does to text boxes on this system (keyboard-edits rowNote): on a Mac, an Option key that
                                  types fires nothing there; a key that moves the caret is taken from them. */}
                              {(() => {
                                const note = rowNote(r.row, r.chord, mac);
                                return note ? ` ${note}` : "";
                              })()}
                              {moved().has(id) ? ` ${movedNote(r.row, mac)}` : ""}
                            </p>
                          </div>
                          <div class="kb-row-keys">
                            <button
                              type="button"
                              class="button button-sm kb-key"
                              classList={{ "kb-key-none": !r.chord && !isRec() }}
                              ref={(el) => keyButtons.set(id, el)}
                              disabled={keysReadOnly()}
                              aria-pressed={isRec()}
                              aria-label={
                                isRec()
                                  ? recording()!.first
                                    ? `${fmt(recording()!.first)} then… for ${r.row.label}. ${waitingWords(recording()!.first!)}`
                                    : `Press the new key for ${r.row.label}`
                                  : `Change the key for ${r.row.label} (now ${r.chord ? fmt(r.chord) : "no key"})`
                              }
                              title={isRec() ? (recording()!.first ? `${waitingWords(recording()!.first!)} Esc cancels.` : "Press the new key. Esc cancels.") : "Click, then press the new key"}
                              onClick={() => startRecording(id)}
                            >
                              {isRec() ? (recording()!.first ? `${fmt(recording()!.first)} then…` : "Press a key…") : r.chord ? fmt(r.chord) : "No key"}
                            </button>
                            <Show when={isRec() && r.chord}>
                              <button type="button" class="button button-sm button-ghost" title={`${r.row.label} gets no key`} onClick={() => removeKey(id)}>
                                No Key
                              </button>
                            </Show>
                            <Show when={!isRec() && r.changed && !keysReadOnly()}>
                              <button
                                type="button"
                                class="button button-sm button-ghost"
                                title={moved().has(id) ? `Put ${r.row.label} on Sova's default` : `Back to ${back()}`}
                                aria-label={moved().has(id) ? `${backLabel()}: reset the key for ${r.row.label}` : `Reset the key for ${r.row.label} (back to ${back()})`}
                                onClick={() => reset(id)}
                              >
                                <Icon name="undo" small />
                                {moved().has(id) ? backLabel() : "Reset"}
                              </button>
                            </Show>
                          </div>
                          <Show when={clashing()}>
                            {(others) => (
                              <div class="kb-judged">
                                <p class="kb-clash">
                                  {clashSentence({ kind: "clash", chord: r.chord ?? "", others: others(), swaps: false }, set()!, mac)} Only one of them runs here. Taking it leaves{" "}
                                  {listOf(others().map((o) => o.label))} with no key on every system.
                                </p>
                                <div class="kb-name-actions">
                                  <button type="button" class="button button-sm" onClick={() => keep(id, others())}>
                                    {others().length === 1 ? `Take It From ${titleCase(others()[0]!.label)}` : others().length === 2 ? "Take It From Both" : `Take It From All ${others().length}`}
                                  </button>
                                </div>
                              </div>
                            )}
                          </Show>
                          <Show when={j()}>
                            {(rec) => (
                              <div class="kb-judged">
                                <Show when={rec().kind === "refused" ? (rec() as Extract<Recording, { kind: "refused" }>) : null}>
                                  {(ref) => (
                                    <p class="field-error" role="alert">
                                      {ref().why} {r.row.label} keeps {r.chord ? fmt(r.chord) : "no key"}.
                                    </p>
                                  )}
                                </Show>
                                {/* A key this system's browsers use: why, before it's saved; the person may still use it. */}
                                <Show when={rec().kind === "ok" && (rec() as Extract<Recording, { kind: "ok" }>).warn ? (rec() as Extract<Recording, { kind: "ok" }>) : null}>
                                  {(ok) => (
                                    <>
                                      <p class="kb-clash" role="alert">
                                        {ok().warn}
                                      </p>
                                      <div class="kb-name-actions">
                                        <button type="button" class="button button-sm" onClick={() => accept(id, ok())}>
                                          {ok().chord === null ? "Reset Anyway" : "Use It Anyway"}
                                        </button>
                                        <button type="button" class="button button-sm button-ghost" onClick={() => dismiss(id)}>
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
                                        {clashSentence(c(), set()!, mac)} {c().warn ? `${c().warn} ` : ""}
                                        {c().swaps
                                          ? `Swap, and ${c().others[0]!.label} takes ${fmt(r.chord)}.`
                                          : `Use it here, and ${c().others.length === 1 ? c().others[0]!.label : "those"} lose${c().others.length === 1 ? "s" : ""} ${c().others.length === 1 ? "its key" : "their keys"}.`}
                                      </p>
                                      <div class="kb-name-actions">
                                        <button type="button" class="button button-sm" onClick={() => accept(id, c())}>
                                          {c().swaps ? "Swap Keys" : "Use It Here"}
                                        </button>
                                        <button type="button" class="button button-sm button-ghost" onClick={() => dismiss(id)}>
                                          Cancel
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </Show>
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
        </Show>

        <Show when={!keysReadOnly()}>
          <div class="kb-foot">
            <Show
              when={confirming() === "reset-all"}
              fallback={
                <>
                  <button
                    type="button"
                    class="button button-sm"
                    ref={(el) => (resetAllButton = el)}
                    disabled={!canResetAll(set()!)}
                    title={canResetAll(set()!) ? `Put every key in ${set()!.name} on Sova's defaults` : `Every key in ${set()!.name} is Sova's default, on every system.`}
                    onClick={() => (setNaming(null), setConfirming("reset-all"), focusId("kb-reset-all"))}
                  >
                    Reset All Keys
                  </button>
                  <Show when={!keysReadOnly() && undoableReset()?.id === set()!.id}>
                    <div class="kb-line">
                      <p>{resetAllSaid(set()!.name)}</p>
                      <button type="button" class="button button-sm" ref={(el) => (undoButton = el)} title={`Give ${set()!.name} back the keys it had`} onClick={undoAll}>
                        <Icon name="undo" small />
                        Undo
                      </button>
                    </div>
                  </Show>
                </>
              }
            >
              <div class="kb-confirm" id="kb-reset-all" role="group" tabindex={-1} aria-label="Reset all keys" aria-describedby="kb-reset-all-why">
                <p id="kb-reset-all-why">{resetQuestion()}</p>
                <div class="kb-name-actions">
                  <button type="button" class="button button-sm button-destructive" onClick={() => void resetAll()}>
                    Reset All Keys
                  </button>
                  <button type="button" class="button button-sm button-ghost" onClick={() => (setConfirming(null), resetAllButton?.focus())}>
                    Cancel
                  </button>
                </div>
              </div>
            </Show>
          </div>
        </Show>
      </Show>
    </section>
  );
}
