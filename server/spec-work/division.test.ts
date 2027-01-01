// How a review is divided: the same draft the same way each time, by the links between its promises, each in one place.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crossing, divide, type DivisionPromise, GROUP_PROMISES, GROUP_WEIGHT, linksOf, planVersion, propose, settle, weightOf } from "./division";

/** Ten drafts that landed, as sizes and links alone: of each promise [its words, those changed, what it depends on, the files it lists]. */
const landed = JSON.parse(readFileSync(new URL("./division.fixture.json", import.meta.url), "utf8")) as { promises: [number, number, number[], number[]][]; listers: number[] }[];
const promisesOf = (d: (typeof landed)[number]): DivisionPromise[] => d.promises.map(([words, changed, requires, code], i) => ({ id: `p${i}`, words, changed, requires: requires.map((r) => `p${r}`), code: code.map(String) }));
const plain = (id: string, more: Partial<DivisionPromise> = {}): DivisionPromise => ({ id, words: 100, changed: 10, requires: [], code: [], ...more });
const alone = () => 1;

test("ten landed drafts: how many groups each gets and how many of its links cross them; nothing lost, nothing twice, within the sizes", () => {
  const got = landed.map((d) => {
    const promises = promisesOf(d), groups = propose(promises, (f) => d.listers[Number(f)]!), links = linksOf(promises), weight = new Map(promises.map((p) => [p.id, weightOf(p)]));
    assert.deepEqual(groups.flatMap((g) => g.promises).sort(), promises.map((p) => p.id).sort());
    for (const g of groups) {
      assert.equal(g.weight, g.promises.reduce((n, id) => n + weight.get(id)!, 0));
      assert.ok(g.promises.length <= GROUP_PROMISES && (g.weight <= GROUP_WEIGHT || g.promises.length === 1), JSON.stringify(g));
    }
    assert.deepEqual(propose(promises, (f) => d.listers[Number(f)]!), groups, "the same each time");
    return [promises.length, groups.length, `${crossing(links, groups).length}/${links.length}`];
  });
  assert.deepEqual(got, [[6, 1, "0/2"], [6, 1, "0/5"], [13, 2, "1/5"], [16, 2, "1/11"], [20, 5, "9/21"], [28, 3, "15/48"], [43, 9, "27/57"], [66, 10, "40/97"], [106, 13, "100/232"], [148, 18, "49/167"]]);
});

test("a dependency binds more than a shared file, and one everybody lists binds hardly at all", () => {
  const max = { promises: 2, weight: 1e9 };
  const by = (list: DivisionPromise[], listers: (f: string) => number = alone) => propose(list, listers, max).map((g) => g.promises.join("+"));
  assert.deepEqual(by([plain("a", { requires: ["c"], code: ["x"] }), plain("b", { code: ["x"] }), plain("c")]), ["a+c", "b"]);
  assert.deepEqual(by([plain("a", { code: ["all", "own"] }), plain("b", { code: ["all"] }), plain("c", { code: ["own"] })], (f) => (f === "all" ? 500 : 2)), ["a+c", "b"]);
});

test("six small promises are one reviewer's work, also where four of them share a file; a small one left over goes where there is room", () => {
  const six = ["a", "b", "c", "d", "e", "f"].map((id, i) => plain(id, i < 4 ? { code: ["shared"] } : {}));
  assert.deepEqual(propose(six, () => 4).map((g) => g.promises.length), [6]);
  const full = Array.from({ length: 10 }, (_, i) => plain(`p${i}`, { code: ["shared"] }));
  assert.deepEqual(propose([...full, plain("x")], () => 10).map((g) => g.promises.length), [10, 1], "never beyond the sizes");
});

test("a heading with no words of its own takes no promise's place, however many there are; it has one place all the same", () => {
  const ten = Array.from({ length: 10 }, (_, i) => plain(`p${i}`, i % 3 ? { code: [`f${i % 3}`] } : {})), heads = Array.from({ length: 12 }, (_, i) => plain(`h${i}`, { words: 8, changed: 8, bare: true }));
  const got = propose([...heads, ...ten], () => 4);
  assert.deepEqual([got.length, got[0]!.promises.length], [1, 22]);
  assert.equal(propose([...heads, ...ten, plain("x")], () => 4).length, 2, "an eleventh promise is one too many, as before");
  assert.equal(propose(heads, () => 1).length, 1, "headings alone");
  const settled = divide("/r", of(ten), []), more = divide("/r", of([...ten, ...heads]), ["g1"], settled);
  assert.deepEqual([settled.groups.length, more.groups.map((g) => g.promises.length)], [1, [22]], "also where they come later");
  assert.equal(divide("/r", of([...ten, ...heads, plain("x")]), ["g1"], more).groups.length, 2);
});

