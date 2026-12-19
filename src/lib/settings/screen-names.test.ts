// The "Settings → Name" rule: a Settings screen is named from the one name table
// (shared/settings-screen-names.ts), never retyped.
// - In src/: every on-screen "Settings → <screen>" is built with settingsPath(), so no literal "Settings → "
//   is left in src's non-comment code (test files and stylesheets are skipped; a phone's own
//   WhatsApp → Settings → Linked devices path is not Sova's Settings).
// - Outside src/ (server, shared, pi-config/extensions, system-playbooks): every "Settings → X" names a
//   current label in SETTINGS_TAB_LABEL, or one of the declared section phrases or other surfaces below.
//   Old screen names fail: the eight "Settings → Organizations" lines this branch doesn't own sit in
//   BASELINE, which only shrinks (a new one fails; a fixed one fails until its row is removed).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { SETTINGS_TAB_LABEL, SETTINGS_TABS, settingsPath, type SettingsTab } from "../../../shared/settings-screen-names";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const LABELS = [...new Set(Object.values(SETTINGS_TAB_LABEL))].sort((a, b) => b.length - a.length);
const ARROW = "Settings → ";

/** A section name written as "Settings → <Section>" today, with the screen that holds it. */
const SECTION_PHRASES: Readonly<Record<string, SettingsTab>> = {
  Updates: "general",
  Sessions: "summaries",
  Limits: "overseer",
  "Extra instructions": "overseer",
};

/** Text that says "Settings → …" without naming a Sova Settings screen, pinned by a test or another surface. */
const OTHER_SURFACES: Readonly<Record<string, string>> = {
  "What may happen without you": "the project's Settings tab section (shared/settings-reference.ts changedAt, pinned by references.snapshot.json)",
  "Sessions it starts": "the project's Settings tab section (same reference)",
  "Offers (Approve Run Buttons)": "the project's Settings tab section (same reference)",
  "Public Links, Where links open": "the old capitalised spelling pinned by shared/sova-settings-reference.ts and references.snapshot.json",
  "Configure model cycling": "Pi's own settings menu (pi-config/extensions/command-palette/README.md)",
  "Renamed ": "the Overseer's rename proof, which renames a tab to “Renamed <tab>” in server/overseer-tools.test.ts",
};

/** The one file that defines the helper and writes "Settings → <name>" as its own description. */
const DEFINES_HELPER = "shared/settings-screen-names.ts";

interface Phrase {
  phrase: string;
  kind: "section" | "other";
  means: string;
}
const PHRASES: readonly Phrase[] = [
  ...Object.entries(SECTION_PHRASES).map(([phrase, screen]): Phrase => ({ phrase, kind: "section", means: screen })),
  ...Object.entries(OTHER_SURFACES).map(([phrase, means]): Phrase => ({ phrase, kind: "other", means })),
].sort((a, b) => b.phrase.length - a.phrase.length);

/** Shrink-only: "Settings → Organizations" lines left in files owned elsewhere (the screen is Hand-off defaults now). */
const BASELINE: readonly { file: string; text: string }[] = [
  { file: "server/settings-readers/not-places/organizations.test.helper.ts", text: `"server/project-assistant-routes.ts": { why: "Settings → Organizations' own GET and the assistant default's route" },` },
  { file: "server/settings-proof/organizations.test.ts", text: "// Settings → Organizations, proven in every place that must follow it (al_1 a3; the rule is" },
  { file: "server/settings-proof/self-test.test.ts", text: "// history did, on real bindings (Settings → Organizations), and the proof must turn red for it:" },
  { file: "server/settings-proof/bindings/models.test.helper.ts", text: "/** The Project Assistant's default reply model set to PROOF_PI_MODEL, as Settings → Organizations saves it. */" },
  { file: "server/settings-proof/bindings/organizations.test.helper.ts", text: "* Settings → Organizations, proven (shared/settings/organizations.ts). Saved the way the screen saves:" },
  { file: "shared/settings/organizations.ts", text: "* Settings → Organizations (the hand-off sessions' defaults, §app.baton/goal-and-loadout): the message limit" },
  { file: "pi-config/extensions/mode/create/overseers.md", text: "- By: Card or Screen. The default is the Sova-wide setting `assistant.default`, or Settings → Organizations; a project's is `overseer.assistant-models`. An organization's pick is on its Owner card, with no card of Create's." },
  { file: "pi-config/extensions/mode/create/overseers.md", text: "- By: Screen. The organization's Settings tab, and Settings → Organizations." },
];
const baselineKey = (file: string, text: string) => `${file}\0${text}`;
const BASELINE_KEYS = new Set(BASELINE.map((b) => baselineKey(b.file, b.text)));

