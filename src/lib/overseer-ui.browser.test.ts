// Run: pnpm test -- src/lib/overseer-ui.browser.test.ts (Solid's reactive build; unit DOM shim, no Chrome).
// Overseer's real screen pieces under the shared unit DOM shim (no Chrome): the G3 Quick actions editor's controls
// through the form (kit PartPickButton for Add/Remove, kit ReorderButtons for Move Up/Down, the view-only local
// Edit/Done), a blocking invalid row opening on its own (OVR-006, the kit fold rule), the section-head Reset to
// Defaults buttons staging each group's defaults only (OVR-011/057/058), and the page's unmount clearing a failed
// save's reason through the kit's endVisit. Time (R6): measured 3.3 s fresh (cold shared compile cache: the universal
// compiler compiles the DOM helper and the Solid modules) and about 1 s with the cache warm; over the 2 s unit target
// only by the compiler's first compile, under the 5 s ceiling.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");
import { pathToFileURL } from "node:url";
import type { OverseerSettings, OverseerSettingsInfo } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { DEFAULT_CAPS, DEFAULT_PAIR_NOTES, DEFAULT_QUICK_ACTIONS, defaultExplorer } from "../../shared/overseer-limits";
import { OVERSEER_FORM, NOTES_ROUTE, SETTINGS_ROUTE } from "./settings-forms/overseer";
import { solidCells } from "./settings-kit/solid";
import { createForm } from "./settings-kit/form";
import "./settings-kit/all-declarations.test.helper";
import { byMark, click, createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick, textOf, typeText, type DomNode, type TestDom } from "./test-dom-shim.test.helper";
import { NOTES_CONFLICT_MESSAGE } from "./overseer-form";
import { bindQuickActionPart } from "./overseer-quick-actions-form";

const defaults = () => ({ quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })), caps: { ...DEFAULT_CAPS }, explorer: defaultExplorer(), pairNotesEachWay: DEFAULT_PAIR_NOTES });
const freshSettings = (): OverseerSettings => ({
  version: 2,
  model: null,
  thinking: null,
  extraSystemPrompt: "",
  proactivity: "badge",
  quickActions: DEFAULT_QUICK_ACTIONS.map((a) => ({ ...a })),
  caps: { ...DEFAULT_CAPS },
  explorer: defaultExplorer(),
  autoResume: true,
  pairNotesEachWay: DEFAULT_PAIR_NOTES,
});

function server(init: { conflictNotesPut?: boolean } = {}) {
  const s = {
    settings: freshSettings(),
    notes: "",
    file: "/home/proof/.pi/agent/sova/overseer.json",
    puts: [] as OverseerSettings[],
    failWrite: false,
    conflictNotesPut: init.conflictNotesPut === true,
  };
  const info = (): OverseerSettingsInfo => ({ settings: s.settings, defaults: defaults(), file: s.file });
  const t: Transport = async (path, req) => {
    if (path === SETTINGS_ROUTE) {
      if (!req?.method) return Response.json(info());
      if (req.method === "PUT") {
        s.puts.push(JSON.parse(String(req.body)) as OverseerSettings);
        if (s.failWrite) return Response.json({ error: "disk full" }, { status: 500 });
        s.settings = JSON.parse(String(req.body)) as OverseerSettings;
        return Response.json(info());
      }
    }
    if (path === NOTES_ROUTE) {
      if (!req?.method) return Response.json({ text: s.notes });
      if (req.method === "PUT") {
        if (s.conflictNotesPut) return Response.json({ error: "the notes changed" }, { status: 409 });
        return Response.json({ text: s.notes });
      }
    }
    return new Response("no route", { status: 404 });
  };
  return { s, t };
}

async function loadedForm(init: { conflictNotesPut?: boolean } = {}) {
  const { s, t } = server(init);
  const form = createForm(OVERSEER_FORM, t, solidCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return { s, form };
}

let cleanup: (() => void) | undefined;
const tick = () => new Promise((r) => setTimeout(r, 0));

async function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./overseer-ui.test.helper.tsx", import.meta.url).pathname);
  const fixture = (await import(fixtureUrl)) as typeof import("./overseer-ui.test.helper");
  const shim = (await import(compiler.shimUrl)) as { render(code: () => unknown, root: ReturnType<typeof makeNode>): () => void; createComponent(comp: unknown, props: Record<string, unknown>): unknown };
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  cleanup = () => {
    restore();
    compiler.dispose();
  };
  return { doc, root, fixture, shim };
}

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

