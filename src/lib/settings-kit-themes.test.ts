// Run: pnpm test -- src/lib/settings-kit-themes.test.ts
// Settings → Themes on the Settings kit: its one immediate form over the three browser stores
// (src/lib/settings-forms/themes.ts), the live wiring factory the screen and these tests share
// (src/lib/themes-screen.tsx), and the page (src/lib/settings-pages/themes.ts) string-rendered by the kit's PageView
// (src/components/form/page.tsx) for its sections, hints, read-only cards and font rows. Every parity item of the
// screen is checked by the generated R1 render test (src/lib/settings-kit-r1-themes.test.ts).
// Time (R6): first run in a fresh checkout compiles the kit's TSX for Solid's SSR build (0.5-1 s); later runs reuse
// .cache/settings-kit-ssr by content hash (about 0.3-0.9 s fresh on a quiet machine, up to 1.9 s under heavy load, the compile included).
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ThemeList } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { THEMES_FORM, FORMS } from "./settings-forms/themes";
import { PAGE } from "./settings-pages/themes";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { compileSsr, elementsOf, loadR1Screen, textOf } from "./settings-kit/r1.test.helper";
import { themesActions, announcementsFor, themeList, themeListError, noteThemeList, noteThemeListError, resetThemeList } from "./themes-source";
import { activeThemeId, clearTheme, clearTypography, droppedTheme, readThemeRecord, setTextSize, setTypography, textSize, themeMode, typography } from "./theme";
import { announcement, unannounce } from "./ui-state";
import { attrs, DARK_BUILTIN, DRACULA, LIGHT_BUILTIN, listOf, NEON_BROKEN, SOLAR, store, styles, THEMES_DIR } from "./themes-fixtures.test.helper";
import "./settings-kit/all-declarations.test.helper";

const screen = await loadR1Screen("themes", {
  component: new URL("./settings-kit-r1-themes.test.helper.tsx", import.meta.url),
  words: "THEMES_WORDS",
  views: "THEMES_VIEWS",
  editors: "THEMES_EDITORS",
  rowDrawers: "THEMES_ROW_DRAWERS",
  facts: "THEMES_FACTS",
  actions: "THEMES_ACTIONS",
});
const { themesScreen: screenOf } = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./themes-screen.tsx", import.meta.url)))).href)) as typeof import("./themes-screen");
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

let served: ThemeList | string = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR]);
const transport: Transport = async (path) => {
  if (path === "/api/themes") return typeof served === "string" ? Response.json({ error: served }, { status: 500 }) : Response.json(served);
  return new Response("no route", { status: 404 });
};

/** Back on the starting setup: nothing stored, no list, no list error, Dark with built-ins, Medium. */
function fresh(): void {
  clearTheme();
  clearTypography();
  setTextSize("medium");
  resetThemeList();
  store.clear();
  styles.clear();
  attrs.clear();
}

async function loaded() {
  const form = createForm(THEMES_FORM, transport, plainCells);
  await form.load();
  assert.equal(form.loadError(), null);
  return form;
}

