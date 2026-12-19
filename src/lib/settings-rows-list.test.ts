// Run: pnpm test -- src/lib/settings-rows-list.test.ts
// The Settings kit's list row (src/components/form/list-row.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): one editable line per item over the field binding, Add and Remove,
// the problem from field.problem(), Changed word and disabled-with-why, in every state.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EXCLUSIONS_RULE } from "../../shared/decision-limits";
import type { FormSpec } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { bindForTest } from "./settings-kit/testing.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const attr = (out: string, tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(out)?.[1];
const count = (out: string, piece: RegExp | string) => (typeof piece === "string" ? out.split(piece).length - 1 : (out.match(piece)?.length ?? 0));
const hasDisabled = (out: string, tag: string) => new RegExp(`<${tag}[^>]*\\sdisabled(?:=""|\\s|>)`).test(out);

describe("list row", () => {
  test("default: one editable line per item over the binding, Remove each, Add Item, hint as #applies", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "/srv/x"] });
    const out = html(() =>
      rows.ListRow({
        field,
        copy: { hint: "Sessions in these folders are never checked.", placeholder: "~/work/client" },
      }),
    );
    assert.match(out, /<div class="field row-list" data-item="decisions\.exclusions">/);
    assert.match(out, /<span class="field-label" id="setting-decisions\.exclusions-label">Folders/);
    assert.equal(count(out, /class="input input-mono"/g), 2);
    assert.match(out, /<input[^>]*value="~\/work"[^>]*aria-label="Folders 1"/);
    assert.match(out, /<input[^>]*value="\/srv\/x"[^>]*aria-label="Folders 2"/);
    assert.equal(attr(out, "input", "placeholder"), "~/work/client");
    assert.equal(count(out, />Remove<\/button>/g), 2);
    assert.match(out, /aria-label="Remove Folders 1"/);
    assert.match(out, /<button[^>]*type="button"[^>]*class="button button-sm"[^>]*>Add Item<\/button>/);
    assert.match(out, /data-item="decisions\.exclusions#applies"/);
    assert.match(out, /Sessions in these folders are never checked\./);
    assert.doesNotMatch(out, /Changed|field-error|disabled/);
  });

  test("empty list: no item lines, Add Item still offers the first", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: [] });
    const out = html(() => rows.ListRow({ field }));
    assert.equal(count(out, /class="input input-mono"/g), 0);
    assert.match(out, />Add Item<\/button>/);
  });

  test("changed: the row says Changed and draws the binding's items as they are", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: [], picked: ["~/work", "/opt", ""] });
    assert.equal(field.dirty(), true);
    const out = html(() => rows.ListRow({ field }));
    assert.match(out, /<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span><span class="visually-hidden" id="setting-decisions\.exclusions-changed" aria-hidden="true">Changed<\/span>/);
    assert.equal(count(out, /class="input input-mono"/g), 3);
  });

  test("problem: the field's one sentence from the real Folders rule, wired to every line, items kept", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "relative"] });
    const problem = EXCLUSIONS_RULE.issue("~/work\nrelative");
    assert.equal(field.problem(), problem);
    assert.equal(problem, '"relative" isn\'t a full path. Start it with / or ~/.');
    assert.deepEqual(field.value(), ["~/work", "relative"], "the draft items stay while the list fails its rule");
    const out = html(() => rows.ListRow({ field }));
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-decisions\.exclusions-error" data-item="decisions\.exclusions#problems">"relative" isn't a full path\. Start it with \/ or ~\/\.<\/span>/);
    assert.equal(count(out, /aria-invalid="true"/g), 2);
    assert.equal(attr(out, "input", "aria-describedby"), "setting-decisions.exclusions-error setting-decisions.exclusions-changed setting-decisions.exclusions-hint");
    assert.equal(attr(out, "input", "value"), "~/work");
  });

  test("disabled with why: every line, Remove and Add wait, and the reason is written", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { disabled: () => "Saving…" });
    const out = html(() => rows.ListRow({ field }));
    assert.equal(count(out, /<input[^>]*disabled/g), 1);
    assert.equal(count(out, /<button[^>]*disabled/g), 2, "Remove and Add Item");
    assert.match(out, /<span class="field-hint row-why" id="setting-decisions\.exclusions-why">Saving…<\/span>/);
  });

  test("hidden by visibleWhen: the row draws nothing", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { shown: () => false });
    const out = html(() => rows.ListRow({ field }));
    assert.doesNotMatch(out, /data-item|Folders/);
  });

  test("draws no copy of its own: its lines follow the binding on every render", async () => {
    const one = await bindForTest("decisions.exclusions", { stored: ["/a"] });
    const two = await bindForTest("decisions.exclusions", { stored: ["/a", "/b"] });
    assert.equal(count(html(() => rows.ListRow({ field: one })), /class="input input-mono"/g), 1);
    assert.equal(count(html(() => rows.ListRow({ field: two })), /class="input input-mono"/g), 2);
  });

  test("item 95: a list row draws copy.title as the title attribute of its marked element", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["/a"] });
    const out = html(() => rows.ListRow({ field, copy: { title: "Sessions in these folders are never checked." } }));
    assert.match(out, /^<div class="field row-list" data-item="decisions\.exclusions"[^>]*title="Sessions in these folders are never checked\."/);
    assert.doesNotMatch(html(() => rows.ListRow({ field })), /\stitle=/);
  });
});

