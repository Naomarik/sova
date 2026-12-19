// Run: pnpm test -- server/form-inventory.test.ts
// Every box, list and switch in Sova is drawn by the form kit (src/components/form/), so each one
// checks, shows and explains a bad value the same way. This scans src/**/*.tsx and the card toolkit
// for a control drawn by hand (<input, <textarea, <select, contenteditable) outside the kit. Each hit
// is either a named exemption below, with its reason, or counted in server/form-inventory-baseline.test.json:
// the controls not moved to the kit yet. The baseline only shrinks: a new control outside the kit
// fails here, and so does a file that now has fewer than its baseline says (lower it with
// WRITE_FORM_INVENTORY_SNAPSHOT=1 pnpm test -- server/form-inventory.test.ts, which never raises a count).
//
// It also holds rule R1 (settings methodology, section 3): on a kit-drawn settings screen every control
// is a kit row over a field binding. A bypass is structural, not read for meaning: a hand-drawn
// control, or any component tag written with a raw `value`, `checked`, `onInput` or `onChange` (the
// screen's own copy of a value or its own handler, instead of the field model's). A screen is kit-drawn
// when its panel renders Kit's PageView over its own page (src/lib/settings/kit-drawn.ts); its files are
// the real import graph of its panel — every module under src/ it imports, transitively (item 148), never
// a hand list — and they must have no bypass. Today's hand-drawn settings screens are listed below in
// the shrinking baseline; each screen that moves to kit rows comes off it.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { LOCAL_BUTTONS, settingBoundReason, type LocalButtonEntry } from "../src/lib/settings-kit/local-buttons.test.helper";
import { KIT_DRAWN } from "../src/lib/settings/kit-drawn";

const ROOT = join(import.meta.dirname, "..");
const KIT = "src/components/form/";
/** The kit's own modules: never scanned as screen files, and the import graph stops at them. */
const KIT_MODULES = [KIT, "src/lib/settings-kit/"];
const isKitModule = (file: string): boolean => KIT_MODULES.some((k) => file.startsWith(k));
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
  "src/components/KeyboardSettings.tsx": 3,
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
/** The opening tag starting at `lt`, to its matching `>` (quotes and braces respected). */
function tagText(text: string, lt: number): string {
  let i = lt + 1;
  let quote: string | null = null;
  let depth = 0;
  for (; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) break;
  }
  return text.slice(lt, i + 1);
}

function jsxTags(text: string): { name: string; attrs: string[]; raw: string }[] {
  const out: { name: string; attrs: string[]; raw: string }[] = [];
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
    out.push({ name: m[1]!, attrs, raw: text.slice(lt, i + 1) });
  }
  return out;
}

/** Native or kit input controls: a literal data-local on one of these is a local input control (item 150). */
const INPUT_TAG_NAMES = new Set(["input", "textarea", "select", "SearchField", "TextField", "TextArea", "NumberField", "Select"]);
/** The kit form components that draw an input: a local input drawn with one of them may carry raw value/handler props. */
const INPUT_COMPONENTS = new Set(["SearchField", "TextField", "TextArea", "NumberField", "Select"]);

/** The literal data-local name on a tag, or null. */
function dataLocalOf(tag: string): string | null {
  const d = /\sdata-local=(?:"([^"]+)"|'([^']+)'|\{\s*["']([^"']+)["']\s*\})/.exec(tag);
  return d?.[1] ?? d?.[2] ?? d?.[3] ?? null;
}

/**
 * Whether a source tag is a registered view-only local input (item 150): a literal data-local name with a kind "input"
 * LOCAL_BUTTONS entry for this file and name with a non-empty why, the file drawing that literal, and the file not
 * bound to a setting (no field binding, no form write, settingBoundReason).
 */
function registeredLocalInput(file: string, tag: string, fileText: string, registry: readonly LocalButtonEntry[]): boolean {
  const name = dataLocalOf(tag);
  if (!name) return false;
  if (!registry.some((e) => e.file === file && e.name === name && e.kind === "input" && e.why.trim() !== "")) return false;
  if (!fileText.includes(`data-local="${name}"`)) return false;
  return settingBoundReason(fileText) === null;
}

/**
 * The R1 bypasses in one file's source: a hand-drawn control, or a raw value or handler on a tag. A registered
 * view-only local input (item 150: data-local plus a kind "input" entry, never bound to a setting) is no bypass.
 */