const pick = (form: ReturnType<typeof createForm<any>>, id: string, value: unknown) => (form.field(id as never) as unknown as { pick(v: unknown): void }).pick(value);
/** The screen's own parts over a form (or over a test's own actions), made once each: the file count is read once. */
const made = new WeakMap<object, ReturnType<typeof screenOf>>();
const render = (form: ReturnType<typeof createForm<any>>, own?: ReturnType<typeof themesActions>["actions"]) => {
  const key = own ?? form;
  const parts = made.get(key) ?? screenOf([form], transport, own ? { actions: own } : {});
  made.set(key, parts);
  return html(() => screen.PageView({ page: PAGE, forms: [form], words: screen.words, views: parts.views, editors: screen.editors, rowDrawers: screen.rowDrawers, facts: parts.facts, actions: parts.actions } as never));
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test("one immediate form holds the six browser values; nothing stored reads as Dark, both built-ins, the theme's fonts and Medium", async () => {
  fresh();
  const form = await loaded();
  assert.deepEqual(
    THEMES_FORM.settings.map((id) => form.field(id as never).value()),
    ["dark", null, null, null, null, "medium"],
  );
  assert.equal(FORMS.length, 1);
  assert.equal(store.size, 0, "a read writes nothing");
});

test("an older single-theme record (its id and base keys) becomes its base's pick and mode, and the next theme save writes v2", async () => {
  fresh();
  store.set("sova:theme", JSON.stringify({ id: "solar", base: "light", tokens: { surface: "#fafaf0" } }));
  const form = await loaded();
  assert.equal(form.field("themes.mode" as never).value(), "light");
  assert.deepEqual(form.field("themes.light" as never).value(), { id: "solar", base: "light", tokens: { surface: "#fafaf0" } });
  assert.equal(form.field("themes.dark" as never).value(), null);
  pick(form, "themes.mode", "dark");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(JSON.parse(store.get("sova:theme")!), {
    v: 2,
    mode: "dark",
    light: { id: "solar", base: "light", tokens: { surface: "#fafaf0" } },
    dark: null,
  });
  assert.deepEqual(readThemeRecord().light, { id: "solar", base: "light", tokens: { surface: "#fafaf0" } });
  assert.equal(readThemeRecord().mode, "dark");
});

test("each save writes only its own browser key, keeps its neighbours, and applies the change at once", async () => {
  fresh();
  const form = await loaded();
  pick(form, "themes.mode", "light");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.light", { id: "solar", base: "light", tokens: { surface: "#fafaf0" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.dark", { id: "night", base: "dark", tokens: { surface: "#101018" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.text-font", "inter");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.code-font", "fira-code");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.text-size", "large");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.deepEqual(JSON.parse(store.get("sova:theme")!), {
    v: 2,
    mode: "light",
    light: { id: "solar", base: "light", tokens: { surface: "#fafaf0" } },
    dark: { id: "night", base: "dark", tokens: { surface: "#101018" } },
  });
  assert.deepEqual(JSON.parse(store.get("sova:typography")!), { text: "inter", mono: "fira-code" });
  assert.equal(store.get("sova:text-size"), "large");
  assert.equal(themeMode(), "light");
  assert.equal(activeThemeId(), "solar");
  assert.deepEqual(typography(), { text: "inter", mono: "fira-code" });
  assert.equal(textSize(), "large");
  assert.equal(styles.get("--color-surface"), "#fafaf0");
  assert.match(styles.get("--font-body") ?? "", /^"Inter"/);
  assert.equal(styles.get("--fs-body"), "15.5px");
  // Text size back to Medium removes its key and touches neither of the other two stores.
  pick(form, "themes.text-size", "medium");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  assert.equal(store.has("sova:text-size"), false);
  assert.deepEqual(JSON.parse(store.get("sova:typography")!), { text: "inter", mono: "fira-code" });
  assert.equal(JSON.parse(store.get("sova:theme")!).mode, "light");
});

