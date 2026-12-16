// Run: pnpm test -- src/lib/list-top.test.ts
// The answer for the top of the session list (src/lib/list-top.ts): what a good one keeps, what is dropped alone and what
// drops it whole; which option counts; what is drawn within two lines, and that what isn't drawn filters nothing.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ListDeclaration } from "./list-place";
import { pairsOf, resolveTop, TOP_CONTROLS_MAX, TOP_MENU_MAX, TOP_TABS_MAX, TOP_VALUES_MAX, TOP_VIEW_DATA_MAX_BYTES, validateListTopAnswer, type AnswerChoice, type TopContext, type TopExtension } from "./list-top";

const ext: TopExtension = { id: "desk", title: "Desk", commands: ["build"], page: true };
const all = { id: "all", label: "All" };
const acorn = { id: "acorn", label: "Acorn", show: { label: { key: "client" }, is: ["acorn"] } };
const birch = { id: "birch", label: "Birch", show: { label: { key: "client" }, is: ["birch"] } };
const tabs = { kind: "tabs", id: "client", label: "Client", options: [all, acorn, birch] };
const menu = { ...tabs, kind: "menu", id: "tag", label: "Tag" };
const check = (...controls: unknown[]) => validateListTopAnswer({ controls }, ext);
const kept = (...controls: unknown[]) => check(...controls).answer.controls;
const decl: ListDeclaration = { extension: "desk", extensionTitle: "Desk", ownerExt: "desk", ownerKey: "owner", self: "kim", people: [{ id: "kim", name: "Kim", initials: "KI", callers: [] }, { id: "lee", name: "Lee", initials: "LE", callers: [] }] };
const cx = (over: Partial<TopContext> = {}): TopContext => ({ choices: {}, reads: () => true, declaration: null, person: null, ...over });
const draw = (controls: unknown[], over?: Partial<TopContext>) => resolveTop([{ ext, answer: check(...controls).answer, stale: false }], cx(over));
const kinds = (r: ReturnType<typeof draw>) => r.places[0]!.lines.map((l) => l.map((c) => c.kind).join(" "));