describe("list row: lines mode (item 17, decisions.exclusions)", () => {
  test("splitLines trims each line and drops blanks, as the Folders rule reads them", () => {
    assert.deepEqual(rows.splitLines("  ~/work \n\n/srv/x\r\n"), ["~/work", "/srv/x"]);
    assert.deepEqual(rows.splitLines("\n  \n"), []);
    assert.deepEqual(rows.splitLines("relative/path"), ["relative/path"]);
  });

  test("draws one textarea (rows from copy, mono, placeholder, label, one item per line) instead of lines and Add/Remove", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "/srv/x"] });
    const out = html(() =>
      rows.ListRow({
        field,
        copy: {
          lines: { rows: 3 },
          placeholder: "~/work/client",
          hint: "One per line. Sessions in these folders, and their subfolders, are never checked.",
        },
      }),
    );
    assert.match(out, /<div class="field row-list" data-item="decisions\.exclusions">/);
    assert.match(out, /<textarea[^>]*class="input textarea input-mono"/);
    assert.match(out, /rows="3"/);
    assert.equal(attr(out, "textarea", "placeholder"), "~/work/client");
    assert.equal(attr(out, "textarea", "aria-label"), "Folders");
    assert.equal(attr(out, "textarea", "spellcheck"), "false");
    assert.equal(attr(out, "textarea", "value"), "~/work\n/srv/x");
    assert.equal(count(out, /\<input\b/g), 0, "no line boxes beside the textarea");
    assert.equal(count(out, />Add Item<\/button>/g), 0, "no add row");
    assert.equal(count(out, />Remove<\/button>/g), 0, "no remove buttons");
    assert.match(out, /data-item="decisions\.exclusions#applies"/);
    assert.match(out, /One per line\. Sessions in these folders, and their subfolders, are never checked\./);
    assert.doesNotMatch(out, /Changed|field-error|disabled/);
  });

  test("problem: the rule's own sentence (a relative path; 101 folders) is wired to the textarea (line 94)", async () => {
    const field = await bindForTest("decisions.exclusions", { stored: ["~/work", "relative"] });
    const out = html(() => rows.ListRow({ field, copy: { lines: { rows: 3 } } }));
    assert.equal(attr(out, "textarea", "aria-invalid"), "true");
    assert.match(out, /<span class="field-error" id="setting-decisions\.exclusions-error" data-item="decisions\.exclusions#problems">"relative" isn't a full path\. Start it with \/ or ~\/\.<\/span>/);
    assert.match(attr(out, "textarea", "aria-describedby") ?? "", /setting-decisions\.exclusions-error/);
    const many = Array.from({ length: 101 }, (_, i) => `/srv/p${i}`);
    const tooMany = await bindForTest("decisions.exclusions", { stored: many });
    const manyOut = html(() => rows.ListRow({ field: tooMany, copy: { lines: { rows: 3 } } }));
    assert.match(manyOut, /That's 101 folders\. Use at most 100\./);
    // A picked list goes through the same rule's sentence.
    const picked = await bindForTest("decisions.exclusions", { stored: [] });
    picked.pick(rows.splitLines("  ~/work \n\nrelative \n"));
    assert.deepEqual(picked.value(), ["~/work", "relative"]);
    assert.equal(picked.problem(), EXCLUSIONS_RULE.issue("~/work\nrelative"));
  });

  test("disabled with why: the textarea waits and the reason is written; changed says Changed", async () => {
    const off = await bindForTest("decisions.exclusions", { stored: ["~/work"] }, { disabled: () => "Saving…" });
    const out = html(() => rows.ListRow({ field: off, copy: { lines: { rows: 3 } } }));
    assert.match(out, /<textarea[^>]*\sdisabled/);
    assert.match(out, /<span class="field-hint row-why" id="setting-decisions\.exclusions-why">Saving…<\/span>/);
    const changed = await bindForTest("decisions.exclusions", { stored: [], picked: ["/a", "/b"] });
    assert.match(html(() => rows.ListRow({ field: changed, copy: { lines: { rows: 3 } } })), /Changed/);
  });
});

