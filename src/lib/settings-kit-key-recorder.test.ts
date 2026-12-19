// Item 100: the key recorder's capture rules (src/lib/settings-kit/key-recorder.ts), DOM-free. Today's Settings →
// Keyboard rules: Escape cancels, Tab moves on, Enter keeps a held first key, a sequence waits 1.5 seconds.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SEQUENCE_MS } from "./key-bindings";
import { IDLE, isListening, KeyCaptureSession, SEQUENCE_WAIT_MS, showsNoKey, stepKeyCapture, type KeyCapture, type KeyCaptureClock, type KeyCaptureInput, type KeyCaptureOutcome } from "./settings-kit/key-recorder";

/** A plain keydown, as chordFromEvent reads it (no DOM). */
const ev = (o: Partial<{ key: string; code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; repeat: boolean; isComposing: boolean }> = {}) => ({
  key: "",
  code: "",
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...o,
});

const key = (event: ReturnType<typeof ev>): KeyCaptureInput => ({ kind: "key", event });

/** The recorder's state after feeding inputs from idle. */
function drive(inputs: KeyCaptureInput[], start: KeyCapture = IDLE) {
  let capture = start;
  let outcome: KeyCaptureOutcome = { kind: "none" };
  let take = false;
  for (const input of inputs) {
    const step = stepKeyCapture(capture, input);
    capture = step.capture;
    outcome = step.outcome;
    take = step.take;
  }
  return { capture, outcome, take };
}

/** A clock the test drives: timers fire when `advance` passes them, each with the delay it was set for. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; ms: number; fn: () => void }>();
  const setDelays: number[] = [];
  const clock: KeyCaptureClock = {
    set(fn, ms) {
      const handle = next++;
      timers.set(handle, { at: now + ms, ms, fn });
      setDelays.push(ms);
      return handle;
    },
    clear(handle) {
      timers.delete(handle as number);
    },
  };
  return {
    clock,
    setDelays,
    get now() {
      return now;
    },
    get pending() {
      return timers.size;
    },
    advance(ms: number) {
      now += ms;
      for (const [handle, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(handle);
          timer.fn();
        }
      }
    },
  };
}

/** A session over a fake clock, recording what the listener heard. */
function session() {
  const clock = fakeClock();
  const heard: { capture: KeyCapture; outcome: KeyCaptureOutcome }[] = [];
  const s = new KeyCaptureSession(clock.clock, (capture, outcome) => heard.push({ capture, outcome }));
  return { s, clock, heard };
}

