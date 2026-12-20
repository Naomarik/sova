// Run: pnpm test -- src/lib/settings-kit-r1-rules.test.ts
// The rules R1's render check (src/lib/settings-kit/r1.test.helper.ts) applies to a screen's parity items, over plain
// data: which targets it looks for in the page (a `retired:` target and a frame part the frame draws are left to their
// owners; every frame: part the kit draws is still looked for), that the frame's parts (FRAME_DRAWS) hold no part the
// kit's page draws, and how a parity item's quoted words are matched (curly and straight quotes alike, <name>
// placeholders, a leading "… "). No render: fast.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./settings-kit/all-declarations.test.helper";
import { FRAME_DRAWS } from "./settings/frame-draws";
import { declOf } from "../../shared/settings/index";
import { frameDrawnParts, KIT_PAGE_PARTS, kitDrawnParts, marksOf, missingMarks, notInPage, type ParityItem, plainQuotes, quotesOf, saysQuote, stateProblems, textsOfMark, unsaidWords } from "./settings-kit/r1.test.helper";

const item = (to: string | null, text = "x"): ParityItem => ({ to, text });

test("R1 leaves retired targets and the frame's own parts to their owners, and still looks for every frame: part the kit draws", () => {
  const frameDraws = new Set(["heading", "where"]);
  const items: [string, ParityItem][] = [
    ["SRC-001", item("frame:search#heading")],
    ["SRC-002", item("frame:search#where")],
    ["SRC-003", item("retired:search:features.old")],
    ["SRC-004", item("frame:search#form")],
    ["SRC-005", item("frame:search#load-error")],
    ["SRC-006", item("frame:search#way-in")],
    ["SRC-007", item("frame:general#heading")],
    ["SRC-008", item(null)],
    ["SRC-009", item("search.scope")],
  ];
  // Nothing drawn: every item the page owes is missing, and only those.
  assert.deepEqual(missingMarks("search", items, new Set(), {}, frameDraws), [
    "SRC-004 → frame:search#form",
    "SRC-005 → frame:search#load-error",
    "SRC-006 → frame:search#way-in",
    "SRC-007 → frame:general#heading",
    "SRC-008 → (unmapped)",
    "SRC-009 → search.scope",
  ]);
  // A kit-drawn frame: part is found in its own state's marks, never in another's.
  const where = { "frame:search#load-error": new Set(["frame:search#load-error"]) };
  const drawn = new Set(["frame:search#form", "frame:search#way-in", "frame:general#heading", "search.scope"]);
  assert.deepEqual(missingMarks("search", items, drawn, where, frameDraws), ["SRC-008 → (unmapped)"]);
  assert.deepEqual(missingMarks("search", items, new Set([...drawn, "frame:search#load-error"]), { "frame:search#load-error": new Set() }, frameDraws), [
    "SRC-005 → frame:search#load-error",
    "SRC-008 → (unmapped)",
  ]);
  assert.equal(notInPage("frame:search#heading", "search", frameDraws), "the frame draws it");
  assert.equal(notInPage("retired:decisions:features.tags", "decisions", frameDraws), "retired");
  assert.equal(notInPage("frame:search#form", "search", frameDraws), null);
  assert.equal(notInPage("frame:search#heading", "search", new Set()), null, "with no frame part known, every frame: target is looked for");
});

test("R1's provenBy: a behaviour-only item needs no mark, but its test must exist by its title, and its mark must be drawn nowhere", async () => {
  const { provenByProblems } = await import("./settings-kit/r1.test.helper");
  const items: [string, ParityItem][] = [
    ["PUB-046", item("public-links.gateway#trailing-slash")],
    ["PUB-048", item("public-links.gateway#accept-order")],
  ];
  const here = "src/lib/settings-kit-r1-rules.test.ts";
  const title = "R1's provenBy: a behaviour-only item needs no mark, but its test must exist by its title, and its mark must be drawn nowhere";
  // Listed: no mark is looked for.
  assert.deepEqual(missingMarks("public-links" as never, items, new Set(), {}, new Set(), [], new Set(["PUB-046", "PUB-048"])), []);
  assert.deepEqual(missingMarks("public-links" as never, items, new Set(), {}, new Set(), [], new Set(["PUB-046"])), ["PUB-048 → public-links.gateway#accept-order"]);
  // A test that is there, by its title, in a file that is there: it holds.
  assert.deepEqual(provenByProblems(items, { "PUB-046": { file: here, test: title } }, [new Set()]), []);
  // A title the file has no test for, a file that isn't there, an id that isn't the screen's.
  assert.deepEqual(
    provenByProblems(items, { "PUB-046": { file: here, test: "no test is called this" }, "PUB-048": { file: "src/lib/no-such.test.ts", test: title }, "PUB-999": { file: here, test: title } }, [new Set()]),
    [`PUB-046: ${here} has no test "no test is called this"`, "PUB-048: src/lib/no-such.test.ts doesn't exist", "PUB-999: no such parity item on this screen"],
  );
  // Words that are only in the file's text, not a test's title, aren't a test.
  assert.deepEqual(provenByProblems(items, { "PUB-046": { file: here, test: "no test is called this" } }, [new Set()], () => `const s = "no test is called this";`), [
    `PUB-046: ${here} has no test "no test is called this"`,
  ]);
  // A listed item whose mark is drawn, in any state: its mark proves it.
  assert.deepEqual(provenByProblems(items, { "PUB-046": { file: here, test: title } }, [new Set(), new Set(["public-links.gateway#trailing-slash"])]), [
    "PUB-046: public-links.gateway#trailing-slash is drawn, so its mark proves it: take it off provenBy",
  ]);
});

test("R1 reads a box's placeholder as drawn text: a quote of it is said inside the row's mark (DEC-013 \"Paste a key\", DEC-040 \"~/work/client\")", async () => {
  const { bindForTest } = await import("./settings-kit/testing.test.helper");
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const { renderToString } = await import("solid-js/web");
  const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const lists = await importSsr(new URL("../components/form/list-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const key = await bindForTest("decisions.jev-key", {});
  const keyOut = html(() => rows.TextRow({ field: key, copy: { placeholder: "Paste a key" } }));
  assert.deepEqual(unsaidWords(`The key box says "Paste a key".`, textsOfMark("decisions.jev-key", keyOut, [])), []);
  const folders = await bindForTest("decisions.exclusions", { stored: ["/srv/x"] });
  const foldersOut = html(() => lists.ListRow({ field: folders, copy: { placeholder: "~/work/client" } }));
  assert.deepEqual(unsaidWords(`Folders, one per line, "~/work/client".`, textsOfMark("decisions.exclusions", foldersOut, [])), []);
  // Item 95: a title attribute inside the marked element counts as drawn text too; other attributes (a screen reader
  // label) still don't.
  assert.deepEqual(unsaidWords(`"Paste a key"`, textsOfMark("x", `<div data-item="x"><input title="Paste a key"></div>`, [])), []);
  assert.deepEqual(unsaidWords(`"Paste a key"`, textsOfMark("x", `<div data-item="x"><input aria-label="Paste a key"></div>`, [])), ["Paste a key"]);
  // A placeholder outside the row's mark says nothing for it.
  assert.deepEqual(unsaidWords(`"Paste a key"`, textsOfMark("x", `<div data-item="x"></div><input placeholder="Paste a key">`, [])), ["Paste a key"]);
});

test("item 95: R1 counts title attributes inside the marked element, its own tag or a descendant, placeholders unescaped", () => {
  // On the marked element's own tag (Models' At once box, a chip and a ButtonRow's button).
  const own = `<div data-item="models.request-limits" title="How many &lt;provider&gt; requests may run at once on this device (1–999); empty for no limit"></div>`;
  assert.deepEqual(unsaidWords(`"How many <provider> requests may run at once on this device (1–999); empty for no limit"`, textsOfMark("models.request-limits", own, [])), []);
  // A quote's <provider> placeholder matches the provider's name written in the title.
  const named = `<div data-item="models.request-limits" title="How many z.ai requests may run at once"></div>`;
  assert.deepEqual(unsaidWords(`"How many <provider> requests may run at once"`, textsOfMark("models.request-limits", named, [])), []);
  // On a descendant inside the mark (a button's own title, a chip inside a row).
  const inside = `<div data-item="x"><button type="button" title="Check which Fireworks models this key can use now">Check Now</button></div>`;
  assert.deepEqual(unsaidWords(`"Check which Fireworks models this key can use now"`, textsOfMark("x", inside, [])), []);
  // Outside the mark: not the item's words.
  const outside = `<div data-item="x"></div><span title="Check which Fireworks models this key can use now">Check Now</span>`;
  assert.deepEqual(unsaidWords(`"Check which Fireworks models this key can use now"`, textsOfMark("x", outside, [])), ["Check which Fireworks models this key can use now"]);
});

test("R1 skips exactly Frame's own list (FRAME_DRAWS, src/lib/settings/frame-draws.ts), never a copy of it", () => {
  assert.deepEqual([...frameDrawnParts()].sort(), [...FRAME_DRAWS].sort(), "R1's frame parts aren't Frame's FRAME_DRAWS");
  for (const p of FRAME_DRAWS) assert.equal(notInPage(`frame:search#${p}`, "search", frameDrawnParts()), "the frame draws it", `frame:search#${p} is Frame's, yet R1 looks for it in the page`);
});

test("no part the kit's page draws is one the frame draws, so R1 never skips one", () => {
  const frame = frameDrawnParts();
  const kit = kitDrawnParts();
  for (const p of ["form", "intro", "loading", "load-error", "save-error"]) assert.ok(kit.has(p), `the kit marks frame:<screen>#${p}: ${[...kit].join(", ")}`);
  const skipped = [...new Set([...KIT_PAGE_PARTS, ...kit])].filter((p) => frame.has(p));
  assert.deepEqual(skipped, [], "kit-drawn frame: parts in the frame's list (R1 would skip them)");
  for (const p of KIT_PAGE_PARTS) assert.equal(notInPage(`frame:search#${p}`, "search", frame), null, `frame:search#${p} is looked for in the page`);
  for (const p of ["heading", "where", "way-in", "field-problems"]) assert.equal(notInPage(`frame:search#${p}`, "search", frame), "the frame draws it", `frame:search#${p} is the frame's`);
});

test("a parity item's quoted words match curly and straight quotes alike", () => {
  assert.equal(plainQuotes("“Couldn’t read it.” ‘ok’"), `"Couldn't read it." 'ok'`);
  assert.deepEqual(quotesOf("“Couldn't read the experimental settings.” “Nothing was changed.” — saves: n/a"), ["Couldn't read the experimental settings.", "Nothing was changed."]);
  assert.deepEqual(quotesOf(`Save failed: "Couldn't save the change." + reason — "not this"`), ["Couldn't save the change."]);
  // Curly in the inventory, straight on the page; and the other way round.
  assert.deepEqual(unsaidWords("“Couldn't read the search settings.”", ["Couldn't read the search settings. Nothing was changed."]), []);
  assert.deepEqual(unsaidWords(`"Couldn't read the search settings."`, ["Couldn’t read the search settings."]), []);
  assert.deepEqual(unsaidWords("“Couldn’t read the search settings.” “Try Again”", ["Couldn't read the search settings."]), ["Try Again"]);
  assert.deepEqual(unsaidWords("“Couldn’t read the search settings.” “Try Again”", [], ["Couldn’t read the search settings.", "Try Again"]), [], "an exemption matches whichever quotes it is written with");
});

test("a quote's <name> placeholder stands for any text within one marked element, and a leading \"… \" for the start of its sentence", () => {
  // Placeholders.
  assert.ok(saysQuote("<device> is using it.", ["atlas is using it."]));
  assert.ok(saysQuote("5h <n>% · weekly <n>%", ["5h 40% · weekly 12%"]));
  assert.ok(!saysQuote("<device> is using it.", [" is using it."]), "a placeholder stands for some text, not none");
  assert.ok(!saysQuote("<device> is using it.", ["atlas is borrowing it."]), "the words around a placeholder must match");
  // Never across two banners: each marked element is matched on its own.
  const banners = ["Couldn't save the change. Disk full.", "Your saved setting is unchanged."];
  assert.ok(!saysQuote("Couldn't save <what> Your saved setting is unchanged.", banners), "a placeholder spanned two banners");
  assert.ok(saysQuote("Couldn't save <what>.", banners));
  // A leading "… ": only the rest of the sentence is looked for, and it must be said as quoted.
  assert.ok(saysQuote("… Opens Settings → Memory.", ["Choose a model. Opens Settings → Memory."]));
  assert.ok(saysQuote("... Opens Settings → Memory.", ["It Opens Settings → Memory."]));
  assert.ok(!saysQuote("… Opens Settings → Memory.", ["Choose a model. Opens Settings → Models."]), "a tail that differs is unsaid");
  assert.ok(saysQuote("… · couldn't check it: <reason>.", ["gpt-5.2 · couldn’t check it: the server is offline."]), "a tail with a placeholder and a curly quote");
  assert.deepEqual(unsaidWords(`"… <a> and <b>" "… <a> and <n> others"`, ["atlas and vega"]), ["… <a> and <n> others"]);
});

test("a quote's {name} placeholder stands for any text, as a <name> one does", () => {
  assert.ok(saysQuote("Remove {title}? Its program stops.", ["Remove Browser? Its program stops."]));
  assert.ok(saysQuote("From {target} at {short commit}", ["From main at 1a2b3c4"]), "two placeholders, one with a space");
  assert.ok(!saysQuote("Remove {title}?", ["Remove ?"]), "a placeholder stands for some text, not none");
  assert.ok(!saysQuote("Remove {title}?", ["Delete Browser?"]), "the words around a placeholder must match");
  assert.ok(!saysQuote("Remove {title}? Its program stops.", ["Remove Browser?", "Its program stops."]), "never across two marked elements");
  assert.deepEqual(unsaidWords(`"Let {name} list files"`, ["Let Browser list files"]), []);
});

test("a quote's trailing \" …\" stands for the end of its sentence, like the leading one; a \"…\" on a word is the word's own", () => {
  assert.ok(saysQuote("Unavailable: …", ["Unavailable: Jev is off and there's no fallback."]));
  assert.ok(saysQuote("Unavailable: ...", ["Unavailable: no key."]));
  assert.ok(!saysQuote("Unavailable: …", ["Not available: no key."]), "a head that differs is unsaid");
  assert.ok(saysQuote("Asks <first>, then …", ["Asks Jev, then qwen3 (Ollama)."]), "with a placeholder");
  assert.ok(saysQuote("Checking…", ["Checking…"]));
  assert.ok(!saysQuote("Checking…", ["Checking"]), "an ellipsis written onto a word stays part of it");
});

test("a named state may draw busy only a button it has running; a row busy as if reading never", async () => {
  const { busyInState } = await import("./settings-kit/r1.test.helper");
  const running = new Set(["decisions.test"]);
  const busyButton = `<button type="button" class="button" data-item="decisions.test" disabled aria-busy="true">`;
  const drawn = `<div>${busyButton}Asking…</button></div>`;
  assert.deepEqual(busyInState(drawn, running), [], "the running button is allowed");
  assert.deepEqual(busyInState(drawn, new Set()), [busyButton], "a busy button the state doesn't have running");
  const readingRow = `<div class="row-text" data-item="decisions.jev-key" aria-busy="true">`;
  assert.deepEqual(busyInState(`${readingRow}<input /></div>${drawn}`, running), [readingRow], "a row busy as if reading");
  const rowOfButton = `<div class="field row-button" data-row="decisions.test" aria-busy="true">`;
  assert.deepEqual(busyInState(rowOfButton, running), [rowOfButton], "the button's row is busy only while the page reads");
});

test("a named state may draw busy a loading mark it declares (R1State.loading), and nothing else undeclared", async () => {
  const { busyInState, staleLoading } = await import("./settings-kit/r1.test.helper");
  // Extensions' Add: the reused FolderPicker's list, loading under extensions.add#folders.
  const folders = `<div class="folder-list" data-item="extensions.add#folders" aria-busy="true">`;
  const drawn = `<div>${folders}Loading…</div></div>`;
  assert.deepEqual(busyInState(drawn, new Set(), new Set(["extensions.add#folders"])), [], "a declared loading mark is allowed");
  assert.deepEqual(busyInState(drawn, new Set()), [folders], "an undeclared loading mark is refused");
  const other = `<div class="row-text" data-item="extensions.add#name" aria-busy="true">`;
  assert.deepEqual(busyInState(`${drawn}${other}</div>`, new Set(), new Set(["extensions.add#folders"])), [other], "another busy element stays refused");
  const unmarked = `<ul aria-busy="true">`;
  assert.deepEqual(busyInState(`${unmarked}</ul>`, new Set(), new Set(["extensions.add#folders"])), [unmarked], "a busy element with no mark is refused");
  // A declared mark the state draws not busy (or not at all) is stale.
  assert.deepEqual(staleLoading(drawn, ["extensions.add#folders"]), []);
  assert.deepEqual(staleLoading(`<div data-item="extensions.add#folders">x</div>`, ["extensions.add#folders"]), ["extensions.add#folders"]);
  assert.deepEqual(staleLoading("<div></div>", ["extensions.add#folders"]), ["extensions.add#folders"]);
});

test("R1: a form not read draws no problem: the kit's boxes, reading or after a failed read, are never red with their rule", async () => {
  const { unreadProblems } = await import("./settings-kit/r1.test.helper");
  const { bindForTest } = await import("./settings-kit/testing.test.helper");
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const { renderToString } = await import("solid-js/web");
  const rows = await importSsr(new URL("../components/form/rows.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const buttons = await importSsr(new URL("../components/form/button-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  // A number whose rule refuses an empty box, and a text whose rule needs a name: each box is empty while unread.
  const number = await bindForTest("organizations.messages-max", { loaded: false });
  const text = await bindForTest("mesh.host-name", { loaded: false });
  const failed = { disabled: () => "Couldn't read the settings." };
  const numberFailed = await bindForTest("organizations.messages-max", { loaded: false }, failed);
  const textFailed = await bindForTest("mesh.host-name", { loaded: false }, failed);
  for (const [name, out] of [
    ["a number reading", html(() => rows.NumberRow({ field: number }))],
    ["a text reading", html(() => rows.TextRow({ field: text }))],
    ["a number whose read failed", html(() => rows.NumberRow({ field: numberFailed }))],
    ["a text whose read failed", html(() => rows.TextRow({ field: textFailed }))],
  ] as const) {
    assert.match(out, /<input\b/, name);
    assert.deepEqual(unreadProblems(out), [], name);
  }
  // What it finds: a problem line, and a control marked invalid.
  const red = `<div><input id="a" aria-invalid="true"><span class="field-error" id="a-error">Message limit must be a whole number.</span></div>`;
  assert.deepEqual(unreadProblems(red), [`<span class="field-error" id="a-error">Message limit must be a whole number.</span>`, `<input id="a" aria-invalid="true">`]);
});

test("R1 makes a screen's forms with its own form options (R1Parts.options): one form's save locks the other, on the page too", async () => {
  const { loadR1Screen, formsOver, elementsOf } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_LOCKED, OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const component = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("alignment", { component, words: "OPTIONS_WORDS", options: "OPTIONS_FORM_OPTIONS" });
  assert.equal(typeof screen.options, "function", "the options export isn't loaded");
  await assert.rejects(() => loadR1Screen("alignment", { component, words: "OPTIONS_WORDS", options: "NO_SUCH_OPTIONS" }), /exports no form options "NO_SUCH_OPTIONS"/);

  const [file, review] = formsOver(OPTIONS_SPECS, { write: "hang" }, screen.options);
  for (const f of [file!, review!]) await f.load();
  const reviewField = review!.field("alignment.review" as never);
  assert.equal(reviewField.disabled(), null, "the Review form is open before the align file saves");
  file!.field("alignment.visuals" as never).pick(!file!.field("alignment.visuals" as never).value() as never);
  void file!.save();
  assert.equal(file!.saving(), true);
  assert.equal(reviewField.disabled(), OPTIONS_LOCKED, "the align file's save didn't lock the Review form through the screen's options");

  // PageView draws the locked form's row off, with the screen's words.
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "both", title: "Both forms", items: OPTIONS_SPECS.flatMap((s) => s.settings.map((row) => ({ row }))) }] };
  const out = renderToString((() => screen.PageView({ page: page as never, forms: [file!, review!], words: screen.words })) as never);
  const row = elementsOf(out, "alignment.review")[0] ?? "";
  assert.match(row, /<input\b[^>]*\sdisabled/, "the locked Review switch is drawn on");
  assert.ok(row.includes(OPTIONS_LOCKED), "the Review row doesn't say why its form is locked");
});

test("R1 while a form saves: its own controls and the page's save are off; every other form's stay on, unless the screen's options lock them", async () => {
  const { loadR1Screen, formsOver, controlsWhileEachSaves, savingControlProblems } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const component = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("alignment", { component, words: "OPTIONS_WORDS", options: "OPTIONS_FORM_OPTIONS" });
  const { renderToString } = await import("solid-js/web");
  const page = { screen: "alignment", sections: [{ id: "both", title: "Both forms", items: OPTIONS_SPECS.flatMap((s) => s.settings.map((row) => ({ row }))) }] };
  const draw = (forms: readonly import("../../shared/settings-kit").FormBinding<any>[]) =>
    renderToString((() => screen.PageView({ page: page as never, forms, words: screen.words })) as never).replace(/<!--[\s\S]*?-->/g, "");
  // Each form in flight in turn. With the screen's options, the Review form is locked while the align file saves, and
  // its controls follow the lock. Without them, nothing locks it, and its controls stay on.
  for (const options of [screen.options, undefined]) {
    const r = await controlsWhileEachSaves(() => formsOver(OPTIONS_SPECS, { write: "hang" }, options), draw);
    assert.equal(r.states, 2, "each staged form is put in flight once");
    assert.deepEqual(r.problems, [], options ? "with the screen's lock" : "with no lock");
  }
  // A page-level save button: off while a form saves, and only a save or discard button counts.
  const [file] = formsOver(OPTIONS_SPECS, { write: "hang" });
  const on = `<button type="button" class="button">Save Changes</button>`;
  assert.deepEqual(savingControlProblems(`<div>${on}</div>`, [file!], file!), [`the page's Save Changes is on while Align file saves: <button type="button" class="button">`]);
  assert.deepEqual(savingControlProblems(`<div><button type="button" class="button" disabled>Save Changes</button></div>`, [file!], file!), []);
  assert.deepEqual(savingControlProblems(`<div><button type="button" class="button">Open Log</button></div>`, [file!], file!), [], "a view's own button is its screen's to check");
  // Item 99's growth: controls inside a ButtonRow (.row-button, data-row) belong to no form, even inside an ancestor
  // marked row (an editor's region): they are left out of the row's saving range, so an action button stays on while
  // its form saves. A plain control inside the same row is still judged by the row's form.
  const inRow = (inner: string) => `<div class="settings-page"><fieldset class="field editor" data-item="alignment.eagerness">${inner}</fieldset></div>`;
  const buttonRow = `<div class="field row-button" data-row="general.check-now"><div class="cluster"><button type="button" class="button" data-item="general.check-now">Check Now</button></div><div class="confirm"><button type="button" class="button">Check Now</button><button type="button" class="button button-ghost">Cancel</button></div></div>`;
  assert.deepEqual(savingControlProblems(inRow(buttonRow), [file!], file!), [], "a ButtonRow's controls (and its confirm's) belong to no form");
  assert.deepEqual(savingControlProblems(inRow(`<button type="button" class="button">Raw</button>`), [file!], file!), ['alignment.eagerness (Align file) is on while its own form saves: <button type="button" class="button">'], "a plain control inside the same row is still the form's");
});

/**
 * The page in each state R1 reads banners in, drawn by `screen`'s PageView over forms of these specs with these words,
 * and R1's answer about them, reading each form's sentences through the screen's own export (`R1Screen.sentencesOf`).
 */
async function bannerCheck(
  screen: import("./settings-kit/r1.test.helper").R1Screen,
  specs: readonly import("../../shared/settings-kit").FormSpec<any>[],
  pageWords: import("./settings-kit/r1.test.helper").R1PageWords,
  extra: (out: string) => string = (out) => out,
): Promise<string[]> {
  const { formsOver, bannerProblems } = await import("./settings-kit/r1.test.helper");
  const { renderToString } = await import("solid-js/web");
  const s = specs[0]!.screen;
  const page = { screen: s, sections: [{ id: "all", title: "All", items: specs.flatMap((sp) => sp.settings.map((row) => ({ row }))) }] };
  const draw = (forms: readonly import("../../shared/settings-kit").FormBinding<any>[]) =>
    extra(renderToString((() => screen.PageView({ page: page as never, forms, words: pageWords })) as never));
  /** Forms in `mode`, read, the i-th one edited and saved; its state drawn. */
  const state = async (mode: Parameters<typeof formsOver>[1], i: number | null) => {
    const forms = formsOver(specs, mode);
    for (const f of forms) await f.load();
    const form = forms[i ?? 0]!;
    if (i !== null) {
      // Its switch: the fixtures' forms each hold one.
      const id = (form.spec.settings as readonly string[]).find((x) => form.field(x as never).decl.kind === "switch") as never;
      form.field(id).pick(!form.field(id).value() as never);
      await form.save();
    }
    return { out: draw(forms), sentences: screen.sentencesOf(form), immediate: form.saves === "immediate", forms };
  };
  const read = await state({ read: "fail" }, null);
  const pageTitle = specs.length > 1 ? (pageWords as { readFailedPage?: string }).readFailedPage : undefined;
  return bannerProblems(s, {
    ready: (await state({}, null)).out,
    readFailed: { out: read.out, sentences: read.forms.map(screen.sentencesOf), ...(pageTitle !== undefined ? { pageTitle } : {}) },
    saveFailed: await Promise.all(specs.map((_, i) => state({ write: "fail" }, i))),
    partials: [await state({ write: "partial" }, 0)],
    savedWithNotes: await state({ write: "notes" }, 0),
  });
}

test("R1 reads every banner sentence as the screen says it (formWordsOf): its own words pass, the kit's default where it set its own fails", async () => {
  const { loadR1Screen } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS, OWN_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "OWN_WORDS" });
  assert.deepEqual(screen.sentencesOf({} as never), { ...OWN_WORDS, savedWithNotes: "Saved, with notes.", savePartial: "Your other changes were saved." }, "R1's sentences are the screen's own, with the kit's partial-save sentence always filled in");
  const specs = [OPTIONS_SPECS[1]!];
  assert.deepEqual(await bannerCheck(screen, specs, OWN_WORDS), [], "the screen's own words, drawn");
  assert.deepEqual(
    await bannerCheck(screen, specs, { readFailed: OWN_WORDS.readFailed }),
    [
      `the read-failed banner doesn't say "${OWN_WORDS.readUnchanged}"`,
      `the save-failed banner doesn't say "${OWN_WORDS.saveFailed}"`,
      `a save that landed nothing doesn't say "${OWN_WORDS.saveUnchanged}"`,
      `the partial save shows no banner saying "${OWN_WORDS.saveFailed}"`,
    ],
    "a page showing the kit's defaults where the screen set its own",
  );
});

