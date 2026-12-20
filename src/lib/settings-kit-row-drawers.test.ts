// Run: pnpm test -- src/lib/settings-kit-row-drawers.test.ts
// Item 138: PageView no longer draws model or list rows itself. The screen whose page draws one passes its drawer
// (MODEL_ROW_DRAWER / LIST_ROW_DRAWER from the row's kit module, so the row's code lands in that screen's chunk);
// a page with a model or list row and no matching drawer throws when PageView builds the page, naming the prop
// ("PageView needs rowDrawers.model for organizations.assistant-model"), never drawing a silent blank row.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FormBinding, FormRead, FormSpec, Page, SettingOnlyId, Transport, Values } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { readRoute, route } from "./settings-kit/http";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const kit = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const modelRow = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const listRow = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const WORDS = { readFailed: "Couldn't read the test settings." };

function specOf<Ids extends SettingOnlyId>(ids: readonly Ids[], doc: Record<string, unknown>): FormSpec<Ids> {
  const toRead = (d: Record<string, unknown>): FormRead<Ids> => ({ values: Object.fromEntries(ids.map((id) => [id, d[id]])) as Values<Ids> });
  const t: Transport = async (_path, init) => Response.json(init?.method ? doc : doc);
  void readRoute;
  void route;
  return {
    screen: ids[0]!.slice(0, ids[0]!.indexOf(".")) as FormSpec<Ids>["screen"],
    label: "Test form",
    save: "staged",
    settings: ids,
    read: async () => toRead(doc),
    write: async () => ({ ok: true, read: toRead(doc) }),
  };
}

async function formOf<Ids extends SettingOnlyId>(ids: readonly Ids[], doc: Record<string, unknown>): Promise<FormBinding<any>> {
  const t: Transport = async () => Response.json(doc);
  const form = createForm(specOf(ids, doc), t, plainCells);
  await form.load();
  return form;
}

const MODEL_PAGE: Page<"organizations"> = {
  screen: "organizations",
  sections: [{ id: "assistant", items: [{ row: "organizations.assistant-model", copy: { picker: "pick" } }] }],
};
const LIST_PAGE: Page<"decisions"> = {
  screen: "decisions",
  sections: [{ id: "folders", items: [{ row: "decisions.exclusions" }] }],
};

test("item 138: a page drawing a model row without rowDrawers.model throws when PageView builds it, naming the prop", async () => {
  const form = await formOf(["organizations.assistant-model"], { "organizations.assistant-model": null });
  assert.throws(
    () => html(() => kit.PageView({ page: MODEL_PAGE, forms: [form], words: WORDS })),
    /PageView needs rowDrawers\.model for organizations\.assistant-model/,
    "no silent blank model row: the missing drawer names the prop and the setting",
  );
});

test("item 138: a page drawing a list row without rowDrawers.list throws when PageView builds it, naming the prop", async () => {
  const form = await formOf(["decisions.exclusions"], { "decisions.exclusions": [] });
  assert.throws(
    () => html(() => kit.PageView({ page: LIST_PAGE, forms: [form], words: WORDS })),
    /PageView needs rowDrawers\.list for decisions\.exclusions/,
    "no silent blank list row: the missing drawer names the prop and the setting",
  );
});

test("item 138: the screen's drawers draw the model and list rows, with the page's copy and offer read", async () => {
  const modelForm = await formOf(["organizations.assistant-model"], { "organizations.assistant-model": null });
  const modelOut = html(() =>
    kit.PageView({
      page: MODEL_PAGE,
      forms: [modelForm],
      words: WORDS,
      rowDrawers: { model: modelRow.MODEL_ROW_DRAWER },
      offer: { failed: () => true, retry: () => {} },
    }),
  );
  assert.match(modelOut, /<fieldset[^>]*class="field picker row-model"[^>]*data-item="organizations\.assistant-model"/, "the model drawer draws the model row");
  const listForm = await formOf(["decisions.exclusions"], { "decisions.exclusions": [] });
  const listOut = html(() => kit.PageView({ page: LIST_PAGE, forms: [listForm], words: WORDS, rowDrawers: { list: listRow.LIST_ROW_DRAWER } }));
  assert.match(listOut, /<div[^>]*class="field row-list"[^>]*data-item="decisions\.exclusions"/, "the list drawer draws the list row");
});
