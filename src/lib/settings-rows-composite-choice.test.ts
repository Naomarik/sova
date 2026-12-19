// Run: pnpm test -- src/lib/settings-rows-composite-choice.test.ts
// The Settings kit's composite choice (src/components/form/composite-choice.tsx, item 47): a choice over a composite
// value drawn inside a screen's editor (Public links' route chooser). String renders over a real field binding
// (bindForTest): each option a round card marked `<id>#<key>`, its radio named by its title and described by its hint,
// badge and state chip beside the title; an option picks its value through field.pick or opens its setup and never
// picks; exactly one of value/opensSetup.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bindForTest } from "./settings-kit/testing.test.helper";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const cc = await importSsr(new URL("../components/form/composite-choice.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
const count = (out: string, piece: string) => out.split(piece).length - 1;
const textOf = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const cardOf = (out: string, mark: string) => new RegExp(`<label class="choice" data-item="${mark.replace(/\./g, "\\.")}"[^>]*>[\\s\\S]*?</label>`).exec(out)?.[0] ?? "";

describe("composite choice (item 47)", () => {
  const route = () => bindForTest("public-links.route", { stored: "quick" });
  let opened = 0;
  const options = () => [
    { key: "quick", label: "Cloudflare Free", hint: "A tunnel you run.", badge: "Quick", is: (v: unknown) => v === "quick", value: "quick" },
    { key: "account", label: "Cloudflare Account", chip: () => "Ready", is: (v: unknown) => v === "account", value: "account" },
    { key: "through", label: "Through another computer", is: (v: unknown) => v === "through", opensSetup: () => void opened++ },
  ];

  test("string render: the root is the composite's editor root, each option a card <id>#<key>, its radio named by its title and described by its hint", async () => {
    const field = await route();
    const out = html(() => cc.CompositeChoice({ field, options: options() }));
    assert.match(out, /^<fieldset class="field row-group" data-item="public-links\.route"/);
    assert.match(out, /<legend class="field-label">Where links open<\/legend>/, "the declaration's label is the default legend");
    assert.equal(count(out, '<label class="choice"'), 3, "one card per option");
    for (const key of ["quick", "account", "through"]) assert.ok(cardOf(out, `public-links.route#${key}`), `the ${key} card is marked <id>#${key}`);
    const quick = cardOf(out, "public-links.route#quick");
    assert.match(quick, /<input type="radio" name="setting-public-links\.route-choice" value="quick" checked/);
    assert.match(quick, /aria-labelledby="setting-public-links\.route-quick-title"/);
    assert.match(quick, /<span class="choice-title" id="setting-public-links\.route-quick-title">Cloudflare Free<\/span>/);
    assert.match(quick, /aria-describedby="setting-public-links\.route-quick-desc"/);
    assert.match(quick, /<span class="choice-desc" id="setting-public-links\.route-quick-desc">A tunnel you run\.<\/span>/);
    assert.ok(textOf(quick).includes("Quick"), "the badge shows beside the title");
    const account = cardOf(out, "public-links.route#account");
    assert.ok(textOf(account).includes("Ready"), "the state chip shows");
    assert.doesNotMatch(account, /checked/, "only the option whose is() says so is checked");
    assert.doesNotMatch(account, /aria-describedby="setting-public-links\.route-account-desc"/, "no hint, no description");
    assert.doesNotMatch(cardOf(out, "public-links.route#through"), /checked/);
    const custom = html(() => cc.CompositeChoice({ field, options: options(), legend: "Where links open now" }));
    assert.match(custom, /<legend class="field-label">Where links open now<\/legend>/);
  });

  test("reading, problem and changed: busy and off while reading, the problem under <id>#problems, the Changed word describing the root", async () => {
    const reading = await bindForTest("public-links.route", { stored: "quick", loaded: false });
    const readOut = html(() => cc.CompositeChoice({ field: reading, options: options() }));
    assert.match(readOut, /^<fieldset class="field row-group" data-item="public-links\.route" aria-busy="true" aria-describedby="settings-public-links-not-read"/);
    assert.equal(count(readOut, '<input type="radio"'), 3);
    assert.equal((readOut.match(/<input[^>]*type="radio"[^>]*\sdisabled/g) ?? []).length, 3, "the radios are off while the form reads");
    const bad = await bindForTest("public-links.route", { stored: "quick" }, { problem: () => "Pick a route." });
    const badOut = html(() => cc.CompositeChoice({ field: bad, options: options() }));
    assert.match(badOut, /<span class="field-error" id="setting-public-links\.route-error" data-item="public-links\.route#problems">Pick a route\.<\/span>/);
    assert.equal(count(badOut, 'aria-invalid="true"'), 3);
    assert.equal((badOut.match(/<input[^>]*type="radio"[^>]*aria-describedby="[^"]*setting-public-links\.route-error"/g) ?? []).length, 3, "each radio's description names the problem line");
    const changed = await bindForTest("public-links.route", { stored: "quick", picked: "account" });
    const changedOut = html(() => cc.CompositeChoice({ field: changed, options: options() }));
    assert.match(changedOut, /<legend class="field-label">Where links open <span class="chip row-changed" aria-hidden="true">/);
    assert.match(changedOut, /aria-describedby="[^"]*setting-public-links\.route-changed/);
    assert.match(cardOf(changedOut, "public-links.route#account"), /\schecked/);
  });

  test("exactly one of value and opensSetup: an option with neither or both throws", async () => {
    const field = await route();
    const withNone = () => cc.CompositeChoice({ field, options: [{ key: "x", label: "X", is: () => false }] });
    const withBoth = () => cc.CompositeChoice({ field, options: [{ key: "x", label: "X", is: () => false, value: "x", opensSetup: () => {} }] });
    assert.throws(() => html(withNone), /public-links\.route#x must give exactly one of value and opensSetup/);
    assert.throws(() => html(withBoth), /public-links\.route#x must give exactly one of value and opensSetup/);
  });

  test("an opensSetup option opens its setup and never picks (the field stays clean); a value option picks through the field", async () => {
    const field = await route();
    opened = 0;
    cc.chooseComposite(field, options()[2]!);
    assert.equal(opened, 1, "the setup opened");
    assert.equal(field.value(), "quick", "nothing was picked");
    assert.equal(field.dirty(), false, "the form stays clean");
    cc.chooseComposite(field, options()[1]!);
    assert.equal(field.value(), "account", "the value option picked its value");
    assert.equal(field.dirty(), true, "the form is now changed");
  });
});