const qaList = (form: FormBinding<any>): readonly { id: string; label: string; description: string; prompt: string }[] =>
  (form.field("overseer.quick-actions") as unknown as { value(): readonly { id: string; label: string; description: string; prompt: string }[] }).value();

test("the quick actions editor: Edit/Done and several open rows, Add focuses Label, Move Up and Remove act through the form; an invalid row opens and stays open", async () => {
  const { doc, root, fixture, shim } = await mountFixture();
  const { s, form } = await loadedForm();
  const { source, openSet } = fixture.bindTestSource(form);
  shim.render(() => shim.createComponent(fixture.EditorMount, { form }), root);
  await tick();
  assert.deepEqual(qaList(form).map((a) => a.id), ["get-moving", "tidy"]);

  // Edit opens a row; several rows may be open at once, as today (master:132-137).
  let edits = byMark(root, "overseer.quick-actions#edit");
  assert.equal(edits.length, 2);
  assert.equal(textOf(edits[0]!), "Edit");
  assert.deepEqual(
    edits.map((b) => b.props?.["aria-label"]),
    ["Edit Get Things Moving", "Edit Tidy Up"],
    "Edit carries the action's name (master src/components/OverseerSettings.tsx:413)",
  );
  mouseClick(doc, edits[0]!);
  await tick();
  assert.deepEqual([...openSet()], ["get-moving"]);
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[0]!), "Done");
  assert.equal(
    byMark(root, "overseer.quick-actions#edit")[0]!.props?.["aria-label"],
    "Done editing Get Things Moving",
    "Done carries the action's name (master src/components/OverseerSettings.tsx:413)",
  );
  // Remove's item-named accessible name ("Remove Get Things Moving", master OverseerSettings.tsx:473) waits on Kit's
  // filled item template in the part-pick copy (item 120 R1 requires the copy word exactly today; named Kit gap).
  assert.equal(
    byMark(root, "overseer.quick-actions#move")[0]!.children!.find((n) => n.kind === "el" && n.tag === "button" && n.props?.["data-reorder-by"] === "up")?.props?.["aria-label"],
    "Move Get Things Moving up",
    "Move Up keeps the action's name (master src/components/OverseerSettings.tsx:455)",
  );
  assert.equal(byMark(root, "overseer.quick-actions#move").length, 1, "the open row draws the kit reorder control");
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[1]!);
  await tick();
  assert.deepEqual([...openSet()].sort(), ["get-moving", "tidy"], "opening a second row keeps the first open (as master)");
  assert.equal(byMark(root, "overseer.quick-actions#move").length, 2);
  // Done closes only its own row.
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[0]!);
  await tick();
  assert.deepEqual([...openSet()], ["tidy"]);

  // Add Quick Action: the kit part-pick button stages a new empty row, opens it and puts focus in its Label (OVR-042).
  const add = byMark(root, "overseer.quick-actions#add")[0]!;
  assert.equal(textOf(add), "Add Quick Action");
  mouseClick(doc, add);
  await tick();
  await tick();
  assert.deepEqual(qaList(form).map((a) => a.id), ["get-moving", "tidy", "custom-3"], "Add stages the new row last");
  assert.equal(openSet().has("custom-3"), true, "Add opens the new row");
  const labelBox = doc.getElementById("setting-overseer.quick-actions#label-custom-3")!;
  assert.ok(labelBox, "the new row's Label box is drawn");
  assert.equal(doc.activeElement, labelBox, "Add puts focus in the new row's Label");
  assert.match(form.problem() ?? "", /Quick action 3's label can't be empty/, "the empty row holds Save");
  typeText(doc.getElementById("setting-overseer.quick-actions#label-custom-3")!, "Tidy Desk");
  typeText(doc.getElementById("setting-overseer.quick-actions#prompt-custom-3")!, "Sort it out.");
  await tick();
  assert.equal(qaList(form)[2]!.label, "Tidy Desk", "typing goes through the form's part binding");
  assert.equal(form.problem(), null, "filled, the row no longer holds Save");

  // Move Up on the new row (index 2) moves it one place up through the kit reorder control (OVR-041).
  const rowOfCustom = () => findAll(root, (n) => n.kind === "el" && n.tag === "li" && textOf(n).includes("Tidy Desk"))[0]!;
  const up = findAll(rowOfCustom(), (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-reorder-by"] === "up")[0]!;
  mouseClick(doc, up);
  await tick();
  assert.deepEqual(qaList(form).map((a) => a.id), ["get-moving", "custom-3", "tidy"], "Move Up stages the row one place up");
  const down = findAll(root, (n) => n.kind === "el" && n.tag === "button" && n.props?.["data-reorder-by"] === "down" && textOf(n) === "Move Down")[0]!;
  assert.ok(down, "the middle row's Move Down is drawn");

  // Remove: the kit part-pick button drops the row and retires its parts; its open row closes.
  const rowCustom = findAll(root, (n) => n.kind === "el" && n.tag === "li" && textOf(n).includes("Tidy Desk"))[0]!;
  const remove = findAll(rowCustom, (n) => n.kind === "el" && n.props?.["data-item"] === "overseer.quick-actions#remove")[0]!;
  mouseClick(doc, remove);
  await tick();
  assert.deepEqual(qaList(form).map((a) => a.id), ["get-moving", "tidy"], "Remove drops the row from the list (OVR-059)");
  assert.equal(openSet().has("custom-3"), false, "Remove closes the removed row");

  // Close tidy (the one row still open): every row starts closed.
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[1]!), "Done");
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[1]!);
  await tick();
  assert.deepEqual([...openSet()], [], "every row is closed again");
  // A blocking invalid row opens on its own (OVR-006, the kit fold rule) and stays open until the problem clears.
  const labelInput = () => doc.getElementById("setting-overseer.quick-actions#label-get-moving") as ReturnType<typeof makeNode> | null;
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[0]!);
  await tick();
  typeText(labelInput()!, "");
  await tick();
  assert.match(form.problem() ?? "", /Quick action 1's label can't be empty/);
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[0]!); // Done while blocking: stays open
  await tick();
  assert.ok(byMark(root, "overseer.quick-actions#edit")[0] && textOf(byMark(root, "overseer.quick-actions#edit")[0]!) === "Done", "a blocking invalid row stays open");
  typeText(labelInput()!, "Get Things Moving");
  await tick();
  assert.equal(form.problem(), null, "typing a valid label clears the problem");
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[0]!), "Done", "after the fix the row stays open (S2)");
  assert.ok(labelInput(), "its boxes are still drawn after the fix");
  assert.equal(openSet().has("get-moving"), true, "the auto-open was latched into the open rows");
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[0]!);
  await tick();
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[0]!), "Edit", "Done closes the fixed row");
  assert.equal(labelInput(), null, "a closed row draws no boxes");
  // A closed row whose part turns invalid opens on its own (OVR-006) and its auto-open is latched (S2): after the
  // problem clears the row stays open rather than closing itself.
  const tidyLabel = bindQuickActionPart(form as never, "tidy", "label", 1);
  tidyLabel.input("");
  await tick();
  await tick();
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[1]!), "Done", "the invalid row opens on its own");
  assert.ok(doc.getElementById("setting-overseer.quick-actions#label-tidy"), "its Label box is drawn");
  tidyLabel.input("Tidy Up");
  await tick();
  assert.equal(form.problem(), null, "the valid label clears the problem");
  assert.equal(textOf(byMark(root, "overseer.quick-actions#edit")[1]!), "Done", "the latched row stays open after its problem clears");
  assert.equal(openSet().has("tidy"), true, "the open row is latched");
  assert.equal(s.puts.length, 0, "nothing is written until Save");
});

