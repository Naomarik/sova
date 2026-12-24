// Run: pnpm test -- src/lib/extension-reloads.browser.test.ts (Solid's reactive build)
// Which reloads a window tells its places of (src/lib/extension-reloads.ts), and that every place on Sova's screens
// hears: each policy a place mutes by starts over for that extension.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { ExtensionInfo } from "../../shared/protocol";

const { noteExtensionList, noteExtensionRev, onExtensionReloaded } = await import("./extension-reloads");
const policies = {
  replies: (await import("./reply-place")).slotPolicy,
  rows: (await import("./row-place")).rowPolicy,
  "home card": (await import("./card-place")).cardPolicy,
  people: (await import("./list-place")).listPolicy,
  "top of the list": (await import("./list-top-page")).listTopPolicy,
  "New Session": (await import("./ns-ext-tab")).nsTabPolicy,
  labels: (await import("./label-show-page")).labelShowPolicy,
  "session pane": (await import("./session-ext-tab")).sessionTabPolicy,
};

const ext = (id: string, rev?: number): ExtensionInfo => ({ id, title: id, status: "ok", ...(rev === undefined ? {} : { dev: { rev } }) });
const told: string[] = [];
onExtensionReloaded((id) => told.push(id));
beforeEach(() => void (told.length = 0));

test("the first list says where the page starts; then each reload once, whoever hears of it first, and never an older one", () => {
  assert.equal(noteExtensionList(undefined), false, "no list yet");
  assert.equal(noteExtensionList([ext("a", 5), ext("b", 2), ext("plain")]), true);
  assert.deepEqual(told, []);
  noteExtensionRev("a", 6);
  assert.deepEqual(told, ["a"], "its own page heard first");
  noteExtensionList([ext("a", 5), ext("b", 2)]);
  noteExtensionList([ext("a", 6), ext("b", 2)]);
  assert.deepEqual(told, ["a"], "a list on its way since before, and the same reload again, are no news");
  noteExtensionList([ext("a", 6), ext("b", 3)]);
  assert.deepEqual(told, ["a", "b"]);
  // Turned on, and maybe reloaded, since the last list.
  noteExtensionList([ext("a", 6), ext("b", 3), ext("c", 1)]);
  assert.deepEqual(told, ["a", "b", "c"]);
  assert.equal(noteExtensionList([ext("a"), ext("plain")]), false, "none in Development mode: nothing to follow");
});

test("every place Sova hid after bad answers comes back for that extension, and only for it", () => {
  noteExtensionRev("x", 1);
  told.length = 0;
  for (const p of Object.values(policies)) for (const id of ["x", "y"]) p.breach(id);
  noteExtensionRev("x", 2);
  for (const [place, p] of Object.entries(policies)) assert.deepEqual([p.isMuted("x"), p.isMuted("y")], [false, true], place);
});
