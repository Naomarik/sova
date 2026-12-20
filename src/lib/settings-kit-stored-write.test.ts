// Run: pnpm test -- src/lib/settings-kit-stored-write.test.ts
// A form's read can say more than its values: a secret is stored without its value (item 49: FormRead.stored,
// FieldBinding.stored(), TextRow's <id>#stored line) and the form needs a write (item 50: FormRead.needsWrite,
// PageView's frame:<screen>#needs-write warn banner, R1's one-banner check). Both folded in from Kit items 49 and 50.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormRead, FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { drawNamedStates, formsOver, loadR1Screen, textsOfMark, needsWriteProblems, r1Failures } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

// ── item 49(1): a secret's stored line ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});

const ID = "mcp-servers.secrets";
const STORED_LINE = "Saved on this computer.";

function formSpec(read: () => Promise<FormRead<any>>, write?: FormSpec<any>["write"]): FormSpec<any> {
  return {
    screen: "mcp-servers",
    label: "MCP servers",
    save: "immediate",
    settings: [ID],
    read,
    // The server never hands a secret back: its answer read keeps the default value and says stored or not.
    write: write ?? (async () => ({ ok: true, read: await read() })),
  };
}

test("item 49(1): a read saying a secret is stored sets field.stored() without its value; a save whose answer has none clears it", async () => {
  let answer: FormRead<any> = { values: { [ID]: "" }, stored: { [ID]: true } };
  const form = createForm(formSpec(async () => answer), noTransport, plainCells);
  await form.load();
  assert.equal(form.field(ID).stored(), true, "the read says a value is stored");
  assert.equal(form.field(ID).value(), "", "the stored value is never handed to the page");
  assert.equal(form.field(ID).dirty(), false, "a stored secret is not an edit");
  // Typing a new value hides the stored line (dirty), without saving; the save lands an answer with no stored.
  answer = { values: { [ID]: "" } };
  form.field(ID).input("sk-new-secret");
  assert.equal(form.field(ID).dirty(), true, "typing is an edit");
  assert.equal(form.field(ID).stored(), true, "still stored until the save answers");
  const outcome = await form.save();
  assert.equal(outcome.status, "saved");
  assert.equal(form.field(ID).stored(), false, "the answer's read carries no stored: the stored line goes");
  assert.equal(form.field(ID).dirty(), false);
});