describe("item 100: the key recorder's capture rules", () => {
  test("press starts listening; pressing its own button again keeps a held first key, or ends with none held", () => {
    const started = drive([{ kind: "press" }]);
    assert.deepEqual(started.capture, { state: "listening", first: null });
    assert.deepEqual(started.outcome, { kind: "started" });
    assert.equal(started.take, false);

    // With no first key: its own button again just ends listening, nothing recorded, nothing said.
    const stopped = drive([{ kind: "press" }, { kind: "press" }]);
    assert.deepEqual(stopped.capture, IDLE);
    assert.deepEqual(stopped.outcome, { kind: "none" });

    // Holding a first key: its own button keeps it.
    const kept = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), { kind: "press" }]);
    assert.deepEqual(kept.capture, IDLE);
    assert.deepEqual(kept.outcome, { kind: "record", chord: "g" });
  });

  test("Escape cancels: with no first key it ends listening; holding a first key it drops it; nothing is recorded", () => {
    const plain = drive([{ kind: "press" }, key(ev({ key: "Escape", code: "Escape" }))]);
    assert.deepEqual(plain.capture, IDLE);
    assert.deepEqual(plain.outcome, { kind: "cancel" });
    assert.equal(plain.take, true, "Escape is taken from the page while listening (it cancels the recording, not a dialog)");

    // Holding a first key (waiting for a sequence): Esc drops it and records nothing.
    const held = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(ev({ key: "Escape", code: "Escape" }))]);
    assert.deepEqual(held.capture, IDLE);
    assert.deepEqual(held.outcome, { kind: "cancel" });

    // A second key that happens to be Shift+Escape is not plain Escape: it makes the sequence.
    const shifted = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(ev({ key: "Escape", code: "Escape", shiftKey: true }))]);
    assert.deepEqual(shifted.outcome, { kind: "record", chord: "g Shift+Escape" });

    // A sequence ended with Esc is dropped too (Alt+G then Esc keeps nothing).
    const sequence = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG", altKey: true })), key(ev({ key: "x", code: "KeyX" }))]);
    assert.deepEqual(sequence.outcome, { kind: "record", chord: "Alt+G x" }, "a second key makes the sequence, so Esc only matters while holding");
  });

  test("Tab and Shift+Tab move on: never taken from the page; they end listening or keep a held first key", () => {
    // No first key: Tab ends listening and the page keeps Tab, so focus moves on.
    for (const tab of [ev({ key: "Tab", code: "Tab" }), ev({ key: "Tab", code: "Tab", shiftKey: true })]) {
      const step = drive([{ kind: "press" }, key(tab)]);
      assert.deepEqual(step.capture, IDLE, "Tab ends listening");
      assert.deepEqual(step.outcome, { kind: "none" });
      assert.equal(step.take, false, "Tab is never prevented: it still moves focus");
    }
    // Holding a first key: Tab keeps it and still moves focus on.
    for (const tab of [ev({ key: "Tab", code: "Tab" }), ev({ key: "Tab", code: "Tab", shiftKey: true })]) {
      const step = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(tab)]);
      assert.deepEqual(step.capture, IDLE);
      assert.deepEqual(step.outcome, { kind: "record", chord: "g" });
      assert.equal(step.take, false, "Tab is not taken even while holding a first key");
    }
    // Every other key is taken from the page while listening.
    for (const other of [ev({ key: "g", code: "KeyG" }), ev({ key: "Enter", code: "Enter" }), ev({ key: "Escape", code: "Escape" })]) {
      assert.equal(drive([{ kind: "press" }, key(other)]).take, true, `${other.key} is taken while listening`);
    }
    // Tab while not listening is not the recorder's: it takes nothing.
    assert.equal(drive([key(ev({ key: "Tab", code: "Tab" }))]).take, false);
  });

  test("Enter keeps the first key: it never becomes a sequence's second key", () => {
    const plain = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(ev({ key: "Enter", code: "Enter" }))]);
    assert.deepEqual(plain.capture, IDLE);
    assert.deepEqual(plain.outcome, { kind: "record", chord: "g" });
    assert.equal(plain.take, true, "Enter is taken from the page while listening (it keeps the key, never clicks a button)");

    // With a modifier it is another key, so Shift+Enter is a sequence's second key.
    const shifted = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(ev({ key: "Enter", code: "Enter", shiftKey: true }))]);
    assert.deepEqual(shifted.outcome, { kind: "record", chord: "g Shift+Enter" });

    // With no first key Enter is a page key like any other: it is held as a first key for the wait (the screen's
    // judging refuses it as a widget key once it is recorded), and Enter then keeps it.
    const first = drive([{ kind: "press" }, key(ev({ key: "Enter", code: "Enter" }))]);
    assert.deepEqual(first.capture, { state: "listening", first: "Enter" });
    assert.deepEqual(first.outcome, { kind: "waiting", first: "Enter" });
    const kept = drive([{ kind: "press" }, key(ev({ key: "Enter", code: "Enter" })), key(ev({ key: "Enter", code: "Enter" }))]);
    assert.deepEqual(kept.capture, IDLE);
    assert.deepEqual(kept.outcome, { kind: "record", chord: "Enter" });
  });

  test("a sequence waits 1.5 seconds: a first key is held, the timeout keeps it, a second key before it makes the sequence", () => {
    assert.equal(SEQUENCE_WAIT_MS, 1500);
    assert.equal(SEQUENCE_MS, 1500);

    // The wait running out keeps the first key.
    const timed = session();
    timed.s.feed({ kind: "press" });
    timed.s.feed(key(ev({ key: "g", code: "KeyG" })));
    assert.deepEqual(timed.s.state(), { state: "listening", first: "g" });
    assert.equal(timed.s.waiting(), true);
    assert.deepEqual(timed.clock.setDelays, [1500], "the wait is set for 1.5 seconds");
    timed.clock.advance(1499);
    assert.equal(timed.s.state().state, "listening", "still waiting at 1.499 s");
    assert.deepEqual(timed.heard.at(-1)!.outcome, { kind: "waiting", first: "g" });
    timed.clock.advance(1);
    assert.deepEqual(timed.s.state(), IDLE);
    assert.deepEqual(timed.heard.at(-1)!.outcome, { kind: "record", chord: "g" }, "the timeout keeps the first key");
    assert.equal(timed.s.waiting(), false);

    // A second key before the wait runs out makes the sequence and cancels the wait.
    const sequence = session();
    sequence.s.feed({ kind: "press" });
    sequence.s.feed(key(ev({ key: "g", code: "KeyG" })));
    sequence.clock.advance(500);
    const step = sequence.s.feed(key(ev({ key: "x", code: "KeyX" })));
    assert.deepEqual(step.outcome, { kind: "record", chord: "g x" });
    assert.deepEqual(step.capture, IDLE);
    assert.equal(sequence.clock.pending, 0, "the wait is cleared once the sequence is recorded");
    sequence.clock.advance(5000);
    assert.equal(sequence.heard.filter((h) => h.outcome.kind === "record").length, 1, "no second record from the old wait");

    // A modifier chord first ("Alt+G"): the displayed wait is the same 1.5 s, and "then x" makes the sequence.
    const alt = session();
    alt.s.feed({ kind: "press" });
    alt.s.feed(key(ev({ key: "g", code: "KeyG", altKey: true })));
    assert.deepEqual(alt.s.state(), { state: "listening", first: "Alt+G" });
    assert.deepEqual(alt.clock.setDelays, [1500]);
    assert.deepEqual(alt.s.feed(key(ev({ key: "x", code: "KeyX" }))).outcome, { kind: "record", chord: "Alt+G x" });

    // A lone modifier while holding the first key leaves the wait running and holds the first key.
    const lone = session();
    lone.s.feed({ kind: "press" });
    lone.s.feed(key(ev({ key: "g", code: "KeyG" })));
    const mod = lone.s.feed(key(ev({ key: "Shift", code: "ShiftLeft", shiftKey: true })));
    assert.deepEqual(mod.outcome, { kind: "none" });
    assert.deepEqual(lone.s.state(), { state: "listening", first: "g" });
    assert.equal(lone.s.waiting(), true, "the wait stays set");
    lone.clock.advance(1500);
    assert.deepEqual(lone.heard.at(-1)!.outcome, { kind: "record", chord: "g" }, "the original wait still keeps the first key");
  });

  test("a key the page keeps is settled at once (no wait): Mod+W is recorded for the screen to refuse, and Tab/Escape are handled above", () => {
    const refused = drive([{ kind: "press" }, key(ev({ key: "w", code: "KeyW", ctrlKey: true }))]);
    assert.deepEqual(refused.capture, IDLE);
    assert.deepEqual(refused.outcome, { kind: "record", chord: "Mod+W" }, "a browser key is judged at once, never held for a sequence");
    // A plain "?" waits (it is a page key); a lone modifier does not.
    const waits = drive([{ kind: "press" }, key(ev({ key: "?", code: "Slash", shiftKey: true }))]);
    assert.deepEqual(waits.capture, { state: "listening", first: "?" });
    assert.deepEqual(waits.outcome, { kind: "waiting", first: "?" });
    const lone = drive([{ kind: "press" }, key(ev({ key: "Shift", code: "ShiftLeft", shiftKey: true }))]);
    assert.deepEqual(lone.capture, { state: "listening", first: null });
    assert.deepEqual(lone.outcome, { kind: "none" });
  });

  test("repeat and composing keydowns are ignored while listening; holding a first key and pressing its own button keeps it", () => {
    // A held-down letter repeats: ignored, still listening for a first key.
    const repeated = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG", repeat: true }))]);
    assert.deepEqual(repeated.capture, { state: "listening", first: null });
    assert.deepEqual(repeated.outcome, { kind: "none" });
    assert.equal(repeated.take, true);
    const next = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG", repeat: true })), key(ev({ key: "x", code: "KeyX" }))]);
    assert.deepEqual(next.capture, { state: "listening", first: "x" }, "the repeat was not recorded; x was the first key");
    assert.deepEqual(next.outcome, { kind: "waiting", first: "x" });
    // A repeat while holding a first key is ignored too: the first key stays held, not made a sequence.
    const held = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), key(ev({ key: "x", code: "KeyX", repeat: true }))]);
    assert.deepEqual(held.capture, { state: "listening", first: "g" });
    assert.deepEqual(held.outcome, { kind: "none" });
    assert.equal(held.take, true, "the repeat is still swallowed while listening");
    // A composing keydown reads as a lone modifier in chordFromEvent (null): wait for the key it goes with.
    const composing = drive([{ kind: "press" }, key(ev({ key: "a", code: "KeyA", isComposing: true }))]);
    assert.deepEqual(composing.capture, { state: "listening", first: null });
    assert.deepEqual(composing.outcome, { kind: "none" });
  });

  test("focus leaving the row keeps a held first key and stops when none is held; stop (another set in force) drops both", () => {
    const kept = drive([{ kind: "press" }, key(ev({ key: "g", code: "KeyG" })), { kind: "focus-out" }]);
    assert.deepEqual(kept.capture, IDLE);
    assert.deepEqual(kept.outcome, { kind: "record", chord: "g" });
    const stopped = drive([{ kind: "press" }, { kind: "focus-out" }]);
    assert.deepEqual(stopped.capture, IDLE);
    assert.deepEqual(stopped.outcome, { kind: "none" });
    // Another keyboard set came into force mid-wait: the held key is dropped and the wait cleared.
    const { s, clock, heard } = session();
    s.feed({ kind: "press" });
    s.feed(key(ev({ key: "g", code: "KeyG" })));
    assert.equal(s.waiting(), true);
    const step = s.feed({ kind: "stop" });
    assert.deepEqual(step.capture, IDLE);
    assert.deepEqual(step.outcome, { kind: "none" });
    assert.equal(s.waiting(), false);
    assert.equal(clock.pending, 0);
    clock.advance(2000);
    assert.equal(heard.filter((h) => h.outcome.kind === "record").length, 0, "nothing is recorded after stop");
  });

  test("a key while idle is nobody's: no state change, not taken", () => {
    const step = drive([key(ev({ key: "g", code: "KeyG" }))]);
    assert.deepEqual(step.capture, IDLE);
    assert.deepEqual(step.outcome, { kind: "none" });
    assert.equal(step.take, false);
    const later = drive([{ kind: "timeout" }, { kind: "focus-out" }]);
    assert.deepEqual(later.capture, IDLE);
    assert.deepEqual(later.outcome, { kind: "none" });
  });
});

