// Run: pnpm test -- src/lib/settings-kit-147.test.ts
// Item 147: single-screen features leave the shared page chunk for drawers the screens using them import — item 24's
// select drawing and outside templates and item 142's optionsFrom row in CHOICE_SELECT_DRAWER (PageView throws
// `PageView needs rowDrawers.select for <id>` with no drawer; ChoiceRow throws if asked directly; R1 passes the
// drawers); item 142's action-state split and row-confirm maker; and the shared page chunk's recorded 16 KB budget
// check (src/lib/settings-kit/page-budget.ts, called by scripts/bundle-size.ts; item 166 sums the whole shared page
// closure, 17 KB; report-only by the user's ruling: over budget warns and passes).
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setting, type Setting } from "../../shared/settings/declare";
import type { FieldBinding, FormBinding, FormSpec, Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { knowDeclarations } from "./settings-kit/declarations";
import { createForm } from "./settings-kit/form";
import { sharedPageBudgetCheck, sharedPageBudgetProblem, sharedPageChunk, sharedPageSourceModules, SHARED_PAGE_BUDGET_BYTES, SHARED_PAGE_MODULE } from "./settings-kit/page-budget";
import { optionsFromField } from "./settings-kit/options-from";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const ssr = (url: URL) => importSsr(url, (s: string) => import.meta.resolve(s));
const rows = await ssr(new URL("../components/form/rows.tsx", import.meta.url));
const buttons = await ssr(new URL("../components/form/button-row.tsx", import.meta.url));
const selectRow = await ssr(new URL("../components/form/choice-select.tsx", import.meta.url));
const optionsFromRow = await ssr(new URL("../components/form/choice-options-from.tsx", import.meta.url));
const cardsRow = await ssr(new URL("../components/form/choice-cards.tsx", import.meta.url));
const pageViewMod = await ssr(new URL("../components/form/page.tsx", import.meta.url));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const noTransport: Transport = async () => Response.json({});
const followers = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;

const CHOICE_ID = "organizations.r147-choice";
const SETS_ID = "organizations.r147-sets";
const PICK_ID = "organizations.r147-pick";
const CHOICE: Setting<"a" | "b"> = setting<"a" | "b">({ id: CHOICE_ID, kind: "choice", label: "Pick", choices: ["a", "b"], default: "a", store: "baton", key: "r147Choice", save: "staged", followers });
const SETS: Setting<{ id: string; name: string }[]> = setting<{ id: string; name: string }[]>({
  id: SETS_ID,
  kind: "composite",
  label: "Sets",
  default: [{ id: "one", name: "One" }],
  store: "baton",
  key: "r147Sets",
  save: "staged",
  followers,
});
const PICK: Setting<{ id: string; name: string } | null> = setting<{ id: string; name: string } | null>({
  id: PICK_ID,
  kind: "choice",
  label: "Set",
  optionsFrom: { setting: SETS_ID, key: "id", label: "name" },
  default: null,
  store: "baton",
  key: "r147Pick",
  save: "staged",
  followers,
});
knowDeclarations({ [CHOICE_ID]: CHOICE, [SETS_ID]: SETS, [PICK_ID]: PICK });

async function formOf(ids: readonly string[], values: Record<string, unknown>): Promise<FormBinding<any>> {
  const spec = {
    screen: "organizations",
    label: "Test",
    save: "staged",
    settings: ids,
    ...(ids.includes(PICK_ID) ? { optionsFrom: optionsFromField } : {}),
    read: async () => ({ values }),
    write: async (_t: unknown, next: unknown) => ({ ok: true, read: { values: next } }),
  } as unknown as FormSpec<any>;
  const form = createForm(spec, noTransport, plainCells);
  await form.load();
  return form;
}
const WORDS = { readFailed: "Couldn't read the test settings." } as never;

test("item 147: a page select choice row without rowDrawers.select throws naming the prop; with CHOICE_SELECT_DRAWER it draws the select and its outside option from values", async () => {
  const form = await formOf([CHOICE_ID], { [CHOICE_ID]: "a" });
  const page = { screen: "organizations", sections: [{ id: "x", items: [{ row: CHOICE_ID, copy: { as: "select", hint: "Static.", choices: { a: { label: "Ay" }, b: { label: "Bee" } } } }] }] } as never;
  assert.throws(() => html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS } as never)), /PageView needs rowDrawers\.select for organizations\.r147-choice/);
  const out = html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS, rowDrawers: { select: selectRow.CHOICE_SELECT_DRAWER } } as never));
  assert.match(out, /<select class="select" id="setting-organizations\.r147-choice"/);
  assert.match(out, /<option value="a" data-item="organizations\.r147-choice#a" selected>Ay<\/option>/);
  assert.match(out, /<option value="b" data-item="organizations\.r147-choice#b">Bee<\/option>/);
});