test("item 184 (q14): R1 requires the kit's partial-save sentence on every partial save, and no screen can set or drop it", async () => {
  const { loadR1Screen, bannerProblems } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS, OWN_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "PARTIAL_WORDS" });
  const specs = [OPTIONS_SPECS[1]!];
  assert.equal(screen.sentencesOf({} as never).savePartial, "Your other changes were saved.", "R1's sentences always carry the kit's q14 sentence");
  assert.deepEqual(await bannerCheck(screen, specs, OWN_WORDS), [], "a partial save says the kit's sentence after the reason");
  const sentence = screen.sentencesOf({} as never).savePartial;
  const stripped = (out: string) => out.split(sentence).join("");
  assert.deepEqual(await bannerCheck(screen, specs, OWN_WORDS, stripped), [`the partial save doesn't say "${sentence}"`], "a partial save that drops the kit's sentence is red");
  // A legacy per-form savePartial in the screen's words is ignored: the kit's sentence is still what the banner says.
  const legacy = { ...OWN_WORDS, savePartial: "Your review changes were saved." };
  assert.deepEqual(await bannerCheck(screen, specs, legacy as never), [], "a screen's old savePartial words do not change the partial banner");
  assert.deepEqual(await bannerCheck(screen, specs, legacy as never, stripped), [`the partial save doesn't say "${sentence}"`], "dropping the kit's sentence is red even with legacy savePartial words");
  // A save that landed nothing says no partial-save sentence: red if its banner carries it.
  const sentences = { ...OWN_WORDS, savedWithNotes: "Saved, with notes.", savePartial: sentence };
  const empty = "<div></div>";
  const base = {
    ready: empty,
    readFailed: { out: empty, sentences: [] },
    partials: [{ out: `<div data-item="frame:alignment#save-error">${sentences.saveFailed} one part. ${sentences.savePartial}</div>`, sentences, immediate: false }],
    savedWithNotes: { out: empty, sentences, immediate: false },
  };
  const failedSays = bannerProblems("alignment", {
    ...base,
    saveFailed: [{ out: `<div data-item="frame:alignment#save-error">${sentences.saveFailed} boom. ${sentences.savePartial}</div>`, sentences, immediate: false }],
  });
  assert.ok(failedSays.some((p) => p.includes(`a save that landed nothing says "${sentences.savePartial}"`)), `a failed save saying the partial sentence is red: ${failedSays.join(" | ")}`);
});

test("R1 reads each form's banners against that form's own words (PageWords per form): two forms, two save-failed titles", async () => {
  const { loadR1Screen } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS, PER_FORM_WORDS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("alignment", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "PER_FORM_WORDS" });
  assert.deepEqual(await bannerCheck(screen, OPTIONS_SPECS, PER_FORM_WORDS), [], "each form's banner says its own words");
  // A page saying the first form's words for both: the Review form's banners say another form's words.
  const one = PER_FORM_WORDS({ label: "Align file" } as never);
  assert.deepEqual(await bannerCheck(screen, OPTIONS_SPECS, one), [
    `the read-failed banner doesn't say "Couldn't read the review setting."`,
    `the save-failed banner doesn't say "Couldn't save the review setting."`,
    `a save that landed nothing doesn't say "Your review setting is unchanged."`,
  ]);
});

test("R1 on an immediate form: its failed change on its row (<id>#failed) passes; a page banner saying it again fails", async () => {
  const { loadR1Screen } = await import("./settings-kit/r1.test.helper");
  const { IMMEDIATE_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const screen = await loadR1Screen("general", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "OWN_WORDS" });
  assert.deepEqual(await bannerCheck(screen, IMMEDIATE_SPECS, screen.words), [], "said on the row only");
  // The same page, also drawing a page banner wherever a row says #failed.
  const twice = (out: string) =>
    out.includes("general.summary-line#failed") ? `${out}<div data-item="frame:general#save-error"><p>Couldn't save the change. r1: the write failed.</p></div>` : out;
  assert.deepEqual(await bannerCheck(screen, IMMEDIATE_SPECS, screen.words, twice), [
    "an immediate form's failed save is said again in a page banner",
    "an immediate form's partial save is said again in a page banner",
  ]);
});

test("a screen's named states (R1Parts.states): an item only a state draws is found there, and its quotes are read across every state that draws it", () => {
  const items: [string, ParityItem][] = [
    ["SRC-020", item("search.local-service#off", '"Off" and "Turn it on to search this computer."')],
    ["SRC-021", item("search.local-service#running", '"Running"')],
  ];
  const read = '<div data-item="frame:search#form"></div>';
  const off = '<div data-item="search.local-service#off">Off</div>';
  const offHint = '<div data-item="search.local-service#off">Turn it on to search this computer.</div>';
  const running = '<span data-item="search.local-service#running">Running</span>';
  // Found only in the named states' marks: missing without them, found with them.
  assert.deepEqual(missingMarks("search", items, marksOf(read), {}, new Set()), ["SRC-020 → search.local-service#off", "SRC-021 → search.local-service#running"]);
  assert.deepEqual(missingMarks("search", items, marksOf(read), {}, new Set(), [marksOf(off), marksOf(running)]), []);
  // Quotes: the union of every state drawing the mark. One word in each of two states passes; a word in none is red.
  const to = "search.local-service#off";
  assert.deepEqual(unsaidWords(items[0]![1].text!, textsOfMark(to, read, [off, offHint])), []);
  assert.deepEqual(unsaidWords(items[0]![1].text!, textsOfMark(to, read, [off])), ["Turn it on to search this computer."], "a word in no state is unsaid");
  assert.deepEqual(unsaidWords(items[0]![1].text!, textsOfMark(to, read, [])), ["Off", "Turn it on to search this computer."]);
  // A state's `shows`: each must be a parity target of the screen, and drawn in that state.
  const targets = new Set(items.map(([, it]) => it.to!));
  assert.deepEqual(stateProblems("search.local-service#off", { shows: [to] }, targets, marksOf(off)), []);
  assert.deepEqual(stateProblems("off", { shows: [to] }, targets, marksOf(running)), ["off: search.local-service#off isn't drawn in this state"]);
  assert.deepEqual(stateProblems("off", { shows: ["search.local-servce#off"] }, targets, marksOf(off)), ["off: search.local-servce#off is no parity target of the screen"]);
});