test("a malformed value sent to the write is refused in the screen's words and nothing is stored", async () => {
  fresh();
  const freshRead = await THEMES_FORM.read(transport);
  const bads: [string, unknown, RegExp][] = [
    ["themes.mode", "sepia", /Appearance must be Light, Dark, or Auto\./],
    ["themes.light", { id: "nord", base: "dark", tokens: {} }, /Light theme must be a light theme\./],
    ["themes.dark", { id: "", base: "dark", tokens: {} }, /Dark theme must name a theme\./],
    ["themes.dark", { id: "nord", base: "dark", tokens: { bg: 3 } }, /Dark theme's colours must be a map of colour values\./],
    ["themes.text-font", "comic-sans", /Text must be one of the listed fonts\./],
    ["themes.code-font", "inter", /Code must be one of the listed fonts\./],
    ["themes.text-size", "huge", /Text size must be Small, Medium, or Large\./],
  ];
  for (const [id, value, why] of bads) {
    const out = await THEMES_FORM.write(transport, { ...freshRead.values, [id]: value } as never, freshRead);
    assert.equal(out.ok, false, `${id}: ${JSON.stringify(value)} was accepted`);
    if (!out.ok) {
      assert.equal(out.outcome, "refused");
      assert.equal(out.setting, id);
      assert.match(out.message, why);
    }
    assert.equal(store.size, 0, `${id}: a refused write stored something`);
  }
});

test("the sections are the brief's, in order, with today's hints, the count and the showing notes, and no lead line", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR]);
  noteThemeList(served);
  const form = await loaded();
  const out = render(form);
  assert.deepEqual([...out.matchAll(/data-section="([^"]+)"/g)].map((m) => m[1]), ["list-problem", "appearance", "dark-themes", "light-themes", "theme-files", "typography"]);
  assert.deepEqual(
    [...out.matchAll(/<h3 class="form-title"[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => textOf(m[1]!)),
    ["Appearance", "Dark themes · 2", "Light themes · 2", "Theme files", "Typography"],
    "the PAGE titles stay, with the live count on their heading line (Kit 59)",
  );
  assert.doesNotMatch(out, /frame:themes#intro/, "no lead line");
  for (const hint of [
    "Auto follows your system's light or dark setting.",
    "Fonts for this browser, over whichever theme is on. Theme default is the theme's own fonts.",
    "Every text on the page, in this browser. Medium is the default.",
  ]) {
    assert.ok(out.includes(hint), hint);
  }
  const notes = elementsOf(out, "themes.mode#showing").map(textOf);
  assert.ok(notes.includes("Showing now"), "the list showing says Showing now");
  assert.ok(notes.includes("Shows in Light mode"), "the other list says when it shows");
  assert.match(out, />Dark themes · 2<\/h3>/, "the dark list's count rides its heading");
  await tick();
  assert.match(textOf(elementsOf(render(form), "themes.files")[0]!), /Theme files 4 themes loaded/);
  assert.match(textOf(elementsOf(out, "themes.files#folder")[0]!), /Drop a \.json file in /);
  assert.match(out, /Copy Path/);
});

test("Dark themes and Light themes carry their live '· {n}' count inside the section heading (Kit 59 suffix)", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR]);
  noteThemeList(served);
  const form = await loaded();
  const headingsOf = (out: string) => [...out.matchAll(/<h3 class="form-title"[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => textOf(m[1]!));
  const out = render(form);
  assert.deepEqual(headingsOf(out), ["Appearance", "Dark themes · 2", "Light themes · 2", "Theme files", "Typography"], "the count sits on the heading line");
  assert.doesNotMatch(out, />· \d+<\/span>/, "no separate two-line count under the heading remains");
  // The count follows the live list answer; the showing note stays under the heading beside the list.
  noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR, { ...DRACULA, id: "dracula-2", name: "Dracula 2" }]));
  const next = render(form);
  assert.deepEqual(headingsOf(next), ["Appearance", "Dark themes · 3", "Light themes · 2", "Theme files", "Typography"]);
  assert.equal(elementsOf(next, "themes.mode#showing").length, 2, "both lists keep the showing note");
});

