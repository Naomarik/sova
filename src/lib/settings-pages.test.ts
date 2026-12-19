// The Settings kit's page contract (shared/settings-kit/page.ts), its folder of pages (src/lib/settings-pages/) and
// its folder of forms (src/lib/settings-forms/). The type checker holds what a page may say; each line below marked
// as an expected error is a case it must refuse, so `pnpm run typecheck` fails if the contract stops refusing one. The run checks both folders are complete, and the rules the types can't hold (a declaration's kind, save kind
// and choices aren't in its type), over every page and form.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ROW_KINDS, type Page, type PageItem, type RowCopy, type ScreenForm, type SettingIdsOf, type ValueOf } from "../../shared/settings-kit";
import { SCREENS, type Screen, type Setting } from "../../shared/settings/declare";
import { declOf, isSetting, SETTINGS } from "../../shared/settings/index";
import type { SettingsSection } from "./settings-nav";
import { FORMS, FORM_TO_COME } from "./settings-forms/index";
import { FORM_TO_COME as FRAME_FORM_TO_COME } from "./settings/form-to-come";
import { PAGES } from "./settings-pages/index";
import { rebuiltScreens, screenComponent } from "./settings-kit/rebuilt.test.helper";

type Equal<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
const holds = <T extends true>(_: T): void => {};

holds<Equal<ValueOf<"alignment.style">, "pm" | "simplified" | "default">>(true);
holds<Equal<SettingIdsOf<"alignment">, "alignment.eagerness" | "alignment.style" | "alignment.visuals" | "alignment.review">>(true);

const choices = { eager: { label: "Eager" }, careful: { label: "Careful" } } as const;
export const REFUSED: Page<"alignment">[] = [
  // @ts-expect-error a page draws only its own screen's settings
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "general.recent-count" }] }] },
  // @ts-expect-error a choice's row gives every option's words
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness", copy: { choices: { eager: { label: "Eager" } } } }] }] },
  // @ts-expect-error and no words for an option it doesn't have
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness", copy: { choices: { ...choices, eager2: { label: "?" } } } }] }] },
  // @ts-expect-error a choice's row can't leave its options unnamed
  { screen: "alignment", sections: [{ id: "x", items: [{ row: "alignment.eagerness" }] }] },
];
// A switch names no options.
// @ts-expect-error a view's parts are this screen's parity targets, never another screen's
export const OTHER_PART: Page<"alignment"> = { screen: "alignment", sections: [{ id: "x", items: [{ view: "v", parts: ["general.recent-count#x"] }] }] };
// @ts-expect-error a view's part may not be an action's bare id: that is a reset's part only (change 5)
export const VIEW_ACTION: Page<"alignment"> = { screen: "alignment", sections: [{ id: "x", items: [{ view: "v", parts: ["alignment.reset"] }] }] };
// A reset's part may be its screen's declared action by its own id (Alignment's reset).
export const RESET_ACTION: Page<"alignment"> = { screen: "alignment", sections: [{ id: "reset", items: [{ reset: ["alignment.eagerness"], label: "Reset Alignment to Defaults", part: "alignment.reset" }] }] };
// Item 80: an editor declares the actions it draws (its screen's declared buttons); a view the facts it draws.
export const EDITOR_ACTIONS: Page<"alignment"> = { screen: "alignment", sections: [{ id: "x", items: [{ editor: "e", settings: ["alignment.eagerness"], actions: ["alignment.reset"] }] }] };
export const VIEW_FACTS: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ view: "v", parts: [], facts: ["general.version"] }] }] };
export const VIEW_ACTIONS: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ view: "v", parts: [], actions: ["general.check-now"] }] }] };
// Item 99: an editor declares the facts it draws, its own screen's declared facts only.
export const EDITOR_FACTS: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ editor: "e", settings: ["general.summary-line"], facts: ["general.version"] }] }] };
// @ts-expect-error an editor's facts are its screen's declared facts, never a setting or another screen's fact
export const EDITOR_FACT_OTHER: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ editor: "e", settings: ["general.summary-line"], facts: ["general.check-now"] }] }] };
// @ts-expect-error a view's actions are its screen's declared buttons, never a setting or a fact
export const VIEW_ACTION_SETTING: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ view: "v", parts: [], actions: ["general.version"] }] }] };
// @ts-expect-error nor another screen's button
export const VIEW_ACTION_OTHER: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ view: "v", parts: [], actions: ["alignment.reset"] }] }] };
// @ts-expect-error an editor's actions are its screen's declared buttons, never another screen's
export const EDITOR_ACTION_OTHER: Page<"alignment"> = { screen: "alignment", sections: [{ id: "x", items: [{ editor: "e", settings: ["alignment.eagerness"], actions: ["general.check-now"] }] }] };
// @ts-expect-error a view's facts are its screen's declared facts, never a setting
export const VIEW_FACT_SETTING: Page<"general"> = { screen: "general", sections: [{ id: "x", items: [{ view: "v", parts: [], facts: ["general.version", "general.summary-line"] }] }] };
// @ts-expect-error a form of Alignment's names only Alignment's settings
export const OTHER_FORM: ScreenForm<"alignment"> = { ...FORMS.alignment[0]!, settings: ["general.recent-count"] };
export const SWITCH: RowCopy<boolean> = { hint: "On or off." };
// @ts-expect-error a page is its screen's: Alignment's page can't say it is General's
export const WRONG_SCREEN: Page<"alignment"> = { screen: "general", sections: [] };

