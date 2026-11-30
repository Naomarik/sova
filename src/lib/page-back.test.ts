// The page-back hub (lib/page-back): which events count as the reader coming back, that none
// counts while the page is hidden, how long the reader was away, and that it binds and unbinds once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPageBack, type PageBack } from "./page-back";

class FakeTarget {
  listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }
  fire(type: string) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
  }
  get bound() {
    return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
  }
}
class FakeDocument extends FakeTarget {
  hidden = false;
}

const setup = (startHidden = false) => {
  const win = new FakeTarget();
  const doc = new FakeDocument();
  doc.hidden = startHidden;
  let t = 1_000_000;
  const hub = createPageBack({ window: win as unknown as EventTarget, document: doc as unknown as FakeDocument & EventTarget, now: () => t });
  const seen: PageBack[] = [];
  const stop = hub.subscribe((b) => seen.push(b));
  const hide = () => {
    doc.hidden = true;
    doc.fire("visibilitychange");
  };
  const show = () => {
    doc.hidden = false;
    doc.fire("visibilitychange");
  };
  return { win, doc, hub, seen, stop, hide, show, advance: (ms: number) => void (t += ms) };
};

const WINDOW_EVENTS = [
  ["focus", "focus"],
  ["online", "online"],
  ["pageshow", "pageshow"],
] as const;

test("each way back counts once while the page is shown, and none while it is hidden", () => {
  const p = setup();
  for (const [type, event] of WINDOW_EVENTS) {
    p.seen.length = 0;
    p.win.fire(type);
    assert.deepEqual(p.seen, [{ event, awayMs: 0 }], `${type} while shown`);
    p.hide();
    p.win.fire(type);
    assert.deepEqual(p.seen, [{ event, awayMs: 0 }], `${type} while hidden: nothing, nor does going hidden`);
    p.show();
    assert.equal(p.seen.length, 2, "shown again is a return of its own");
    assert.equal(p.seen[1]!.event, "visible");
  }
});

test("away: from the moment the page went hidden to the first return after it; the next return was never away", () => {
  for (const away of [0, 1, 4 * 60_000, 5 * 60_000, 10 * 60_000]) {
    const p = setup();
    p.hide();
    p.advance(away);
    p.win.fire("focus"); // still hidden: ignored, and the hidden time keeps counting
    p.advance(7);
    p.hide(); // hidden twice in a row: the first time stands
    p.show();
    p.win.fire("focus");
    assert.deepEqual(p.seen, [
      { event: "visible", awayMs: away + 7 },
      { event: "focus", awayMs: 0 },
    ]);
  }
});

test("a page hidden when the hub binds counts its time away from then", () => {
  const p = setup(true);
  p.advance(300_000);
  p.show();
  assert.deepEqual(p.seen, [{ event: "visible", awayMs: 300_000 }]);
});

test("binds once for every subscriber, unbinds with the last, and a subscriber that let go hears nothing", () => {
  const p = setup();
  const four = p.win.bound + p.doc.bound;
  assert.equal(four, 4, "visibilitychange, focus, online, pageshow");
  const other: PageBack[] = [];
  const stopOther = p.hub.subscribe((b) => other.push(b));
  assert.equal(p.win.bound + p.doc.bound, four, "a second subscriber binds nothing more");
  p.stop();
  p.win.fire("online");
  assert.equal(p.seen.length, 0);
  assert.equal(other.length, 1);
  stopOther();
  assert.equal(p.win.bound + p.doc.bound, 0, "nothing left bound");
  stopOther(); // twice is harmless
});

test("no window and no document: subscribing works and nothing ever fires", () => {
  const hub = createPageBack({ window: null, document: null });
  const stop = hub.subscribe(() => assert.fail("never"));
  stop();
});