test("R1 loads a screen's named states (R1Parts.states) and draws each one its own enter() put in place", async () => {
  const { loadR1Screen, drawNamedStates, elementsOf } = await import("./settings-kit/r1.test.helper");
  const { STATE_SPECS } = await import("./settings-kit/r1-states.test.helper");
  const component = new URL("./settings-kit/r1-states.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("alignment", { component, words: "STATE_WORDS", states: "STATE_STATES" });
  assert.deepEqual(Object.keys(screen.states ?? {}), ["alignment.review#on", "alignment.review#off"], "the states export isn't loaded");
  await assert.rejects(() => loadR1Screen("alignment", { component, words: "STATE_WORDS", states: "NO_SUCH_STATES" }), /exports no states "NO_SUCH_STATES"/);

  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const page = { screen: "alignment", sections: [{ id: "review", title: "Review", items: [{ row: "alignment.review" }] }] };
  const named = await drawNamedStates(screen, page as never, STATE_SPECS, html);
  assert.deepEqual(named.map((n) => n.name), ["alignment.review#on", "alignment.review#off"]);
  const checked = (out: string) => /<input\b[^>]*\schecked/.test(elementsOf(out, "alignment.review")[0] ?? "");
  assert.deepEqual(named.map((n) => checked(n.out)), [true, false], "a state isn't drawn as its own enter() put it");
  for (const n of named) assert.deepEqual(stateProblems(n.name, screen.states![n.name]!, new Set(["alignment.review"]), n.marks), [], `${n.name} doesn't draw what it shows`);
});

test("item 80: an editor declares the actions it draws and a view the facts; a missing or undeclared mark is red both ways", async () => {
  const { declaredDrawnProblems } = await import("./settings-kit/r1.test.helper");
  const editor = (actions?: string[]) => [{ editor: "e", settings: ["general.summary-line"], ...(actions ? { actions } : {}) }] as never;
  const drawnEditor = '<div class="editor-host" data-editor="e"><div data-item="general.summary-line"><button data-item="general.check-now">Check Now</button></div></div>';
  assert.deepEqual(declaredDrawnProblems("general", editor(["general.check-now"]), [drawnEditor]), [], "declared and drawn passes");
  assert.deepEqual(declaredDrawnProblems("general", editor(), [drawnEditor]), ["editor e: draws action general.check-now, which it doesn't declare (actions)"], "an action drawn inside an editor is declared");
  assert.deepEqual(declaredDrawnProblems("general", editor(["general.check-now"]), ["<p>nothing</p>"]), ["editor e: declares action general.check-now, whose mark isn't drawn inside it in any state"], "a declared action is drawn");
  // Item 99: an editor declares the facts it draws, checked both ways; an empty editor (or view) declaring one is red.
  const editorFact = (facts?: string[]) => [{ editor: "e", settings: ["general.summary-line"], ...(facts ? { facts } : {}) }] as never;
  const drawnFact = '<div class="editor-host" data-editor="e"><div data-item="general.summary-line"><span data-item="general.version">v0.42</span></div></div>';
  assert.deepEqual(declaredDrawnProblems("general", editorFact(["general.version"]), [drawnFact]), [], "declared and drawn passes");
  assert.deepEqual(declaredDrawnProblems("general", editorFact(), [drawnFact]), ["editor e: draws fact general.version, which it doesn't declare (facts)"], "a fact drawn inside an editor is declared");
  assert.deepEqual(declaredDrawnProblems("general", editorFact(["general.version"]), ["<p>nothing</p>"]), ["editor e: declares fact general.version, whose mark isn't drawn inside it in any state"], "a declared fact is drawn");
  assert.deepEqual(declaredDrawnProblems("general", editorFact(["general.version"]), [drawnFact, drawnFact]), [], "one state drawing it is enough");
  // Item 99's growth: R1 checks the editor's actions and facts against the Editor host's marker element (its drawn
  // region), not the union of its settings' marks: a mark inside the region but outside the settings' marks counts.
  const region = (inner: string) => `<div class="editor-host" data-editor="e">${inner}</div>`;
  const actionOutside = region('<div data-item="general.summary-line"></div><button data-item="general.check-now">Check Now</button>');
  assert.deepEqual(declaredDrawnProblems("general", editor(["general.check-now"]), [actionOutside]), [], "an action drawn in the editor's region but outside its settings' marks is drawn by the editor");
  assert.deepEqual(declaredDrawnProblems("general", editor(), [actionOutside]), ["editor e: draws action general.check-now, which it doesn't declare (actions)"], "an undeclared action drawn anywhere in the editor's region is red");
  const factOutside = region('<div data-item="general.summary-line"></div><span data-item="general.version">v0.42</span>');
  assert.deepEqual(declaredDrawnProblems("general", editorFact(["general.version"]), [factOutside]), [], "a fact drawn in the editor's region but outside its settings' marks is drawn by the editor");
  assert.deepEqual(declaredDrawnProblems("general", editorFact(), [factOutside]), ["editor e: draws fact general.version, which it doesn't declare (facts)"], "an undeclared fact drawn anywhere in the editor's region is red");
  // A mark outside the editor's marker element is not the editor's drawing.
  const outsideRegion = '<div data-item="general.summary-line"><button data-item="general.check-now">Check Now</button></div>';
  assert.deepEqual(declaredDrawnProblems("general", editor(["general.check-now"]), [region("<p>nothing</p>") + outsideRegion]), ["editor e: declares action general.check-now, whose mark isn't drawn inside it in any state"]);
  // An empty view declaring a fact (no parts elements to draw it in) is red.
  assert.deepEqual(declaredDrawnProblems("general", [{ view: "v", parts: [], facts: ["general.version"] }] as never, ["<p>nothing</p>"]), ['view v: declares fact general.version, whose mark isn\'t drawn inside it in any state'], "an empty view can't declare a fact it doesn't draw");
  const view = (facts?: string[]) => [{ view: "v", parts: ["general.summary-line"], ...(facts ? { facts } : {}) }] as never;
  const drawnView = '<div data-item="general.summary-line"><span data-item="general.version">v0.42</span></div>';
  assert.deepEqual(declaredDrawnProblems("general", view(["general.version"]), [drawnView]), [], "declared and drawn passes");
  assert.deepEqual(declaredDrawnProblems("general", view(), [drawnView]), ["view v: draws fact general.version, which it doesn't declare (facts)"], "a fact drawn inside a view is declared");
  assert.deepEqual(declaredDrawnProblems("general", view(["general.version"]), ["<p>nothing</p>"]), ["view v: declares fact general.version, whose mark isn't drawn inside it in any state"], "a declared fact is drawn");
  assert.deepEqual(declaredDrawnProblems("general", view(["general.version"]), [drawnView, drawnView]), [], "one state drawing it is enough");
  // Item 80's addition: a view declares the actions it draws (Summaries' shorten titles).
  const drawnAction = (actions?: string[]) => [{ view: "v", parts: ["general.summary-line"], ...(actions ? { actions } : {}) }] as never;
  const viewWithAction = '<div data-item="general.summary-line"><button data-item="general.check-now">Check Now</button></div>';
  assert.deepEqual(declaredDrawnProblems("general", drawnAction(["general.check-now"]), [viewWithAction]), [], "declared and drawn passes");
  assert.deepEqual(declaredDrawnProblems("general", drawnAction(), [viewWithAction]), ["view v: draws action general.check-now, which it doesn't declare (actions)"], "an action drawn inside a view is declared");
  assert.deepEqual(declaredDrawnProblems("general", drawnAction(["general.check-now"]), ["<p>nothing</p>"]), ["view v: declares action general.check-now, whose mark isn't drawn inside it in any state"], "a declared action is drawn");
  assert.deepEqual(declaredDrawnProblems("general", drawnAction(["general.check-now"]), [viewWithAction, viewWithAction]), [], "one state drawing it is enough");
  assert.deepEqual(
    declaredDrawnProblems("general", [{ view: "v", parts: ["general.summary-line"] }] as never, [drawnView + viewWithAction.replace("</div>", '<span data-item="general.version">v</span></div>')]),
    ["view v: draws fact general.version, which it doesn't declare (facts)", "view v: draws action general.check-now, which it doesn't declare (actions)"],
    "a view's facts and actions are each checked both ways",
  );
});

test("item 59: R1 requires a titled section's live suffix inside its heading mark after the title (a quote of Sources · 4 matches)", async () => {
  const { suffixProblems, textsOfMark, unsaidWords } = await import("./settings-kit/r1.test.helper");
  const page = { screen: "search", sections: [{ id: "sources", title: "Sources", suffix: "sources-count", items: [] }] } as never;
  const good = '<h3 data-item="frame:search#section-sources">Sources · 4</h3>';
  assert.deepEqual(suffixProblems(page, good, () => " · 4"), [], "the heading carries the title and its suffix");
  assert.deepEqual(suffixProblems(page, '<h3 data-item="frame:search#section-sources">Sources</h3>', () => " · 4"), ['sources: its heading doesn\'t carry its suffix "· 4"'], "a suffix drawn outside the heading mark is red");
  assert.deepEqual(suffixProblems(page, good, () => null), ["sources: names the view sources-count, which the screen doesn't draw"], "a suffix naming no view the screen draws is red");
  assert.deepEqual(suffixProblems(page, "<p>nothing</p>", () => " · 4"), ["sources: its heading (frame:search#section-sources) isn't drawn"], "a missing heading is red");
  assert.deepEqual(unsaidWords('"Sources · 4"', textsOfMark("frame:search#section-sources", good, [])), [], "a quote of Sources · 4 matches inside the heading mark");
});

test("item 85: R1 requires ONE load-error banner for the page, titled by readFailedPage when a page has several forms", async () => {
  const { bannerProblems, R1_NOTES } = await import("./settings-kit/r1.test.helper");
  const empty = "<div></div>";
  const sentences = [{ readFailed: "Couldn't read A.", readUnchanged: "Nothing was changed.", saveFailed: "Couldn't save the change.", saveUnchanged: "Your saved setting is unchanged.", savedWithNotes: "Saved, with notes.", savePartial: "Your other changes were saved." }];
  const pageTitle = "Couldn't load the alignment settings.";
  const bannerHtml = (title: string, body: string) => `<div data-item="frame:alignment#load-error"><p>${title}</p><p>${body}</p><button>Try Again</button></div>`;
  const renders = (readOut: string, pageTitle?: string) => ({
    ready: empty,
    readFailed: { out: readOut, sentences, ...(pageTitle !== undefined ? { pageTitle } : {}) },
    saveFailed: [],
    partials: [{ out: `<div data-item="frame:alignment#save-error">${sentences[0]!.saveFailed} one part. ${sentences[0]!.savePartial}</div>`, sentences: sentences[0]!, immediate: false }],
    savedWithNotes: { out: `<div data-item="frame:alignment#save-notes">${sentences[0]!.savedWithNotes} ${R1_NOTES.join(" ")}</div>`, sentences: sentences[0]!, immediate: false },
  });
  assert.deepEqual(bannerProblems("alignment", renders(bannerHtml(pageTitle, "boom. Nothing was changed."), pageTitle)), [], "one banner saying the page's title passes");
  const two = bannerProblems("alignment", renders(bannerHtml(pageTitle, "boom. Nothing was changed.") + bannerHtml(pageTitle, "second. Nothing was changed."), pageTitle));
  assert.ok(two.some((p) => /the read-failed state draws 2 load-error banners, not one/.test(p)), `two banners are red: ${two.join(" | ")}`);
  const wrongTitle = bannerProblems("alignment", renders(bannerHtml("Couldn't read A.", "boom. Nothing was changed."), pageTitle));
  assert.ok(wrongTitle.some((p) => p.includes(`the read-failed banner doesn't say "${pageTitle}"`)), `a missing readFailedPage title is red: ${wrongTitle.join(" | ")}`);
});

test("item 81: R1 gathers every failure of a run: two independent faults are both reported, and each alone is red", async () => {
  const { r1Failures } = await import("./settings-kit/r1.test.helper");
  const unquoted = { "ALN-014": { default: "the stored value of Technical, never shown" } };
  const parts = {
    component: new URL("../components/AlignmentSettings.tsx", import.meta.url),
    words: "ALIGNMENT_WORDS",
    views: "ALIGNMENT_VIEWS",
    rowDrawers: "ALIGNMENT_ROW_DRAWERS",
    unquoted,
  };
  const staleUnquoted = { unquoted: { ...unquoted, "ALN-001": { "not one of its quoted words": "why" } } };
  const bogusProven = { provenBy: { "ALN-999": { file: "src/lib/settings-kit-r1-rules.test.ts", test: "no such test" } } };
  const quote = await r1Failures("alignment", { ...parts, ...staleUnquoted });
  assert.equal(quote.length, 1, `one fault, one failure: ${quote.join(" | ")}`);
  assert.match(quote[0]!, /unquoted entries that exempt nothing: ALN-001: "not one of its quoted words" isn't one of its quoted words/);
  const proven = await r1Failures("alignment", { ...parts, ...bogusProven });
  assert.equal(proven.length, 1, `the other fault alone is red too: ${proven.join(" | ")}`);
  assert.match(proven[0]!, /provenBy entries that don't hold: ALN-999: no such parity item on this screen/);
  const both = await r1Failures("alignment", { ...parts, ...staleUnquoted, ...bogusProven });
  assert.equal(both.length, 2, `both faults are reported together: ${both.join(" | ")}`);
  assert.ok(both.some((f) => /unquoted entries that exempt nothing/.test(f)), "the quote failure is reported");
  assert.ok(both.some((f) => /provenBy entries that don't hold/.test(f)), "the provenBy failure is reported");
  // A broken fixture whose connected view draws nothing: its missing mark and the quote lost with it are reported
  // too, and a mark fault plus an independent quote fault are both red in the same run.
  const broken = { component: new URL("./settings-kit/r1-faults.test.helper.tsx", import.meta.url), words: "FAULT_WORDS", views: "FAULT_VIEWS", rowDrawers: "FAULT_ROW_DRAWERS" };
  const missing = await r1Failures("alignment", { ...broken, unquoted });
  assert.ok(missing.some((f) => /parity items missing their data-item mark: ALN-006 → alignment\.eagerness#profiles/.test(f)), `the missing mark is reported: ${missing.join(" | ")}`);
  assert.ok(missing.some((f) => /parity items whose quoted words aren't inside their marked element: ALN-006/.test(f)), `the quote lost with it is reported: ${missing.join(" | ")}`);
  const two = await r1Failures("alignment", { ...broken, ...staleUnquoted });
  assert.ok(two.some((f) => /parity items missing their data-item mark: ALN-006/.test(f)), "the mark fault is reported");
  assert.ok(two.some((f) => /unquoted entries that exempt nothing: ALN-001/.test(f)), "the quote fault is reported");
});

test("R1 reads the app's one live region in the state that announces: an announced quote is said in that state only (item 44)", async () => {
  const { loadR1Screen, drawNamedStates } = await import("./settings-kit/r1.test.helper");
  const { announcement } = await import("./ui-state");
  const { STATE_SPECS } = await import("./settings-kit/r1-states.test.helper");
  const component = new URL("./settings-kit/r1-states.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("alignment", { component, words: "STATE_WORDS", states: "STATE_ANNOUNCE" });
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const page = { screen: "alignment", sections: [{ id: "review", title: "Review", items: [{ row: "alignment.review" }] }] };
  const named = await drawNamedStates(screen, page as never, STATE_SPECS, html);
  assert.deepEqual(named.map((n) => n.spoken), ["Review is on.", ""], "the live region's words, read in the announcing state and cleared after");
  assert.equal(announcement(), "", "the announcement never leaks past its state");
  // The quote is said in the state that announces, and unsaid in the quiet state that draws the same mark.
  const text = '"Review is on."';
  const to = "alignment.review";
  const said = (n: typeof named[number]) => textsOfMark(to, named[0]!.out, [n.out], [n.spoken]);
  assert.deepEqual(unsaidWords(text, said(named[0]!)), [], "an announcement counts as drawn text");
  assert.deepEqual(unsaidWords(text, said(named[1]!)), ["Review is on."], "a quiet state says none of it");
  assert.deepEqual(unsaidWords(text, textsOfMark(to, named[0]!.out, [named[0]!.out])), ["Review is on."], "a quote nowhere drawn is unsaid");
});

test("R1's named states: the buttons a state has running are the ones it may draw busy", async () => {
  const { loadR1Screen, drawNamedStates, busyInState } = await import("./settings-kit/r1.test.helper");
  const { STATE_SPECS } = await import("./settings-kit/r1-states.test.helper");
  const component = new URL("./settings-kit/r1-states.test.helper.tsx", import.meta.url);
  const screen = await loadR1Screen("alignment", { component, words: "STATE_WORDS", states: "STATE_RUNNING", rowDrawers: "STATE_ROW_DRAWERS" });
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const page = { screen: "alignment", sections: [{ id: "reset", items: [{ row: "alignment.review" }, { button: "alignment.reset" }] }] };
  const [n] = await drawNamedStates(screen, page as never, STATE_SPECS, html);
  assert.deepEqual([...n!.running], ["alignment.reset"], "the state's running button isn't known");
  assert.match(n!.out, /<div class="field row-button" data-row="alignment\.reset" data-item="alignment\.reset"[^>]*>[\s\S]*?<button[^>]*aria-busy="true"/);
  assert.deepEqual(busyInState(n!.out, n!.running), [], "the running button refused");
  assert.equal(busyInState(n!.out, new Set()).length, 1);
});

/** A screen of composites only (r1-composite.test.helper.tsx), each drawn by one of its editors; R1's renders of it. */
async function compositeScreen(screenId: "public-links" | "extensions", editor: string) {
  const r1 = await import("./settings-kit/r1.test.helper");
  const fx = await import("./settings-kit/r1-composite-specs.test.helper");
  const screen = await r1.loadR1Screen(screenId, { component: new URL("./settings-kit/r1-composite.test.helper.tsx", import.meta.url), words: "COMPOSITE_WORDS", editors: "COMPOSITE_EDITORS", states: "COMPOSITE_STATES" });
  const specs = screenId === "public-links" ? fx.GATEWAY_SPECS : fx.TRUST_SPECS;
  const { renderToString } = await import("solid-js/web");
  const page = { screen: screenId, sections: [{ id: "all", title: "All", items: [{ editor, settings: specs[0]!.settings }] }] };
  const draw = (forms: readonly import("../../shared/settings-kit").FormBinding<any>[]) =>
    renderToString((() => screen.PageView({ page: page as never, forms, words: screen.words, editors: screen.editors })) as never)
      .replace(/ data-hk="[^"]*"/g, "")
      .replace(/<!--[\s\S]*?-->/g, "");
  // The gateway fixture holds only the composite, whose visibleWhen names public-links.route (another form): outside.
  const forms = ((s, mode, options) => r1.formsOver(s, mode, options ?? (() => ({ outside: () => "self" })))) as typeof r1.formsOver;
  return { r1: { ...r1, formsOver: forms }, fx, screen, specs, draw, page, html: (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "") };
}

type Forms = readonly import("../../shared/settings-kit").FormBinding<any>[];

/**
 * The other way an editor may draw a composite: its root alone (`data-item="<id>"`) says it all, busy while reading,
 * and its controls carry no part mark. Made from the fixture's render: the part marks taken off (a part's failure line
 * becomes the root's `<id>#failed`), the root busy until read.
 */
const rootOnly = (id: string) => (out: string, forms: Forms) =>
  out
    .replace(new RegExp(`data-item="${id.replace(/\./g, "\\.")}#[a-zA-Z]+#failed"`, "g"), `data-item="${id}#failed"`)
    .replace(new RegExp(` data-item="${id.replace(/\./g, "\\.")}#(?!problems"|failed")[a-zA-Z]+"`, "g"), "")
    .replace(`data-item="${id}"`, forms[0]!.loaded() ? `data-item="${id}"` : `data-item="${id}" aria-busy="true"`);

const asDrawn = (out: string) => out;

test("R1 drives a composite through the parts its editor binds: a valid edit of a part, its rows busy while reading, Changed and named by the part", async () => {
  const { r1, fx, specs, draw } = await compositeScreen("public-links", "gateway-rows");
  for (const [variant, as] of [["part rows", asDrawn], ["root only", rootOnly(fx.GW)]] as const) {
    const show = (forms: Forms) => as(draw(forms), forms);
    // Reading: the parts are bound as the editor draws, and the composite is busy (each part row, or its root).
    const reading = r1.formsOver(specs);
    const readingOut = show(reading);
    assert.deepEqual(r1.partsOf(reading[0]!, fx.GW).map((p) => p.decl.id), [`${fx.GW}#publicUrl`, `${fx.GW}#port`], `${variant}: the editor's parts aren't recorded`);
    assert.ok(r1.drawnRows(readingOut, reading).length > 0, `${variant}: no row of the composite drawn while reading`);
    assert.deepEqual(r1.readingRowProblems(readingOut, reading), [], `${variant}: reading`);
    // Read: nothing busy; an edit of a part is a valid edit of the form, and its row (or the root) says Changed.
    const forms = r1.formsOver(specs);
    for (const f of forms) await f.load();
    assert.deepEqual(r1.stillBusyRows(show(forms), forms), [], `${variant}: read`);
    assert.equal(r1.makeDirty(forms), `${fx.GW}#publicUrl`, `${variant}: the edit isn't the first part's`);
    assert.ok(forms[0]!.dirty() && forms[0]!.problem() === null);
    assert.deepEqual(r1.changedRowProblems(show(forms), forms), { checked: 1, problems: [] }, `${variant}: changed`);
    assert.deepEqual(r1.rowNameProblems(show(forms), forms), [], `${variant}: a part row is named by its part's label`);
  }
});

test("R1 over composites: a part row without Changed after its edit, and one still busy after the read, are red", async () => {
  const { r1, fx, specs, draw } = await compositeScreen("public-links", "gateway-rows");
  const forms = r1.formsOver(specs);
  for (const f of forms) await f.load();
  draw(forms);
  r1.makeDirty(forms);
  const out = draw(forms);
  const url = `${fx.GW}#publicUrl`;
  // The part row's Changed taken off; then the root's, when the root alone says it.
  const noChanged = (html: string) => html.replace(/<span class="chip row-changed"[\s\S]*?<\/span>\s*<span class="visually-hidden"[^>]*>\s*Changed\s*<\/span>/g, "");
  assert.notEqual(noChanged(out), out);
  assert.deepEqual(r1.changedRowProblems(noChanged(out), forms).problems, [`the changed row ${url} draws no Changed word`]);
  assert.deepEqual(r1.changedRowProblems(noChanged(rootOnly(fx.GW)(out, forms)), forms).problems, [`the changed row ${fx.GW} draws no Changed word`]);
  // The port's row left busy once read.
  const port = `${fx.GW}#port`;
  assert.deepEqual(r1.stillBusyRows(out.replace(`data-item="${port}"`, `data-item="${port}" aria-busy="true"`), forms), [port]);
  // While reading, a part row that isn't busy (and no busy root) is red; a busy root covers its parts; a root alone must be busy.
  const reading = r1.formsOver(specs);
  const readingOut = draw(reading);
  const portRow = r1.elementsOf(readingOut, port)[0]!;
  const notBusy = readingOut.replace(portRow, portRow.replace(/^(<[^>]*?)\saria-busy="true"/, "$1"));
  assert.deepEqual(r1.readingRowProblems(notBusy, reading), [port]);
  assert.deepEqual(r1.readingRowProblems(notBusy.replace(`data-item="${fx.GW}"`, `data-item="${fx.GW}" aria-busy="true"`), reading), []);
  assert.deepEqual(r1.readingRowProblems(rootOnly(fx.GW)(readingOut, reading).replace(`data-item="${fx.GW}" aria-busy="true"`, `data-item="${fx.GW}"`), reading), [fx.GW]);
});

test("R1 over composites: a form's check across a composite's parts is said under <id>#problems; a page saying it nowhere is red", async () => {
  const { r1, fx, specs, draw } = await compositeScreen("public-links", "gateway-rows");
  for (const [variant, as] of [["part rows", asDrawn], ["root only", rootOnly(fx.GW)]] as const) {
    const show = (forms: Forms) => as(draw(forms), forms);
    assert.deepEqual(await r1.checkLineProblems(() => r1.formsOver(specs), show), { states: 1, problems: [] }, `${variant}: said`);
    const silent = (forms: Forms) => show(forms).replace(new RegExp(`<span[^>]*data-item="${fx.GW}#problems"[^>]*>[^<]*</span>`), "");
    assert.deepEqual(
      await r1.checkLineProblems(() => r1.formsOver(specs), silent),
      { states: 1, problems: [`Gateway: "${fx.LAST_PORT}" (its check, after an edit of ${fx.GW}#port) is said under no <id>#problems line of its settings (${fx.GW}#problems)`] },
      `${variant}: unsaid`,
    );
  }
});

test("R1 over an immediate composite: its failed change is said on the edited part's row (<id>#<key>#failed) or on the editor root (<id>#failed)", async () => {
  const { r1, fx, screen, specs, draw } = await compositeScreen("extensions", "trust-rows");
  const banners = (state: import("./settings-kit/r1.test.helper").FormState, partial: import("./settings-kit/r1.test.helper").FormState = state) =>
    r1.bannerProblems("extensions", { ready: state.out, readFailed: { out: "", sentences: [] }, saveFailed: [state], partials: [partial], savedWithNotes: { ...state, out: "" } }).filter((p) => /failed save|partial save/.test(p));
  for (const [variant, as, mark] of [
    ["part rows", asDrawn, `${fx.TRUST}#browser#failed`],
    ["root only", rootOnly(fx.TRUST), `${fx.TRUST}#failed`],
  ] as const) {
    const forms = r1.formsOver(specs, { write: "fail" });
    for (const f of forms) await f.load();
    draw(forms);
    const edited = r1.makeDirty(forms);
    assert.equal(edited, `${fx.TRUST}#browser`, variant);
    await forms[0]!.save();
    const out = as(draw(forms), forms);
    assert.ok(r1.marksOf(out).has(mark), `${variant}: no ${mark}`);
    const state = { out, sentences: screen.sentencesOf(forms[0]!), immediate: true, edited: edited!, reason: "r1: the write failed" };
    // The same shape from a partial write (the kit's sentence on the row, item 184).
    const partForms = r1.formsOver(specs, { write: "partial" });
    for (const f of partForms) await f.load();
    draw(partForms);
    const partEdited = r1.makeDirty(partForms);
    await partForms[0]!.save();
    const partOut = as(draw(partForms), partForms);
    const partial = { out: partOut, sentences: screen.sentencesOf(partForms[0]!), immediate: true, edited: partEdited!, reason: "r1: one part didn't land" };
    assert.deepEqual(banners(state, partial), [], variant);
    // The failure said on another setting's line: red (both saves and partials).
    assert.deepEqual(
      banners(
        { ...state, out: out.replace(`data-item="${mark}"`, `data-item="extensions.installed#failed"`) },
        { ...partial, out: partOut.replace(`data-item="${mark}"`, `data-item="extensions.installed#failed"`) },
      ),
      [
        `an immediate form's failed save of ${fx.TRUST}#browser isn't said under ${fx.TRUST}#browser#failed or ${fx.TRUST}#failed`,
        `an immediate form's partial save of ${fx.TRUST}#browser isn't said under ${fx.TRUST}#browser#failed or ${fx.TRUST}#failed`,
      ],
      variant,
    );
    // Item 94: the same failure also drawn on another part row of the composite is red (only the part the save wrote).
    const dup = banners({ ...state, out: `${out}<span data-item="${fx.TRUST}#other#failed"></span>` }, { ...partial, out: `${partOut}<span data-item="${fx.TRUST}#other#failed"></span>` });
    assert.ok(dup.every((p) => p.includes(`is also drawn on another row: ${fx.TRUST}#other#failed`)), `${variant}: another part's failed mark is red: ${dup.join(" | ")}`);
    assert.equal(dup.length, 2, variant);
  }
});

test("R1 over composites while their form saves: each part row's controls are off; one left on is red", async () => {
  const { r1, fx, specs, draw } = await compositeScreen("public-links", "gateway-rows");
  const r = await r1.controlsWhileEachSaves(() => r1.formsOver(specs, { write: "hang" }), draw);
  assert.deepEqual(r, { states: 1, problems: [] });
  // The port's box drawn on while its form saves.
  const port = `${fx.GW}#port`;
  const leftOn = (forms: Forms) => {
    const out = draw(forms);
    const row = r1.elementsOf(out, port)[0]!;
    return out.replace(row, row.replace(/(<input\b[^>]*?)\saria-disabled="true"/, "$1"));
  };
  const on = await r1.controlsWhileEachSaves(() => r1.formsOver(specs, { write: "hang" }), leftOn);
  assert.equal(on.problems.length, 1);
  assert.match(on.problems[0]!, new RegExp(`^${port.replace(/\./g, "\\.")} \\(Gateway\\) is on while its own form saves`));
  // Item 119: a box drawn with the native disabled attribute while its own form saves is red too (focus would drop).
  const nativeOff = (forms: Forms) => {
    const out = draw(forms);
    const row = r1.elementsOf(out, port)[0]!;
    return out.replace(row, row.replace(/(<input\b[^>]*?)\saria-disabled="true"/, '$1 disabled=""'));
  };
  const nat = await r1.controlsWhileEachSaves(() => r1.formsOver(specs, { write: "hang" }), nativeOff);
  assert.equal(nat.problems.length, 1);
  assert.match(nat.problems[0]!, new RegExp(`^${port.replace(/\./g, "\\.")} \\(Gateway\\) uses native disabled while its own form saves`));
});

test("R1 primes a list composite's parts from the named state R1Parts.primeFrom names: with none, its empty list binds nothing and the message says where to name it", async () => {
  const { r1, fx, screen, specs, page, html } = await compositeScreen("extensions", "trust-list");
  // As read: the list is empty (none by default), so the editor binds no part and nothing can be edited.
  const bare = r1.formsOver(specs);
  for (const f of bare) await f.load();
  await r1.primerOf(screen, page as never, html)(bare);
  assert.deepEqual(r1.partsOf(bare[0]!, fx.TRUST), []);
  assert.equal(r1.makeDirty(bare), null);
  assert.equal(
    r1.noEditMessage("extensions", "the save-failed state", bare),
    `r1: extensions: no drawn field can be changed to show the save-failed state: ${fx.TRUST} bind no parts as read (their editors draw no rows); name a named state whose editors draw them in R1Parts.primeFrom`,
  );
  // Primed from the screen's own state: its enter() lists one item, the editor draws its row, and a part is edited.
  const forms = r1.formsOver(specs, { write: "fail" });
  for (const f of forms) await f.load();
  const drawPrimed = await r1.primerOf(screen, page as never, html, "trust#listed")(forms);
  assert.equal(r1.makeDirty(forms), `${fx.TRUST}#browser`);
  await forms[0]!.save();
  assert.ok(r1.marksOf(drawPrimed()).has(`${fx.TRUST}#browser#failed`), "the primed state's render draws the failure on the item's row");
  // A state the screen doesn't have is refused by name.
  assert.throws(() => r1.primerOf(screen, page as never, html, "trust#nowhere"), /R1Parts\.primeFrom names "trust#nowhere", which isn't one of the screen's named states/);
});

test("R1 names a marked group (a composite's editor root) by its legend, or by aria-labelledby pointing at its section heading when that says the declaration's label; a nameless or differently named one is red", async () => {
  const { r1, fx, screen, specs } = await compositeScreen("public-links", "gateway-rows");
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  // The editor's section: its heading's words are the label the declaration gives the composite.
  const draw = (title: string, forms: Forms) =>
    html(() =>
      screen.PageView({
        page: { screen: "public-links", sections: [{ id: "all", title, items: [{ editor: "gateway-rows", settings: specs[0]!.settings }] }] } as never,
        forms,
        words: screen.words,
        editors: screen.editors,
      }),
    );
  const forms = r1.formsOver(specs);
  for (const f of forms) await f.load();
  const legend = `<legend>Gateway on this host</legend>`;
  const root = `<fieldset class="editor" data-item="${fx.GW}">`;
  // Named by its legend, as the kit's rows are.
  const byLegend = draw("All", forms);
  assert.deepEqual(r1.rowNameProblems(byLegend, forms), []);
  // aria-labelledby pointing at the section heading: named by the heading, which says the declaration's label.
  const byHeading = (title: string) =>
    draw(title, forms)
      .replace(legend, "")
      .replace(root, `<fieldset class="editor" data-item="${fx.GW}" aria-labelledby="settings-public-links-all-title">`);
  assert.deepEqual(r1.rowNameProblems(byHeading("Gateway on this host"), forms), []);
  // The heading's words differ from the label: red.
  assert.deepEqual(r1.rowNameProblems(byHeading("All"), forms), [`${fx.GW} is named "All", not "Gateway on this host"`]);
  // A group with no name at all: red.
  const bare = (out: string) => out.replace(/<fieldset class="editor" data-item="public-links\.gateway">[\s\S]*?<\/fieldset>/, `<fieldset class="editor" data-item="${fx.GW}"></fieldset>`);
  assert.notEqual(bare(byLegend), byLegend);
  assert.deepEqual(r1.rowNameProblems(bare(byLegend), forms), [`${fx.GW} is named "null", not "Gateway on this host"`]);
  // Changed: the editor root is drawn in the changed render too, and a nameless one fails there.
  r1.makeDirty(forms);
  const changed = draw("All", forms);
  assert.deepEqual(r1.rowNameProblems(changed, forms), []);
  assert.deepEqual(r1.rowNameProblems(bare(changed), forms), [`${fx.GW} is named "null", not "Gateway on this host"`]);
});

test("R1's named states carry the forms they drew over, so a composite editor drawn only in a state is name-checked there", async () => {
  const { r1, fx, screen, specs, page, html } = await compositeScreen("extensions", "trust-list");
  const named = await r1.drawNamedStates(screen, page as never, specs, html);
  const listed = named.find((n) => n.name === "trust#listed")!;
  assert.ok(listed, "the screen's named state isn't drawn");
  assert.deepEqual(r1.rowNameProblems(listed.out, listed.forms), []);
  // An editor root drawn in that state with no name fails.
  const bare = listed.out.replace(/<fieldset class="editor" data-item="extensions\.link-trust">[\s\S]*?<\/fieldset>/, `<fieldset class="editor" data-item="${fx.TRUST}"></fieldset>`);
  assert.notEqual(bare, listed.out);
  assert.deepEqual(r1.rowNameProblems(bare, listed.forms), [`${fx.TRUST} is named "null", not "Let it link computers without asking"`]);
});

test("R1 reads a screen's named states from a test helper module beside the component (R1Parts.helper) and refuses states exported by a component", async () => {
  const { mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath, pathToFileURL } = await import("node:url");
  const r1 = await import("./settings-kit/r1.test.helper");
  const component = new URL("../components/AlignmentSettings.tsx", import.meta.url);
  const dir = fileURLToPath(new URL("../../.cache/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  const helperFile = join(dir, `r1-split-${process.pid}.test.helper.tsx`);
  writeFileSync(helperFile, `export const HELPER_STATES = { "alignment.review#on": { shows: [], enter: () => ({}) } };\n`);
  try {
    // Words and views come from the component; the named states from the helper beside it.
    const screen = await r1.loadR1Screen("alignment", { component, words: "ALIGNMENT_WORDS", views: "ALIGNMENT_VIEWS", helper: pathToFileURL(helperFile), states: "HELPER_STATES" });
    assert.equal((screen.words as { readFailed: string }).readFailed, "Couldn't read the alignment settings.");
    assert.ok(screen.views?.connected);
    assert.deepEqual(Object.keys(screen.states ?? {}), ["alignment.review#on"]);
    // R1Parts.helper must name a test helper, never a component.
    await assert.rejects(
      () => r1.loadR1Screen("alignment", { component, helper: component, words: "ALIGNMENT_WORDS" }),
      /R1Parts\.helper must name a test helper module \(a \*\.test\.helper\.tsx file beside the component\), never a component/,
    );
    // A component exporting its R1 named states is refused.
    await assert.rejects(
      () => r1.loadR1Screen("alignment", { component, words: "ALIGNMENT_WORDS", views: "ALIGNMENT_VIEWS", states: "ALIGNMENT_VIEWS" }),
      /AlignmentSettings\.tsx exports the R1 named states "ALIGNMENT_VIEWS": a screen's component exports no R1States; move them to a test helper beside it/,
    );
  } finally {
    rmSync(helperFile, { force: true });
  }
});

test("R1 reads a refused save both ways: a drawn row's <setting>#refused (role alert, the reason) leaves the banner its title alone; with no row saying it the banner carries the reason and unchanged sentence", async () => {
  const { bannerProblems, R1_NOTES } = await import("./settings-kit/r1.test.helper");
  const sentences = {
    readFailed: "Couldn't read the decisions settings.",
    readUnchanged: "Nothing was changed.",
    saveFailed: "Couldn't save the change.",
    saveUnchanged: "Your saved setting is unchanged.",
    savedWithNotes: "Saved, with notes.",
    savePartial: "Your other changes were saved.",
  };
  const reason = "Fallback model: that model is off for subagents";
  const banner = (body?: string) =>
    `<div data-item="frame:decisions#save-error"><div class="banner banner-error"><p class="banner-title">Couldn't save the change.</p>${body === undefined ? "" : `<p class="banner-body">${body}</p>`}</div></div>`;
  const notes = `<div data-item="frame:decisions#save-notes"><div class="banner banner-warn"><p class="banner-title">Saved, with notes.</p><p class="banner-body">${R1_NOTES.join("<br>")}</p></div></div>`;
  const refusedRow = `<span class="field-error row-refused" role="alert" data-item="decisions.fallback#refused">${reason}. Your saved fallback model is unchanged.</span>`;
  const state = (out: string, extra: { refused?: { setting: string }; reason?: string } = {}) => ({ out, sentences, immediate: false, ...extra });
  const renders = (failed: ReturnType<typeof state>, partial = state(banner(`${reason}. ${sentences.savePartial}`))) => ({
    ready: "<div></div>",
    readFailed: {
      out: `<div data-item="frame:decisions#load-error"><div class="banner banner-error"><p class="banner-title">Couldn't read the decisions settings.</p><p class="banner-body">Nothing was changed.</p></div></div>`,
      sentences: [],
    },
    saveFailed: [failed],
    partials: [partial],
    savedWithNotes: state(notes),
  });
  // A row says it: role alert under <setting>#refused with the reason's sentence, and the banner keeps its title alone.
  assert.deepEqual(bannerProblems("decisions", renders(state(`${refusedRow}${banner()}`, { refused: { setting: "decisions.fallback" }, reason }))), []);
  // The banner says it again (reason, or the unchanged sentence): red.
  assert.deepEqual(bannerProblems("decisions", renders(state(`${refusedRow}${banner(`${reason}. Your saved setting is unchanged.`)}`, { refused: { setting: "decisions.fallback" }, reason }))), [
    `the refused save's banner says the server's reason again: "${reason}."`,
    `the refused save's banner says "Your saved setting is unchanged." again`,
  ]);
  // A refused row without role alert, or without the reason: red.
  const noAlert = refusedRow.replace(' role="alert"', "");
  assert.ok(bannerProblems("decisions", renders(state(`${noAlert}${banner()}`, { refused: { setting: "decisions.fallback" }, reason }))).includes('decisions.fallback#refused isn\'t role="alert"'));
  const noReason = refusedRow.replace(`${reason}. `, "");
  assert.ok(bannerProblems("decisions", renders(state(`${noReason}${banner()}`, { refused: { setting: "decisions.fallback" }, reason }))).some((p) => p.startsWith("the refused row doesn't say the server's reason")));
  // No row says it: the banner must carry the reason and the unchanged sentence, and no refused line may be drawn.
  assert.deepEqual(bannerProblems("decisions", renders(state(`${banner(`${reason}. Your saved setting is unchanged.`)}`, { reason }))), []);
  assert.deepEqual(
    bannerProblems("decisions", renders(state(`${refusedRow}${banner(`${reason}. Your saved setting is unchanged.`)}`, { reason }))),
    ["a failed save no row says draws a refused line: decisions.fallback#refused"],
  );
  assert.deepEqual(
    bannerProblems("decisions", renders(state(banner(`${reason}.`), { reason }))),
    [`a save that landed nothing doesn't say "Your saved setting is unchanged."`],
  );
});

test("item 106: a model row's switch-form none checks the #none toggle's name, not None / A model cards", async () => {
  const { choiceCardProblems } = await import("./settings-kit/r1.test.helper");
  const page = {
    screen: "summaries",
    sections: [{ id: "all", items: [{ row: "summaries.titles-fallback", copy: { picker: "worker", none: { form: "switch", label: "Fallback", offLine: "No fallback: …" } } }] }],
  };
  const toggle = (text: string, input = true) =>
    `<fieldset class="field picker row-model" data-item="summaries.titles-fallback"><legend class="field-label">Fallback</legend><div class="row-none"><label class="toggle toggle-switch spread" data-item="summaries.titles-fallback#none"><span class="toggle-text"><span class="toggle-title">${text}</span></span>${input ? `<input type="checkbox" role="switch" /><span class="toggle-box" aria-hidden="true" />` : ""}</label></div></fieldset>`;
  // Right name, no cards, no radio: passes (before the fix the switch was read as a None card: named "Fallback" not "none", and counted as a card).
  assert.deepEqual(choiceCardProblems("summaries", page as never, toggle("Fallback")), []);
  assert.deepEqual(choiceCardProblems("summaries", page as never, toggle("Use a fallback")), ['summaries.titles-fallback#none: named "Use a fallback", not "Fallback"']);
  assert.deepEqual(choiceCardProblems("summaries", page as never, toggle("Fallback", false)), ["summaries.titles-fallback#none: draws no switch"]);
  // A radio still must be a named choice card: the switch is no card for it.
  assert.deepEqual(choiceCardProblems("summaries", page as never, toggle("Fallback") + `<input type="radio" name="x" />`), ["summaries: a radio drawn outside a choice card the page names"]);
  // Cards-form none is still checked: each card's radio named by its title and described by its hint.
  const cardsPage = {
    screen: "summaries",
    sections: [{ id: "all", items: [{ row: "summaries.titles-fallback", copy: { picker: "worker", none: { none: { label: "None", hint: "No fallback." }, some: { label: "A model", hint: "Pick one." } } } }] }],
  };
  const card = (key: string, label: string, hint: string) =>
    `<label class="choice" data-item="summaries.titles-fallback#${key}"><input type="radio" aria-labelledby="setting-summaries.titles-fallback-${key}-title" aria-describedby="setting-summaries.titles-fallback-${key}-desc" /><span class="choice-title" id="setting-summaries.titles-fallback-${key}-title">${label}</span><span class="choice-desc" id="setting-summaries.titles-fallback-${key}-desc">${hint}</span></label>`;
  const cards = card("none", "None", "No fallback.") + card("model", "A model", "Pick one.");
  assert.deepEqual(choiceCardProblems("summaries", cardsPage as never, cards), []);
  assert.deepEqual(choiceCardProblems("summaries", cardsPage as never, card("none", "No model", "No fallback.") + card("model", "A model", "Pick one.")), ['summaries.titles-fallback#none: named "No model", not "None"']);
  // A choice row's cards are still checked: a wrong sentence is red.
  const choicePage = {
    screen: "alignment",
    sections: [{ id: "all", items: [{ row: "alignment.eagerness", copy: { choices: { eager: { label: "Eager", hint: "Start right away." }, careful: { label: "Careful", hint: "Ask first." } } } }] }],
  };
  const choiceCard = (key: string, label: string, hint: string) =>
    `<label class="choice" data-item="alignment.eagerness#${key}"><input type="radio" aria-labelledby="setting-alignment.eagerness-${key}-title" aria-describedby="setting-alignment.eagerness-${key}-desc" /><span class="choice-title" id="setting-alignment.eagerness-${key}-title">${label}</span><span class="choice-desc" id="setting-alignment.eagerness-${key}-desc">${hint}</span></label>`;
  assert.deepEqual(
    choiceCardProblems("alignment", choicePage as never, choiceCard("eager", "Eager", "Start right away.") + choiceCard("careful", "Careful", "Ask first.")),
    [],
  );
  assert.deepEqual(choiceCardProblems("alignment", choicePage as never, choiceCard("eager", "Eager", "Start right away.") + choiceCard("careful", "Careful", "Later.")), [
    'alignment.eagerness#careful: described "Later.", not "Ask first."',
  ]);
});

test("item 97: radios inside an editor's declared settings' rows are counted as choice cards (ModelRow none cards, choice cards, CompositeChoice option labels), and only there", async () => {
  const { choiceCardProblems } = await import("./settings-kit/r1.test.helper");
  const card = (mark: string, label: string) => {
    const dom = mark.replace(/[^a-z0-9]/gi, "-");
    return `<label class="choice" data-item="${mark}"><input type="radio" name="choice" aria-labelledby="${dom}-title" aria-describedby="${dom}-desc" /><span class="toggle-box" aria-hidden="true" /><span class="choice-text"><span class="choice-title" id="${dom}-title">${label}</span><span class="choice-desc" id="${dom}-desc">A line.</span></span></label>`;
  };
  const editor = (name: string, body: string) => `<div class="editor-host" data-editor="${name}">${body}</div>`;
  // (b) Outreach's sender editor draws CompositeChoice over the composite: its option labels are label.choice marked <id>#<key>.
  const senderPage = { screen: "outreach", sections: [{ id: "sender", items: [{ editor: "sender", settings: ["outreach.sender"] }] }] };
  const senderCards = editor("sender", card("outreach.sender#off", "Off") + card("outreach.sender#host", "This host"));
  assert.deepEqual(choiceCardProblems("outreach", senderPage as never, senderCards), []);
  // A bare radio is still outside a choice card the page names.
  assert.deepEqual(choiceCardProblems("outreach", senderPage as never, senderCards + `<input type="radio" name="stray" />`), ["outreach: a radio drawn outside a choice card the page names"]);
  // A card of a setting the editor doesn't declare is still outside, and so is one outside the editor's drawn region.
  const pausePage = { screen: "outreach", sections: [{ id: "pause", items: [{ editor: "pause", settings: ["outreach.paused"] }] }] };
  assert.deepEqual(choiceCardProblems("outreach", pausePage as never, editor("pause", card("outreach.sender#off", "Off"))), ["outreach: a radio drawn outside a choice card the page names"]);
  assert.deepEqual(choiceCardProblems("outreach", senderPage as never, card("outreach.sender#off", "Off")), ["outreach: a radio drawn outside a choice card the page names"]);
  // (a) A ModelRow's copy.none cards inside an editor (Decisions' fallback editor draws its model row), and a choice row's cards.
  const modelPage = { screen: "decisions", sections: [{ id: "fallback", items: [{ editor: "fallback", settings: ["decisions.fallback"] }] }] };
  assert.deepEqual(choiceCardProblems("decisions", modelPage as never, editor("fallback", card("decisions.fallback#none", "None") + card("decisions.fallback#model", "A model"))), []);
  const choicePage = { screen: "alignment", sections: [{ id: "all", items: [{ editor: "eagerness", settings: ["alignment.eagerness"] }] }] };
  assert.deepEqual(choiceCardProblems("alignment", choicePage as never, editor("eagerness", card("alignment.eagerness#eager", "Eager") + card("alignment.eagerness#careful", "Careful"))), []);
});

test("item 120: R1 checks a part-pick button's accessible name against the editor's plain-data copy word, in every state that draws it, and refuses a literal or a missing word", async () => {
  const { partPickProblems } = await import("./settings-kit/r1.test.helper");
  const page = { screen: "voice", sections: [{ id: "models", items: [{ editor: "models", settings: ["voice.model"], copy: { choose: "Use This Model" } }] }] };
  const editor = (body: string) => `<div class="editor-host" data-editor="models">${body}</div>`;
  const button = (mark: string, text: string, aria?: string) => `<button type="button" class="button button-sm" data-item="${mark}" data-part-pick="${mark.slice(0, mark.indexOf("#"))}"${aria ? ` aria-label="${aria}"` : ""}>${text}</button>`;
  // The mark is found in the read state or a named state that draws it; its name equals the editor's copy word.
  assert.deepEqual(partPickProblems("voice", page as never, [editor(button("voice.model#choose", "Use This Model"))]), []);
  assert.deepEqual(partPickProblems("voice", page as never, ["<div></div>", editor(button("voice.model#choose", "Use This Model"))]), []);
  // A screen literal (or a per-row aria-label that isn't the copy word) is red.
  assert.deepEqual(partPickProblems("voice", page as never, [editor(button("voice.model#choose", "Use Model"))]), [
    'voice.model#choose: named "Use Model", not the plain-data label "Use This Model" in the copy of the editor models',
  ]);
  assert.deepEqual(partPickProblems("voice", page as never, [editor(button("voice.model#choose", "Use This Model", "Use This Model llama"))]), [
    'voice.model#choose: named "Use This Model llama", not the plain-data label "Use This Model" in the copy of the editor models',
  ]);
  // No copy word for that part: red (never a screen literal).
  const noCopy = { screen: "voice", sections: [{ id: "models", items: [{ editor: "models", settings: ["voice.model"] }] }] };
  assert.deepEqual(partPickProblems("voice", noCopy as never, [editor(button("voice.model#choose", "Use This Model"))]), [
    "voice.model#choose has no plain-data label in the copy of the editor models (choose)",
  ]);
  // A button outside the editor's region, or of a setting the editor doesn't declare, is not judged here.
  assert.deepEqual(partPickProblems("voice", page as never, [button("voice.model#choose", "Elsewhere")]), []);
  const other = { screen: "voice", sections: [{ id: "models", items: [{ editor: "models", settings: ["voice.device-settings"], copy: { choose: "Use This Model" } }] }] };
  assert.deepEqual(partPickProblems("voice", other as never, [editor(button("voice.model#choose", "Elsewhere"))]), []);
  // A raw screen button with a part mark but no data-part-pick is not a PartPickButton (item 120): existing screens'
  // legacy part buttons keep their own R1 checks and form-inventory reds, not this name check.
  const raw = `<button type="button" data-item="voice.model#choose">Use This Model</button>`;
  assert.deepEqual(partPickProblems("voice", noCopy as never, [editor(raw)]), []);
});

test("desk 6 S1: R1 accepts a part-pick button named by the editor's plain-data item template filled in, and refuses any other text", async () => {
  const { partPickProblems, filledTemplateMatches } = await import("./settings-kit/r1.test.helper");
  assert.equal(filledTemplateMatches("Remove {name}", "Remove Get Things Moving"), true, "a {…} item template matches its filled words");
  assert.equal(filledTemplateMatches("Remove {name}", "Remove"), false, "the placeholder must be filled");
  assert.equal(filledTemplateMatches("Remove {name}", "Delete Get Things Moving"), false, "other text is not the template filled");
  assert.equal(filledTemplateMatches("Remove {name}", "Remove {name}"), false, "the unfilled template doesn't match");
  assert.equal(filledTemplateMatches("Use This Model", "Use This Model"), true, "a copy word with no placeholder is an exact match");
  assert.equal(filledTemplateMatches("Use This Model", "Use Model"), false);
  assert.equal(filledTemplateMatches("Enable <provider>", "Enable Some Provider"), true, "item 93's <…> templates still match");
  const page = { screen: "overseer", sections: [{ id: "quick", items: [{ editor: "quick", settings: ["overseer.quick-actions"], copy: { remove: "Remove {name}", edit: "Edit {name}", done: "Done" } }] }] };
  const editor = (body: string) => `<div class="editor-host" data-editor="quick">${body}</div>`;
  const button = (mark: string, text: string, aria?: string) => `<button type="button" class="button button-sm" data-item="${mark}" data-part-pick="${mark.slice(0, mark.indexOf("#"))}"${aria ? ` aria-label="${aria}"` : ""}>${text}</button>`;
  // The filled template as visible text names the button (master's "Remove Get Things Moving").
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#remove", "Remove Get Things Moving"))]), []);
  // Or as aria-label with short visible words.
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#edit", "Edit", "Edit Get Things Moving"))]), []);
  // A copy word with no placeholder still matches exactly.
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#done", "Done"))]), []);
  // Any other text is red, as is an unfilled template.
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#remove", "Remove"))]), [
    'overseer.quick-actions#remove: named "Remove", not the plain-data label "Remove {name}" in the copy of the editor quick',
  ]);
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#remove", "Delete Get Things Moving"))]), [
    'overseer.quick-actions#remove: named "Delete Get Things Moving", not the plain-data label "Remove {name}" in the copy of the editor quick',
  ]);
  // The aria-label is the accessible name, not the visible text: an aria-label that isn't the template filled is red.
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#remove", "Remove Get Things Moving", "Delete This One"))]), [
    'overseer.quick-actions#remove: named "Delete This One", not the plain-data label "Remove {name}" in the copy of the editor quick',
  ]);
  assert.deepEqual(partPickProblems("overseer", page as never, [editor(button("overseer.quick-actions#remove", "Remove Get Things Moving", "Remove {name}"))]), [
    'overseer.quick-actions#remove: named "Remove {name}", not the plain-data label "Remove {name}" in the copy of the editor quick',
  ]);
});

test("item 120: R1's controls-while-saving check lets a part-pick button stay off for its own reason while another form saves, and still holds it to the aria-disabled rule while its own form saves", async () => {
  const { formsOver, savingControlProblems } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const [file, review] = formsOver(OPTIONS_SPECS, { write: "hang" });
  for (const f of [file!, review!]) await f.load();
  const inRow = (inner: string) => `<div class="settings-page"><fieldset class="field editor" data-item="alignment.eagerness">${inner}</fieldset></div>`;
  const offPick = `<button type="button" class="button button-sm" data-item="alignment.eagerness#choose" data-part-pick="alignment.eagerness" disabled>Use This Model</button>`;
  assert.deepEqual(savingControlProblems(inRow(offPick), [file!], review!), [], "off for its own reason while another form saves");
  assert.deepEqual(savingControlProblems(inRow(offPick.replace(" disabled", "")), [file!], review!), [], "on while another form saves");
  // While its own form saves, it must be off (item 119) and aria-disabled, never natively disabled.
  assert.deepEqual(savingControlProblems(inRow(`<button type="button" class="button button-sm" data-item="alignment.eagerness#choose" data-part-pick="alignment.eagerness">Use This Model</button>`), [file!], file!), [
    'alignment.eagerness (Align file) is on while its own form saves: <button type="button" class="button button-sm" data-item="alignment.eagerness#choose" data-part-pick="alignment.eagerness">',
  ]);
  assert.deepEqual(savingControlProblems(inRow(`<button type="button" class="button button-sm" data-item="alignment.eagerness#choose" data-part-pick="alignment.eagerness" aria-disabled="true">Use This Model</button>`), [file!], file!), []);
  assert.deepEqual(savingControlProblems(inRow(offPick), [file!], file!), [
    'alignment.eagerness (Align file) uses native disabled while its own form saves (aria-disabled keeps focus): <button type="button" class="button button-sm" data-item="alignment.eagerness#choose" data-part-pick="alignment.eagerness" disabled>',
  ]);
});

test("item 126: R1's controls-while-saving check lets a part-save button stay off while unchanged or invalid and another form saves, and holds it to aria-disabled while its own form saves", async () => {
  const { formsOver, savingControlProblems } = await import("./settings-kit/r1.test.helper");
  const { OPTIONS_SPECS } = await import("./settings-kit/r1-options.test.helper");
  const [file, review] = formsOver(OPTIONS_SPECS, { write: "hang" });
  for (const f of [file!, review!]) await f.load();
  const inRow = (inner: string) => `<div class="settings-page"><fieldset class="field editor" data-item="alignment.eagerness">${inner}</fieldset></div>`;
  const offSave = `<button type="button" class="button" data-part-save="alignment.eagerness" disabled>Save Name</button>`;
  assert.deepEqual(savingControlProblems(inRow(offSave), [file!], review!), [], "off for its own reason (unchanged/invalid) while another form saves");
  assert.deepEqual(savingControlProblems(inRow(offSave.replace(" disabled", "")), [file!], review!), [], "on while another form saves");
  // While its own form saves, it must be off (item 119) and aria-disabled, never natively disabled.
  assert.deepEqual(savingControlProblems(inRow(`<button type="button" class="button" data-part-save="alignment.eagerness">Save Name</button>`), [file!], file!), [
    'alignment.eagerness (Align file) is on while its own form saves: <button type="button" class="button" data-part-save="alignment.eagerness">',
  ]);
  assert.deepEqual(savingControlProblems(inRow(`<button type="button" class="button" data-part-save="alignment.eagerness" aria-disabled="true">Save Name</button>`), [file!], file!), []);
  assert.deepEqual(savingControlProblems(inRow(offSave), [file!], file!), [
    'alignment.eagerness (Align file) uses native disabled while its own form saves (aria-disabled keeps focus): <button type="button" class="button" data-part-save="alignment.eagerness" disabled>',
  ]);
});

test("item 52: R1 checks a declared part button's words against its declaration's part label", async () => {
  const { partLabelProblems } = await import("./settings-kit/r1.test.helper");
  const { action: declareAction } = await import("../../shared/settings/declare");
  const decl = declareAction({ id: "general.check-now", label: "Check Now", effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }], parts: [{ key: "cancel", label: "Cancel" }, { key: "retry", label: "Try Again" }] });
  const rowHtml = (mark: string, label: string, busy = false) =>
    `<div class="field row-button" data-row="${mark}" data-item="${mark}"><div class="cluster"><button type="button" class="button"${busy ? ` aria-busy="true"` : ""}>${label}</button></div></div>`;
  // A declared part drawn with its declared label passes, whether the mark is the ButtonRow root or a wrapper around it.
  assert.deepEqual(partLabelProblems("general", [rowHtml("general.check-now#cancel", "Cancel")], [decl]), []);
  assert.deepEqual(partLabelProblems("general", [rowHtml("general.check-now#retry", "Try Again")], [decl]), []);
  assert.deepEqual(partLabelProblems("general", ['<div data-item="general.check-now#cancel"><button type="button" class="button">Cancel</button></div>'], [decl]), []);
  // A word other than the declaration's label is red; a busy button may show its busy word.
  assert.deepEqual(partLabelProblems("general", [rowHtml("general.check-now#cancel", "Abort")], [decl]), ['general.check-now#cancel: named "Abort", not the declared part label "Cancel"']);
  assert.deepEqual(partLabelProblems("general", [rowHtml("general.check-now#cancel", "Canceling…", true)], [decl]), []);
  // A declared part's mark with no button inside is red; a mark that is no declared part isn't this check's.
  assert.deepEqual(partLabelProblems("general", ['<span data-item="general.check-now#cancel">Cancel</span>'], [decl]), ["general.check-now#cancel: draws no button for the declared part (Cancel)"]);
  assert.deepEqual(partLabelProblems("general", [rowHtml("general.check-now#other", "Whatever")], [decl]), []);
});

test("item 156: R1 checks a composite edit action's button words against its declared part label or a declared variant", async () => {
  const { partLabelProblems } = await import("./settings-kit/r1.test.helper");
  const { settingsList } = await import("../../shared/settings/index");
  const decls = settingsList();
  const btn = (mark: string, label: string) => `<div data-editor="profile-editor"><button type="button" class="button button-sm" data-item="${mark}" data-edit-part="${mark.slice(0, mark.indexOf("#"))}">${label}</button></div>`;
  // Profiles' own declarations: New Profile and Add Fallback (its variant Remove Fallback: one flipping button).
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.yours#new", "New Profile")], decls), []);
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Add Fallback")], decls), []);
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Remove Fallback")], decls), []);
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.yours#new", "Add Profile")], decls), [
    'profiles.yours#new: named "Add Profile", not the declared part label "New Profile"',
  ]);
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Change Fallback")], decls), [
    'profiles.helpers#fallback: named "Change Fallback", not the declared part label "Add Fallback" (or a declared variant: Remove Fallback)',
  ]);
});