test("the theme cards are Kit 146's card grid: option marks, nested THM marks, swatches, Aa 0x1F in the theme's own faces and a listed disabled broken card", async () => {
  fresh();
  const mine = { ...DRACULA, id: "mine", name: "Mine", source: "user" as const, path: `${THEMES_DIR}/mine.json`, tokens: { ...DRACULA.tokens, "font-body": '"Georgia", serif', "font-mono": '"Courier New", monospace' } };
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR, mine, NEON_BROKEN]);
  noteThemeList(served);
  const form = await loaded();
  pick(form, "themes.dark", { id: "dracula", base: "dark", tokens: DRACULA.tokens });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const out = render(form);
  assert.doesNotMatch(out, /aria-readonly/, "the cards are operable, not read-only");
  const darkGrid = elementsOf(out, "themes.dark")[0]!;
  const list = elementsOf(darkGrid, "themes.files#keys")[0]!;
  assert.match(list, /role="radiogroup"/);
  assert.match(list, /aria-label="Dark theme"/);
  assert.match(list, /data-grid-choice="themes\.dark"/);
  // A usable built-in option: its option element, the body slot's #swatches wrapper and nested #built-in mark.
  const dracula = elementsOf(list, "themes.dark#dracula")[0]!;
  assert.match(dracula, /data-grid-option="dracula"/);
  const body = elementsOf(dracula, "themes.files#swatches")[0]!;
  assert.ok(body.length > 0, "the body wrapper carries the #swatches mark");
  assert.ok(elementsOf(body, "themes.files#built-in").length > 0, "a built-in card's body carries the nested #built-in mark");
  assert.match(textOf(body), /Dark base · Built-in/);
  // Swatches (5, the theme's own colours) and the Aa 0x1F sample.
  const dots = [...body.matchAll(/class="settings-theme-swatch" style="background:([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(dots, ["bg", "surface", "accent", "status-error", "ink"].map((k) => (DRACULA.tokens as Record<string, string>)[k]!));
  assert.match(textOf(body), /Aa 0x1F/);
  // A user file: the nested #user-file mark, its path title, and the sample in the theme's own faces.
  const mineCard = elementsOf(list, "themes.dark#mine")[0]!;
  assert.match(mineCard, new RegExp(`title="${THEMES_DIR.replace(/\//g, "\\/")}/mine\\.json"`));
  const mineBody = elementsOf(mineCard, "themes.files#swatches")[0]!;
  assert.ok(mineBody.includes('data-item="themes.files#user-file"'), "a user card's body carries the nested #user-file mark");
  assert.match(mineBody, /--theme-font-body/);
  assert.match(mineBody, /Georgia/);
  assert.match(mineBody, /Courier New/);
  // The broken card stays listed, disabled, with its reason and spoken suffix, and no radio.
  const broken = elementsOf(list, "themes.dark#neon")[0]!;
  assert.match(broken, /data-grid-option="neon"/);
  assert.match(broken, /data-disabled="true"/);
  const brokenMark = elementsOf(broken, "themes.files#broken")[0]!;
  assert.match(textOf(brokenMark), /neon\.json/);
  assert.match(textOf(brokenMark), /We couldn't read this theme\. Expected double-quoted property name/);
  assert.match(textOf(broken), /can't be used/);
  assert.doesNotMatch(broken, /<input\b/, "a broken card has no radio");
  // One roving tab stop per list: the checked card's radio 0; every other usable radio -1.
  const radiosOf = (el: string) => [...el.matchAll(/<input\b[^>]*type="radio"[^>]*>/g)].map((m) => m[0]);
  const darkRadio = radiosOf(dracula)[0]!;
  assert.match(darkRadio, /tabindex="0"/);
  assert.equal(radiosOf(list).filter((r) => /tabindex="0"/.test(r)).length, 1);
  assert.equal(radiosOf(list).filter((r) => /tabindex="-1"/.test(r)).length, radiosOf(list).length - 1);
  const lightGrid = elementsOf(out, "themes.light")[0]!;
  const lightList = elementsOf(lightGrid, "themes.files#keys")[0]!;
  assert.equal(radiosOf(lightList).filter((r) => /tabindex="0"/.test(r)).length, 1);
  assert.match(radiosOf(elementsOf(lightList, "themes.light#light")[0]!)[0]!, /tabindex="0"/);
  assert.ok(elementsOf(lightList, "themes.light#solar").length > 0);
});

test("the theme cards carry today's card facts and marks, and the selected card is checked", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA, SOLAR]);
  noteThemeList(served);
  const form = await loaded();
  pick(form, "themes.dark", { id: "dracula", base: "dark", tokens: DRACULA.tokens });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const out = render(form);
  const radioOf = (el: string) => /<input\b[^>]*type="radio"[^>]*>/.exec(el)?.[0] ?? "";
  const draculaCard = elementsOf(out, "themes.dark#dracula")[0]!;
  assert.match(radioOf(draculaCard), /\schecked(?:=""|\s|\/|>)/, "Dracula is the dark list's checked card");
  const lightCard = elementsOf(out, "themes.light#light")[0]!;
  assert.match(radioOf(lightCard), /\schecked(?:=""|\s|\/|>)/, "with no light pick the built-in Light is checked");
  assert.match(textOf(out), /Dark base · Built-in/);
  assert.match(textOf(out), /Light base · User/);
  assert.ok(out.includes(`title="${THEMES_DIR}/solar.json"`), "a user card carries its file path on hover");
  for (const grid of elementsOf(out, "themes.files#keys")) {
    assert.match(grid, /role="radiogroup"/);
    assert.match(radioOf(grid), /type="radio"/, "each list draws its usable cards' radios");
  }
  assert.match(out, /aria-label="Dark theme"/);
  assert.match(out, /aria-label="Light theme"/);
  const swatches = elementsOf(out, "themes.files#swatches");
  assert.ok(swatches.length >= 4);
  assert.ok(swatches.every((c) => /Aa/.test(textOf(c)) && /0x1F/.test(textOf(c))), "each card carries Aa and 0x1F");
  // A user file replacing a built-in says so; a broken file stays with its reason.
  noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN, { ...DRACULA, source: "user", path: `${THEMES_DIR}/dracula.json`, replacesBuiltin: true }, NEON_BROKEN]));
  const out2 = render(form);
  assert.match(textOf(out2), /Dark base · User · replaces the built-in/);
  const broken = elementsOf(out2, "themes.files#broken")[0]!;
  assert.match(textOf(broken), /neon\.json/);
  assert.match(textOf(broken), /We couldn't read this theme\. Expected double-quoted property name in JSON at position 15 \(line 3 column 1\)\./);
  assert.match(textOf(broken), /can't be used/);
});

