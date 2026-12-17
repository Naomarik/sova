import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyWords, groupOutsideNote, hiddenLine, offersAll, outsideLine, spokenCount, tabAfter, type TopFacts } from "./list-top-words";

const facts = (x: Partial<TopFacts> = {}): TopFacts => ({ hides: true, hidden: { open: 0, archived: 0 }, archivedUnread: false, searching: false, outside: 0, ...x });

test("over every state: a line stands exactly when the filter hides or might, with every number known and none guessed", () => {
  for (const hides of [true, false])
    for (const open of [0, 1, 36])
      for (const archived of [0, 7, 30])
        for (const archivedUnread of [true, false])
          for (const searching of [true, false])
            for (const outside of searching ? [0, 1, 3] : [0]) {
              const f = facts({ hides, hidden: { open, archived }, archivedUnread, searching, outside });
              const line = hiddenLine(f);
              assert.equal(line !== null, hides, JSON.stringify(f));
              assert.equal(offersAll(f), hides && (!searching || outside > 0));
              const known = searching ? (outside === 0 && archivedUnread ? [] : [outside]) : [open, archived].filter((n) => n > 0);
              assert.deepEqual((line?.match(/\d+/g) ?? []).map(Number), hides ? known : [], `${line} ${JSON.stringify(f)}`);
            }
});

test("the line's words", () => {
  assert.equal(hiddenLine(facts({ hidden: { open: 1, archived: 0 } })), "1 hidden by this filter");
  assert.equal(hiddenLine(facts({ hidden: { open: 36, archived: 30 } })), "36 hidden, and 30 archived");
  assert.equal(hiddenLine(facts({ hidden: { open: 0, archived: 30 } })), "30 archived hidden by this filter");
  assert.equal(hiddenLine(facts({ archivedUnread: true })), "This filter applies to archived sessions too");
  assert.equal(hiddenLine(facts({ hidden: { open: 36, archived: 0 }, searching: true, outside: 1 })), "1 match outside this filter");
  assert.equal(hiddenLine(facts({ hidden: { open: 36, archived: 0 }, searching: true })), "0 matches outside this filter");
});

test("the spoken count says what is listed and the line's words, once", () => {
  assert.equal(spokenCount(12, facts({ hidden: { open: 36, archived: 0 } })), "12 sessions. 36 hidden by this filter.");
  assert.equal(spokenCount(1, facts({ hidden: { open: 36, archived: 0 }, searching: true, outside: 3 })), "1 match. 3 matches outside this filter.");
  assert.equal(spokenCount(1, facts({ hides: false })), "1 session.");
});

test("Needs you: how many are left out, at least that many when the digest was cut", () => {
  assert.equal(outsideLine(0, 3), null);
  assert.equal(outsideLine(5, 1), "5 more outside this filter");
  assert.equal(outsideLine(5, 0), "5 outside this filter");
  assert.equal(outsideLine(30, 0, true), "At least 30 outside this filter");
  assert.equal(outsideLine(0, 0, true), "More may be outside this filter");
});

test("an empty list: no search, matches outside, no match anywhere", () => {
  assert.deepEqual(emptyWords("", 48, facts()), { title: "0 of 48 sessions match this filter.", action: null });
  assert.deepEqual(emptyWords("invoice", 48, facts({ outside: 3 })), { title: "0 matches for “invoice” in this filter.", body: "3 matches outside it.", action: "show-all" });
  for (const f of [facts(), facts({ hides: false, outside: 3 })])
    assert.deepEqual(emptyWords("invoice", 48, f), { title: "0 of 48 match “invoice”.", body: "We search titles, folders, models, and tags.", action: "clear-search" });
});

test("one and many", () => {
  assert.deepEqual([groupOutsideNote(1, 0), groupOutsideNote(4, 0), groupOutsideNote(4, 2)], ["1 session outside this filter.", "4 sessions outside this filter.", "4 more outside this filter."]);
});

test("arrow keys on a tab strip: round the ends, past a tab that can't be chosen, and nowhere when it is the only one", () => {
  const u = [true, false, true, true];
  assert.deepEqual(["ArrowRight", "ArrowLeft", "Home", "End", "a"].map((k) => tabAfter(k, 0, u)), [2, 3, null, 3, null]);
  assert.equal(tabAfter("ArrowRight", 3, u), 0);
  assert.equal(tabAfter("ArrowLeft", 2, u), 0);
  assert.equal(tabAfter("ArrowRight", 0, [true, false]), null);
});