test("item 160: R1 checks a declared edit variant draws its own label, and a variant the part declares", async () => {
  const { partLabelProblems } = await import("./settings-kit/r1.test.helper");
  const { settingsList } = await import("../../shared/settings/index");
  const decls = settingsList();
  const btn = (mark: string, label: string, variant?: string) =>
    `<div data-editor="profile-editor"><button type="button" class="button button-sm" data-item="${mark}" data-edit-part="${mark.slice(0, mark.indexOf("#"))}"${variant !== undefined ? ` data-edit-variant="${variant}"` : ""}>${label}</button></div>`;
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Remove Fallback", "remove")], decls), []);
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Add Fallback", "add")], decls), []);
  // The drawn variant's label must be that variant's own label, not the other's.
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Add Fallback", "remove")], decls), [
    'profiles.helpers#fallback: named "Add Fallback", not the declared variant "remove" label "Remove Fallback"',
  ]);
  // A variant id the part doesn't declare is red.
  assert.deepEqual(partLabelProblems("profiles", [btn("profiles.helpers#fallback", "Add Fallback", "bogus")], decls), [
    'profiles.helpers#fallback: draws variant "bogus", not a declared variant of the part',
  ]);
});

test("item 52: R1 confirms a part action's open confirm under its own <base>#<key> marks", async () => {
  const { confirmProblems } = await import("./settings-kit/r1.test.helper");
  const { createActionPart } = await import("./settings-kit/actions");
  const { plainCells } = await import("./settings-kit/cells");
  const { action: declareAction } = await import("../../shared/settings/declare");
  const decl = declareAction({ id: "general.check-now", label: "Check Now", effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }], parts: [{ key: "retry", label: "Try Again", confirm: "Try again?" }] });
  const part = createActionPart(decl, "retry", async () => ({ status: "saved", notes: [] }), async () => Response.json({}), plainCells);
  void part.press(() => new Promise(() => {}));
  const confirm = (body: string) => `<div class="confirm" role="group" aria-label="Try Again?" data-item="general.check-now#retry#confirm">${body}</div>`;
  const buttons = `<button type="button" class="button" data-item="general.check-now#retry#now">Try Again</button><button type="button" class="button button-ghost" data-item="general.check-now#retry#cancel">Cancel</button>`;
  assert.deepEqual(confirmProblems("general", confirm(`<p>Try again?</p>${buttons}`), [part]), []);
  assert.deepEqual(confirmProblems("general", confirm(`<p>Something else</p>${buttons}`), [part]), [
    'confirm general.check-now#retry: its question line "Try again?" isn\'t drawn inside the confirm group',
  ]);
  assert.deepEqual(confirmProblems("general", buttons, [part]), ['confirm general.check-now#retry: its confirm group (role="group" marked general.check-now#retry#<part>) isn\'t drawn']);
  assert.equal(confirmProblems("general", confirm(`<p>Try again?</p><button type="button" class="button" data-item="general.check-now#retry#now">Try Again</button>`), [part]).length, 1);
});

