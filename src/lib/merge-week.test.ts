import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { type MergeDigest, REPEAT_CAUSES, WAIT_KINDS } from "../../shared/merge-digest";
import { causeWords, weekFigures } from "./merge-week";

/** The week's words (§design.copy-deck/merge-queue, "The week"), from a counted summary. */

const H = 3_600_000;
const wait = (landings: number, typicalMs: number | null, longest?: { branch: string; ms: number }) => ({ landings, totalMs: typicalMs ?? 0, typicalMs, ...(longest ? { longest: { ...longest, entry: "mq_1" } } : {}) });
/** Only the parts the week reads. */
const digest = (o: { landed: number; repeat: number; waiting?: number; typical: number | null; youMs: number; eventsFrom?: string }): MergeDigest =>
  ({
    since: "2026-12-02T00:00:00.000Z",
    until: "2026-12-09T00:00:00.000Z",
    ...(o.eventsFrom ? { eventsFrom: o.eventsFrom } : {}),
    landed: { branches: o.landed, landings: o.landed, releases: 0, list: { items: [], more: 0 } },
    repeatLands: { branches: o.repeat, waiting: o.waiting ?? 0, extra: o.repeat, byCause: { decision: o.repeat, removed: 0, "sent-back": 0, other: 0 }, list: { items: [], more: 0 } },
    landTime: {
      count: o.landed,
      typicalMs: o.typical,
      ...(o.typical !== null ? { longest: { branch: "feat/slow", entry: "mq_1", ms: 3 * H } } : {}),
      byWait: { ...Object.fromEntries(WAIT_KINDS.map((k) => [k, wait(0, null)])), line: wait(2, 4 * 60_000, { branch: "feat/a", ms: 2 * H }), you: wait(1, 25 * 60_000) },
    },
    waitedOnYou: { totalMs: o.youMs, decisions: 1, list: { items: [], more: 0 } },
  }) as unknown as MergeDigest;

describe("the week's words", () => {
  test("each figure as the copy deck has it; the waits only where a landing had them", () => {
    const f = weekFigures(digest({ landed: 9, repeat: 2, typical: 22 * 60_000, youMs: 5 * H }));
    assert.deepEqual([f.heading, f.empty, f.landed, f.repeat, f.landTime, f.waited], ["Last 7 days", null, "9 branches landed", "2 needed more than one Land", "Land to landed: typically 22 min, longest 3 h (feat/slow)", "Cards waited on you 5 h"]);
    assert.deepEqual(f.waits, [
      { kind: "line", line: "In line · typically 4 min, longest 2 h (feat/a)" },
      { kind: "you", line: "You · typically 25 min" },
    ]);
  });

  test("repeat Lands still waiting at the week's end are said beside the count", () => {
    assert.equal(weekFigures(digest({ landed: 3, repeat: 2, waiting: 1, typical: 60_000, youMs: 0 })).repeat, "2 needed more than one Land (1 still waiting)");
  });

  test("nothing landed says so; records that start inside the week say from when", () => {
    assert.equal(weekFigures(digest({ landed: 0, repeat: 0, typical: null, youMs: 0 })).empty, "Nothing landed in the last 7 days.");
    assert.equal(weekFigures(digest({ landed: 1, repeat: 0, typical: 60_000, youMs: 0, eventsFrom: "2026-12-05T10:00:00.000Z" })).heading, "Since Dec 5");
  });

  test("every cause has its words, with what came before it when known", () => {
    for (const c of REPEAT_CAUSES) assert.ok(causeWords(c, undefined, true).length > 0, c);
    assert.equal(causeWords("decision", "drafts-changed", true), "a decision you answered Land (spec drafts changed)");
    assert.equal(causeWords("removed", "conflict", true), "removed after a conflict, then landed again");
    assert.equal(causeWords("removed", undefined, false), "removed, then Land again");
    assert.equal(causeWords("sent-back", "checks", true), "sent back (a failing check)");
  });
});
