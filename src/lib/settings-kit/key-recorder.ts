/**
 * Settings kit (item 100): the key recorder's capture rules, DOM-free (no window, no document, no Solid), so the unit
 * tests drive every rule and the row (src/components/form/key-recorder.tsx) only feeds it events.
 *
 * These are Settings → Keyboard's rules today (src/components/KeyboardSettings.tsx `onKey`, `startRecording`,
 * `settle`, `finish`; the held-first-key rules live in src/lib/keyboard-edits.ts `pendingKey` and
 * `waitsForSecondKey`): the row's button starts listening; Escape cancels (nothing changes); Tab and Shift+Tab move
 * on (so they are never taken from the page: the listener only swallows other keys) and keep a held first key; a
 * plain Enter keeps a held first key (so Enter is never a sequence's second key); any other key that a page can have
 * is held as the first key of a sequence and waits SEQUENCE_MS (1.5 s, key-bindings SEQUENCE_MS) for a second key —
 * the wait running out, focus leaving the row, or pressing the row's button again keeps it. A chord the page keeps
 * (unavailableReason) is settled at once for the screen to judge and refuse. A lone modifier waits for the key it
 * goes with; a repeated keydown (other than Tab) and a composing keydown are ignored.
 *
 * The row records a chord through its part binding (`field.pick`): an outcome is the row's to carry out — `record`
 * the captured chord, announce the prompt while it waits, or say nothing changed.
 */
import { chordFromEvent, SEQUENCE_MS, type StepEvent } from "../key-bindings";
import { pendingKey, waitsForSecondKey } from "../keyboard-edits";

/** How long a held first key waits for its second key: 1.5 seconds (key-bindings SEQUENCE_MS). */
export const SEQUENCE_WAIT_MS = SEQUENCE_MS;

/** What a keydown carries that the capture rules read (a plain object: KeyboardEvent fits it). */
export type KeyCaptureEvent = StepEvent & { repeat?: boolean; isComposing?: boolean };

/** The recorder's state: idle, or listening for a key; `first` is a held first key of a sequence, or null. */
export type KeyCapture = { state: "idle" } | { state: "listening"; first: string | null };

/** The recorder idle. */
export const IDLE: KeyCapture = { state: "idle" };

/** What the person (or a timer) did to the recorder. */
export type KeyCaptureInput =
  /** The row's button was pressed: starts listening; pressed again, keeps a held first key or ends listening. */
  | { kind: "press" }
  /** A keydown while listening. */
  | { kind: "key"; event: KeyCaptureEvent }
  /** A held first key's 1.5 s wait ran out. */
  | { kind: "timeout" }
  /** Focus left the row. */
  | { kind: "focus-out" }
  /** The recorder was stopped from outside (another keyboard set came into force, the row went away). */
  | { kind: "stop" };

/** What the row does about an input. */
export type KeyCaptureOutcome =
  | { kind: "none" }
  /** Listening just started: announce the prompt ("Press the new key for New session. Esc cancels."). */
  | { kind: "started" }
  /** A first key is held; a second key (or the wait running out) makes a sequence or keeps it. Start a wait. */
  | { kind: "waiting"; first: string }
  /** The captured chord: record it through the row's part binding. */
  | { kind: "record"; chord: string }
  /** Escape dropped a held first key, or ended listening: announce "Nothing changed." and record nothing. */
  | { kind: "cancel" };

/** The state and effect of one input, and whether the DOM handler takes the key from the page. */
export interface KeyCaptureStep {
  capture: KeyCapture;
  outcome: KeyCaptureOutcome;
  /**
   * Whether the keydown listener takes the key from the page (`preventDefault` + `stopImmediatePropagation`): every
   * key while listening except Tab and Shift+Tab, which still move focus (and end the recording, keeping a held
   * first key). Never for anything but a key.
   */
  take: boolean;
}

const stepOf = (capture: KeyCapture, outcome: KeyCaptureOutcome, take = false): KeyCaptureStep => ({ capture, outcome, take });

/** Whether the recorder is listening now: the row's recording state, what a screen's "No Key" and Reset read. */
export const isListening = (capture: KeyCapture): boolean => capture.state === "listening";

/**
 * Whether a screen's "No Key" control shows: while the recorder listens and the row holds a chord (today's Keyboard:
 * isRec() && r.chord). Not recording: absent, even with a chord; gone once a capture, Escape or Tab ends listening.
 */