test("item 49(1): a read saying stored for a non-secret, an unknown setting or a non-true marker is refused whole", async () => {
  const cases: [FormRead<any>, RegExp][] = [
    [{ values: { "mcp-servers.secrets": "" }, stored: { "mcp-servers.tools": true } as never }, /mcp-servers\.tools isn't a secret of this form: its read may not say it is stored/],
    [{ values: { [ID]: "" }, stored: { [ID]: 1 } as never }, /mcp-servers\.secrets's stored marker must be true/],
    [{ values: { [ID]: "" }, stored: { "general.summary-line": true } as never }, /general\.summary-line isn't a secret of this form/],
  ];
  for (const [read, expected] of cases) {
    const form = createForm(formSpec(async () => read), noTransport, plainCells);
    await form.load();
    assert.match(form.loadError() ?? "", expected);
  }
  // The secret's value still may not be handed back beside its stored marker.
  const leaky = createForm(formSpec(async () => ({ values: { [ID]: "the-real-key" }, stored: { [ID]: true } })), noTransport, plainCells);
  await leaky.load();
  assert.match(leaky.loadError() ?? "", /mcp-servers\.secrets is a secret: its read hands back its default, never what is stored/);
});

test("item 49(1): TextRow draws the stored line under a secret's box (<id>#stored) while stored and clean; hidden while typing and once saved, never on a non-secret", async () => {
  let answer: FormRead<any> = { values: { [ID]: "" }, stored: { [ID]: true } };
  const form = createForm(formSpec(async () => answer), noTransport, plainCells);
  await form.load();
  const field = form.field(ID);
  const copy = { stored: STORED_LINE };
  const storedOut = html(() => rows.TextRow({ field, copy }));
  assert.match(storedOut, new RegExp(`<span class="field-hint row-stored" data-item="${ID.replace(".", "\\.")}#stored">${STORED_LINE}</span>`), "the screen's stored line is drawn under the box with its mark");
  assert.match(storedOut, /<input[^>]*type="password"/, "the secret's box stays a password box");
  assert.doesNotMatch(storedOut, /the-real-key/);
  // Typing a new value hides it while the stored value still stands.
  field.input("sk-new-secret");
  assert.doesNotMatch(html(() => rows.TextRow({ field, copy })), /#stored|Saved on this computer/, "hidden while the person types a new value");
  // Once saved (the answer carries no stored), it stays hidden.
  answer = { values: { [ID]: "" } };
  const saved = await form.save();
  assert.equal(saved.status, "saved");
  assert.equal(field.stored(), false);
  assert.doesNotMatch(html(() => rows.TextRow({ field, copy })), /#stored/, "hidden once saved and no longer stored");
  // No stored line while the read says no value is stored.
  const empty = createForm(formSpec(async () => ({ values: { [ID]: "" } })), noTransport, plainCells);
  await empty.load();
  assert.doesNotMatch(html(() => rows.TextRow({ field: empty.field(ID), copy })), /#stored/);
  // A non-secret row never draws it, even if its copy carries the line.
  const plain = formsOver([{ screen: "alignment", label: "Align", save: "staged", settings: ["alignment.style"], read: async () => ({}), write: async () => ({ ok: true, read: { values: {} } }) } as never])[0]!;
  await plain.load();
  assert.doesNotMatch(html(() => rows.TextRow({ field: plain.field("alignment.style" as never), copy })), /#stored/);
});

test("item 49(1): R1 named states patch a form's read (reads) so the stored state draws <id>#stored and its quote", async () => {
  const loaded = await loadR1Screen("alignment", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "OWN_WORDS",
    states: "STORED_STATES",
  });
  const specs: FormSpec<any>[] = [formSpec(async () => ({ values: { [ID]: "" } }))];
  const page = { screen: "mcp-servers", sections: [{ id: "a", items: [{ row: ID, copy: { stored: STORED_LINE } }] }] };
  const named = await drawNamedStates(loaded, page as never, specs, html);
  const out = named[0]!.out;
  assert.match(out, new RegExp(`data-item="${ID.replace(".", "\\.")}#stored"[^>]*>${STORED_LINE}<`), "the named state's read says stored, so TextRow draws the line");
  assert.deepEqual(textsOfMark(`${ID}#stored`, out, []), [STORED_LINE], "R1's quote lookup finds the stored line inside the mark");
});
}

// ── item 50: a read that needs a write ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const bannerMod = await importSsr(new URL("../components/form/needs-write-banner.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const DRAWERS = { needsWrite: bannerMod.NEEDS_WRITE_BANNER_DRAWER };
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});

const REASON = "Your align file can't be read. Fix it or save it again.";
const specWith = (read: () => Promise<FormRead<any>>, write: FormSpec<any>["write"]): FormSpec<any> => ({
  screen: "alignment",
  label: "Align file",
  save: "staged",
  settings: ["alignment.eagerness"],
  read,
  write,
});

test("item 50: a read saying needsWrite makes the form dirty, saves with no edit, survives Discard, and clears when the answer has none", async () => {
  let needs: string | undefined = REASON;
  let writes = 0;
  const form = createForm(
    specWith(
      async () => ({ values: { "alignment.eagerness": "eager" }, ...(needs !== undefined ? { needsWrite: needs } : {}) }),
      async (_t, next) => {
        writes++;
        return { ok: true, read: { values: next } };
      },
    ),
    noTransport,
    plainCells,
  );
  await form.load();
  assert.equal(form.needsWrite(), REASON, "the read says the form needs a write");
  assert.equal(form.dirty(), true, "the form starts dirty with it");
  form.discard();
  assert.equal(form.needsWrite(), REASON, "Discard cannot clear the read's needsWrite");
  assert.equal(form.dirty(), true, "still dirty after Discard");
  const outcome = await form.save();
  assert.equal(outcome.status, "saved");
  assert.equal(writes, 1, "Save wrote even though no value changed");
  assert.equal(form.needsWrite(), null, "the answer's read has no needsWrite: it clears");
  assert.equal(form.dirty(), false, "and the form is clean");
  assert.deepEqual(await form.save(), { status: "skipped", why: "clean" });
  assert.equal(writes, 1, "a second Save with nothing to do sends nothing");
  // An answer whose read still says needsWrite keeps the form needing the write.
  needs = "Still unreadable.";
  const held = createForm(
    specWith(
      async () => ({ values: { "alignment.eagerness": "eager" }, needsWrite: REASON }),
      async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" }, needsWrite: needs! } }),
    ),
    noTransport,
    plainCells,
  );
  await held.load();
  assert.equal((await held.save()).status, "saved");
  assert.equal(held.needsWrite(), "Still unreadable.");
  assert.equal(held.dirty(), true);
});

test("item 50: PageView draws a warn banner above the sections under frame:<screen>#needs-write with the form's own reason; none in the ordinary read", async () => {
  const loaded = await loadR1Screen("alignment", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "OWN_WORDS",
  });
  const page = { screen: "alignment", sections: [{ id: "a", title: "A", items: [{ row: "alignment.eagerness" }] }] };
  const words = loaded.words;
  const withIt = createForm(specWith(async () => ({ values: { "alignment.eagerness": "eager" }, needsWrite: REASON }), async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" } } })), noTransport, plainCells);
  await withIt.load();
  const out = html(() => loaded.PageView({ page: page as never, forms: [withIt], words, rowDrawers: DRAWERS as never }));
  assert.match(out, /<div data-item="frame:alignment#needs-write"><div class="banner banner-warn" role="status">/, "a warn banner under the needs-write mark");
  assert.match(out, new RegExp(`<p class="banner-body">${REASON.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</p>`), "its body is the form's own reason");
  assert.ok(out.indexOf('data-item="frame:alignment#needs-write"') < out.indexOf("<section"), "the banner sits above the sections");
  const plain = createForm(specWith(async () => ({ values: { "alignment.eagerness": "eager" } }), async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" } } })), noTransport, plainCells);
  await plain.load();
  assert.doesNotMatch(html(() => loaded.PageView({ page: page as never, forms: [plain], words })), /#needs-write/, "an ordinary read draws no needs-write banner");
  // Item 50(b): the banner is the screen's drawer; without rowDrawers.needsWrite a form that needs a write throws naming it.
  assert.throws(() => html(() => loaded.PageView({ page: page as never, forms: [withIt], words })), /PageView needs rowDrawers\.needsWrite for page/);
});

test("item 50: R1 requires one needs-write banner with the form's reason for each form that needs a write, and none otherwise", async () => {
  const loaded = await loadR1Screen("alignment", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "OWN_WORDS",
    states: "NEEDS_WRITE_STATES",
    rowDrawers: "NEEDS_WRITE_ROW_DRAWERS",
  });
  const specs: FormSpec<any>[] = [specWith(async () => ({ values: { "alignment.eagerness": "eager" } }), async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" } } }))];
  const page = { screen: "alignment", sections: [{ id: "a", title: "A", items: [{ row: "alignment.eagerness" }] }] };
  const named = await drawNamedStates(loaded, page as never, specs, html);
  const out = named[0]!.out;
  assert.ok(named[0]!.marks.has("frame:alignment#needs-write"), "the named state draws the mark");
  assert.ok(textsOfMark("frame:alignment#needs-write", out, []).some((t) => t.includes("Your align file can't be read.")), "the reason quote is inside the mark");
  assert.deepEqual(named[0]!.needsWriteProblems, [], "one banner with the reason passes");
  const failures = await r1Failures("alignment", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    helper: new URL("./settings-kit/r1-faults.test.helper.tsx", import.meta.url),
    words: "OWN_WORDS",
    views: "FAULT_VIEWS",
    states: "NEEDS_WRITE_STATES",
    rowDrawers: "NEEDS_WRITE_ROW_DRAWERS",
  });
  assert.deepEqual(failures.filter((f) => f.includes("needs-write")), [], `R1 passes the needs-write state: ${failures.filter((f) => f.includes("needs-write")).join(" | ")}`);
  // The rule itself: missing banner, missing reason, or a banner for a form that needs no write are red.
  const withIt = createForm(specWith(async () => ({ values: { "alignment.eagerness": "eager" }, needsWrite: REASON }), async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" } } })), noTransport, plainCells);
  await withIt.load();
  const good = `<div data-item="frame:alignment#needs-write"><div class="banner banner-warn"><p class="banner-title">Align file</p><p class="banner-body">${REASON}</p></div></div>`;
  assert.deepEqual(needsWriteProblems("alignment", good, [withIt]), []);
  assert.ok(needsWriteProblems("alignment", "", [withIt]).some((p) => p.includes("draws 0 needs-write banner(s) for 1 form(s)")));
  assert.ok(needsWriteProblems("alignment", `<div data-item="frame:alignment#needs-write">Something else.</div>`, [withIt]).some((p) => p.includes(`doesn't say "${REASON}"`)));
  const plain = createForm(specWith(async () => ({ values: { "alignment.eagerness": "eager" } }), async () => ({ ok: true, read: { values: { "alignment.eagerness": "eager" } } })), noTransport, plainCells);
  await plain.load();
  assert.ok(needsWriteProblems("alignment", good, [plain]).some((p) => p.includes("draws 1 needs-write banner(s) for 0 form(s)")));
});
}
