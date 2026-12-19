// Run: pnpm test -- src/lib/keyboard-sets-r7.test.ts
// R7 replacements for the retired src/lib/keyboard-sets-saving.test.ts (desk 6 S5): the live read/pick/undo paths
// that suite held, through the screen's own immediate form (src/lib/settings-forms/keyboard.ts) or the client source
// (src/lib/keyboard-sets.ts), never the removed module save path. The Undo/Reset All Keys actions are exercised
// through the live factory in src/lib/settings-kit-keyboard.test.ts.
// Time (R6): under 1 s fresh (in-process forms and routes; no app, browser or SSR compile).
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, test } from "node:test";
import { Hono } from "hono";
import { dropScratchAgentDir } from "../../server/testing/scratch-agent-dir";
import { keyboardSetsPath, registerKeybindingRoutes } from "../../server/keybindings";
import { resetStateFileForTest } from "../../server/state-file";
import { KEY_DEFAULTS } from "../../shared/key-defaults";
import { defaultKeyboardSets, type KeyboardSets } from "../../shared/keyboard-sets";

after(dropScratchAgentDir);

const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};

const ks = await import("./keyboard-sets");
const keys = await import("../commands/keys");
const { makeKeyboardForm } = await import("./settings-forms/keyboard");
const { plainCells } = await import("./settings-kit/cells");

type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
const DEFAULT: KSet = { id: "default", name: "Default", defaults: {}, overrides: {} };
const LAPTOP: KSet = { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } };
const withOverride = (id: string, chord: string): KSet[] => [{ ...DEFAULT, overrides: { [id]: chord } }];
const field = (form: unknown, id: string) => (form as { field(id: never): { pick(v: unknown): void; value(): unknown } }).field(id as never);
const remembered = (id = "session.new"): string | null => {
  const raw = stored.get("sova:keyboard-keys");
  if (!raw) return null;
  const table = JSON.parse(raw) as Record<string, unknown>;
  const v = table[id];
  return typeof v === "string" ? v : null;
};

