// The keys a page opens on (src/lib/keyboard-sets.ts), before the sets load: the ones last in force in this browser,
// kept in localStorage, so a key pressed in the first instant never does a newer default's job. The server never
// answers here; each case loads the module afresh, as a page does.
import assert from "node:assert/strict";
import { after, test } from "node:test";

const stored = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};
const realFetch = globalThis.fetch;
globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
after(() => void (globalThis.fetch = realFetch));

const { defaultChordOf, effectiveChord, firingRows, KEYS, setKeysInForce } = await import("../commands/keys");
type KeyId = import("../commands/keys").KeyId;
let pages = 0;
/** A page opening in this browser with `memory` kept from the last one. */
async function open(memory: unknown): Promise<typeof import("./keyboard-sets")> {
  setKeysInForce(null);
  stored.clear();
  if (memory !== undefined) stored.set("sova:keyboard-keys", typeof memory === "string" ? memory : JSON.stringify(memory));
  const page = (await import(`./keyboard-sets.ts?page=${++pages}`)) as typeof import("./keyboard-sets");
  void page.loadKeyboardSets();
  return page;
}
const alt = (letter: string) => ({ key: letter.toLowerCase(), code: `Key${letter}`, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false });
const fires = (letter: string) => firingRows("document", alt(letter)).map((r) => r.id);

test("the remembered keys are in force at once: the old key acts, the release's default doesn't, an action they lack has none", async () => {
  // Remembered from an older release: New session was Alt+J then, and it had no Worktrees (Alt+W now).
  const table = Object.fromEntries(KEYS.filter((r) => r.rebindable && r.id !== "chat.worktrees").map((r) => [r.id, r.defaultChord]));
  const page = await open({ ...table, "session.new": "Alt+J" });
  assert.equal(page.openedOnRemembered, true);
  assert.deepEqual([fires("J"), fires("N"), fires("W"), fires("M")], [["session.new"], [], [], ["chat.changes"]]);
  assert.deepEqual([effectiveChord("details.toggle", true), effectiveChord("details.toggle", false)], ["Alt+D", "Alt+Shift+D"]);
});

test("nothing remembered, or junk: Sova's defaults", async () => {
  for (const memory of [undefined, "", "{", "null", "7", '"Alt+J"', [], ["Alt+J"], {}, { "no.such-action": "Alt+J" }]) {
    const page = await open(memory);
    assert.equal(page.openedOnRemembered, false, JSON.stringify(memory));
    for (const r of KEYS) for (const mac of [true, false]) assert.equal(effectiveChord(r.id, mac), defaultChordOf(r, mac), `${JSON.stringify(memory)} ${r.id}`);
  }
});

test("a remembered entry that isn't a key is no key, never the release's default", async () => {
  for (const bad of [7, true, {}, [], "Alt+Nonsense", { mac: 1, other: "nope+" }]) {
    await open({ "session.new": bad, "settings.open": "Alt+Y" });
    for (const mac of [true, false]) assert.deepEqual([effectiveChord("session.new" as KeyId, mac), effectiveChord("settings.open", mac)], [null, "Alt+Y"], JSON.stringify(bad));
  }
});