test("a dropped pick says why in its own list and falls back to its built-in", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  noteThemeList(served);
  const form = await loaded();
  pick(form, "themes.dark", { id: "proof-gone", base: "dark", tokens: { surface: "#010203" } });
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  // The list answer no longer has the pick.
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  const a = themesActions([form], transport);
  assert.deepEqual(await a.refresh.press(() => Promise.resolve(true)), { status: "saved", notes: [] });
  assert.equal(activeThemeId(), "dark");
  assert.deepEqual(droppedTheme(), { id: "proof-gone", slot: "dark", reason: "gone" });
  assert.equal(form.field("themes.dark" as never).value(), null, "the row follows the store back to the built-in");
  const out = render(form, a.actions);
  const notice = elementsOf(out, "themes.dark#dropped")[0]!;
  assert.match(textOf(notice), /proof-gone isn't there anymore, so your dark theme is back on the built-in Dark\./);
});

test("Theme files shows the folder error, the failed files, the count and the path; a list failure offers Try Again", async () => {
  fresh();
  noteThemeList(listOf([DARK_BUILTIN, LIGHT_BUILTIN, NEON_BROKEN], "EACCES: permission denied, scandir '/home/u/.pi/agent/sova/themes'"));
  const form = await loaded();
  const out = render(form);
  assert.match(textOf(elementsOf(out, "themes.files#folder-error")[0]!), /We couldn't read /);
  assert.match(textOf(elementsOf(out, "themes.files#folder-error")[0]!), /Retry or check the folder's permissions\./);
  const failed = elementsOf(out, "themes.files#failed")[0]!;
  assert.match(textOf(failed), /neon\.json/);
  assert.match(textOf(elementsOf(out, "themes.files#broken")[0]!), /Expected double-quoted property name/, "its card in the list says why");
  await tick();
  assert.match(textOf(elementsOf(render(form), "themes.files")[0]!), /Theme files 3 themes loaded/);
  assert.match(textOf(elementsOf(out, "themes.files#folder")[0]!), new RegExp(`Drop a \\.json file in ${THEMES_DIR.replace(/\//g, "\\/")}/ and it shows up here\\.`));
  // A list fetch failure: the banner names it and offers Try Again, which reads it again.
  resetThemeList();
  noteThemeListError("The Sova server isn't reachable");
  assert.equal(themeList(), null);
  assert.equal(themeListError(), "The Sova server isn't reachable");
  const failedOut = render(form);
  const banner = elementsOf(failedOut, "frame:themes#load-error")[0]!;
  assert.match(textOf(banner), /Couldn't load the theme list/);
  assert.match(textOf(banner), /The theme you're wearing is unchanged\. The Sova server isn't reachable/);
  assert.match(banner, />Try Again</);
  assert.ok(failedOut.indexOf("frame:themes#load-error") < failedOut.indexOf('data-section="appearance"'), "it stands above the first section");
  assert.doesNotMatch(failedOut, /Dark themes · 0/, "a list that wasn't read is not counted as empty");
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, DRACULA]);
  const a = themesActions([form], transport);
  assert.deepEqual(await a.refresh.press(() => Promise.resolve(true)), { status: "saved", notes: [] });
  assert.equal(themeListError(), null);
  assert.equal(themeList()?.themes.length, 3);
  assert.equal(elementsOf(render(form, a.actions), "frame:themes#load-error").length, 0);
});

test("the folder error banner's Retry button is today's word over themes.refresh (Kit 82)", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN, NEON_BROKEN], "EACCES: permission denied, scandir '/home/u/.pi/agent/sova/themes'");
  noteThemeList(served);
  const form = await loaded();
  const a = themesActions([form], transport);
  const out = render(form, a.actions);
  const banner = elementsOf(out, "themes.files#folder-error")[0]!;
  assert.match(banner, /<div class="field row-button" data-row="themes\.refresh" data-item="themes\.refresh">/);
  assert.match(banner, />Retry<\/button>/);
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  assert.deepEqual(await a.refresh.press(() => Promise.resolve(true)), { status: "saved", notes: [] });
  assert.equal(themeList()?.error, undefined, "the list error clears once the read lands");
  assert.equal(themeList()?.themes.length, 2);
});

