// Run: pnpm test -- src/lib/settings-kit-action-error-slot.test.ts
// Item 161: a ButtonRow placed with errorPlacement "slot" draws no inline error; the same binding's failure is drawn
// by the kit's ActionErrorSlot (own module) where the screen places it — master's MeshResyncSheet body banner:
// .banner.banner-error, role=alert, the action's own failure words, inside .modal-body, marked <id>#error — once,
// not under the button, the button keeping focus. R1 refuses zero or two slots in the named failure state.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SETTINGS } from "../../shared/settings/index";
import type { ActionBinding, Transport } from "../../shared/settings-kit";
import type { Cells } from "./settings-kit/cells";
import type { R1Parts } from "./settings-kit/r1.test.helper";
import { createAction } from "./settings-kit/actions";
import { plainCells } from "./settings-kit/cells";
import { actionErrorSlotProblems, elementsOf, r1Failures, textOf } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";
import { createTestDom, createUniversalCompiler, findAll, installTestDom, makeNode, mouseClick, textOf as domTextOf } from "./test-dom-shim.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const sheet = await ssr(new URL("./settings-kit/action-error-fixture.test.helper.tsx", import.meta.url));
const rows = await ssr(new URL("../components/form/rows.tsx", import.meta.url));
const buttons = await ssr(new URL("../components/form/button-row.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const MSG = "No resync recipe for Desk on This host.";
const okTransport: Transport = async () => Response.json({});
async function failed(message = MSG): Promise<ActionBinding> {
  const a = createAction(SETTINGS["general.check-now"], async () => ({ status: "failed", message, partial: false }), okTransport, plainCells);
  await a.press(async () => true);
  assert.equal(a.error()?.message, message);
  return a;
}

test("item 161: a slot-placed ButtonRow draws no inline error; ActionErrorSlot draws the failure once as master's body banner (.banner.banner-error, role=alert) in .modal-body, not in the foot", async () => {
  const action = await failed();
  const out = html(() => sheet.SheetFixture({ action }));
  const row = elementsOf(out, "general.check-now")[0]!;
  assert.match(row, /^<div class="field row-button" data-row="general\.check-now" data-item="general\.check-now" data-error-placement="slot"/);
  assert.match(row, /<button[^>]*class="button button-primary"[^>]*>Resync Desk<\/button>/);
  assert.doesNotMatch(row, /field-error|role="alert"/, "errorPlacement slot draws no inline error under the button");
  const slots = elementsOf(out, "general.check-now#error");
  assert.equal(slots.length, 1, "the error is drawn in one slot mark");
  assert.match(slots[0]!, /<div class="banner banner-error" role="alert">/, "master's Banner tone=error markup (role=alert)");
  assert.match(slots[0]!, /<p class="banner-title">No resync recipe for Desk on This host\.<\/p>/, "the action's own failure words");
  const bodyAt = out.indexOf('class="modal-body mesh-resync-body"');
  const slotAt = out.indexOf('data-item="general.check-now#error"');
  const footAt = out.indexOf('class="modal-foot"');
  assert.ok(bodyAt >= 0 && bodyAt < slotAt && slotAt < footAt, "the banner sits inside .modal-body, before .modal-foot");
  assert.equal(out.split('role="alert"').length - 1, 1, "exactly one error shown");
  assert.equal(textOf(out).split(MSG).length - 1, 1, "the error's words are drawn once in the render");
  assert.deepEqual(actionErrorSlotProblems(out, [action]), [], "the sheet passes the slot rule");
});

test("item 161: no error draws no slot and no banner; without errorPlacement the row keeps today's inline error", async () => {
  const clean = createAction(SETTINGS["general.check-now"], async () => ({ status: "saved", notes: [] }), okTransport, plainCells);
  const cleanOut = html(() => sheet.SheetFixture({ action: clean }));
  assert.match(cleanOut, /data-error-placement="slot"/);
  assert.doesNotMatch(cleanOut, /#error|banner-error|role="alert"|field-error/, "no empty banner or mark while the action has no error");
  const action = await failed();
  const inline = html(() => buttons.ButtonRow({ action, label: "Resync Desk" }));
  assert.match(inline, /<span class="field-error" role="alert">No resync recipe for Desk on This host\.<\/span>/, "left out, the error stays under the button as today");
  assert.doesNotMatch(inline, /data-error-placement="slot"/);
  assert.deepEqual(actionErrorSlotProblems(inline, [action]), [], "a default button row is not a slot-placed one");
});

test("item 161: the rule refuses zero or two slots for a slot-placed button, an error said under the button too, and a slot that isn't the error banner", async () => {
  const action = await failed();
  const out = html(() => sheet.SheetFixture({ action }));
  const zero = actionErrorSlotProblems(html(() => sheet.SheetNoSlot({ action })), [action]);
  assert.equal(zero.length, 1, `zero slots is one problem: ${zero.join(" | ")}`);
  assert.match(zero[0]!, /draws 0 ActionErrorSlot\(s\) marked general\.check-now#error for it \(exactly one is required\)/);
  const two = actionErrorSlotProblems(html(() => sheet.SheetTwoSlots({ action })), [action]);
  assert.ok(two.some((p) => /draws 2 ActionErrorSlot\(s\) marked general\.check-now#error/.test(p)), `two slots is red: ${two.join(" | ")}`);
  // Also under the button (an inline error beside the slot): red both for the row and for the count.
  const inlineAgain = out.replace(/(<div class="field row-button"[^>]*>)/, `$1<span class="field-error" role="alert">${MSG}</span>`);
  const bothProblems = actionErrorSlotProblems(inlineAgain, [action]);
  assert.ok(bothProblems.some((p) => p.includes("is said under its button row, which errorPlacement \"slot\" leaves out")), `inline error beside the slot is red: ${bothProblems.join(" | ")}`);
  assert.ok(bothProblems.some((p) => p.includes("are drawn 2 times in the render, not once")), `said twice is red: ${bothProblems.join(" | ")}`);
  const notBanner = out.replace('class="banner banner-error" role="alert"', 'class="banner" role="status"');
  const bannerProblems = actionErrorSlotProblems(notBanner, [action]);
  assert.ok(bannerProblems.some((p) => p.includes("isn't drawn as an error banner (.banner.banner-error)")));
  assert.ok(bannerProblems.some((p) => p.includes("isn't role=\"alert\"")));
  const wrongWords = out.replace(MSG, "Something else.");
  const wordsProblems = actionErrorSlotProblems(wrongWords, [action]);
  assert.ok(wordsProblems.some((p) => p.includes(`doesn't say the action's failure words "${MSG}"`)), `slots without the action's words are red: ${wordsProblems.join(" | ")}`);
});

test("item 161: in the DOM the failed press keeps focus on the button and draws the error once in the body banner, none under the button", async () => {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const tick = () => new Promise((r) => setTimeout(r, 0));
  try {
    const fixtureUrl = compiler.compile(new URL("./settings-kit/action-error-fixture.test.helper.tsx", import.meta.url).pathname);
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const [fixture, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]);
    // The action's own signals must come from the same client runtime the compiled fixture reads, so its error redraws.
    const cells: Cells = {
      cell<T>(initial: T) {
        const [get, set] = solid.createSignal(initial);
        return { get, set: (v: T) => void solid.untrack(() => set(() => v)) };
      },
      untracked: (fn) => solid.untrack(fn),
    };
    const action = createAction(SETTINGS["general.check-now"], async () => ({ status: "failed", message: MSG, partial: false }), okTransport, cells);
    const root = makeNode(doc, "root");
    doc.setRoot(root);
    const dispose = shim.render(() => solid.createComponent(fixture.SheetFixture, { action }), root);
    await tick();
    const button = findAll(root, (n) => n.kind === "el" && n.tag === "button")[0]!;
    assert.ok(button, "the sheet's Resync button is drawn");
    assert.equal(domTextOf(button).trim(), "Resync Desk");
    assert.equal(findAll(root, (n) => n.kind === "el" && n.props?.role === "alert").length, 0, "no banner before a failure");
    mouseClick(doc, button);
    await tick();
    await tick();
    assert.equal(action.error()?.message, MSG, "the press failed and the binding holds the server's words");
    assert.equal(doc.activeElement, button, "the button keeps focus after the failure");
    const alerts = findAll(root, (n) => n.kind === "el" && n.props?.role === "alert");
    assert.equal(alerts.length, 1, "exactly one error is shown");
    assert.match(String(alerts[0]!.props?.class ?? ""), /\bbanner\b.*\bbanner-error\b/, "the error is the body error banner");
    assert.equal(domTextOf(alerts[0]!).includes(MSG), true, "the banner says the action's own failure words");
    const slot = findAll(root, (n) => n.kind === "el" && n.props?.["data-item"] === "general.check-now#error");
    assert.equal(slot.length, 1, "one slot mark holds the banner");
    const row = findAll(root, (n) => n.kind === "el" && String(n.props?.class ?? "").includes("row-button"))[0]!;
    assert.equal(domTextOf(row).includes(MSG), false, "nothing is said under the button row");
    assert.equal(findAll(root, (n) => n.kind === "el" && String(n.props?.class ?? "").includes("field-error")).length, 0, "no inline error line");
    assert.equal(domTextOf(button).trim(), "Resync Desk", "the button is back to its label after the failed press");
    dispose();
  } finally {
    restore();
    compiler.dispose();
  }
});

test("item 161: R1 refuses zero or two ActionErrorSlots for a slot-placed button in the named failure state, and passes one", async () => {
  const component = new URL("./settings-kit/r1-slot.test.helper.tsx", import.meta.url);
  const parts = (views: string): R1Parts => ({ component, words: "SLOT_WORDS", views, actions: "SLOT_ACTIONS", states: "SLOT_STATES", rowDrawers: "SLOT_DRAWERS" });
  const slotLines = (failures: readonly string[]) => failures.filter((f) => f.includes("action failures placed in a slot"));
  const good = slotLines(await r1Failures("alignment", parts("SLOT_VIEWS")));
  assert.deepEqual(good, [], `one slot with the banner's words passes: ${good.join(" | ")}`);
  const zero = slotLines(await r1Failures("alignment", parts("SLOT_VIEWS_NOSLOT")));
  assert.ok(zero.some((f) => /state slot-failed: action failures placed in a slot: .*draws 0 ActionErrorSlot\(s\) marked general\.check-now#error/.test(f)), `zero slots is red in R1: ${zero.join(" | ")}`);
  const two = slotLines(await r1Failures("alignment", parts("SLOT_VIEWS_TWO")));
  assert.ok(two.some((f) => /state slot-failed: action failures placed in a slot: .*draws 2 ActionErrorSlot\(s\) marked general\.check-now#error/.test(f)), `two slots is red in R1: ${two.join(" | ")}`);
});
