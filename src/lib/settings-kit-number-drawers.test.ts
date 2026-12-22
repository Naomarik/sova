// Run: pnpm test -- src/lib/settings-kit-number-drawers.test.ts
// The screen's number drawer (NUMBER_ROW_DRAWER) and the three copy hooks that route a number row to it:
// copy.repairOnBlur (item 66, the repaired value and <id>#repair mark), copy.unlimited (item 70, the ∞ button and
// No limit box) and copy.after (item 71, the named view in <id>#after carrying OVR-021's words).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FormRead, FormSpec, Page, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { drawNamedStates, loadR1Screen, quotesOf, saysQuote, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

// ── item 66: copy.repairOnBlur ──
{
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];

const fixture = new URL("./settings-kit/number-repair-fixture.test.helper.tsx", import.meta.url);
const num = await loadR1Screen("general", { component: fixture, words: "REPAIR_WORDS", rowDrawers: "REPAIR_DRAWERS", states: "REPAIR_STATES" });
const ANNOUNCE = "Recent shows {n} sessions.";

/** A form spec over one or more general number settings: a read of `values`, a write that answers what it got. */
function specFor(label: string, save: "immediate" | "staged", settings: readonly string[], values: Record<string, unknown>): FormSpec<any> {
  const t: Transport = async () => Response.json({});
  const spec: FormSpec<any> = {
    screen: "general",
    label,
    save,
    settings: settings as never,
    read: async (): Promise<FormRead<any>> => ({ values: { ...values } as never }),
    write: async (_t: Transport, next: Values<any>): Promise<WriteAnswer<any>> => ({ ok: true, read: { values: next } }),
  };
  void t;
  return spec;
}

test("item 66: PageView routes a number row with copy.repairOnBlur to rowDrawers.number; a missing drawer throws naming the prop and the setting", async () => {
  const spec = specFor("Sidebar and transcript", "immediate", ["general.recent-count"], { "general.recent-count": 5 });
  const form = createForm(spec, (async () => Response.json({})) as never, plainCells);
  await form.load();
  const page = {
    screen: "general",
    sections: [{ id: "sidebar-transcript", title: "Sidebar and transcript", items: [{ row: "general.recent-count", copy: { repairOnBlur: { announce: ANNOUNCE } } }] }],
  } as unknown as Page<"general">;
  assert.throws(
    () => html(() => num.PageView({ page, forms: [form], words: num.words })),
    /PageView needs rowDrawers\.number for general\.recent-count/,
    "no silent plain number row for a row asking repair on blur: the missing drawer names the prop and the setting",
  );
  const out = html(() => num.PageView({ page, forms: [form], words: num.words, rowDrawers: num.rowDrawers }));
  assert.match(out, /<div data-item="general\.recent-count#repair"><div class="row-number" data-item="general\.recent-count"/, "the row is drawn by NUMBER_ROW_DRAWER inside its repair mark");
  assert.match(out, /<input[^>]*id="setting-general\.recent-count"[^>]*value="5"/);
});