test("item 123: R1 checks a reorder control's parity mark, plain-data labels and accessible names, and the list's ends", async () => {
  const { reorderProblems } = await import("./settings-kit/r1.test.helper");
  const COPY = { up: "Up", down: "Down", upName: "Move {item} up", downName: "Move {item} down" };
  const page = { screen: "accounts", sections: [{ id: "providers", items: [{ editor: "accounts", settings: ["accounts.claude-order"], copy: { "accounts.claude-order#move": COPY } }] }] };
  const editor = (body: string) => `<div class="editor-host" data-editor="accounts">${body}</div>`;
  const control = (index: number, count: number, o: { mark?: string | false; upLabel?: string; downLabel?: string; upName?: string; downName?: string; upOff?: boolean; downOff?: boolean } = {}) => {
    const mark = o.mark === false ? "" : ` data-item="${o.mark ?? "accounts.claude-order#move"}"`;
    const upOff = o.upOff ?? index === 0;
    const downOff = o.downOff ?? index === count - 1;
    return (
      `<span class="cluster reorder" data-reorder="accounts.claude-order" data-reorder-index="${index}" data-reorder-count="${count}"${mark}>` +
      `<button type="button" class="button button-sm button-ghost" data-reorder-by="up" aria-label="${o.upName ?? `Move Login ${index + 1} up`}"${upOff ? " disabled" : ""}>${o.upLabel ?? "Up"}</button>` +
      `<button type="button" class="button button-sm button-ghost" data-reorder-by="down" aria-label="${o.downName ?? `Move Login ${index + 1} down`}"${downOff ? " disabled" : ""}>${o.downLabel ?? "Down"}</button>` +
      `</span>`
    );
  };
  // A middle item passes: names match the plain-data templates with any item name filled in, labels are the copy's.
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(1, 3, { upOff: false, downOff: false }))]), []);
  // First item's Up and last item's Down are off; a middle item's buttons on.
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(0, 3) + control(2, 3))]), []);
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(0, 3, { upOff: false, downOff: false }))]), ["accounts.claude-order#move: the first item's Up is on"]);
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(2, 3, { upOff: false, downOff: false }))]), ["accounts.claude-order#move: the last item's Down is on"]);
  // Fewer than two items draws no reorder controls.
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(0, 1))]), ["accounts.claude-order#move: draws reorder controls for a list of 1 item(s) (fewer than two draws none)"]);
  // A screen literal for the label or the name is red (the words must be the plain-data copy's).
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(1, 3, { upOff: false, downOff: false, upLabel: "Earlier" }))]), [
    'accounts.claude-order#move: its up button says "Earlier", not the plain-data label "Up"',
  ]);
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(1, 3, { upOff: false, downOff: false, upName: "Move Login 2" }))]), [
    'accounts.claude-order#move: its up button is named "Move Login 2", not the plain-data template "Move {item} up" filled with the item',
  ]);
  // No aria-label: the visible label names it, not the template — red.
  assert.deepEqual(
    reorderProblems("accounts", page as never, [editor(`<span class="cluster reorder" data-reorder="accounts.claude-order" data-reorder-index="1" data-reorder-count="3" data-item="accounts.claude-order#move"><button type="button" data-reorder-by="up">Up</button><button type="button" data-reorder-by="down" aria-label="Move Login 2 down">Down</button></span>`)]),
    ['accounts.claude-order#move: its up button is named "Up", not the plain-data template "Move {item} up" filled with the item'],
  );
  // The parity mark is required and must name a declared setting of the editor.
  assert.deepEqual(reorderProblems("accounts", page as never, [editor(control(1, 3, { upOff: false, downOff: false, mark: false }))]), [
    "accounts.claude-order: a reorder control in the editor accounts draws a parity mark that isn't <field id>#<part> of one of the editor's declared settings",
  ]);
  const wrongMark = { ...page, sections: [{ id: "providers", items: [{ editor: "accounts", settings: ["accounts.claude-order"], copy: { "accounts.pool-order#order": COPY } }] }] };
  assert.deepEqual(reorderProblems("accounts", wrongMark as never, [editor(control(1, 3, { upOff: false, downOff: false, mark: "accounts.pool-order#order" }))]), [
    "accounts.pool-order#order: a reorder control in the editor accounts draws a parity mark that isn't <field id>#<part> of one of the editor's declared settings",
  ]);
  // No plain-data words in the page editor's copy for that mark: red (never a screen literal).
  const noCopy = { screen: "accounts", sections: [{ id: "providers", items: [{ editor: "accounts", settings: ["accounts.claude-order"] }] }] };
  assert.deepEqual(reorderProblems("accounts", noCopy as never, [editor(control(1, 3, { upOff: false, downOff: false }))]), [
    'accounts.claude-order#move: has no plain-data reorder words in the copy of the editor accounts (a ReorderCopy under "accounts.claude-order#move")',
  ]);
  // A control outside the editor's region is not judged here.
  assert.deepEqual(reorderProblems("accounts", noCopy as never, [control(1, 3, { upOff: false, downOff: false })]), []);
});

