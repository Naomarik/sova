// Run: pnpm test -- server/form-inventory.test.ts
// Every box, list and switch in Sova is drawn by the form kit (src/components/form/), so each one
// checks, shows and explains a bad value the same way. This scans src/**/*.tsx and the card toolkit
// for a control drawn by hand (<input, <textarea, <select, contenteditable) outside the kit. Each hit
// is either a named exemption below, with its reason, or counted in server/form-inventory-baseline.test.json:
// the controls not moved to the kit yet. The baseline only shrinks: a new control outside the kit
// fails here, and so does a file that now has fewer than its baseline says (lower it with
// WRITE_FORM_INVENTORY_SNAPSHOT=1 pnpm test -- server/form-inventory.test.ts, which never raises a count).
//
// It also holds rule R1 (settings methodology, section 3): on a rebuilt settings screen every control
// is a kit row over a field binding. A bypass is structural, not read for meaning: a hand-drawn
// control, or any component tag written with a raw `value`, `checked`, `onInput` or `onChange` (the
// screen's own copy of a value or its own handler, instead of the field model's). A screen is rebuilt
// when its page (src/lib/settings-pages/<screen>.ts) has sections; its drawing files must have no
// bypass. Today's settings screens are listed below in the shrinking baseline; each screen that moves
// to kit rows comes off it.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { PAGES } from "../src/lib/settings-pages/index";
import { KIT_DRAWN } from "../src/lib/settings/kit-drawn";

const ROOT = join(import.meta.dirname, "..");
const KIT = "src/components/form/";
const BASELINE = join(import.meta.dirname, "form-inventory-baseline.test.json");

/** Controls the kit doesn't draw, on purpose. The list only shrinks. */
const EXEMPT: { why: string; is(file: string, kind: string, tag: string): boolean }[] = [
  { why: "the chat message box: its own growing textarea, paste and drop", is: (f, k, t) => f === "src/components/Composer.tsx" && k === "textarea" && t.includes("composer-input") },
  { why: "file and image pickers: hidden, opened by a button", is: (_f, k, t) => k === "input" && /type="file"/.test(t) },
  { why: "the command palette's query line: a combobox over its own list", is: (f, k, t) => f === "src/components/CommandPalette.tsx" && k === "input" && t.includes('role="combobox"') },
];

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Exemptions that matched a control in the last scan. */
const used = new Set<string>();

