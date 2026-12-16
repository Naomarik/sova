// Settings → Keyboard's sets on the page against the real route (src/lib/keyboard-sets.ts over server/keybindings.ts,
// fetch answered in-process): the set in force is this browser's pick and saves nothing; a save carries the revision
// it was made from, and one made from out-of-date keys shows the newer keys and says so; a failed save never leaves
// older keys shown than are saved; a pick another window deleted falls back to the first set and says so; a newer
// Sova's file is shown as the defaults and nothing is saved.
import { dropScratchAgentDir } from "../../server/testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { after, beforeEach, describe, test } from "node:test";
import { Hono } from "hono";
import { keyboardSetsPath, registerKeybindingRoutes } from "../../server/keybindings";
import { resetStateFileForTest } from "../../server/state-file";
import type { KeyboardSets, KeyboardSetsAnswer } from "../../shared/keyboard-sets";

after(dropScratchAgentDir);

// This browser's storage, and its fetch answered by the route in-process; every PUT is counted.
const stored = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};
const app = new Hono();
registerKeybindingRoutes(app);
let puts = 0;
/** Answers the next PUT with this status instead of sending it (a server or network failure). */
let failNextPut: number | null = null;
/** The revision each PUT carried, in order. */
let putRevisions: number[] = [];
/** While set, the next GET is answered by the route at once but its answer reaches the page only when this settles
    (a slow read, overtaken by a save). */
let holdNextGet: Promise<void> | null = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (!init?.method || init.method === "GET") {
    const hold = holdNextGet;
    holdNextGet = null;
    const res = await app.request(url, init);
    if (hold) await hold;
    return res;
  }
  if (init?.method === "PUT") {
    puts++;
    putRevisions.push((JSON.parse(String(init.body)) as { revision: number }).revision);
    if (failNextPut !== null) {
      const status = failNextPut;
      failNextPut = null;
      return new Response(JSON.stringify({ error: "The disk is full." }), { status, headers: { "content-type": "application/json" } });
    }
  }
  return app.request(url, init);
}) as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

const ks = await import("./keyboard-sets");

/** Another window or device: its own read and save, straight to the route. */
const other = {
  read: async () => (await app.request("/api/settings/keybindings")).json() as Promise<KeyboardSetsAnswer>,
  save: (revision: number, document: KeyboardSets) =>
    app.request("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, document }) }),
};

const two = (): KeyboardSets => ({
  sets: [
    { id: "default", name: "Default", defaults: {}, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } },
  ],
});
const withKey = (doc: KeyboardSets, setId: string, id: string, chord: string): KeyboardSets => ({
  sets: doc.sets.map((s) => (s.id === setId ? { ...s, overrides: { ...s.overrides, [id]: chord } } : s)),
});

beforeEach(async () => {
  resetStateFileForTest();
  rmSync(keyboardSetsPath(), { force: true });
  stored.clear();
  ks.forgetPick();
  ks.clearKeyboardNotice();
  failNextPut = null;
  holdNextGet = null;
  assert.equal((await other.save(0, two())).status, 200);
  await ks.loadKeyboardSets();
  puts = 0;
  putRevisions = [];
});

describe("the set in force is this browser's", () => {
  test("choose set B in one window, then a key edit saved from a second window with the earlier revision is accepted", async () => {
    const before = (await other.read()).revision;
    ks.chooseKeyboardSet("laptop");
    assert.equal(ks.activeSetId(), "laptop");
    assert.equal(puts, 0, "picking a set sends nothing to the server");
    assert.equal(JSON.parse(stored.get(ks.KEYBOARD_SET_KEY)!).id, "laptop");
    assert.equal((await other.read()).revision, before);
    const res = await other.save(before, withKey(two(), "default", "session.new", "Alt+J"));
    assert.equal(res.status, 200);
  });

  test("a browser that never picked uses the first set", () => {
    assert.equal(stored.size, 0);
    assert.equal(ks.activeSetId(), "default");
  });

  test("a pick another window deleted falls back to the first set, and the page says so", async () => {
    ks.chooseKeyboardSet("laptop");
    const { revision } = await other.read();
    assert.equal((await other.save(revision, { sets: [two().sets[0]!] })).status, 200);
    await ks.loadKeyboardSets();
    assert.equal(ks.activeSetId(), "default");
    assert.equal(ks.keyboardNotice(), ks.fellBackLine("Laptop", "Default"));
    assert.equal(stored.has(ks.KEYBOARD_SET_KEY), false);
  });
});

