/**
 * Settings kit (item 100): the key-recorder row, a button over a part of a composite (Keyboard's per-action key).
 * It holds no copy of the value: it reads the part's label, chord, problem, changed, shown and disabled reason through
 * the binding, and records a captured chord only through `field.pick`, so the page's save (the footer's, or the
 * immediate save) and the proof's save see the same draft. The capture rules are Settings → Keyboard's own, DOM-free
 * in src/lib/settings-kit/key-recorder.ts (Escape cancels, Tab moves on, Enter keeps a held first key, a sequence
 * waits 1.5 s); the row only feeds it the button press, the window's keydowns, the wait's timeout and focus leaving.
 *
 * Marks (design J): the root `data-item="<part id>"` (a part's id is `<setting>#<key>`); the hint/when line
 * `"<id>#applies"`; copy notes `"<id>#<part>"`; the problem `"<id>#problems"`. The screen gives the button its own
 * parity mark when it has one (`buttonMark`: Keyboard's `keyboard.sets#entry`).
 *
 * Words are plain data (`KeyRecorderCopy`, placeholders `{label}`, `{first}`, `{key}`, `{waiting}`); left out, they
 * are Settings → Keyboard's words today.
 */
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import type { ConfirmQuestion, RowBinding, RowConfirmBinding, RowConfirmCopy } from "../../../shared/settings-kit";
import { formatChord } from "../../lib/key-bindings";
import { RowConfirm } from "./row-confirm";
import { IDLE, isListening, KeyCaptureSession, keyCaptureClock, type KeyCapture, type KeyCaptureOutcome } from "../../lib/settings-kit/key-recorder";
import { keyPlatform } from "../../lib/type-anywhere";
import { announce } from "../../lib/ui-state";
import { AtOnceLines, ChangedMark, controlOff, RowLines, rowBusy, rowDescribedBy, rowWhy, whyMark, type LinesCopy } from "./rows";
import { followField } from "./follow-field";

/**
 * The key-recorder row's words: plain data, no functions. `{label}` is the part's declared label, `{first}` and
 * `{key}` are formatted chords, `{waiting}` is the waiting sentence itself. Every line left out is today's
 * Settings → Keyboard wording.
 */
export interface KeyRecorderCopy {
  hint?: string;
  notes?: Readonly<Record<string, string>>;
  /** The button with no chord ("No key"). */
  noKey?: string;
  /** The button listening for the first key ("Press a key…"). */
  pressKey?: string;
  /** The button holding a first key ("{first} then…"). */
  then?: string;
  /** The sentence while a first key waits for a second ("Press a second key for a sequence, or Enter to keep {first}."). */
  waiting?: string;
  /** Announced when listening starts ("Press the new key for {label}. Esc cancels."). */
  prompt?: string;
  /** Announced when Escape cancels ("Nothing changed."). */
  cancelled?: string;
  /** The button's name while idle ("Change the key for {label} (now {key})"). */
  name?: string;
  /** The button's name while listening for the first key ("Press the new key for {label}"). */
  pressName?: string;
  /** The button's name while holding a first key ("{first} then… for {label}. {waiting}"). */
  thenName?: string;
  /** Announced when the recorded chord is already the row's ("{label} keeps {key}."). */
  keeps?: string;
  /** The button's title while idle ("Click, then press the new key"). */
  title?: string;
  /** The button's title while listening for the first key ("Press the new key. Esc cancels."). */
  pressTitle?: string;
  /** The button's title while holding a first key ("{waiting} Esc cancels."). */
  thenTitle?: string;
}

/** Today's Settings → Keyboard wording for the recorder (src/components/KeyboardSettings.tsx). */
export const KEY_RECORDER_WORDS = {
  noKey: "No key",
  pressKey: "Press a key…",
  then: "{first} then…",
  waiting: "Press a second key for a sequence, or Enter to keep {first}.",
  prompt: "Press the new key for {label}. Esc cancels.",
  cancelled: "Nothing changed.",
  name: "Change the key for {label} (now {key})",
  pressName: "Press the new key for {label}",
  thenName: "{first} then… for {label}. {waiting}",
  keeps: "{label} keeps {key}.",
  title: "Click, then press the new key",
  pressTitle: "Press the new key. Esc cancels.",
  thenTitle: "{waiting} Esc cancels.",
} as const;

type WordKey = keyof typeof KEY_RECORDER_WORDS;

/**
 * What a row raises its confirm with (item 142): the confirm's question words (from the declaration's `confirmBy`),
 * the yes button's words and optional words and marks (`RowConfirmCopy`). null: pick the chord at once.
 */
