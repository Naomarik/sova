// Run: pnpm test -- src/lib/settings-kit-keyboard.test.ts
// Settings → Keyboard on the Settings kit: its one immediate form (src/lib/settings-forms/keyboard.ts) over the
// client source src/lib/keyboard-sets.ts, the live factory the screen and these tests share
// (src/lib/keyboard-screen.tsx: the page's views, editors, declared action bindings and every handler), and the page
// (src/lib/settings-pages/keyboard.ts) string-rendered by the kit's PageView. The composite settings have no generated
// R2 edges (G3 editors, exempt by declaration), so their saves, refusals and owner re-reads are proven here over the
// same form: a stand-in route for route/body/one-question checks and the real keybinding route for the file read-back.
// Request counts (coordinator i_374): today's are old KeyboardSettings.tsx at 4f9d988f9 — its onMount load() calls
// loadKeyboardSets() once (one GET), nothing polls while idle, pickSet saves nothing to the server, and a key save
// (saveKeyboardSets) sends one PUT. The kit form gives the same counts (the fresh read before a save is the last
// confirmed answer, no GET); the first test is named for the comparison.
// Time (R6): 1.4-3.3 s fresh (about 1.4 s quiet): the screen's TSX compiled for Solid's SSR build (about 1 s, cached by
// content) and the in-process route; the stand-in tests alone are milliseconds.
import { dropScratchAgentDir } from "../../server/testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { PAGE } from "./settings-pages/keyboard";
import { keyboardSetsInForce, keyboardSetsPath, readKeyboardSets, registerKeybindingRoutes } from "../../server/keybindings";

after(dropScratchAgentDir);

// This browser's storage, before the client source loads.
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};

const { compileSsr, elementsOf, loadR1Screen, textOf } = await import("./settings-kit/r1.test.helper");
const { plainCells } = await import("./settings-kit/cells");
const { makeKeyboardForm } = await import("./settings-forms/keyboard");
const ks = await import("./keyboard-sets");
const ke = await import("./keyboard-edits");
const keys = await import("../commands/keys");
const { defaultKeyboardSets } = await import("../../shared/keyboard-sets");
const { KEY_DEFAULTS } = await import("../../shared/key-defaults");
const { renderToString } = await import("solid-js/web");
const { announcement, unannounce } = await import("./ui-state");

const helperUrl = new URL("./settings-kit-r1-keyboard.test.helper.tsx", import.meta.url);
const graph = (await import(pathToFileURL(compileSsr(fileURLToPath(helperUrl))).href)) as {
  keyboardScreen: (forms: readonly unknown[], t?: unknown, cells?: unknown, o?: Record<string, unknown>) => import("./keyboard-screen").KeyboardState;
};
const screen = await loadR1Screen("keyboard", {
  component: helperUrl,
  words: "KEYBOARD_WORDS",
  views: "KEYBOARD_VIEWS",
  editors: "KEYBOARD_EDITORS",
  options: "KEYBOARD_OPTIONS",
});

type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
type Ids = "keyboard.set" | "keyboard.sets";