describe("saving", () => {
  test("a save from keys another window has changed since is refused; the page shows the newer keys and the line, once", async () => {
    const theirs = withKey(two(), "laptop", "go.settings", "g x");
    assert.equal((await other.save((await other.read()).revision, theirs)).status, 200);
    const mine = withKey(two(), "default", "session.new", "Alt+K");
    await assert.rejects(ks.saveKeyboardSets(mine), (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "stale");
    assert.deepEqual(ks.keyboardSets(), theirs);
    assert.equal(ks.keyboardNotice(), ks.STALE_LINE);
    assert.equal(puts, 1, "one refused save, no retry");
    // The change made again, from the reloaded keys, is saved.
    const again = withKey(theirs, "default", "session.new", "Alt+K");
    assert.deepEqual(await ks.saveKeyboardSets(again), again);
    assert.deepEqual(await other.read().then((a) => a.document), again);
    assert.equal(ks.keyboardNotice(), null);
  });

  test("a read answered before a save but arriving after it is dropped: the page stays on the saved keys and revision", async () => {
    const { revision } = await other.read();
    let release!: () => void;
    holdNextGet = new Promise<void>((r) => (release = r));
    const read = ks.loadKeyboardSets(true); // the server answers it at `revision`; the answer is held back
    const mine = withKey(two(), "default", "session.new", "Alt+K");
    assert.deepEqual(await ks.saveKeyboardSets(mine), mine); // saved at revision + 1
    release();
    await read;
    assert.deepEqual(ks.keyboardSets(), mine, "the late read's older keys are not shown");
    const next = withKey(mine, "default", "go.settings", "g x");
    assert.deepEqual(await ks.saveKeyboardSets(next), next, "the next save is not refused as stale");
    assert.deepEqual(putRevisions, [revision, revision + 1]);
    assert.equal(ks.keyboardNotice(), null);
  });

  test("a failed save never leaves the page showing older keys than are saved, with saves queued behind it", async () => {
    const a = withKey(two(), "default", "session.new", "Alt+K");
    const b = withKey(a, "default", "go.settings", "g x");
    const first = ks.saveKeyboardSets(a);
    failNextPut = null;
    const second = ks.saveKeyboardSets(b); // made from the shown keys, a included
    assert.deepEqual(ks.keyboardSets(), b, "shown at once");
    assert.deepEqual(await first, a);
    // b is sent after a, at a's revision: the server takes both.
    assert.deepEqual(await second, b);
    assert.deepEqual((await other.read()).document, b);

    // Now the next save fails: the page goes back to b (what is saved), never to the keys before a.
    const c = withKey(b, "default", "sidebar.toggle", "Alt+Z");
    const d = withKey(c, "default", "details.toggle", "Alt+Q");
    failNextPut = 500;
    const third = ks.saveKeyboardSets(c);
    const fourth = ks.saveKeyboardSets(d);
    await assert.rejects(third, (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "refused" && /disk is full/.test(err.message));
    await assert.rejects(fourth, (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "dropped");
    assert.deepEqual(ks.keyboardSets(), b);
    assert.deepEqual((await other.read()).document, b);
  });

  test("a newer Sova's file: the default keys, said, and no save is sent", async () => {
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 99 }));
    await ks.loadKeyboardSets();
    assert.equal(ks.keysReadOnly(), true);
    assert.deepEqual(ks.keyboardSets(), { sets: [{ id: "default", name: "Default", defaults: {}, overrides: {} }] });
    await assert.rejects(ks.saveKeyboardSets(two()), (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "newer");
    assert.equal(puts, 0);
    // Read again (the window comes back): still the same, no loop of saves or reads.
    await ks.loadKeyboardSets(true);
    assert.equal(ks.keysReadOnly(), true);
    assert.equal(puts, 0);
  });

  test("a save refused as newer (the file changed under an open page) turns saving off and shows the defaults", async () => {
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 99 }));
    await assert.rejects(ks.saveKeyboardSets(withKey(two(), "default", "session.new", "Alt+K")), (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "newer");
    assert.equal(ks.keysReadOnly(), true);
    assert.deepEqual(ks.keyboardSets()?.sets.map((s) => s.id), ["default"]);
    assert.equal(puts, 1);
  });
});
