// Run: pnpm test -- src/lib/palette-active.browser.test.ts (Solid's reactive build).
// The command palette's active row (lib/palette-active, the state CommandPalette's arrows, pointer, Enter and
// aria-activedescendant read): held by the row's key, so a refresh that reorders, adds or removes rows under it keeps
// the row the person chose, or none once it's gone.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const { activeRowOf } = await import("./palette-active");
const { NO_ROW } = await import("./palette");

type Row = { key: string; disabled: string | null };
const rows = (...keys: string[]): Row[] => keys.map((key) => ({ key, disabled: key.startsWith("off") ? "Turn active" : null }));

test("the row chosen with the arrows stays the active one, and Enter's, across every refresh that keeps it; gone, none is", () => {
  solid.createRoot((dispose) => {
    const [shown, setShown] = solid.createSignal<readonly Row[]>(rows("a", "b", "c"));
    const active = activeRowOf(shown);
    assert.equal(active.index(), NO_ROW, "none on opening");
    assert.equal(active.enterRow(), null);
    active.move(1);
    active.move(1); // ↓ ↓: b
    assert.equal(active.key(), "b");
    for (const next of [rows("b", "a", "c"), rows("new", "a", "b", "c"), rows("c", "b"), rows("x", "y", "c", "a", "b")]) {
      setShown(next);
      assert.equal(active.row()?.key, "b", next.map((r) => r.key).join());
      assert.equal(active.index(), next.findIndex((r) => r.key === "b"));
      assert.equal(active.enterRow()?.key, "b", "Enter acts on the chosen row, not the one now in its place");
    }
    // ↓ moves from where the chosen row is now.
    setShown(rows("b", "a", "c"));
    active.move(1);
    assert.equal(active.key(), "a");
    // Gone: nothing is active and Enter does nothing; it doesn't fall to the row now in its place.
    setShown(rows("b", "c"));
    assert.equal(active.index(), NO_ROW);
    assert.equal(active.row(), undefined);
    assert.equal(active.enterRow(), null);
    dispose();
  });
});

test("the pointer and a place set the active row by key; a row that can't act is active but not Enter's", () => {
  solid.createRoot((dispose) => {
    const [shown, setShown] = solid.createSignal<readonly Row[]>(rows("a", "off1", "c"));
    const active = activeRowOf(shown);
    active.setKey("off1");
    assert.equal(active.index(), 1);
    assert.equal(active.enterRow(), null, "a disabled row: Enter does nothing");
    active.setIndex(2);
    setShown(rows("c", "a"));
    assert.equal(active.key(), "c");
    active.setIndex(NO_ROW);
    assert.equal(active.key(), null);
    dispose();
  });
});
