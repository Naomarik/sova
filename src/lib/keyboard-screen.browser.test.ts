// Run: pnpm test -- src/lib/keyboard-screen.browser.test.ts (Solid's reactive build).
// Settings → Keyboard unit DOM cases (Solid's universal renderer over the shared unit DOM shim in
// src/lib/test-dom-shim.test.helper.ts — plain nodes, focus/selection, real mouse order, no browser or layout; a shim
// unit test under --conditions=browser, never real-browser or Chrome coverage):
// K1 the naming form opens focused with its text selected, typing works, Enter only submits from the box, Enter on
// Cancel creates nothing, Escape cancels; S3 Reset All Keys focuses its kit confirm on open and Undo after
// confirming, and Cancel returns focus to its opener; K2 key rows keep the same element across a search keystroke
// and a key save (search keeps focus); R1 clicking No Key while recording keeps the button through the focus change
// and saves with one PUT; R2 clicking another row's key while a judged confirm is open closes the confirm without
// moving focus or stopping the new recording. Frame's Kit 119 Chrome case proves a real browser keeps focus; desk 6's
// Chrome probe confirms S2's real layout.
// Time (R6): 2-4 s fresh (about 2.5 s quiet): babel-preset-solid compiles the screen/kit .tsx graph for the universal
// renderer once per run (no browser, no socket; the tests themselves are milliseconds).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import {
  byMark,
  byText,
  click,
  contains,
  createTestDom,
  createUniversalCompiler,
  findAll,
  installTestDom,
  keyDown,
  mouseClick,
  tabTo,
  textOf,
  typeText,
  type DomNode,
  type TestDom,
} from "./test-dom-shim.test.helper";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const doc: TestDom = createTestDom();
const restoreDom = installTestDom(doc);
const compiler = createUniversalCompiler(ROOT);

// Browser storage, the route and a minimal window (the recorder listens on window keydown) before the screen loads.
const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, String(v)),
  removeItem: (k: string) => void stored.delete(k),
};
const winListeners = new Map<string, Set<(e: unknown) => void>>();
(globalThis as Record<string, unknown>).window = {
  addEventListener(type: string, fn: (e: unknown) => void) {
    let set = winListeners.get(type);
    if (!set) winListeners.set(type, (set = new Set()));
    set.add(fn);
  },
  removeEventListener(type: string, fn: (e: unknown) => void) {
    winListeners.get(type)?.delete(fn);
  },
};
const windowKeydown = (ev: { immediateStopped?: boolean } & Record<string, unknown>): void => {
  for (const fn of [...(winListeners.get("keydown") ?? [])]) {
    if (ev.immediateStopped) break;
    fn(ev);
  }
};
const pressWindowKey = (key: string, code: string, opts: { altKey?: boolean; shiftKey?: boolean } = {}): { prevented: boolean } => {
  let prevented = false;
  const ev = {
    key,
    code,
    altKey: !!opts.altKey,
    ctrlKey: false,
    metaKey: false,
    shiftKey: !!opts.shiftKey,
    repeat: false,
    isComposing: false,
    immediateStopped: false,
    preventDefault() {
      prevented = true;
    },
    stopImmediatePropagation() {
      ev.immediateStopped = true;
    },
  };
  windowKeydown(ev);
  return { prevented };
};
type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
let serverSets: KSet[] = [];
let revision = 0;
let puts = 0;
let putFail: { status: number; body: unknown } | null = null;
let putGate: Promise<void> | null = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (url.includes("/api/settings/keybindings")) {
    if (!init?.method || init.method === "GET") return Response.json({ state: "ok", revision, document: { sets: serverSets } });
    if (init.method === "PUT") {
      if (putGate) await putGate;
      if (putFail) return Response.json(putFail.body as object, { status: putFail.status });
      puts++;
      const body = JSON.parse(String(init.body)) as { document: { sets: KSet[] } };
      serverSets = body.document.sets;
      revision++;
      return Response.json({ state: "ok", revision, document: { sets: serverSets } });
    }
  }
  return new Response("no route", { status: 404 });
}) as typeof fetch;
after(() => {
  void (globalThis.fetch = realFetch);
  restoreDom();
  compiler.dispose();
  delete (globalThis as Record<string, unknown>).localStorage;
  delete (globalThis as Record<string, unknown>).window;
});