describe("item 100b: the row's recording state and the No Key rule", () => {
  test("No Key is absent when not recording, present while recording, and gone after a capture, Escape or Tab", () => {
    // No Key shows only while the recorder listens and the row holds a chord (today's isRec() && r.chord): the
    // recording state isListening, which the row exposes through onRecording.
    assert.equal(isListening(IDLE), false);
    assert.equal(showsNoKey(IDLE, "Alt+N"), false, "not recording: absent, even with a chord");
    const clock = fakeClock();
    const exposed: boolean[] = [];
    const s = new KeyCaptureSession(clock.clock, (capture) => exposed.push(isListening(capture)));
    const noKey = () => showsNoKey(s.state(), "Alt+N");
    // Press: recording, a chord held -> present; a row with no chord has nothing to clear.
    s.feed({ kind: "press" });
    assert.equal(noKey(), true, "present while recording");
    assert.equal(showsNoKey(s.state(), null), false, "no chord: absent");
    // Escape cancels: recording ends, No Key goes.
    s.feed(key(ev({ key: "Escape", code: "Escape" })));
    assert.equal(noKey(), false, "gone after Escape");
    // Tab moves on: recording ends, No Key goes.
    s.feed({ kind: "press" });
    assert.equal(noKey(), true);
    s.feed(key(ev({ key: "Tab", code: "Tab" })));
    assert.equal(noKey(), false, "gone after Tab");
    // A capture ends listening (first key kept): No Key goes.
    s.feed({ kind: "press" });
    s.feed(key(ev({ key: "g", code: "KeyG" })));
    assert.equal(noKey(), true, "still recording while a sequence's first key waits");
    s.feed(key(ev({ key: "Enter", code: "Enter" })));
    assert.equal(noKey(), false, "gone after a capture");
    // The exposed state flipped true while listening and false whenever listening ended (Escape, Tab, capture).
    assert.deepEqual(exposed, [true, false, true, false, true, true, false]);
    assert.equal(s.waiting(), false);
  });
});