/** A stand-in route whose GET answer and PUT answer the test controls. */
function server(init: { sets?: KSet[]; revision?: number; getAnswer?: () => unknown; putAnswer?: (body: { revision: number; document: { sets: KSet[] } }) => Response } = {}) {
  const s = { sets: (init.sets ?? [DEFAULT]) as KSet[], revision: init.revision ?? 0, gets: 0, puts: 0 };
  const t = async (path: string, req?: RequestInit) => {
    if (path !== "/api/settings/keybindings") return new Response("no route", { status: 404 });
    if (!req?.method || req.method === "GET") {
      s.gets++;
      if (init.getAnswer) return Response.json(init.getAnswer());
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    if (req.method === "PUT") {
      s.puts++;
      const body = JSON.parse(String(req.body)) as { revision: number; document: { sets: KSet[] } };
      if (init.putAnswer) return init.putAnswer(body);
      s.sets = body.document.sets;
      s.revision++;
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t: t as import("../../shared/settings-kit").Transport };
}

async function fresh(): Promise<void> {
  stored.clear();
  ks.forgetPick();
  ks.setKeyboardNotice(null);
  ks.applyKeyboardSetsAnswer({ state: "ok", revision: 0, document: { sets: [DEFAULT, LAPTOP] as KSet[] } as unknown as KeyboardSets });
}

test("R7: a pick another window deleted falls back to the first set and says so (fellBackLine)", async () => {
  await fresh();
  const { s, t } = server({ sets: [DEFAULT, LAPTOP] });
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  assert.equal(ks.currentPick()?.id, "laptop");
  s.sets = [DEFAULT];
  s.revision = 1;
  const after = makeKeyboardForm(t, plainCells);
  await after.load();
  assert.equal(ks.currentPick(), null, "the browser falls back to the first set");
  assert.equal(ks.activeSetId(), "default");
  assert.equal(ks.keyboardNotice(), ks.fellBackLine("Laptop", "Default"), "and the page says so today's words");
  assert.equal(stored.has(ks.KEYBOARD_SET_KEY), false, "the deleted pick is gone from this browser");
});

test("R7: a read answered after a save started is dropped, and a read while a save waits sends no request", async () => {
  await fresh();
  const realFetch = globalThis.fetch;
  const { s, t } = server({ sets: [DEFAULT] });
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  let held: ((r: Response) => void) | null = null;
  let fetches = 0;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!init?.method || init.method === "GET") {
      fetches++;
      return new Promise<Response>((resolve) => (held = resolve));
    }
    return new Response("{}");
  }) as typeof fetch;
  try {
    // Window's read answers the server at the old revision 0, held back while the form saves revision 1.
    const late = ks.loadKeyboardSets(true);
    for (let i = 0; i < 40 && !held; i++) await new Promise((r) => setTimeout(r, 1));
    assert.equal(fetches, 1);
    field(form, "keyboard.sets").pick(withOverride("session.new", "Alt+J"));
    const out = await form.save();
    assert.equal(out.status, "saved");
    assert.equal(s.puts, 1);
    held!(Response.json({ state: "ok", revision: 0, document: { sets: [DEFAULT] } }));
    await late;
    assert.deepEqual(ks.confirmedSets()?.document.sets, withOverride("session.new", "Alt+J"), "the late read's older keys are not shown");
    assert.equal(ks.confirmedSets()?.revision, 1);

    // While a PUT waits, a background read is not sent at all.
    const putGate = server({
      sets: [DEFAULT],
      putAnswer: (body) => {
        s.sets = body.document.sets;
        s.revision++;
        return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
      },
    });
    void putGate;
    let releasePut!: () => void;
    const gate = new Promise<void>((r) => (releasePut = r));
    const heldT = (async (_path: string, init?: RequestInit) => {
      if (init?.method === "PUT") {
        await gate;
        return Response.json({ state: "ok", revision: 9, document: { sets: withOverride("session.new", "Alt+K") } });
      }
      return Response.json({ state: "ok", revision: 8, document: { sets: [DEFAULT] } });
    }) as import("../../shared/settings-kit").Transport;
    const form2 = makeKeyboardForm(heldT, plainCells);
    await form2.load();
    const before = fetches;
    field(form2, "keyboard.sets").pick(withOverride("session.new", "Alt+K"));
    for (let i = 0; i < 40 && ks.confirmedSets()?.revision !== 8; i++) await new Promise((r) => setTimeout(r, 1));
    await new Promise((r) => setTimeout(r, 5));
    const during = await ks.loadKeyboardSets(true);
    assert.equal(fetches, before, "a read while a save waits is not sent");
    assert.equal(during?.sets.length, 1);
    releasePut();
    await form2.save();
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("R7: a damaged file's notice stays after the next read; a newer file shows defaults without touching the browser's pick or remembered keys, and the update brings the set back at once", async () => {
  await fresh();
  // Damaged first, then a plain ok read: the damaged notice stays until dismissed or replaced.
  let answer: unknown = { state: "damaged", revision: 0, document: { sets: [DEFAULT] } };
  const t = (async (path: string) => {
    if (path !== "/api/settings/keybindings") return new Response("no route", { status: 404 });
    return Response.json(answer);
  }) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  assert.equal(ks.keyboardNotice(), ks.DAMAGED_LINE);
  answer = { state: "ok", revision: 1, document: { sets: [DEFAULT] } };
  await form.load();
  assert.equal(ks.keyboardNotice(), ks.DAMAGED_LINE, "the damaged notice persists after the next read");

  // Laptop picked with remembered keys, then a newer Sova's file: defaults stand in, remembered keys and pick stay.
  await fresh();
  ks.writePickChoice({ id: "laptop", name: "Laptop" });
  assert.equal(keys.effectiveChord("session.new"), "Alt+Y");
  assert.equal(remembered(), "Alt+Y");
  let newerAnswer: unknown = { state: "newer", revision: 0, document: { sets: [DEFAULT] } };
  const tNewer = (async (path: string) => (path === "/api/settings/keybindings" ? Response.json(newerAnswer) : new Response("no route", { status: 404 }))) as import("../../shared/settings-kit").Transport;
  const formNewer = makeKeyboardForm(tNewer, plainCells);
  await formNewer.load();
  assert.equal(ks.keysReadOnly(), true);
  assert.equal(ks.activeSetId(), "default", "the defaults stand in while the file is newer");
  assert.equal(keys.effectiveChord("session.new"), keys.defaultChordOf(keys.keyRow("session.new")));
  assert.equal(remembered(), "Alt+Y", "the newer stand-in never overwrites the browser's remembered keys");
  assert.equal(ks.currentPick()?.id, "laptop", "the pick waits for the update");
  // Updated Sova: the browser is on its picked set again, from the first instant.
  newerAnswer = { state: "ok", revision: 5, document: { sets: [DEFAULT, LAPTOP] } };
  const formUpdated = makeKeyboardForm(tNewer, plainCells);
  await formUpdated.load();
  assert.equal(ks.keysReadOnly(), false);
  assert.equal(ks.activeSetId(), "laptop");
  assert.equal(keys.effectiveChord("session.new"), "Alt+Y");
  assert.equal(remembered(), "Alt+Y");
});

test("R7: a save refused as newer turns saving off, shows the defaults, and never remembers the unsaved key", async () => {
  await fresh();
  ks.writePickChoice({ id: "default", name: "Default" });
  const { s, t } = server({
    sets: [DEFAULT],
    putAnswer: () => Response.json({ code: "newer", error: "These keys were saved by a newer Sova; this copy can't change them until it's updated.", revision: 0, document: { sets: [DEFAULT] } }, { status: 409 }),
  });
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  const beforeRemembered = remembered();
  field(form, "keyboard.sets").pick(withOverride("session.new", "Alt+K"));
  const out = await form.save();
  assert.equal(out.status, "saved", "a newer refusal is not a failure banner: the page shows the defaults and says why");
  assert.equal(s.puts, 1);
  assert.equal(ks.keysReadOnly(), true);
  assert.equal(ks.activeSetId(), "default");
  assert.equal(keys.effectiveChord("session.new"), keys.defaultChordOf(keys.keyRow("session.new")), "the defaults are in force");
  assert.equal(remembered(), beforeRemembered, "the key that wasn't saved isn't remembered");
});

test("R7: the remembered keys follow every read, save, failed save and pick", async () => {
  await fresh();
  stored.delete("sova:keyboard-keys");
  ks.applyKeyboardSetsAnswer({ state: "ok", revision: 0, document: { sets: [DEFAULT, LAPTOP] as KSet[] } as unknown as KeyboardSets });
  assert.equal(remembered(), keys.defaultChordOf(keys.keyRow("session.new")), "a read writes the remembered table");
  const { s, t } = server({ sets: [DEFAULT, LAPTOP] });
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  assert.equal(remembered(), "Alt+Y", "a pick remembers its set's keys");
  field(form, "keyboard.sets").pick([{ ...DEFAULT, overrides: {} }, { ...LAPTOP, overrides: { "session.new": "Alt+K" } }]);
  await form.save();
  assert.equal(remembered(), "Alt+K", "a save remembers the saved keys");
  // A failed save puts the confirmed keys back, in force and remembered.
  const failT = (async (path: string, init?: RequestInit) => {
    if (init?.method === "PUT") return Response.json({ error: "disk full." }, { status: 500 });
    return Response.json({ state: "ok", revision: 2, document: { sets: [{ ...DEFAULT, overrides: {} }, { ...LAPTOP, overrides: { "session.new": "Alt+K" } }] } });
  }) as import("../../shared/settings-kit").Transport;
  const formFail = makeKeyboardForm(failT, plainCells);
  await formFail.load();
  field(formFail, "keyboard.sets").pick([{ ...DEFAULT, overrides: {} }, { ...LAPTOP, overrides: { "session.new": "Alt+Z" } }]);
  const out = await formFail.save();
  assert.equal(out.status, "failed");
  assert.equal(remembered(), "Alt+K", "a failed save never remembers the unsaved key");
  assert.equal(keys.effectiveChord("session.new"), "Alt+K");
  // A read brings another window's keys.
  s.sets = [{ ...DEFAULT, overrides: {} }, { ...LAPTOP, overrides: { "session.new": "Alt+X" } }];
  s.revision++;
  const formRead = makeKeyboardForm(t, plainCells);
  await formRead.load();
  assert.equal(remembered(), "Alt+X", "a read remembers its keys");
  void s;
});

test("R7: two saves across a server fill keep the older keys and add the new action; a window opened before an update saves after it with the new action's key taken", async () => {
  resetStateFileForTest();
  rmSync(keyboardSetsPath(), { force: true });
  stored.clear();
  ks.forgetPick();
  ks.setKeyboardNotice(null);
  const { ["chat.worktrees"]: _new, ...older } = { ...KEY_DEFAULTS, "session.new": "Alt+J" } as Record<string, string | null>;
  writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision: 4, sets: [{ id: "default", name: "Default", overrides: {}, defaults: older }, { id: "laptop", name: "Laptop", overrides: {}, defaults: older }] }));
  const app = new Hono();
  registerKeybindingRoutes(app);
  const t = ((path: string, init?: RequestInit) => Promise.resolve(app.request(path, init))) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  const doc = () => (JSON.parse(readFileSync(keyboardSetsPath(), "utf8")) as { revision: number; sets: KSet[] });
  assert.equal(doc().revision, 4, "completing the set is no new revision");
  field(form, "keyboard.sets").pick([{ ...doc().sets[0]!, overrides: { "go.usage": "g x" } }, doc().sets[1]!]);
  assert.equal((await form.save()).status, "saved");
  field(form, "keyboard.sets").pick([{ ...doc().sets[0]!, overrides: { "go.usage": "g x", "go.agents": "g z" } }, doc().sets[1]!]);
  assert.equal((await form.save()).status, "saved");
  assert.equal(ks.keyboardNotice(), null);
  const after = doc();
  assert.equal(after.revision, 6);
  const set = after.sets[0]!;
  assert.deepEqual([set.overrides, set.defaults["session.new"], set.defaults["chat.worktrees"]], [{ "go.usage": "g x", "go.agents": "g z" }, "Alt+J", "Alt+W"]);

  // A window opened before an update (an older release with fewer actions) saves after it: its keys stay and the new
  // action arrives with no key, since its default clashes with the save's.
  resetStateFileForTest();
  rmSync(keyboardSetsPath(), { force: true });
  const added = ["chat.worktrees", "chat.changes"];
  const beforeRelease = { ids: Object.keys(KEY_DEFAULTS).filter((id) => !added.includes(id)), defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" } };
  const before = new Hono();
  registerKeybindingRoutes(before, undefined, beforeRelease);
  let liveApp = before;
  const liveT = ((path: string, init?: RequestInit) => Promise.resolve(liveApp.request(path, init))) as import("../../shared/settings-kit").Transport;
  writeFileSync(keyboardSetsPath(), JSON.stringify({ version: 2, revision: 1, sets: [{ id: "default", name: "Default", overrides: { "go.usage": "Alt+M" } }] }));
  const live = makeKeyboardForm(liveT, plainCells);
  await live.load();
  assert.ok(added.every((id) => !(id in ((field(live, "keyboard.sets").value() as KSet[])[0]!.defaults))), "the window knows neither new action");
  liveApp = app; // the update; another window's read completes the set
  assert.equal((await app.request("/api/settings/keybindings")).status, 200);
  field(live, "keyboard.sets").pick([{ ...(field(live, "keyboard.sets").value() as KSet[])[0]!, overrides: { "go.usage": "Alt+M", "go.agents": "g z" } }]);
  assert.equal((await live.save()).status, "saved");
  const finalSet = (JSON.parse(readFileSync(keyboardSetsPath(), "utf8")) as { sets: KSet[] }).sets[0]!;
  assert.deepEqual(finalSet.overrides, { "go.usage": "Alt+M", "go.agents": "g z" });
  assert.deepEqual([finalSet.defaults["session.new"], finalSet.defaults["chat.worktrees"], finalSet.defaults["chat.changes"]], ["Alt+J", "Alt+W", null], "Changes' key was taken");
});