export const showsNoKey = (capture: KeyCapture, chord: string | null): boolean => isListening(capture) && chord !== null;
const listening = (first: string | null): KeyCapture => ({ state: "listening", first });
const NONE: KeyCaptureOutcome = { kind: "none" };

/**
 * One input, from `capture`, to the next state and the row's outcome. Pure: the module holds no state; the session
 * below keeps it and runs the wait.
 */
export function stepKeyCapture(capture: KeyCapture, input: KeyCaptureInput): KeyCaptureStep {
  switch (input.kind) {
    case "press": {
      if (capture.state !== "listening") return stepOf(listening(null), { kind: "started" });
      // Its own button again: a held first key is kept, as anything but Esc keeps it; with none, listening ends.
      if (capture.first !== null) return stepOf(IDLE, { kind: "record", chord: capture.first });
      return stepOf(IDLE, NONE);
    }
    case "key": {
      if (capture.state !== "listening") return stepOf(capture, NONE);
      const step = chordFromEvent(input.event);
      const tab = step === "Tab" || step === "Shift+Tab";
      // Tab still moves focus; everything else is the key being recorded and nothing else on the page sees it.
      const take = !tab;
      if (input.event.repeat && !tab) return stepOf(capture, NONE, take);
      if (capture.first !== null) {
        const next = pendingKey(capture.first, { kind: "key", step });
        if (next.act === "wait") return stepOf(capture, NONE, take);
        if (next.act === "cancel") return stepOf(IDLE, { kind: "cancel" }, take);
        return stepOf(IDLE, { kind: "record", chord: next.chord }, take);
      }
      if (tab) return stepOf(IDLE, NONE, take);
      if (step === "Escape") return stepOf(IDLE, { kind: "cancel" }, take);
      if (step === null) return stepOf(capture, NONE, take); // a lone modifier: wait for the key it goes with
      if (waitsForSecondKey(step)) return stepOf(listening(step), { kind: "waiting", first: step }, take);
      return stepOf(IDLE, { kind: "record", chord: step }, take);
    }
    case "timeout": {
      if (capture.state === "listening" && capture.first !== null) return stepOf(IDLE, { kind: "record", chord: capture.first });
      return stepOf(capture, NONE);
    }
    case "focus-out": {
      if (capture.state !== "listening") return stepOf(capture, NONE);
      // Focus left the row: a held first key is kept, not dropped.
      if (capture.first !== null) return stepOf(IDLE, { kind: "record", chord: capture.first });
      return stepOf(IDLE, NONE);
    }
    case "stop":
      return stepOf(IDLE, NONE);
  }
}

/** The timers the session uses; injectable so the unit tests drive the 1.5 s wait without waiting. */
export interface KeyCaptureClock {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** The browser's timers. */
export const keyCaptureClock: KeyCaptureClock = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Told the new state and outcome after every input (the row sets its signal and announces / records). */
export type KeyCaptureListener = (capture: KeyCapture, outcome: KeyCaptureOutcome) => void;

/**
 * The recorder over time: holds the state and starts (or clears) the 1.5 s wait a held first key gets. The wait
 * running out feeds `timeout`, which keeps the first key. The same session is driven by the row's button, its
 * window keydown listener and its focus-out handler.
 */
export class KeyCaptureSession {
  private capture: KeyCapture = IDLE;
  private timer: unknown = null;
  private readonly clock: KeyCaptureClock;
  private readonly listener: KeyCaptureListener;

  constructor(clock: KeyCaptureClock, listener: KeyCaptureListener) {
    this.clock = clock;
    this.listener = listener;
  }

  /** The state now. */
  state(): KeyCapture {
    return this.capture;
  }

  /** Whether a held first key is waiting on its 1.5 s timer. */
  waiting(): boolean {
    return this.timer !== null;
  }

  /** One input: updates the state, starts or clears the wait, tells the listener, answers the step. */
  feed(input: KeyCaptureInput): KeyCaptureStep {
    const step = stepKeyCapture(this.capture, input);
    this.capture = step.capture;
    if (step.outcome.kind === "waiting") {
      this.clearTimer();
      this.timer = this.clock.set(() => this.feed({ kind: "timeout" }), SEQUENCE_WAIT_MS);
    } else if (step.outcome.kind !== "none" || step.capture.state === "idle") {
      this.clearTimer();
    }
    this.listener(step.capture, step.outcome);
    return step;
  }

  /** Forget the wait (unmount). */
  dispose(): void {
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.clock.clear(this.timer);
    this.timer = null;
  }
}
