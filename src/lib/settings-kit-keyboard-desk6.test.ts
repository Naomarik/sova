// Run: pnpm test -- src/lib/settings-kit-keyboard-desk6.test.ts
// Settings → Keyboard desk 6 fixes on the live factory (src/lib/keyboard-screen.tsx) over its form: K1 Enter on
// Cancel creates nothing; K2 switching the set stops the row's recorder explicitly (Kit 100b stop path); K3 a
// failed save is drawn once in today's words with no raw reason (key save and Delete Set) and Delete keeps its
// sentence and pick; S1 starting one item closes the others; S6 the screen wires its actions into PageView and
// resets on cleanup; R7 Undo restores exactly, clears its offer and handles refusals.
// Time (R6): 1.5-3.5 s fresh (about 1.2 s quiet): the screen's TSX compiled for Solid's SSR build (about 1 s, cached
// by content) and the in-process route; the stand-in tests alone are milliseconds.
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
import type { KeyboardSet } from "../../shared/keyboard-sets";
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

test("K1: Enter only submits from the name box; Enter on Cancel creates nothing", async () => {
  const { s, form, sc } = await setup();
  render(form);
  sc.startNew();
  sc.setNaming({ mode: "new", text: "Desk", error: null });
  let prevented = false;
  sc.nameKeyDown({ key: "Enter", target: { id: "kb-set-cancel" }, preventDefault: () => (prevented = true) });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(prevented, false, "Enter on Cancel is not the form's submit");
  assert.equal(s.puts.length, 0, "Enter on Cancel creates nothing");
  assert.ok(sc.naming() !== null, "the Cancel keydown leaves the naming form open");
  sc.nameKeyDown({ key: "Enter", target: { id: "kb-set-name" }, preventDefault: () => (prevented = true) });
  for (let i = 0; i < 50 && sc.naming() !== null; i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(prevented, "Enter in the name box submits");
  assert.equal(s.puts.length, 1);
});

test("K2: switching the set stops the row's recorder explicitly (Kit 100b stop path) and clears its stop reason", async () => {
  const { form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  render(form);
  sc.recordingChange("session.new", true);
  assert.equal(sc.recording(), "session.new");
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  sc.syncSet();
  assert.equal(sc.recording(), null, "recording ends when the set switches");
  const stopped = render(form);
  assert.ok(textOf(elementsOf(stopped, "keyboard.sets#session.new")[0] ?? "").includes("The keyboard set changed."), "the row is told to stop while it still listens");
  sc.recordingChange("session.new", false);
  assert.ok(!textOf(render(form)).includes("The keyboard set changed."), "the stop reason clears once the recorder ends");
});

test("K3: a failed save is drawn once in today's words with no raw reason", async () => {
  const { s, form, sc } = await setup();
  render(form);
  s.failPut = { status: 500, body: { error: "disk full." } };
  sc.judgeKey("session.new", "Alt+J");
  await form.save();
  await new Promise((r) => setTimeout(r, 0));
  const out = render(form);
  const lines = elementsOf(out, "keyboard.sets#failed");
  assert.equal(lines.length, 1, "one failure line");
  assert.equal(textOf(lines[0]!), "Couldn't save that. disk full. Nothing changed.");
  assert.equal((textOf(out).match(/disk full\./g) ?? []).length, 1, "the raw reason is not drawn a second time");
  assert.equal(elementsOf(out, "keyboard.sets#session.new#failed").length, 0, "no per-part raw failed line");
});

test("K3: Delete Set's failure keeps today's full sentence once, shows no raw reason, and restores the pick", async () => {
  const { s, form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  render(form);
  const before = ks.currentPick();
  s.failPut = { status: 500, body: { error: "disk full." } };
  await sc.actions["keyboard.delete-set"]!.press(async () => true);
  const out = render(form);
  const lines = elementsOf(out, "keyboard.sets#failed");
  assert.equal(lines.length, 1, "one failure line");
  assert.equal(textOf(lines[0]!), "Couldn't save that. disk full. Nothing changed.", "Delete Set keeps today's sentence");
  assert.equal((textOf(out).match(/disk full\./g) ?? []).length, 1, "no raw ButtonRow reason is drawn under Delete Set");
  assert.deepEqual(ks.currentPick(), before, "the prior pick is restored on failure");
});

test("S1: starting one item closes the others (confirms, naming, judged)", async () => {
  const { form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }, LAPTOP] });
  render(form);
  const del = sc.actions["keyboard.delete-set"]!;
  const rst = sc.actions["keyboard.reset-all"]!;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  sc.openDelete();
  await tick();
  assert.ok(del.asking());
  sc.startNew();
  await tick();
  assert.equal(del.asking(), null, "New Set closes Delete Set's confirm");
  assert.ok(sc.naming());
  sc.openResetAll();
  await tick();
  assert.equal(sc.naming(), null, "Reset All Keys closes naming");
  assert.ok(rst.asking());
  sc.startRename();
  await tick();
  assert.equal(rst.asking(), null, "Rename Set closes Reset All Keys' confirm");
  assert.ok(sc.naming());
  sc.openDelete();
  await tick();
  assert.equal(sc.naming(), null, "Delete Set closes naming");
  assert.ok(del.asking());
  sc.openResetAll();
  await tick();
  assert.equal(del.asking(), null, "Reset All Keys closes Delete Set's confirm");
  assert.ok(rst.asking());
  sc.recordingChange("session.new", false);
  sc.judgeKey("session.new", "Alt+D");
  await tick();
  assert.ok(sc.judged(), "a browser-warning key is judged");
  sc.recordingChange("session.archive", true);
  await tick();
  assert.equal(sc.judged(), null, "recording another row closes the judged warning");
  void form;
});