// Real multi-keystroke typing (B1): one character per input event, checking after every key that the same focused
// element is still there and the text landed. With rows keyed by object identity the first key rebuilt the row and
// the next keys went nowhere.
async function typeKeys(doc: TestDom, box: DomNode, keys: string): Promise<void> {
  box.focus?.();
  assert.equal(doc.activeElement, box, "the box takes focus before typing");
  const start = box.value ?? "";
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    assert.equal(doc.activeElement, box, `before key ${i + 1} ("${key}") the same box is focused`);
    typeText(box, (box.value ?? "") + key);
    await tick();
    assert.equal(doc.activeElement, box, `after key ${i + 1} ("${key}") the SAME element stays focused`);
    assert.equal(box.value, start + keys.slice(0, i + 1), `after key ${i + 1} ("${key}") the full text is in the box`);
  }
}

test("quick action Label, Description and Prompt keep the same focused element through multi-keystroke typing (B1)", async () => {
  const { doc, root, fixture, shim } = await mountFixture();
  const { form } = await loadedForm();
  fixture.bindTestSource(form);
  shim.render(() => shim.createComponent(fixture.EditorMount, { form }), root);
  await tick();
  mouseClick(doc, byMark(root, "overseer.quick-actions#edit")[0]!);
  await tick();
  const boxOf = (field: "label" | "description" | "prompt") => doc.getElementById(`setting-overseer.quick-actions#${field}-get-moving`) as DomNode | null;
  const label = boxOf("label");
  assert.ok(label, "the open row's Label box is drawn");
  await typeKeys(doc, label, "ABC");
  assert.equal(boxOf("label"), label, "Label's input element is never rebuilt while typing");
  assert.equal(qaList(form)[0]!.label, "Get Things MovingABC", "all three Label keys went through the form");
  const description = boxOf("description");
  assert.ok(description, "the open row's Description box is drawn");
  await typeKeys(doc, description, "xyz");
  assert.equal(boxOf("description"), description, "Description's input element is never rebuilt while typing");
  assert.ok(qaList(form)[0]!.description.endsWith("xyz"), "all three Description keys went through the form");
  const prompt = boxOf("prompt");
  assert.ok(prompt, "the open row's Prompt box is drawn");
  await typeKeys(doc, prompt, "123");
  assert.equal(boxOf("prompt"), prompt, "Prompt's input element is never rebuilt while typing");
  assert.ok(qaList(form)[0]!.prompt.endsWith("123"), "all three Prompt keys went through the form");
});

