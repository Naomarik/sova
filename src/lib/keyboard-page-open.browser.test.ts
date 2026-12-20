// Run: pnpm test -- src/lib/keyboard-page-open.browser.test.ts (Solid's reactive build).
// Rule R4's client binding proof for Settings → Keyboard's already-open page (the two `page × opened` places of
// keyboard.sets and keyboard.set): Solid's reactive (browser) build, a stand-in localStorage, no DOM. A reactive read of
// the key table (src/commands/keys.ts effectiveChord) held before the save stands for the already-open page and is read
// again after a save through the screen's own immediate form (src/lib/settings-forms/keyboard.ts): the page's key table
// follows the save at once, with no reload. A page that kept its first read fails here. The proof's in-process handles
// (server/settings-proof/bindings/keyboard.test.helper.ts) read the same table again; this is the reactive proof.
// Time (R6): under 0.2 s fresh (in-process signals and one form, no app or browser start).
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const store = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};

const solid = await import("solid-js");
const ks = await import("./keyboard-sets");
const keys = await import("../commands/keys");
const { makeKeyboardForm } = await import("./settings-forms/keyboard");
const { plainCells } = await import("./settings-kit/cells");

type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };

/** A stand-in route for the sets: reads answer with the current document; a PUT replaces it. */
function route(sets: KSet[]) {
  const s = { sets, revision: 0, gets: 0, puts: 0 };
  const t = async (path: string, init?: RequestInit) => {
    if (path !== "/api/settings/keybindings") return new Response("no route", { status: 404 });
    if (!init?.method || init.method === "GET") {
      s.gets++;
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    if (init.method === "PUT") {
      s.puts++;
      const body = JSON.parse(String(init.body)) as { revision: number; document: { sets: KSet[] } };
      s.sets = body.document.sets;
      s.revision++;
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t: t as import("../../shared/settings-kit").Transport };
}

/** A reactive read of one row's key in the open page, held from now until `dispose`. */
function openPage(row: "session.new"): { seen: (string | null)[]; dispose: () => void } {
  const seen: (string | null)[] = [];
  const dispose = solid.createRoot((dispose) => {
    solid.createRenderEffect(() => {
      seen.push(keys.effectiveChord(row));
    });
    return dispose;
  });
  return { seen, dispose };
}
const last = (seen: (string | null)[]) => seen[seen.length - 1] ?? null;

test("keyboard.sets × page × opened: a page already open follows a saved key at once (its key table, held before the save)", async () => {
  store.clear();
  ks.forgetPick();
  ks.applyKeyboardSetsAnswer({ state: "ok", revision: 0, document: { sets: [{ id: "default", name: "Default", defaults: {}, overrides: {} }] } });
  const { s, t } = route([{ id: "default", name: "Default", defaults: {}, overrides: {} }]);
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  const page = openPage("session.new");
  const before = last(page.seen);
  assert.equal(before, keys.defaultChordOf(keys.keyRow("session.new")), "the open page starts on Sova's default");
  const field = form.field("keyboard.sets" as never) as unknown as { pick(v: unknown): void };
  field.pick([{ id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+J" } }]);
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.equal(s.puts, 1);
  assert.equal(last(page.seen), "Alt+J", "the already-open page's key table follows the save at once, no reload");
  assert.equal(JSON.parse(store.get("sova:keyboard-keys")!)["session.new"], "Alt+J", "and the keys remembered for the next page follow");
  page.dispose();
});

test("keyboard.set × page × opened: a page already open follows this browser's pick at once, with no request", async () => {
  store.clear();
  ks.forgetPick();
  const sets: KSet[] = [
    { id: "default", name: "Default", defaults: {}, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } },
  ];
  const { s, t } = route(sets);
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  const page = openPage("session.new");
  const before = last(page.seen);
  assert.equal(before, keys.defaultChordOf(keys.keyRow("session.new")), "the first set is in force");
  const pick = form.field("keyboard.set" as never) as unknown as { pick(v: unknown): void };
  pick.pick({ id: "laptop", name: "Laptop" });
  const out = await form.save();
  assert.equal(out.status, "saved");
  assert.deepEqual([s.gets, s.puts], [1, 0], "a pick change sends no request");
  assert.equal(last(page.seen), "Alt+Y", "the already-open page's key table follows the pick at once");
  assert.equal(JSON.parse(store.get("sova:keyboard-keys")!)["session.new"], "Alt+Y");
  page.dispose();
});