test("item 147: a page optionsFrom choice row needs rowDrawers.select too (throws without it) and draws the source's options through CHOICE_SELECT_DRAWER", async () => {
  const form = await formOf([SETS_ID, PICK_ID], { [SETS_ID]: [{ id: "one", name: "One" }, { id: "two", name: "Two" }], [PICK_ID]: null });
  const page = { screen: "organizations", sections: [{ id: "x", items: [{ row: PICK_ID, copy: { as: "select", hint: "Pick a set." } }] }] } as never;
  assert.throws(() => html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS } as never)), /PageView needs rowDrawers\.select for organizations\.r147-pick/);
  const out = html(() => pageViewMod.PageView({ page, forms: [form], words: WORDS, rowDrawers: { select: optionsFromRow.CHOICE_OPTIONS_FROM_DRAWER } } as never));
  assert.match(out, /<option value="one" data-item="organizations\.r147-pick#one">One<\/option>/);
  assert.match(out, /<option value="two" data-item="organizations\.r147-pick#two">Two<\/option>/);
});

test("item 147: ChoiceRow itself draws static cards only and throws (no silent fallback) when asked for a select or an optionsFrom row", async () => {
  const form = await formOf([SETS_ID, PICK_ID], { [SETS_ID]: [{ id: "one", name: "One" }], [PICK_ID]: null });
  const field = form.field(PICK_ID as never) as unknown as FieldBinding<{ id: string; name: string } | null>;
  assert.throws(() => html(() => rows.ChoiceRow({ field, copy: { as: "select" } } as never)), /is a choice-select row: pass CHOICE_SELECT_DRAWER/);
  assert.throws(() => html(() => rows.ChoiceRow({ field, copy: { hint: "Card." } } as never)), /is a choice-select row: pass CHOICE_SELECT_DRAWER/);
  // The drawer's card path draws the same source options as cards.
  const cards = html(() => cardsRow.ChoiceCardsRow({ field, copy: { hint: "Card." } } as never));
  assert.match(cards, /<label class="choice" data-item="organizations\.r147-pick#one"/);
});

test("item 147: the shared page closure's 17 KB budget is recorded in one place and its check warns, naming each chunk and its size, when over (report-only)", () => {
  assert.equal(SHARED_PAGE_BUDGET_BYTES, 17 * 1024);
  const graph = {
    "/assets/index.js": { module: "index.html" },
    "/assets/page-abc.js": { module: null, modules: ["src/components/form/rows.tsx", SHARED_PAGE_MODULE] },
    "/assets/other.js": { module: "src/x.ts", modules: ["src/x.ts"] },
  };
  assert.deepEqual(sharedPageChunk(graph), { file: "/assets/page-abc.js", modules: ["src/components/form/rows.tsx", SHARED_PAGE_MODULE] });
  assert.equal(sharedPageChunk({ "/assets/a.js": { module: "src/x.ts" } }), null, "an old manifest without modules finds none");
  assert.equal(sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: 15_500 }]), null, "under budget passes");
  assert.equal(sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: SHARED_PAGE_BUDGET_BYTES }]), null, "at the budget passes");
  const msg = sharedPageBudgetProblem([{ file: "/assets/page-abc.js", gzipBytes: 17_451 }]) ?? "";
  assert.ok(msg.includes("/assets/page-abc.js 17.04 KB (17451 bytes)"), `names the chunk and its size: ${msg}`);
  assert.ok(msg.includes("17.04 KB gzipped (17451 bytes)"), `names the total: ${msg}`);
  assert.ok(msg.includes("17 KB"), `names the budget: ${msg}`);
  // The check on a scratch dist: over-budget warns and passes (report-only), under-budget passes, a manifest with no modules is not measured.
  const dir = mkdtempSync(join(tmpdir(), "kit-147-"));
  try {
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets", "page-big.js"), randomBytes(40_000));
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: null, modules: sharedPageSourceModules() } } }));
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));
    try {
      assert.equal(sharedPageBudgetCheck(dir), true, "a big shared page chunk warns (report-only) and passes");
    } finally {
      console.warn = originalWarn;
    }
    const warning = warnings.join("\n");
    assert.match(warning, /warning \(report-only by the user's ruling\)/, `prints a warning line: ${warning}`);
    assert.ok(warning.includes("/assets/page-big.js"), `keeps the printed figures: ${warning}`);
    assert.ok(warning.includes("17 KB"), `names the budget: ${warning}`);
    writeFileSync(join(dir, "assets", "page-big.js"), "x");
    assert.equal(sharedPageBudgetCheck(dir), true, "a small one passes");
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: "src/x.ts" } } }));
    assert.equal(sharedPageBudgetCheck(dir), false, "a manifest listing no modules fails closed (the guard can't find the page chunk)");
    writeFileSync(join(dir, "assets", "sova-chunks.json"), JSON.stringify({ graph: { "/assets/page-big.js": { module: null, modules: ["src/x.ts"] } } }));
    assert.equal(sharedPageBudgetCheck(dir), false, "a manifest whose chunks hold no shared page module fails closed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