const solid = await import("solid-js");
const { solidCells } = await import("./settings-kit/solid");
const { makeKeyboardForm } = await import("./settings-forms/keyboard");
const { keyCaptureClock } = await import("./settings-kit/key-recorder");

const shimMod = (await import(compiler.shimUrl)) as {
  insert: (parent: DomNode, accessor: () => unknown) => void;
  createComponent: (comp: (props: Record<string, unknown>) => unknown, props: Record<string, unknown>) => unknown;
};
const screenMod = (await import(pathToFileURL(compiler.compile(join(ROOT, "src/lib/keyboard-screen.tsx"))).href)) as {
  keyboardScreen: (forms: readonly unknown[], t?: unknown, cells?: unknown, o?: Record<string, unknown>) => Record<string, any>;
};
// Test-only probe: expose the screen module's live form and screen state in the compiled temp module so a mounted
// disposal test can assert the component's own cleanup cleared them (no product code changes).
const componentPath = compiler.compile(join(ROOT, "src/components/KeyboardSettings.tsx"));
writeFileSync(componentPath, `${readFileSync(componentPath, "utf8")}\nexport const __probe = { form: _form, live: LIVE };\n`);
const componentMod = (await import(pathToFileURL(componentPath).href)) as {
  KeyboardSettingsSection: (props: Record<string, unknown>) => unknown;
  __probe: { form: { dirty(): boolean; error(): unknown; saving(): boolean; field(id: string): { value(): unknown; pick(v: unknown): void } }; live: { actions: Record<string, any>; confirms: Record<string, any> } };
};

const DEFAULT_SET: KSet = { id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+Y" } };
const LAPTOP_SET: KSet = { id: "laptop", name: "Laptop", defaults: {}, overrides: { "session.new": "Alt+Y" } };
const tick = async (ms = 0) => {
  await new Promise((r) => setTimeout(r, ms));
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};
const until = async (what: string, cond: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await tick(2);
  }
  assert.fail(`${what}: never happened`);
};
const rowButton = (root: DomNode, id: string): DomNode => {
  const row = byMark(root, `keyboard.sets#${id}`)[0];
  assert.ok(row, `${id}: row drawn`);
  const btn = findAll(row, (n) => n.tag === "button" && String(n.props?.class ?? "").includes("kb-key"))[0];
  assert.ok(btn, `${id}: key button drawn`);
  return btn;
};

