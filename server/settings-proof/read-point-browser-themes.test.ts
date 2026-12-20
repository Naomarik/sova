// Settings → Themes' three browser stores (`browser-theme` localStorage sova:theme, `browser-typography`
// sova:typography, `browser-text-size` sova:text-size), one read point each (rule R3): src/lib/theme.ts themeInForce,
// typographyInForce and textSizeInForce, read afresh at every call through their declarations; the screen's row read
// (src/lib/settings-forms/themes.ts valuesNow) reads through them. The stores are this browser's storage, so this test
// backs a localStorage stand-in with a file and rewrites that file by hand through Process's handEdit (time set back,
// read, rewritten in place keeping size, mtime and inode, read again): an answer cached on the way fails the hand edit.
// Then what is stored, in force and why: nothing stored (the defaults), a v2 record, an older single-theme record
// (its base is its mode and its pick that base's), an unknown stored value (the default, nothing stored). Then a scan:
// the screen's row reads the three stores through their read points.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, settingsList, type Setting } from "../../shared/settings";
import { textSizeInForce, themeInForce, typographyInForce } from "../../src/lib/theme";
import { handEdit, importersOf, productSources } from "./read-point.test.helper";

const dir = mkdtempSync(join(tmpdir(), "sova-themes-read-point-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const FILE = join(dir, "browser-stores.json");
const FILE_SIZE = 2400;
const THEME = "sova:theme";
const TYPO = "sova:typography";
const SIZE = "sova:text-size";

/** A localStorage stand-in this browser's stores go through, kept in FILE so a hand edit of it is seen. */
function storageOver(file: string): Storage {
  const read = (): Record<string, string | null> => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Record<string, string | null>;
    } catch {
      return {};
    }
  };
  const write = (doc: Record<string, string | null>): void => void writeFileSync(file, JSON.stringify(doc, null, 2).padEnd(FILE_SIZE, " "));
  return {
    get length() {
      return Object.keys(read()).length;
    },
    clear: () => write({}),
    getItem: (k) => read()[k] ?? null,
    key: (i) => Object.keys(read())[i] ?? null,
    removeItem: (k) => {
      const d = read();
      delete d[k];
      write(d);
    },
    setItem: (k, v) => {
      const d = read();
      d[k] = String(v);
      write(d);
    },
  };
}
const g = globalThis as { localStorage?: Storage };
const real = g.localStorage;
after(() => {
  if (real === undefined) delete g.localStorage;
  else g.localStorage = real;
});
g.localStorage = storageOver(FILE);

const reset = (doc: Record<string, string | null> = {}) => writeFileSync(FILE, JSON.stringify(doc, null, 2).padEnd(FILE_SIZE, " "));
const setStored = (key: string, raw: string | null) => (raw === null ? localStorage.removeItem(key) : localStorage.setItem(key, raw));

const SOLAR = { id: "solar", base: "light", tokens: { surface: "#fafaf0" } };