const SRC_TEXT = /\.(?:tsx?|mjs|js)$/;
const OUTSIDE_TEXT = /\.(?:tsx?|mjs|js|md|json|css|html)$/;
const isTest = (rel: string) => /\.test\.|\.helper\.|test-fixtures/.test(rel);

function walk(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "node_modules" || name === ".git") return [];
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return walk(p, pattern);
    return pattern.test(name) ? [p] : [];
  });
}
const srcFiles = () => walk(join(ROOT, "src"), SRC_TEXT).map((p) => relative(ROOT, p)).filter((rel) => !isTest(rel));
const outsideFiles = () => ["server", "shared", "pi-config/extensions", "system-playbooks"].flatMap((dir) => walk(join(ROOT, dir), OUTSIDE_TEXT)).map((p) => relative(ROOT, p));

/** Code without comments (a comment naming a screen is not on screen); strings stay. */
const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;
const trimmedLineAt = (text: string, index: number) => {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end === -1 ? text.length : end).trim();
};

/** src's rule: no literal "Settings → " in code; a WhatsApp phone path is not Sova's Settings, and is counted. */
function srcFindings(rel: string, raw: string): { bad: string[]; whatsApp: number } {
  const text = code(raw);
  const bad: string[] = [];
  let whatsApp = 0;
  for (const m of text.matchAll(new RegExp(ARROW, "g"))) {
    const at = m.index!;
    if (text.slice(Math.max(0, at - 12), at).endsWith("WhatsApp → ")) {
      whatsApp++;
      continue;
    }
    const line = lineOf(text, at);
    bad.push(`${rel}:${line}: a literal "${text.slice(at, at + 50).split("\n")[0]!.trim()}" — build it with settingsPath(...)`);
  }
  return { bad, whatsApp };
}

const labelAt = (rest: string): string | null => {
  for (const label of LABELS) {
    if (!rest.startsWith(label)) continue;
    const next = rest.charAt(label.length);
    if (next === "" || !/[A-Za-z0-9]/.test(next)) return label;
  }
  return null;
};
const phraseAt = (rest: string): Phrase | null => {
  for (const p of PHRASES) {
    if (!rest.startsWith(p.phrase)) continue;
    const next = rest.charAt(p.phrase.length);
    if (next === "" || !/[A-Za-z0-9]/.test(next)) return p;
  }
  return null;
};

interface OutsideScan {
  bad: { file: string; line: number; text: string }[];
  baselineSeen: Set<string>;
  counts: { labels: number; phrases: Map<string, number>; others: Map<string, number>; whatsApp: number; dynamic: number };
}