test("K1 + S3 on the mounted screen: naming focuses/selects its box, Enter only from the box, Enter on Cancel creates nothing, Escape cancels; Reset All Keys focuses its confirm and Undo, Cancel returns focus to its opener", { timeout: 20_000 }, async () => {
  serverSets = [{ ...DEFAULT_SET, overrides: { ...DEFAULT_SET.overrides } }, { ...LAPTOP_SET, overrides: { ...LAPTOP_SET.overrides } }];
  revision = 0;
  puts = 0;
  stored.clear();
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () => shimMod.createComponent(componentMod.KeyboardSettingsSection, {}));
    return d;
  });
  try {
    await until("Keyboard screen read", () => byMark(root, "keyboard.set").length > 0);
    await until("Keyboard rows read", () => byMark(root, "keyboard.sets#session.new").length > 0);
    await tick();

    // K1: New Set opens focused with an empty selected box; typing without clicking lands in it.
    mouseClick(doc, byMark(root, "keyboard.new-set#start")[0]!);
    await until("naming form drawn", () => !!doc.getElementById("kb-set-name"));
    await until("name box focused", () => doc.activeElement === doc.getElementById("kb-set-name"));
    const nameBox = doc.getElementById("kb-set-name")!;
    assert.deepEqual([nameBox.selectionStart, nameBox.selectionEnd], [0, 0]);
    typeText(nameBox, "Desk K1");
    await tick();
    assert.equal(nameBox.value, "Desk K1", "typing lands in the focused box without clicking it");
    mouseClick(doc, byText(root, "button", "Cancel")!);
    await until("Cancel closes naming", () => !doc.getElementById("kb-set-name"));

    // Rename Set: the existing name is focused and selected.
    mouseClick(doc, byMark(root, "keyboard.rename-set")[0]!);
    await until("rename box drawn", () => !!doc.getElementById("kb-set-name"));
    await until("rename box focused", () => doc.activeElement === doc.getElementById("kb-set-name"));
    const renameBox = doc.getElementById("kb-set-name")!;
    assert.equal(renameBox.value, "Default");
    assert.deepEqual([renameBox.selectionStart, renameBox.selectionEnd], [0, "Default".length], "opening the naming form selects the existing name");
    assert.equal(keyDown(renameBox, "Escape").defaultPrevented, false);
    await until("Escape closes naming", () => !doc.getElementById("kb-set-name"));

    // Enter on the focused Cancel button creates nothing and sends no request.
    mouseClick(doc, byMark(root, "keyboard.new-set#start")[0]!);
    await until("naming form drawn again", () => !!doc.getElementById("kb-set-name"));
    typeText(doc.getElementById("kb-set-name")!, "Never Made");
    await tick();
    const cancel = byMark(root, "keyboard.new-set#cancel")[0]!;
    cancel.focus!();
    assert.equal(doc.activeElement, cancel);
    const before = puts;
    const { defaultPrevented } = keyDown(cancel, "Enter");
    if (!defaultPrevented) click(cancel); // the browser activates the focused Cancel button on Enter
    await tick(10);
    assert.equal(defaultPrevented, false, "Enter on Cancel is not the form's submit");
    assert.equal(puts, before, "Enter on Cancel sends no request");
    assert.equal(doc.getElementById("kb-set-name"), null, "Enter on Cancel activates Cancel and closes naming");
    assert.ok(!findAll(root, (n) => n.tag === "option" && textOf(n).trim() === "Never Made").length, "Enter on Cancel creates no set");

    // Enter in the name box submits and creates the set.
    mouseClick(doc, byMark(root, "keyboard.new-set#start")[0]!);
    await until("naming form drawn for submit", () => !!doc.getElementById("kb-set-name"));
    const box = doc.getElementById("kb-set-name")!;
    typeText(box, "Desk K1");
    await tick();
    assert.equal(keyDown(box, "Enter").defaultPrevented, true, "Enter in the name box submits");
    await until("Create Set saves", () => puts > before);
    await until("the new set is an option", () => findAll(root, (n) => n.tag === "option" && textOf(n).trim() === "Desk K1").length > 0);

    // S3: Reset All Keys' confirm is named and described and never takes the focus itself (the kit puts it on Cancel:
    // server/forms-confirm-focus-browser.integration.test.ts), Cancel returns focus to its opener, confirming focuses Undo.
    const opener = byMark(root, "keyboard.reset-all")[0]!;
    const openerBtn = findAll(opener, (n) => n.tag === "button")[0]!;
    mouseClick(doc, openerBtn);
    await until("Reset confirm drawn", () => byMark(root, "keyboard.reset-all#confirm").length > 0);
    const confirm = byMark(root, "keyboard.reset-all#confirm")[0]!;
    await until("the confirm has its id", () => confirm.id === "kb-reset-all");
    assert.equal(confirm.props!["tabindex"], undefined);
    assert.notEqual(doc.activeElement, confirm);
    assert.equal(confirm.props!["aria-describedby"], "kb-reset-all-why");
    mouseClick(doc, byText(confirm, "button", "Cancel")!);
    await until("Cancel returns focus to the Reset All Keys opener", () => doc.activeElement === openerBtn);
    mouseClick(doc, openerBtn);
    await until("Reset confirm drawn again", () => byMark(root, "keyboard.reset-all#confirm").length > 0);
    const confirm2 = byMark(root, "keyboard.reset-all#confirm")[0]!;
    mouseClick(doc, byText(confirm2, "button", "Reset All Keys")!);
    await until("Undo drawn", () => byMark(root, "keyboard.reset-all#undo").length > 0);
    await until("a successful reset focuses Undo", () => !!doc.activeElement && contains(byMark(root, "keyboard.reset-all#undo")[0]!, doc.activeElement));
  } finally {
    dispose();
    await tick();
  }
});