describe("browser-theme read point (themeInForce)", () => {
  test("a store that keeps settings is registered or pending: browser-theme keeps themes.mode, themes.light, themes.dark", () => {
    const ids = settingsList()
      .filter((d): d is Setting => isSetting(d) && d.store === "browser-theme")
      .map((d) => d.id)
      .sort();
    assert.deepEqual(ids, ["themes.dark", "themes.light", "themes.mode"]);
    assert.deepEqual(Object.keys(themeInForce()).sort(), ids);
  });

  test("nothing stored: Dark, both built-ins, all defaults with nothing stored", () => {
    reset();
    const out = themeInForce();
    assert.deepEqual(out["themes.mode"], { value: "dark", why: "default", stored: undefined });
    assert.deepEqual(out["themes.light"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(out["themes.dark"], { value: null, why: "default", stored: undefined });
  });

  test("a v2 record answers its stored mode and picks; an explicit null pick is stored null (the built-in)", () => {
    reset({ [THEME]: JSON.stringify({ v: 2, mode: "light", light: SOLAR, dark: null }) });
    const out = themeInForce();
    assert.deepEqual(out["themes.mode"], { value: "light", why: "stored", stored: "light" });
    assert.deepEqual(out["themes.light"], { value: SOLAR, why: "stored", stored: SOLAR });
    assert.deepEqual(out["themes.dark"], { value: null, why: "stored", stored: null });
  });

  test("an older single-theme record (its id and base keys) becomes its base's pick and mode; the other list is the default", () => {
    reset({ [THEME]: JSON.stringify(SOLAR) });
    const out = themeInForce();
    assert.deepEqual(out["themes.mode"], { value: "light", why: "stored", stored: "light" });
    assert.deepEqual(out["themes.light"], { value: SOLAR, why: "stored", stored: SOLAR });
    assert.deepEqual(out["themes.dark"], { value: null, why: "default", stored: undefined });
  });

  test("malformed or refused stored values are the defaults with nothing stored", () => {
    reset({ [THEME]: "not json" });
    assert.deepEqual(themeInForce()["themes.mode"], { value: "dark", why: "default", stored: undefined });
    reset({ [THEME]: JSON.stringify({ v: 2, mode: "sepia", light: { id: "nord", base: "dark", tokens: {} }, dark: 3 }) });
    const out = themeInForce();
    assert.deepEqual(out["themes.mode"], { value: "dark", why: "default", stored: undefined });
    assert.deepEqual(out["themes.light"], { value: null, why: "default", stored: undefined }, "a pick on the other base is no pick");
    assert.deepEqual(out["themes.dark"], { value: null, why: "default", stored: undefined }, "a non-object pick is no pick");
    reset({ [THEME]: JSON.stringify({ v: 1, mode: "light", light: SOLAR }) });
    assert.deepEqual(themeInForce()["themes.mode"], { value: "dark", why: "default", stored: undefined }, "another version is not ours");
  });

  test("each read is fresh: a second write is seen, and a hand edit keeping size, mtime and inode is seen", () => {
    reset();
    setStored(THEME, JSON.stringify({ v: 2, mode: "dark", light: null, dark: null }));
    assert.equal(themeInForce()["themes.mode"].value, "dark");
    setStored(THEME, JSON.stringify({ v: 2, mode: "auto", light: null, dark: null }));
    assert.equal(themeInForce()["themes.mode"].value, "auto", "the second write is read afresh");
    const edited = handEdit(
      FILE,
      (doc) => ({ ...doc, [THEME]: JSON.stringify({ v: 2, mode: "light", light: SOLAR, dark: null }) }),
      () => themeInForce()["themes.mode"].value,
    );
    assert.equal(edited.before, "auto", "before the hand edit");
    assert.equal(edited.after, "light", "after the hand edit, keeping size, mtime and inode");
    assert.deepEqual(themeInForce()["themes.light"], { value: SOLAR, why: "stored", stored: SOLAR });
  });
});

describe("browser-typography read point (typographyInForce)", () => {
  test("answers themes.text-font and themes.code-font: stored ids in force, defaults when missing or unknown", () => {
    const ids = settingsList()
      .filter((d): d is Setting => isSetting(d) && d.store === "browser-typography")
      .map((d) => d.id)
      .sort();
    assert.deepEqual(ids, ["themes.code-font", "themes.text-font"]);
    reset();
    assert.deepEqual(typographyInForce()["themes.text-font"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(typographyInForce()["themes.code-font"], { value: null, why: "default", stored: undefined });
    reset({ [TYPO]: JSON.stringify({ text: "inter", mono: "fira-code" }) });
    assert.deepEqual(typographyInForce()["themes.text-font"], { value: "inter", why: "stored", stored: "inter" });
    assert.deepEqual(typographyInForce()["themes.code-font"], { value: "fira-code", why: "stored", stored: "fira-code" });
    reset({ [TYPO]: JSON.stringify({ text: "comic-sans", mono: "inter" }) });
    assert.deepEqual(typographyInForce()["themes.text-font"], { value: null, why: "default", stored: undefined }, "an unknown face is no choice");
    assert.deepEqual(typographyInForce()["themes.code-font"], { value: null, why: "default", stored: undefined }, "a text face is not a code face");
    reset({ [TYPO]: JSON.stringify({ text: null, mono: "jetbrains-mono" }) });
    assert.deepEqual(typographyInForce()["themes.text-font"], { value: null, why: "stored", stored: null }, "an explicit null is Theme default stored");
  });

  test("each read is fresh: a second write and a hand edit keeping size, mtime and inode are seen", () => {
    reset();
    setStored(TYPO, JSON.stringify({ text: "inter" }));
    assert.equal(typographyInForce()["themes.text-font"].value, "inter");
    setStored(TYPO, JSON.stringify({ text: "noto-sans", mono: "fira-code" }));
    assert.deepEqual(typographyInForce()["themes.text-font"].value, "noto-sans");
    assert.equal(typographyInForce()["themes.code-font"].value, "fira-code");
    const edited = handEdit(FILE, (doc) => ({ ...doc, [TYPO]: JSON.stringify({ text: "inter", mono: "ibm-plex-mono" }) }), () => typographyInForce()["themes.code-font"].value);
    assert.equal(edited.before, "fira-code");
    assert.equal(edited.after, "ibm-plex-mono");
  });
});

describe("browser-text-size read point (textSizeInForce)", () => {
  test("answers themes.text-size: Small/Medium/Large stored, Medium when nothing or an unknown value is stored", () => {
    const ids = settingsList()
      .filter((d): d is Setting => isSetting(d) && d.store === "browser-text-size")
      .map((d) => d.id);
    assert.deepEqual(ids, ["themes.text-size"]);
    reset();
    assert.deepEqual(textSizeInForce()["themes.text-size"], { value: "medium", why: "default", stored: undefined });
    reset({ [SIZE]: "large" });
    assert.deepEqual(textSizeInForce()["themes.text-size"], { value: "large", why: "stored", stored: "large" });
    reset({ [SIZE]: "small" });
    assert.deepEqual(textSizeInForce()["themes.text-size"], { value: "small", why: "stored", stored: "small" });
    reset({ [SIZE]: "huge" });
    assert.deepEqual(textSizeInForce()["themes.text-size"], { value: "medium", why: "default", stored: undefined });
  });

  test("each read is fresh: a second write and a hand edit keeping size, mtime and inode are seen", () => {
    reset();
    setStored(SIZE, "small");
    assert.equal(textSizeInForce()["themes.text-size"].value, "small");
    setStored(SIZE, "large");
    assert.equal(textSizeInForce()["themes.text-size"].value, "large");
    const edited = handEdit(FILE, (doc) => ({ ...doc, [SIZE]: "small" }), () => textSizeInForce()["themes.text-size"].value);
    assert.equal(edited.before, "large");
    assert.equal(edited.after, "small");
  });
});

test("the screen's row read reads the three stores through their read points (removing a read goes red)", () => {
  const sources = productSources();
  const importers = importersOf(sources, "src/lib/theme", ["themeInForce", "typographyInForce", "textSizeInForce"]);
  assert.ok(importers.includes("src/lib/settings-forms/themes.ts"), "the Themes form's valuesNow reads through the read points");
  const row = sources.find((s) => s.path === "src/lib/settings-forms/themes.ts")!;
  assert.match(row.text, /themeInForce\(\)/, "valuesNow reads browser-theme through themeInForce");
  assert.match(row.text, /typographyInForce\(\)/, "valuesNow reads browser-typography through typographyInForce");
  assert.match(row.text, /textSizeInForce\(\)/, "valuesNow reads browser-text-size through textSizeInForce");
  assert.doesNotMatch(row.text, /readThemeRecord\(|readStoredTypography\(|readStoredTextSize\(/, "valuesNow opens no store behind the read points' back");
});