test("a real notes-clash refusal draws its sentence once (save-failed banner only, not the inline copy too; S3)", async () => {
  const { root, fixture, shim } = await mountFixture();
  const { form } = await loadedForm({ conflictNotesPut: true });
  const { source } = fixture.bindTestSource(form);
  shim.render(() => shim.createComponent(fixture.PageMount, { form, source }), root);
  await tick();
  form.field("overseer.notes").input("My notes.\n");
  const out = await form.save();
  await tick();
  assert.equal(out.status, "refused", "the 409 notes write refuses the save");
  assert.equal(form.error()?.message, NOTES_CONFLICT_MESSAGE, "the clash refusal is the form's save error");
  const count = textOf(root).split("rewrote its standing notes").length - 1;
  assert.equal(count, 1, "the clash sentence appears exactly once on a real notes-clash refusal");
  assert.equal(byMark(root, "frame:overseer#save-error").length, 1, "the save-failed banner carries it");
  assert.equal(byMark(root, "overseer.notes#clash").length, 0, "the inline clash copy is not drawn beside the banner");
});

test("the head Reset to Defaults buttons stage each group's defaults only and stage no write (OVR-011/057/058)", async () => {
  const { doc, root, fixture, shim } = await mountFixture();
  const { s, form } = await loadedForm();
  const { source } = fixture.bindTestSource(form);
  form.field("overseer.sessions-created").input("7");
  form.field("overseer.pair-notes").pick(null as never);
  form.field("overseer.quick-actions").pick([{ id: "x", label: "X", description: "", prompt: "Go." }]);
  form.field("overseer.explorer").pick({ backend: "claude-code", model: "claude-haiku-4-5", effort: "low" });
  shim.render(() => shim.createComponent(fixture.PageMount, { form, source, openFolds: ["advanced"] }), root);
  await tick();

  const resetButton = (part: string) => byMark(root, part)[0]!.children!.find((n) => n.kind === "el" && n.tag === "button")!;
  mouseClick(doc, resetButton("overseer.running-at-once#reset"));
  await tick();
  assert.equal(form.field("overseer.sessions-created").value(), DEFAULT_CAPS.createPerTurn, "Limits reset stages the per-message caps' defaults");
  assert.equal(form.field("overseer.pair-notes").value(), DEFAULT_PAIR_NOTES, "and Notes each way's");
  assert.deepEqual(qaList(form).map((a) => a.id), ["x"], "Quick actions keep their edit");
  assert.equal((form.field("overseer.explorer").value() as { model: string }).model, "claude-haiku-4-5", "Idea explorer keeps its edit");

  mouseClick(doc, resetButton("overseer.quick-actions#reset"));
  await tick();
  assert.deepEqual(qaList(form).map((a) => a.id), DEFAULT_QUICK_ACTIONS.map((a) => a.id), "Quick actions reset stages the shipped list");
  assert.equal((form.field("overseer.explorer").value() as { model: string }).model, "claude-haiku-4-5", "Idea explorer still keeps its edit");

  mouseClick(doc, resetButton("overseer.explorer#reset"));
  await tick();
  assert.deepEqual(form.field("overseer.explorer").value(), defaultExplorer(), "Idea explorer reset stages its default worker");
  assert.equal(s.puts.length, 0, "resets stage only; nothing is written until Save");
});