test("every screen has its page file, and the index gathers exactly those", () => {
  const files = readdirSync(join(import.meta.dirname, "settings-pages"))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(files, [...SCREENS].sort());
  assert.deepEqual(Object.keys(PAGES).sort(), [...SCREENS].sort());
  for (const s of SCREENS) assert.equal(PAGES[s].screen, s, `${s}'s page says it is ${PAGES[s].screen}'s`);
});

/** Every item of a page, groups opened. */
function itemsOf(page: Page<Screen>): PageItem<Screen>[] {
  const out: PageItem<Screen>[] = [];
  const walk = (items: readonly PageItem<Screen>[]) => {
    for (const i of items) {
      out.push(i);
      if ("group" in i) walk(i.items);
    }
  };
  for (const s of page.sections) walk(s.items);
  return out;
}
const pageOf = (s: Screen) => PAGES[s] as unknown as Page<Screen>;
const settingOf = (id: string) => declOf(id) as Setting<unknown>;
/** The settings a page draws: its rows and its editors' settings (a reset only names them again). */
const drawn = (s: Screen): string[] => itemsOf(pageOf(s)).flatMap((i) => ("row" in i ? [i.row] : "editor" in i ? [...i.settings] : []));
const key = (v: unknown) => (v === null ? "null" : String(v));

test("every screen has its forms file, and the index gathers exactly those", () => {
  const files = readdirSync(join(import.meta.dirname, "settings-forms"))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(files, [...SCREENS].sort());
  assert.deepEqual(Object.keys(FORMS).sort(), [...SCREENS].sort());
});

test("each setting a page draws is in exactly one of its screen's forms, which saves as it is declared to", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    const forms = FORMS[s] as readonly ScreenForm<Screen>[];
    const inForms = forms.flatMap((f) => f.settings as readonly string[]);
    for (const f of forms) {
      if (f.screen !== s) bad.push(`${s}: the form ${f.label} says it is ${f.screen}'s`);
      for (const id of f.settings as readonly string[]) {
        const d = settingOf(id);
        if (!d) bad.push(`${s}: the form ${f.label} names ${id}, which isn't declared`);
        else if (d.save !== f.save) bad.push(`${s}: ${id} saves ${d.save}, its form ${f.label} ${f.save}`);
        if (!drawn(s).includes(id)) bad.push(`${s}: the form ${f.label} holds ${id}, which its page doesn't draw`);
      }
    }
    for (const id of drawn(s)) {
      const n = inForms.filter((x) => x === id).length;
      if (Object.hasOwn(FORM_TO_COME, id)) {
        if (n > 0) bad.push(`${s}: ${id} has its form now: take it off FORM_TO_COME`);
      } else if (n !== 1) bad.push(`${s}: ${id} is drawn and in ${n} forms (exactly one)`);
    }
  }
  assert.deepEqual(bad, []);
});

test("a row is a kind the kit draws, a model row names its picker, and a composite is drawn by an editor", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("row" in i)) continue;
      const d = settingOf(i.row);
      if (!(ROW_KINDS as readonly string[]).includes(d.kind)) bad.push(`${s}: ${i.row} is a ${d.kind}, which no row draws (an editor does)`);
      if (d.kind === "model" && !(i.copy as RowCopy<unknown> | undefined)?.picker) bad.push(`${s}: ${i.row} is a model row with no picker`);
    }
  }
  assert.deepEqual(bad, []);
});

