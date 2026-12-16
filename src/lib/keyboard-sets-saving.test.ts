// Settings → Keyboard's sets on the page against the real route (src/lib/keyboard-sets.ts over server/keybindings.ts,
// fetch answered in-process): the set in force is this browser's pick and saves nothing; a save carries the revision
// it was made from, and one made from out-of-date keys shows the newer keys and says so; a failed save never leaves
// older keys shown than are saved; a pick another window deleted falls back to the first set and says so; a newer
// Sova's file is shown as the defaults and nothing is saved.
import { dropScratchAgentDir } from "../../server/testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, beforeEach, describe, test } from "node:test";
import { Hono } from "hono";
import { keyboardSetsPath, registerKeybindingRoutes } from "../../server/keybindings";
import { resetStateFileForTest } from "../../server/state-file";
import { KEY_DEFAULTS } from "../../shared/key-defaults";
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
/** The Sova the page talks to; a test puts an older release here. */
let server = app;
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
    const res = await server.request(url, init);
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
  return server.request(url, init);
}) as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

const ks = await import("./keyboard-sets");
const { resetAllSaved, setKey } = await import("./keyboard-edits");
const { effectiveChord } = await import("../commands/keys");

/** Another window or device: its own read and save, straight to the route. */
const other = {
  read: async () => (await app.request("/api/settings/keybindings")).json() as Promise<KeyboardSetsAnswer>,
  save: (revision: number, document: KeyboardSets) =>
    app.request("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision, document }) }),
};

const two = (): KeyboardSets => ({
  sets: [
    { id: "default", name: "Default", defaults: { ...KEY_DEFAULTS }, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: { ...KEY_DEFAULTS }, overrides: { "session.new": "Alt+Y" } },
  ],
});
const withKey = (doc: KeyboardSets, setId: string, id: string, chord: string): KeyboardSets => ({
  sets: doc.sets.map((s) => (s.id === setId ? { ...s, overrides: { ...s.overrides, [id]: chord } } : s)),
});

beforeEach(async () => {
  server = app;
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
    assert.equal(stored.has(ks.KEYBOARD_SET_KEY), false);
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

describe("a file this Sova can't use, in a browser on a set of its own", () => {
  const remembered = () => (JSON.parse(stored.get(ks.REMEMBERED_KEY)!) as Record<string, unknown>)["session.new"];
  const picked = () => (JSON.parse(stored.get(ks.KEYBOARD_SET_KEY) ?? "null") as { id: string } | null)?.id ?? null;
  const keys = () => ({ set: ks.activeSetId(), newSession: effectiveChord("session.new"), remembered: remembered(), picked: picked(), notice: ks.keyboardNotice() });
  const mine = { set: "laptop", newSession: "Alt+Y", remembered: "Alt+Y", picked: "laptop", notice: null };
  /** While the file is a newer Sova's: its defaults in force, and nothing this browser keeps has changed. */
  const standIn = { ...mine, set: "default", newSession: "Alt+N" };
  const write = (text: string) => {
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), text);
  };
  const usable = (revision: number) => write(JSON.stringify({ version: 2, revision, ...two() }));
  beforeEach(() => ks.chooseKeyboardSet("laptop"));

  test("a newer Sova's: nothing is said about a deletion, and once Sova is updated the browser is on its set again, from the first instant", async () => {
    assert.deepEqual(keys(), mine);
    write(JSON.stringify({ version: 99 }));
    for (const background of [false, true]) {
      await ks.loadKeyboardSets(background);
      assert.deepEqual([ks.keysReadOnly(), keys()], [true, standIn]);
    }
    usable(5);
    await ks.loadKeyboardSets();
    assert.deepEqual([ks.keysReadOnly(), keys()], [false, mine]);
  });

  test("a save refused because the file is a newer Sova's: the same, and the key that wasn't saved isn't remembered", async () => {
    write(JSON.stringify({ version: 99 }));
    await assert.rejects(ks.saveKeyboardSets(withKey(two(), "laptop", "session.new", "Alt+K")), (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "newer");
    assert.deepEqual([ks.keysReadOnly(), keys()], [true, standIn]);
    usable(5);
    await ks.loadKeyboardSets();
    assert.deepEqual([ks.keysReadOnly(), keys()], [false, mine]);
  });

  test("a damaged one: the page says the file was set aside, never that the set was deleted, also after the next read", async () => {
    write("{ not json");
    await ks.loadKeyboardSets();
    const fresh = { set: "default", newSession: "Alt+N", remembered: "Alt+N", picked: null, notice: ks.DAMAGED_LINE };
    assert.deepEqual(keys(), fresh);
    await ks.loadKeyboardSets(true);
    assert.deepEqual(keys(), fresh);
  });
});

describe("Undo after Reset All Keys", () => {
  const mine = () => ({ ...two().sets[1]!, defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" }, overrides: { "go.usage": "g x" } }); // an older release's set
  const inSet = (d: KeyboardSets | null) => d!.sets.find((s) => s.id === "laptop")!;
  beforeEach(async () => {
    assert.equal((await other.save((await other.read()).revision, { sets: [two().sets[0]!, mine()] })).status, 200);
    await ks.loadKeyboardSets();
    ks.chooseKeyboardSet("laptop");
  });

  test("the set comes back exactly as it was, on the page and on the server, and the offer is used up", async () => {
    await resetAllSaved("laptop");
    assert.deepEqual([inSet(ks.keyboardSets()).overrides, inSet(ks.keyboardSets()).defaults], [{}, { ...KEY_DEFAULTS }]);
    assert.equal(effectiveChord("session.new"), "Alt+N");
    assert.deepEqual(ks.undoableReset(), mine());
    // Coming back to the page reads the same revision: still on offer.
    await ks.loadKeyboardSets(true);
    assert.deepEqual(ks.undoableReset(), mine());
    await ks.undoReset();
    for (const d of [ks.keyboardSets(), (await other.read()).document]) assert.deepEqual(d, { sets: [two().sets[0]!, mine()] });
    assert.equal(effectiveChord("session.new"), "Alt+J");
    assert.equal(ks.undoableReset(), null);
  });

  test("refused when another window saved since: its keys are shown, and said; nothing is written over them", async () => {
    await resetAllSaved("laptop");
    const { revision, document } = await other.read();
    const theirs = withKey(document, "laptop", "go.agents", "g z");
    assert.equal((await other.save(revision, theirs)).status, 200);
    await assert.rejects(ks.undoReset(), (err: unknown) => err instanceof ks.KeyboardSaveError && err.kind === "stale");
    assert.deepEqual(ks.keyboardSets(), theirs);
    assert.deepEqual((await other.read()).document, theirs);
    assert.deepEqual([ks.keyboardNotice(), ks.undoableReset()], [ks.STALE_LINE, null]);
  });

  test("the offer goes at the next save, the next pick, and when a read brings another window's save", async () => {
    const ends: Record<string, () => Promise<unknown> | unknown> = {
      "an edit": () => ks.saveKeyboardSets(withKey(ks.keyboardSets()!, "default", "session.new", "Alt+K")),
      "a pick": () => ks.chooseKeyboardSet("default"),
      "another window's save": async () => {
        const { revision, document } = await other.read();
        await other.save(revision, withKey(document, "laptop", "go.agents", "g z"));
        await ks.loadKeyboardSets(true);
      },
    };
    for (const [what, end] of Object.entries(ends)) {
      ks.chooseKeyboardSet("laptop");
      await resetAllSaved("laptop");
      assert.ok(ks.undoableReset(), what);
      await end();
      assert.equal(ks.undoableReset(), null, what);
      puts = 0;
      await ks.undoReset();
      assert.equal(puts, 0, `${what}: nothing to undo, nothing sent`);
    }
    // One made while the reset was still being saved, too.
    ks.chooseKeyboardSet("laptop");
    const reset = resetAllSaved("laptop");
    ks.chooseKeyboardSet("default");
    await reset;
    assert.equal(ks.undoableReset(), null);
  });

  test("a reset that fails offers no Undo and keeps the keys; an Undo that fails keeps its offer", async () => {
    failNextPut = 500;
    await assert.rejects(resetAllSaved("laptop"));
    assert.deepEqual([inSet(ks.keyboardSets()), ks.undoableReset()], [mine(), null]);
    await resetAllSaved("laptop");
    failNextPut = 500;
    await assert.rejects(ks.undoReset());
    assert.deepEqual(ks.undoableReset(), mine());
    await ks.undoReset();
    assert.deepEqual(inSet(ks.keyboardSets()), mine());
  });
});

describe("the server completes a set under open pages", () => {
  /** The saved file as a Sova that froze no defaults left it, or with some of them. */
  const write = (revision: number, defaults: Record<string, string | null>) => {
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision, sets: two().sets.map((s) => ({ ...s, defaults })) }));
  };

  test("two windows open across the fill: both save with no refusal and no notice, and the older keys stay", async () => {
    // Both windows read at revision 4; then the file is found lacking an action and is completed by the next read.
    const { ["chat.worktrees"]: _new, ...older } = { ...KEY_DEFAULTS, "session.new": "Alt+J" } as Record<string, string | null>;
    write(4, older);
    await ks.loadKeyboardSets();
    const theirs = await other.read();
    assert.equal(theirs.revision, 4, "completing the set is no new revision");
    write(4, older);
    await other.read(); // a third page's read completes it again
    const seen: (string | null)[] = [ks.keyboardNotice()];
    const a = ks.saveKeyboardSets(withKey(ks.keyboardSets()!, "default", "go.usage", "g x"));
    const b = ks.saveKeyboardSets(withKey(ks.keyboardSets()!, "default", "go.agents", "g z")); // queued: not dropped
    await Promise.all([a, b]);
    seen.push(ks.keyboardNotice());
    assert.deepEqual(seen, [null, null]);
    const { revision, document } = await other.read();
    assert.equal(revision, 6);
    const set = document.sets[0]!;
    assert.deepEqual([set.overrides, set.defaults["session.new"], set.defaults["chat.worktrees"]], [{ "go.usage": "g x", "go.agents": "g z" }, "Alt+J", "Alt+W"]);
  });

  test("a window opened before an update saves after it: accepted with no notice, its keys stay, and the new action arrives", async () => {
    // The older Sova: New session is Alt+J, and it has neither Worktrees (Alt+W now) nor Changes (Alt+M now).
    const added = ["chat.worktrees", "chat.changes"];
    const older = { ids: Object.keys(KEY_DEFAULTS).filter((id) => !added.includes(id)), defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" } };
    const before = new Hono();
    registerKeybindingRoutes(before, undefined, older);
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision: 4, sets: [{ id: "default", name: "Default", overrides: { "go.usage": "Alt+M" } }] }));
    server = before;
    await ks.loadKeyboardSets();
    assert.ok(added.every((id) => !(id in ks.keyboardSets()!.sets[0]!.defaults)), "the window knows neither action");
    server = app; // the update; another window's read completes the set
    await other.read();
    await ks.saveKeyboardSets(withKey(ks.keyboardSets()!, "default", "go.agents", "g z"));
    const set = ks.keyboardSets()!.sets[0]!;
    assert.deepEqual(set.overrides, { "go.usage": "Alt+M", "go.agents": "g z" });
    assert.deepEqual([set.defaults["session.new"], set.defaults["chat.worktrees"], set.defaults["chat.changes"]], ["Alt+J", "Alt+W", null], "Changes' key was taken");
    assert.deepEqual([ks.keyboardNotice(), effectiveChord("session.new"), (await other.read()).document], [null, "Alt+J", { sets: [set] }]);
  });
});