test("K2 on the mounted key rows: the same row element stays across a search keystroke and a key save, and search keeps its focus", { timeout: 20_000 }, async () => {
  serverSets = [{ id: "default", name: "Default", defaults: {}, overrides: {} }];
  revision = 0;
  puts = 0;
  stored.clear();
  const transport = ((path: string, init?: RequestInit) => globalThis.fetch(path, init)) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(transport, solidCells);
  await form.load();
  const sc = screenMod.keyboardScreen([form], transport, solidCells, {});
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () =>
      sc.renderKeyRows(
        form.field("keyboard.sets" as never),
        (id: string, spec: unknown) => form.part(id as never, spec as never),
      ),
    );
    return d;
  });
  try {
    await tick();
    const rowBefore = byMark(root, "keyboard.sets#session.new")[0]!;
    assert.ok(rowBefore, "the New session row is drawn");
    const search = findAll(root, (n) => n.tag === "input" && n.id === "kb-search")[0]!;
    assert.ok(search, "the search box is drawn");
    search.focus!();
    typeText(search, "new");
    await tick();
    assert.equal(byMark(root, "keyboard.sets#session.new")[0], rowBefore, "a search keystroke keeps the same row element");
    assert.equal(doc.activeElement, search, "typing in search keeps focus in the search box");
    (form.field("keyboard.sets" as never) as unknown as { pick(v: unknown): void }).pick([
      { id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+J" } },
    ]);
    const out = await form.save();
    assert.equal(out.status, "saved");
    await tick();
    const rowAfterSave = byMark(root, "keyboard.sets#session.new")[0];
    assert.equal(rowAfterSave, rowBefore, "a key save keeps the same row element");
    assert.ok(textOf(rowAfterSave!).includes("Alt+J"), "and the row's key follows the save");
  } finally {
    dispose();
  }
});

test("R1: clicking No Key while recording keeps it through the focus change and saves with exactly one PUT", { timeout: 20_000 }, async () => {
  serverSets = [{ ...DEFAULT_SET, overrides: { ...DEFAULT_SET.overrides } }];
  revision = 0;
  puts = 0;
  stored.clear();
  const transport = ((path: string, init?: RequestInit) => globalThis.fetch(path, init)) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(transport, solidCells);
  await form.load();
  const sc = screenMod.keyboardScreen([form], transport, solidCells, {});
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () =>
      sc.renderKeyRows(
        form.field("keyboard.sets" as never),
        (id: string, spec: unknown) => form.part(id as never, spec as never),
      ),
    );
    return d;
  });
  try {
    await tick();
    const keyBtn = rowButton(root, "session.new");
    mouseClick(doc, keyBtn);
    await until("recording starts", () => keyBtn.props!["aria-pressed"] === true);
    await until("No Key drawn while recording", () => byMark(root, "keyboard.sets#no-key").length > 0);
    const noKeyRoot = byMark(root, "keyboard.sets#no-key")[0]!;
    const noKeyBtn = findAll(noKeyRoot, (n) => n.tag === "button")[0]!;
    // The real mouse order: pointerdown on No Key, focusout from the key button (relatedTarget No Key), focusin,
    // focus, then click. The button must still be in the document for the click to land.
    mouseClick(doc, noKeyBtn);
    await until("No Key saves one PUT", () => puts === 1, 5000);
    await until("the row says No key", () => textOf(rowButton(root, "session.new")).includes("No key"));
    assert.equal(puts, 1, "exactly one PUT for No Key");
    assert.equal(byMark(root, "keyboard.sets#no-key").length, 0, "No Key hides once the row has no key");
    const saved = (form.field("keyboard.sets" as never) as unknown as { value(): KSet[] }).value()[0]!;
    assert.equal(saved.overrides["session.new"], null);
  } finally {
    dispose();
  }
});