test("a choice row's words name exactly its declared choices", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("row" in i)) continue;
      const d = settingOf(i.row);
      if (d.kind !== "choice") continue;
      const words = Object.keys((i.copy as RowCopy<unknown> | undefined)?.choices ?? {}).sort();
      const declared = (d.choices ?? []).map(key).sort();
      if (JSON.stringify(words) !== JSON.stringify(declared)) bad.push(`${s}: ${i.row} has words for [${words}], its choices are [${declared}]`);
    }
  }
  assert.deepEqual(bad, []);
});

/** An address's grammar: lowercase words joined by single hyphens, as a link's segment carries it. */
const ADDRESS = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

test("a setting is placed once on its page, and section ids and addresses are unique per screen and well formed", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    const placed = drawn(s);
    for (const id of new Set(placed)) if (placed.filter((x) => x === id).length > 1) bad.push(`${s}: ${id} is placed more than once`);
    const ids = [...pageOf(s).sections.map((x) => x.id), ...itemsOf(pageOf(s)).flatMap((i) => ("addresses" in i ? (i.addresses ?? []) : []))];
    for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) bad.push(`${s}: the address ${id} is used more than once`);
    for (const id of new Set(ids)) if (!ADDRESS.test(id)) bad.push(`${s}: the address ${JSON.stringify(id)} isn't lowercase words joined by hyphens`);
  }
  assert.deepEqual(bad, []);
});

/** The screen each address today's openers use (src/lib/settings-nav.ts `SettingsSection`) opens. Complete by type. */
const OPENED = { spec: "profiles", "overseer-limits": "overseer", server: "general" } as const satisfies Record<SettingsSection, Screen>;

test("every address a way in opens today is on its screen's page", () => {
  const missing = Object.entries(OPENED).filter(([address, s]) => {
    const page = pageOf(s);
    return !page.sections.some((x) => x.id === address) && !itemsOf(page).some((i) => "addresses" in i && i.addresses?.includes(address));
  });
  assert.deepEqual(missing, [], "an address the openers use was renamed or dropped: old links would open nowhere");
});

test("FORM_TO_COME only shrinks, and each entry is a placeholder editor an address alone opens", () => {
  // Kit's forms index re-exports the frame's form-to-come module: one source, never a copy.
  const index = readFileSync(join(import.meta.dirname, "settings-forms/index.ts"), "utf8");
  assert.match(index, /export \{ FORM_TO_COME \} from "\.\.\/settings\/form-to-come";/, "settings-forms/index.ts must re-export FORM_TO_COME from ../settings/form-to-come");
  assert.doesNotMatch(index, /profiles\.helpers/, "FORM_TO_COME's entries live in src/lib/settings/form-to-come.ts, never copied into the forms index");
  assert.equal(FORM_TO_COME, FRAME_FORM_TO_COME, "Kit's forms index and the frame's module are the same list");
  // The list is pinned: an entry added to escape the forms rule or the R1 render test fails here, and an entry taken
  // off (its form came) is a one-line edit of this list. Never add one without the main chat's word.
  const ALLOWED = ["profiles.helpers"];
  const keys = Object.keys(FORM_TO_COME);
  assert.ok(keys.every((id) => ALLOWED.includes(id)), `FORM_TO_COME may only shrink: ${keys.filter((id) => !ALLOWED.includes(id))} added`);
  const bad: string[] = [];
  for (const id of keys) {
    const s = id.slice(0, id.indexOf(".")) as Screen;
    const holders = itemsOf(pageOf(s)).filter((i) => "editor" in i && (i.settings as readonly string[]).includes(id));
    if (settingOf(id)?.kind !== "composite") bad.push(`${id} isn't a composite (a G3 editor's setting)`);
    if (holders.length !== 1 || !holders.every((i) => "addresses" in i && (i.addresses?.length ?? 0) > 0)) bad.push(`${id} isn't drawn by exactly one editor that carries an address`);
    // A placeholder: the editor holds only settings whose form is to come, and it is all its section draws, so the
    // section exists for the address alone.
    const editor = holders[0] as { settings: readonly string[] } | undefined;
    if (editor && !editor.settings.every((x) => Object.hasOwn(FORM_TO_COME, x))) bad.push(`${id}'s editor also holds settings whose form exists: it isn't a placeholder`);
    const section = pageOf(s).sections.find((x) => x.items.some((i) => i === (holders[0] as unknown)));
    if (!section || section.items.length !== 1) bad.push(`${id}'s editor shares its section with other items: it isn't a placeholder an address alone opens`);
  }
  assert.deepEqual(bad, []);
});

