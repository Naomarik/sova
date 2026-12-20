// Item 71: a number row carrying `copy.after` is drawn by the screen's number drawer (`rowDrawers.number`,
// NUMBER_ROW_DRAWER from src/components/form/number-row.tsx); the named page view (or fact) draws in the after slot
// under `<id>#after`, and R1's quote check finds Overseer's OVR-021 line inside the view's own `overseer.running-now`
// mark. Without the drawer PageView throws naming the prop and the setting.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FormRead, FormSpec, Page, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { loadR1Screen, saysQuote, textsOfMark } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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
