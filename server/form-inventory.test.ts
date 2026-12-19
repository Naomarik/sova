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
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
  "src/components/KeyboardSettings.tsx": 3,
  "src/components/McpServerRow.tsx": 4,
  "src/components/MemorySettings.tsx": 4,
  "src/components/ModelsSettings.tsx": 6,
  "src/components/OutreachSettings.tsx": 9,
  "src/components/OverseerSettings.tsx": 12,
  "src/components/ProfilesSettings.tsx": 10,
  "src/components/ProviderKeys.tsx": 3,
  "src/components/SessionTitleSettings.tsx": 6,
  "src/components/SubagentProfilesSettings.tsx": 15,
  "src/components/SummarizerSettings.tsx": 5,
  "src/components/ThemesSettings.tsx": 1,
  "src/components/TypographySection.tsx": 2,
  "src/components/settings/QueueSwitch.tsx": 1,
};

/** The attribute names a rebuilt screen never writes on a component: a raw value or its own handler. */
const RAW_PROPS = new Set(["value", "checked", "onInput", "onChange"]);

/** Kit's own controls whose API takes the screen's values and handler (item 62's confirm-option boxes). */
const KIT_PROPS_OK = new Set(["ConfirmOptions"]);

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
    if (KIT_PROPS_OK.has(tag.name)) continue;
    const raw = tag.attrs.filter((a) => RAW_PROPS.has(a));
    // Kit 120: PartPickButton's contract is the value it picks beside its field binding (`value`), never a screen's own copy.
    if (tag.name === "PartPickButton" && raw.length > 0 && raw.every((a) => a === "value")) continue;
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
 * Screen-local buttons (item 88): a kit-drawn screen draws buttons through kit rows and declared actions (ButtonRow).
 * A raw `<button>` with no declaration is a real view-only local button (opens a card, cancels a local form, copies a
 * path), and belongs in this REGISTRY: it carries a literal `data-local="<name>"` and the entry below names its file,
 * that name and why. It is checked both ways: every data-local button drawn in a kit-drawn screen has an entry (file +
 * name) with a non-empty why, and every entry is drawn somewhere (an entry whose button is gone fails as stale).
 */