/** Outside src's rule: a current label, a declared phrase, or a baseline line; old names anywhere else fail. */
function outsideFindings(rel: string, raw: string): OutsideScan {
  const scan: OutsideScan = { bad: [], baselineSeen: new Set(), counts: { labels: 0, phrases: new Map(), others: new Map(), whatsApp: 0, dynamic: 0 } };
  for (const m of raw.matchAll(new RegExp(ARROW, "g"))) {
    const at = m.index!;
    if (raw.slice(Math.max(0, at - 12), at).endsWith("WhatsApp → ")) {
      scan.counts.whatsApp++;
      continue;
    }
    // A JSDoc/label line wrap ("Settings → Merge\n * Queue") reads as one line; the rest is what follows the arrow.
    const rest = raw
      .slice(at + ARROW.length, at + ARROW.length + 90)
      .replace(/\s*\n\s*\*?\s*/g, " ")
      .replace(/^ +/, "");
    if (rest.startsWith("${")) {
      scan.counts.dynamic++;
      continue;
    }
    if (labelAt(rest)) {
      scan.counts.labels++;
      continue;
    }
    const phrase = phraseAt(rest);
    if (phrase) {
      const map = phrase.kind === "section" ? scan.counts.phrases : scan.counts.others;
      map.set(phrase.phrase, (map.get(phrase.phrase) ?? 0) + 1);
      continue;
    }
    const text = trimmedLineAt(raw, at);
    if (BASELINE_KEYS.has(baselineKey(rel, text))) {
      scan.baselineSeen.add(baselineKey(rel, text));
      continue;
    }
    scan.bad.push({ file: rel, line: lineOf(raw, at), text: rest.slice(0, 60).trim() });
  }
  return scan;
}

test("settingsPath names every screen from the one name table, and the organizations id reads Hand-off defaults", () => {
  assert.deepEqual([...SETTINGS_TABS], Object.keys(SETTINGS_TAB_LABEL), "every screen has exactly one name, in the table's order");
  for (const tab of SETTINGS_TABS) {
    assert.ok(SETTINGS_TAB_LABEL[tab].trim(), `${tab} has a name`);
    assert.equal(settingsPath(tab), `Settings → ${SETTINGS_TAB_LABEL[tab]}`, tab);
  }
  // The rename keeps the id and the address; the name is new everywhere settingsPath is used.
  assert.ok((SETTINGS_TABS as readonly string[]).includes("organizations"));
  assert.equal(settingsPath("organizations"), "Settings → Hand-off defaults");
  // Every declared section phrase names a real screen; every declared phrase is actually used somewhere.
  for (const [phrase, screen] of Object.entries(SECTION_PHRASES)) assert.ok((SETTINGS_TABS as readonly string[]).includes(screen), `${phrase} → ${screen}`);
  const used = new Set<string>();
  for (const rel of outsideFiles()) {
    if (rel === DEFINES_HELPER) continue;
    const scan = outsideFindings(rel, readFileSync(join(ROOT, rel), "utf8"));
    for (const k of scan.counts.phrases.keys()) used.add(k);
    for (const k of scan.counts.others.keys()) used.add(k);
  }
  assert.deepEqual(PHRASES.map((p) => p.phrase).filter((p) => !used.has(p)), [], "declared phrases no longer used: remove them");
});

test("src builds every on-screen Settings → name with settingsPath: no code literal is left", () => {
  // The scanner itself: a literal fails, a comment or a phone's WhatsApp path passes.
  assert.deepEqual(srcFindings("src/x.ts", `const a = "Settings → General";`).bad.length, 1);
  assert.deepEqual(srcFindings("src/x.ts", `// Settings → General\n/* Settings → Models */`).bad, []);
  assert.equal(srcFindings("src/x.ts", `const a = "open WhatsApp → Settings → Linked devices";`).whatsApp, 1);

  const files = srcFiles();
  assert.ok(files.length > 100, `src source files are scanned (${files.length})`);
  const bad: string[] = [];
  let whatsApp = 0;
  for (const rel of files) {
    const res = srcFindings(rel, readFileSync(join(ROOT, rel), "utf8"));
    bad.push(...res.bad);
    whatsApp += res.whatsApp;
  }
  assert.deepEqual(bad, [], "every on-screen Settings → name must come from settingsPath() (shared/settings-screen-names.ts)");
  assert.equal(whatsApp, 2, "the phone's own WhatsApp → Settings → Linked devices path is skipped, not retyped");
});

