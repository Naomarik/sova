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
    assert.match(quick, /aria-labelledby="setting-public-links\.route-option-0-title"/);
    assert.match(quick, /<span class="choice-title" id="setting-public-links\.route-option-0-title">Cloudflare Free<\/span>/);
    assert.match(quick, /aria-describedby="setting-public-links\.route-option-0-desc"/);
    assert.match(quick, /<span class="choice-desc" id="setting-public-links\.route-option-0-desc">A tunnel you run\.<\/span>/);
    assert.ok(textOf(quick).includes("Quick"), "the badge shows beside the title");
    const account = cardOf(out, "public-links.route#account");
    assert.ok(textOf(account).includes("Ready"), "the state chip shows");
    assert.doesNotMatch(account, /checked/, "only the option whose is() says so is checked");
    assert.doesNotMatch(account, /aria-describedby="setting-public-links\.route-option-1-desc"/, "no hint, no description");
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
    assert.match(changedOut, /<legend class="field-label">Where links open<\/legend><span class="chip row-changed" aria-hidden="true">/);
    assert.match(changedOut, /aria-describedby="[^"]*setting-public-links\.route-changed/);
    assert.match(cardOf(changedOut, "public-links.route#account"), /\schecked/);
  });

  test("(a) labelledBy names the fieldset by the section's heading: no legend, legend ignored, and a dirty row still says Changed", async () => {
    const field = await route();
    const out = html(() => cc.CompositeChoice({ field, options: options(), labelledBy: "settings-public-links-route-title", legend: "Where links open" }));
    assert.match(out, /^<fieldset class="field row-group" data-item="public-links\.route"[^>]*aria-labelledby="settings-public-links-route-title"/);
    assert.doesNotMatch(out, /<legend/);
    assert.ok(!textOf(out).includes("Where links open"), "the legend prop is ignored when labelledBy names the heading");
    assert.ok(!textOf(out).includes("Changed"), "a clean row says no Changed");
    const changed = await bindForTest("public-links.route", { stored: "quick", picked: "account" });
    const changedOut = html(() => cc.CompositeChoice({ field: changed, options: options(), labelledBy: "settings-public-links-route-title" }));
    assert.match(changedOut, /^<fieldset class="field row-group" data-item="public-links\.route"[^>]*aria-labelledby="settings-public-links-route-title"/);
    assert.doesNotMatch(changedOut, /<legend/);
    assert.match(changedOut, /<span class="visually-hidden" id="setting-public-links\.route-changed" aria-hidden="true">\s*Changed\s*<\/span>/, "the visually-hidden Changed word is drawn");
    assert.match(changedOut, /^<fieldset[^>]*aria-describedby="[^"]*setting-public-links\.route-changed/, "the root is described by its visually-hidden Changed word");
    assert.ok(textOf(changedOut).includes("Changed"));
  });

  test("(b) an option's note draws under its hint, is described with the hint, and options without a note are unchanged", async () => {
    const field = await route();
    const withNotes = () => [
      { key: "quick", label: "Free", hint: "A tunnel you run.", note: "Changes when this computer restarts.", is: (v: unknown) => v === "quick", value: "quick" },
      { key: "account", label: "Account", note: "Needs a domain.", is: (v: unknown) => v === "account", value: "account" },
      { key: "through", label: "Through another computer", is: (v: unknown) => v === "through", value: "through" },
    ];
    const out = html(() => cc.CompositeChoice({ field, options: withNotes() }));
    const quick = cardOf(out, "public-links.route#quick");
    assert.match(quick, /aria-describedby="setting-public-links\.route-option-0-desc setting-public-links\.route-option-0-note"/);
    const hintAt = quick.indexOf('<span class="choice-desc" id="setting-public-links.route-option-0-desc">A tunnel you run.</span>');
    const noteAt = quick.indexOf('<span class="choice-desc choice-note" id="setting-public-links.route-option-0-note">Changes when this computer restarts.</span>');
    assert.ok(hintAt >= 0 && noteAt > hintAt, "the note is drawn under the hint");
    const account = cardOf(out, "public-links.route#account");
    assert.match(account, /aria-describedby="setting-public-links\.route-option-1-note"/);
    assert.match(account, /<span class="choice-desc choice-note" id="setting-public-links\.route-option-1-note">Needs a domain\.<\/span>/);
    assert.doesNotMatch(account, /option-1-desc/);
    const bare = cardOf(out, "public-links.route#through");
    assert.doesNotMatch(bare, /aria-describedby=/);
    assert.doesNotMatch(bare, /choice-note/);
  });

  test("(c) options sharing a group draw under one titled role=group in order; ungrouped options stay flat cards in .choices", async () => {
    const field = await route();
    const grouped = () => [
      { key: "free", label: "Free", group: "Cloudflare", is: (v: unknown) => v === "free", value: "free" },
      { key: "account", label: "Account", group: "Cloudflare", is: (v: unknown) => v === "account", value: "account" },
      { key: "off", label: "Off", is: (v: unknown) => v === "off", value: "off" },
      { key: "funnel", label: "Funnel", group: "Tailscale", is: (v: unknown) => v === "funnel", value: "funnel" },
      { key: "through-gateway", label: "Through vps", group: "Tailscale", is: (v: unknown) => v === "via", value: "via" },
      { key: "web-server", label: "Your own web server", group: "Your own web server", is: (v: unknown) => v === "self", value: "self" },
    ];
    const out = html(() => cc.CompositeChoice({ field, options: grouped() }));
    assert.equal(count(out, 'class="choice-group" role="group"'), 3, "one group per contiguous run with a title");
    const groups = [...out.matchAll(/<div class="choice-group" role="group" aria-labelledby="([^"]+)">([\s\S]*?)<\/div>/g)];
    assert.equal(groups.length, 3);
    const titles = groups.map((g) => {
      const id = g[1]!;
      const title = new RegExp(`<p class="choice-group-title" id="${id.replace(/\./g, "\\.")}">([^<]+)</p>`).exec(g[2]!);
      assert.ok(title, `the group's aria-labelledby ${id} names its own title`);
      return title![1]!;
    });
    assert.deepEqual(titles, ["Cloudflare", "Tailscale", "Your own web server"]);
    const cardsIn = (g: string) => [...g.matchAll(/data-item="public-links\.route#([^"]+)"/g)].map((m) => m[1]!);
    assert.deepEqual(cardsIn(groups[0]![2]!), ["free", "account"], "the Cloudflare group holds its two cards in order");
    assert.deepEqual(cardsIn(groups[1]![2]!), ["funnel", "through-gateway"]);
    assert.deepEqual(cardsIn(groups[2]![2]!), ["web-server"]);
    const offAt = out.indexOf('data-item="public-links.route#off"');
    const firstGroupAt = out.indexOf('class="choice-group"');
    const lastGroupAt = out.lastIndexOf('class="choice-group"');
    assert.ok(firstGroupAt >= 0 && firstGroupAt < offAt && offAt < lastGroupAt, "the ungrouped Off card stays between its neighbours in option order");
    assert.ok(!groups.some((g) => g[2]!.includes('data-item="public-links.route#off"')), "the ungrouped card is no group's child");
    assert.equal(count(out, '<label class="choice"'), 6, "every option draws one card");
  });

  test("(d) one DOM id per option instance, separate from the parity key: options sharing a key keep distinct ids and one mark", async () => {
    const field = await route();
    const dupes = () => [
      { key: "through-gateway", label: "Through vps", hint: "Links go to vps.", note: "vps must be on.", is: (v: unknown) => v === "via", value: "via" },
      { key: "through-gateway", label: "Through laptop", hint: "Links go to laptop.", is: (v: unknown) => v === "laptop", value: "laptop" },
    ];
    const out = html(() => cc.CompositeChoice({ field, options: dupes() }));
    const ids = [...out.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]!);
    assert.ok(ids.length > 0);
    assert.equal(new Set(ids).size, ids.length, `every id is unique: ${ids.join(", ")}`);
    const cards = [...out.matchAll(/<label class="choice" data-item="public-links\.route#through-gateway"[\s\S]*?<\/label>/g)].map((m) => m[0]);
    assert.equal(cards.length, 2, "both options keep the parity mark for their shared key");
    assert.match(cards[0]!, /aria-labelledby="setting-public-links\.route-option-0-title"/);
    assert.match(cards[0]!, /aria-describedby="setting-public-links\.route-option-0-desc setting-public-links\.route-option-0-note"/);
    assert.match(cards[1]!, /aria-labelledby="setting-public-links\.route-option-1-title"/);
    assert.match(cards[1]!, /aria-describedby="setting-public-links\.route-option-1-desc"/);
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