test("the couldn't-check banner follows the worker row's live options read; Check Again refetches it once", async () => {
  const { doc, root, fixture, shim } = await mountFixture();
  const { form } = await loadedForm();
  const { source } = fixture.bindTestSource(form);
  const originalFetch = globalThis.fetch;
  let optionCalls = 0;
  let failing = true;
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === "/api/settings/delegate/options") {
      optionCalls++;
      if (failing) throw new Error("offline");
      return json({ backends: [] });
    }
    if (url === "/api/settings/delegate") {
      if (failing) throw new Error("offline");
      return json({ backends: [] });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
  try {
    shim.render(() => shim.createComponent(fixture.PageMount, { form, source, openFolds: ["advanced"], offerFromLive: true }), root);
    for (let i = 0; i < 30 && byMark(root, "overseer.explorer#options-unchecked").length === 0; i++) await tick();
    const banners = byMark(root, "overseer.explorer#options-unchecked");
    assert.equal(banners.length, 1, "one couldn't-check banner while the row's own options read failed");
    const banner = banners[0]!;
    assert.ok(textOf(banner).includes("Couldn't check which models are offered."));
    assert.ok(textOf(banner).includes("Your saved choice stays, marked not verified."));
    const retry = findAll(banner, (n) => n.kind === "el" && n.tag === "button")[0]!;
    assert.equal(textOf(retry), "Check Again");
    const before = optionCalls;
    failing = false;
    mouseClick(doc, retry);
    for (let i = 0; i < 30 && byMark(root, "overseer.explorer#options-unchecked").length > 0; i++) await tick();
    assert.equal(optionCalls, before + 1, "Check Again refetches the picker's own options read once");
    assert.equal(byMark(root, "overseer.explorer#options-unchecked").length, 0, "a successful re-read clears the banner");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the page's offer failed flag waits for the form's read: no couldn't-check banner while reading or after a failed read", async () => {
  const { fixture } = await mountFixture();
  let loaded = false;
  let err: string | null = null;
  const form = { loaded: () => loaded, loadError: () => err } as unknown as FormBinding<any>;
  const { source } = fixture.bindTestSource(form);
  const live: [{ error: Error | undefined }, { refetch: () => void }] = [{ error: undefined }, { refetch: () => {} }];
  const offer = fixture.makeOverseerOffer(source, live as never);
  assert.equal(offer.failed(), false, "before the form is read");
  live[0].error = new Error("offline");
  assert.equal(offer.failed(), false, "form not loaded yet");
  loaded = true;
  err = "boom";
  assert.equal(offer.failed(), false, "the form's own read failed (one banner, the page's)");
  err = null;
  live[0].error = undefined;
  assert.equal(offer.failed(), false, "options read healthy");
  live[0].error = new Error("offline");
  assert.equal(offer.failed(), true, "form read cleanly and the shared options read failed");
});

test("the page's unmount ends the visit: a failed save's reason clears while the draft stays (Kit item 92)", async () => {
  const { root, fixture, shim } = await mountFixture();
  const { s, form } = await loadedForm();
  const { source } = fixture.bindTestSource(form);
  const dispose = shim.render(() => shim.createComponent(fixture.PageMount, { form, source }), root);
  await tick();
  form.field("overseer.sessions-created").input("7");
  s.failWrite = true;
  assert.equal((await form.save()).status, "failed");
  assert.ok(form.error() !== null, "the failed save sets its reason");
  dispose();
  await tick();
  assert.equal(form.error(), null, "leaving the screen clears the failed save's reason through PageView's endVisit");
  assert.equal((form.field("overseer.sessions-created") as unknown as { dirty(): boolean }).dirty(), true, "the draft stays, as item 92 says");
});
