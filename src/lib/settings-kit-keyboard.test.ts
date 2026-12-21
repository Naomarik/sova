import { dropScratchAgentDir } from "../../server/testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, test, describe } from "node:test";
import { Hono } from "hono";
import { PAGE } from "./settings-pages/keyboard";
import { keyboardSetsInForce, keyboardSetsPath, readKeyboardSets, registerKeybindingRoutes } from "../../server/keybindings";
import { action, setting, type Setting } from "../../shared/settings/declare";
import { declOf } from "../../shared/settings/index";
import { KEYBOARD } from "../../shared/settings/keyboard";
import type { FormSpec, PartSpec, RowConfirmBinding, Transport } from "../../shared/settings-kit";
import { createAction, createActionPart, clearActionConfirms } from "./settings-kit/actions";
import { createRowConfirm } from "./settings-kit/row-confirm";
import { createForm } from "./settings-kit/form";
import { optionsFromField, optionsFromProblem } from "./settings-kit/options-from";
import { choiceCardProblems, confirmProblems, partLabelProblems } from "./settings-kit/r1.test.helper";
import { rowsOf } from "./settings/search";
import "./settings-kit/all-declarations.test.helper";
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

test("request counts: one GET on open, idle sends nothing, a pick change stores this browser's pick with no request, a key edit sends one PUT at the revision read and the key table follows at once", async () => {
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
  // The kit's key-recorder module at run time: its exported default words are today's, and its rendered row says No key.
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const kitRow = (await importSsr(new URL("../components/form/key-recorder.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as { KEY_RECORDER_WORDS: Record<string, string> };
  for (const [key, words] of [
    ["noKey", "No key"],
    ["pressKey", "Press a key…"],
    ["then", "{first} then…"],
    ["waiting", "Press a second key for a sequence, or Enter to keep {first}."],
    ["prompt", "Press the new key for {label}. Esc cancels."],
  ] as const) {
    assert.equal(kitRow.KEY_RECORDER_WORDS[key], words, `the kit's key-recorder row says today's words: ${words}`);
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

// ── item 142: Keyboard's kit parts ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const rows = await ssr(new URL("../components/form/rows.tsx", import.meta.url));
const buttons = await ssr(new URL("../components/form/button-row.tsx", import.meta.url));
const optionsFromRow = await ssr(new URL("../components/form/choice-options-from.tsx", import.meta.url));
const cardsRow = await ssr(new URL("../components/form/choice-cards.tsx", import.meta.url));
const rowConfirm = await ssr(new URL("../components/form/row-confirm.tsx", import.meta.url));
const keyRecorder = await ssr(new URL("../components/form/key-recorder.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);
const noTransport: Transport = async () => Response.json({});
const saved = async () => ({ status: "saved" as const, notes: [] });

const followers = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
const partAction = (parts: Parameters<typeof action>[0]["parts"]) => action({ id: "decisions.part-probe", label: "Probe", effects: followers, parts });
const DECISIONS_BASE = {
  id: "decisions.probe",
  kind: "composite" as const,
  label: "Probe",
  default: {},
  store: "decisions" as const,
  key: "probe",
  save: "staged" as const,
  followers: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const,
};

describe("item 142(1): Keyboard's declarations and find rows", () => {
  test("keyboard.sets declares No Key (find: false), Reset (variants) and Take It From (templated); keyboard.reset-all declares Undo (find: false)", () => {
    const sets = KEYBOARD["keyboard.sets"];
    assert.deepEqual(sets.parts?.map((p) => p.key), ["no-key", "reset", "take"]);
    assert.deepEqual(sets.parts?.[0], { key: "no-key", label: "No Key", size: "sm", find: false });
    assert.equal(sets.parts?.[1]?.label, "Reset");
    assert.deepEqual(sets.parts?.[1]?.variants, ["Back to {default}"]);
    assert.equal(sets.parts?.[1]?.icon, "undo");
    assert.equal(sets.parts?.[2]?.label, "Take It From {action}");
    assert.deepEqual(sets.parts?.[2]?.variants, ["Take It From Both", "Take It From All {count}"]);
    assert.deepEqual(KEYBOARD["keyboard.reset-all"].parts, [{ key: "undo", label: "Undo", icon: "undo", iconSmall: true, size: "sm", find: false }]);
    assert.deepEqual(KEYBOARD["keyboard.set"].optionsFrom, { setting: "keyboard.sets", key: "id", label: "name" });
    assert.equal(KEYBOARD["keyboard.set"].kind, "choice");
    // The find rows: find: false parts have none; Reset and Take It From are findable; keyboard.set is a choice row now.
    const rows = rowsOf([KEYBOARD["keyboard.sets"], KEYBOARD["keyboard.set"], KEYBOARD["keyboard.reset-all"]]).map((r) => [r[0], r[1], r[2]]);
    assert.deepEqual(rows, [
      ["keyboard.sets", "composite", "Keys"],
      ["keyboard.sets#reset", "composite", "Reset"],
      ["keyboard.sets#take", "composite", "Take It From {action}"],
      ["keyboard.set", "choice", "Keyboard set"],
      ["keyboard.reset-all", "action", "Reset All Keys"],
    ]);
  });

  test("the generated find table holds the same rows (regenerated after the declarations changed)", async () => {
    const { FIND_ROWS } = await import("./settings/find-table.generated");
    const ids = FIND_ROWS.map((r) => r[0]).filter((id) => id.startsWith("keyboard."));
    assert.ok(ids.includes("keyboard.sets#reset"));
    assert.ok(ids.includes("keyboard.sets#take"));
    assert.ok(!ids.includes("keyboard.sets#no-key"));
    assert.ok(!ids.includes("keyboard.reset-all#undo"));
    assert.equal(FIND_ROWS.find((r) => r[0] === "keyboard.set")?.[1], "choice");
  });
});

describe("item 142(2): part labels as plain-data templates and declared variants", () => {
  const make = (def: ReturnType<typeof action> | Setting<any>, key: string, values?: Readonly<Record<string, string>>) =>
    createActionPart(def, key, saved, noTransport, plainCells, values ? { values } : {});

  test("createActionPart fills the label template from 101's values, or shows a declared variant; missing values throw naming the placeholder", () => {
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset").decl.label, "Reset");
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" }).decl.label, "Back to Alt+N");
    assert.equal(make(KEYBOARD["keyboard.sets"], "reset", { default: "No Key" }).decl.label, "Back to No Key");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take", { action: "Session Archive" }).decl.label, "Take It From Session Archive");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take", { count: "3" }).decl.label, "Take It From All 3");
    assert.equal(make(KEYBOARD["keyboard.sets"], "take").decl.label, "Take It From Both");
    // A template with no placeholder-less variant throws naming the part and the placeholder (101's rule).
    const solo = partAction([{ key: "go", label: "Go to {place}" }]);
    assert.throws(() => make(solo, "go"), /decisions\.part-probe#go's label needs a value for \{place\}: pass values/);
    assert.equal(make(solo, "go", { place: "Archive" }).decl.label, "Go to Archive");
    // The filled words are drawn by ButtonRow, icon and small look from the part copy too.
    const reset = make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" });
    const out = html(() => buttons.ButtonRow({ action: reset }));
    assert.match(out, /<button[^>]*class="button button-sm"[^>]*>/);
    assert.match(out, /> ?Back to Alt\+N<\/button>/);
    assert.match(out, /<span class="icon icon-sm"[^>]*aria-hidden="true"/);
    assert.match(html(() => buttons.ButtonRow({ action: make(KEYBOARD["keyboard.sets"], "reset") })), /> ?Reset<\/button>/);
  });

  test("R1 checks the drawn name equals the filled template or a declared variant, and a placement label can't override it", () => {
    const decls = [KEYBOARD["keyboard.sets"]];
    const btn = (mark: string, label: string) =>
      `<div class="field row-button" data-row="${mark}" data-item="${mark}"><div class="cluster"><button type="button" class="button">${label}</button></div></div>`;
    for (const [mark, label] of [
      ["keyboard.sets#reset", "Reset"],
      ["keyboard.sets#reset", "Back to Alt+N"],
      ["keyboard.sets#take", "Take It From Session Archive"],
      ["keyboard.sets#take", "Take It From Both"],
      ["keyboard.sets#take", "Take It From All 3"],
    ] as const) {
      assert.deepEqual(partLabelProblems("keyboard", [btn(mark, label)], decls), [], `${mark}: "${label}" is a filled declared template`);
    }
    // A placement's own label that isn't a filled declared template is red: it can't override the declaration's words.
    assert.deepEqual(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Whatever")], decls), [
      'keyboard.sets#reset: named "Whatever", not the declared part label "Reset" (or a declared variant: Back to {default})',
    ]);
    // The raw template itself (unfilled) is not a filled instance.
    assert.equal(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Back to {default}")], decls).length, 1);
    // A binding's filled label (createActionPart's values) passes the check.
    const filled = make(KEYBOARD["keyboard.sets"], "reset", { default: "Alt+N" });
    assert.deepEqual(partLabelProblems("keyboard", [btn("keyboard.sets#reset", "Back to Alt+N")], decls, [filled]), []);
  });
});

describe("item 142(3): a confirm with no opener, raised by a row", () => {
  test("createRowConfirm over keyboard.sets' confirmBy: asks once, answers, cancels, clears at the visit's end", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    assert.equal(confirm.asking(), null);
    const p1 = confirm.ask("Alt+D moves to the address bar in browsers on Windows and Linux.");
    assert.equal(confirm.asking()?.question, "Alt+D moves to the address bar in browsers on Windows and Linux.");
    // ask-once: a second raise while one is open answers false and leaves the open ask alone.
    assert.equal(await confirm.ask("Another question?"), false);
    assert.equal(confirm.asking()?.question, "Alt+D moves to the address bar in browsers on Windows and Linux.");
    confirm.answer({ yes: true, options: {} });
    assert.deepEqual(await p1, { yes: true, options: {} });
    assert.equal(confirm.asking(), null);
    const p2 = confirm.ask("Reset anyway?");
    confirm.cancel();
    assert.equal(await p2, false);
    const p3 = confirm.ask("Open at the visit's end?");
    clearActionConfirms([confirm]);
    assert.equal(await p3, false);
    assert.equal(confirm.asking(), null);
    // A declaration that asks no question is refused.
    assert.throws(() => createRowConfirm(setting(DECISIONS_BASE), plainCells), /decisions\.probe asks no question: give it confirm or confirmBy to raise its confirm/);
  });

  test("RowConfirm draws the kit confirm while asking — group #confirm, the question lines, yes #now, cancel #cancel, an optional #swap actions wrapper — and R1 confirmProblems checks it", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    assert.equal(html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys" })), "", "nothing is drawn while no confirm asks");
    void confirm.ask(["Swap, and Archive takes Alt+Y.", "Use it here, and Archive loses its key."]);
    const out = html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys" }));
    assert.match(out, /<div class="confirm" role="group" aria-label="Keys\?" data-item="keyboard\.sets#confirm">/);
    assert.match(out, /<p>Swap, and Archive takes Alt\+Y\.<\/p><p>Use it here, and Archive loses its key\.<\/p>/);
    assert.match(out, /data-item="keyboard\.sets#now"[^>]*>Swap Keys<\/button>/);
    assert.match(out, /data-item="keyboard\.sets#cancel"[^>]*>Cancel<\/button>/);
    // The taken-key confirm marks its buttons' wrapper #swap (KEY-034): "Swap Keys" and "Cancel" live inside it.
    const clash = html(() => rowConfirm.RowConfirm({ binding: confirm, confirmLabel: "Swap Keys", copy: { parts: { actions: "swap" } } }));
    const swap = elementsOf(clash, "keyboard.sets#swap")[0] ?? "";
    assert.ok(textOf(swap).includes("Swap Keys") && textOf(swap).includes("Cancel"), "the #swap wrapper holds the yes button and Cancel");
    assert.deepEqual(confirmProblems("keyboard", clash, [confirm]), []);
    const wrong = `<div class="confirm" role="group" data-item="keyboard.sets#confirm"><p>Something else</p><button type="button" data-item="keyboard.sets#now">Swap Keys</button><button type="button" data-item="keyboard.sets#cancel">Cancel</button></div>`;
    assert.equal(confirmProblems("keyboard", wrong, [confirm]).length, 2, "both missing question lines are red");
    confirm.answer(false);
  });

  test("KeyRecorderRow carries the judged confirm (its ask-once raise, yes to the screen, cancel back) and draws none while nothing asks", async () => {
    const confirm = createRowConfirm(KEYBOARD["keyboard.sets"], plainCells);
    const spec: PartSpec<{ chord?: string | null } | null, string | null> = {
      key: "session.new",
      label: "New session",
      kind: "text",
      read: (whole) => whole?.chord ?? null,
      toValue: (whole, part) => ({ ...(whole ?? {}), chord: part }),
    };
    const formSpec: FormSpec<"public-links.gateway"> = {
      screen: "public-links",
      label: "Public links",
      save: "staged",
      settings: ["public-links.gateway"],
      read: async () => ({ values: { "public-links.gateway": { chord: null } } }) as never,
      write: async () => ({ ok: true, read: { values: { "public-links.gateway": { chord: null } } } }) as never,
    };
    const form = createForm(formSpec, noTransport, plainCells, { outside: () => "self" });
    await form.load();
    const part = form.part("public-links.gateway", spec);
    const spec1 = { question: "Swap, and Archive takes Alt+Y.", yes: "Swap Keys", parts: { actions: "swap" as const } };
    let confirmed: string[] = [];
    let cancelled = 0;
    const c = { binding: confirm, ask: () => spec1, onConfirmed: (chord: string) => confirmed.push(chord), onCancel: () => cancelled++ };
    // The row takes the confirm prop and draws no confirm while nothing asks.
    const resting = html(() => keyRecorder.KeyRecorderRow({ field: part, confirm: c }));
    assert.ok(!resting.includes("keyboard.sets#confirm"));
    // Raising asks once: a second record while one is open asks nothing again.
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => c.onConfirmed?.("Alt+O")), true);
    assert.equal(confirm.asking()?.question, spec1.question);
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => c.onConfirmed?.("Alt+O")), false, "ask-once: one question at a time");
    confirm.answer({ yes: true, options: {} });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(confirmed, ["Alt+O"]);
    // Cancel answers no and tells the screen.
    assert.equal(keyRecorder.raiseRecordedConfirm(c, spec1, () => {}), true);
    confirm.cancel();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(cancelled, 1);
  });
});

describe("item 142(4): an opt-in focusable declared-disabled ButtonRow", () => {
  test("focusableWhenDisabled: aria-disabled without native disabled, its reason in aria-describedby; left out, native disabled as today", async () => {
    const decl = action({ id: "decisions.part-disabled", label: "Delete Set", effects: followers });
    let presses = 0;
    const off = createAction(decl, async () => {
      presses++;
      return { status: "saved", notes: [] };
    }, noTransport, plainCells, { disabled: () => "Only set left: it can't be deleted." });
    // Left out: the native disabled attribute as before.
    const native = html(() => buttons.ButtonRow({ action: off }));
    assert.ok(hasDisabled(native, "button"));
    assert.equal(attr(native, "button", "aria-disabled"), undefined);
    // Opt-in: focusable — no native disabled, aria-disabled, the declared reason described.
    const focusable = html(() => buttons.ButtonRow({ action: off, focusableWhenDisabled: true }));
    assert.ok(!hasDisabled(focusable, "button"), "stays focusable: no native disabled");
    assert.equal(attr(focusable, "button", "aria-disabled"), "true");
    assert.equal(attr(focusable, "button", "aria-describedby"), `action-${decl.id}-why`);
    assert.match(focusable, new RegExp(`<span class="visually-hidden row-why" id="action-${decl.id.replace(/\./g, "\\.")}-why">Only set left: it can't be deleted\\.<\\/span>`));
    // No confirm is opened for a disabled button's press: ButtonRow's handler ignores it while disabled (as item 119).
    assert.equal(off.asking(), null);
    assert.equal(presses, 0);
  });
});

describe("item 142(5): optionsFrom — a choice's options from another setting's live value", () => {
  const SETS = [
    { id: "default", name: "Default", defaults: {}, overrides: {} },
    { id: "laptop", name: "Laptop", defaults: {}, overrides: {} },
  ];
  const KEYBOARD_SET = KEYBOARD["keyboard.set"];
  /** A keyboard form over keyboard.sets/keyboard.set: the server refuses a pick not in the source in the field's own words. */
  async function pickForm(initial: { sets?: unknown; set?: unknown } = {}) {
    let sets: unknown = initial.sets ?? SETS;
    let pick: unknown = initial.set ?? null;
    const writes: unknown[] = [];
    const spec: FormSpec<"keyboard.set" | "keyboard.sets"> = {
      screen: "keyboard",
      label: "Keyboard",
      save: "immediate",
      settings: ["keyboard.set", "keyboard.sets"],
      optionsFrom: optionsFromField,
      read: async () => ({ values: { "keyboard.set": pick, "keyboard.sets": sets } }) as never,
      write: async (_t, next) => {
        writes.push(next);
        const chosen = (next as { "keyboard.set": { id?: unknown; name?: unknown } | null })["keyboard.set"];
        const source = Array.isArray(sets) ? (sets as { id?: unknown; name?: unknown }[]) : [];
        if (chosen !== null && !source.some((s) => s.id === chosen.id && s.name === chosen.name)) {
          return { ok: false as const, outcome: "refused" as const, message: optionsFromProblem(KEYBOARD_SET), setting: "keyboard.set" as const, partial: false };
        }
        pick = chosen;
        sets = (next as { "keyboard.sets": unknown })["keyboard.sets"];
        return { ok: true as const, read: { values: { "keyboard.set": pick, "keyboard.sets": sets } } as never };
      },
    };
    const form = createForm(spec, noTransport, plainCells);
    await form.load();
    return { form, field: form.field("keyboard.set"), writes };
  }

  test("the field's options are the source's live elements; picking writes the { key, label } pick; a value not in the source is the field's own sentence and blocks the save", async () => {
    const { form, field, writes } = await pickForm();
    assert.deepEqual(field.options(), [
      { id: "default", name: "Default" },
      { id: "laptop", name: "Laptop" },
    ]);
    assert.equal(field.problem(), null, "the default (none) is allowed");
    field.pick({ id: "laptop", name: "Laptop" });
    assert.equal(field.problem(), null);
    await form.save();
    assert.equal(form.error(), null);
    assert.deepEqual(writes.at(-1), { "keyboard.set": { id: "laptop", name: "Laptop" }, "keyboard.sets": SETS });
    // A value the source doesn't hold: the field's problem sentence; save waits and sends nothing.
    const picks = writes.length;
    field.pick({ id: "gone", name: "Gone" });
    assert.equal(field.problem(), "Keyboard set must be one of the listed options.");
    assert.ok((form.problem() ?? "").includes("Keyboard set must be one of the listed options."));
    const out = await form.save();
    assert.deepEqual(out, { status: "skipped", why: "invalid" });
    assert.equal(writes.length, picks, "an invalid pick sends nothing");
    assert.equal(form.error(), null);
    // The source's live value drives the options: another setting's edit changes them at once.
    form.field("keyboard.sets").pick([...SETS, { id: "desk", name: "Desk", defaults: {}, overrides: {} }]);
    assert.deepEqual(field.options().map((o) => (o as { id: string }).id), ["default", "laptop", "desk"]);
  });

  test("createForm refuses an optionsFrom naming a setting outside its form", () => {
    const spec: FormSpec<"keyboard.set"> = {
      screen: "keyboard",
      label: "Keyboard",
      save: "immediate",
      settings: ["keyboard.set"],
      optionsFrom: optionsFromField,
      read: async () => ({ values: { "keyboard.set": null } }) as never,
      write: async () => ({ ok: true, read: { values: { "keyboard.set": null } } }) as never,
    };
    assert.throws(() => createForm(spec, noTransport, plainCells), /keyboard\.set's optionsFrom names keyboard\.sets, which isn't in its form Keyboard/);
    assert.throws(() => createForm({ ...spec, optionsFrom: undefined } as never, noTransport, plainCells), /keyboard\.set has optionsFrom: give its form optionsFrom/);
  });

  test("ChoiceRow draws the source options as a select (labels from the source, the chosen pick written) or as cards", async () => {
    const { field } = await pickForm();
    const select = html(() => optionsFromRow.ChoiceOptionsFromRow({ field, copy: { as: "select", hint: "Sets are shared by every device; the one you pick is in force in this browser." } } as never));
    assert.match(select, /<option value="default" data-item="keyboard\.set#default">Default<\/option>/);
    assert.match(select, /<option value="laptop" data-item="keyboard\.set#laptop">Laptop<\/option>/);
    assert.match(select, /Sets are shared by every device; the one you pick is in force in this browser\./);
    const cards = html(() => cardsRow.ChoiceCardsRow({ field, copy: { hint: "Pick one." } } as never));
    assert.match(cards, /<label class="choice" data-item="keyboard\.set#default"/);
    assert.match(cards, /<span class="choice-title" id="setting-keyboard\.set-default-title">Default<\/span>/);
    assert.match(cards, /<label class="choice" data-item="keyboard\.set#laptop"/);
    assert.match(cards, /<span class="choice-title" id="setting-keyboard\.set-laptop-title">Laptop<\/span>/);
  });

  test("R1 checks the drawn options against the source setting's live value (missing, extra and mislabelled options are red)", async () => {
    const { form, field } = await pickForm();
    const page = {
      screen: "keyboard",
      sections: [{ id: "set", items: [{ row: "keyboard.set", copy: { as: "select" } }] }],
    } as never;
    const ready = html(() => optionsFromRow.ChoiceOptionsFromRow({ field, copy: { as: "select" } } as never));
    const source = (sets: readonly unknown[]) => () => sets;
    assert.deepEqual(choiceCardProblems("keyboard", page, ready, source(SETS)), []);
    // The source lacks one drawn option: red.
    assert.deepEqual(choiceCardProblems("keyboard", page, ready, source([SETS[0]!])), ["keyboard.set#laptop: draws an option the source keyboard.sets doesn't hold"]);
    // The source holds an option nothing draws: red.
    assert.equal(choiceCardProblems("keyboard", page, ready, source([...SETS, { id: "desk", name: "Desk" }])).length, 1);
    // The source labels it differently: red.
    assert.equal(choiceCardProblems("keyboard", page, ready, source([SETS[0]!, { id: "laptop", name: "Work Laptop" }])).length, 1);
    void form;
  });
});

describe("item 142(6): look \"primary\" on a ButtonRow and a part's copy", () => {
  test("ButtonRow look primary draws button-primary beside button and its size; a part's declared look applies and a placement's overrides it", async () => {
    const actionBinding = createAction(KEYBOARD["keyboard.new-set"], saved, noTransport, plainCells);
    const out = html(() => buttons.ButtonRow({ action: actionBinding, label: "Create Set", look: "primary", size: "sm" }));
    assert.match(out, /<button[^>]*class="button button-primary button-sm"[^>]*>Create Set<\/button>/);
    const part = createActionPart(partAction([{ key: "go", label: "Go", look: "primary" }]), "go", saved, noTransport, plainCells);
    assert.match(html(() => buttons.ButtonRow({ action: part })), /<button[^>]*class="button button-primary"[^>]*>Go<\/button>/);
    assert.match(html(() => buttons.ButtonRow({ action: part, look: "quiet" })), /<button[^>]*class="button button-ghost"[^>]*>Go<\/button>/);
  });
});

void declOf;
void DECISIONS_BASE;
}