test("Kit 142 (1): the set pick draws Kit's ChoiceRow select over optionsFrom, each option marked keyboard.set#<set id>", async () => {
  const { form } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  const out = render(form);
  const pick = elementsOf(out, "keyboard.set")[0] ?? "";
  assert.ok(pick.includes('data-item="keyboard.set#default"'), "the select's options carry Kit's parity marks");
  assert.ok(pick.includes('data-item="keyboard.set#laptop"'));
  assert.match(pick, /<option value="laptop"[^>]*>Laptop<\/option>/);
});

test("Kit 142 (2): No Key and Undo are declared part ButtonRows with their declared labels and icons", async () => {
  const { form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  sc.setRecording("session.new");
  const noKey = elementsOf(render(form), "keyboard.sets#no-key")[0] ?? "";
  assert.match(noKey, /class="[^"]*\brow-button\b[^"]*"/, "No Key is a Kit ButtonRow root");
  assert.match(noKey, /> ?No Key<\/button>/);
  sc.setRecording(null);
  await sc.actions["keyboard.reset-all"]!.press(async () => true);
  const undo = elementsOf(render(form), "keyboard.reset-all#undo")[0] ?? "";
  assert.match(undo, /class="[^"]*\brow-button\b[^"]*"/, "Undo is a Kit ButtonRow root");
  assert.match(undo, /> ?Undo<\/button>/);
  assert.match(undo, /icon-sm/, "Undo draws the small undo icon");
});

test("Kit 142 (3): Reset and Take It From are declared part ButtonRows with filled labels", async () => {
  const moved = { ...DEFAULT_KEYS, defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" }, overrides: {} } as unknown as KSet;
  const { form, sc } = await setup({ sets: [moved] });
  render(form);
  const reset = elementsOf(render(form), "keyboard.sets#reset")[0] ?? "";
  assert.match(reset, /class="[^"]*\brow-button\b[^"]*"/, "Reset is a Kit ButtonRow root");
  const resetName = /aria-label="([^"]*)"/.exec(reset)?.[1] ?? textOf(reset);
  assert.equal(resetName, "Back to Alt+N", "the Reset part's label is filled through Kit 101's values");
  void sc;
});