test("outside src, every Settings → name is a current label or a declared section phrase", () => {
  // The scanner itself: a current label passes, an old one does not, a wrapped label reads whole, a template is not a literal.
  assert.equal(outsideFindings("x.ts", `"Settings → Hand-off defaults"`).bad.length, 0);
  assert.equal(outsideFindings("x.ts", `"Settings → Organizations"`).bad.length, 1);
  assert.equal(outsideFindings("x.ts", `/** (Settings → Merge\n * Queue) */`).bad.length, 0);
  assert.equal(outsideFindings("x.ts", "const l = `Settings → ${SETTINGS_TAB_LABEL[tab]}`;").counts.dynamic, 1);

  const files = outsideFiles().filter((rel) => rel !== DEFINES_HELPER);
  assert.ok(files.length > 1000, `outside source and prose files are scanned (${files.length})`);
  const bad: { file: string; line: number; text: string }[] = [];
  const counts = { labels: 0, phrases: 0, others: 0, whatsApp: 0, dynamic: 0 };
  const baselineSeen = new Set<string>();
  for (const rel of files) {
    const scan = outsideFindings(rel, readFileSync(join(ROOT, rel), "utf8"));
    bad.push(...scan.bad);
    for (const k of scan.baselineSeen) baselineSeen.add(k);
    counts.labels += scan.counts.labels;
    counts.phrases += [...scan.counts.phrases.values()].reduce((a, b) => a + b, 0);
    counts.others += [...scan.counts.others.values()].reduce((a, b) => a + b, 0);
    counts.whatsApp += scan.counts.whatsApp;
    counts.dynamic += scan.counts.dynamic;
  }
  assert.deepEqual(
    bad.map((b) => `${b.file}:${b.line}: "Settings → ${b.text}"`),
    [],
    "a Settings → name must be a current label in shared/settings-screen-names.ts, or a declared section phrase / other surface (or a BASELINE line until its owner fixes it)",
  );
  // The scan sees the real corpus, not an empty set.
  assert.ok(counts.labels > 800, `current-label uses are found (${counts.labels})`);
  assert.ok(counts.phrases > 0, "section phrases are found");
  assert.ok(counts.whatsApp > 0, "the WhatsApp phone path is skipped, not counted");
  assert.equal(counts.dynamic > 0, true, "template uses built from the table are found");
  assert.ok(baselineSeen.size > 0, "the legacy lines are recognized through the baseline");
});

test("the legacy Settings → Organizations lines are exactly the shrink-only baseline", () => {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const rel of outsideFiles().filter((r) => r !== DEFINES_HELPER)) {
    const scan = outsideFindings(rel, readFileSync(join(ROOT, rel), "utf8"));
    for (const k of scan.baselineSeen) seen.add(k);
  }
  // Every listed line still stands in its file, word for word; fix the copy and the row leaves the list.
  for (const b of BASELINE) {
    const path = join(ROOT, b.file);
    if (!existsSync(path)) {
      bad.push(`${b.file}: file is gone`);
      continue;
    }
    const lines = readFileSync(path, "utf8").split("\n").map((l) => l.trim());
    if (!lines.includes(b.text)) bad.push(`${b.file}: "${b.text}" is gone — remove its BASELINE row`);
    else if (!b.text.includes("Settings → Organizations")) bad.push(`${b.file}: row no longer names the old screen name`);
  }
  // And every baseline row is still an occurrence the rule has to allow (a row whose line changed to a current name is stale).
  for (const b of BASELINE) if (!seen.has(baselineKey(b.file, b.text))) bad.push(`${b.file}: BASELINE row is not an old-name occurrence any more — remove it`);
  assert.deepEqual(bad, []);
  assert.equal(seen.size, BASELINE.length, "every baseline row is one old-name occurrence");
});
