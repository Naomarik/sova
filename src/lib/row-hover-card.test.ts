// Run: pnpm test src/lib/row-hover-card.test.ts
// Session details on hover (Settings → General): the switch starts off and only a stored "true" turns it on; where
// the card sits (beside the list, kept inside the window; a strip in a folded window, away from the row); and when it
// opens and closes (lib/row-card-control), on a fake clock.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseRowHoverCard } from "./row-hover-card";
import { CARD_GAP, placeRowCard } from "./row-card-place";
import { CARD_GRACE_MS, CARD_REST_MS, createRowCardControl, type CardClock } from "./row-card-control";

describe("the switch", () => {
  test("off unless this browser stored exactly \"true\"", () => {
    for (const stored of [null, "", "false", "1", "on", "TRUE", " true", "yes"]) assert.equal(parseRowHoverCard(stored), false, String(stored));
    assert.equal(parseRowHoverCard("true"), true);
  });
});

describe("where the card sits", () => {
  const view = { width: 1280, height: 800 };
  const card = { width: 320, height: 200 };
  test("beside the list, centred on the row, and whole inside the window at the top and bottom", () => {
    assert.deepEqual(placeRowCard({ top: 300, bottom: 360 }, 340, card, view, false), { kind: "beside", left: 340 + CARD_GAP, top: 230 });
    assert.deepEqual(placeRowCard({ top: 0, bottom: 40 }, 340, card, view, false), { kind: "beside", left: 348, top: CARD_GAP });
    assert.deepEqual(placeRowCard({ top: 760, bottom: 800 }, 340, card, view, false), { kind: "beside", left: 348, top: 800 - CARD_GAP - 200 });
    // A list as wide as the window leaves the card at its right edge, still whole.
    assert.equal((placeRowCard({ top: 300, bottom: 360 }, 1200, card, view, false) as { left: number }).left, 1280 - CARD_GAP - 320);
    // A card taller than the window starts at the top gap.
    assert.equal((placeRowCard({ top: 300, bottom: 360 }, 340, { width: 320, height: 900 }, view, false) as { top: number }).top, CARD_GAP);
  });
  test("folded: a strip on the edge away from the row", () => {
    const phone = { width: 400, height: 800 };
    assert.deepEqual(placeRowCard({ top: 100, bottom: 160 }, 400, card, phone, true), { kind: "strip", edge: "bottom" });
    assert.deepEqual(placeRowCard({ top: 600, bottom: 660 }, 400, card, phone, true), { kind: "strip", edge: "top" });
  });
});

/** A fake clock: `advance` runs what falls due, in order. */
function fakeClock() {
  let t = 0;
  let next = 1;
  const due = new Map<number, { at: number; fn: () => void }>();
  const clock: CardClock = {
    now: () => t,
    set: (fn, ms) => {
      const id = next++;
      due.set(id, { at: t + ms, fn });
      return id;
    },
    clear: (h) => void due.delete(h as number),
  };
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const first = [...due.entries()].filter(([, d]) => d.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!first) break;
      due.delete(first[0]);
      t = first[1].at;
      first[1].fn();
    }
    t = end;
  };
  return { clock, advance };
}

function setup() {
  const { clock, advance } = fakeClock();
  const shown: (string | null)[] = [];
  const ctl = createRowCardControl<string>((r) => shown.push(r), clock);
  return { ctl, advance, shown };
}

describe("when it opens", () => {
  test("after the pointer or focus rests on a row, not before", () => {
    const { ctl, advance } = setup();
    ctl.enter("a");
    advance(CARD_REST_MS - 1);
    assert.equal(ctl.open(), null);
    advance(1);
    assert.equal(ctl.open(), "a");
  });

  test("Tabbing through 5 rows within 300 ms shows no card; the row it stops on opens after its rest", () => {
    const { ctl, advance, shown } = setup();
    for (const r of ["a", "b", "c", "d", "e"]) {
      ctl.enter(r);
      advance(60);
      ctl.leave(r, false);
    }
    ctl.enter("f");
    advance(CARD_REST_MS - 1);
    assert.deepEqual(shown, []);
    advance(1);
    assert.deepEqual(shown, ["f"]);
  });

  test("once open, another row swaps it at once, straight or within the grace after leaving", () => {
    const { ctl, advance } = setup();
    ctl.enter("a");
    advance(CARD_REST_MS);
    ctl.enter("b");
    assert.equal(ctl.open(), "b");
    ctl.leave("b", true);
    assert.equal(ctl.open(), null);
    advance(CARD_GRACE_MS - 1);
    ctl.enter("c");
    assert.equal(ctl.open(), "c");
    ctl.leave("c", true);
    advance(CARD_GRACE_MS);
    ctl.enter("d");
    assert.equal(ctl.open(), null, "past the grace, the next row rests again");
  });

  test("a pointer that leaves before the rest cancels it", () => {
    const { ctl, advance, shown } = setup();
    ctl.enter("a");
    advance(200);
    ctl.leave("a", true);
    advance(CARD_REST_MS * 2);
    assert.deepEqual(shown, []);
  });
});

describe("when it closes", () => {
  test("every other close keeps no grace: the next row rests again", () => {
    const { ctl, advance } = setup();
    ctl.enter("a");
    advance(CARD_REST_MS);
    ctl.close();
    assert.equal(ctl.open(), null);
    ctl.enter("b");
    assert.equal(ctl.open(), null);
    advance(CARD_REST_MS);
    assert.equal(ctl.open(), "b");
  });

  test("a press closes it and keeps it away until the pointer leaves that row and comes back", () => {
    const { ctl, advance } = setup();
    ctl.enter("a");
    advance(CARD_REST_MS);
    ctl.press("a");
    assert.equal(ctl.open(), null);
    ctl.enter("a");
    advance(CARD_REST_MS * 2);
    assert.equal(ctl.open(), null, "still on the pressed row");
    ctl.leave("a", false);
    ctl.enter("a");
    advance(CARD_REST_MS);
    assert.equal(ctl.open(), null, "a focus leaving is not the pointer leaving");
    ctl.leave("a", true);
    ctl.enter("a");
    assert.equal(ctl.open(), null, "a press leaves no grace");
    advance(CARD_REST_MS);
    assert.equal(ctl.open(), "a");
  });

  test("a press during the rest cancels it", () => {
    const { ctl, advance, shown } = setup();
    ctl.enter("a");
    advance(100);
    ctl.press("a");
    advance(CARD_REST_MS * 2);
    assert.deepEqual(shown, []);
  });
});