test("Kit 142 (4): the judged key confirm is Kit's RowConfirm group (marks #confirm, #swap, yes/cancel) and Reset Anyway is reachable", async () => {
  const { form, sc } = await setup();
  render(form);
  sc.judgeKey("session.new", "Alt+D");
  await new Promise((r) => setTimeout(r, 0));
  const warn = elementsOf(render(form), "keyboard.sets#confirm")[0] ?? "";
  assert.match(warn, /class="confirm"[^>]*role="group"/, "Kit's confirm group");
  assert.match(warn, /data-item="keyboard\.sets#now"[^>]*>Use It Anyway<\/button>/);
  assert.match(warn, /data-item="keyboard\.sets#cancel"[^>]*>Cancel<\/button>/);
  sc.dismissJudged("session.new");
  sc.raiseJudged("session.new", { kind: "ok", chord: null, warn: "Alt+D moves to the address bar in browsers on Windows and Linux." } as never, true);
  await new Promise((r) => setTimeout(r, 0));
  const resetAnyway = elementsOf(render(form), "keyboard.sets#confirm")[0] ?? "";
  assert.match(resetAnyway, /data-item="keyboard\.sets#now"[^>]*>Reset Anyway<\/button>/);
  sc.dismissJudged("session.new");
  sc.judgeKey("session.new", "Alt+O");
  await new Promise((r) => setTimeout(r, 0));
  const clash = elementsOf(render(form), "keyboard.sets#confirm")[0] ?? "";
  const swap = elementsOf(clash, "keyboard.sets#swap")[0] ?? "";
  assert.match(swap, /data-item="keyboard\.sets#now"[^>]*>Swap Keys<\/button>/);
  assert.match(swap, /data-item="keyboard\.sets#cancel"[^>]*>Cancel<\/button>/);
});

test("Kit 142 (5): Delete Set's last-set ButtonRow stays focusable with its reason, not natively disabled", async () => {
  const { form } = await setup({ sets: [DEFAULT_KEYS] });
  const out = render(form);
  const del = elementsOf(out, "keyboard.delete-set")[0] ?? "";
  assert.match(del, /class="[^"]*\brow-button\b[^"]*"/, "Delete Set is always a Kit ButtonRow now");
  assert.match(del, /<button[^>]*aria-disabled="true"[^>]*>Delete Set<\/button>/);
  assert.ok(!/<button[^>]*\sdisabled(?:=""|\s|>)/.test(del), "the last-set Delete Set keeps focus (no native disabled)");
  assert.ok((del.includes("aria-describedby=") || textOf(del).includes("Sova keeps at least 1 set")), "its reason is named/visible");
  assert.ok(textOf(out).includes("Sova keeps at least 1 set: make another to delete this one."));
});

test("Kit 142 (6): the naming submit carries button-primary", async () => {
  const { form, sc } = await setup();
  render(form);
  sc.startNew();
  const created = elementsOf(render(form), "keyboard.new-set#form")[0] ?? "";
  assert.match(created, /<button[^>]*class="button button-primary button-sm"[^>]*>Create Set<\/button>/);
  sc.startRename();
  const renamed = elementsOf(render(form), "keyboard.new-set#form")[0] ?? "";
  assert.match(renamed, /<button[^>]*class="button button-primary button-sm"[^>]*>Rename Set<\/button>/);
});

test("K3: Reset All Keys' failed save draws one full sentence with no raw ButtonRow or part reason", async () => {
  const { s, form, sc } = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(form);
  s.failPut = { status: 500, body: { error: "disk full." } };
  await sc.actions["keyboard.reset-all"]!.press(async () => true);
  const out = render(form);
  const lines = elementsOf(out, "keyboard.sets#failed");
  assert.equal(lines.length, 1);
  assert.equal(textOf(lines[0]!), "Couldn't save that. disk full. Nothing changed.");
  assert.equal((textOf(out).match(/disk full\./g) ?? []).length, 1, "no raw ButtonRow or part reason");
  assert.equal(elementsOf(out, "keyboard.sets#session.new#failed").length, 0);
});