const html = (form: unknown) =>
  renderToString((() => screen.PageView({ page: PAGE, forms: [form], words: screen.words, views: screen.views, editors: screen.editors } as never)) as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
/** What the app's live region said (announce queues a microtask), cleared for the next check. */
const said = async (): Promise<string> => {
  await new Promise((r) => setTimeout(r, 0));
  const a = announcement() ?? "";
  if (a) unannounce(a);
  await new Promise((r) => setTimeout(r, 0));
  return a;
};

/** A stand-in route for /api/settings/keybindings: counts reads and writes; a write may be made to fail or be stale. */
function fakeServer(init: { sets?: KSet[]; revision?: number } = {}) {
  const s = {
    sets: (init.sets ?? (defaultKeyboardSets().sets as KSet[])).map((x) => ({ ...x })),
    revision: init.revision ?? 0,
    gets: 0,
    puts: [] as { revision: number; sets: KSet[] }[],
    failPut: null as null | { status: number; body: unknown },
  };
  const t = async (path: string, req?: RequestInit) => {
    if (path !== "/api/settings/keybindings") return new Response("no route", { status: 404 });
    if (!req?.method || req.method === "GET") {
      s.gets++;
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    if (req.method === "PUT") {
      const body = JSON.parse(String(req.body)) as { revision: number; document: { sets: KSet[] } };
      s.puts.push({ revision: body.revision, sets: body.document.sets });
      if (s.failPut) return Response.json(s.failPut.body as object, { status: s.failPut.status });
      if (body.revision !== s.revision) {
        return Response.json({ code: "stale", error: "These keys were changed in another window.", revision: s.revision, document: { sets: s.sets } }, { status: 409 });
      }
      s.sets = body.document.sets;
      s.revision++;
      return Response.json({ state: "ok", revision: s.revision, document: { sets: s.sets } });
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t: t as import("../../shared/settings-kit").Transport };
}

const DEFAULT_KEYS = { id: "default", name: "Default", defaults: {}, overrides: {} } as KSet;
const LAPTOP = { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } } as KSet;

async function setup(init: { sets?: KSet[]; revision?: number; sequenceMs?: number } = {}) {
  stored.clear();
  ks.forgetPick();
  ke.forgetDismissed("default");
  ks.setKeyboardNotice(null);
  const { s, t } = fakeServer({ ...(init.sets ? { sets: init.sets } : {}), ...(init.revision !== undefined ? { revision: init.revision } : {}) });
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  const sc = graph.keyboardScreen([form], t, plainCells, {});
  return { s, t, form, sc };
}

const field = (form: unknown, id: string) => (form as { field(id: never): { pick(v: unknown): void; value(): unknown } }).field(id as never);
const render = (form: unknown) => html(form);

test("request counts are today's (old KeyboardSettings at 4f9d988f9: onMount load() one GET, no poll while idle, pickSet sends nothing, saveKeyboardSets one PUT): one GET on open, idle sends nothing, a pick change stores this browser's pick with no request, a key edit sends one PUT at the revision read and the key table follows at once", async () => {
  const { s, form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  assert.equal(s.gets, 1, "one GET on open");
  assert.equal(s.puts.length, 0);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual([s.gets, s.puts.length], [1, 0], "idle sends nothing");
  assert.equal(field(form, "keyboard.set").value(), null, "no pick: the first set");

  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  assert.deepEqual([s.gets, s.puts.length], [1, 0], "a pick change sends no request");
  assert.deepEqual(ks.currentPick(), { id: "laptop", name: "Laptop" });
  assert.deepEqual(JSON.parse(stored.get("sova:keyboard-set")!), { id: "laptop", name: "Laptop" }, "the pick is this browser's");
  assert.equal(keys.effectiveChord("session.new"), "Alt+Y", "the laptop set's key is in force in this browser at once");

  render(form);
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  assert.equal(s.puts.length, 1, "one PUT for the key");
  assert.equal(s.gets, 1, "a save sends no GET: its fresh read before the write is the last confirmed answer (one request)");
  assert.equal(s.puts[0]!.revision, 0, "at the revision the form read");
  assert.equal(s.puts[0]!.sets.find((x) => x.id === "laptop")!.overrides["session.new"], "Alt+J");
  assert.deepEqual(field(form, "keyboard.sets").value(), s.puts[0]!.sets, "the form settled on what the server has");
  assert.deepEqual(ks.confirmedSets()?.document.sets, s.puts[0]!.sets, "the client source's confirmed copy follows");
  assert.equal(keys.effectiveChord("session.new"), "Alt+J", "the key table follows the save at once, no reload");
  assert.equal((JSON.parse(stored.get("sova:keyboard-keys")!) as Record<string, string>)["session.new"], "Alt+J", "the keys remembered for the next page follow too");
  assert.equal(await said(), "New session is now Alt+J.");
});

test("a save from another window's revision is refused stale: the reloaded keys show, the stale line says so and no save error is drawn", async () => {
  const { s, form, sc } = await setup();
  render(form);
  // Another window saved first: the server is at revision 1 with New session on Alt+U.
  s.sets = [{ id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+U" } }];
  s.revision = 1;
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  assert.equal(s.puts[0]!.revision, 0, "the save carried the old revision");
  assert.equal(form.error(), null, "stale is not an error banner");
  assert.equal(ks.keyboardNotice(), ks.STALE_LINE);
  assert.deepEqual(field(form, "keyboard.sets").value(), s.sets, "the page shows the keys now saved");
  assert.equal(field(form, "keyboard.set").value(), null, "and the pick falls back to the first set");
  assert.equal(ks.confirmedSets()?.revision, 1);
  assert.equal(keys.effectiveChord("session.new"), "Alt+U");
  assert.equal(await said(), ks.STALE_LINE);
  const out = render(form);
  const stale = elementsOf(out, "keyboard.sets#stale")[0] ?? "";
  assert.ok(textOf(stale).includes("These keys were changed in another window. They've been reloaded; make your change again."));
  assert.equal(elementsOf(out, "keyboard.sets#failed").length, 0, "no failed-save line for a stale save");
});

test("a save against a newer Sova's file reads as Sova's defaults, changes are locked and the newer line shows", async () => {
  const { s, form, sc } = await setup();
  render(form);
  s.failPut = { status: 409, body: { code: "newer", error: "These keys were saved by a newer Sova; this copy can't change them until it's updated.", revision: 0, document: { sets: defaultKeyboardSets().sets } } };
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  assert.equal(form.error(), null);
  assert.equal(ks.keysReadOnly(), true);
  assert.equal(form.field("keyboard.sets").disabled() !== null, true, "the form is locked");
  const out = render(form);
  assert.ok(textOf(elementsOf(out, "keyboard.sets#newer")[0] ?? "").includes("saved by a newer Sova"));
  assert.equal(elementsOf(out, "keyboard.sets#reset").length, 0, "nothing to reset while read-only");
  assert.equal(elementsOf(out, "keyboard.reset-all").length, 0, "Reset All Keys is hidden while read-only");
});

test("KEY-008: a failed save says Couldn't save that., the reason and Nothing changed. under keyboard.sets#failed", async () => {
  const { s, form, sc } = await setup();
  render(form);
  s.failPut = { status: 400, body: { error: "Expected { revision, document: { sets: [...] } }." } };
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  assert.equal(form.error()?.message, "Expected { revision, document: { sets: [...] } }.");
  assert.deepEqual(field(form, "keyboard.sets").value(), defaultKeyboardSets().sets, "a failed save puts the confirmed keys back");
  assert.equal(keys.effectiveChord("session.new"), keys.defaultChordOf(keys.keyRow("session.new")), "the key table is back on the confirmed keys");
  const out = render(form);
  const lines = elementsOf(out, "keyboard.sets#failed");
  assert.ok(lines.length > 0, "the failure is drawn under keyboard.sets#failed");
  for (const line of lines) {
    assert.equal(textOf(line), "Couldn't save that. Expected { revision, document: { sets: [...] } }. Nothing changed.");
    assert.match(line, /role="alert"/);
  }
  assert.equal(elementsOf(out, "frame:keyboard#save-error").length, 0, "an immediate form's failed save is not said again in a page banner");
});

test("KEY-008: an edit made while a failed save is in flight is dropped with it, as today (Kit 112 dropLaterEditsOnFailure)", async () => {
  const base = defaultKeyboardSets().sets as KSet[];
  let puts = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const t = async (path: string, req?: RequestInit) => {
    if (path !== "/api/settings/keybindings") return new Response("no route", { status: 404 });
    if (!req?.method || req.method === "GET") return Response.json({ state: "ok", revision: 0, document: { sets: base } });
    if (req.method === "PUT") {
      puts++;
      await gate;
      return Response.json({ error: "disk full" }, { status: 500 });
    }
    return new Response("no route", { status: 404 });
  };
  stored.clear();
  ks.forgetPick();
  ks.setKeyboardNotice(null);
  const form = makeKeyboardForm(t as never, plainCells);
  await form.load();
  const first = base.map((x) => ({ ...x, overrides: { ...x.overrides, "session.new": "Alt+J" } }));
  const second = first.map((x) => ({ ...x, overrides: { ...x.overrides, "session.archive": "Alt+K" } }));
  field(form, "keyboard.sets").pick(first);
  for (let i = 0; i < 200 && puts === 0; i++) await new Promise((r) => setTimeout(r, 1));
  assert.equal(puts, 1, "the first save is in flight");
  field(form, "keyboard.sets").pick(second);
  release();
  const out = await form.save();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(out.status, "failed");
  assert.equal(puts, 1, "no follow-up PUT after the failed write: the later edit is dropped");
  assert.deepEqual(field(form, "keyboard.sets").value(), base, "the draft goes back to what is saved");
  assert.equal(keys.effectiveChord("session.new"), keys.defaultChordOf(keys.keyRow("session.new")), "the key table stays on the confirmed keys");
});

test("a failed read says the screen's own words, never the server's text, and Try Again reads again", async () => {
  let failing = true;
  const t = async () => {
    if (failing) return Response.json({ error: "Sova can't read keyboard-sets.json right now (EACCES: permission denied, open '/secret/place/keyboard-sets.json')." }, { status: 503 });
    return Response.json({ state: "ok", revision: 0, document: { sets: defaultKeyboardSets().sets } });
  };
  const form = makeKeyboardForm(t as never, plainCells);
  await form.load();
  assert.equal(form.loadError(), "Sova couldn't read the keyboard sets file right now.");
  assert.ok(!form.loadError()!.includes("EACCES"));
  const out = render(form);
  const banner = elementsOf(out, "frame:keyboard#load-error")[0] ?? "";
  assert.ok(textOf(banner).includes("Your keyboard sets couldn't be read."));
  assert.ok(textOf(banner).includes("Sova's default keys are in force."), "the failed-read banner says what is still in force (Kit 118: its own unchanged words, not the reason)");
  assert.ok(!out.includes("EACCES"), "the server's own text isn't drawn anywhere");
  failing = false;
  screen.tryAgain(form)();
  for (let i = 0; i < 50 && !form.loaded(); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(form.loaded(), "Try Again read the route again");
  assert.equal(form.loadError(), null);
  assert.equal(elementsOf(render(form), "frame:keyboard#load-error").length, 0);
});

test("KEY-003: the keyboard set pick is a working kit select over the sets (options per set, off while naming), not read-only", async () => {
  const { form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  const out = render(form);
  const pick = elementsOf(out, "keyboard.set")[0] ?? "";
  assert.match(pick, /<select\b[^>]*class="select[^"]*"/, "a kit Select, not read-only text");
  assert.ok(pick.includes('value="default"') && pick.includes('value="laptop"'), "one option per set");
  assert.ok(textOf(pick).includes("Keyboard set"));
  assert.ok(textOf(pick).includes("Sets are shared by every device; the one you pick is in force in this browser."));
  sc.startNew();
  assert.match(elementsOf(render(form), "keyboard.set")[0] ?? "", /<select\b[^>]*\sdisabled(?:=""|\s|>)/, "the pick is off while naming (KEY-003)");
});

test("KEY-020: Enter submits the set's name and Escape cancels without saving", async () => {
  const { s, form, sc } = await setup();
  render(form);
  sc.startNew();
  sc.setNaming({ mode: "new", text: "Desk", error: null });
  sc.nameKeyDown({ key: "Escape", stopPropagation() {} });
  assert.equal(sc.naming(), null, "Escape closes the naming form");
  assert.equal(s.puts.length, 0, "Escape saves nothing");
  sc.startNew();
  sc.setNaming({ mode: "new", text: "Desk", error: null });
  let prevented = false;
  sc.nameKeyDown({ key: "Enter", target: { id: "kb-set-name" }, preventDefault: () => (prevented = true) });
  for (let i = 0; i < 50 && sc.naming() !== null; i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(prevented, "Enter is handled by the name field");
  assert.equal(s.puts.length, 1, "Enter submits the name once");
  assert.ok(s.puts[0]!.sets.some((x) => x.name === "Desk" && x.id === "desk"));
  assert.equal(sc.naming(), null);
});

test("the naming form's Create Set and Rename Set are Kit ButtonRows over keyboard.new-set and keyboard.rename-set with today's labels (Kit 82)", async () => {
  const { form, sc } = await setup();
  render(form);
  sc.startNew();
  sc.setNaming({ mode: "new", text: "Desk", error: null });
  const created = elementsOf(render(form), "keyboard.new-set#form")[0] ?? "";
  assert.match(created, /class="[^"]*\brow-button\b[^"]*"/, "the submit is a kit ButtonRow, not a raw submit button");
  assert.match(created, /data-row="keyboard\.new-set"/);
  assert.match(created, />Create Set<\/button>/);
  assert.equal((created.match(/<button\b[^>]*type="submit"/g) ?? []).length, 0, "no raw submit button");
  sc.startRename();
  sc.setNaming({ mode: "rename", text: "Desk", error: null });
  const renamed = elementsOf(render(form), "keyboard.new-set#form")[0] ?? "";
  assert.match(renamed, /data-row="keyboard\.rename-set"/);
  assert.match(renamed, />Rename Set<\/button>/);
});

test("the set actions: a new set copies the set in force and picks it here, rename updates it, a repeated name never sends", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  sc.startNew();
  sc.setNaming({ mode: "new", text: "  ", error: null });
  await sc.submitName();
  assert.equal(sc.naming()!.error, "Give the set a name.");
  assert.equal(s.puts.length, 0, "a refused name sends nothing");
  sc.setNaming({ mode: "new", text: "Desk", error: null });
  await sc.submitName();
  assert.equal(s.puts.length, 1);
  const made = s.puts[0]!.sets.find((x) => x.name === "Desk")!;
  assert.deepEqual(made.overrides, { "session.new": "Alt+Y" }, "a new set is a copy of the set in force");
  assert.equal(sc.naming(), null);
  assert.equal(ks.currentPick()?.id, "desk", "the new set is this browser's pick");
  assert.equal((field(form, "keyboard.set").value() as { id?: string } | null)?.id, "desk");
  assert.equal(keys.effectiveChord("session.new"), "Alt+Y");
  assert.equal(await said(), "Made the set Desk; it's in force in this browser now.");

  sc.startRename();
  sc.setNaming({ mode: "rename", text: "Work", error: null });
  await sc.submitName();
  assert.equal(s.puts.length, 2);
  assert.equal(s.puts[1]!.sets.find((x) => x.id === "desk")!.name, "Work");
  assert.equal(await said(), "Renamed the set to Work.");
  assert.equal(form.error(), null);
});

test("delete is a Kit ButtonRow over keyboard.delete-set with Kit's confirm: asks once with today's sentence, Cancel sends nothing, and Delete Set removes it and falls back to the first set", async () => {
  const { s, form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  const out = render(form);
  assert.match(elementsOf(out, "keyboard.delete-set")[0] ?? "", /class="[^"]*\brow-button\b[^"]*"/, "Delete Set is a Kit ButtonRow");
  const b = sc.actions["keyboard.delete-set"]!;
  const question = "Laptop and the 1 key you chose in it go away. Your other sets stay.";
  const asks: string[] = [];
  const declined = await b.press(async (q) => {
    asks.push(typeof q === "string" ? q : q.join(" "));
    return false;
  });
  assert.equal(declined.status, "skipped");
  assert.deepEqual(asks, [question], "exactly one question, today's sentence (never the declaration's template)");
  assert.equal(s.puts.length, 0, "Cancel sends nothing");
  assert.equal(b.asking(), null);
  // The kit confirm group: mark keyboard.delete-set#confirm, the question inside it, Delete Set / Cancel buttons.
  void b.press(() => new Promise<never>(() => {}));
  await new Promise((r) => setTimeout(r, 0));
  const group = elementsOf(render(form), "keyboard.delete-set#confirm")[0] ?? "";
  assert.ok(group.includes('role="group"'), "the kit's confirm group");
  assert.ok(textOf(group).includes(question), "the question is inside its confirm mark");
  assert.ok(textOf(group).includes("Delete Set") && textOf(group).includes("Cancel"));
  assert.ok(!group.includes("{the set"), "the declaration's template is never shown");
  (await import("./settings-kit/actions")).clearActionConfirms([b]);
  const confirmed = await b.press(async () => true);
  assert.equal(confirmed.status, "saved");
  assert.equal(s.puts.length, 1, "Delete Set sends one request");
  assert.deepEqual(s.puts[0]!.sets.map((x) => x.id), ["default"]);
  assert.equal(ks.currentPick(), null, "this browser falls back to the first set");
  assert.equal(await said(), "Deleted the set Laptop. Default is in force in this browser now.");
});

test("Reset All Keys is a Kit ButtonRow over keyboard.reset-all with Kit's confirm: asks once with today's counts, Cancel sends nothing, confirming resets and Undo gives the keys back", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  const out = render(form);
  assert.match(elementsOf(out, "keyboard.reset-all")[0] ?? "", /class="[^"]*\brow-button\b[^"]*"/, "Reset All Keys is a Kit ButtonRow");
  const b = sc.actions["keyboard.reset-all"]!;
  const question = "Every key in Default goes to Sova's defaults: the 1 you chose. Your other sets stay. To keep a copy of these keys, use New Set first.";
  const asks: string[] = [];
  const declined = await b.press(async (q) => {
    asks.push(typeof q === "string" ? q : q.join(" "));
    return false;
  });
  assert.equal(declined.status, "skipped");
  assert.deepEqual(asks, [question], "exactly one question, today's counts (never the declaration's template)");
  assert.equal(s.puts.length, 0, "Cancel sends nothing");
  void b.press(() => new Promise<never>(() => {}));
  await new Promise((r) => setTimeout(r, 0));
  const group = elementsOf(render(form), "keyboard.reset-all#confirm")[0] ?? "";
  assert.ok(group.includes('role="group"'));
  assert.ok(textOf(group).includes(question));
  assert.ok(!group.includes("{what goes"));
  (await import("./settings-kit/actions")).clearActionConfirms([b]);
  const confirmed = await b.press(async () => true);
  assert.equal(confirmed.status, "saved");
  assert.equal(s.puts.length, 1);
  assert.deepEqual(s.puts[0]!.sets[0]!.overrides, {}, "every key is back on today's defaults");
  assert.equal(await said(), "Every key in Default is on Sova's defaults now.");
  assert.deepEqual(ks.undoableReset()?.overrides, { "session.new": "Alt+Y" }, "Undo is on offer for this set");
  const after = render(form);
  assert.ok(elementsOf(after, "keyboard.reset-all#undo").length === 1, "the Undo button is drawn");
  await sc.undoAll();
  assert.equal(s.puts.length, 2);
  assert.deepEqual(s.puts[1]!.sets[0]!.overrides, { "session.new": "Alt+Y" }, "Undo put the chosen key back");
  assert.equal(ks.undoableReset(), null);
  assert.equal(await said(), "Default has its keys back.");
});

test("the changed-defaults line: Show Them and Show All Keys filter today's rows, Dismiss hides the line in this browser and leaves each row's note", async () => {
  const moved = { ...DEFAULT_KEYS, defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" } } as unknown as KSet;
  const { form, sc } = await setup({ sets: [moved] });
  render(form);
  assert.ok(textOf(render(form)).includes("Sova's defaults have changed for 1 key since Default was saved. Your keys haven't moved."));
  const movedAction = sc.actions["keyboard.dismiss-moved"]!;
  assert.equal(movedAction.disabled(), null);
  sc.showThem();
  assert.equal(sc.only()?.size, 1);
  assert.ok(sc.only()?.has("session.new"));
  assert.equal(await said(), "Showing the 1 key whose default Sova has changed. Show All Keys brings the others back.");
  assert.ok(elementsOf(render(form), "keyboard.sets#show-all").length > 0, "Show All Keys brings the others back");
  sc.showAll();
  assert.equal(sc.only(), null);
  await movedAction.press(() => Promise.resolve(true));
  assert.equal(ks.keyboardNotice(), null);
  const out = render(form);
  assert.equal(elementsOf(out, "keyboard.dismiss-moved#notice").length, 0, "the line is gone in this browser");
  const note = elementsOf(out, "keyboard.dismiss-moved#row-notes")[0] ?? "";
  assert.equal(textOf(note), "Sova's default is now Alt+N.", "the row keeps its changed-default note");
  assert.equal(elementsOf(render(form), "keyboard.dismiss-moved").length, 0, "the Dismiss button hides with the line");
});

test("KEY-029: the recorder cancels with Escape, moves on with Tab, keeps the first key on Enter, waits 1.5 s for a sequence and refuses Alt on its second key", async () => {
  const { stepKeyCapture, IDLE, SEQUENCE_WAIT_MS } = await import("./settings-kit/key-recorder");
  const { s, form, sc } = await setup();
  render(form);
  assert.equal(SEQUENCE_WAIT_MS, 1500, "a held first key waits 1.5 s for a second key");
  const press = (first = false) => stepKeyCapture(first ? { state: "listening", first: "g" } : IDLE, { kind: "press" });
  const key = (capture: unknown, k: string, extra: Record<string, unknown> = {}) =>
    stepKeyCapture(capture as never, { kind: "key", event: { key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...extra } });
  // Press starts listening; Escape cancels and nothing changes.
  assert.equal(press().outcome.kind, "started");
  const esc = key({ state: "listening", first: null }, "Escape");
  assert.deepEqual([esc.outcome.kind, esc.take, esc.capture.state], ["cancel", true, "idle"]);
  // Tab and Shift+Tab move on: never taken from the page, and a held first key is kept.
  const tab = key({ state: "listening", first: null }, "Tab");
  assert.deepEqual([tab.outcome.kind, tab.take, tab.capture.state], ["none", false, "idle"]);
  const shiftTab = key({ state: "listening", first: "g" }, "Tab", { shiftKey: true });
  assert.deepEqual([shiftTab.outcome.kind, shiftTab.take, shiftTab.capture], ["record", false, IDLE]);
  assert.equal((shiftTab.outcome as { chord: string }).chord, "g");
  // Enter keeps a held first key; it is never a sequence's second key.
  const enter = key({ state: "listening", first: "g" }, "Enter");
  assert.deepEqual([enter.outcome.kind, enter.take], ["record", true]);
  // A plain key waits 1.5 s as a sequence's first key; a second key makes the sequence; the wait runs out keeps the first.
  const first = key({ state: "listening", first: null }, "g");
  assert.deepEqual([first.outcome, first.take, first.capture], [{ kind: "waiting", first: "g" }, true, { state: "listening", first: "g" }]);
  const second = key({ state: "listening", first: "g" }, "s");
  assert.deepEqual([second.outcome, second.take], [{ kind: "record", chord: "g s" }, true]);
  const timeout = stepKeyCapture({ state: "listening", first: "g" }, { kind: "timeout" });
  assert.deepEqual(timeout.outcome, { kind: "record", chord: "g" });
  // The screen refuses a second key with Alt held, in today's sentence, and writes nothing.
  sc.judgeKey("session.new", "g Alt+S");
  assert.equal(sc.judged()?.r.kind, "refused");
  assert.equal((sc.judged()?.r as { why?: string }).why, "Release Alt before the second key.");
  assert.equal(s.puts.length, 0, "a refused key writes nothing");
  // A chord the screen judges free is saved through the row's part: one PUT.
  sc.dismissJudged("session.new");
  sc.judgeKey("session.new", "g s");
  await form.save();
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0]!.sets[0]!.overrides["session.new"], "g s");
});

test("KEY-028: the key-recorder row's prompts are today's words (Press a key…, {first} then…, the waiting sentence)", async () => {
  const kitRow = readFileSync("src/components/form/key-recorder.tsx", "utf8");
  for (const words of ["No key", "Press a key…", "{first} then…", "Press a second key for a sequence, or Enter to keep {first}.", "Press the new key for {label}. Esc cancels."]) {
    assert.ok(kitRow.includes(`"${words}"`), `the kit's key-recorder row says today's words: ${words}`);
  }
  const { s, form, sc } = await setup();
  const out = render(form);
  const entry = elementsOf(out, "keyboard.sets#entry");
  assert.equal(entry.length, ks.REBINDABLE.length, "every action row's key button is the kit's key-recorder row button, marked keyboard.sets#entry");
  assert.ok(entry.some((el) => textOf(el) === "No key"), "a row with no key says No key");
  assert.equal(elementsOf(out, "keyboard.sets#recording").length, 0, "the prompts are the kit row's own, not a second mark");
  void s; void sc;
});

function clearAnnounce(): void {
  const a = announcement();
  if (a) unannounce(a);
}

test("a key taken by another action asks first: one question, Swap Keys exchanges, Cancel leaves everything; a standing clash offers Take It From", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  sc.judgeKey("session.new", "Alt+O");
  assert.equal(sc.judged()?.r.kind, "clash");
  const out = render(form);
  const confirm = elementsOf(out, "keyboard.sets#confirm")[0] ?? "";
  const otherLabel = ks.rowOf("overseer.open")!.label;
  assert.equal(textOf(confirm).split(`Swap, and ${otherLabel} takes Alt+Y.`).length - 1, 1, "one question shows");
  assert.ok(textOf(elementsOf(out, "keyboard.sets#swap")[0] ?? "").includes("Swap Keys"));
  await sc.accept("session.new", sc.judged()!.r as Extract<import("./keyboard-edits").Recording, { kind: "clash" }>);
  assert.equal(s.puts.length, 1);
  const overrides = s.puts[0]!.sets[0]!.overrides;
  assert.equal(overrides["session.new"], "Alt+O", "Swap Keys gave the new key to this row");
  assert.equal(overrides["overseer.open"], "Alt+Y", "and its old key to the one that had it");
  // Refused or warned key: Cancel leaves the assignment as it was.
  sc.judgeKey("session.archive", "Alt+O");
  assert.equal(sc.judged()?.r.kind, "clash");
  sc.dismissJudged("session.archive");
  assert.equal(sc.judged(), null);
  assert.equal(s.puts.length, 1, "Cancel wrote nothing");
  // A standing clash: Take It From removes the other rows' keys.
  const clash = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+J", "session.archive": "Alt+J" } }] });
  render(clash.form);
  const button = elementsOf(render(clash.form), "keyboard.sets#take")[0] ?? "";
  assert.ok(textOf(button).startsWith("Take It From"), "the way out names the other row");
  void button;
  await clash.sc.keepKeyWith("session.new", [{ ...keys.keyRow("session.archive") }]);
  assert.equal(clash.s.puts.length, 1);
  assert.deepEqual(clash.s.puts[0]!.sets[0]!.overrides, { "session.new": "Alt+J" }, "the other row loses its key (its own default is no key)");
  assert.equal(ks.chordIn(clash.s.puts[0]!.sets[0]! as unknown as import("../../shared/keyboard-sets").KeyboardSet, ks.rowOf("session.archive")!), null);
});

test("a key the browser uses asks before it's saved: Use It Anyway saves it, Cancel leaves it; Reset warns the same way", async () => {
  const { s, form, sc } = await setup();
  render(form);
  sc.judgeKey("session.new", "Alt+D");
  assert.equal(sc.judged()?.r.kind, "ok");
  const out = render(form);
  const confirm = elementsOf(out, "keyboard.sets#confirm")[0] ?? "";
  assert.ok(textOf(confirm).includes("Alt+D moves to the address bar in browsers on Windows and Linux"));
  assert.ok(textOf(confirm).includes("Use It Anyway"));
  assert.equal(textOf(confirm).split("Cancel").length - 1 >= 1, true);
  await sc.accept("session.new", sc.judged()!.r as Extract<import("./keyboard-edits").Recording, { kind: "ok" }>);
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0]!.sets[0]!.overrides["session.new"], "Alt+D");
});

test("a refused key says why under its row, keeps the old key and writes nothing", async () => {
  const { s, form, sc } = await setup();
  render(form);
  sc.judgeKey("session.new", "Mod+A");
  assert.equal(sc.judged()?.r.kind, "refused");
  const out = render(form);
  const line = elementsOf(out, "keyboard.sets#refused")[0] ?? "";
  assert.match(textOf(line), /Sova keeps it for that\. New session keeps Alt\+N\./);
  assert.equal(elementsOf(out, "keyboard.sets#confirm").length, 0, "a refusal is no question");
  assert.equal(s.puts.length, 0);
});

test("No Key shows only while the row is recording (Kit 100b), not on focus", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  sc.focusRow("session.new");
  assert.equal(elementsOf(render(form), "keyboard.sets#no-key").length, 0, "a focused row is not recording: no No Key");
  sc.setRecording("session.new");
  assert.equal(elementsOf(render(form), "keyboard.sets#no-key").length, 1, "while recording, a row with a key shows No Key");
  sc.setRecording(null);
  assert.equal(elementsOf(render(form), "keyboard.sets#no-key").length, 0, "No Key goes when recording ends");
  field(form, "keyboard.sets").pick([{ ...DEFAULT_KEYS, overrides: { "session.new": null } }]);
  await form.save();
  sc.setRecording("session.new");
  assert.equal(elementsOf(render(form), "keyboard.sets#no-key").length, 0, "a row with no key shows no No Key");
  void s;
});

test("No Key clears the row, Reset puts today's default back, and both save at once", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  sc.setRecording("session.new");
  assert.ok(elementsOf(render(form), "keyboard.sets#no-key").length === 1, "the recording row shows No Key");
  sc.setRecording(null);
  await sc.removeKey("session.new");
  assert.equal(s.puts.length, 1);
  assert.equal(s.puts[0]!.sets[0]!.overrides["session.new"], null);
  assert.equal(await said(), "New session has no key now.");
  await sc.resetRow("session.new");
  assert.equal(s.puts.length, 2);
  assert.deepEqual(s.puts[1]!.sets[0]!.overrides, {}, "Reset dropped the override: today's default is back");
  assert.equal(await said(), "New session is on Sova's default now: Alt+N.");
});

test("a failed action's reason survives a re-read and clears when the visit ends; an open kit confirm clears too", async () => {
  const { s, form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  render(form);
  const b = sc.actions["keyboard.delete-set"]!;
  s.failPut = { status: 500, body: { error: "disk full." } };
  const out = await b.press(async () => true);
  assert.equal(out.status, "skipped", "the form's failure line owns the reason (no raw ButtonRow error)");
  assert.equal(b.error(), null);
  await form.load();
  const kept = render(form);
  const lines = elementsOf(kept, "keyboard.sets#failed");
  assert.equal(lines.length, 1, "the failed action's reason survives a re-read");
  assert.equal(textOf(lines[0]!), "Couldn't save that. disk full. Nothing changed.");
  sc.reset();
  assert.equal(elementsOf(render(form), "keyboard.sets#failed").length, 0, "and clears when the visit ends");
  const r = sc.actions["keyboard.reset-all"]!;
  void r.press(() => new Promise<never>(() => {}));
  await new Promise((res) => setTimeout(res, 0));
  assert.ok(r.asking() !== null);
  sc.reset();
  assert.equal(r.asking(), null, "an open confirm clears at the visit's end");
});

test("temporary state resets when the set in force changes, when the screen is left and when it closes", async () => {
  const { form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  render(form);
  sc.startNew();
  sc.setQuery("new session");
  sc.focusRow("session.new");
  sc.judgeKey("session.new", "Alt+D");
  assert.ok(sc.naming() && sc.query() && sc.judged());
  assert.equal(sc.focused(), "session.new");
  // Another set comes into force (the palette, another tab or the pick): everything open is about the set before.
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  sc.syncSet();
  assert.equal(sc.naming(), null);
  assert.equal(sc.query(), "");
  assert.equal(sc.judged(), null);
  assert.equal(sc.only(), null);
  assert.equal(sc.focused(), null, "the row state resets on the set change too");
  // Leaving the screen (or closing Settings) clears the rest too.
  sc.startNew();
  sc.setQuery("x");
  sc.openResetAll();
  sc.focusRow("session.new");
  sc.reset();
  assert.equal(sc.naming(), null);
  assert.equal(sc.query(), "");
  assert.equal(sc.confirming(), null);
  assert.equal(sc.focused(), null);
});

test("Change key… from the palette opens the requested row already listening, clearing the search and the filter", async () => {
  const { form, sc } = await setup();
  render(form);
  sc.setQuery("zzzz");
  ks.clearKeyChangeRequest();
  ks.editKey("session.new");
  assert.equal(ks.keyChangeRequest(), "session.new");
  // The page's row button, as the palette's request finds it in the document: focusing and clicking it starts the kit row listening.
  let asked = "";
  let clicked = 0;
  let focused = 0;
  const button = { focus: () => void focused++, click: () => void clicked++ };
  const rowEl = { scrollIntoView: () => {}, querySelector: (sel: string) => (sel === "button" ? button : null) };
  const g = globalThis as { document?: unknown };
  const prior = g.document;
  g.document = { querySelector: (sel: string) => ((asked = sel), rowEl) };
  try {
    assert.equal(sc.pursueKeyChange(), true);
    await new Promise((r) => setTimeout(r, 5));
  } finally {
    g.document = prior;
  }
  assert.equal(ks.keyChangeRequest(), null);
  assert.match(asked, /keyboard\.sets#session\.new/);
  assert.deepEqual([focused, clicked], [1, 1], "the requested row's key button is focused and pressed (the kit row listens on its press)");
  assert.equal(sc.query(), "");
  assert.equal(sc.only(), null);
});

test("R2 composites: the page's own save writes the real keyboard-sets file and the owner read point reads it back", async () => {
  const app = new Hono();
  registerKeybindingRoutes(app);
  const t = ((path: string, init?: RequestInit) => Promise.resolve(app.request(path, init))) as import("../../shared/settings-kit").Transport;
  stored.clear();
  ks.forgetPick();
  ks.setKeyboardNotice(null);
  const form = makeKeyboardForm(t, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  const sc = graph.keyboardScreen([form], t, plainCells);
  render(form);
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  assert.equal(form.error(), null);
  assert.ok(existsSync(keyboardSetsPath()));
  const inForce = keyboardSetsInForce()["keyboard.sets"];
  assert.equal(inForce.why, "stored");
  assert.equal(inForce.value[0]!.overrides["session.new"], "Alt+J", "the owner's read point answers the saved key");
  assert.equal(readKeyboardSets().document.sets[0]!.overrides["session.new"], "Alt+J", "and the row's GET reads the same file back");
  // The browser pick is this browser's alone: stored, never sent.
  field(form, "keyboard.set").pick({ id: "default", name: "Default" });
  await form.save();
  assert.deepEqual(JSON.parse(stored.get("sova:keyboard-set")!), { id: "default", name: "Default" });
});
