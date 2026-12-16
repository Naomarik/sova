// Run: pnpm test -- src/lib/keyboard-set-open.browser.test.ts (Solid's reactive build).
// What is open in Settings → Keyboard (a set's name being typed, Delete Set's or Reset All Keys' question, a judged
// key, the narrowed list) is about the set it was opened on: createAboutSet, the signal the page holds each of them in,
// empties when another set comes into force, so Rename Set never renames, and Delete Set never deletes, another one.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { KeyboardSetsAnswer } from "../../shared/keyboard-sets";
import { KEY_DEFAULTS } from "../../shared/key-defaults";

const g = globalThis as Record<string, unknown>;
const stored = new Map<string, string>();
g.localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) };

const set = (id: string, name: string) => ({ id, name, defaults: { ...KEY_DEFAULTS }, overrides: {} });
const both = { sets: [set("default", "Default"), set("laptop", "Laptop")] };
let answer: KeyboardSetsAnswer = { state: "ok", revision: 1, document: both };
g.fetch = async () => new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });

const solid = await import("solid-js");
const ks = await import("./keyboard-sets");
const { createAboutSet } = await import("./keyboard-edits");

const win = new EventTarget();
g.window = win; // once the modules are in: some would start on a page with no document
g.document = Object.assign(new EventTarget(), { hidden: false });

/** Another tab of this browser picks a set: its storage write, and the event this page gets. */
function pickElsewhere(id: string, name: string) {
  stored.set(ks.KEYBOARD_SET_KEY, JSON.stringify({ id, name }));
  win.dispatchEvent(Object.assign(new Event("storage"), { key: ks.KEYBOARD_SET_KEY }));
}

test("a name being typed closes when another set comes into force, whoever picked it, and doesn't come back with the first", async () => {
  ks.startKeyboardSets();
  await ks.loadKeyboardSets();
  const ways: Record<string, () => unknown> = {
    "another tab's pick": () => pickElsewhere("laptop", "Laptop"),
    "the palette's pick": () => ks.chooseKeyboardSet("laptop"),
    "keys become read-only": async () => {
      answer = { state: "newer", revision: 0, document: { sets: [set("default", "Default")] } };
      await ks.loadKeyboardSets();
    },
  };
  for (const [what, change] of Object.entries(ways)) {
    const [[naming, setNaming], dispose] = solid.createRoot((d) => [createAboutSet<{ text: string }>(), d] as const);
    setNaming({ text: "Desk" });
    await ks.loadKeyboardSets(true); // the same set, read again: still open
    assert.deepEqual([ks.activeSetId(), naming()], ["default", { text: "Desk" }], what);
    await change();
    assert.equal(naming(), null, what);
    if (ks.activeSetId() === "laptop") ks.chooseKeyboardSet("default");
    assert.equal(naming(), null, `${what}: back on the first set`);
    dispose();
  }
});

test("one closes when the set it is about is deleted on another device", async () => {
  answer = { state: "ok", revision: 2, document: both };
  await ks.loadKeyboardSets();
  ks.chooseKeyboardSet("laptop");
  const [[asking, setAsking], dispose] = solid.createRoot((d) => [createAboutSet<"delete">(), d] as const);
  setAsking("delete");
  answer = { state: "ok", revision: 3, document: { sets: [both.sets[0]!] } };
  await ks.loadKeyboardSets(true);
  assert.deepEqual([ks.activeSetId(), asking()], ["default", null]);
  dispose();
});