test("S2: Delete Set's confirm is a full-width card below the actions by class and CSS, not stretching the action buttons", async () => {
  const { form, sc } = await setup({ sets: [DEFAULT_KEYS, LAPTOP] });
  render(form);
  void sc.openDelete();
  await new Promise((r) => setTimeout(r, 0));
  const out = render(form);
  const actions = elementsOf(out, "keyboard.rename-set#cluster")[0] ?? "";
  assert.match(actions, /<div class="field row-button"[^>]*data-item="keyboard\.delete-set"[^>]*>/, "Delete Set's ButtonRow lives inside the actions cluster");
  assert.match(actions, /class="confirm"/, "the kit confirm is inside that row-button");
  const css = readFileSync("src/components/KeyboardSettings.css", "utf8");
  assert.match(css, /\.kb-set-actions \{[^}]*align-items: flex-start/, "the action buttons align to the top, so they don't stretch to the confirm's height");
  assert.match(css, /\.kb-set-actions > \.row-button \{ display: contents; \}/, "the row wrapper dissolves so its confirm can take a full row");
  assert.match(css, /\.kb-set-actions > \.row-button > \.confirm \{ flex: 1 1 100%; order: 10; \}/, "the confirm spans the full width below the action buttons");
  assert.match(css, /\.kb-set-actions \.confirm,\s*\n\.kb-foot \.confirm \{[^}]*border: var\(--stroke-thin\) solid var\(--color-border\)/, "the confirm keeps its card border");
});

test("S6: the screen's action and row-confirm bindings clear at a visit's end, and its reset clears the screen state and the form", async () => {
  const { s, form, sc } = await setup();
  render(form);
  const { endVisit } = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("../components/form/page.tsx", import.meta.url)))).href)) as {
    endVisit(forms: readonly unknown[], actions?: readonly unknown[]): void;
  };
  // A failed action leaves its error on the binding; Reset All Keys' confirm and a judged key's row confirm are open.
  s.failPut = { status: 500, body: { error: "disk full." } };
  await sc.actions["keyboard.delete-set"]!.press(() => Promise.resolve(true));
  assert.ok(sc.actions["keyboard.delete-set"]!.error() !== null, "the failed delete left its error on the action binding");
  let releaseAsk!: (v: boolean) => void;
  const askingReset = sc.actions["keyboard.reset-all"]!.press(() => new Promise<boolean>((r) => (releaseAsk = r)));
  assert.ok(sc.actions["keyboard.reset-all"]!.asking() !== null, "Reset All Keys' confirm is open on its binding");
  sc.judgeKey("session.new", "Alt+O");
  const rowConfirm = sc.confirms["keyboard.sets#confirm:session.new"]!;
  assert.ok(rowConfirm.asking() !== null, "the judged key's row confirm is open");
  // The page's visit end clears every action's error and every open action/row confirm, given the screen's bindings.
  endVisit([form], [...Object.values(sc.actions), ...Object.values(sc.confirms)]);
  assert.equal(sc.actions["keyboard.delete-set"]!.error(), null, "the action error is cleared at the visit's end");
  assert.equal(sc.actions["keyboard.reset-all"]!.asking(), null, "the action confirm is closed at the visit's end");
  assert.equal(rowConfirm.asking(), null, "the row confirm is closed at the visit's end");
  releaseAsk(false);
  await askingReset;
  // Leaving or closing resets the screen's own state and the form (what the component's cleanup calls).
  sc.startRename();
  assert.ok(sc.naming() !== null);
  field(form, "keyboard.set").pick({ id: "default", name: "Default" });
  sc.reset();
  form.reset();
  assert.equal(sc.naming(), null, "reset closes naming");
  assert.equal(sc.judged(), null, "reset clears the judged key");
  assert.equal(form.field("keyboard.set").value() ?? null, null, "the form reset drops the picked set");
});