/** Hand-drawn controls per file, exemptions left out. */
function scan(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const file of files("src")) {
    if (file.startsWith(KIT) || (!file.endsWith(".tsx") && !file.startsWith("src/card-toolkit/"))) continue;
    const text = readFileSync(join(ROOT, file), "utf8");
    for (const m of text.matchAll(/<(input|textarea|select)\b|\scontent[eE]ditable\s*=\s*[{"]/g)) {
      const kind = m[1] ?? "contenteditable";
      const end = text.indexOf("/>", m.index);
      const tag = text.slice(m.index, end < 0 ? m.index + 600 : Math.min(end, m.index + 600));
      const exempt = EXEMPT.find((x) => x.is(file, kind, tag));
      if (exempt) used.add(exempt.why);
      if (exempt) continue;
      out[file] = (out[file] ?? 0) + 1;
    }
  }
  return out;
}

test("every control outside the form kit is a named exemption or in the shrinking baseline", () => {
  const now = scan();
  const baseline = JSON.parse(readFileSync(BASELINE, "utf8")) as Record<string, number>;
  const grown = Object.entries(now).filter(([f, n]) => n > (baseline[f] ?? 0));
  assert.deepEqual(grown, [], `controls drawn by hand outside ${KIT}: draw them with the kit (TextField, NumberField, TextArea, Select, Toggle, Choice, SearchField)`);
  if (process.env.WRITE_FORM_INVENTORY_SNAPSHOT) {
    const lowered = Object.fromEntries(Object.keys(baseline).filter((f) => now[f]).sort().map((f) => [f, now[f]]));
    writeFileSync(BASELINE, `${JSON.stringify(lowered, null, 2)}\n`);
  }
  const shrunk = Object.entries(baseline).filter(([f, n]) => (now[f] ?? 0) < n);
  assert.deepEqual(shrunk, [], `${relative(ROOT, BASELINE)} counts controls these files no longer draw by hand: lower it (WRITE_FORM_INVENTORY_SNAPSHOT=1)`);
});

test("every exemption still matches a control (one that matches none comes off the list)", () => {
  scan();
  assert.deepEqual(EXEMPT.map((x) => x.why).filter((why) => !used.has(why)), []);
});

// ---------- Rule R1: a rebuilt settings screen draws only kit rows over field bindings ----------

/**
 * Today's settings screens that still hold a value in a component or a handler of their own, counted
 * per file: the R1 baseline. It only shrinks. When a screen moves to kit rows over field bindings,
 * lower its files' counts or take them off the list; a count that grew fails, and so does one that
 * fell (the list is never left stale). A file here stops being scanned as rebuilt while listed; once
 * off the list it is a rebuilt screen and must have no bypass.
 */
const R1_BASELINE: Record<string, number> = {
  "src/components/AccountsSettings.tsx": 7,
  "src/components/AgentCpuSettings.tsx": 2,
  "src/components/BatonSettings.tsx": 3,
  "src/components/ChatStorageSetting.tsx": 1,
  "src/components/ContextApprovalSetting.tsx": 1,
  "src/components/DecisionSettings.tsx": 6,
  "src/components/ExperimentalSettings.tsx": 4,
  "src/components/ExtensionsSettings.tsx": 4,
  "src/components/GeneralSettings.tsx": 4,
  "src/components/McpAddServer.tsx": 7,
  "src/components/McpServerRow.tsx": 4,
  "src/components/McpSettings.tsx": 1,
  "src/components/MemorySettings.tsx": 4,
  "src/components/MeshSettings.tsx": 4,
  "src/components/ModelsSettings.tsx": 6,
  "src/components/OutreachSettings.tsx": 9,
  "src/components/OverseerSettings.tsx": 12,
  "src/components/ProfilesSettings.tsx": 10,
  "src/components/ProviderKeys.tsx": 3,
  "src/components/PublicLinksSettings.tsx": 12,
  "src/components/PushSettings.tsx": 6,
  "src/components/SearchSettings.tsx": 1,
  "src/components/SessionTitleSettings.tsx": 6,
  "src/components/SubagentProfilesSettings.tsx": 15,
  "src/components/SummarizerSettings.tsx": 5,
  "src/components/ThemesSettings.tsx": 1,
  "src/components/TypographySection.tsx": 2,
  "src/components/UpdatesSettings.tsx": 5,
  "src/components/settings/MergeQueueLandHow.tsx": 2,
  "src/components/settings/MergeQueueScan.tsx": 2,
  "src/components/settings/MergeQueueSettings.tsx": 10,
  "src/components/settings/QueueSwitch.tsx": 1,
};

/** The attribute names a rebuilt screen never writes on a component: a raw value or its own handler. */
const RAW_PROPS = new Set(["value", "checked", "onInput", "onChange"]);

/**
 * Opening tags in a source text, with the attributes written on the tag itself. A component nested
 * in an attribute's value (a <Show fallback={…}>) is its own tag, never an attribute of the outer one.
 */
function jsxTags(text: string): { name: string; attrs: string[] }[] {
  const out: { name: string; attrs: string[] }[] = [];
  for (let lt = text.indexOf("<"); lt >= 0; lt = text.indexOf("<", lt + 1)) {
    const m = /^<([A-Za-z][\w.]*)/.exec(text.slice(lt, lt + 80));
    if (!m) continue;
    const attrs: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let name = "";
    let i = lt + m[0].length;
    for (; i < text.length; i++) {
      const ch = text[i]!;
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        name = "";
        continue;
      }
      if (depth > 0) {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        continue;
      }
      if (ch === "{") {
        depth++;
        name = "";
        continue;
      }
      if (ch === ">") break;
      if (/[A-Za-z0-9_$-]/.test(ch)) {
        name += ch;
        continue;
      }
      if (name) {
        let j = i;
        while (j < text.length && /\s/.test(text[j]!)) j++;
        if (text[j] === "=") attrs.push(name);
        name = "";
      }
    }
    out.push({ name: m[1]!, attrs });
  }
  return out;
}

/** The R1 bypasses in one file's source: a hand-drawn control, or a raw value or handler on a tag. */
function r1Bypasses(file: string, text: string): string[] {
  const hits: string[] = [];
  for (const m of text.matchAll(/<(input|textarea|select)\b|\scontent[eE]ditable\s*=\s*[{"]/g)) {
    const kind = m[1] ?? "contenteditable";
    const end = text.indexOf("/>", m.index);
    const tag = text.slice(m.index, end < 0 ? m.index + 600 : Math.min(end, m.index + 600));
    if (EXEMPT.some((x) => x.is(file, kind, tag))) continue;
    hits.push(`a hand-drawn <${kind}>`);
  }
  for (const tag of jsxTags(text)) {
    if (!/^[A-Z]/.test(tag.name)) continue; // native elements are counted above; <option value> is no input
    const raw = tag.attrs.filter((a) => RAW_PROPS.has(a));
    if (raw.length) hits.push(`<${tag.name}> given ${raw.join(", ")}`);
  }
  return hits;
}

/** Screens rebuilt so far: their page (src/lib/settings-pages/<screen>.ts) has sections. */
function rebuiltScreens(): Set<string> {
  return new Set(Object.values(PAGES).filter((p) => p.sections.length > 0).map((p) => p.screen));
}

/**
 * Files that draw a rebuilt screen: a .tsx outside the kit, not one of today's baseline files, that
 * imports the kit contracts (shared/settings-kit), a rebuilt screen's page module
 * (settings-pages/<screen>), its declarations (shared/settings/<screen>), or is named for it
 * (<screen>.tsx, <screen>Settings.tsx): the screen's own component, never the kit's rows.
 */
function rebuiltScreenFiles(rebuilt: Set<string>): string[] {
  const linked = (f: string, text: string): boolean => {
    if (/from\s+["'][^"']*shared\/settings-kit(?:\/index)?["']/.test(text)) return true;
    for (const s of rebuilt) {
      const names = [s, s.replace(/-/g, "")];
      if (names.some((n) => new RegExp(`from\\s+["'][^"']*settings-pages/${n}(?:\\.ts)?["']`).test(text))) return true;
      if (names.some((n) => new RegExp(`from\\s+["'][^"']*shared/settings/${n}(?:\\.ts)?["']`).test(text))) return true;
      const base = f.slice(f.lastIndexOf("/") + 1).toLowerCase();
      if (names.some((n) => base === `${n}.tsx` || base === `${n}settings.tsx` || base === `${n}page.tsx`)) return true;
    }
    return false;
  };
  return files("src").filter((f) => {
    if (f.startsWith(KIT) || !f.endsWith(".tsx") || Object.hasOwn(R1_BASELINE, f)) return false;
    return linked(f, readFileSync(join(ROOT, f), "utf8"));
  });
}

test("R1: a rebuilt settings screen draws only kit rows over field bindings", () => {
  const bad = rebuiltScreenFiles(rebuiltScreens()).flatMap((file) =>
    r1Bypasses(file, readFileSync(join(ROOT, file), "utf8")).map((hit) => `${file}: ${hit}`),
  );
  assert.deepEqual(bad, [], "a rebuilt settings screen may draw no hand-drawn control and hold no raw value or handler: give every control a kit row over a field binding (src/components/form/)");
});

/**
 * Raw `<button>` elements a kit-drawn screen still draws itself: a kit-drawn screen draws buttons only through kit rows
 * and declared actions (ButtonRow, the kit's own buttons). Named interims only, each with why; the list only shrinks.
 */
const BUTTON_INTERIMS: Readonly<Record<string, { count: number; why: string }>> = {
  "src/components/GeneralSettings.tsx": { count: 10, why: "General's hand-drawn confirms, waiting on item 65 (confirm text and buttons)" },
  "src/lib/keyboard-screen.tsx": { count: 22, why: "Keyboard's set-action, confirm (Delete/Reset All/Use Anyway/Swap/Take It From) and notice/filter buttons, waiting on Kit 88 (local button), 101 (templated confirm) and 82 (placement labels); its key buttons are Kit item 100's KeyRecorderRow" },
};

/** Native `<button>` elements in a source text. */
function rawButtons(text: string): number {
  return [...text.matchAll(/<button\b/g)].length;
}

test("R1: a kit-drawn screen draws buttons only through kit rows and declared actions (named interims only shrink)", () => {
  const files = rebuiltScreenFiles(new Set<string>(KIT_DRAWN));
  const now: Record<string, number> = {};
  for (const file of files) {
    const n = rawButtons(readFileSync(join(ROOT, file), "utf8"));
    if (n) now[file] = n;
  }
  const grown = Object.entries(now)
    .filter(([f, n]) => n > (BUTTON_INTERIMS[f]?.count ?? 0))
    .map(([f, n]) => `${f}: ${n} raw <button>${BUTTON_INTERIMS[f] ? ` (interim allows ${BUTTON_INTERIMS[f]!.count}: ${BUTTON_INTERIMS[f]!.why})` : ""}`);
  assert.deepEqual(grown, [], "a kit-drawn screen may draw buttons only through kit rows and declared actions (ButtonRow)");
  const stale = Object.entries(BUTTON_INTERIMS)
    .filter(([f, e]) => Object.hasOwn(now, f) && now[f]! < e.count)
    .map(([f, e]) => `${f}: listed ${e.count}, draws ${now[f] ?? 0}`);
  assert.deepEqual(stale, [], "lower or remove these button interim entries: the list only shrinks");
  // Not vacuous: the scan counts raw buttons (a fixture of each self-closing and paired form), and the kit's own rows
  // (which draw buttons) are never in the scanned set.
  assert.equal(rawButtons(`<button type="button">Go</button>`), 1);
  assert.equal(rawButtons(`<div><button /></div>`), 1);
  assert.equal(rawButtons(`<button type="button" class="button">A</button>\n<button type="button" class="button">B</button>`), 2);
  assert.ok(!files.includes("src/components/form/rows.tsx") && !files.includes("src/components/form/page.tsx"), "the kit's own rows draw buttons and are never scanned");
});

test("R1: today's settings screens are a shrinking baseline", () => {
  const grown: string[] = [];
  const shrunk: string[] = [];
  for (const [file, n] of Object.entries(R1_BASELINE)) {
    let text: string;
    try {
      text = readFileSync(join(ROOT, file), "utf8");
    } catch {
      shrunk.push(`${file}: file is gone`);
      continue;
    }
    const now = r1Bypasses(file, text).length;
    if (now > n) grown.push(`${file}: ${n} → ${now}`);
    else if (now < n) shrunk.push(`${file}: ${n} → ${now}`);
  }
  assert.deepEqual(grown, [], "a settings screen gains no hand-drawn control or raw value: draw it with a kit row over a field binding");
  assert.deepEqual(shrunk, [], "lower or remove these R1 baseline entries: the list only shrinks");
  assert.deepEqual(Object.entries(R1_BASELINE).filter(([, n]) => n <= 0), [], "a screen with no bypasses stays off the R1 baseline");
});