export interface KeyRecorderConfirmAsk {
  question: ConfirmQuestion;
  /** The yes button's visible words ("Use It Anyway", "Reset Anyway", "Swap Keys", "Use It Here"). */
  yes: string;
  /** Words and part marks, as RowConfirm's copy. */
  parts?: NonNullable<RowConfirmCopy["parts"]>;
  name?: string;
}

/**
 * A confirm the row raises before picking a recorded chord (item 142: Keyboard's judged key confirm, asked from
 * keyboard.sets' `confirmBy` recordingQuestion). `binding` is made by createRowConfirm over the declaration; `ask`
 * judges a recorded chord: answers the confirm's words when the person must decide, or null to pick it straight away.
 * One ask at a time (ask-once); on yes the row calls `onConfirmed(chord)` when given, else `field.pick(chord)`.
 */
export interface KeyRecorderConfirm {
  binding: RowConfirmBinding;
  ask(chord: string): KeyRecorderConfirmAsk | null;
  /** Confirmed: the screen applies the chord (its own rule). Left out, the row picks it through `field.pick`. */
  onConfirmed?(chord: string): void;
  /** Cancelled (the person, or the visit's end closing the confirm). */
  onCancel?(): void;
}

/**
 * Item 142: raises a recorded chord's confirm on `confirm.binding` — one ask at a time (ask-once: nothing when one is
 * already open), calling `onYes` when the person agrees and `confirm.onCancel` when they refuse or the visit's end
 * closes it; `onDone` runs either way. Answers whether it raised one.
 */
export function raiseRecordedConfirm(confirm: KeyRecorderConfirm, spec: KeyRecorderConfirmAsk, onYes: () => void, onDone?: () => void): boolean {
  if (confirm.binding.asking() !== null) return false;
  void confirm.binding.ask(spec.question).then((reply) => {
    try {
      const yes = typeof reply === "boolean" ? reply : reply.yes;
      if (yes) onYes();
      else confirm.onCancel?.();
    } finally {
      onDone?.();
    }
  });
  return true;
}

/** Plain-data placeholders: `{name}` takes `values[name]`, anything else is left as written. */
const fill = (text: string, values: Readonly<Record<string, string>>): string => text.replace(/\{(\w+)\}/g, (m, name: string) => values[name] ?? m);