test("R7 Undo: restores the set exactly, clears its offer on use/save/pick/another window's save, and handles refusals", async () => {
  const older: KSet = { id: "laptop", name: "Laptop", defaults: { ...KEY_DEFAULTS, "session.new": "Alt+J" }, overrides: { "go.usage": "g x" } };
  const { s, form, sc } = await setup({ sets: [DEFAULT_KEYS, older] });
  field(form, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await form.save();
  render(form);
  const before = JSON.parse(JSON.stringify(older)) as KSet;
  const reset = async () => {
    const out = await sc.actions["keyboard.reset-all"]!.press(async () => true);
    assert.equal(out.status, "saved");
  };
  // Exact restore, offer used up.
  await reset();
  assert.deepEqual(ks.undoableReset(), before, "Undo offers the set exactly as it was (frozen defaults and chosen keys)");
  await sc.undoAll();
  const back = (field(form, "keyboard.sets").value() as KSet[]).find((x) => x.id === "laptop")!;
  assert.deepEqual([back.overrides, back.defaults], [before.overrides, before.defaults], "Undo puts the exact set back");
  assert.equal(ks.undoableReset(), null, "the offer is used up");

  // Undo refused stale: another window saved after the reset; theirs show, the stale line says so, nothing overwritten.
  await reset();
  const { revision } = ks.confirmedSets()!;
  const theirs = [{ ...DEFAULT_KEYS }, { ...(before as KSet), overrides: { ...before.overrides, "go.agents": "g z" } }] as KSet[];
  s.sets = theirs;
  s.revision = revision + 1;
  await sc.undoAll();
  assert.deepEqual(ks.keyboardNotice(), ks.STALE_LINE);
  assert.deepEqual((field(form, "keyboard.sets").value() as KSet[]).find((x) => x.id === "laptop")!.overrides, theirs[1]!.overrides, "the other window's keys are shown");
  assert.deepEqual(s.sets, theirs, "nothing was written over them");
  assert.equal(ks.undoableReset(), null, "the stale reload clears the offer");

  // Offer goes at the next save, the next pick, and another window's save.
  s.revision = revision + 1;
  s.sets = [{ ...DEFAULT_KEYS }, { ...(before as KSet) }] as KSet[];
  const reloaded = await setup({ sets: s.sets });
  const f2 = reloaded.form;
  const sc2 = reloaded.sc;
  field(f2, "keyboard.set").pick({ id: "laptop", name: "Laptop" });
  await f2.save();
  render(f2);
  await sc2.actions["keyboard.reset-all"]!.press(async () => true);
  assert.ok(ks.undoableReset());
  const offeredSet = ks.undoableReset() as unknown as KeyboardSet;
  field(f2, "keyboard.sets").pick([{ ...DEFAULT_KEYS }, { ...offeredSet, overrides: { ...offeredSet.overrides, "sidebar.toggle": "Alt+Z" } }] as KSet[] as unknown as KeyboardSet[]);
  await f2.save();
  assert.equal(ks.undoableReset(), null, "the next save clears the offer");
  await sc2.actions["keyboard.reset-all"]!.press(async () => true);
  assert.ok(ks.undoableReset());
  field(f2, "keyboard.set").pick({ id: "default", name: "Default" });
  await f2.save();
  assert.equal(ks.undoableReset(), null, "the next pick clears the offer");
  await sc2.actions["keyboard.reset-all"]!.press(async () => true);
  assert.ok(ks.undoableReset());
  ks.applyKeyboardSetsAnswer({ state: "ok", revision: reloaded.s.revision + 1, document: { sets: [{ ...DEFAULT_KEYS }, { ...(before as KSet) }] as KSet[] as unknown as KeyboardSet[] } });
  assert.equal(ks.undoableReset(), null, "another window's save clears the offer");

  // A failed reset offers no Undo and keeps the keys; a failed Undo keeps its offer.
  const fail = await setup({ sets: [{ ...DEFAULT_KEYS, overrides: { "session.new": "Alt+Y" } }] });
  render(fail.form);
  fail.s.failPut = { status: 500, body: { error: "disk full." } };
  await fail.sc.actions["keyboard.reset-all"]!.press(async () => true);
  assert.equal(ks.undoableReset(), null, "a failed reset offers no Undo");
  assert.deepEqual((field(fail.form, "keyboard.sets").value() as KSet[])[0]!.overrides, { "session.new": "Alt+Y" }, "and the keys stay");
  fail.s.failPut = null;
  await fail.sc.actions["keyboard.reset-all"]!.press(async () => true);
  const offered = ks.undoableReset();
  assert.ok(offered);
  fail.s.failPut = { status: 500, body: { error: "disk full." } };
  await fail.sc.undoAll();
  assert.deepEqual(ks.undoableReset(), offered, "a failed Undo keeps its offer");
  fail.s.failPut = null;
  await fail.sc.undoAll();
  assert.deepEqual((field(fail.form, "keyboard.sets").value() as KSet[])[0]!.overrides, { "session.new": "Alt+Y" }, "and a retry puts the keys back");
});