test("Refresh reads the list again, with its busy state while it runs", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  const form = await loaded();
  let release: (() => void) | null = null;
  const slow: Transport = async (path) => {
    if (path === "/api/themes") await new Promise<void>((resolve) => (release = resolve));
    return transport(path);
  };
  const a = themesActions([form], slow);
  const pressed = a.refresh.press(() => Promise.resolve(true));
  await Promise.resolve();
  assert.equal(a.refresh.running(), true);
  const runningOut = render(form, a.actions);
  const refreshRow = elementsOf(runningOut, "themes.refresh")[0]!;
  assert.match(refreshRow, /<div class="field row-button" data-row="themes\.refresh" data-item="themes\.refresh">/);
  assert.match(refreshRow, /<button[^>]*aria-busy="true"[^>]*>Refresh<\/button>/);
  release!();
  assert.deepEqual(await pressed, { status: "saved", notes: [] });
  assert.equal(a.refresh.running(), false);
  assert.equal(themeList()?.themes.length, 2);
});

test("Use Theme Fonts is off on Theme default, clears both overrides and announces the reset; the rows and preview follow", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  const form = await loaded();
  const a = themesActions([form], transport);
  assert.equal(a.themeFonts.disabled(), "", "already on the theme's fonts: the button is off (with no reason line)");
  const offOut = render(form, a.actions);
  const offRow = elementsOf(offOut, "themes.theme-fonts")[0]!;
  assert.match(offRow, /<div class="field row-button" data-row="themes\.theme-fonts" data-item="themes\.theme-fonts">/);
  assert.match(offRow, /<button[^>]*\sdisabled\b[^>]*>Use Theme Fonts<\/button>/);
  assert.ok(!offOut.includes("Text: "), "no pick line while both are Theme default");
  // A pick on: the rows show it, the preview names both faces, the button is on.
  setTypography({ text: "inter", mono: "fira-code" });
  setTextSize("medium");
  await form.load();
  assert.equal(a.themeFonts.disabled(), null);
  const onOut = render(form, a.actions);
  const onRow = elementsOf(onOut, "themes.theme-fonts")[0]!;
  assert.match(onRow, />Use Theme Fonts<\/button>/);
  assert.doesNotMatch(onRow, /\sdisabled\b/, "the button is on");
  assert.match(textOf(onOut), /Text: Inter · Code: Fira Code/);
  assert.match(textOf(elementsOf(onOut, "themes.text-font")[0]!), /Inter/);
  assert.match(textOf(elementsOf(onOut, "themes.code-font")[0]!), /Fira Code/);
  const said = announcement();
  if (said) unannounce(said);
  assert.deepEqual(await a.themeFonts.press(() => Promise.resolve(true)), { status: "saved", notes: [] });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(announcement(), "Back to the theme's fonts.");
  assert.equal(store.has("sova:typography"), false);
  assert.deepEqual(typography(), { text: null, mono: null });
  assert.equal(form.field("themes.text-font" as never).value(), null);
  assert.equal(form.field("themes.code-font" as never).value(), null);
  assert.equal(a.themeFonts.disabled(), "");
  const afterOut = render(form, a.actions);
  assert.match(elementsOf(afterOut, "themes.theme-fonts")[0]!, /<button[^>]*\sdisabled\b[^>]*>Use Theme Fonts<\/button>/);
  assert.ok(!afterOut.includes("Text: "), "the pick line is gone after the reset");
  assert.match(textOf(elementsOf(afterOut, "themes.text-font")[0]!), /Theme default/);
});

