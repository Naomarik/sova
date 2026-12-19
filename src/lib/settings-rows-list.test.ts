// Run: pnpm test -- src/lib/settings-rows-list.test.ts
// The Settings kit's list row (src/components/form/list-row.tsx), rendered with Solid's SSR build
// (src/lib/align-card-ssr.mjs): one editable line per item over the field binding, Add and Remove,
// the problem from field.problem(), Changed word and disabled-with-why, in every state.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EXCLUSIONS_RULE } from "../../shared/decision-limits";
import { SETTINGS } from "../../shared/settings/index";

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

function bind(decl: unknown, over: Record<string, () => unknown> = {}) {
  const d = decl as { default: unknown };
  const value = () => (over.value ? over.value() : d.default);
  return {
    decl,
    form: {},
    text: over.text ?? (() => String(value() ?? "")),
    value,
    saved: over.saved ?? (() => d.default),
    inForce: over.inForce ?? (() => undefined),
    problem: over.problem ?? (() => null),
    dirty: over.dirty ?? (() => false),
    shown: over.shown ?? (() => true),
    disabled: over.disabled ?? (() => null),
    input: () => {},
    pick: () => {},
    toDefault: () => {},
  };
}

const folders = SETTINGS["decisions.exclusions"];

describe("list row", () => {
  test("default: one editable line per item over the binding, Remove each, Add Item, hint as #applies", () => {
    const out = html(() =>
      rows.ListRow({
        field: bind(folders, { value: () => ["~/work", "/srv/x"] }),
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

  test("empty list: no item lines, Add Item still offers the first", () => {
    const out = html(() => rows.ListRow({ field: bind(folders, { value: () => [] }) }));
    assert.equal(count(out, /class="input input-mono"/g), 0);
    assert.match(out, />Add Item<\/button>/);
  });

  test("changed: the row says Changed and draws the binding's items as they are", () => {
    const out = html(() => rows.ListRow({ field: bind(folders, { value: () => ["~/work", "/opt", ""], dirty: () => true }) }));
    assert.match(out, /<span class="chip row-changed"><i class="chip-dot" aria-hidden="true"><\/i>Changed<\/span>/);
    assert.equal(count(out, /class="input input-mono"/g), 3);
  });

  test("problem: the field's one sentence from the real Folders rule, wired to every line, items kept", () => {
    const problem = EXCLUSIONS_RULE.issue("~/work\nrelative");
    assert.equal(problem, '"relative" isn\'t a full path. Start it with / or ~/.');
    const out = html(() =>
      rows.ListRow({
        field: bind(folders, { value: () => ["~/work", "relative"], problem: () => problem }),
      }),
    );
    assert.equal(count(out, /class="field-error"/g), 1);
    assert.match(out, /<span class="field-error" id="setting-decisions\.exclusions-error">"relative" isn't a full path\. Start it with \/ or ~\/\.<\/span>/);
    assert.equal(count(out, /aria-invalid="true"/g), 2);
    assert.equal(attr(out, "input", "aria-describedby"), "setting-decisions.exclusions-error setting-decisions.exclusions-hint");
    assert.equal(attr(out, "input", "value"), "~/work");
  });

  test("disabled with why: every line, Remove and Add wait, and the reason is written", () => {
    const out = html(() => rows.ListRow({ field: bind(folders, { value: () => ["~/work"], disabled: () => "Saving…" }) }));
    assert.equal(count(out, /<input[^>]*disabled/g), 1);
    assert.equal(count(out, /<button[^>]*disabled/g), 2, "Remove and Add Item");
    assert.match(out, /<span class="field-hint row-why" id="setting-decisions\.exclusions-why">Saving…<\/span>/);
  });

  test("hidden by visibleWhen: the row draws nothing", () => {
    const out = html(() => rows.ListRow({ field: bind(folders, { value: () => ["~/work"], shown: () => false }) }));
    assert.doesNotMatch(out, /data-item|Folders/);
  });

  test("draws no copy of its own: its lines follow the binding on every render", () => {
    const a = html(() => rows.ListRow({ field: bind(folders, { value: () => ["/a"] }) }));
    const b = html(() => rows.ListRow({ field: bind(folders, { value: () => ["/a", "/b"] }) }));
    assert.equal(count(a, /class="input input-mono"/g), 1);
    assert.equal(count(b, /class="input input-mono"/g), 2);
  });
});