test("item 119: while the row's own form saves, every input and button is aria-disabled without native disabled; on again once it lands", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  const spec: FormSpec<"decisions.exclusions"> = {
    screen: "decisions",
    label: "Test",
    save: "staged",
    settings: ["decisions.exclusions"],
    read: async () => ({ values: { "decisions.exclusions": [] } }),
    write: async () => {
      await wait;
      return { ok: true, read: { values: { "decisions.exclusions": ["~/a"] } } };
    },
  };
  const form = createForm(spec, async () => new Response("{}"), plainCells);
  await form.load();
  const field = form.field("decisions.exclusions");
  field.pick([""]);
  const save = form.save();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(form.saving(), true, "the form's own write is in flight");
  const out = html(() => rows.ListRow({ field }));
  const tags = [...out.matchAll(/<(?:input|button)\b[^>]*>/g)].map((m) => m[0]);
  assert.equal(tags.length, 3, "one line box, Remove and Add Item");
  for (const tag of tags) {
    assert.match(tag, /\saria-disabled="true"/, `aria-disabled while its own form saves: ${tag}`);
    assert.ok(!/\sdisabled(?:=""|\s|>)/.test(tag), `no native disabled (focus stays): ${tag}`);
  }
  release();
  await save;
  const after = html(() => rows.ListRow({ field }));
  assert.doesNotMatch(after, /aria-disabled="true"|\sdisabled(?:=""|\s|>)/, "on again once the save landed");
});

test("item 133: while the list row's own form saves, its line inputs and textarea are readOnly and aria-disabled (no native disabled)", async () => {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  const make = async (stored: string[]) => {
    const spec: FormSpec<"decisions.exclusions"> = {
      screen: "decisions",
      label: "Test",
      save: "staged",
      settings: ["decisions.exclusions"],
      read: async () => ({ values: { "decisions.exclusions": stored } }),
      write: async () => {
        await wait;
        return { ok: true, read: { values: { "decisions.exclusions": ["~/a", "~/b"] } } };
      },
    };
    const form = createForm(spec, async () => new Response("{}"), plainCells);
    await form.load();
    const field = form.field("decisions.exclusions");
    field.pick([...stored, "~/b"]);
    const save = form.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(form.saving(), true);
    return { field, save };
  };
  const lines = await make(["~/a"]);
  const lineOut = html(() => rows.ListRow({ field: lines.field }));
  for (const tag of [...lineOut.matchAll(/<(?:input|button)\b[^>]*>/g)].map((m) => m[0])) {
    if (tag.startsWith("<input")) assert.match(tag, /\sreadonly\b/i, `line input readOnly while held: ${tag}`);
    assert.match(tag, /\saria-disabled="true"/, `aria-disabled while held: ${tag}`);
    assert.ok(!/\sdisabled(?:=""|\s|>)/.test(tag), `no native disabled: ${tag}`);
  }
  const areaOut = html(() => rows.ListRow({ field: lines.field, copy: { lines: { rows: 4 } } }));
  const area = /<textarea\b[^>]*>/.exec(areaOut)?.[0] ?? "";
  assert.match(area, /\sreadonly\b/i, "textarea readOnly while held");
  assert.match(area, /\saria-disabled="true"/);
  assert.ok(!/\sdisabled(?:=""|\s|>)/.test(area), "no native disabled on the textarea");
  release();
  await lines.save;
  const after = html(() => rows.ListRow({ field: lines.field }));
  assert.doesNotMatch(after, /\sreadonly\b|aria-disabled="true"/i, "editable again once settled");
});