test("the two font rows are Kit 24 selects, and each option's chosen hint echoes TypographySection's today word for word", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  // Today's words, taken from origin/master's src/components/TypographySection.tsx: FontSelect draws
  // `fontById(kind, value())?.note ?? props.hint` under the select, with the two kinds' hints below.
  const TEXT_HINT = "Everything you read: the sidebar, messages, and headings.";
  const CODE_HINT = "Paths, ids, diffs, and code blocks.";
  const PLEX_NOTE = "Static weights: medium and display text render one step heavier.";
  const textOptions: [string | null, string, string][] = [
    [null, "Theme default", TEXT_HINT],
    ["inter", "Inter", TEXT_HINT],
    ["source-sans-3", "Source Sans 3", TEXT_HINT],
    ["atkinson-hyperlegible-next", "Atkinson Hyperlegible Next", TEXT_HINT],
    ["ibm-plex-sans", "IBM Plex Sans", TEXT_HINT],
    ["noto-sans", "Noto Sans", TEXT_HINT],
  ];
  const codeOptions: [string | null, string, string][] = [
    [null, "Theme default", CODE_HINT],
    ["jetbrains-mono", "JetBrains Mono", CODE_HINT],
    ["fira-code", "Fira Code", CODE_HINT],
    ["ibm-plex-mono", "IBM Plex Mono", PLEX_NOTE],
    ["source-code-pro", "Source Code Pro", CODE_HINT],
  ];
  const check = async (id: "themes.text-font" | "themes.code-font", kind: "text" | "mono", options: [string | null, string, string][]) => {
    for (const [value, label, hint] of options) {
      clearTypography();
      if (value !== null) setTypography({ [kind]: value });
      const form = await loaded();
      const out = render(form);
      const row = elementsOf(out, id)[0]!;
      assert.match(row, /<select class="select"/, `${id}: the row is drawn as a native select (Kit 24)`);
      assert.ok(row.includes(`<label class="field-label" for="setting-${id}">${kind === "text" ? "Text" : "Code"}</label>`), `${id}: its label is its declaration's label`);
      const part = value ?? "theme-default";
      const option = elementsOf(out, `${id}#${part}`)[0]!;
      assert.match(option, /^<option\b/, `${id}#${part} is an option`);
      assert.equal(textOf(option), label, `${id}#${part}'s label is today's`);
      assert.match(option, /\sselected\b/, `${id}#${part} is the chosen option`);
      const rowText = textOf(row);
      assert.ok(rowText.includes(hint), `${id}=${label}: the chosen option's hint is today's "${hint}" (drawn: ${rowText})`);
      if (hint !== PLEX_NOTE) assert.ok(!rowText.includes(PLEX_NOTE), `${id}=${label}: another option's note isn't drawn`);
    }
  };
  await check("themes.text-font", "text", textOptions);
  await check("themes.code-font", "mono", codeOptions);
});

