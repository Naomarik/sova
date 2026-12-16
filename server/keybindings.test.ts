// Settings → Keyboard's keyboard sets (server/keybindings.ts, shared/keyboard-sets.ts): the document's rules, and the
// store behind GET/PUT /api/settings/keybindings (default when none is saved, each save one revision on, an
// out-of-date save refused with the saved document, a refused body changes nothing, a damaged file is kept aside and
// said once, a newer one is said and never written over, a version 1 file read without its `active`, a body over 4 MB
// refused unread), each set completed with the defaults it has not frozen yet by the read that finds it so. Which
// default an action gets: server/keyboard-fill.test.ts.
import { scratchAgentDir, dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { Hono } from "hono";
import { KEY_DEFAULTS, type DefaultChord } from "../shared/key-defaults";
import {
  checkKeyboardSets,
  defaultKeyboardSets,
  isChord,
  KEYBOARD_SETS_MAX_BYTES,
  MAX_DEFAULTS,
  MAX_OVERRIDES,
  MAX_SETS,
  type KeyboardSets,
  type KeyboardSetsAnswer,
  type KeyboardSetsRefusal,
} from "../shared/keyboard-sets";
import type { KeyRelease } from "./keyboard-fill";
import { keyboardSetsPath, registerKeybindingRoutes } from "./keybindings";
import { resetStateFileForTest, setStateFileIoForTest } from "./state-file";

after(dropScratchAgentDir);

/** The release the routes run here, and what a set freezes from it. */
const RELEASE: KeyRelease = {
  ids: ["session.new", "session.archive", "details.toggle"],
  defaults: { "session.new": "Alt+N", "session.archive": null, "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } },
};
const frozen = (): Record<string, DefaultChord> => ({ "session.new": "Alt+N", "session.archive": null, "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" } });
const starter = (): KeyboardSets => ({ sets: [{ id: "default", name: "Default", defaults: frozen(), overrides: {} }] });
const valid = (): KeyboardSets => ({
  sets: [
    { id: "default", name: "Default", defaults: frozen(), overrides: {} },
    { id: "laptop", name: "Laptop", defaults: frozen(), overrides: { "session.new": "Alt+Y", "sidebar.toggle": null, "go.settings": "g x" } },
  ],
});
/** `valid()` as a page that read it before anything was frozen has it. */
const unfrozen = (): KeyboardSets => ({ sets: valid().sets.map((s) => ({ ...s, defaults: {} })) });

describe("the document's rules", () => {
  test("chords: modifiers in order, then a key; one or two steps", () => {
    for (const ok of ["j", "?", "/", "Alt+N", "Mod+K", "Mod+Shift+P", "Mod+Alt+Shift+F5", "Alt+ArrowDown", "Alt+,", "Alt+1", "Mod++", "g s", "Alt+é", "Alt+ß"]) assert.ok(isChord(ok), ok);
    for (const bad of ["", "Shift+Alt+N", "Ctrl+N", "Alt+N+", "Alt+", "g s t", "g  s", " j", "j ", "Alt+N\n", `Alt+${"X".repeat(25)}`, 7, null]) assert.ok(!isChord(bad), JSON.stringify(bad));
  });

  test("a chord with an invisible character in it is refused, whatever the character", () => {
    // Control (C0, DEL, C1), format (zero-width space/joiner, bidi marks, BOM, soft hyphen) and private-use characters:
    // each refused alone as a key, inside a key, and in a sequence's second step.
    const invisible = ["\u0000", "\u0001", "\u001b", "\u007f", "\u0085", "\u009f", "\u00ad", "\u200b", "\u200d", "\u200e", "\u202e", "\u2066", "\ufeff", "\ue000"];
    for (const ch of invisible) {
      const name = `U+${ch.codePointAt(0)!.toString(16).padStart(4, "0")}`;
      for (const chord of [ch, `Alt+${ch}`, `Alt+N${ch}`, `Alt+G ${ch}`, `Alt+G s${ch}`]) assert.ok(!isChord(chord), `${name} in ${JSON.stringify(chord)}`);
    }
  });

  test("a valid document passes as sent, names trimmed; an old `active` is dropped", () => {
    const doc = valid();
    doc.sets[1]!.name = "  Laptop  ";
    assert.deepEqual(checkKeyboardSets(doc), { ok: true, value: valid() });
    assert.deepEqual(checkKeyboardSets(defaultKeyboardSets()), { ok: true, value: defaultKeyboardSets() });
    assert.deepEqual(checkKeyboardSets({ ...valid(), active: "laptop" }), { ok: true, value: valid() });
    // A set saved before defaults were frozen reads as having none.
    const { defaults: _none, ...bare } = valid().sets[0]!;
    assert.deepEqual(checkKeyboardSets({ sets: [bare] }), { ok: true, value: defaultKeyboardSets() });
  });

  test("each way a document breaks is refused with its own sentence", () => {
    const cases: [string, (d: KeyboardSets & Record<string, unknown>) => void, RegExp][] = [
      ["no sets", (d) => void (d.sets = []), /at least 1/],
      ["too many sets", (d) => void (d.sets = Array.from({ length: MAX_SETS + 1 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, defaults: {}, overrides: {} }))), /at most 20/],
      ["a bad id", (d) => void (d.sets[1]!.id = "Laptop!"), /id must be/],
      ["a repeated id", (d) => void (d.sets[1]!.id = "default"), /2 keyboard sets have the id "default"/],
      ["an empty name", (d) => void (d.sets[1]!.name = "   "), /name must be/],
      ["a long name", (d) => void (d.sets[1]!.name = "x".repeat(41)), /name must be/],
      ["a repeated name, case aside", (d) => void (d.sets[1]!.name = "default"), /already a keyboard set called "default"/],
      ["a bad action id", (d) => void (d.sets[1]!.overrides = { "Not An Id": "j" }), /isn't an action id/],
      ["a bad chord", (d) => void (d.sets[1]!.overrides = { "session.new": "Ctrl+Alt+N" }), /isn't a key this page can record/],
      ["an invisible character in a chord", (d) => void (d.sets[1]!.overrides = { "session.new": "Alt+\u200bN" }), /isn't a key this page can record/],
      ["a bad action id among the defaults", (d) => void (d.sets[1]!.defaults = { "Not An Id": "j" }), /"Not An Id" isn't an action id/],
      ["a bad default", (d) => void (d.sets[1]!.defaults = { "session.new": "Ctrl+N" }), /default key for session\.new isn't a key/],
      ["a bad default on a Mac", (d) => void (d.sets[1]!.defaults = { "session.new": { mac: "Ctrl+N", other: "Alt+N" } }), /default key for session\.new isn't a key/],
      ["a bad default elsewhere", (d) => void (d.sets[1]!.defaults = { "session.new": { mac: null, other: "Alt+\u200bN" } }), /default key for session\.new isn't a key/],
      ["a default for one system only", (d) => void (d.sets[1]!.defaults = { "session.new": { mac: "Alt+N" } as never }), /default key for session\.new isn't a key/],
      ["too many defaults", (d) => void (d.sets[1]!.defaults = Object.fromEntries(Array.from({ length: MAX_DEFAULTS + 1 }, (_, i) => [`a.${i}`, null]))), /at most 200 default keys/],
      ["defaults not an object", (d) => void ((d.sets[1] as unknown as Record<string, unknown>).defaults = ["j"]), /defaults must be/],
      ["overrides not an object", (d) => void ((d.sets[1] as unknown as Record<string, unknown>).overrides = ["j"]), /overrides must be/],
    ];
    for (const [what, breakIt, why] of cases) {
      const d = valid() as KeyboardSets & Record<string, unknown>;
      breakIt(d);
      const r = checkKeyboardSets(d);
      assert.ok(!r.ok && why.test(r.why), `${what}: ${JSON.stringify(r)}`);
    }
    for (const notDoc of [null, [], "x", 1]) assert.equal(checkKeyboardSets(notDoc).ok, false);
  });

  test("the size cap sits above the largest document the check accepts", () => {
    // Every limit at its maximum: 20 sets of 200 chosen keys and 200 defaults that differ by system, 64-character action
    // ids, and chords whose 48 key characters take three bytes each (the most one takes within a chord's length).
    const longest = `Mod+Alt+Shift+${"あ".repeat(24)} Mod+Alt+Shift+${"い".repeat(24)}`;
    assert.ok(isChord(longest));
    for (const longer of [longest.replace("あ", "ああ"), longest.replace("い", "いい")]) assert.ok(!isChord(longer));
    const action = (i: number) => `a.${String(i).padStart(3, "0")}${"b".repeat(59)}`;
    assert.equal(action(0).length, 64);
    const sets = Array.from({ length: MAX_SETS }, (_, s) => ({
      id: `${"s".repeat(37)}${String(s).padStart(3, "0")}`,
      name: `${"名".repeat(37)}${String(s).padStart(3, "0")}`,
      defaults: Object.fromEntries(Array.from({ length: MAX_DEFAULTS }, (_, i) => [action(i), { mac: longest, other: longest }])),
      overrides: Object.fromEntries(Array.from({ length: MAX_OVERRIDES }, (_, i) => [action(i), longest])),
    }));
    const biggest = { revision: Number.MAX_SAFE_INTEGER, document: { sets } };
    assert.ok(checkKeyboardSets(biggest.document).ok);
    const bytes = new TextEncoder().encode(JSON.stringify(biggest, null, 2)).length;
    assert.ok(bytes < KEYBOARD_SETS_MAX_BYTES, `the largest accepted save is ${bytes} bytes, over the ${KEYBOARD_SETS_MAX_BYTES} cap`);
  });
});

describe("GET and PUT /api/settings/keybindings", () => {
  const serve = (release?: KeyRelease) => {
    const app = new Hono();
    registerKeybindingRoutes(app, undefined, release);
    return app;
  };
  const app = serve(RELEASE);
  const get = async (from = app) => (await from.request("/api/settings/keybindings")).json() as Promise<KeyboardSetsAnswer>;
  const put = (body: unknown, to = app) => to.request("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const save = (revision: number, document: KeyboardSets = valid()) => put({ revision, document });
  const fresh = () => {
    resetStateFileForTest();
    rmSync(keyboardSetsPath(), { force: true });
  };
  const onDisk = () => readFileSync(keyboardSetsPath(), "utf8");
  const damagedCopies = () => readdirSync(join(scratchAgentDir, "sova")).filter((f) => f.startsWith("keyboard-sets.json.damaged-"));
  beforeEach(fresh);
  afterEach(() => setStateFileIoForTest(null));

  test("nothing saved: one Default set with no chosen key and every default frozen, saved by the read at revision 0", async () => {
    assert.equal(existsSync(keyboardSetsPath()), false);
    assert.deepEqual(await get(), { state: "ok", revision: 0, document: starter() });
    assert.deepEqual(JSON.parse(onDisk()), { version: 2, revision: 0, sets: starter().sets });
  });

  test("the running Sova freezes shared/key-defaults, whole", async () => {
    assert.deepEqual((await get(serve())).document.sets[0]!.defaults, { ...KEY_DEFAULTS });
  });

  test("each save is what the next read answers, one revision on, kept with its version and no `active`", async () => {
    const res = await save(0);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { state: "ok", revision: 1, document: valid() });
    assert.deepEqual(await get(), { state: "ok", revision: 1, document: valid() });
    assert.equal((await save(1)).status, 200);
    assert.equal((await get()).revision, 2);
    const file = JSON.parse(readFileSync(keyboardSetsPath(), "utf8"));
    assert.deepEqual(Object.keys(file).sort(), ["revision", "sets", "version"]);
    assert.deepEqual([file.version, file.revision], [2, 2]);
  });

  test("a save from an out-of-date read is refused with the saved document, and changes nothing", async () => {
    // Two windows read revision 0; the first saves; the second's save carries revision 0.
    assert.equal((await save(0)).status, 200);
    const before = readFileSync(keyboardSetsPath(), "utf8");
    const other = starter();
    for (const revision of [0, 2, 99]) {
      const res = await save(revision, other);
      assert.equal(res.status, 409, `revision ${revision}`);
      const body = (await res.json()) as KeyboardSetsRefusal;
      assert.equal(body.code, "stale");
      assert.deepEqual([body.revision, body.document], [1, valid()]);
      assert.equal(typeof body.error, "string");
    }
    assert.equal(readFileSync(keyboardSetsPath(), "utf8"), before);
  });

  test("picking a set saves nothing, so another window's save at the revision both read is accepted", async () => {
    // The pick lives in each browser (src/lib/keyboard-sets): no route takes it, and the document has no place for it.
    assert.equal((await save(0)).status, 200);
    const read = await get();
    // Window A picks "laptop": nothing reaches the server. Window B saves a key edit at the revision both read.
    const edited = valid();
    edited.sets[0]!.overrides = { "session.new": "Alt+J" };
    const res = await save(read.revision, edited);
    assert.equal(res.status, 200);
    assert.deepEqual(await get(), { state: "ok", revision: read.revision + 1, document: edited });
  });

  test("a refused body changes nothing", async () => {
    assert.equal((await save(0)).status, 200);
    const before = readFileSync(keyboardSetsPath(), "utf8");
    for (const body of ["{not json", { sets: [] }, valid(), { revision: "1", document: valid() }, { revision: -1, document: valid() }, { revision: 1, document: { sets: [] } }]) {
      const res = await put(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof ((await res.json()) as { error: string }).error, "string");
    }
    assert.equal(readFileSync(keyboardSetsPath(), "utf8"), before);
  });

  test("a body over 4 MB is refused unread, and changes nothing", async () => {
    const big = JSON.stringify({ revision: 0, document: valid(), pad: "x".repeat(KEYBOARD_SETS_MAX_BYTES) });
    const res = await put(big);
    assert.equal(res.status, 413);
    assert.match(((await res.json()) as { error: string }).error, /4 MB/);
    assert.equal(existsSync(keyboardSetsPath()), false);
  });

  test("a damaged file is kept aside and said once; the default is shown and the next save writes a fresh one", async () => {
    const damaged = JSON.stringify({ version: 2, revision: 3, sets: [] });
    writeFileSync(keyboardSetsPath(), damaged);
    const before = damagedCopies();
    assert.deepEqual(await get(), { state: "damaged", revision: 0, document: defaultKeyboardSets() });
    const aside = damagedCopies().filter((f) => !before.includes(f));
    assert.deepEqual(aside.map((f) => readFileSync(join(scratchAgentDir, "sova", f), "utf8")), [damaged]);
    assert.equal(existsSync(keyboardSetsPath()), false, "the read that found it damaged writes nothing in its place");
    assert.deepEqual(await get(), { state: "ok", revision: 0, document: starter() });
    assert.equal((await save(0)).status, 200);
    assert.deepEqual(await get(), { state: "ok", revision: 1, document: valid() });
  });

  /** Puts `text` in the file, dated long ago; the check that nothing has touched it since. */
  const leftAlone = (text: string) => {
    writeFileSync(keyboardSetsPath(), text);
    utimesSync(keyboardSetsPath(), 1000, 1000);
    return () => assert.deepEqual([onDisk(), statSync(keyboardSetsPath()).mtimeMs], [text, 1_000_000]);
  };

  test("a newer Sova's file is said, shown as the default, and never written over or completed", async () => {
    const untouched = leftAlone(JSON.stringify({ version: 3, sets: unfrozen().sets }));
    assert.deepEqual(await get(), { state: "newer", revision: 0, document: defaultKeyboardSets() });
    for (const revision of [0, 1]) {
      const res = await save(revision);
      assert.equal(res.status, 409);
      const body = (await res.json()) as KeyboardSetsRefusal;
      assert.equal(body.code, "newer");
      assert.deepEqual(body.document, defaultKeyboardSets());
    }
    untouched();
  });

  test("a damaged file that can't be kept aside is never written over or completed", async () => {
    const untouched = leftAlone(JSON.stringify({ version: 2, revision: 3, sets: [] }));
    setStateFileIoForTest({
      renameSync: () => {
        throw new Error("EACCES: no");
      },
    });
    for (let i = 0; i < 2; i++) assert.deepEqual(await get(), { state: "damaged", revision: 0, document: defaultKeyboardSets() });
    assert.equal((await save(0)).status, 503);
    untouched();
  });

  test("a file that can't be read is never written over or completed: the read and the save both say so", async () => {
    mkdirSync(keyboardSetsPath()); // reading a folder fails, whoever runs this
    try {
      assert.equal((await app.request("/api/settings/keybindings")).status, 503);
      assert.equal((await save(0)).status, 503);
      assert.deepEqual(readdirSync(keyboardSetsPath()), []);
    } finally {
      rmSync(keyboardSetsPath(), { recursive: true });
    }
  });

  test("a file from before defaults were frozen is completed by its first read, at its own revision, and written once", async () => {
    const bare = unfrozen().sets.map(({ defaults: _none, ...s }) => s);
    for (const [file, revision] of [
      [{ version: 2, revision: 4, sets: bare }, 4],
      [{ version: 1, active: "laptop", sets: bare }, 0],
    ] as const) {
      fresh();
      writeFileSync(keyboardSetsPath(), JSON.stringify(file));
      assert.deepEqual(await get(), { state: "ok", revision, document: valid() });
      assert.deepEqual(JSON.parse(onDisk()), { version: 2, revision, sets: valid().sets });
      const untouched = leftAlone(onDisk());
      assert.deepEqual(await get(), { state: "ok", revision, document: valid() });
      untouched();
    }
  });

  // The release after RELEASE: New session moved onto the key Laptop gave it, Session details moved, and two new
  // actions, one on a free key, one on New session's old key.
  const LATER: KeyRelease = {
    ids: [...RELEASE.ids, "chat.free", "chat.taken"],
    defaults: { "session.new": "Alt+Y", "session.archive": null, "details.toggle": "Alt+I", "chat.free": "Alt+U", "chat.taken": "Alt+N" },
  };
  const afterUpdate = (): KeyboardSets => {
    const [first, laptop] = valid().sets as [KeyboardSets["sets"][0], KeyboardSets["sets"][0]];
    return {
      sets: [
        { ...first, defaults: { ...frozen(), "chat.free": "Alt+U", "chat.taken": null } },
        { ...laptop, defaults: { ...frozen(), "chat.free": "Alt+U", "chat.taken": "Alt+N" } }, // New session has Alt+Y there
      ],
    };
  };

  test("an update that moves defaults moves no saved key, and adds its new actions at the same revision", async () => {
    assert.equal((await save(0)).status, 200);
    assert.deepEqual(await get(serve(LATER)), { state: "ok", revision: 1, document: afterUpdate() });
    assert.deepEqual(JSON.parse(onDisk()).sets, afterUpdate().sets);
  });

  test("two windows opened before a first fill: one save is accepted, the other refused with the filled sets, then accepted", async () => {
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision: 0, sets: unfrozen().sets }));
    await get(); // the fill, after both read revision 0
    const a = unfrozen();
    a.sets[0]!.overrides = { "session.new": "Alt+J" };
    const aSaved = valid();
    aSaved.sets[0]!.overrides = { "session.new": "Alt+J" };
    const first = await save(0, a);
    assert.deepEqual([first.status, await first.json()], [200, { state: "ok", revision: 1, document: aSaved }]);
    const second = await save(0, unfrozen());
    const refusal = (await second.json()) as KeyboardSetsRefusal;
    assert.deepEqual([second.status, refusal.code, refusal.revision, refusal.document], [409, "stale", 1, aSaved]);
    assert.equal((await save(1, valid())).status, 200);
    assert.deepEqual(await get(), { state: "ok", revision: 2, document: valid() });
  });

  test("a window opened before the fill, saving after an update moved defaults, keeps the keys the sets froze", async () => {
    assert.equal((await save(0)).status, 200);
    const later = serve(LATER);
    const res = await put({ revision: 1, document: unfrozen() }, later);
    assert.deepEqual([res.status, await res.json()], [200, { state: "ok", revision: 2, document: afterUpdate() }]);
    assert.deepEqual(JSON.parse(onDisk()).sets, afterUpdate().sets);
  });

  test("a save with as many defaults as a set may hold, none of them known here, leaves a file the next read takes", async () => {
    const before = damagedCopies();
    const full = starter();
    full.sets[0]!.defaults = Object.fromEntries(Array.from({ length: MAX_DEFAULTS }, (_, i) => [`newer.a${i}`, null]));
    const res = await save(0, full);
    assert.equal(res.status, 200);
    assert.deepEqual(await get(), await res.json());
    assert.deepEqual(damagedCopies(), before);
  });

  test("a fill that can't be written still answers the filled sets, is logged once, and is written by a later read", async () => {
    const file = JSON.stringify({ version: 2, revision: 4, sets: unfrozen().sets });
    writeFileSync(keyboardSetsPath(), file);
    const logged: string[] = [];
    const warn = console.warn;
    console.warn = (line: string) => void logged.push(line);
    try {
      setStateFileIoForTest({
        openSync: (f) => {
          throw new Error(`EROFS: read-only file system, open '${f}'`);
        },
      });
      for (let i = 0; i < 3; i++) assert.deepEqual(await get(), { state: "ok", revision: 4, document: valid() });
    } finally {
      console.warn = warn;
    }
    assert.equal(onDisk(), file);
    assert.equal(logged.length, 1, logged.join("\n"));
    assert.match(logged[0]!, /couldn't save the default keys .*EROFS/);
    setStateFileIoForTest(null);
    assert.deepEqual(await get(), { state: "ok", revision: 4, document: valid() });
    assert.deepEqual(JSON.parse(onDisk()), { version: 2, revision: 4, sets: valid().sets });
  });
});