test("item 107: R1 passes the screen's offer read to PageView, so a named state with the offer failed draws the options-unchecked banner and with it working draws none", async () => {
  const r1 = await import("./settings-kit/r1.test.helper");
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const screen = await r1.loadR1Screen("summaries", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    helper: new URL("./settings-kit/r1-drawers.test.helper.tsx", import.meta.url),
    words: "OFFER_WORDS",
    offer: "OFFER",
    rowDrawers: "ROW_DRAWERS",
    states: "OFFER_STATES",
  });
  assert.equal(typeof screen.offer?.failed, "function", "R1 reads the screen's offer export");
  await assert.rejects(
    () => r1.loadR1Screen("summaries", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "OFFER_WORDS", offer: "NO_SUCH_OFFER" }),
    /exports no offer read "NO_SUCH_OFFER"/,
  );
  await assert.rejects(
    () => r1.loadR1Screen("summaries", { component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url), words: "OFFER_WORDS", rowDrawers: "NO_SUCH_DRAWERS" }),
    /exports no row drawers "NO_SUCH_DRAWERS"/,
  );
  const specs = [{ screen: "summaries", label: "Session titles", save: "staged", settings: ["summaries.titles-primary"] }] as never;
  const page = {
    screen: "summaries",
    sections: [
      {
        id: "titles",
        title: "Session titles",
        items: [
          {
            row: "summaries.titles-primary",
            copy: { picker: "worker", unchecked: { title: "Couldn't check which models are offered.", body: "Your saved choices stay, marked not verified.", retry: "Check Again" } },
          },
        ],
      },
    ],
  } as never;
  const named = await r1.drawNamedStates(screen, page, specs, html);
  const failed = named.find((n) => n.name === "offer-failed")!;
  const working = named.find((n) => n.name === "offer-working")!;
  assert.match(failed.out, /<div data-item="summaries\.titles-primary#options-unchecked">/);
  assert.ok(failed.out.includes("Couldn't check which models are offered."));
  assert.match(failed.out, />Check Again<\/button>/);
  assert.doesNotMatch(working.out, /#options-unchecked/, "a working offer read draws no couldn't-check banner");
  // Item 138: without the screen's row drawer a page model row fails R1, naming the prop and the setting.
  const noDrawer = await r1.loadR1Screen("summaries", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "OFFER_WORDS",
    offer: "OFFER",
    states: "OFFER_STATES",
  });
  await assert.rejects(() => r1.drawNamedStates(noDrawer, page, specs, html), /PageView needs rowDrawers\.model for summaries\.titles-primary/);
});

test("item 115: R1 passes the screen's probe answers to PageView, and a named state's override drives a section's page condition", async () => {
  const r1 = await import("./settings-kit/r1.test.helper");
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const fixture = new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url);
  const screen = await r1.loadR1Screen("voice", { component: fixture, words: "PROBE_WORDS", probe: "PROBE", states: "PROBE_STATES" });
  assert.equal(typeof screen.probe, "function", "R1 reads the screen's probe export");
  await assert.rejects(
    () => r1.loadR1Screen("voice", { component: fixture, words: "PROBE_WORDS", probe: "NO_SUCH_PROBE" }),
    /exports no probe "NO_SUCH_PROBE"/,
  );
  const specs = [{ screen: "voice", label: "Voice", save: "immediate", settings: ["voice.device-settings"] }] as never;
  const page = {
    screen: "voice",
    sections: [
      { id: "setup", title: "Setup", when: { setting: "voice.status", in: ["not-installed", "installing"] }, items: [] },
      { id: "engine", title: "Engine", when: { setting: "voice.status", equals: "ready" }, items: [] },
    ],
  } as never;
  const named = await r1.drawNamedStates(screen, page, specs, html);
  const ready = named.find((n) => n.name === "probe-ready")!;
  const setup = named.find((n) => n.name === "probe-not-installed")!;
  assert.match(ready.out, /data-section="engine"/);
  assert.doesNotMatch(ready.out, /data-section="setup"/);
  assert.match(setup.out, /data-section="setup"/);
  assert.doesNotMatch(setup.out, /data-section="engine"/);
});

test("item 111: an R1 named state holding an action error, rendered after another state, keeps its error (the SSR visit end doesn't clear it); endVisit still clears it on leaving", async () => {
  const r1 = await import("./settings-kit/r1.test.helper");
  // @ts-expect-error untyped .mjs import
  const { importSsr } = await import("./align-card-ssr.mjs");
  const { endVisit } = await importSsr(new URL("../components/form/page.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const screen = await r1.loadR1Screen("general", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "VISIT_WORDS",
    actions: "VISIT_ACTIONS",
    states: "VISIT_STATES",
    rowDrawers: "OPTION_ROW_DRAWERS",
  });
  const specs = [{ screen: "general", label: "General", save: "immediate", settings: ["general.summary-line"] }] as never;
  const page = { screen: "general", sections: [{ id: "all", title: "All", items: [{ button: "general.check-now" }] }] } as never;
  const named = await r1.drawNamedStates(screen, page, specs, html);
  const held = named.find((n) => n.name === "visit-held")!;
  assert.ok(held.out.includes("r1: the press failed"), `the held action error isn't drawn after the SSR render: ${held.out}`);
  assert.equal((screen.actions?.["general.check-now"]! as import("../../shared/settings-kit").ButtonBinding).error()?.message, "r1: the press failed", "the action keeps its error across the named states' renders");
  // Leaving the screen still clears it (item 92 stays green): the visit's end is given the page's own actions.
  endVisit([], [screen.actions!["general.check-now"]!]);
  assert.equal((screen.actions?.["general.check-now"]! as import("../../shared/settings-kit").ButtonBinding).error(), null);
});

test("desk 2 (c): R1's named states tick once before each state's enter, so the previous render's deferred cleanup has run and can't wipe what the next state prepared", async () => {
  const r1 = await import("./settings-kit/r1.test.helper");
  const { renderToString } = await import("solid-js/web");
  const html = (f: () => unknown) => renderToString(f as never).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const screen = await r1.loadR1Screen("general", {
    component: new URL("./settings-kit/r1-options.test.helper.tsx", import.meta.url),
    words: "CLEANUP_WORDS",
    states: "CLEANUP_STATES",
  });
  const specs = [{ screen: "general", label: "General", save: "immediate", settings: ["general.summary-line"] }] as never;
  const page = { screen: "general", sections: [{ id: "all", title: "All", items: [{ view: "probe", parts: ["frame:general#intro"] }] }] } as never;
  const named = await r1.drawNamedStates(screen, page, specs, html);
  const held = named.find((n) => n.name === "cleanup-held")!;
  assert.ok(held.out.includes(">disposed,prepared<"), `the previous state's cleanup ran after the next state's enter: ${held.out}`);
  assert.ok(!held.out.includes("prepared,disposed"), "the prepared value was wiped by the previous state's deferred cleanup");
});

test("Outreach bug: R1's row name counts the whole label text, so Changed inside the label is red and outside it passes", async () => {
  const { rowNameOf } = await import("./settings-kit/r1.test.helper");
  const mark = '<span class="chip row-changed" aria-hidden="true"><i class="chip-dot" aria-hidden="true"></i>Changed</span><span class="visually-hidden" aria-hidden="true">Changed</span>';
  const inside = `<div class="field row-text" data-item="x"><label class="field-label" for="setting-x">Label ${mark}</label><input id="setting-x"></div>`;
  assert.equal(rowNameOf(inside, inside), "Label Changed Changed", "Changed inside the label leaks into the row's name: red");
  const outside = `<div class="field row-text" data-item="x"><div class="cluster"><label class="field-label" for="setting-x">Label</label>${mark}</div><input id="setting-x"></div>`;
  assert.equal(rowNameOf(outside, outside), "Label", "Changed outside the label: the row's name is the label alone");
  const legend = `<fieldset class="field row-choice" data-item="x"><legend class="field-label">Label ${mark}</legend></fieldset>`;
  assert.equal(rowNameOf(legend, legend), "Label Changed Changed", "Changed inside a legend leaks too");
  const legendOutside = `<fieldset class="field row-choice" data-item="x"><legend class="field-label">Label</legend>${mark}</fieldset>`;
  assert.equal(rowNameOf(legendOutside, legendOutside), "Label");
});

