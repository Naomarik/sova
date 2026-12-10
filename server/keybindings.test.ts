// Settings → Keyboard's keyboard sets (server/keybindings.ts, shared/keyboard-sets.ts): the document's rules, and the
// store behind GET/PUT /api/settings/keybindings (default when none is saved, a refused body changes nothing, a
// damaged file is kept aside, a newer one is never written over).
import { scratchAgentDir, dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { Hono } from "hono";
import { checkKeyboardSets, defaultKeyboardSets, isChord, MAX_SETS, type KeyboardSets } from "../shared/keyboard-sets";
import { keyboardSetsPath, registerKeybindingRoutes } from "./keybindings";
import { resetStateFileForTest } from "./state-file";

after(dropScratchAgentDir);

const valid = (): KeyboardSets => ({
  active: "laptop",
  sets: [
    { id: "default", name: "Default", overrides: {} },
    { id: "laptop", name: "Laptop", overrides: { "session.new": "Alt+Y", "sidebar.toggle": null, "go.settings": "g x" } },
  ],
});

describe("the document's rules", () => {
  test("chords: modifiers in order, then a key; one or two steps", () => {
    for (const ok of ["j", "?", "/", "Alt+N", "Mod+K", "Mod+Shift+P", "Mod+Alt+Shift+F5", "Alt+ArrowDown", "Alt+,", "Alt+1", "Mod++", "g s"]) assert.ok(isChord(ok), ok);
    for (const bad of ["", "Shift+Alt+N", "Ctrl+N", "Alt+N+", "Alt+", "g s t", "g  s", " j", "j ", "Alt+N\n", `Alt+${"X".repeat(25)}`, 7, null]) assert.ok(!isChord(bad), JSON.stringify(bad));
  });

  test("a valid document passes as sent, names trimmed", () => {
    const doc = valid();
    doc.sets[1]!.name = "  Laptop  ";
    assert.deepEqual(checkKeyboardSets(doc), { ok: true, value: valid() });
    assert.deepEqual(checkKeyboardSets(defaultKeyboardSets()), { ok: true, value: defaultKeyboardSets() });
  });

  test("each way a document breaks is refused with its own sentence", () => {
    const cases: [string, (d: KeyboardSets & Record<string, unknown>) => void, RegExp][] = [
      ["no sets", (d) => void (d.sets = []), /at least 1/],
      ["too many sets", (d) => void (d.sets = Array.from({ length: MAX_SETS + 1 }, (_, i) => ({ id: `s${i}`, name: `S${i}`, overrides: {} }))), /at most 20/],
      ["active names no set", (d) => void (d.active = "gone"), /active keyboard set/],
      ["a bad id", (d) => void (d.sets[1]!.id = "Laptop!"), /id must be/],
      ["a repeated id", (d) => void (d.sets[1]!.id = "default"), /2 keyboard sets have the id "default"/],
      ["an empty name", (d) => void (d.sets[1]!.name = "   "), /name must be/],
      ["a long name", (d) => void (d.sets[1]!.name = "x".repeat(41)), /name must be/],
      ["a repeated name, case aside", (d) => void (d.sets[1]!.name = "default"), /already a keyboard set called "default"/],
      ["a bad action id", (d) => void (d.sets[1]!.overrides = { "Not An Id": "j" }), /isn't an action id/],
      ["a bad chord", (d) => void (d.sets[1]!.overrides = { "session.new": "Ctrl+Alt+N" }), /isn't a key this page can record/],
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
});

describe("GET and PUT /api/settings/keybindings", () => {
  const app = new Hono();
  registerKeybindingRoutes(app);
  const get = async () => (await app.request("/api/settings/keybindings")).json() as Promise<KeyboardSets>;
  const put = (body: unknown) => app.request("/api/settings/keybindings", { method: "PUT", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });

  test("nothing saved: one Default set with no overrides", async () => {
    assert.equal(existsSync(keyboardSetsPath()), false);
    assert.deepEqual(await get(), defaultKeyboardSets());
  });

  test("a save is what the next read answers, kept with its version", async () => {
    const res = await put(valid());
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), valid());
    assert.deepEqual(await get(), valid());
    assert.equal(JSON.parse(readFileSync(keyboardSetsPath(), "utf8")).version, 1);
  });

  test("a refused body changes nothing", async () => {
    const before = readFileSync(keyboardSetsPath(), "utf8");
    for (const body of ["{not json", { active: "x", sets: [] }, { ...valid(), active: "gone" }]) {
      const res = await put(body);
      assert.equal(res.status, 400);
      assert.equal(typeof ((await res.json()) as { error: string }).error, "string");
    }
    assert.equal(readFileSync(keyboardSetsPath(), "utf8"), before);
  });

  test("a damaged file is kept aside and reads as the default; the next save writes a fresh one", async () => {
    resetStateFileForTest();
    writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 1, active: "nope", sets: [] }));
    assert.deepEqual(await get(), defaultKeyboardSets());
    assert.ok(readdirSync(join(scratchAgentDir, "sova")).some((f) => f.startsWith("keyboard-sets.json.damaged-")));
    assert.equal((await put(valid())).status, 200);
    assert.deepEqual(await get(), valid());
  });

  test("a newer Sova's file is never written over", async () => {
    resetStateFileForTest();
    const newer = JSON.stringify({ version: 2, whatever: true });
    writeFileSync(keyboardSetsPath(), newer);
    assert.deepEqual(await get(), defaultKeyboardSets());
    const res = await put(valid());
    assert.equal(res.status, 409);
    assert.match(((await res.json()) as { error: string }).error, /keyboard-sets\.json was saved by a newer version of Sova .*\.$/);
    assert.equal(readFileSync(keyboardSetsPath(), "utf8"), newer);
    resetStateFileForTest();
  });
});