describe("a window opened before an update that added an action", () => {
  test("it reads the set the update completed, then gives the new action's key to another: the new action is left with none", async () => {
    // This page is the older release; the server after the update has one more action, on Alt+U.
    const updated = new Hono();
    registerKeybindingRoutes(updated, undefined, { ids: [...Object.keys(KEY_DEFAULTS), "chat.new-thing"], defaults: { ...KEY_DEFAULTS, "chat.new-thing": "Alt+U" } });
    server = updated;
    await ks.loadKeyboardSets(true);
    assert.equal(ks.keyboardSets()!.sets[0]!.defaults["chat.new-thing"], "Alt+U");
    await ks.saveKeyboardSets(setKey(ks.keyboardSets()!, "default", "go.agents", "Alt+U"));
    const onDisk = (JSON.parse(readFileSync(keyboardSetsPath(), "utf8")) as KeyboardSets).sets;
    assert.deepEqual([onDisk[0]!.overrides, onDisk[0]!.defaults["chat.new-thing"]], [{ "go.agents": "Alt+U" }, null]);
    assert.equal(onDisk[1]!.defaults["chat.new-thing"], "Alt+U", "the other set is as it was");
  });
});

describe("the keys this browser remembers", () => {
  const remembered = () => JSON.parse(stored.get(ks.REMEMBERED_KEY)!) as Record<string, unknown>;
  test("every change of the keys in force replaces them: a read, a save, a failed save, a pick", async () => {
    assert.equal(remembered()["session.new"], "Alt+N");
    ks.chooseKeyboardSet("laptop");
    assert.equal(remembered()["session.new"], "Alt+Y");
    const save = ks.saveKeyboardSets(withKey(two(), "laptop", "session.new", "Alt+K"));
    assert.equal(remembered()["session.new"], "Alt+K", "shown at once, remembered at once");
    await save;
    failNextPut = 500;
    await assert.rejects(ks.saveKeyboardSets(withKey(two(), "laptop", "session.new", "Alt+Z")));
    assert.equal(remembered()["session.new"], "Alt+K");
    const { revision } = await other.read();
    await other.save(revision, withKey(two(), "laptop", "session.new", "Alt+X"));
    await ks.loadKeyboardSets(true);
    assert.deepEqual([remembered()["session.new"], effectiveChord("session.new")], ["Alt+X", "Alt+X"]);
    ks.chooseKeyboardSet("default");
    assert.equal(remembered()["session.new"], "Alt+N");
  });
});