export function KeyRecorderRow(props: {
  field: RowBinding<string | null>;
  copy?: KeyRecorderCopy;
  buttonMark?: string;
  onRecording?: (recording: boolean) => void;
  confirm?: KeyRecorderConfirm;
}) {
  return followField(props, KeyRecorderRowFor);
}
function KeyRecorderRowFor(props: {
  field: RowBinding<string | null>;
  copy?: KeyRecorderCopy;
  buttonMark?: string;
  /**
   * Told the row's recording state whenever it changes (item 100b): listening while the person records a chord, not
   * while idle. A screen keeps its own controls (today's "No Key" and Reset show only while recording) off it.
   */
  onRecording?: (recording: boolean) => void;
  /** A confirm the row raises before picking a recorded chord (item 142: Keyboard's judged key confirm). */
  confirm?: KeyRecorderConfirm;
}) {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const mac = keyPlatform.mac;
  const fmt = (chord: string) => formatChord(chord, mac);
  const word = (key: WordKey): string => (props.copy as Partial<Record<WordKey, string>> | undefined)?.[key] ?? KEY_RECORDER_WORDS[key];
  const problem = () => field.problem();
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const offNow = () => field.disabled() !== null;
  const describedBy = rowDescribedBy(field, fid, why);
  const chord = (): string | null => (field.value() as string | null | undefined) ?? null;
  const [capture, setCapture] = createSignal<KeyCapture>(IDLE);
  const [asking, setAsking] = createSignal<KeyRecorderConfirmAsk | null>(null);
  const recording = () => capture().state === "listening";
  const held = (): string | null => {
    const c = capture();
    return c.state === "listening" ? c.first : null;
  };
  const waitingText = (first: string) => fill(word("waiting"), { first: fmt(first) });
  const buttonText = () => {
    if (!recording()) return chord() ? fmt(chord()!) : word("noKey");
    const first = held();
    return first ? fill(word("then"), { first: fmt(first) }) : word("pressKey");
  };
  const name = () => {
    const first = held();
    if (!recording()) return fill(word("name"), { label: field.decl.label, key: chord() ? fmt(chord()!) : "no key" });
    return first ? fill(word("thenName"), { first: fmt(first), label: field.decl.label, waiting: waitingText(first) }) : fill(word("pressName"), { label: field.decl.label });
  };
  const title = () => {
    const first = held();
    if (!recording()) return word("title");
    return first ? fill(word("thenTitle"), { waiting: waitingText(first) }) : word("pressTitle");
  };

  const onOutcome = (outcome: KeyCaptureOutcome) => {
    switch (outcome.kind) {
      case "started":
        announce(fill(word("prompt"), { label: field.decl.label }));
        break;
      case "waiting":
        announce(`${fmt(outcome.first)}. ${waitingText(outcome.first)}`);
        break;
      case "cancel":
        announce(word("cancelled"));
        break;
      case "record": {
        // The chord it already has: nothing to save, and today's words say so.
        if (outcome.chord === chord()) {
          announce(fill(word("keeps"), { label: field.decl.label, key: fmt(outcome.chord) }));
          break;
        }
        // Item 142: a judged chord asks first through the kit's confirm (same marks as a ButtonRow's); ask-once: a
        // second record while one is open asks nothing again.
        const c = props.confirm;
        const spec = c?.ask(outcome.chord) ?? null;
        if (!c || !spec) {
          field.pick(outcome.chord);
          break;
        }
        if (raiseRecordedConfirm(
          c,
          spec,
          () => {
            if (c.onConfirmed) c.onConfirmed(outcome.chord);
            else field.pick(outcome.chord);
          },
          () => setAsking(null),
        )) setAsking(spec);
        break;
      }
    }
  };
  let toldListening: boolean | undefined;
  const tellListening = (next: KeyCapture) => {
    const now = isListening(next);
    if (now === toldListening) return;
    toldListening = now;
    props.onRecording?.(now);
  };
  const session = new KeyCaptureSession(keyCaptureClock, (next, outcome) => {
    setCapture(next);
    // The exposed recording state (item 100b; DOM-free rule isListening): told when it changes, including a capture,
    // Escape, Tab and the row turning off.
    tellListening(next);
    onOutcome(outcome);
  });

  /**
   * A keydown while listening: Tab and Shift+Tab still move focus (and end the recording, keeping a held first key);
   * every other key is the key being recorded, and nothing else on the page sees it: not the dialog's Esc, not the
   * app's own keys.
   */
  const onKey = (e: KeyboardEvent) => {
    const step = session.feed({
      kind: "key",
      event: { key: e.key, code: e.code, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, repeat: e.repeat, isComposing: e.isComposing },
    });
    if (step.take) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };

  createEffect(() => {
    if (!recording()) return;
    window.addEventListener("keydown", onKey, true);
    onCleanup(() => window.removeEventListener("keydown", onKey, true));
  });
  // A part turned off while its recorder listens (the form reading, a save in flight, the row pinned) ends it.
  createEffect(() => {
    if (offNow() && recording()) session.feed({ kind: "stop" });
  });
  onCleanup(() => {
    if (toldListening) props.onRecording?.(false);
    session.dispose();
  });

  return (
    <Show when={field.shown()}>
      <div
        class="field row-key"
        data-item={id}
        aria-busy={rowBusy(field)}
        onFocusOut={(e) => {
          if (!recording() || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          // Focus left the row: a held first key is kept, not dropped.
          session.feed({ kind: "focus-out" });
        }}
      >
        <div class="cluster">
          <span class="field-label" id={`${fid}-label`}>
            {field.decl.label}
          </span>
          <Show when={field.dirty()}><ChangedMark fid={fid} /></Show>
        </div>
        <div class="cluster">
          <button
            type="button"
            class={!chord() && !recording() ? "button button-sm kb-key kb-key-none" : "button button-sm kb-key"}
            data-item={props.buttonMark}
            disabled={off().disabled}
            aria-disabled={off().ariaDisabled}
            aria-pressed={recording()}
            aria-label={name()}
            aria-invalid={problem() ? "true" : undefined}
            aria-describedby={describedBy() || undefined}
            title={title()}
            onClick={() => {
              if (off().ignore) return;
              session.feed({ kind: "press" });
            }}
          >
            {buttonText()}
          </button>
        </div>
        <Show when={props.confirm && asking()}>
          {(a) => (
            <RowConfirm
              binding={props.confirm!.binding}
              confirmLabel={a().yes}
              copy={{ ...(a().parts ? { parts: a().parts } : {}), ...(a().name !== undefined ? { name: a().name } : {}) }}
            />
          )}
        </Show>
        <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
        <span class="field-hint row-hint" id={`${fid}-hint`}>
          <RowLines id={id} copy={props.copy as LinesCopy | undefined} />
        </span>
        <Show when={why()}>{(w) => <span class="field-hint row-why" id={`${fid}-why`} data-item={whyMark(field)}>{w()}</span>}</Show>
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}