test("T1: Tab from the key button lands on No Key and Enter saves it with one PUT", { timeout: 20_000 }, async () => {
  serverSets = [{ ...DEFAULT_SET, overrides: { ...DEFAULT_SET.overrides } }];
  revision = 0;
  puts = 0;
  stored.clear();
  const transport = ((path: string, init?: RequestInit) => globalThis.fetch(path, init)) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(transport, solidCells);
  await form.load();
  const sc = screenMod.keyboardScreen([form], transport, solidCells, {});
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () =>
      sc.renderKeyRows(
        form.field("keyboard.sets" as never),
        (id: string, spec: unknown) => form.part(id as never, spec as never),
      ),
    );
    return d;
  });
  try {
    await tick();
    const keyBtn = rowButton(root, "session.new");
    mouseClick(doc, keyBtn);
    await until("recording starts", () => keyBtn.props!["aria-pressed"] === true);
    await until("No Key drawn while recording", () => byMark(root, "keyboard.sets#no-key").length > 0);
    const noKeyBtn = findAll(byMark(root, "keyboard.sets#no-key")[0]!, (n) => n.tag === "button")[0]!;
    // Tab in the browser's real order: the keydown reaches window listeners, then a microtask checkpoint runs
    // (Chrome's microtasks land before the default focus move), then focus moves from the key button to No Key
    // (focusout with relatedTarget No Key, focusin).
    const moved = await tabTo(doc, noKeyBtn, (ev) => windowKeydown(ev as { immediateStopped?: boolean } & Record<string, unknown>));
    assert.equal(moved, true, "Tab lands focus on No Key");
    assert.equal(doc.activeElement, noKeyBtn, "Tab lands focus on No Key");
    await tick(); // the 0 ms task that clears the recorder runs before the person's next keypress
    assert.equal(doc.activeElement, noKeyBtn, "focus stays on No Key after the recorder clears");
    assert.equal(byMark(root, "keyboard.sets#no-key").length, 1, "No Key stays drawn while focus is on it");
    // Enter on the focused No Key button activates it (click) and saves one PUT.
    const enter = keyDown(noKeyBtn, "Enter");
    assert.equal(enter.defaultPrevented, false, "Enter is not taken from the button");
    if (contains(root, noKeyBtn)) click(noKeyBtn);
    await until("Enter on No Key saves one PUT", () => puts === 1, 5000);
    await until("the row says No key", () => textOf(rowButton(root, "session.new")).includes("No key"));
    assert.equal(puts, 1, "exactly one PUT for No Key");
    const saved = (form.field("keyboard.sets" as never) as unknown as { value(): KSet[] }).value()[0]!;
    assert.equal(saved.overrides["session.new"], null);
  } finally {
    dispose();
  }
});

test("R2: clicking another row's key while a judged confirm is open closes the confirm without moving focus or stopping the new recording", { timeout: 20_000 }, async () => {
  serverSets = [{ id: "default", name: "Default", defaults: {}, overrides: { "session.new": "Alt+Y" } }];
  revision = 0;
  puts = 0;
  stored.clear();
  const transport = ((path: string, init?: RequestInit) => globalThis.fetch(path, init)) as import("../../shared/settings-kit").Transport;
  const form = makeKeyboardForm(transport, solidCells);
  await form.load();
  const sc = screenMod.keyboardScreen([form], transport, solidCells, {});
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () =>
      sc.renderKeyRows(
        form.field("keyboard.sets" as never),
        (id: string, spec: unknown) => form.part(id as never, spec as never),
      ),
    );
    return d;
  });
  const realClockSet = keyCaptureClock.set;
  keyCaptureClock.set = (fn: () => void) => setTimeout(fn, 0); // the 1.5 s sequence wait runs at once in this test
  try {
    await tick();
    const keyA = rowButton(root, "session.new");
    const keyB = rowButton(root, "session.archive");
    // Record a key on row A that warns (Alt+D uses the address bar in browsers), raising the judged confirm.
    mouseClick(doc, keyA);
    await until("row A listens", () => keyA.props!["aria-pressed"] === true);
    await until("window keydown listener installed", () => (winListeners.get("keydown")?.size ?? 0) > 0);
    pressWindowKey("d", "KeyD", { altKey: true });
    await until("judged confirm drawn", () => byMark(root, "keyboard.sets#confirm").length > 0, 5000);
    assert.ok(byMark(root, "keyboard.sets#confirm").length > 0, "Alt+D asks Use It Anyway");
    // Click row B's key button with the real mouse order; row B must keep focus and keep recording.
    mouseClick(doc, keyB);
    await until("judged confirm closes", () => byMark(root, "keyboard.sets#confirm").length === 0);
    await tick(10);
    assert.equal(doc.activeElement, keyB, "focus stays on row B's key button");
    assert.equal(keyB.props!["aria-pressed"], true, "row B keeps recording");
    assert.equal(byMark(root, "keyboard.sets#confirm").length, 0, "the judged confirm is gone");
    // A key pressed now records on row B and saves one PUT.
    const before = puts;
    pressWindowKey("9", "Digit9", { altKey: true, shiftKey: true });
    await until("row B saves its key", () => puts === before + 1, 5000);
    const saved = (form.field("keyboard.sets" as never) as unknown as { value(): KSet[] }).value()[0]!;
    assert.ok(typeof saved.overrides["session.archive"] === "string" && saved.overrides["session.archive"]!.length > 0, "row B's key was saved");
    // A person's Cancel of a judged confirm still closes it and focuses that row.
    mouseClick(doc, keyB);
    await until("row B listens again", () => keyB.props!["aria-pressed"] === true);
    await until("window keydown listener installed again", () => (winListeners.get("keydown")?.size ?? 0) > 0);
    pressWindowKey("d", "KeyD", { altKey: true });
    await until("judged confirm drawn on row B", () => byMark(root, "keyboard.sets#confirm").length > 0, 5000);
    const confirmB = byMark(root, "keyboard.sets#confirm")[0]!;
    mouseClick(doc, byText(confirmB, "button", "Cancel")!);
    await until("deliberate Cancel closes the confirm", () => byMark(root, "keyboard.sets#confirm").length === 0);
    await until("deliberate Cancel focuses the row's key button", () => doc.activeElement === keyB);
  } finally {
    keyCaptureClock.set = realClockSet;
    dispose();
  }
});