test("item 122: R1 checks a confirmBy action both ways: the asking state's lines are checked, and a null builder's press runs with no confirm drawn", async () => {
  const { confirmProblems } = await import("./settings-kit/r1.test.helper");
  const { createAction } = await import("./settings-kit/actions");
  const { plainCells } = await import("./settings-kit/cells");
  const transport = (async () => Response.json({})) as never;
  const decl = (await import("../../shared/settings/index")).SETTINGS["outreach.reconnect"];
  // A named state whose press asked nothing (the builder answered null): it ran, no confirm is open, and R1 has nothing to demand.
  const made = createAction(decl, async () => ({ status: "saved", notes: [] }), transport, plainCells, { question: () => null });
  let asked = 0;
  assert.deepEqual(await made.press(async () => (asked++, true)), { status: "saved", notes: [] });
  assert.equal(asked, 0);
  assert.equal(made.asking(), null, "null builder: no confirm open");
  const plain = '<div class="field row-button" data-row="outreach.reconnect" data-item="outreach.reconnect"><button type="button" class="button">Reconnect Now</button></div>';
  assert.deepEqual(confirmProblems("outreach", plain, [made]), []);
  // The asking state (the builder's lines): R1 checks every line and the group; a missing line or group is red.
  const lines = ["WhatsApp blocked this account.", "Reconnecting soon after a block can get the number banned for good; waiting a day or more is safer. Sending stays paused until you press Resume Sender too."];
  const blocked = createAction(decl, async () => ({ status: "saved", notes: [] }), transport, plainCells, { question: () => lines });
  void blocked.press(() => new Promise(() => {}));
  const good = `<div class="field row-button" data-row="outreach.reconnect" data-item="outreach.reconnect"><div class="confirm" role="group" aria-label="Reconnect Now?" data-item="outreach.reconnect#confirm"><p>${lines[0]}</p><p>${lines[1]}</p><div class="confirm-actions"><button type="button" class="button" data-item="outreach.reconnect#now">Reconnect Now</button><button type="button" class="button button-ghost" data-item="outreach.reconnect#cancel">Cancel</button></div></div></div>`;
  assert.deepEqual(confirmProblems("outreach", good, [blocked]), []);
  assert.deepEqual(confirmProblems("outreach", good.replace(`<p>${lines[0]}</p>`, ""), [blocked]), [`confirm outreach.reconnect: its question line "${lines[0]}" isn't drawn inside the confirm group`]);
  assert.deepEqual(confirmProblems("outreach", plain, [blocked]), ['confirm outreach.reconnect: its confirm group (role="group" marked outreach.reconnect#<part>) isn\'t drawn']);
});

test("item 65: R1 confirms an open confirm draws every question line, its own yes and cancel buttons, and a confirmAction labelled from its declaration", async () => {
  const { confirmProblems } = await import("./settings-kit/r1.test.helper");
  const { createAction } = await import("./settings-kit/actions");
  const { plainCells } = await import("./settings-kit/cells");
  const { action: declareAction } = await import("../../shared/settings/declare");
  const decl = declareAction({
    id: "general.probe-confirm-r1",
    label: "Restart Sova",
    confirm: "ignored",
    confirmBy: { module: "src/lib/restart.ts", name: "restartConfirmText" },
    effects: [{ context: "new-chats", when: "at-once", by: ["server/app.ts"] }],
  });
  const action = createAction(decl, async () => ({ status: "saved", notes: [] }), (async () => Response.json({})) as never, plainCells, { question: () => ["First line.", "Second line."] });
  void action.press(() => new Promise(() => {}));
  const good =
    '<div class="confirm" role="group" aria-label="Restart Sova?" data-item="general.probe-confirm-r1#confirm"><p>First line.</p><p>Second line.</p><div class="confirm-actions"><button type="button" class="button" data-item="general.probe-confirm-r1#now">Restart Sova</button><button type="button" class="button button-ghost" data-item="general.probe-confirm-r1#cancel">Cancel</button></div><div class="field row-button"><button type="button" class="button" data-item="general.check-now">Check Now</button></div></div>';
  assert.deepEqual(confirmProblems("general", good, [action]), [], "all lines, both buttons and the confirmAction labelled from its declaration pass");
  assert.deepEqual(confirmProblems("general", good.replace("<p>Second line.</p>", ""), [action]), ['confirm general.probe-confirm-r1: its question line "Second line." isn\'t drawn inside the confirm group']);
  assert.deepEqual(confirmProblems("general", good.replace(/data-item="general\.probe-confirm-r1#cancel"/, 'data-item="other"'), [action]), [
    "confirm general.probe-confirm-r1: draws 1 of its own buttons inside the confirm group (a yes button and a cancel button are expected)",
  ]);
  assert.deepEqual(confirmProblems("general", good.replace(">Check Now<", ">Check<"), [action]), [
    'confirm general.probe-confirm-r1: the action general.check-now inside the confirm isn\'t labelled from its declaration ("Check Now"): "Check"',
  ]);
  assert.deepEqual(confirmProblems("general", "<p>nothing</p>", [action]), ['confirm general.probe-confirm-r1: its confirm group (role="group" marked general.probe-confirm-r1#<part>) isn\'t drawn']);
  // No open confirm (nothing asking): no checks.
  assert.deepEqual(confirmProblems("general", "<p>nothing</p>", []), []);
});

test("item 187: R1's escape rule cancels every drawn confirm (innermost/latest first), stops the event, fires nothing, and lets a second Escape reach Settings", async () => {
  const { escapeProblems } = await import("./settings-kit/r1.test.helper");
  const { createAction } = await import("./settings-kit/actions");
  const { plainCells } = await import("./settings-kit/cells");
  const { action: declareAction } = await import("../../shared/settings/declare");
  const fired: string[] = [];
  const transport = (async () => {
    fired.push("transport");
    return Response.json({});
  }) as never;
  const open = (name: string) => {
    const decl = declareAction({ id: `general.probe-escape-${name}`, label: "Outer", confirm: "First?", effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }] });
    const action = createAction(decl, async () => { fired.push("run"); return { status: "saved", notes: [] }; }, transport, plainCells);
    void action.press(() => new Promise(() => {}));
    return { action, id: decl.id };
  };
  const confirm = (id: string, label: string, inner = "") =>
    `<div class="confirm" role="group" aria-label="${label}" data-item="${id}#confirm"><p>${label}</p><div class="confirm-actions"><button type="button" class="button" data-item="${id}#now">${label}</button><button type="button" class="button button-ghost" data-item="${id}#cancel">Cancel</button></div>${inner}</div>`;
  // Two open confirms nested: R1 closes the innermost/latest first, then the outer one; nothing fires and the
  // event stub is stopped (Settings' handler isn't reached), then a second Escape with the stack empty reaches Settings.
  const outer = open("outer");
  const inner = open("inner");
  const both = confirm(outer.id, "First?", confirm(inner.id, "Second?"));
  assert.deepEqual(escapeProblems("general", both, [outer.action, inner.action]), []);
  assert.equal(outer.action.asking(), null, "the outer confirm closed by Escape");
  assert.equal(inner.action.asking(), null, "the inner confirm closed by Escape");
  assert.deepEqual(fired, [], "nothing fired");
  // A drawn confirm with no Cancel or Keep control inside its group is red: Escape has nothing to cancel it as.
  const only = open("only");
  const noCancel = `<div class="confirm" role="group" aria-label="Only?" data-item="${only.id}#confirm"><p>Only?</p><button type="button" class="button" data-item="${only.id}#now">Only</button></div>`;
  assert.deepEqual(escapeProblems("general", noCancel, [only.action]), [`confirm ${only.id}#confirm: its drawn confirm has no Cancel or Keep control inside its group`]);
  // A screen's own confirm around a directly drawn ConfirmOptions (Extensions' remove confirm): Keep is its Cancel.
  const direct =
    '<div class="confirm exts-confirm" role="group" aria-label="Remove Notes"><p class="mcp-line" data-item="extensions.remove#confirm">Remove Notes?</p><div class="confirm-options"><label class="confirm-option" data-item="extensions.remove#delete-data"><input type="checkbox"><span class="confirm-option-label">Also delete its data</span></label></div><div class="button-row exts-confirm-actions"><div class="field row-button" data-item="extensions.remove#confirm-button"><button type="button" class="button button-destructive">Remove Notes</button></div><button type="button" class="button button-sm button-ghost" data-item="extensions.remove#keep">Keep</button></div></div>';
  assert.deepEqual(escapeProblems("extensions", direct, []), []);
  const withoutKeep = direct.replace(/<button[^>]*data-item="extensions\.remove#keep"[^>]*>Keep<\/button>/, "");
  assert.deepEqual(escapeProblems("extensions", withoutKeep, []), ["confirm extensions.remove#confirm: its drawn confirm has no Cancel or Keep control inside its group"]);
  // A screen's wrapper binding whose asking() reads an inner kit binding (Voice's live-confirm wrapper) still passes:
  // Escape cancels the drawn confirm; R1's string render can't settle the wrapper's inner ask, and nothing fires.
  const wrapped = open("wrapped");
  const wrapper = {
    ...wrapped.action,
    asking: () => {
      const a = wrapped.action.asking();
      return a
        ? {
            ...a,
            get question() {
              return "Wrapped?";
            },
          }
        : null;
    },
  };
  assert.deepEqual(escapeProblems("general", confirm(wrapper.decl.id, "Wrapped?"), [wrapper]), []);
  // No drawn confirm: no checks.
  assert.deepEqual(escapeProblems("general", "<p>nothing</p>", []), []);
});

test("item 93: R1 checks a switch list's item switches: marked <id>#<item>, named by the declaration's filled template, and at least one sample item drawn", async () => {
  const { filledTemplateMatches, formsOver, isSwitchList, switchListProblems } = await import("./settings-kit/r1.test.helper");
  const decl = declOf("models.providers-off")!;
  assert.equal(isSwitchList(decl), true, "a list whose label is a template is a switch list");
  assert.equal(isSwitchList(declOf("decisions.exclusions")!), false, "a list with a plain label is no switch list");
  assert.ok(filledTemplateMatches("Enable <provider>", "Enable Z.ai"));
  assert.ok(!filledTemplateMatches("Enable <provider>", "Enable <provider>"), "the literal placeholder is not a filled template");
  assert.ok(!filledTemplateMatches("Enable <provider>", "Enable "), "a blank fill is not a filled template");
  const spec = {
    screen: "models",
    label: "Models",
    save: "staged",
    settings: ["models.providers-off"],
    read: async () => ({ values: { "models.providers-off": [] } }),
    write: async () => ({ ok: true, read: { values: { "models.providers-off": [] } } }),
  } as never;
  const formWith = (key: string, label: string) => {
    const form = formsOver([spec])[0]!;
    form.part("models.providers-off" as never, { key, label, kind: "switch", read: () => true, toValue: (_w: unknown, on: unknown) => (on ? [] : [key]) } as never);
    return form;
  };
  const row = (key: string, label: string) =>
    `<div class="field setrow row-switch" data-item="models.providers-off#${key}"><label class="toggle toggle-switch spread"><span class="toggle-text"><span class="toggle-title">${label}</span></span><input type="checkbox" role="switch" id="setting-models.providers-off#${key}" checked><span class="toggle-box" aria-hidden="true"></span></label></div>`;
  const decls = [decl];
  assert.deepEqual(switchListProblems("models", [{ out: row("zai", "Enable Z.ai"), forms: [formWith("zai", "Enable Z.ai")] }], decls), [], "an item switch marked models.providers-off#zai and named Enable Z.ai passes");
  assert.deepEqual(switchListProblems("models", [{ out: row("zai", "Enable Z.ai"), forms: [formWith("groq", "Turn Groq off")] }], decls), [
    'models.providers-off#groq: its label "Turn Groq off" isn\'t the declared template "Enable <provider>" filled in',
  ]);
  assert.deepEqual(switchListProblems("models", [{ out: row("zai", "Turn Z.ai off"), forms: [formWith("zai", "Enable Z.ai")] }], decls), [
    'models.providers-off#zai: named "Turn Z.ai off", not the declared template "Enable <provider>" filled in',
  ]);
  assert.deepEqual(switchListProblems("models", [{ out: "<div></div>", forms: [formWith("zai", "Enable Z.ai")] }], decls), [
    "models.providers-off: no sample item switch is drawn (at least one <id>#<item> switch is expected)",
  ]);
  // Item 93's parity mark rule: the item marks stand for the setting's mark; no item mark leaves the item missing.
  const items: [string, ParityItem][] = [["MOD-016", { to: "models.providers-off", text: 'Switch "Enable <provider>"' }]];
  assert.deepEqual(missingMarks("models", items, new Set(["models.providers-off#zai"]), {}, new Set(), [], new Set(), new Set(["models.providers-off"])), []);
  assert.deepEqual(missingMarks("models", items, new Set(), {}, new Set(), [], new Set(), new Set(["models.providers-off"])), ["MOD-016 → models.providers-off"]);
});


test("item 145: R1's off-before-read and reading-line rules skip view-only local buttons only when registered (file + name) and carrying data-local", async () => {
  const { beforeReadProblems, readingLineProblems, isLocalButton } = await import("./settings-kit/r1.test.helper");
  const file = "src/components/HelpPopover.tsx";
  const REG = [{ file, name: "How memory works", why: "the ? opener of Memory's help card" }];
  const source = (f: string) => (f === file ? `<button type="button" data-local="How memory works">?</button>` : null);
  const local = `<button type="button" data-local="How memory works">?</button>`;
  const unregistered = `<button type="button" data-local="Close memory help">Close</button>`;
  const plain = `<button type="button">Plain</button>`;
  const offLocal = `<button type="button" data-local="How memory works" disabled>?</button>`;
  const lineId = "settings-memory-not-read";
  // A registered local button (its file + name in the registry, data-local on the tag, the file draws that literal
  // button) stays on before the read and passes; it may be off while reading without naming the page's line.
  assert.equal(isLocalButton(local, REG, source), true);
  assert.deepEqual(beforeReadProblems(`<div>${local}</div>`, REG, source), []);
  assert.deepEqual(readingLineProblems(`<div>${offLocal}</div>`, lineId, REG, source), []);
  // A data-local button with no registry entry is still red: never skipped on data-local alone.
  assert.equal(isLocalButton(unregistered, REG, source), false);
  assert.deepEqual(beforeReadProblems(unregistered, REG, source), [`<button type="button" data-local="Close memory help">`]);
  assert.deepEqual(readingLineProblems(`<button type="button" data-local="Close memory help" disabled>Close</button>`, lineId, REG, source), [
    `<button type="button" data-local="Close memory help" disabled>`,
  ]);
  // A plain control on before the read is red; off while reading it must name the page's "Not read yet." line.
  assert.deepEqual(beforeReadProblems(plain, REG, source), [`<button type="button">`]);
  assert.deepEqual(readingLineProblems(plain, lineId, REG, source), []);
  assert.deepEqual(readingLineProblems(`<button type="button" disabled>Plain</button>`, lineId, REG, source), [`<button type="button" disabled>`]);
  assert.deepEqual(readingLineProblems(`<button type="button" disabled aria-describedby="${lineId}">Plain</button>`, lineId, REG, source), []);
  // An entry whose file doesn't draw that literal data-local button, or whose why is blank, skips nothing.
  assert.equal(isLocalButton(local, REG, () => `<button type="button" data-local="Other">x</button>`), false);
  assert.equal(isLocalButton(local, [{ ...REG[0]!, why: " " }], source), false);
  assert.equal(isLocalButton(local, [], source), false);
  // The registry is shared data: server/form-inventory.test.ts imports the same array from the DOM-free helper, never a copy.
  const inv = readFileSync(new URL("../../server/form-inventory.test.ts", import.meta.url), "utf8");
  assert.match(inv, /import \{[^}]*\bLOCAL_BUTTONS\b[^}]*\} from "\.\.\/src\/lib\/settings-kit\/local-buttons\.test\.helper"/);
  const { LOCAL_BUTTONS } = await import("./settings-kit/local-buttons.test.helper");
  assert.ok(Array.isArray(LOCAL_BUTTONS));
});


test("item 150: R1's reading rules skip registered view-only local inputs too, but never an unregistered or setting-bound one", async () => {
  const { beforeReadProblems, readingLineProblems, isLocalButton } = await import("./settings-kit/r1.test.helper");
  const file = "src/components/ModelsSearch.tsx";
  const REG = [{ file, name: "Search models and providers", kind: "input" as const, why: "view-only: filters the list; changes no setting, sends no write" }];
  const searchSource = `<SearchField label="Search models and providers" data-local="Search models and providers" value={props.source.query()} onInput={(v) => props.source.setQuery(v)} />`;
  const source = (f: string) => (f === file ? searchSource : null);
  const local = `<input type="search" class="input" data-local="Search models and providers" value="q">`;
  const offLocal = `<input type="search" class="input" data-local="Search models and providers" value="q" disabled>`;
  const lineId = "settings-models-not-read";
  // A registered view-only input is usable while reading: on before the read passes, and off while reading it may stay
  // off without naming the page's line (as a registered local button does, item 145).
  assert.equal(isLocalButton(local, REG, source), true);
  assert.deepEqual(beforeReadProblems(`<div>${local}</div>`, REG, source), []);
  assert.deepEqual(readingLineProblems(`<div>${offLocal}</div>`, lineId, REG, source), []);
  // Never on data-local alone: an unregistered input, or a button entry of the same name, skips nothing.
  const unregistered = `<input type="search" class="input" data-local="Filter models" value="q">`;
  assert.equal(isLocalButton(unregistered, REG, source), false);
  assert.deepEqual(beforeReadProblems(unregistered, REG, source), [unregistered]);
  assert.deepEqual(readingLineProblems(`<input type="search" class="input" data-local="Filter models" value="q" disabled>`, lineId, REG, source), [
    `<input type="search" class="input" data-local="Filter models" value="q" disabled>`,
  ]);
  const buttonEntry = [{ file, name: "Search models and providers", why: "a button of the same name" }];
  assert.equal(isLocalButton(local, buttonEntry, source), false);
  assert.deepEqual(beforeReadProblems(local, buttonEntry, source), [local]);
  // A registered input whose file is bound to a setting (a field binding or a form write) is never skipped.
  const boundSource = `<SearchField label="Search models and providers" data-local="Search models and providers" value={field.text()} onInput={(v) => field.input(v)} />`;
  const bound = (f: string) => (f === file ? boundSource : null);
  assert.equal(isLocalButton(local, REG, bound), false);
  assert.deepEqual(beforeReadProblems(local, REG, bound), [local]);
  assert.deepEqual(readingLineProblems(offLocal, lineId, REG, bound), [offLocal]);
  // An entry whose file doesn't draw the literal input, or whose why is blank, skips nothing.
  assert.equal(isLocalButton(local, REG, () => `<SearchField label="X" data-local="Other" />`), false);
  assert.equal(isLocalButton(local, [{ ...REG[0]!, why: " " }], source), false);
});