describe("an answer", () => {
  test("nothing to show is no fault; what isn't an answer at all is malformed", () => {
    for (const raw of [null, { controls: [] }]) assert.deepEqual(validateListTopAnswer(raw, ext), { answer: { controls: [] }, malformed: false, problems: [] });
    for (const raw of [undefined, "x", 3, [], {}, { controls: {} }, { controls: [{ kind: "tabs" }] }, { controls: ["tabs"] }]) assert.equal(validateListTopAnswer(raw, ext).malformed, true, JSON.stringify(raw));
  });

  test("only kinds this version doesn't know: nothing to show, no strike, and the author is told; one broken control beside them is still malformed", () => {
    const newer = [{ kind: "chart", id: "x" }, { kind: "toString", when: { control: "x", option: "y" } }];
    assert.deepEqual(check(...newer), { answer: { controls: [] }, malformed: false, problems: [`control 1: Sova doesn't know the kind "chart"`, `control 2: Sova doesn't know the kind "toString"`] });
    for (const broken of [{ kind: "tabs" }, { kind: 3 }, { id: "x" }, "chart", null]) assert.equal(check(...newer, broken).malformed, true, JSON.stringify(broken));
    const beside = check(...newer, { kind: "status", text: "Fine" });
    assert.deepEqual([beside.malformed, beside.answer.controls.length, beside.problems.length], [false, 1, 2]);
  });

  test("a good one: each kind as it was meant, the label under its own extension, refresh kept to its ends", () => {
    const v = validateListTopAnswer(
      {
        controls: [
          { ...tabs, default: "acorn", later: 1 },
          { kind: "people", when: { control: "client", option: "all" } },
          { kind: "button", label: "Run Build", icon: "terminal", confirm: "Run it now?", run: "build" },
          { kind: "button", label: "Sort", open: "sort" },
          { kind: "status", text: "Last build failed", tone: "error", open: "" },
          { kind: "view", label: "Clients", view: "views/clients.tsx", height: 72, data: { a: 1 } },
        ],
        refresh: 3,
      },
      ext,
    );
    assert.deepEqual(v.problems, []);
    assert.equal(v.answer.refresh, 10);
    assert.equal(validateListTopAnswer({ controls: [tabs], refresh: 1e9 }, ext).answer.refresh, 3600);
    assert.deepEqual(v.answer.controls.map((c) => c.kind), ["tabs", "people", "button", "button", "status", "view"]);
    assert.deepEqual((v.answer.controls[0] as AnswerChoice).options[1]!.show, { ext: "desk", key: "client", is: ["acorn"] });
    assert.equal((v.answer.controls[0] as AnswerChoice).default, "acorn");
    assert.deepEqual(v.answer.controls[1], { kind: "people", when: { control: "client", option: "all" } });
  });

  test("a bad option goes alone; a control left with too little, or with nothing that shows all, goes whole", () => {
    const bad = [
      { ...acorn, id: "all" },
      { ...acorn, id: "No" },
      { ...acorn, id: "x", label: "x".repeat(25) },
      { ...acorn, id: "x", label: "Show All" },
      { ...acorn, id: "x", show: { label: { key: "Client" }, is: ["a"] } },
      { ...acorn, id: "x", show: { label: { key: "client", ext: ".." }, is: ["a"] } },
      { ...acorn, id: "x", show: { label: { key: "client" }, is: [] } },
      { ...acorn, id: "x", show: { label: { key: "client" }, is: [" a"] } },
      { ...acorn, id: "x", show: { label: { key: "client" }, is: ["a"], unlabelled: "some" } },
      { ...acorn, id: "x", show: { label: { key: "client" }, is: ["a"], not: ["b"] } },
      { ...acorn, id: "x", show: { label: { key: "client" }, is: Array.from({ length: TOP_VALUES_MAX + 1 }, (_, i) => `v${i}`) } },
      { ...acorn, id: "x", show: null },
    ];
    for (const b of bad) {
      const v = check({ ...tabs, options: [all, b, birch] });
      assert.deepEqual((v.answer.controls[0] as AnswerChoice).options.map((o) => o.id), ["all", "birch"], JSON.stringify(b));
      assert.equal(v.problems.length, 1);
      assert.equal(check({ ...tabs, options: [all, b] }).malformed, true, "one option is no choice");
    }
    assert.deepEqual(kept({ ...tabs, options: [acorn, birch] }, menu).length, 1, "nothing for Show All to choose");
    assert.deepEqual((kept({ ...tabs, options: [all, { id: "none", label: "No client", show: { label: { key: "client" }, is: [], unlabelled: "all" } }] })[0] as AnswerChoice).options[1]!.show, { ext: "desk", key: "client", is: [], unlabelled: "all" });
  });

  test("too many are cut in order, not refused", () => {
    const many = (n: number) => [all, ...Array.from({ length: n - 1 }, (_, i) => ({ ...acorn, id: `o${i}` }))];
    assert.equal((kept({ ...tabs, options: many(TOP_TABS_MAX + 1) })[0] as AnswerChoice).options.length, TOP_TABS_MAX);
    assert.equal((kept({ ...menu, options: many(TOP_MENU_MAX + 1) })[0] as AnswerChoice).options.length, TOP_MENU_MAX);
    assert.equal(kept(...Array.from({ length: TOP_CONTROLS_MAX + 1 }, () => ({ kind: "status", text: "x" }))).length, TOP_CONTROLS_MAX);
  });

  test("a bad control goes alone, its siblings stay", () => {
    const status = { kind: "status", text: "Fine" };
    for (const c of [
      { kind: "chart" },
      { kind: { toString: 1 } },
      { ...tabs, id: "Bad" },
      { ...tabs, label: "" },
      { ...tabs, when: { control: "client", option: "all" } },
      { kind: "button", label: "Show all…", run: "build" },
      { kind: "button", label: "Go" },
      { kind: "button", label: "Go", run: "build", open: "x" },
      { kind: "button", label: "Go", run: "other" },
      { kind: "button", label: "Go", open: "#/x" },
      { kind: "button", label: "Go", run: "build", confirm: "" },
      { kind: "status", text: "12 hidden\u00a0by Sova" },
      { kind: "view", label: "V", view: "../x.js", height: 72 },
      { kind: "view", label: "V", view: "x.js", height: 400 },
      { kind: "view", label: "V", view: "x.js", height: 72, data: "x".repeat(TOP_VIEW_DATA_MAX_BYTES) },
    ]) {
      const v = check(c, status);
      assert.deepEqual(v.answer.controls.map((x) => x.kind), ["status"], JSON.stringify(c));
      assert.equal(v.malformed, false);
      assert.ok(v.problems.length);
    }
    assert.equal(kept(tabs, tabs).length, 1, "a taken id");
    assert.equal(kept({ kind: "people" }, { kind: "people" }).length, 1);
    assert.equal(validateListTopAnswer({ controls: [{ kind: "button", label: "Go", open: "" }, status] }, { ...ext, page: false }).answer.controls.length, 1, "no page to open");
    assert.deepEqual(validateListTopAnswer({ controls: [{ ...status, open: "x" }] }, { ...ext, page: false }).answer.controls, [{ kind: "status", text: "Fine", tone: "muted" }]);
  });

  test("a confirm belongs to a command: its question is known also while its button isn't drawn; on a link it is left out", () => {
    const go = { kind: "button", label: "Go", run: "build", confirm: "Now?" };
    assert.deepEqual(draw([tabs, tabs, { ...tabs, id: "two" }, go]).places[0]!.confirms, { build: "Now?" });
    assert.deepEqual(kept({ kind: "button", label: "Go", open: "x", confirm: "Now?" }), [{ kind: "button", label: "Go", open: "x" }]);
  });

  test("a bad default, icon, tone or refresh leaves out only itself", () => {
    assert.equal((kept({ ...tabs, default: "gone" })[0] as AnswerChoice).default, undefined);
    assert.deepEqual(kept({ kind: "button", label: "Go", run: "build", icon: "trash" }), [{ kind: "button", label: "Go", run: "build" }]);
    assert.deepEqual(kept({ kind: "status", text: "x", tone: "pink" }), [{ kind: "status", text: "x", tone: "muted" }]);
    assert.equal(validateListTopAnswer({ controls: [tabs], refresh: "10" }, ext).answer.refresh, undefined);
  });

  test("when names an option of an earlier tabs or menu control that was kept", () => {
    const people = (control: string, option: string) => ({ kind: "people", when: { control, option } });
    assert.equal(kept(tabs, people("client", "acorn")).length, 2);
    assert.equal(kept(tabs, people("client", "gone")).length, 1);
    assert.equal(kept(people("client", "acorn"), tabs).length, 1, "a later one");
    assert.equal(kept({ ...tabs, options: [acorn, birch] }, people("client", "acorn"), menu).length, 1, "a dropped one");
  });

  test("a label is any text that can be seen, in any script, and never one that can't", () => {
    for (const label of ["Acme & Sons", "H&M", "O’Brien", "हिन्दी", "ภาษาไทย", "می‌خواهم", "Größe", "✅ Done"]) assert.equal((kept({ ...tabs, options: [all, { ...acorn, label }] })[0] as AnswerChoice).options[1]!.label, label);
    for (const label of ["", " a", "a\nb", "a\u0000", "a\u202eb", "\u3164", "\u115f", "\u1160", "\uffa0", "\u2800", "\u200c"]) assert.equal(check({ ...tabs, options: [all, { ...acorn, label }] }).malformed, true, JSON.stringify(label));
  });
});