const MCP = "src/components/McpSettings.tsx";
const LOCAL_BUTTONS: readonly { file: string; name: string; why: string }[] = [
  {
    file: "src/components/SearchSettings.tsx",
    name: "Copy Path",
    why: "Search's Copy Path beside the Stored in path copies the settings file path to the clipboard (J-150, addition #14); view-only, saves nothing",
  },
  { file: "src/components/ExtensionsSettings.tsx", name: "Keep", why: "cancels Remove's inline confirmation, changing only the view (no declaration, no effects, no find entry)" },
  { file: "src/components/ExtensionsSettings.tsx", name: "Choose Another Folder", why: "reopens the folder picker after a selection, changing only the view (no declaration, no effects, no find entry)" },
  { file: "src/components/ExtensionsSettings.tsx", name: "Cancel", why: "closes the add flow or drops the review, changing only the view (both Cancels; no declaration, no effects, no find entry)" },
  { file: MCP, name: "Add Server", why: "opens the inline Add Server form (today's button, always on)" },
  { file: MCP, name: "How to add it tab", why: "switches the inline form between Address, Command and Paste from Another Tool" },
  { file: MCP, name: "Cancel form", why: "closes the inline Add/Edit form without saving" },
  { file: MCP, name: "Close result", why: "closes the Add and Check result row" },
  { file: MCP, name: "Open server", why: "opens or closes a server card from its name row" },
  { file: MCP, name: "Details", why: "opens or closes a server card's details fold" },
  { file: MCP, name: "Review", why: "opens a waiting server's card to read what it runs (never one-click Approve)" },
  { file: MCP, name: "Edit", why: "opens the inline Edit form for this server" },
  { file: MCP, name: "Sign In (closed)", why: "opens the sign-in dialog from a closed card that needs a sign-in" },
  { file: MCP, name: "Sign In (open)", why: "opens the sign-in dialog from an open card" },
  { file: MCP, name: "Replace", why: "opens the masked box to type a replacement secret" },
  { file: MCP, name: "Cancel replacement", why: "closes the replacement box without saving" },
  { file: "src/components/ExperimentalSettings.tsx", name: "Antigravity Account", why: "the J-153 view-only link to Accounts → Antigravity, shown by the saved Antigravity switch" },
  { file: "src/components/DecisionSettings.tsx", name: "Cancel", why: "closes the key box and discards the typed key (DEC-018): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Replace Key", why: "opens the key box over a stored key (DEC-019): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Check Again", why: "re-reads the fallback model options after their read failed (DEC-028): a view-only local button, no declared action" },
  { file: "src/components/DecisionSettings.tsx", name: "Suggested", why: "each suggestion button picks that whole fallback choice into the staged form (DEC-031): a view-only local button, no declared action" },
  { file: "src/lib/voice-screen.tsx", name: "Show Log", why: "Show Log / Hide Log folds the setup log, changing only the view (VOI-011; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Copy Command", why: "Copy Command copies the setup packages' or Parakeet's install command to the clipboard and marks it Copied., changing only the view (VOI-015, VOI-046; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Copy Path", why: "Copy Path beside a copied model's path copies that path to the clipboard, changing only the view (addition #14; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Calibrate", why: "Calibrate This Device / Calibrate Again opens the recording flow, changing only the view; each recorded sentence uploads through the declared voice.calibrate binding (VOI-053)" },
  { file: "src/lib/voice-screen.tsx", name: "Done", why: "Done dismisses an unchanged calibration result, changing only the view (VOI-075; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Compare Row", why: "a score row opens or closes its recorded clips' comparison, a read that changes only the view (VOI-077; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Cancel Calibration", why: "Cancel Calibration leaves the recording flow, changing only the view; clips already kept stay (VOI-065; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Next Sentence", why: "Next Sentence moves to the next sentence to read, changing only the view (VOI-062; no declaration, no effects, no find entry)" },
  { file: "src/lib/voice-screen.tsx", name: "Skip Sentence", why: "Skip Sentence moves past a sentence with no clip, changing only the view (VOI-064; no declaration, no effects, no find entry)" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "keep-editing", why: "stays on the current project with its staged edits when switching projects asks" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "discard-and-switch", why: "drops the staged edits and switches to the picked project; a local navigation choice" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "cancel-turn-off", why: "dismisses the queue switch's turn-off confirm without turning it off" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "save-project", why: "stages the landing or scan choice for the project file's own confirm" },
  { file: "src/components/MergeQueueClickParts.tsx", name: "cancel-override", why: "closes the landing or scan editor and drops its pending choice" },
  { file: "src/components/MergeQueueFieldEditors.tsx", name: "show-more-checks", why: "reveals or folds the checks past the first shown rows" },
  { file: "src/components/MergeQueueFieldEditors.tsx", name: "change-model", why: "opens the inline review or thread model picker" },
  { file: "src/components/MergeQueueSettings.tsx", name: "open-review-folder", why: "opens or closes the review instructions folder viewer" },
  { file: "src/components/MergeQueueSettings.tsx", name: "open-thread-folder", why: "opens or closes the merge-thread playbooks folder viewer" },
  { file: "src/components/MergeQueueProposed.tsx", name: "cancel-confirm", why: "backs out of the project-file save's own confirm without committing" },
  { file: "src/components/MergeQueueProposed.tsx", name: "discard-changes", why: "drops the staged project-file edits without saving" },
];

/**
 * Raw `<button>` elements a kit-drawn screen still draws itself, waiting on kit work (General's hand-drawn confirms,
 * waiting on item 65): named SHRINK-ONLY interims, each with its count and why. Separate from LOCAL_BUTTONS, the
 * registry of real view-only local buttons. The list only shrinks: a count that grows fails, and so does one that fell.
 */
