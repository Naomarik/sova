// Run: pnpm test -- src/lib/settings-kit-r1-rules.test.ts
// The rules R1's render check (src/lib/settings-kit/r1.test.helper.ts) applies to a screen's parity items, over plain
// data: which targets it looks for in the page (a `retired:` target and a frame part the frame draws are left to their
// owners; every frame: part the kit draws is still looked for), where the frame's parts come from (its own marks in
// SettingsDialog.tsx, never one the kit marks), and how a parity item's quoted words are matched (curly and straight
// quotes alike). No render: fast.
import assert from "node:assert/strict";
import { test } from "node:test";
import { frameDrawnParts, kitDrawnParts, missingMarks, notInPage, type ParityItem, plainQuotes, quotesOf, unsaidWords } from "./settings-kit/r1.test.helper";

const item = (to: string | null, text = "x"): ParityItem => ({ to, text });

test("R1 leaves retired targets and the frame's own parts to their owners, and still looks for every frame: part the kit draws", () => {
  const frameDraws = new Set(["heading", "where"]);
  const items: [string, ParityItem][] = [
    ["SRC-001", item("frame:search#heading")],
    ["SRC-002", item("frame:search#where")],
    ["SRC-003", item("retired:search:features.old")],
    ["SRC-004", item("frame:search#form")],
    ["SRC-005", item("frame:search#load-error")],
    ["SRC-006", item("frame:search#way-in")],
    ["SRC-007", item("frame:general#heading")],
    ["SRC-008", item(null)],
    ["SRC-009", item("search.scope")],
  ];
  // Nothing drawn: every item the page owes is missing, and only those.
  assert.deepEqual(missingMarks("search", items, new Set(), {}, frameDraws), [
    "SRC-004 → frame:search#form",
    "SRC-005 → frame:search#load-error",
    "SRC-006 → frame:search#way-in",
    "SRC-007 → frame:general#heading",
    "SRC-008 → (unmapped)",
    "SRC-009 → search.scope",
  ]);
  // A kit-drawn frame: part is found in its own state's marks, never in another's.
  const where = { "frame:search#load-error": new Set(["frame:search#load-error"]) };
  const drawn = new Set(["frame:search#form", "frame:search#way-in", "frame:general#heading", "search.scope"]);
  assert.deepEqual(missingMarks("search", items, drawn, where, frameDraws), ["SRC-008 → (unmapped)"]);
  assert.deepEqual(missingMarks("search", items, new Set([...drawn, "frame:search#load-error"]), { "frame:search#load-error": new Set() }, frameDraws), [
    "SRC-005 → frame:search#load-error",
    "SRC-008 → (unmapped)",
  ]);
  assert.equal(notInPage("frame:search#heading", "search", frameDraws), "the frame draws it");
  assert.equal(notInPage("retired:decisions:features.tags", "decisions", frameDraws), "retired");
  assert.equal(notInPage("frame:search#form", "search", frameDraws), null);
  assert.equal(notInPage("frame:search#heading", "search", new Set()), null, "with no frame part known, every frame: target is looked for");
});

test("the frame's parts are read from SettingsDialog.tsx's own marks, and none is a part the kit marks", () => {
  const frame = frameDrawnParts();
  const kit = kitDrawnParts();
  for (const p of ["heading", "where"]) assert.ok(frame.has(p), `the frame's panel marks frame:<screen>#${p}: ${[...frame].join(", ")}`);
  for (const p of ["form", "intro", "loading", "load-error", "save-error"]) {
    assert.ok(kit.has(p), `the kit marks frame:<screen>#${p}: ${[...kit].join(", ")}`);
    assert.ok(!frame.has(p), `frame:<screen>#${p} is the kit's, never skipped as the frame's`);
  }
  assert.deepEqual([...kit].filter((p) => frame.has(p)), [], "a frame: part both the frame and the kit mark");
});

test("a parity item's quoted words match curly and straight quotes alike", () => {
  assert.equal(plainQuotes("“Couldn’t read it.” ‘ok’"), `"Couldn't read it." 'ok'`);
  assert.deepEqual(quotesOf("“Couldn't read the experimental settings.” “Nothing was changed.” — saves: n/a"), ["Couldn't read the experimental settings.", "Nothing was changed."]);
  assert.deepEqual(quotesOf(`Save failed: "Couldn't save the change." + reason — "not this"`), ["Couldn't save the change."]);
  // Curly in the inventory, straight on the page; and the other way round.
  assert.deepEqual(unsaidWords("“Couldn't read the search settings.”", "Couldn't read the search settings. Nothing was changed."), []);
  assert.deepEqual(unsaidWords(`"Couldn't read the search settings."`, "Couldn’t read the search settings."), []);
  assert.deepEqual(unsaidWords("“Couldn’t read the search settings.” “Try Again”", "Couldn't read the search settings."), ["Try Again"]);
  assert.deepEqual(unsaidWords("“Couldn’t read the search settings.” “Try Again”", "", ["Couldn’t read the search settings.", "Try Again"]), [], "an exemption matches whichever quotes it is written with");
});