describe("which option counts", () => {
  const chosen = (c: unknown, over?: Partial<TopContext>) => draw([c], over).places[0]!.choices.client;
  const stored = (option: string) => ({ choices: { desk: { client: option } } });
  test("the person's, else the default, else the one that shows all; a choice that is gone never falls to the default", () => {
    assert.equal(chosen(tabs), "all");
    assert.equal(chosen({ ...tabs, options: [acorn, all, birch] }), "all", "not the first one, which filters");
    assert.equal(chosen({ ...tabs, default: "acorn" }), "acorn");
    assert.equal(chosen({ ...tabs, default: "acorn" }, stored("all")), "all");
    assert.equal(chosen({ ...tabs, default: "acorn" }, stored("gone")), "all");
  });
  test("an option whose label isn't read stays visible, refused, and never counts", () => {
    const r = draw([tabs], { ...stored("acorn"), reads: () => false });
    const c = r.places[0]!.lines[0]![0]!;
    assert.ok(c.kind === "tabs");
    assert.deepEqual(c.options.map((o) => o.refused), [undefined, "labels", "labels"]);
    assert.equal(c.chosen, "all");
    assert.deepEqual(r.conditions, []);
  });
});

describe("what is drawn, and what that filters by", () => {
  const status = { kind: "status", text: "Fine" };
  test("tabs have a line alone, others share one two by two, in order; past two lines nothing is drawn", () => {
    assert.deepEqual(kinds(draw([status, { kind: "button", label: "Go", run: "build" }, menu])), ["status button", "menu"]);
    assert.deepEqual(kinds(draw([status, tabs, status])), ["status", "tabs"]);
  });
  test("a control that isn't drawn filters nothing, whatever was chosen in it", () => {
    const picked = { choices: { desk: { client: "birch", tag: "acorn" } } };
    assert.equal(draw([tabs, menu], picked).conditions.length, 2);
    const hidden = draw([tabs, { ...menu, when: { control: "client", option: "acorn" } }], picked);
    assert.deepEqual(hidden.conditions.map((c) => c.is), [["birch"]], "its when isn't met");
    assert.deepEqual(hidden.places[0]!.choices, { client: "birch" });
    assert.deepEqual(draw([tabs, { ...tabs, id: "two" }, menu], picked).conditions.map((c) => c.is), [["birch"]], "no room for it");
    // What hangs on a hidden control is hidden with it.
    assert.deepEqual(kinds(draw([tabs, { ...menu, when: { control: "client", option: "acorn" } }, { ...status, when: { control: "tag", option: "acorn" } }], picked)), ["tabs"]);
  });
  test("the person menu: up here only for the extension whose declaration is in use, and filtering only while drawn", () => {
    const inBirch = { kind: "people", when: { control: "client", option: "birch" } };
    const lee = { declaration: decl, person: "lee" };
    const at = (over: Partial<TopContext>, ...c: unknown[]) => {
      const r = draw(c, over);
      return [r.peopleAtTop, r.conditions.length];
    };
    assert.deepEqual(at(lee, tabs, inBirch), [true, 0], "hidden by when: not in the foot either, and no filter");
    assert.deepEqual(at({ ...lee, choices: { desk: { client: "birch" } } }, tabs, inBirch), [true, 2]);
    assert.deepEqual(at(lee, { kind: "people" }), [true, 1]);
    assert.deepEqual(at({ ...lee, declaration: { ...decl, extension: "other" } }, { kind: "people" }), [false, 0]);
    assert.deepEqual(at({}, { kind: "people" }), [false, 0]);
    assert.deepEqual(at(lee, tabs, { ...tabs, id: "two" }, { kind: "people" }), [false, 0], "no room: the foot keeps it");
  });
  test("links go to the extension's own page only", () => {
    const line = draw([{ ...status, open: "a/b" }, { kind: "button", label: "Home", open: "" }]).places[0]!.lines[0]!;
    assert.deepEqual(line.map((c) => "href" in c && c.href), ["#/ext/desk/a/b", "#/ext/desk"]);
  });
});

test("the pairs are every option's, drawn or not, each once, in order", () => {
  const answer = check(tabs, { ...menu, options: [all, { ...acorn, show: { label: { ext: "other", key: "tag" }, is: ["x"] } }], when: { control: "client", option: "birch" } }).answer;
  assert.deepEqual(pairsOf([{ answer }, { answer }]), ["desk:client", "other:tag"]);
});