test("mounted KeyboardSettings disposal clears a failed action error, an open row confirm and a dirty form", { timeout: 20_000 }, async () => {
  serverSets = [{ ...DEFAULT_SET, overrides: { ...DEFAULT_SET.overrides } }];
  revision = 0;
  puts = 0;
  putFail = null;
  stored.clear();
  const root: DomNode = { kind: "el", tag: "root", props: {}, children: [], parent: null, id: "", value: "" };
  doc.setRoot(root);
  doc.activeElement = null;
  const dispose = solid.createRoot((d) => {
    shimMod.insert(root, () => shimMod.createComponent(componentMod.KeyboardSettingsSection, {}));
    return d;
  });
  const probe = componentMod.__probe;
  try {
    await until("Keyboard rows read", () => byMark(root, "keyboard.sets#session.new").length > 0);
    await tick();
    // A failed action leaves its error on the screen's action binding (deleting the only set is refused).
    await probe.live.actions["keyboard.delete-set"]!.press(() => Promise.resolve(true));
    assert.ok(probe.live.actions["keyboard.delete-set"]!.error() !== null, "the refused delete left its error on the action binding");
    // A failed save leaves its error on the form and draws the failed action line.
    putFail = { status: 500, body: { error: "disk full." } };
    mouseClick(doc, byMark(root, "keyboard.new-set#start")[0]!);
    await until("naming form drawn", () => !!doc.getElementById("kb-set-name"));
    typeText(doc.getElementById("kb-set-name")!, "Desk Failed");
    await tick();
    keyDown(doc.getElementById("kb-set-name")!, "Enter");
    await until("the failed save leaves the form error and the failed line", () => probe.form.error() !== null && byMark(root, "keyboard.sets#failed").length > 0);
    putFail = null;
    // A judged key raises its row confirm through the mounted row recorder.
    const keyBtn = rowButton(root, "session.new");
    mouseClick(doc, keyBtn);
    await until("recording starts", () => keyBtn.props!["aria-pressed"] === true);
    pressWindowKey("o", "KeyO", { altKey: true });
    await until("judged confirm drawn", () => byMark(root, "keyboard.sets#confirm").length > 0);
    assert.ok(probe.live.confirms["keyboard.sets#confirm:session.new"]!.asking() !== null, "the row confirm is open");
    // A held write keeps the form dirty until it settles: the change is a picked key override (immediate save).
    let releasePut!: () => void;
    putGate = new Promise<void>((r) => (releasePut = r));
    const sets = probe.form.field("keyboard.sets").value() as KSet[];
    probe.form.field("keyboard.sets").pick(sets.map((x, i) => (i === 0 ? { ...x, overrides: { ...x.overrides, "session.new": "Alt+J" } } : x)));
    await until("the held save leaves the form dirty", () => probe.form.dirty() && probe.form.saving());
    // Disposing the mounted screen runs its own cleanup: the action error, the row confirm and the dirty form clear.
    dispose();
    await until("disposal cleared the action error", () => probe.live.actions["keyboard.delete-set"]!.error() === null);
    assert.equal(probe.live.confirms["keyboard.sets#confirm:session.new"]!.asking(), null, "disposal closed the row confirm");
    assert.equal(probe.form.dirty(), false, "disposal reset the dirty form");
    assert.equal(probe.form.error(), null, "disposal cleared the form error");
    releasePut();
    putGate = null;
    await tick();
    assert.equal(probe.form.dirty(), false, "the settled write after disposal leaves the form clean");
  } finally {
    putFail = null;
    putGate = null;
  }
});
