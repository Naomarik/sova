// Run: pnpm test -- src/lib/settings-kit-50.test.ts
// Item 50: a read can say the form needs a write (FormRead.needsWrite, FormStatus.needsWrite): the form starts dirty,
// Save writes with no edit, Discard cannot clear it, and a landed save whose answer read has none clears it. PageView
// draws a warn banner above the sections under frame:<screen>#needs-write with the form's own reason; R1 checks one
// banner per form that needs a write (none in the ordinary read state) and R1 named states can carry the reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormRead, FormSpec, Transport } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { drawNamedStates, loadR1Screen, needsWriteProblems, r1Failures, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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
