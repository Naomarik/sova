// Settings → Keyboard's keyboard sets (server/keybindings.ts, shared/keyboard-sets.ts): the document's rules, and the
// store behind GET/PUT /api/settings/keybindings (default when none is saved, each save one revision on, an
// out-of-date save refused with the saved document, a refused body changes nothing, a damaged file is kept aside and
// said once, a newer one is said and never written over, a version 1 file read without its `active`, a body over 4 MB
// refused unread).
import { scratchAgentDir, dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { Hono } from "hono";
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
import { keyboardSetsPath, registerKeybindingRoutes } from "./keybindings";
import { resetStateFileForTest } from "./state-file";

after(dropScratchAgentDir);

const valid = (): KeyboardSets => ({
  sets: [
    { id: "default", name: "Default", defaults: {}, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: { "session.new": "Alt+N", "session.archive": null, "details.toggle": { mac: "Alt+D", other: null } }, overrides: { "session.new": "Alt+Y", "sidebar.toggle": null, "go.settings": "g x" } },
  ],
});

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
  const app = new Hono();
  registerKeybindingRoutes(app);
  const get = async () => (await app.request("/api/settings/keybindings")).json() as Promise<KeyboardSetsAnswer>;
  const put = (body: unknown) => app.request("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const save = (revision: number, document: KeyboardSets = valid()) => put({ revision, document });
  const fresh = () => {
    resetStateFileForTest();
    rmSync(keyboardSetsPath(), { force: true });
  };
  beforeEach(fresh);

  test("nothing saved: one Default set with no overrides, revision 0", async () => {
    assert.equal(existsSync(keyboardSetsPath()), false);
    assert.deepEqual(await get(), { state: "ok", revision: 0, document: defaultKeyboardSets() });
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
    const other = defaultKeyboardSets();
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
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision: 3, sets: [] }));
    assert.deepEqual(await get(), { state: "damaged", revision: 0, document: defaultKeyboardSets() });
    assert.ok(readdirSync(join(scratchAgentDir, "sova")).some((f) => f.startsWith("keyboard-sets.json.damaged-")));
    assert.deepEqual(await get(), { state: "ok", revision: 0, document: defaultKeyboardSets() });
    assert.equal((await save(0)).status, 200);
    assert.deepEqual(await get(), { state: "ok", revision: 1, document: valid() });
  });

  test("a newer Sova's file is said, shown as the default, and never written over", async () => {
    const newer = JSON.stringify({ version: 3, whatever: true });
    writeFileSync(keyboardSetsPath(), newer);
    assert.deepEqual(await get(), { state: "newer", revision: 0, document: defaultKeyboardSets() });
    for (const revision of [0, 1]) {
      const res = await save(revision);
      assert.equal(res.status, 409);
      const body = (await res.json()) as KeyboardSetsRefusal;
      assert.equal(body.code, "newer");
      assert.deepEqual(body.document, defaultKeyboardSets());
    }
    assert.equal(readFileSync(keyboardSetsPath(), "utf8"), newer);
  });

  test("a version 1 file reads at revision 0 without its `active`, and the next save writes version 2", async () => {
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 1, active: "laptop", ...valid() }));
    assert.deepEqual(await get(), { state: "ok", revision: 0, document: valid() });
    assert.equal((await save(0)).status, 200);
    const file = JSON.parse(readFileSync(keyboardSetsPath(), "utf8"));
    assert.deepEqual([file.version, file.revision, "active" in file], [2, 1, false]);
  });
});