const BUTTON_INTERIMS: Readonly<Record<string, { count: number; why: string }>> = {};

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

/** The real tree: the raw button counts of the files of kit-drawn screens against BUTTON_INTERIMS. */
function kitDrawnInterimProblems(): string[] {
  const drawn: Record<string, number> = {};
  for (const file of rebuiltScreenFiles(new Set<string>(KIT_DRAWN))) {
    const n = rawButtons(stripComments(readFileSync(join(ROOT, file), "utf8")));
    if (n) drawn[file] = n;
  }
  return interimProblems(drawn, BUTTON_INTERIMS);
}

/** The 1-based line of a character offset in a source text. */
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

/** Every raw `<button>` in a comment-stripped source: its literal data-local name (or null when it has none), its
 * line, and its static visible words when they can be read (used to name the button in a failure). */
function rawButtonLocals(text: string): { name: string | null; line: number; words: string }[] {
  const out: { name: string | null; line: number; words: string }[] = [];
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
    const close = text.indexOf("</button>", i + 1);
    const inner = close >= 0 ? text.slice(i + 1, close) : "";
    const words = inner.replace(/<[^>]*>/g, " ").replace(/\{[^{}]*\}/g, " ").replace(/\s+/g, " ").trim();
    out.push({ name: (name?.[1] ?? name?.[2] ?? name?.[3]) ?? null, line: lineOf(text, start), words });
  }
  return out;
}

/** What is wrong with a set of scanned screen files' raw buttons and the LOCAL_BUTTONS registry (empty when all is well). */
function localButtonProblems(
  scanned: readonly { file: string; text: string }[],
  allowed: readonly { file: string; name: string; why: string }[],
  lookup: (file: string) => string | null = () => null,
): string[] {
  const problems: string[] = [];
  const drawn = new Map<string, { name: string | null; line: number; words: string }[]>();
  for (const { file, text } of scanned) {
    const buttons = rawButtonLocals(stripComments(text));
    drawn.set(file, buttons);
    for (const b of buttons) {
      if (b.name === null) {
        problems.push(`${file}:${b.line}: a raw <button>${b.words ? ` "${b.words}"` : ""} has no data-local name (give a screen-local button data-local="<name>", or draw a declared action with ButtonRow)`);
      } else if (!allowed.some((e) => e.file === file && e.name === b.name)) {
        problems.push(`${file}: local button "${b.name}" is not in LOCAL_BUTTONS`);
      }
    }
  }
  for (const e of allowed) {
    if (!e.why.trim()) problems.push(`${e.file}: LOCAL_BUTTONS entry "${e.name}" has no why`);
    const buttons = drawn.get(e.file) ?? rawButtonLocals(stripComments(lookup(e.file) ?? ""));
    if (!buttons.some((b) => b.name === e.name)) problems.push(`${e.file}: LOCAL_BUTTONS names "${e.name}" but no raw <button data-local="${e.name}"> is drawn (remove the entry)`);
  }
  return problems;
}

/** The real tree: the LOCAL_BUTTONS registry matches every data-local button of kit-drawn screens both ways. */
function kitDrawnLocalButtonProblems(): string[] {
  const scanned = rebuiltScreenFiles(new Set<string>(KIT_DRAWN)).map((file) => ({ file, text: readFileSync(join(ROOT, file), "utf8") }));
  return localButtonProblems(scanned, LOCAL_BUTTONS, (file) => {
    const path = join(ROOT, file);
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  });
}

/**
 * The files that draw or back each kit-drawn screen: its .tsx components (rebuiltScreenFiles) and its own modules under
 * src/lib (a <screen>-screen.ts / -source.ts helper, its page and forms modules, any module importing the kit contracts
 * or the screen's page or declarations). Kit files and tests are never screen files.
 */
