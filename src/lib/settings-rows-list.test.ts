// Run: pnpm test -- src/lib/settings-rows-list.test.ts
// The Settings kit's list row (src/components/form/list-row.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): one editable line per item over the field binding, Add and Remove,
// the problem from field.problem(), Changed word and disabled-with-why, in every state.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EXCLUSIONS_RULE } from "../../shared/decision-limits";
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