/**
 * Page resets whose declaration is still to come, by the declaration their mark names, with why. Shrink-only: an entry
 * whose declaration exists fails below, so the mark is pointed at it and the label checked as soon as it lands; and
 * the list is pinned to RESET_TO_COME_ALLOWED, so a new undeclared reset can't wait on it.
 */
const RESET_DECLARATION_TO_COME: Readonly<Record<string, string>> = {};
/** Every entry RESET_DECLARATION_TO_COME may hold: only ever shrinks. */
const RESET_TO_COME_ALLOWED: readonly string[] = [];

/**
 * What a reset's mark names. A button's own declaration (`frame:<screen>#<name>` → `<screen>.<name>`, or a bare
 * `<id>`): an action, whose label is the reset's. A part of a setting (`<id>#<part>`): that setting, which must
 * exist; the reset's label is its own (the screen's R1 render check finds a parity item's quoted words inside it).
 */
const resetMarkNames = (mark: string): { action: string } | { setting: string } =>
  mark.startsWith("frame:") ? { action: mark.slice("frame:".length).replace("#", ".") } : mark.includes("#") ? { setting: mark.slice(0, mark.indexOf("#")) } : { action: mark };

/** A page reset's problems, by its mark (see resetMarkNames); `waiting` is RESET_DECLARATION_TO_COME. */
function resetProblems(screen: string, item: { label: string; part?: string }, waiting: Readonly<Record<string, string>>, seen: Set<string>): string[] {
  if (!item.part) return [`${screen}: the reset "${item.label}" has no mark`];
  const named = resetMarkNames(item.part);
  if ("setting" in named) {
    const d = declOf(named.setting);
    return d && isSetting(d) ? [] : [`${screen}: the reset "${item.label}" marks ${item.part}, a part of ${named.setting}, which is no declared setting`];
  }
  const id = named.action;
  const d = declOf(id);
  if (Object.hasOwn(waiting, id)) {
    seen.add(id);
    return d ? [`${screen}: ${id} is declared now: take it off RESET_DECLARATION_TO_COME`] : [];
  }
  if (!d) return [`${screen}: the reset "${item.label}" marks ${item.part}, which names no declaration (${id})`];
  if (d.kind !== "action") return [`${screen}: the reset "${item.label}" marks ${item.part}, which names the ${d.kind} ${id}, not an action: mark a part of a setting as <id>#<part>`];
  return d.label === item.label ? [] : [`${screen}: the reset's label "${item.label}" isn't its declaration's "${d.label}" (${id})`];
}

test(`each page reset's mark names its action (the label its declaration's) or a part of a declared setting (waiting for its declaration: ${Object.keys(RESET_DECLARATION_TO_COME).join(", ") || "none"})`, () => {
  const keys = Object.keys(RESET_DECLARATION_TO_COME);
  assert.ok(keys.every((id) => RESET_TO_COME_ALLOWED.includes(id)), `RESET_DECLARATION_TO_COME may only shrink: ${keys.filter((id) => !RESET_TO_COME_ALLOWED.includes(id))} added`);
  const bad: string[] = [];
  const waiting = new Set<string>();
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if ("reset" in i) bad.push(...resetProblems(s, i, RESET_DECLARATION_TO_COME, waiting));
    }
  }
  for (const id of keys) if (!waiting.has(id)) bad.push(`${id} is on RESET_DECLARATION_TO_COME but no page reset marks it`);
  assert.deepEqual(bad, []);
});