function r1Bypasses(file: string, text: string, registry: readonly LocalButtonEntry[] = LOCAL_BUTTONS): string[] {
  const hits: string[] = [];
  for (const m of text.matchAll(/<(input|textarea|select)\b|\scontent[eE]ditable\s*=\s*[{"]/g)) {
    const kind = m[1] ?? "contenteditable";
    const tag = m[1] ? tagText(text, m.index!) : text.slice(m.index, Math.min(text.length, m.index! + 600));
    if (EXEMPT.some((x) => x.is(file, kind, tag))) continue;
    if (m[1] && registeredLocalInput(file, tag, text, registry)) continue;
    hits.push(`a hand-drawn <${kind}>`);
  }
  for (const tag of jsxTags(text)) {
    if (!/^[A-Z]/.test(tag.name)) continue; // native elements are counted above; <option value> is no input
    const raw = tag.attrs.filter((a) => RAW_PROPS.has(a));
    // Kit 120: PartPickButton's contract is the value it picks beside its field binding (`value`), never a screen's own copy.
    if (tag.name === "PartPickButton" && raw.length > 0 && raw.every((a) => a === "value")) continue;
    // Item 150: a registered view-only local input drawn with a kit input component is no bypass (its file holds no
    // field binding or form write; checked in registeredLocalInput).
    if (raw.length && INPUT_COMPONENTS.has(tag.name) && registeredLocalInput(file, tag.raw, text, registry)) continue;
    if (raw.length) hits.push(`<${tag.name}> given ${raw.join(", ")}`);
  }
  return hits;
}

/** The panel table: each screen's entry in src/components/settings/screens.tsx, the components it imports. */
const SCREEN_TABLE = "src/components/settings/screens.tsx";

/** Each screen's entry text in the panel table, by screen id (the same reading as src/lib/settings/kit-drawn.test.ts). */
function panelEntries(root: string = ROOT): Map<string, string> {
  const src = readFileSync(join(root, SCREEN_TABLE), "utf8");
  const start = src.indexOf("export const SCREEN_CHUNKS");
  assert.ok(start >= 0, `${SCREEN_TABLE} has its screen-chunk table`);
  const body = src.slice(start, src.indexOf("\n};", start));
  const out = new Map<string, string>();
  const keys = [...body.matchAll(/^\s{2}(?:"([a-z-]+)"|([a-z]+)):\s/gm)];
  keys.forEach((m, i) => out.set(m[1] ?? m[2]!, body.slice(m.index, keys[i + 1]?.index ?? body.length)));
  return out;
}

/** TypeScript's own module resolution, as tsconfig reads it (no extra dependency). */
const TS_RESOLVE: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
  jsx: ts.JsxEmit.Preserve,
  allowImportingTsExtensions: true,
  noEmit: true,
};
const tsHost = ts.createCompilerHost(TS_RESOLVE);

/** The file a relative import from `from` names under the repo's src/ (null when it doesn't resolve or isn't under src/). */
function resolveSrcImport(root: string, from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const resolved = ts.resolveModuleName(spec, join(root, from), TS_RESOLVE, tsHost).resolvedModule;
  if (!resolved) return null;
  const rel = relative(root, resolved.resolvedFileName).replace(/\\/g, "/");
  return rel.startsWith("src/") && /\.tsx?$/.test(rel) && !rel.endsWith(".d.ts") ? rel : null;
}

/**
 * Each named screen's real import graph (item 148): the component files its panel entry in screens.tsx imports, then
 * every module under src/ those import, transitively (relative imports, resolved with TypeScript). It stops at the
 * kit's own modules (src/components/form/, src/lib/settings-kit/), at everything outside src/ (shared/, pi-config/,
 * packages), and reads no test file. A screen helper that imports no kit module directly (Models' ModelsSearch.tsx)
 * is still in the graph: the scan is the screen's real reach, never a hand list of files.
 */
function screenImportGraph(root: string, screens: ReadonlySet<string>): string[] {
  const entries = panelEntries(root);
  const queue: string[] = [];
  for (const screen of screens) {
    const entry = entries.get(screen);
    if (entry === undefined) throw new Error(`form-inventory: ${screen} has no panel entry in ${SCREEN_TABLE}`);
    for (const m of entry.matchAll(/import\("(\.[^"]+)"\)/g)) {
      const file = resolveSrcImport(root, SCREEN_TABLE, m[1]!);
      if (file) queue.push(file);
    }
  }
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file) || !file.startsWith("src/") || isKitModule(file) || /\.test\.tsx?$/.test(file)) continue;
    seen.add(file);
    for (const imp of ts.preProcessFile(readFileSync(join(root, file), "utf8"), true, true).importedFiles) {
      const next = resolveSrcImport(root, file, imp.fileName);
      if (next && !seen.has(next)) queue.push(next);
    }
  }
  return [...seen].sort();
}