test("item 75: R1 checks a hideLabel text row draws its label visually hidden and keeps its name; a visible label, or a hidden one without hideLabel, is red", async () => {
  const { hideLabelProblems, rowNameOf } = await import("./settings-kit/r1.test.helper");
  const page = (copy: unknown) => ({ screen: "overseer", sections: [{ id: "notes", items: [{ row: "overseer.notes", copy }] }] }) as never;
  const visible = '<div class="row-text" data-item="overseer.notes"><div class="field settings-field"><label class="field-label" for="setting-overseer.notes">Standing notes</label><textarea id="setting-overseer.notes"></textarea></div></div>';
  const hidden = '<div class="row-text" data-item="overseer.notes"><div class="field settings-field"><label class="visually-hidden" for="setting-overseer.notes">Standing notes</label><textarea id="setting-overseer.notes"></textarea></div></div>';
  assert.deepEqual(hideLabelProblems(hidden, page({ hideLabel: true })), []);
  assert.equal(rowNameOf(hidden, hidden), "Standing notes", "the visually hidden label still names the row");
  assert.deepEqual(hideLabelProblems(visible, page({ hideLabel: true })), [
    "overseer.notes: a hideLabel text row draws a visible label",
    "overseer.notes: a hideLabel text row keeps no visually-hidden label for its name",
  ]);
  assert.deepEqual(hideLabelProblems(visible, page({})), []);
  assert.deepEqual(hideLabelProblems(hidden, page({})), ["overseer.notes: a text row without hideLabel draws its label visually hidden"]);
});

test("item 164: R1 checks a model row's hidden legend (copy.hideLabel) and that its visible name is drawn once; the legend beside a repeating switch label is twice", async () => {
  const { hideLabelProblems, rowNameOf } = await import("./settings-kit/r1.test.helper");
  const page = (copy: unknown) => ({ screen: "summaries", sections: [{ id: "titles", items: [{ row: "summaries.titles-fallback", copy }] }] }) as never;
  const row = (legend: string) =>
    `<fieldset class="field picker row-model" data-item="summaries.titles-fallback">${legend}<div class="row-none"><label class="toggle toggle-switch spread" data-item="summaries.titles-fallback#none"><span class="toggle-text"><span class="toggle-title">Fallback</span></span><span class="toggle-box" aria-hidden="true"></span></label></div><div class="picker-grid" data-item="summaries.titles-fallback#model"><select id="setting-summaries.titles-fallback-backend"></select></div></fieldset>`;
  const hidden = row('<legend class="visually-hidden">Fallback</legend>');
  const shown = row('<legend class="field-label">Fallback</legend>');
  const twice = 'summaries.titles-fallback: its visible name "Fallback" is drawn 2 times (a model row\'s none switch repeats the legend; set copy.hideLabel)';
  assert.deepEqual(hideLabelProblems(hidden, page({ picker: "worker", hideLabel: true })), [], "a hideLabel model row's legend is visually hidden and the switch label is the one visible name");
  assert.equal(rowNameOf(hidden, hidden), "Fallback", "the visually hidden legend still names the row");
  assert.deepEqual(hideLabelProblems(shown, page({ picker: "worker" })), [twice], "a visible legend beside the repeating switch label draws the name twice");
  assert.deepEqual(hideLabelProblems(shown, page({ picker: "worker", hideLabel: true })), [
    "summaries.titles-fallback: a hideLabel model row draws a visible legend",
    "summaries.titles-fallback: a hideLabel model row keeps no visually-hidden legend for its name",
    twice,
  ]);
  assert.deepEqual(hideLabelProblems(hidden, page({ picker: "worker" })), ["summaries.titles-fallback: a model row without hideLabel draws its legend visually hidden"]);
});

test("item 171: beforeReadProblems skips an exclusive fold summary only when fold-view.tsx literally draws the marker with class fold-summary; R1 reds a disabled exclusive summary", async () => {
  const { beforeReadProblems, exclusiveFoldProblems, isLocalButton } = await import("./settings-kit/r1.test.helper");
  const plain = '<button type="button" class="fold-summary sec-fold" aria-expanded="false" data-local="Fold">Fold</button>';
  assert.equal(isLocalButton(/<button[^>]*>/.exec(plain)![0]), true, "a plain fold's summary is a registered view-only local button");
  assert.deepEqual(beforeReadProblems(plain), []);
  const exclusive = '<button type="button" class="fold-summary group-fold" aria-expanded="false" data-fold="exclusive">Providers</button>';
  const tag = /<button[^>]*>/.exec(exclusive)![0];
  assert.deepEqual(beforeReadProblems(exclusive), [], "the kit's exclusive fold summary stays usable while reading");
  assert.deepEqual(beforeReadProblems(exclusive, undefined, () => null), [tag], "without the source drawing it, an exclusive marker is an unregistered control on before read");
  assert.deepEqual(beforeReadProblems(exclusive, undefined, (f) => (f === "src/components/form/fold-view.tsx" ? '<button data-fold="exclusive">x</button>' : null)), [tag], "the marker without class fold-summary is not enough");
  assert.deepEqual(beforeReadProblems(exclusive, undefined, (f) => (f === "src/components/form/fold-view.tsx" ? '<button class={`fold-summary ${cls}`} data-fold="exclusive">x</button>' : null)), []);
  const off = '<button type="button" class="fold-summary group-fold" disabled data-fold="exclusive" aria-expanded="false">Providers</button>';
  assert.deepEqual(exclusiveFoldProblems(off), [/<button[^>]*>/.exec(off)![0]], "an exclusive fold summary drawn while reading is red when disabled");
  assert.deepEqual(exclusiveFoldProblems(exclusive), []);
});

test("item 185: foldSummaryProblems names every declared fold whose summary is missing or disabled while reading (folded sections and groups, plain or exclusive, nested groups at their data-fold-group path), and skips a section hidden by its own conditions", async () => {
  const { declaredFoldsOf, foldSummaryProblems } = await import("./settings-kit/r1.test.helper");
  const page = {
    screen: "alignment",
    sections: [
      {
        id: "a",
        fold: { summary: "Alpha" },
        items: [{ group: "Inner", fold: { summary: "Inner", exclusive: { field: "alignment.style", value: "pm" } }, items: [{ group: "Nested", fold: { summary: "Nested" }, items: [] }] }],
      },
      { id: "b", fold: { summary: "Beta" }, when: { setting: "alignment.style", equals: "pm" }, items: [] },
    ],
  } as never;
  assert.deepEqual(
    declaredFoldsOf(page).map((f) => `${f.kind}:${f.where}:${f.sectionId}:${f.exclusive}`),
    ["section:a:a:false", "group:a/0:a:true", "group:a/0.0:a:false", "section:b:b:false"],
    "declared folds: folded sections and groups in page order, nested groups at their data-fold-group path",
  );
  const section = (id: string, summary: string, attrs: string, extra = "") =>
    `<section class="sec" data-section="${id}"><div class="sec-head"><button type="button" class="fold-summary sec-fold" ${attrs}><span class="fold-summary-text">${summary}</span></button></div>${extra}</section>`;
  const group = (path: string, summary: string, attrs: string) =>
    `<fieldset class="field row-group fold-group" data-fold-group="${path}"><legend class="legend"><button type="button" class="fold-summary group-fold" ${attrs}><span class="fold-summary-text">${summary}</span></button></legend></fieldset>`;
  const good = section("a", "Alpha", 'data-local="Fold"') + group("a/0", "Inner", 'data-fold="exclusive"') + group("a/0.0", "Nested", 'data-local="Fold"');
  assert.deepEqual(foldSummaryProblems(page, good, new Set(["b"])), [], "every declared summary present and usable passes; the hidden section b is skipped");
  assert.deepEqual(
    foldSummaryProblems(page, good).map((p) => p.split(":")[0]),
    ['fold "Beta" (b)'],
    "without the hidden skip, the conditioned folded section is named as missing",
  );
  assert.deepEqual(foldSummaryProblems(page, "", new Set(["b"])).map((p) => p.split(":")[0]), ['fold "Alpha" (a)', 'fold "Inner" (a/0)', 'fold "Nested" (a/0.0)'], "a hidden folds render names every fold it hides");
  const plainOff = good.replace('class="fold-summary sec-fold" data-local="Fold"', 'class="fold-summary sec-fold" data-local="Fold" disabled');
  assert.deepEqual(foldSummaryProblems(page, plainOff, new Set(["b"])).map((p) => p.split(":")[0]), ['fold "Alpha" (a)'], "a disabled plain fold summary is red, naming the fold");
  const exclusiveOff = good.replace('class="fold-summary group-fold" data-fold="exclusive"', 'class="fold-summary group-fold" data-fold="exclusive" disabled');
  assert.deepEqual(foldSummaryProblems(page, exclusiveOff, new Set(["b"])).map((p) => p.split(":")[0]), ['fold "Inner" (a/0)'], "a disabled exclusive fold summary is red, naming the fold");
  const wrongWords = good.replace('<span class="fold-summary-text">Nested</span>', '<span class="fold-summary-text">Other</span>');
  assert.ok(foldSummaryProblems(page, wrongWords, new Set(["b"])).some((p) => p.startsWith('fold "Nested" (a/0.0)') && p.includes("doesn't say")), "a summary that doesn't say the fold's words is red");
});

test("item 75: R1 checks a section's head reset is drawn inside the section head with its mark and label", async () => {
  const { sectionResetProblems } = await import("./settings-kit/r1.test.helper");
  const page = { screen: "overseer", sections: [{ id: "q", title: "Quick actions", reset: { settings: ["overseer.quick-actions"], label: "Reset to Defaults", part: "overseer.quick-actions#reset" }, items: [] }] } as never;
  const good =
    '<section class="sec" data-section="q"><div class="sec-head"><div class="cluster"><h3 class="sec-title">Quick actions</h3><div class="cluster" data-item="overseer.quick-actions#reset"><button type="button" class="button button-ghost">Reset to Defaults</button></div></div><span class="sec-scope scope"></span></div></section>';
  assert.deepEqual(sectionResetProblems("overseer", page, good), []);
  const body =
    '<section class="sec" data-section="q"><div class="sec-head"><h3 class="sec-title">Quick actions</h3></div><div class="sec-body"><div class="cluster" data-item="overseer.quick-actions#reset"><button type="button">Reset to Defaults</button></div></div></section>';
  assert.deepEqual(sectionResetProblems("overseer", page, body), [
    "q: its head reset (overseer.quick-actions#reset) isn't drawn inside the section head",
    'q: its head reset doesn\'t say "Reset to Defaults" in the section head',
  ]);
  assert.deepEqual(sectionResetProblems("overseer", page, '<section class="sec" data-section="q"></section>'), ["q: a section with a head reset draws no section head"]);
  assert.deepEqual(sectionResetProblems("overseer", page, '<section class="sec" data-section="other"></section>'), [], "a section not drawn in this render is checked in its own state");
});

test("item 71: R1 checks a number row's after mark carries the text of the view or fact it names", async () => {
  const { afterProblems } = await import("./settings-kit/r1.test.helper");
  const page = { screen: "overseer", sections: [{ id: "limits", items: [{ row: "overseer.running-at-once", copy: { after: "running-now" } }] }] } as never;
  const row = '<div class="row-number" data-item="overseer.running-at-once"><input><span class="row-after" data-item="overseer.running-at-once#after">Now: 3 of 10 running.</span></div>';
  const text = (name: string) => (name === "running-now" ? "Now: 3 of 10 running." : null);
  assert.deepEqual(afterProblems("overseer", page, row, text), []);
  assert.deepEqual(afterProblems("overseer", page, row.replace(' data-item="overseer.running-at-once#after"', ""), text), ["overseer.running-at-once: its after mark overseer.running-at-once#after isn't drawn"]);
  assert.deepEqual(afterProblems("overseer", page, row.replace("3 of 10", "4 of 10"), text), ['overseer.running-at-once: its after mark doesn\'t carry the view\'s text "Now: 3 of 10 running." (drew "Now: 4 of 10 running.")']);
  assert.deepEqual(afterProblems("overseer", page, row, () => null), ["overseer.running-at-once: names the after view or fact running-now, which the page doesn't draw"]);
  const empty = '<div class="row-number" data-item="overseer.running-at-once"><input><span class="row-after" data-item="overseer.running-at-once#after"></span></div>';
  assert.deepEqual(afterProblems("overseer", page, empty, () => ""), [], "a view that says nothing draws an empty after mark");
  assert.deepEqual(afterProblems("overseer", page, row, () => ""), ['overseer.running-at-once: its after view said nothing, but the after mark draws "Now: 3 of 10 running."']);
  assert.deepEqual(afterProblems("overseer", page, "", text), [], "a row not drawn in this state is checked in its own state");
});

test("item 66: R1 checks a number row's repair mark wraps its box only where copy asks for repair on blur", async () => {
  const { repairProblems } = await import("./settings-kit/r1.test.helper");
  const page = (copy: Record<string, unknown> = {}) => ({ screen: "general", sections: [{ id: "a", items: [{ row: "general.recent-count", copy }] }] }) as never;
  const repair = page({ repairOnBlur: { announce: "Recent shows {n} sessions." } });
  const row = '<div class="row-number" data-item="general.recent-count"><input id="setting-general.recent-count"></div>';
  const wrapped = '<div data-item="general.recent-count#repair"><div class="row-number" data-item="general.recent-count"><input id="setting-general.recent-count"></div></div>';
  assert.deepEqual(repairProblems(repair, wrapped), [], "the repair mark wraps the row's box");
  assert.deepEqual(repairProblems(repair, row), ["general.recent-count: its repair mark general.recent-count#repair isn't drawn"]);
  assert.deepEqual(repairProblems(repair, wrapped.replace("<input id=\"setting-general.recent-count\">", "")), ["general.recent-count: its repair mark general.recent-count#repair doesn't wrap its box"]);
  assert.deepEqual(repairProblems(page(), wrapped), ["general.recent-count: draws a repair mark general.recent-count#repair but its copy has no repairOnBlur"]);
  assert.deepEqual(repairProblems(page(), row), [], "a row without repairOnBlur draws no repair mark");
  assert.deepEqual(repairProblems(repair, ""), [], "a row not drawn in this state is checked in its own state");
});

test("item 67: R1 checks a choice row's choicesFrom view's choices are the ones drawn, with labels, hint and an outside stored value raw and selected", async () => {
  const { choicesFromDrawnProblems } = await import("./settings-kit/r1.test.helper");
  const source = (name: string) => (name === "offers" ? [{ value: "pm", label: "Project manager", hint: "Plans as a PM." }, { value: "simplified", label: "Simplified" }] : null);
  const card = (part: string, inner: string, checked = false) => `<label class="choice" data-item="alignment.style#${part}"><input type="radio"${checked ? " checked" : ""}><span class="choice-title">${inner}</span></label>`;
  const row = (inner: string) => `<fieldset class="field row-choice" data-item="alignment.style">${inner}</fieldset>`;
  const pmCard = card("pm", 'Project manager<span class="choice-desc">Plans as a PM.</span>', true);
  const both = row(pmCard + card("simplified", "Simplified"));
  const t = (value: unknown) => [{ id: "alignment.style", name: "offers", value }];
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), both, source), []);
  assert.deepEqual(choicesFromDrawnProblems(t("simplified"), both, source), [], "every choice in the list is drawn; no outside option");
  // Missing option and a card without its hint.
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), row(card("pm", "Project manager")), source), [
    'alignment.style#pm: card doesn\'t carry its hint "Plans as a PM." from offers',
    'alignment.style#simplified: doesn\'t draw the choicesFrom view offers\'s option "Simplified"',
  ]);
  // Wrong label and an extra option the view doesn't hold.
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), row(card("pm", "Wrong") + card("simplified", "Simplified") + card("bogus", "Bogus")), source), [
    'alignment.style#pm: option says "Wrong", not the view offers\'s "Project manager"',
    'alignment.style#pm: card doesn\'t carry its hint "Plans as a PM." from offers',
    'alignment.style#bogus: draws an option the view offers doesn\'t hold',
  ]);
  // Missing view.
  assert.deepEqual(choicesFromDrawnProblems([{ id: "alignment.style", name: "nope", value: "pm" }], both, source), ["alignment.style: names the choicesFrom view nope, which the page doesn't draw"]);
  // A stored value outside the list: raw text, selected; missing, unselected or relabelled is red.
  const pmCardOff = card("pm", 'Project manager<span class="choice-desc">Plans as a PM.</span>');
  const outside = row(pmCardOff + card("simplified", "Simplified") + card("outside", "legacy", true));
  assert.deepEqual(choicesFromDrawnProblems(t("legacy"), outside, source), []);
  assert.deepEqual(choicesFromDrawnProblems(t("legacy"), row(pmCardOff + card("simplified", "Simplified")), source), ['alignment.style#outside: the stored value "legacy" outside the view offers\'s list isn\'t drawn']);
  assert.deepEqual(choicesFromDrawnProblems(t("legacy"), outside.replace(" checked", ""), source), ['alignment.style#outside: the stored value "legacy" outside the list isn\'t selected']);
  assert.deepEqual(choicesFromDrawnProblems(t("legacy"), outside.replace(">legacy<", ">Legacy label<"), source), ['alignment.style#outside: the value outside the list is labelled "Legacy label", not its raw text "legacy"']);
  // A select row: options marked and selected.
  const select = (inner: string) => row(`<select>${inner}</select>`);
  const options = select('<option data-item="alignment.style#pm" selected>Project manager</option><option data-item="alignment.style#simplified">Simplified</option>');
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), options, source), []);
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), options.replace(" selected", ""), source), [], "a selected check is on cards; select rows are checked by option marks");
  // A row not drawn in this render is checked in its own state.
  assert.deepEqual(choicesFromDrawnProblems(t("pm"), "", source), []);
});