function kitDrawnScreenFiles(): string[] {
  const rebuilt = new Set<string>(KIT_DRAWN);
  const components = rebuiltScreenFiles(rebuilt);
  const modules = files("src").filter((f) => {
    if (f.startsWith(KIT) || f.startsWith("src/lib/settings-kit/") || /\.test\.tsx?$/.test(f) || Object.hasOwn(R1_BASELINE, f)) return false;
    if (f.endsWith(".tsx") || components.includes(f)) return false;
    const text = readFileSync(join(ROOT, f), "utf8");
    if (/from\s+["'][^"']*shared\/settings-kit(?:\/index)?["']/.test(text)) return true;
    for (const s of rebuilt) {
      const names = [s, s.replace(/-/g, "")];
      if (names.some((n) => new RegExp(`from\\s+["'][^"']*settings-pages/${n}(?:\\.ts)?["']`).test(text))) return true;
      if (names.some((n) => new RegExp(`from\\s+["'][^"']*shared/settings/${n}(?:\\.ts)?["']`).test(text))) return true;
      const base = f.slice(f.lastIndexOf("/") + 1).toLowerCase();
      if (names.some((n) => base.startsWith(`${n}-`) || base === `${n}.ts`)) return true;
    }
    return false;
  });
  return [...new Set([...components, ...modules])].sort();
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

/** The real tree: no kit-drawn screen's files or screen modules cast a value to Action or ActionBinding. */
function castProblemsInScreens(): string[] {
  return kitDrawnScreenFiles().flatMap((file) => castProblems(file, readFileSync(join(ROOT, file), "utf8")));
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
    `${file}:1: a raw <button> "Copy Path" has no data-local name (give a screen-local button data-local="<name>", or draw a declared action with ButtonRow)`,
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
  // General's hand-drawn confirms moved to Kit 65 and its entry is gone; the list stays for any screen still waiting.
  assert.equal(Object.hasOwn(BUTTON_INTERIMS, "src/components/GeneralSettings.tsx"), false, "General's interim entry is gone with its hand-drawn buttons");
  const file = "src/components/YSettings.tsx";
  const interim = { [file]: { count: 10, why: "hand-drawn confirms, waiting on kit item 65" } };
  // An interim count that grows fails; one that falls is stale (shrink-only); a file not yet kit-drawn is dormant.
  assert.deepEqual(interimProblems({ [file]: 11 }, interim), [`${file}: 11 raw <button> (interim allows 10: hand-drawn confirms, waiting on kit item 65)`]);
  assert.deepEqual(interimProblems({ [file]: 10 }, interim), []);
  assert.deepEqual(interimProblems({ [file]: 9 }, interim), [`${file}: listed 10, draws 9`]);
  assert.deepEqual(interimProblems({ "src/components/Other.tsx": 3 }, interim), ["src/components/Other.tsx: 3 raw <button>"]);
  assert.deepEqual(interimProblems({}, interim), [], "a file not yet kit-drawn is dormant in the interim list");
  // A kit-drawn screen drawing one registered data-local button and no interim entry passes: the interim scan counts
  // only unnamed raw buttons (a named local button belongs to LOCAL_BUTTONS, not the shrink-only interim list).
  const fixture = "src/components/Fixture.tsx";
  const text = `export const F = () => <button type="button" data-local="Copy Path">Copy Path</button>;`;
  assert.deepEqual(localButtonProblems([{ file: fixture, text }], [{ file: fixture, name: "Copy Path", why: "copies the path" }], () => text), [], "the data-local button is registered");
  assert.deepEqual(interimProblems({ [fixture]: rawButtons(stripComments(text)) }, {}), [], "a registered local button counts as no interim raw button");
  assert.equal(rawButtons(stripComments(`<button type="button">Go</button>`)), 1, "an unnamed raw button still counts for the interim list");
  // The real tree: the interim counts match the kit-drawn screens' raw buttons (none waiting now).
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