test("the font select rows show the current choice and its hint; the preview is the page's own rendering", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  noteThemeList(served);
  const form = await loaded();
  pick(form, "themes.text-font", "ibm-plex-sans");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  pick(form, "themes.code-font", "ibm-plex-mono");
  assert.deepEqual(await form.save(), { status: "saved", notes: [] });
  const out = render(form);
  const textRow = elementsOf(out, "themes.text-font")[0]!;
  assert.match(textOf(textRow), /Text/);
  assert.match(textOf(textRow), /IBM Plex Sans/);
  assert.match(textOf(textRow), /Everything you read: the sidebar, messages, and headings\./);
  assert.match(elementsOf(out, "themes.text-font#ibm-plex-sans")[0]!, /\sselected\b/);
  const codeRow = elementsOf(out, "themes.code-font")[0]!;
  assert.match(textOf(codeRow), /Code/);
  assert.match(textOf(codeRow), /IBM Plex Mono/);
  assert.match(textOf(codeRow), /Static weights: medium and display text render one step heavier\./);
  assert.match(elementsOf(out, "themes.code-font#ibm-plex-mono")[0]!, /\sselected\b/);
  assert.match(textRow, /<select class="select"/, "the row is Kit 24's native select");
  const preview = elementsOf(out, "themes.text-font#preview")[0]!;
  assert.match(textOf(preview), /Preview of the current fonts/);
  assert.match(textOf(preview), /Changed 7 files in src\/api/);
  assert.match(textOf(preview), /The run stopped at step 4 and nothing was merged\./);
  assert.match(textOf(preview), /\+ id: 0x1F path: src\/api\/runs\.ts ok/);
  assert.match(textOf(preview), /- id: 0x2A path: src\/api\/jobs\.ts ok/);
  assert.match(textOf(preview), /Text: IBM Plex Sans · Code: IBM Plex Mono/);
});

test("today's announcements follow every choice: Appearance, both font faces and Text size; Use Theme Fonts keeps its own line", () => {
  const base = { mode: "dark", size: "medium", text: null, code: null };
  assert.deepEqual(announcementsFor(base, { ...base, mode: "light" }), ["Appearance is now Light."]);
  assert.deepEqual(announcementsFor(base, { ...base, mode: "auto" }), ["Appearance is now Auto."]);
  assert.deepEqual(announcementsFor(base, { ...base, size: "large" }), ["Text size is now Large."]);
  assert.deepEqual(announcementsFor(base, { ...base, text: "inter" }), ["Text is now Inter."]);
  assert.deepEqual(announcementsFor({ ...base, code: "ibm-plex-mono" }, { ...base, code: "ibm-plex-mono", text: "noto-sans" }), ["Text is now Noto Sans."]);
  assert.deepEqual(announcementsFor(base, { ...base, code: "fira-code" }), ["Code is now Fira Code."]);
  assert.deepEqual(announcementsFor({ ...base, text: "inter", code: "fira-code" }, base), [
    "Text is now the theme's font.",
    "Code is now the theme's font.",
  ]);
  // A simultaneous clearing of both faces is what Use Theme Fonts does; its action suppresses these lines while the
  // reset is pending and says "Back to the theme's fonts." once after the cleared values land (real effect test in
  // themes-screen.browser.test.ts).
});

test("the dark theme's card draws its name as Kit's choice-title inside a choice composite-grid card", async () => {
  fresh();
  served = listOf([DARK_BUILTIN, LIGHT_BUILTIN]);
  noteThemeList(served);
  const form = await loaded();
  const out = render(form);
  const card = elementsOf(out, "themes.dark#dark")[0]!;
  assert.match(card, /class="choice composite-grid-card"/, "the name sits in Kit 146's choice card");
  assert.match(card, /<span class="choice-title"[^>]*>Dark<\/span>/, "the card title is Kit's choice-title element");
});
