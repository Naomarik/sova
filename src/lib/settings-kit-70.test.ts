// Item 70: a number row carrying `copy.unlimited` is drawn by the screen's number drawer (`rowDrawers.number`,
// NUMBER_ROW_DRAWER from src/components/form/number-row.tsx); without it PageView throws naming the prop and the
// setting. The ∞ mark, button and No limit box are drawn on the page; the rule test keeps `unlimited` to a number row.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormRead, FormSpec, Page, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { loadR1Screen } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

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
  assert.match(out, /<div class="num-line" data-item="overseer\.pair-notes#unlimited">/, "the row is drawn by NUMBER_ROW_DRAWER with its mark");
  assert.match(out, /<button type="button" class="button limit-inf" aria-pressed="true" title="Unlimited"/, "stored null shows the button pressed");
  assert.match(out, /placeholder="No limit"/, "the box reads No limit while null");
  assert.match(out, /<span class="visually-hidden">Unlimited: Notes each way, per pairing<\/span>/);
});
