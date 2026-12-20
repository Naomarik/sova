// How the command palette opens (§app.command-palette/opening): Ctrl/⌘+K opens it on the chat on
// screen at All, and closes it when it's open; the rename key opens it on a chat's title field. A
// composer's "+" opens its own menu (lib/plus-menu), never the palette.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closePalette, onPaletteDismiss, openPalette, paletteRequest, togglePalette } from "./palette-open";

test("an opening names its chat, focus target and tab; a later one replaces it, and closing clears it", () => {
  closePalette();
  assert.equal(paletteRequest(), null);
  const one = { id: "one" } as unknown as HTMLElement;
  const two = { id: "two" } as unknown as HTMLElement;
  openPalette({ path: "/s/pane-2.jsonl", trigger: two, tab: "actions" });
  assert.deepEqual(paletteRequest(), { path: "/s/pane-2.jsonl", trigger: two, tab: "actions" });
  openPalette({ path: "/s/pane-1.jsonl", trigger: one, tab: "actions" });
  assert.deepEqual(paletteRequest(), { path: "/s/pane-1.jsonl", trigger: one, tab: "actions" });
  closePalette();
  assert.equal(paletteRequest(), null);
});

test("the key toggles: open on the chat on screen at All, then closed", () => {
  closePalette();
  togglePalette(null);
  assert.deepEqual(paletteRequest(), { path: null, trigger: null, tab: "all" });
  togglePalette(null);
  assert.equal(paletteRequest(), null);
  openPalette({ tab: "sessions" });
  assert.equal(paletteRequest()?.tab, "sessions");
  closePalette();
});

test("the rename key opens it on that chat's title field; the other openings carry no rename", () => {
  closePalette();
  const box = { id: "composer" } as unknown as HTMLElement;
  openPalette({ rename: "/s/1.jsonl", trigger: box });
  assert.deepEqual(paletteRequest(), { path: null, trigger: box, tab: "all", rename: "/s/1.jsonl" });
  togglePalette(null);
  assert.equal(paletteRequest(), null);
  togglePalette(null);
  assert.equal(paletteRequest()?.rename, undefined);
  closePalette();
});

test("the key closes an open palette the way Esc does: through the palette's own closing, which gives focus back", () => {
  closePalette();
  const closings: string[] = [];
  const off = onPaletteDismiss(() => {
    closings.push("esc's");
    closePalette();
  });
  togglePalette(null);
  assert.equal(closings.length, 0, "opening isn't closing");
  togglePalette(null);
  assert.deepEqual(closings, ["esc's"]);
  assert.equal(paletteRequest(), null);
  off();
  // No palette drawn (its closing unregistered): the key still closes the request.
  openPalette();
  togglePalette(null);
  assert.deepEqual(closings, ["esc's"]);
  assert.equal(paletteRequest(), null);
  // An older palette's unregister doesn't drop a newer one's.
  const offOld = onPaletteDismiss(() => closings.push("old"));
  const offNew = onPaletteDismiss(() => (closings.push("new"), closePalette()));
  offOld();
  openPalette();
  togglePalette(null);
  assert.deepEqual(closings, ["esc's", "new"]);
  offNew();
});