test("a reset marked as a part of a setting needs that setting, never its label; one marked by an action needs the action's label", () => {
  const none = (item: { label: string; part?: string }) => resetProblems("alignment", item, {}, new Set());
  // A part of a setting: the setting must exist; its label is the reset's own.
  assert.deepEqual(none({ label: "Reset to Defaults", part: "alignment.review#reset" }), []);
  assert.match(none({ label: "Reset to Defaults", part: "alignment.nothing#reset" }).join(), /a part of alignment\.nothing, which is no declared setting/);
  // A button's own declaration: an action, whose label is the reset's.
  assert.match(none({ label: "Adversarial review", part: "alignment.review" }).join(), /names the switch alignment\.review, not an action/);
  assert.match(none({ label: "Reset", part: "frame:alignment#nothing" }).join(), /names no declaration \(alignment\.nothing\)/);
  assert.match(none({ label: "Reset" }).join(), /has no mark/);
  const action = (Object.values(SETTINGS) as { id: string; kind: string; label: string }[]).find((d) => d.kind === "action")!;
  assert.deepEqual(none({ label: action.label, part: action.id }), []);
  assert.match(none({ label: `${action.label}!`, part: action.id }).join(), /isn't its declaration's/);
  // Waiting for its declaration: one that exists is told to come off.
  assert.match(resetProblems("alignment", { label: "x", part: action.id }, { [action.id]: "why" }, new Set()).join(), /is declared now/);
});

/** The kit's product files (pages, forms, rows, the model, the contracts) and every rebuilt screen's component. */
function kitProductFiles(): string[] {
  const root = join(import.meta.dirname, "..", "..");
  const inDir = (dir: string) =>
    readdirSync(join(root, dir))
      .filter((f) => /\.tsx?$/.test(f) && !/\.test(\.helper)?\.ts$/.test(f))
      .map((f) => join(root, dir, f));
  return [
    ...inDir("src/lib/settings-pages"),
    ...inDir("src/lib/settings-forms"),
    ...inDir("src/components/form"),
    ...inDir("src/lib/settings-kit"),
    ...inDir("shared/settings-kit"),
    // Each rebuilt screen's component, as its R1 render test names it (what the screen imports follows from it).
    ...rebuiltScreens().map((s) => {
      const c = screenComponent(s);
      assert.ok(c, `${s} is rebuilt but its R1 render test names no component (src/lib/settings-kit-r1-${s}.test.ts)`);
      return c;
    }),
  ];
}

/** A file's runtime imports (not `import type`, not `export type`), resolved to files; bare packages left out. */
function runtimeImports(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const out: string[] = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']/gm)) {
    const spec = m[1]!;
    if (!spec.startsWith(".")) continue;
    const base = join(dirname(file), spec);
    const hit = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((p) => existsSync(p) && statSync(p).isFile());
    if (hit) out.push(hit);
  }
  return out;
}

test("no kit product file reaches shared/settings/index at run time: a screen's chunk carries only its own declarations", () => {
  const root = join(import.meta.dirname, "..", "..");
  const index = join(root, "shared/settings/index.ts");
  const bad: string[] = [];
  // The kit-wide indexes (all screens' pages and forms) are for tests and lazily loaded kit-wide code only.
  const wide = new Set([join(root, "src/lib/settings-pages/index.ts"), join(root, "src/lib/settings-forms/index.ts")]);
  for (const start of kitProductFiles()) {
    if (wide.has(start)) continue;
    const seen = new Set<string>();
    const walk = (file: string, path: string[]): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const next of runtimeImports(file)) {
        const via = [...path, next.slice(root.length + 1)];
        if (next === index || wide.has(next)) bad.push(via.join(" → "));
        else if (next.startsWith(join(root, "src")) || next.startsWith(join(root, "shared"))) walk(next, via);
      }
    };
    walk(start, [start.slice(root.length + 1)]);
  }
  assert.deepEqual(bad, [], "import a screen's declarations from shared/settings/<screen>.ts, never the index");
});

test("each forms file with forms hands the kit its own screen's declarations, from its own file", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    if ((FORMS[s] as readonly unknown[]).length === 0) continue;
    const src = readFileSync(join(import.meta.dirname, "settings-forms", `${s}.ts`), "utf8");
    const imp = new RegExp(`import \\{ (\\w+) \\} from "\\.\\./\\.\\./\\.\\./shared/settings/${s}";`).exec(src);
    if (!imp) bad.push(`${s}: imports no declarations from shared/settings/${s}.ts`);
    else if (!new RegExp(`knowDeclarations\\(${imp[1]}\\)`).test(src)) bad.push(`${s}: doesn't hand ${imp[1]} to knowDeclarations`);
  }
  assert.deepEqual(bad, []);
});