/** Every module under src/ the kit-drawn screens' panels reach (item 148); read once per run. */
let kitGraphCache: string[] | null = null;
const kitDrawnScreenGraph = (): string[] => (kitGraphCache ??= screenImportGraph(ROOT, new Set<string>(KIT_DRAWN)));
/** The .tsx modules of that graph: the files that draw controls. */
const kitDrawnComponents = (): string[] => kitDrawnScreenGraph().filter((f) => f.endsWith(".tsx"));

test("R1: a rebuilt settings screen draws only kit rows over field bindings", () => {
  const bad = kitDrawnComponents().flatMap((file) =>
    r1Bypasses(file, readFileSync(join(ROOT, file), "utf8")).map((hit) => `${file}: ${hit}`),
  );
  assert.deepEqual(bad, [], "a kit-drawn settings screen may draw no hand-drawn control and hold no raw value or handler: give every control a kit row over a field binding (src/components/form/)");
});

test("item 148: the bypass scan's file set is each kit-drawn screen's real import graph — transitive src modules, never kit modules, never outside src/", () => {
  // A synthetic panel: the screen component imports a helper that imports no kit module, plus the kit and an
  // outside-src module. The helper is found through the import graph; the kit and outside modules stay out.
  const root = mkdtempSync(join(tmpdir(), "form-inventory-148-"));
  try {
    mkdirSync(join(root, "src/components/settings"), { recursive: true });
    mkdirSync(join(root, "src/components/form"), { recursive: true });
    mkdirSync(join(root, "src/lib"), { recursive: true });
    mkdirSync(join(root, "shared/settings"), { recursive: true });
    writeFileSync(
      join(root, SCREEN_TABLE),
      'export const SCREEN_CHUNKS = {\n  demo: () => Promise.all([import("../DemoSettings"), import("../../../shared/settings/demo")]).then(([m]) => ({ view: () => <m.DemoPanel /> })),\n};\n',
    );
    writeFileSync(
      join(root, "src/components/DemoSettings.tsx"),
      'import { PageView } from "./form/page";\nimport { PAGE } from "../lib/demo-data";\nimport { DemoHelp } from "./DemoHelp";\nimport "./DemoSettings.css";\n',
    );
    writeFileSync(
      join(root, "src/components/DemoHelp.tsx"),
      'import { TextField } from "./form";\nexport const DemoHelp = (p: { v: string; set: (v: string) => void }) => <TextField label="Help" value={p.v} onInput={p.set} />;\n',
    );
    writeFileSync(join(root, "src/lib/demo-data.ts"), "export const demo = 1;\n");
    writeFileSync(join(root, "src/components/form/index.tsx"), "export const TextField = () => null;\n");
    writeFileSync(join(root, "shared/settings/demo.ts"), "export const DEMO = {};\n");
    const graph = screenImportGraph(root, new Set(["demo"]));
    assert.deepEqual(graph, ["src/components/DemoHelp.tsx", "src/components/DemoSettings.tsx", "src/lib/demo-data.ts"], "the graph follows the panel component's imports transitively under src/ and stops at the kit and outside src/");
    const help = readFileSync(join(root, "src/components/DemoHelp.tsx"), "utf8");
    assert.deepEqual(r1Bypasses("src/components/DemoHelp.tsx", help), ["<TextField> given value, onInput"], "a raw control planted in an imported helper is a bypass");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // The real tree on this branch: every kit-drawn screen's panel component and its transitive src modules are in
  // the graph; no kit module, no test file and nothing outside src/ is.
  const real = kitDrawnScreenGraph();
  const entries = panelEntries();
  for (const screen of KIT_DRAWN) {
    const entry = entries.get(screen);
    assert.ok(entry !== undefined, `${screen}: its panel entry exists`);
    const starts = [...entry!.matchAll(/import\("(\.[^"]+)"\)/g)].map((m) => resolveSrcImport(ROOT, SCREEN_TABLE, m[1]!)).filter((f): f is string => f !== null);
    assert.ok(starts.length > 0, `${screen}: its panel entry imports its component`);
    for (const f of starts) assert.ok(real.includes(f), `${screen}: ${f} is in its real import graph`);
  }
  assert.ok(real.some((f) => f.endsWith(".ts")), "the graph follows imported modules, not only .tsx files");
  assert.ok(real.every((f) => f.startsWith("src/") && !isKitModule(f)), "no kit module and nothing outside src/ is scanned");
  assert.ok(!real.some((f) => /\.test\.tsx?$/.test(f)), "test files are never scanned");
});

/**
 * Screen-local buttons (item 88) live as shared plain data in src/lib/settings-kit/local-buttons.test.helper.ts:
 * `{ file, name, why }` entries naming the screen source that draws a literal `data-local="<name>"` button, checked
 * both ways here (every data-local button drawn in a kit-drawn screen has an entry with a non-empty why, and every
 * entry is drawn somewhere) and read by R1 (item 145) from the same array, never a copy.
 */

/**
 * Raw `<button>` elements a kit-drawn screen still draws itself, waiting on kit work (General's hand-drawn confirms,
 * waiting on item 65): named SHRINK-ONLY interims, each with its count and why. Separate from LOCAL_BUTTONS, the
 * registry of real view-only local buttons. The list only shrinks: a count that grows fails, and so does one that fell.
 */
const BUTTON_INTERIMS: Readonly<Record<string, { count: number; why: string }>> = {
  "src/components/GeneralSettings.tsx": { count: 10, why: "General's hand-drawn confirms, waiting on item 65 (confirm text and buttons)" },
};

/** Native `<button>` elements without a `data-local` name in a comment-stripped source text: a named local button
 * belongs to LOCAL_BUTTONS, not to the shrink-only interim list. */
function rawButtons(text: string): number {
  return rawButtonLocals(text).filter((b) => b.name === null).length;
}

/** What is wrong with the kit-drawn screens' raw button counts against the shrink-only interim list (empty when all is well). */
function interimProblems(drawn: Record<string, number>, allowed: Readonly<Record<string, { count: number; why: string }>>): string[] {
  const grown = Object.entries(drawn)
    .filter(([f, n]) => n > (allowed[f]?.count ?? 0))
    .map(([f, n]) => `${f}: ${n} raw <button>${allowed[f] ? ` (interim allows ${allowed[f]!.count}: ${allowed[f]!.why})` : ""}`);
  const stale = Object.entries(allowed)
    .filter(([f, e]) => Object.hasOwn(drawn, f) && drawn[f]! < e.count)
    .map(([f, e]) => `${f}: listed ${e.count}, draws ${drawn[f] ?? 0}`);
  return [...grown, ...stale];
}

/** The real tree: the raw button counts of the .tsx modules in the kit-drawn screens' import graph against BUTTON_INTERIMS. */
function kitDrawnInterimProblems(): string[] {
  const drawn: Record<string, number> = {};
  for (const file of kitDrawnComponents()) {
    const n = rawButtons(stripComments(readFileSync(join(ROOT, file), "utf8")));
    if (n) drawn[file] = n;
  }
  return interimProblems(drawn, BUTTON_INTERIMS);
}

/** The 1-based line of a character offset in a source text. */
test("item 150: the registry covers view-only local inputs; an unregistered input and a registered input bound to a setting are both red", () => {
  const file = "src/components/XSearch.tsx";
  const search = `<SearchField label="Search" data-local="Search models" value={source.query()} onInput={(v) => source.setQuery(v)} />`;
  const raw = `<input type="search" class="input" data-local="Filter list" value={source.query()} onInput={(e) => source.setQuery(e.currentTarget.value)} />`;
  const inputEntry = { file, name: "Search models", kind: "input" as const, why: "view-only: filters the list; changes no setting, sends no write" };
  const filterEntry = { ...inputEntry, name: "Filter list" };
  const here = (text: string) => (f: string) => (f === file ? text : null);
  const scanned = (text: string) => [{ file, text }];
  // A registered view-only search input passes the registry and the bypass scan (kit SearchField and raw input alike).
  assert.deepEqual(localButtonProblems(scanned(search), [inputEntry], here(search)), []);
  assert.deepEqual(r1Bypasses(file, search, [inputEntry]), []);
  assert.deepEqual(localButtonProblems(scanned(raw), [filterEntry], here(raw)), []);
  assert.deepEqual(r1Bypasses(file, raw, [filterEntry]), []);
  // An unregistered one fails both ways: never data-local alone.
  assert.deepEqual(localButtonProblems(scanned(search), [], here(search)), [`${file}: local input "Search models" is not in LOCAL_BUTTONS`]);
  assert.deepEqual(r1Bypasses(file, search, []), ["<SearchField> given value, onInput"]);
  assert.deepEqual(localButtonProblems(scanned(raw), [], here(raw)), [`${file}: local input "Filter list" is not in LOCAL_BUTTONS`]);
  assert.deepEqual(r1Bypasses(file, raw, []), ["a hand-drawn <input>"]);
  // A registered input bound to a setting is red: no field binding, no form write.
  const bound = `<SearchField label="Search" data-local="Search models" value={field.text()} onInput={(v) => field.input(v)} />`;
  assert.deepEqual(localButtonProblems(scanned(bound), [inputEntry], here(bound)), [
    `${file}: local input "Search models" is bound to a setting (it reads or changes a field binding); a registered local input must be view-only: no field binding, no form write`,
  ]);
  assert.deepEqual(r1Bypasses(file, bound, [inputEntry]), ["<SearchField> given value, onInput"]);
  const boundRaw = `<input type="search" class="input" data-local="Filter list" value={form.field("models.query").text()} onInput={(e) => form.field("models.query").input(e.currentTarget.value)} />`;
  assert.ok(localButtonProblems(scanned(boundRaw), [filterEntry], here(boundRaw)).some((p) => p.includes("is bound to a setting")));
  assert.deepEqual(r1Bypasses(file, boundRaw, [filterEntry]), ["a hand-drawn <input>"]);
  // Kinds do not cross: a button entry does not cover a data-local input and an input entry does not cover a button.
  const buttonEntry = { file, name: "Search models", why: "a button of the same name" };
  assert.ok(localButtonProblems(scanned(search), [buttonEntry], here(search)).some((p) => p.includes('local input "Search models" is not in LOCAL_BUTTONS')));
  const btn = `<button type="button" data-local="Search models">Go</button>`;
  const cross = localButtonProblems(scanned(btn), [inputEntry], here(btn));
  assert.ok(cross.includes(`${file}: local button "Search models" is not in LOCAL_BUTTONS`));
  assert.ok(cross.includes(`${file}: LOCAL_BUTTONS names "Search models" but no local input data-local="Search models" is drawn (remove the entry)`));
  // A stale input entry, in a scanned file or read through lookup, fails too.
  assert.ok(localButtonProblems(scanned(`<div></div>`), [inputEntry], here(`<div></div>`)).some((p) => p.includes('no local input data-local="Search models" is drawn')));
});

const lineOf = (text: string, at: number): number => text.slice(0, at).split("\n").length;

/**
 * A source text with comments removed and line breaks kept (so line numbers still match the file), strings and
 * template literals kept: a commented-out `<button>` or cast isn't code and never counts.
 */
function stripComments(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const ch = text[i]!;
    if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < text.length) {
        const c = text[i]!;
        out += c;
        if (c === "\\") {
          out += text[i + 1] ?? "";
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Every raw `<button>` in a comment-stripped source: its literal data-local name (or null when it has none). */
function rawButtonLocals(text: string): { name: string | null; line: number }[] {
  const out: { name: string | null; line: number }[] = [];
  for (const m of text.matchAll(/<button\b/g)) {
    const start = m.index!;
    let i = start + "<button".length;
    let depth = 0;
    let quote: string | null = null;
    for (; i < text.length; i++) {
      const ch = text[i]!;
      if (quote) {
        if (ch === "\\") i++;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      else if (ch === ">" && depth === 0) break;
    }
    const tag = text.slice(start, i + 1);
    const name = /\sdata-local=(?:"([^"]+)"|'([^']+)'|\{\s*["']([^"']+)["']\s*\})/.exec(tag);
    out.push({ name: (name?.[1] ?? name?.[2] ?? name?.[3]) ?? null, line: lineOf(text, start) });
  }
  return out;
}

/** Every input control tag in a comment-stripped source with a literal data-local attribute: its name and line (item 150). */
function localInputLocals(text: string): { name: string; line: number }[] {
  const out: { name: string; line: number }[] = [];
  for (let lt = text.indexOf("<"); lt >= 0; lt = text.indexOf("<", lt + 1)) {
    const m = /^<([A-Za-z][\w.]*)/.exec(text.slice(lt, lt + 80));
    if (!m || !INPUT_TAG_NAMES.has(m[1]!)) continue;
    const raw = tagText(text, lt);
    const name = dataLocalOf(raw);
    if (name) out.push({ name, line: lineOf(text, lt) });
  }
  return out;
}

/**
 * What is wrong with scanned screen files' local controls against the LOCAL_BUTTONS registry (empty when all is well):
 * items 88 + 150 — raw buttons are named data-local and registered as buttons (or unnamed, red); view-only inputs are
 * data-local and registered with kind "input"; every entry's why is non-empty and its file draws the literal control;
 * and a file drawing a local input must not be bound to a setting (no field binding, no form write).
 */
function localButtonProblems(
  scanned: readonly { file: string; text: string }[],
  allowed: readonly LocalButtonEntry[],
  lookup: (file: string) => string | null = () => null,
): string[] {
  const problems: string[] = [];
  const drawnButtons = new Map<string, { name: string | null; line: number }[]>();
  const drawnInputs = new Map<string, { name: string; line: number }[]>();
  for (const { file, text } of scanned) {
    const clean = stripComments(text);
    const buttons = rawButtonLocals(clean);
    drawnButtons.set(file, buttons);
    for (const b of buttons) {
      if (b.name === null) {
        problems.push(`${file}: a raw <button> has no data-local name (give a screen-local button data-local="<name>", or draw a declared action with ButtonRow)`);
      } else if (!allowed.some((e) => e.file === file && e.name === b.name && (e.kind ?? "button") === "button")) {
        problems.push(`${file}: local button "${b.name}" is not in LOCAL_BUTTONS`);
      }
    }
    const inputs = localInputLocals(clean);
    drawnInputs.set(file, inputs);
    const bound = inputs.length > 0 ? settingBoundReason(clean) : null;
    for (const input of inputs) {
      if (!allowed.some((e) => e.file === file && e.name === input.name && e.kind === "input")) {
        problems.push(`${file}: local input "${input.name}" is not in LOCAL_BUTTONS`);
      }
      if (bound !== null) {
        problems.push(`${file}: local input "${input.name}" is bound to a setting (${bound}); a registered local input must be view-only: no field binding, no form write`);
      }
    }
  }
  for (const e of allowed) {
    if (!e.why.trim()) problems.push(`${e.file}: LOCAL_BUTTONS entry "${e.name}" has no why`);
    const scannedFile = drawnButtons.has(e.file);
    const clean = scannedFile ? "" : stripComments(lookup(e.file) ?? "");
    if ((e.kind ?? "button") === "input") {
      const inputs = scannedFile ? (drawnInputs.get(e.file) ?? []) : localInputLocals(clean);
      if (!inputs.some((b) => b.name === e.name)) problems.push(`${e.file}: LOCAL_BUTTONS names "${e.name}" but no local input data-local="${e.name}" is drawn (remove the entry)`);
    } else {
      const buttons = scannedFile ? (drawnButtons.get(e.file) ?? []) : rawButtonLocals(clean);
      if (!buttons.some((b) => b.name === e.name)) problems.push(`${e.file}: LOCAL_BUTTONS names "${e.name}" but no raw <button data-local="${e.name}"> is drawn (remove the entry)`);
    }
  }
  return problems;
}

/** The real tree: the LOCAL_BUTTONS registry matches every data-local button of the kit-drawn screens' import graph both ways. */
function kitDrawnLocalButtonProblems(): string[] {
  const scanned = kitDrawnComponents().map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));
  return localButtonProblems(scanned, LOCAL_BUTTONS, (file) => {
    const path = join(ROOT, file);
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  });
}

/** Identifiers a source imports from shared/settings (declared objects: OUTREACH, THEMES, SETTINGS and the like). */
function importedDeclarations(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
    if (!/shared\/settings\/(?!declare)/.test(m[2]!)) continue;
    for (const part of m[1]!.split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0]!.trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  }
  for (const m of text.matchAll(/import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+["'][^"']*shared\/settings\/[^"']+["']/g)) names.add(m[1]!);
  return names;
}

type CastOperand = { kind: "call" | "member" | "ident" | "other"; callee?: string; base?: string };

/** The expression immediately before a cast's `as`: its kind, a call's callee, or a member access's base. */
function castOperand(text: string, end: number): CastOperand {
  let i = end - 1;
  while (i >= 0 && /\s/.test(text[i]!)) i--;
  if (i < 0) return { kind: "other" };
  const ch = text[i]!;
  if (ch === ")") {
    let depth = 0;
    for (let j = i; j >= 0; j--) {
      if (text[j] === ")") depth++;
      else if (text[j] === "(") {
        depth--;
        if (depth === 0) {
          let k = j - 1;
          while (k >= 0 && /\s/.test(text[k]!)) k--;
          let s = k;
          while (s >= 0 && /[\w$]/.test(text[s]!)) s--;
          const callee = text.slice(s + 1, k + 1);
          return callee ? { kind: "call", callee } : { kind: "other" };
        }
      }
    }
    return { kind: "other" };
  }
  if (ch === "}") return { kind: "other" };
  if (ch === "]") {
    let depth = 0;
    for (let j = i; j >= 0; j--) {
      if (text[j] === "]") depth++;
      else if (text[j] === "[") {
        depth--;
        if (depth === 0) {
          let k = j - 1;
          while (k >= 0 && /\s/.test(text[k]!)) k--;
          let s = k;
          while (s >= 0 && /[\w$.]/.test(text[s]!)) s--;
          const base = text.slice(s + 1, k + 1);
          return base ? { kind: "member", base } : { kind: "other" };
        }
      }
    }
    return { kind: "other" };
  }
  if (/[\w$]/.test(ch)) {
    let s = i;
    while (s >= 0 && /[\w$.]/.test(text[s]!)) s--;
    const base = text.slice(s + 1, i + 1);
    return { kind: base.includes(".") ? "member" : "ident", base };
  }
  return { kind: "other" };
}

/** Casts to Action or ActionBinding that a screen may not write (empty when all are kit-made or declared objects). */
function castProblems(file: string, source: string): string[] {
  const text = stripComments(source);
  const declared = importedDeclarations(text);
  const problems: string[] = [];
  for (const m of text.matchAll(/\bas\s+(Action|ActionBinding)\b/g)) {
    const type = m[1]!;
    const line = lineOf(text, m.index!);
    const before = text.slice(Math.max(0, m.index! - 60), m.index!);
    if (/\bas\s+unknown\s*$/.test(before)) {
      problems.push(`${file}:${line}: casts as unknown as ${type}`);
      continue;
    }
    const op = castOperand(text, m.index!);
    const kitMaker = op.kind === "call" && ["createAction", "createActionPart"].some((k) => op.callee === k || op.callee?.endsWith(`.${k}`));
    const declaredObject = (op.kind === "member" || op.kind === "ident") && declared.has((op.base ?? "").split(".")[0]!);
    if (!kitMaker && !declaredObject) problems.push(`${file}:${line}: casts to ${type} on something that isn't a kit-made binding or a declared object`);
  }
  return problems;
}

/** The real tree: no module in a kit-drawn screen's import graph casts a value to Action or ActionBinding. */
function castProblemsInScreens(): string[] {
  return kitDrawnScreenGraph().flatMap((file) => castProblems(file, readFileSync(join(ROOT, file), "utf8")));
}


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

// ---------- Item 88: the local-button registry, the interim list, and no forged Action casts ----------

test("item 88: LOCAL_BUTTONS is the registry of kit-drawn screens' view-only local buttons: drawn <-> listed, each with a why", () => {
  const file = "src/components/XSettings.tsx";
  const text = `<button type="button" data-local="Copy Path">Copy Path</button>`;
  const entry = { file, name: "Copy Path", why: "copies the stored path" };
  const here = (map: Record<string, string> = {}) => (f: string) => map[f] ?? null;
  // A data-local button with no registry entry fails.
  assert.deepEqual(localButtonProblems([{ file, text }], [], here({ [file]: text })), [`${file}: local button "Copy Path" is not in LOCAL_BUTTONS`]);
  // A listed button drawn with a non-empty why passes.
  assert.deepEqual(localButtonProblems([{ file, text }], [entry], here({ [file]: text })), []);
  // An entry with an empty why fails.
  assert.deepEqual(localButtonProblems([{ file, text }], [{ ...entry, why: "  " }], here({ [file]: text })), [`${file}: LOCAL_BUTTONS entry "Copy Path" has no why`]);
  // A stale registry entry (its button no longer drawn) fails.
  assert.deepEqual(localButtonProblems([{ file, text: `<div>no buttons</div>` }], [entry], here({ [file]: `<div>no buttons</div>` })), [
    `${file}: LOCAL_BUTTONS names "Copy Path" but no raw <button data-local="Copy Path"> is drawn (remove the entry)`,
  ]);
  // Every entry is drawn somewhere: a file outside the scanned kit-drawn set is checked in its own source too.
  assert.deepEqual(localButtonProblems([{ file, text: `<div></div>` }], [{ file: "src/components/Other.tsx", name: "Other", why: "opens a local card" }], here()), [
    'src/components/Other.tsx: LOCAL_BUTTONS names "Other" but no raw <button data-local="Other"> is drawn (remove the entry)',
  ]);
  assert.deepEqual(
    localButtonProblems([{ file, text: `<div></div>` }], [{ file: "src/components/Other.tsx", name: "Other", why: "opens a local card" }], here({ "src/components/Other.tsx": `<button data-local="Other">Other</button>` })),
    [],
  );
  // An unnamed raw button fails, and its listed name is then stale too.
  assert.deepEqual(localButtonProblems([{ file, text: `<button type="button">Copy Path</button>` }], [entry], here({ [file]: `<button type="button">Copy Path</button>` })), [
    `${file}: a raw <button> has no data-local name (give a screen-local button data-local="<name>", or draw a declared action with ButtonRow)`,
    `${file}: LOCAL_BUTTONS names "Copy Path" but no raw <button data-local="Copy Path"> is drawn (remove the entry)`,
  ]);
  // Two buttons with one listed name both pass; comments are stripped (a commented-out button is no button and satisfies no entry).
  assert.deepEqual(localButtonProblems([{ file, text: `<button data-local="Copy Path">A</button><button data-local="Copy Path">B</button>` }], [entry], here({ [file]: text })), []);
  assert.deepEqual(localButtonProblems([{ file, text: `// <button data-local="Gone">Gone</button>\n/* <button data-local="X"> */` }], [], here({ [file]: `// <button data-local="Gone">` })), []);
  // The real tree: the registry names each file's button once, every entry has a why, and it matches the drawn buttons both ways.
  const keys = LOCAL_BUTTONS.map((e) => `${e.file}|${e.name}`);
  assert.equal(new Set(keys).size, keys.length, "LOCAL_BUTTONS names a file's button once");
  assert.deepEqual(kitDrawnLocalButtonProblems(), []);
});

test("item 88: raw buttons waiting on kit work stay in the shrink-only BUTTON_INTERIMS list, separate from the LOCAL_BUTTONS registry", () => {
  const general = "src/components/GeneralSettings.tsx";
  assert.equal(BUTTON_INTERIMS[general]?.count, 10);
  assert.match(BUTTON_INTERIMS[general]?.why ?? "", /item 65/);
  // An interim count that grows fails; one that falls is stale (shrink-only); a file not yet kit-drawn is dormant.
  assert.deepEqual(interimProblems({ [general]: 11 }, BUTTON_INTERIMS), [
    `${general}: 11 raw <button> (interim allows 10: ${BUTTON_INTERIMS[general]!.why})`,
  ]);
  assert.deepEqual(interimProblems({ [general]: 10 }, BUTTON_INTERIMS), []);
  assert.deepEqual(interimProblems({ [general]: 9 }, BUTTON_INTERIMS), [`${general}: listed 10, draws 9`]);
  assert.deepEqual(interimProblems({ "src/components/Other.tsx": 3 }, BUTTON_INTERIMS), ["src/components/Other.tsx: 3 raw <button>"]);
  assert.deepEqual(interimProblems({}, BUTTON_INTERIMS), [], "a file not yet kit-drawn is dormant in the interim list");
  // A kit-drawn screen drawing one registered data-local button and no interim entry passes: the interim scan counts
  // only unnamed raw buttons (a named local button belongs to LOCAL_BUTTONS, not the shrink-only interim list).
  const fixture = "src/components/Fixture.tsx";
  const text = `export const F = () => <button type="button" data-local="Copy Path">Copy Path</button>;`;
  assert.deepEqual(localButtonProblems([{ file: fixture, text }], [{ file: fixture, name: "Copy Path", why: "copies the path" }], () => text), [], "the data-local button is registered");
  assert.deepEqual(interimProblems({ [fixture]: rawButtons(stripComments(text)) }, {}), [], "a registered local button counts as no interim raw button");
  assert.equal(rawButtons(stripComments(`<button type="button">Go</button>`)), 1, "an unnamed raw button still counts for the interim list");
  // The real tree: the interim counts match the kit-drawn screens' raw buttons.
  assert.deepEqual(kitDrawnInterimProblems(), []);
});

test("item 88: no kit-drawn screen casts a value to Action or ActionBinding (only a kit maker's result or a declared object from shared/settings)", () => {
  const file = "src/components/XSettings.tsx";
  const head = `import type { Action, ActionBinding } from "../../shared/settings/declare";\nimport { OUTREACH } from "../../shared/settings/outreach";\n`;
  // A clone of a declaration, or an object literal, cast to Action/ActionBinding fails.
  const clone = castProblems(file, `${head}const a = ({ ...OUTREACH["outreach.check"], label: "X" }) as Action;\n`);
  assert.equal(clone.length, 1, JSON.stringify(clone));
  assert.match(clone[0]!, /^src\/components\/XSettings\.tsx:3: casts to Action on something that isn't a kit-made binding or a declared object/);
  // `as unknown as ...` is always forbidden, even on a declared object.
  const unknown = castProblems(file, `${head}const a = OUTREACH["outreach.check"] as unknown as Action;\n`);
  assert.equal(unknown.length, 1, JSON.stringify(unknown));
  assert.match(unknown[0]!, /as unknown as Action/);
  assert.equal(castProblems(file, `${head}const a = ({ id: "x" }) as unknown as ActionBinding;`).length, 1);
  // A literal cast to ActionBinding fails too.
  assert.equal(castProblems(file, `${head}const a = { id: "x", label: "X", kind: "action", save: "action", words: [], effects: [] } as ActionBinding;`).length, 1);
  // The result of a kit maker (createAction/createActionPart) and a declared object from shared/settings may be cast.
  assert.deepEqual(castProblems(file, `${head}const a = createAction(OUTREACH["outreach.check"], run, t, cells) as ActionBinding;`), []);
  assert.deepEqual(castProblems(file, `${head}const a = createActionPart(decl, run, t, cells) as ActionBinding;`), []);
  assert.deepEqual(castProblems(file, `${head}const a = OUTREACH["outreach.check"] as Action;`), []);
  // Comments mention casts harmlessly (comments are stripped first).
  assert.deepEqual(castProblems(file, `${head}// const a = ({ ...decl }) as unknown as Action;\n/* const b = { ...x } as ActionBinding; */`), []);
  // The real tree: no kit-drawn screen file or its screen module casts to Action/ActionBinding.
  assert.deepEqual(castProblemsInScreens(), []);
});