const lines = [{ id: "A1", rev: "r1" }, { id: "A2", rev: "r2" }];
const of = (promises: DivisionPromise[], l = lines) => ({ promises, lines: l, listers: alone });
const long = (id: string) => plain(id, { words: 9000 });

test("one group has every line and is settled at once; with more the lines wait with the last reviewer until they are settled", () => {
  const one = divide("/r", of([plain("a"), plain("b")]), []);
  assert.deepEqual([one.groups.map((g) => [g.g, g.promises, g.lines]), one.last.lines, one.settled], [[["g1", ["a", "b"], ["A1", "A2"]]], [], true]);
  const two = divide("/r", of([long("a"), long("b")]), []);
  assert.deepEqual([two.groups.length, two.last.lines, two.settled], [2, ["A1", "A2"], false]);
  const none = divide("/r", of([]), []);
  assert.deepEqual([none.groups, none.last.lines, none.settled], [[], ["A1", "A2"], true]);
});

test("its version: which promises, which lines with what words, which links. Not how a promise is worded", () => {
  const v = (p: DivisionPromise[], l = lines) => planVersion(p, l), was = v([plain("a"), plain("b")]);
  assert.equal(v([plain("b", { words: 7, code: ["z"] }), plain("a")]), was);
  for (const other of [v([plain("a")]), v([plain("a"), plain("b", { requires: ["a"] })]), v([plain("a"), plain("b")], [lines[0]!]), v([plain("a"), plain("b")], [lines[0]!, { id: "A2", rev: "r3" }])]) assert.notEqual(other, was);
});

test("divided again: what is there keeps its place, a new promise joins what it is linked with, or gets a group of its own where there is no room", () => {
  const first = divide("/r", of([long("a"), long("b")]), []), had = settle(first, ["g1", "g2"], [{ ids: ["A1"], to: "g2" }]);
  assert.ok(!("refused" in had));
  const next = divide("/r", of([long("a"), long("b"), plain("c", { requires: ["b"] }), plain("d", { words: 15_000 })], [lines[0]!, { id: "A3", rev: "r" }]), ["g1", "g2"], had);
  assert.deepEqual([next.groups.map((g) => [g.g, g.promises, g.lines]), next.last.lines, next.settled], [[["g1", ["a"], []], ["g2", ["b", "c"], ["A1"]], ["g3", ["d"], []]], ["A3"], true]);
  const less = divide("/r", of([long("a"), plain("e", { words: 15_000 })], []), ["g1", "g2", "g3"], next);
  assert.deepEqual(less.groups.map((g) => [g.g, g.promises]), [["g1", ["a"]], ["g4", ["e"]]], "a name is never given twice");
});

test("settling refuses what would leave a promise in no place or two, and what isn't there", () => {
  const p = divide("/r", of([long("a"), long("b"), long("c")]), []);
  for (const [move, tooLarge] of [
    [[{ ids: ["z"], to: "g1" }]], [[{ ids: ["a"], to: "g9" }]], [[{ ids: ["a"], to: "last" }]], [[{ ids: ["a"], to: "g2" }, { ids: ["a"], to: "g3" }]], [[], [{ group: "g9", why: "x" }]], [[], [{ group: "g1", why: " " }]],
  ] as const) assert.ok("refused" in settle(p, ["g1", "g2", "g3"], move as never, tooLarge as never), JSON.stringify([move, tooLarge]));
  const got = settle(p, ["g1", "g2", "g3"], [{ ids: ["a", "A2"], to: "one" }, { ids: ["b"], to: "one" }]);
  assert.ok(!("refused" in got));
  assert.deepEqual([got.groups.map((g) => [g.g, g.promises, g.lines]), got.last.lines], [[["g3", ["c"], []], ["g4", ["a", "b"], ["A2"]]], ["A1"]], "a group with nothing left goes");
});