test("item 66: a named state that leaves the box with invalid text draws the repaired value and its mark, and announces GEN-004's sentence; a row without repairOnBlur keeps the raw text", async () => {
  const specs: FormSpec<any>[] = [
    specFor("Sidebar and transcript", "immediate", ["general.recent-count"], { "general.recent-count": 5 }),
    specFor("Worker", "staged", ["general.worker-priority"], { "general.worker-priority": 10 }),
  ];
  const page = {
    screen: "general",
    sections: [
      {
        id: "sidebar-transcript",
        title: "Sidebar and transcript",
        items: [
          { row: "general.recent-count", copy: { repairOnBlur: { announce: ANNOUNCE } } },
          { row: "general.worker-priority", copy: {} },
        ],
      },
    ],
  } as unknown as Page<"general">;
  const { announcement, unannounce } = await import("./ui-state");
  const states = num.states!;
  const draw = async (name: "repaired" | "raw") => {
    const forms = specs.map((spec) => createForm(spec, (async () => Response.json({})) as never, plainCells));
    for (const f of forms) await f.load();
    clearSpoken();
    await new Promise((r) => setTimeout(r, 0));
    await states[name]!.enter({ forms });
    await new Promise((r) => setTimeout(r, 0));
    const spoken = announcement();
    clearSpoken();
    const out = html(() => num.PageView({ page, forms, words: num.words, rowDrawers: num.rowDrawers }));
    return { out, spoken };
  };
  const clearSpoken = () => {
    const held = announcement();
    if (held) unannounce(held);
  };
  // The state left the count box with 999: the row's blur repair made it the nearest count (20) and said so.
  const repaired = await draw("repaired");
  assert.equal(attr(repaired.out, "input", "value"), "20", "the repaired count is drawn, not the invalid text");
  assert.match(repaired.out, /<div data-item="general\.recent-count#repair">/, "the repair mark is drawn");
  assert.doesNotMatch(repaired.out, /value="999"/, "the invalid text is gone");
  assert.equal(repaired.spoken, "Recent shows 20 sessions.", "the repaired count is announced in the screen's sentence");
  // R1's quote check for GEN-004: its quoted sentence is found inside the repair mark (the announcement counts).
  const parity = JSON.parse(readFileSync(new URL("../../shared/settings/parity/general.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  const gen004 = parity.items["GEN-004"]!;
  assert.equal(gen004.to, "general.recent-count#repair");
  const inside = textsOfMark(gen004.to, repaired.out, [], [repaired.spoken]);
  const quotes = quotesOf(gen004.text);
  assert.ok(quotes.length > 0 && quotes.every((q) => saysQuote(q, inside)), `every GEN-004 quote is found inside ${gen004.to}: ${quotes}`);
  // The state left the priority box holding invalid text with no repairOnBlur: the raw text stays, its problem is drawn and nothing is said.
  const raw = await draw("raw");
  assert.equal(attr(raw.out, "input", "value"), "5", "the recent-count row is untouched in the raw state");
  assert.match(raw.out, /id="setting-general\.worker-priority"[^>]*aria-invalid="true"[^>]*value="999"/, "a row without repairOnBlur keeps the raw text");
  assert.match(raw.out, /data-item="general\.worker-priority#problems"[^>]*>Worker priority must be a whole number from 0 to 19\.<\/span>/, "its rule's sentence is drawn");
  assert.doesNotMatch(raw.out, /data-item="general\.worker-priority#repair"/, "no repair mark on a row without repairOnBlur");
  assert.equal(raw.spoken, "", "nothing announced without repairOnBlur");
});
}

// ── item 70: copy.unlimited ──
{
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const fixture = new URL("./settings-kit/number-row-fixture.test.helper.tsx", import.meta.url);
const num = await loadR1Screen("overseer", { component: fixture, words: "NUMBER_WORDS", rowDrawers: "NUMBER_DRAWERS" });

test("item 70: PageView routes a number row with copy.unlimited to rowDrawers.number; a missing drawer throws naming the prop and the setting", async () => {
  const stored = { values: { "overseer.pair-notes": null } as Record<string, unknown> };
  const t: Transport = async () => Response.json({ settings: stored.values, file: "overseer.json" });
  const spec: FormSpec<"overseer.pair-notes"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.pair-notes"],
    read: async (): Promise<FormRead<"overseer.pair-notes">> => ({ values: { "overseer.pair-notes": stored.values["overseer.pair-notes"] } as never }),
    write: async (_t, next): Promise<WriteAnswer<"overseer.pair-notes">> => ({ ok: true, read: { values: next as Values<"overseer.pair-notes"> } }),
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  const page = {
    screen: "overseer",
    sections: [{ id: "limits", title: "Limits", items: [{ row: "overseer.pair-notes", copy: { unlimited: { label: "Unlimited: Notes each way, per pairing" } } }] }],
  } as unknown as Page<"overseer">;
  assert.throws(
    () => html(() => num.PageView({ page, forms: [form], words: num.words })),
    /PageView needs rowDrawers\.number for overseer\.pair-notes/,
    "no silent plain number row for a row asking ∞ Unlimited: the missing drawer names the prop and the setting",
  );
  const out = html(() => num.PageView({ page, forms: [form], words: num.words, rowDrawers: num.rowDrawers }));
  assert.match(out, /<div class="form-number" data-item="overseer\.pair-notes#unlimited">/, "the row is drawn by NUMBER_ROW_DRAWER with its mark");
  assert.match(out, /<button type="button" class="button limit-inf" aria-pressed="true" title="Unlimited"/, "stored null shows the button pressed");
  assert.match(out, /placeholder="No limit"/, "the box reads No limit while null");
  assert.match(out, /<span class="visually-hidden">Unlimited: Notes each way, per pairing<\/span>/);
});
}

// ── item 71: copy.after ──
{
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const numberRow = await importSsr(new URL("../components/form/number-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const fixture = new URL("./settings-kit/number-row-fixture.test.helper.tsx", import.meta.url);
const num = await loadR1Screen("overseer", { component: fixture, words: "NUMBER_WORDS", views: "NUMBER_VIEWS", rowDrawers: "NUMBER_DRAWERS" });

test("item 71: PageView routes a number row with copy.after to rowDrawers.number; the named view draws inside <id>#after and its mark carries OVR-021's words", async () => {
  const stored = { values: { "overseer.running-at-once": 10 } as Record<string, unknown> };
  const t: Transport = async () => Response.json({ settings: stored.values, file: "overseer.json" });
  const spec: FormSpec<"overseer.running-at-once"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.running-at-once"],
    read: async (): Promise<FormRead<"overseer.running-at-once">> => ({ values: { "overseer.running-at-once": stored.values["overseer.running-at-once"] } as never }),
    write: async (_t, next): Promise<WriteAnswer<"overseer.running-at-once">> => ({ ok: true, read: { values: next as Values<"overseer.running-at-once"> } }),
  };
  const form = createForm(spec, t, plainCells);
  await form.load();
  const page = {
    screen: "overseer",
    sections: [{ id: "overseer-limits", title: "Limits", items: [{ row: "overseer.running-at-once", copy: { after: "running-now" } }] }],
  } as unknown as Page<"overseer">;
  // The screen's own view (NUMBER_VIEWS): draws the line under the fact's mark (`overseer.running-now`, OVR-021),
  // reading the field's draft value through the page's forms.
  const views = num.views!;
  assert.throws(
    () => html(() => num.PageView({ page, forms: [form], words: num.words, views })),
    /PageView needs rowDrawers\.number for overseer\.running-at-once/,
    "no silent plain number row for a row asking an after view: the missing drawer names the prop and the setting",
  );
  const out = html(() => num.PageView({ page, forms: [form], words: num.words, views, rowDrawers: num.rowDrawers }));
  assert.match(out, /<span class="row-after" data-item="overseer\.running-at-once#after"><span data-item="overseer\.running-now">Now: 3 of 10 running\.<\/span><\/span>/, "the named view draws inside the after mark");
  // R1's quote check for OVR-021: its quoted line is inside the view's mark.
  const parity = JSON.parse(readFileSync(new URL("../../shared/settings/parity/overseer.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  const ovr021 = parity.items["OVR-021"]!;
  assert.equal(ovr021.to, "overseer.running-now");
  const texts = textsOfMark(ovr021.to, out, []);
  const words = [...ovr021.text.split(" — ")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(words.length > 0 && words.every((q) => saysQuote(q, texts)), `every OVR-021 quote is inside ${ovr021.to}: ${words}`);
});

test("desk 6 B4: a number row's after view is not drawn while its form is reading or after a failed read; once read it draws", async () => {
  const page = {
    screen: "overseer",
    sections: [{ id: "overseer-limits", title: "Limits", items: [{ row: "overseer.running-at-once", copy: { after: "running-now" } }] }],
  } as unknown as Page<"overseer">;
  const t: Transport = async () => Response.json({});
  const base: FormSpec<"overseer.running-at-once"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.running-at-once"],
    read: async () => ({ values: { "overseer.running-at-once": 10 } as never }),
    write: async (_t, next): Promise<WriteAnswer<"overseer.running-at-once">> => ({ ok: true, read: { values: next as never } }),
  };
  const unread = createForm(base, t, plainCells);
  const out0 = html(() => num.PageView({ page, forms: [unread], words: num.words, views: num.views!, rowDrawers: num.rowDrawers }));
  assert.match(out0, /<span class="row-after" data-item="overseer\.running-at-once#after"><\/span>/, "the after slot is empty while the form reads");
  assert.doesNotMatch(out0, /data-item="overseer\.running-now"/, "no running-now line before the read");
  const failed = createForm({ ...base, read: async () => { throw new Error("down"); } }, t, plainCells);
  await failed.load();
  assert.ok(!failed.loaded() && failed.loadError() !== null, "the read failed");
  const out1 = html(() => num.PageView({ page, forms: [failed], words: num.words, views: num.views!, rowDrawers: num.rowDrawers }));
  assert.match(out1, /<span class="row-after" data-item="overseer\.running-at-once#after"><\/span>/, "the after slot is empty after a failed read");
  assert.doesNotMatch(out1, /data-item="overseer\.running-now"/, "no running-now line built from defaults after a failed read (master OverseerSettings.tsx:255, :263)");
  const done = createForm(base, t, plainCells);
  await done.load();
  const out2 = html(() => num.PageView({ page, forms: [done], words: num.words, views: num.views!, rowDrawers: num.rowDrawers }));
  assert.match(out2, /<span class="row-after" data-item="overseer\.running-at-once#after"><span data-item="overseer\.running-now">Now: 3 of 10 running\.<\/span><\/span>/, "the after view draws once the read lands");
});

test("desk-6 item 177: a number row's after slot handed a field whose form isn't a FormBinding throws the named error at mount; a real FormBinding still works", async () => {
  const { bindForTest } = await import("./settings-kit/testing.test.helper");
  const real = await bindForTest("overseer.running-at-once", { stored: 10 });
  const page = { forms: [real.form], views: { "running-now": () => "Now: 3 of 10 running." } };
  const fake = { ...real, form: {} } as never;
  assert.throws(
    () => html(() => numberRow.UnlimitedNumberRow({ field: fake, copy: { after: "running-now" }, page })),
    /after overseer\.running-at-once: field\.form is not a FormBinding \(needs loaded\/loadError\)/,
    "the after-slot read gate fails at mount naming the binding, never 'field.form.loaded is not a function'",
  );
  // A real FormBinding draws the after view as before; a row without copy.after isn't gated here.
  assert.match(html(() => numberRow.UnlimitedNumberRow({ field: real, copy: { after: "running-now" }, page })), /data-item="overseer\.running-at-once#after">Now: 3 of 10 running\.<\/span>/);
});
}
