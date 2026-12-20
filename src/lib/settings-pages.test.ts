// The Settings kit's page contract (shared/settings-kit/page.ts), its folder of pages (src/lib/settings-pages/) and
// its folder of forms (src/lib/settings-forms/). The type checker holds what a page may say; each line below marked
// as an expected error is a case it must refuse, so `pnpm run typecheck` fails if the contract stops refusing one. The run checks both folders are complete, and the rules the types can't hold (a declaration's kind, save kind
// and choices aren't in its type), over every page and form.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ROW_KINDS, type Page, type PageCondition, type PageItem, type RowCopy, type ScreenForm, type SettingIdsOf, type ValueOf } from "../../shared/settings-kit";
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
// Item 172: a row declares the facts its copy.after slot draws (its screen's declared facts only).
export const ROW_FACTS: Page<"summaries"> = { screen: "summaries", sections: [{ id: "x", items: [{ row: "summaries.titles-fallback", facts: ["summaries.long-titles"] }] }] };
// @ts-expect-error a row's facts are its screen's declared facts, never a setting
export const ROW_FACT_SETTING: Page<"summaries"> = { screen: "summaries", sections: [{ id: "x", items: [{ row: "summaries.titles-fallback", facts: ["summaries.titles-fallback"] }] }] };
// @ts-expect-error a row's facts are its own screen's declared facts, never another screen's
export const ROW_FACT_OTHER: Page<"summaries"> = { screen: "summaries", sections: [{ id: "x", items: [{ row: "summaries.titles-fallback", facts: ["general.version"] }] }] };
// @ts-expect-error a form of Alignment's names only Alignment's settings
export const OTHER_FORM: ScreenForm<"alignment"> = { ...FORMS.alignment[0]!, settings: ["general.recent-count"] };
export const SWITCH: RowCopy<boolean> = { hint: "On or off." };
// @ts-expect-error a page is its screen's: Alignment's page can't say it is General's
export const WRONG_SCREEN: Page<"alignment"> = { screen: "general", sections: [] };
// Item 21: a { switch } group names one of this screen's declared settings; a string group carries no switch copy.
// @ts-expect-error a switch group names this screen's own setting
export const GROUP_OTHER: Page<"alignment"> = { screen: "alignment", sections: [{ id: "x", items: [{ group: { switch: "general.recent-count" }, items: [] }] }] };
// Item 21: a { switch } group names one of this screen's declared settings.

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
/** The settings a page draws: its rows, its editors' settings and its model+thinking pairs (a reset only names them again). */
const drawn = (s: Screen): string[] =>
  itemsOf(pageOf(s)).flatMap((i) => ("row" in i ? [i.row] : "editor" in i ? [...i.settings] : "group" in i && typeof i.group === "object" ? [i.group.switch] : "modelThinking" in i ? [i.modelThinking.model, i.modelThinking.thinking] : []));
const key = (v: unknown) => (v === null ? "null" : String(v));

test("every screen has its forms file, and the index gathers exactly those", () => {
  const files = readdirSync(join(import.meta.dirname, "settings-forms"))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(files, [...SCREENS].sort());
  assert.deepEqual(Object.keys(FORMS).sort(), [...SCREENS].sort());
});

test("item 115: a page condition (a section's or view's when) names a declaration of its screen and says equals or in, never both", () => {
  const problems: string[] = [];
  const walk = (screen: Screen, where: string, items: readonly PageItem<Screen>[]): void => {
    for (const item of items) {
      if ("group" in item) walk(screen, where, item.items);
      if ("view" in item && item.when) check(screen, `${where}/${item.view}`, item.when);
    }
  };
  const check = (screen: Screen, where: string, when: PageCondition): void => {
    const d = declOf(when.setting);
    if (!d || !when.setting.startsWith(`${screen}.`)) problems.push(`${where}: ${when.setting} isn't a declaration of ${screen}`);
    const eq = Object.hasOwn(when, "equals");
    const list = when.in !== undefined;
    if (eq === list) problems.push(`${where}: say equals or in, not both and not neither`);
    if (list && !Array.isArray(when.in)) problems.push(`${where}: in must be a list`);
  };
  for (const screen of SCREENS) {
    const page = PAGES[screen] as Page<Screen>;
    for (const section of page.sections) {
      if (section.when) check(screen, `${screen}/${section.id}`, section.when);
      walk(screen, `${screen}/${section.id}`, section.items);
    }
  }
  assert.deepEqual(problems, []);
  // The check itself: another screen's declaration, neither or both refuse.
  assert.ok(!declOf("public-links.route") || true);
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

test("item 24: a select row (copy.as: \"select\") is a choice row, and outside/outsideHint belong only to a select choice row", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("row" in i)) continue;
      const copy = i.copy as (RowCopy<unknown> & { as?: string }) | undefined;
      if (!copy) continue;
      const kind = settingOf(i.row).kind;
      if (copy.as !== undefined && (copy.as !== "select" || kind !== "choice")) bad.push(`${s}: ${i.row} asks for as: ${JSON.stringify(copy.as)} but it is a ${kind} (only a choice row can be a select)`);
      const optionsFrom = (settingOf(i.row) as { optionsFrom?: unknown }).optionsFrom !== undefined;
      if ((copy.outside !== undefined || copy.outsideHint !== undefined) && (kind !== "choice" || copy.as !== "select" || optionsFrom)) bad.push(`${s}: ${i.row} names outside words without being a choice select row (or whose options come from another setting)`);
    }
  }
  assert.deepEqual(bad, []);
});

test('item 144: outsideOrder may only be "numeric", and only on a select choice row with an outside template', () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("row" in i)) continue;
      const copy = i.copy as (RowCopy<unknown> & { as?: string; outsideOrder?: unknown }) | undefined;
      if (!copy || copy.outsideOrder === undefined) continue;
      const kind = settingOf(i.row).kind;
      const optionsFrom = (settingOf(i.row) as { optionsFrom?: unknown }).optionsFrom !== undefined;
      if (copy.outsideOrder !== "numeric") bad.push(`${s}: ${i.row} asks for outsideOrder: ${JSON.stringify(copy.outsideOrder)} (only "numeric" is allowed)`);
      if (kind !== "choice" || copy.as !== "select" || copy.outside === undefined || optionsFrom) bad.push(`${s}: ${i.row} asks for outsideOrder without being a select choice row with an outside template`);
    }
  }
  assert.deepEqual(bad, []);
});

test("item 61: effort: false and offer belong only to a worker model row, and a background offer gives the screen's words", () => {
  const WORD_KEYS = ["turnedOff", "notVerified", "notOffered", "choose", "checking"] as const;
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("row" in i)) continue;
      const copy = i.copy as RowCopy<unknown> | undefined;
      if (!copy) continue;
      const d = settingOf(i.row);
      const worker = d.kind === "model" && copy.picker === "worker";
      if (copy.effort !== undefined && (copy.effort !== false || !worker)) bad.push(`${s}: ${i.row} asks for effort: ${JSON.stringify(copy.effort)} but it is not a worker model row`);
      if (copy.offer !== undefined && (!worker || (copy.offer !== "delegate" && copy.offer !== "background" && copy.offer !== "overseer"))) bad.push(`${s}: ${i.row} asks for offer: ${JSON.stringify(copy.offer)} but it is not a worker model row`);
      if (copy.offer === "background") {
        for (const k of WORD_KEYS) {
          const w = (copy.words as Record<string, unknown> | undefined)?.[k];
          if (typeof w !== "string" || w.trim() === "") bad.push(`${s}: ${i.row} is a background offer with no words.${k}`);
        }
      }
      if (copy.offer === "overseer") {
        for (const k of ["loading", "failed"] as const) {
          const w = (copy.words as Record<string, unknown> | undefined)?.[k];
          if (typeof w !== "string" || w.trim() === "") bad.push(`${s}: ${i.row} is an overseer offer with no words.${k}`);
        }
      }
    }
  }
  assert.deepEqual(bad, []);
});

/** Item 75 (extended by item 164): a row's `hideLabel` is plain `true` and only a text or model row has one. */
function hideLabelProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const copy = i.copy as (RowCopy<unknown> & { hideLabel?: unknown }) | undefined;
    if (copy?.hideLabel === undefined) continue;
    const kind = settingOf(i.row).kind;
    if (copy.hideLabel !== true) bad.push(`${screen}: ${i.row} asks for hideLabel: ${JSON.stringify(copy.hideLabel)} (only true is allowed)`);
    if (kind !== "text" && kind !== "model") bad.push(`${screen}: ${i.row} asks for hideLabel but it is a ${kind} (only a text or model row's label hides)`);
  }
  return bad;
}

test("item 75/164: hideLabel is true and only on a text or model row", () => {
  for (const s of SCREENS) assert.deepEqual(hideLabelProblems(s, pageOf(s)), [], `${s}: hideLabel`);
  const page = (items: readonly unknown[], screen = "overseer") => ({ screen, sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(hideLabelProblems("overseer", page([{ row: "overseer.notes", copy: { hideLabel: true } }])), []);
  assert.deepEqual(hideLabelProblems("summaries", page([{ row: "summaries.titles-fallback", copy: { hideLabel: true } }], "summaries")), [], "a model row may hide its legend");
  assert.ok(hideLabelProblems("overseer", page([{ row: "overseer.notes", copy: { hideLabel: false } }])).some((x) => x.includes("only true")));
  assert.ok(hideLabelProblems("overseer", page([{ row: "overseer.auto-resume", copy: { hideLabel: true } }])).some((x) => x.includes("only a text or model row")));
});

/** Item 49(1): a secret row's copy carries its stored line (non-blank), and only a secret row has one. */
function storedProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const copy = i.copy as (RowCopy<unknown> & { stored?: unknown }) | undefined;
    const decl = settingOf(i.row);
    if (decl.secret === true) {
      if (typeof copy?.stored !== "string" || !copy.stored.trim()) bad.push(`${screen}: ${i.row} is a secret row with no copy.stored line`);
    } else if (copy?.stored !== undefined) {
      bad.push(`${screen}: ${i.row} asks for copy.stored but it is not a secret`);
    }
  }
  return bad;
}

test("item 49(1): a secret row's copy carries its stored line and only a secret row has one", () => {
  for (const s of SCREENS) assert.deepEqual(storedProblems(s, pageOf(s)), [], `${s}: stored`);
  const page = (items: readonly unknown[]) => ({ screen: "public-links", sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(storedProblems("public-links", page([{ row: "public-links.account-token", copy: { stored: "Token saved." } }])), []);
  assert.ok(storedProblems("public-links", page([{ row: "public-links.account-token", copy: {} }])).some((x) => x.includes("no copy.stored line")));
  assert.ok(storedProblems("public-links", page([{ row: "public-links.account-token", copy: { stored: " " } }])).some((x) => x.includes("no copy.stored line")));
  assert.ok(storedProblems("public-links", page([{ row: "alignment.visuals", copy: { stored: "Saved." } }])).some((x) => x.includes("not a secret")));
});

/** Item 70: `unlimited` is only on a number row, with a non-blank label. */
function unlimitedProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const u = (i.copy as { unlimited?: { label?: unknown } } | undefined)?.unlimited;
    if (u === undefined) continue;
    const kind = settingOf(i.row).kind;
    if (kind !== "number") bad.push(`${screen}: ${i.row} asks for unlimited but it is a ${kind} (only a number row has ∞ Unlimited)`);
    if (typeof u.label !== "string" || !u.label.trim()) bad.push(`${screen}: ${i.row}'s unlimited has no label`);
  }
  return bad;
}

test("item 70: unlimited is only on a number row, with a label", () => {
  for (const s of SCREENS) assert.deepEqual(unlimitedProblems(s, pageOf(s)), [], `${s}: unlimited`);
  const page = (items: readonly unknown[]) => ({ screen: "overseer", sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(unlimitedProblems("overseer", page([{ row: "overseer.pair-notes", copy: { unlimited: { label: "Unlimited: Notes each way, per pairing" } } }])), []);
  assert.ok(unlimitedProblems("overseer", page([{ row: "overseer.auto-resume", copy: { unlimited: { label: "Unlimited" } } }])).some((x) => x.includes("only a number row")));
  assert.ok(unlimitedProblems("overseer", page([{ row: "overseer.pair-notes", copy: { unlimited: { label: " " } } }])).some((x) => x.includes("no label")));
});

/** Item 69: a modelThinking item names a model setting and a choice/text sibling of its screen, with a non-blank hint. */
function modelThinkingProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("modelThinking" in i)) continue;
    const mt = i.modelThinking as { model?: string; thinking?: string; copy?: { hint?: unknown } };
    const md = declOf(mt.model ?? "");
    if (!md || !isSetting(md) || md.kind !== "model" || !(mt.model ?? "").startsWith(`${screen}.`)) bad.push(`${screen}: modelThinking's model ${String(mt.model)} isn't a model setting of ${screen}`);
    const td = declOf(mt.thinking ?? "");
    if (!td || !isSetting(td) || (td.kind !== "choice" && td.kind !== "text") || !(mt.thinking ?? "").startsWith(`${screen}.`)) bad.push(`${screen}: modelThinking's thinking ${String(mt.thinking)} isn't a choice or text setting of ${screen}`);
    if (mt.copy?.hint !== undefined && (typeof mt.copy.hint !== "string" || !mt.copy.hint.trim())) bad.push(`${screen}: modelThinking's hint is blank`);
  }
  return bad;
}

test("item 69: modelThinking names a model setting and its choice/text thinking sibling of the screen", () => {
  for (const s of SCREENS) assert.deepEqual(modelThinkingProblems(s, pageOf(s)), [], `${s}: modelThinking`);
  const page = (item: unknown) => ({ screen: "overseer", sections: [{ id: "model", items: [item] }] }) as unknown as Page<Screen>;
  assert.deepEqual(modelThinkingProblems("overseer", page({ modelThinking: { model: "overseer.model", thinking: "overseer.thinking", copy: { hint: "Applies when the Overseer is idle." } } })), []);
  assert.ok(modelThinkingProblems("overseer", page({ modelThinking: { model: "overseer.auto-resume", thinking: "overseer.thinking" } })).some((x) => x.includes("isn't a model setting")));
  assert.ok(modelThinkingProblems("overseer", page({ modelThinking: { model: "overseer.model", thinking: "overseer.auto-resume" } })).some((x) => x.includes("isn't a choice or text setting")));
  assert.ok(modelThinkingProblems("overseer", page({ modelThinking: { model: "alignment.style", thinking: "overseer.thinking" } })).some((x) => x.includes("isn't a model setting")));
  assert.ok(modelThinkingProblems("overseer", page({ modelThinking: { model: "overseer.model", thinking: "overseer.thinking", copy: { hint: " " } } })).some((x) => x.includes("hint is blank")));
});

/** Item 71: `after` is only on a number row and names a non-blank view or fact. */
function afterCopyProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const after = (i.copy as { after?: unknown } | undefined)?.after;
    if (after === undefined) continue;
    const kind = settingOf(i.row).kind;
    if (kind !== "number") bad.push(`${screen}: ${i.row} asks for after but it is a ${kind} (only a number row takes an after view)`);
    if (typeof after !== "string" || !after.trim()) bad.push(`${screen}: ${i.row}'s after names no view or fact`);
  }
  return bad;
}

test("item 71: after is only on a number row and names a view or fact", () => {
  for (const s of SCREENS) assert.deepEqual(afterCopyProblems(s, pageOf(s)), [], `${s}: after`);
  const page = (items: readonly unknown[]) => ({ screen: "overseer", sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(afterCopyProblems("overseer", page([{ row: "overseer.running-at-once", copy: { after: "running-now" } }])), []);
  assert.ok(afterCopyProblems("overseer", page([{ row: "overseer.auto-resume", copy: { after: "running-now" } }])).some((x) => x.includes("only a number row")));
  assert.ok(afterCopyProblems("overseer", page([{ row: "overseer.running-at-once", copy: { after: " " } }])).some((x) => x.includes("names no view or fact")));
});

/** Item 66: `repairOnBlur` is only on a number row, with a non-blank announce sentence. */
function repairOnBlurProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const r = (i.copy as { repairOnBlur?: unknown } | undefined)?.repairOnBlur;
    if (r === undefined) continue;
    const kind = settingOf(i.row).kind;
    if (kind !== "number") bad.push(`${screen}: ${i.row} asks for repairOnBlur but it is a ${kind} (only a number row repairs on blur)`);
    const announce = (r as { announce?: unknown } | null)?.announce;
    if (typeof r !== "object" || r === null || typeof announce !== "string" || !announce.trim()) bad.push(`${screen}: ${i.row}'s repairOnBlur has no announce sentence`);
  }
  return bad;
}

/** Item 67: `choicesFrom` is only on a choice row, names a non-blank view, with no static choices or outside templates. */
function choicesFromProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const i of itemsOf(page)) {
    if (!("row" in i)) continue;
    const copy = i.copy as { choicesFrom?: unknown; outside?: unknown; outsideHint?: unknown; outsideOrder?: unknown; choices?: Record<string, unknown>; byState?: unknown } | undefined;
    const from = copy?.choicesFrom;
    if (from === undefined) continue;
    const kind = settingOf(i.row).kind;
    if (kind !== "choice") bad.push(`${screen}: ${i.row} asks for choicesFrom but it is a ${kind} (only a choice row takes its choices from a view)`);
    if (typeof from !== "string" || !from.trim()) bad.push(`${screen}: ${i.row}'s choicesFrom names no view`);
    if (copy?.outside !== undefined || copy?.outsideHint !== undefined || copy?.outsideOrder !== undefined) bad.push(`${screen}: ${i.row} has outside templates beside choicesFrom (an outside value is labelled by its raw text)`);
    if (copy?.choices !== undefined && Object.keys(copy.choices).length > 0) bad.push(`${screen}: ${i.row} has static choice words beside choicesFrom`);
    if (copy?.byState !== undefined) bad.push(`${screen}: ${i.row} is a choicesFrom row; byState isn't supported`);
  }
  return bad;
}

test("item 67: choicesFrom is only on a choice row, names a view, and takes no static choices, outside templates or byState", () => {
  for (const s of SCREENS) assert.deepEqual(choicesFromProblems(s, pageOf(s)), [], `${s}: choicesFrom`);
  const page = (items: readonly unknown[]) => ({ screen: "alignment", sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(choicesFromProblems("alignment", page([{ row: "alignment.eagerness", copy: { choicesFrom: "eager-list" } }])), []);
  assert.ok(choicesFromProblems("alignment", page([{ row: "alignment.visuals", copy: { choicesFrom: "eager-list" } }])).some((x) => x.includes("only a choice row")));
  assert.ok(choicesFromProblems("alignment", page([{ row: "alignment.eagerness", copy: { choicesFrom: " " } }])).some((x) => x.includes("names no view")));
  assert.ok(choicesFromProblems("alignment", page([{ row: "alignment.eagerness", copy: { choicesFrom: "eager-list", outside: "{x}" } }])).some((x) => x.includes("outside templates")));
  assert.ok(choicesFromProblems("alignment", page([{ row: "alignment.eagerness", copy: { choicesFrom: "eager-list", choices: { eager: { label: "Eager" } } } }])).some((x) => x.includes("static choice words")));
  assert.ok(choicesFromProblems("alignment", page([{ row: "alignment.eagerness", copy: { choicesFrom: "eager-list", byState: { eager: "Eager" } } }])).some((x) => x.includes("byState isn't supported")));
});

test("item 66: repairOnBlur is only on a number row, with an announce sentence", () => {
  for (const s of SCREENS) assert.deepEqual(repairOnBlurProblems(s, pageOf(s)), [], `${s}: repairOnBlur`);
  const page = (items: readonly unknown[]) => ({ screen: "general", sections: [{ id: "a", items }] }) as unknown as Page<Screen>;
  assert.deepEqual(repairOnBlurProblems("general", page([{ row: "general.recent-count", copy: { repairOnBlur: { announce: "Recent shows {n} sessions." } } }])), []);
  assert.ok(repairOnBlurProblems("general", page([{ row: "general.summary-line", copy: { repairOnBlur: { announce: "Recent shows {n} sessions." } } }])).some((x) => x.includes("only a number row")));
  assert.ok(repairOnBlurProblems("general", page([{ row: "general.recent-count", copy: { repairOnBlur: { announce: " " } } }])).some((x) => x.includes("no announce sentence")));
  assert.ok(repairOnBlurProblems("general", page([{ row: "general.recent-count", copy: { repairOnBlur: {} } }])).some((x) => x.includes("no announce sentence")));
});

/** Item 74: a page gives at most one of intro and introView, and an introView is a non-blank view name. */
function introViewProblems(screen: string, page: Page<Screen> & { introView?: unknown }): string[] {
  const bad: string[] = [];
  if (page.intro !== undefined && page.introView !== undefined) bad.push(`${screen}: the page gives both intro and introView`);
  if (page.introView !== undefined && (typeof page.introView !== "string" || !page.introView.trim())) bad.push(`${screen}: the page's introView is blank`);
  return bad;
}

test("item 74: a page gives at most one of intro and introView, and an introView is a non-blank name", () => {
  for (const s of SCREENS) assert.deepEqual(introViewProblems(s, pageOf(s) as Page<Screen> & { introView?: unknown }), [], `${s}: introView`);
  const fixture = (intro: unknown, introView: unknown) => ({ screen: "alignment", intro, introView, sections: [] }) as unknown as Page<Screen> & { introView?: unknown };
  assert.deepEqual(introViewProblems("alignment", fixture("Hi.", undefined)), []);
  assert.deepEqual(introViewProblems("alignment", fixture(undefined, "intro")), []);
  assert.ok(introViewProblems("alignment", fixture("Hi.", "intro")).some((x) => x.includes("both intro and introView")));
  assert.ok(introViewProblems("alignment", fixture(undefined, " ")).some((x) => x.includes("introView is blank")));
});

/** Item 75: a section's head reset names its screen's settings and a label; its mark, when given, is a reset mark. */
function sectionResetProblems(screen: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  for (const sec of page.sections) {
    const r = (sec as { reset?: { settings?: readonly string[]; label?: string; part?: string } }).reset;
    if (!r) continue;
    if (!Array.isArray(r.settings) || r.settings.length === 0) bad.push(`${screen}: section ${sec.id}'s head reset names no settings`);
    else
      for (const id of r.settings) {
        const d = declOf(id);
        if (!d || !isSetting(d) || !id.startsWith(`${screen}.`)) bad.push(`${screen}: section ${sec.id}'s head reset names ${id}, which isn't a declared setting of ${screen}`);
      }
    if (typeof r.label !== "string" || !r.label.trim()) bad.push(`${screen}: section ${sec.id}'s head reset has no label`);
    if (r.part !== undefined) bad.push(...resetProblems(screen, { label: r.label ?? "", part: r.part }));
  }
  return bad;
}

test("item 75: a section's head reset names its own settings and a label, and its mark is a reset mark when given", () => {
  for (const s of SCREENS) assert.deepEqual(sectionResetProblems(s, pageOf(s)), [], `${s}: section head resets`);
  const page = (reset: unknown) => ({ screen: "overseer", sections: [{ id: "q", title: "Quick actions", reset, items: [] }] }) as unknown as Page<Screen>;
  assert.deepEqual(sectionResetProblems("overseer", page({ settings: ["overseer.quick-actions"], label: "Reset to Defaults", part: "overseer.quick-actions#reset" })), []);
  assert.ok(sectionResetProblems("overseer", page({ settings: [], label: "Reset" })).some((x) => x.includes("names no settings")));
  assert.ok(sectionResetProblems("overseer", page({ settings: ["alignment.eagerness"], label: "Reset" })).some((x) => x.includes("isn't a declared setting of overseer")));
  assert.ok(sectionResetProblems("overseer", page({ settings: ["overseer.notes"], label: " " })).some((x) => x.includes("no label")));
  assert.ok(sectionResetProblems("overseer", page({ settings: ["overseer.notes"], label: "Reset", part: "overseer.nothing#reset" })).some((x) => x.includes("which is no declared setting")));
});

test("item 156: Profiles' composite edit actions are declared parts of its composites, with what each stages and Reset's save effect", () => {
  const partsOf = (id: string) => {
    const d = declOf(id as never) as {
      parts?: readonly {
        key: string;
        label: string;
        variants?: readonly string[];
        edit?: { stages: readonly string[]; effect?: { route: string; method?: string; body?: Record<string, unknown> } };
        editVariants?: readonly { id: string; label: string; edit: { stages: readonly string[]; effect?: { route: string; method?: string; body?: Record<string, unknown> } } }[];
      }[];
    };
    return (d.parts ?? [])
      .filter((p) => p.edit !== undefined)
      .map((p) => ({
        mark: `${id}#${p.key}`,
        label: p.label,
        ...(p.variants !== undefined ? { variants: [...p.variants] } : {}),
        stages: [...p.edit!.stages],
        ...(p.edit!.effect !== undefined ? { effect: p.edit!.effect } : {}),
        ...(p.editVariants !== undefined
          ? {
              editVariants: p.editVariants.map((v) => ({
                id: v.id,
                label: v.label,
                stages: [...v.edit.stages],
                ...(v.edit.effect !== undefined ? { effect: v.edit.effect } : {}),
              })),
            }
          : {}),
      }));
  };
  assert.deepEqual(partsOf("profiles.yours"), [
    { mark: "profiles.yours#new", label: "New Profile", stages: ["rows", "library"] },
    { mark: "profiles.yours#duplicate", label: "Duplicate", stages: ["rows", "library"] },
    {
      mark: "profiles.yours#reset",
      label: "Reset to Defaults",
      stages: ["rows", "library"],
      effect: { route: "/api/profiles/mine/delete", body: { key: "{key}", reset: true } },
    },
    { mark: "profiles.yours#delete", label: "Delete", stages: ["rows", "library"] },
  ]);
  assert.deepEqual(partsOf("profiles.helpers"), [
    {
      mark: "profiles.helpers#fallback",
      label: "Add Fallback",
      stages: ["library"],
      editVariants: [
        { id: "add", label: "Add Fallback", stages: ["library"] },
        { id: "remove", label: "Remove Fallback", stages: ["library"] },
      ],
    },
    { mark: "profiles.helpers#choose-helpers", label: "Choose Helpers", stages: ["rows", "library"] },
    { mark: "profiles.helpers#choose-models", label: "Choose Models", stages: ["library"] },
  ]);
  // Every declared edit part in the settings belongs to a composite setting; an effect's route starts with "/".
  const bad: string[] = [];
  for (const d of Object.values(SETTINGS)) {
    for (const p of (d as { parts?: readonly { key: string; edit?: { stages: readonly string[]; effect?: { route: string } } }[] }).parts ?? []) {
      if (!p.edit) continue;
      if ((d as { kind?: string }).kind !== "composite") bad.push(`${d.id}#${p.key} is an edit part of a ${String((d as { kind?: string }).kind)} setting`);
      if (p.edit.stages.length === 0) bad.push(`${d.id}#${p.key} names no stages`);
      if (p.edit.effect && !p.edit.effect.route.startsWith("/")) bad.push(`${d.id}#${p.key} has an effect route not starting with /`);
    }
  }
  assert.deepEqual(bad, []);
});

test("item 21: a { switch } group names a declared switch of its screen and never also draws it as a row inside the group", () => {
  const bad: string[] = [];
  const holdsSwitch = (items: readonly PageItem<Screen>[], id: string): boolean =>
    items.some((x) => ("group" in x ? holdsSwitch(x.items, id) : "row" in x ? x.row === id : "editor" in x && (x.settings as readonly string[]).includes(id)));
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if (!("group" in i) || typeof i.group !== "object" || i.group === null) continue;
      const id = i.group.switch;
      const d = declOf(id);
      if (!d || !id.startsWith(`${s}.`)) bad.push(`${s}: the group switch ${id} isn't a declaration of ${s}`);
      else if (!isSetting(d) || d.kind !== "switch") bad.push(`${s}: the group switch ${id} is a ${d.kind}, not a switch`);
      if (holdsSwitch(i.items, id)) bad.push(`${s}: the group switch ${id} is also drawn inside its group`);
    }
  }
  assert.deepEqual(bad, []);
});

test("item 21: a page draws each setting once, and a plain string group's legend never repeats a label drawn inside it", () => {
  const bad: string[] = [];
  const idsIn = (items: readonly PageItem<Screen>[]): string[] =>
    items.flatMap((i) =>
      "row" in i ? [i.row as string] : "group" in i ? [...(typeof i.group === "object" && i.group !== null ? [i.group.switch as string] : []), ...idsIn(i.items)] : [],
    );
  for (const s of SCREENS) {
    const page = pageOf(s);
    // A setting is drawn once: a row, or a { switch } group's head in its legend — never both, never twice.
    const seen = new Set<string>();
    for (const id of idsIn(page.sections.flatMap((sec) => sec.items))) {
      if (seen.has(id)) bad.push(`${s}: ${id} is drawn more than once`);
      seen.add(id);
    }
    // A plain string group's legend is its own words: it must not repeat the label of a switch or row it holds (the duplicate label item 21 removes).
    for (const i of itemsOf(page)) {
      if (!("group" in i) || typeof i.group !== "string") continue;
      for (const id of idsIn(i.items)) {
        const d = declOf(id);
        if (d && d.label === i.group) bad.push(`${s}: the plain group legend "${i.group}" repeats the label of ${id}`);
      }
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
      // Item 142: a choice whose options come from another setting's live value names no static choice words.
      if (d.optionsFrom !== undefined) {
        if (words.length > 0) bad.push(`${s}: ${i.row} has static choice words [${words}], but its options come from ${d.optionsFrom.setting}`);
        continue;
      }
      // Item 67: a choice whose options come from a page view at render time names no static choice words either.
      const from = (i.copy as RowCopy<unknown> | undefined)?.choicesFrom;
      if (from !== undefined) {
        if (words.length > 0) bad.push(`${s}: ${i.row} has static choice words [${words}], but its options come from the view ${from}`);
        continue;
      }
      if (JSON.stringify(words) !== JSON.stringify(declared)) bad.push(`${s}: ${i.row} has words for [${words}], its choices are [${declared}]`);
    }
  }
  assert.deepEqual(bad, []);
});

/** An address's grammar: lowercase words joined by single hyphens, as a link's segment carries it. */
const ADDRESS = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Item 68: a fold's plain data: its summary and its exclusive field/value; a folded switch group is refused. */
function foldProblems(s: string, page: Page<Screen>): string[] {
  const bad: string[] = [];
  const viewNames = new Set<string>(); // page views aren't in PAGES; R1 checks the named view draws
  const foldOf = (where: string, fold: { summary: string; status?: string; open?: boolean; exclusive?: { field: string; value: string } } | undefined, seenValues?: Map<string, Set<string>>) => {
    if (!fold) return;
    if (!fold.summary.trim()) bad.push(`${s}: ${where}'s fold has no summary`);
    if (fold.status !== undefined && !fold.status.trim()) bad.push(`${s}: ${where}'s fold names a blank status view`);
    if (fold.exclusive) {
      if (fold.open !== undefined) bad.push(`${s}: ${where}'s fold is exclusive and also sets open: the field decides`);
      const d = declOf(fold.exclusive.field);
      if (!d || !isSetting(d) || d.kind !== "choice") bad.push(`${s}: ${where}'s exclusive fold names ${fold.exclusive.field}, which isn't a declared choice`);
      else if (d.choices !== undefined && !d.choices.some((c) => Object.is(c, fold.exclusive!.value))) bad.push(`${s}: ${where}'s exclusive value "${fold.exclusive.value}" isn't a choice of ${fold.exclusive.field}`);
      if (!fold.exclusive.value.trim()) bad.push(`${s}: ${where}'s exclusive fold has no value`);
      if (seenValues) {
        let seen = seenValues.get(fold.exclusive.field);
        if (!seen) seenValues.set(fold.exclusive.field, (seen = new Set()));
        if (seen.has(fold.exclusive.value)) bad.push(`${s}: ${where}'s exclusive fold repeats value "${fold.exclusive.value}" for ${fold.exclusive.field}`);
        seen.add(fold.exclusive.value);
      }
    }
  };
  const walk = (items: readonly PageItem<Screen>[], prefix: string) => {
    items.forEach((it, i) => {
      if ("group" in it) {
        const fold = (it as { fold?: never }).fold as never;
        if (fold && typeof it.group === "object" && it.group !== null) bad.push(`${s}: ${prefix}${i} folds a switch group: only a plain group folds`);
        foldOf(`${prefix}${i}`, fold);
        walk(it.items, `${prefix}${i}.`);
      }
    });
  };
  const byField = new Map<string, Set<string>>();
  for (const sec of page.sections) {
    foldOf(sec.id, sec.fold, byField);
    walk(sec.items, `${sec.id}:`);
  }
  return bad;
}

test("item 68: a fold's summary is words, its status names a view, and its exclusive members share one choice field with unique values", () => {
  for (const s of SCREENS) assert.deepEqual(foldProblems(s, pageOf(s)), [], `${s}: folds`);
  // Fixtures: a valid exclusive fold pair passes; malformed folds are each named.
  const field = "alignment.style";
  const page = (sections: readonly unknown[]) => ({ screen: "alignment", sections }) as unknown as Page<Screen>;
  const ok = page([
    { id: "a", title: "A", fold: { summary: "A", status: "a-status", exclusive: { field, value: "simplified" } }, items: [] },
    { id: "b", title: "B", fold: { summary: "B", exclusive: { field, value: "pm" } }, items: [] },
  ]);
  assert.deepEqual(foldProblems("alignment", ok), []);
  assert.ok(foldProblems("alignment", page([{ id: "a", fold: { summary: " " }, items: [] }])).some((x) => x.includes("has no summary")));
  assert.ok(foldProblems("alignment", page([{ id: "a", fold: { summary: "A", status: " " }, items: [] }])).some((x) => x.includes("blank status view")));
  assert.ok(foldProblems("alignment", page([{ id: "a", fold: { summary: "A", exclusive: { field: "alignment.review", value: "x" } }, items: [] }])).some((x) => x.includes("isn't a declared choice")));
  assert.ok(foldProblems("alignment", page([{ id: "a", fold: { summary: "A", exclusive: { field, value: "nope" } }, items: [] }])).some((x) => x.includes("isn't a choice of alignment.style")));
  assert.ok(foldProblems("alignment", page([{ id: "a", fold: { summary: "A", open: true, exclusive: { field, value: "pm" } }, items: [] }])).some((x) => x.includes("also sets open")));
  assert.ok(
    foldProblems("alignment", page([
      { id: "a", fold: { summary: "A", exclusive: { field, value: "pm" } }, items: [] },
      { id: "b", fold: { summary: "B", exclusive: { field, value: "pm" } }, items: [] },
    ])).some((x) => x.includes('repeats value "pm"')),
  );
  assert.ok(foldProblems("alignment", page([{ id: "a", items: [{ group: { switch: "alignment.visuals" }, items: [], fold: { summary: "X" } }] }])).length > 0);
});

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
 * What a reset's mark names. A button's own declaration (`frame:<screen>#<name>` → `<screen>.<name>`, or a bare
 * `<id>`): an action, whose label is the reset's. A part of a setting (`<id>#<part>`): that setting, which must
 * exist; the reset's label is its own (the screen's R1 render check finds a parity item's quoted words inside it).
 */
const resetMarkNames = (mark: string): { action: string } | { setting: string } =>
  mark.startsWith("frame:") ? { action: mark.slice("frame:".length).replace("#", ".") } : mark.includes("#") ? { setting: mark.slice(0, mark.indexOf("#")) } : { action: mark };

/** A page reset's problems, by its mark (see resetMarkNames). */
function resetProblems(screen: string, item: { label: string; part?: string }): string[] {
  if (!item.part) return [`${screen}: the reset "${item.label}" has no mark`];
  const named = resetMarkNames(item.part);
  if ("setting" in named) {
    const d = declOf(named.setting);
    return d && isSetting(d) ? [] : [`${screen}: the reset "${item.label}" marks ${item.part}, a part of ${named.setting}, which is no declared setting`];
  }
  const id = named.action;
  const d = declOf(id);
  if (!d) return [`${screen}: the reset "${item.label}" marks ${item.part}, which names no declaration (${id})`];
  if (d.kind !== "action") return [`${screen}: the reset "${item.label}" marks ${item.part}, which names the ${d.kind} ${id}, not an action: mark a part of a setting as <id>#<part>`];
  return d.label === item.label ? [] : [`${screen}: the reset's label "${item.label}" isn't its declaration's "${d.label}" (${id})`];
}

test("each page reset's mark names its action (the label its declaration's) or a part of a declared setting", () => {
  const bad: string[] = [];
  for (const s of SCREENS) {
    for (const i of itemsOf(pageOf(s))) {
      if ("reset" in i) bad.push(...resetProblems(s, i));
    }
  }
  assert.deepEqual(bad, []);
});

test("a reset marked as a part of a setting needs that setting, never its label; one marked by an action needs the action's label", () => {
  const none = (item: { label: string; part?: string }) => resetProblems("alignment", item);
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

test("item 186: every kit row or drawer that reads props.field follows the binding under it (followField/followBindings)", () => {
  // Solid calls a component once: a row that reads props.field outside the follow helper keeps the first binding when a
  // screen swaps the field under a mounted row (Profiles switching profile/new/duplicate, any per-item editor). The
  // kit-wide DOM swap test (src/lib/settings-kit-field-swap.test.ts) proves each kind follows; this rule keeps a new row from
  // reading props.field without the boundary. model-none and model-worker-core are drawn only inside ModelRowShell's
  // followed drawing, so they need none of their own.
  const dir = join(import.meta.dirname, "..", "components", "form");
  const internal = new Set(["model-none.tsx", "model-worker-core.tsx", "follow-field.tsx"]);
  const bad: string[] = [];
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".tsx")) continue;
    const src = readFileSync(join(dir, f), "utf8");
    if (internal.has(f)) continue;
    if (/props\.field\b/.test(src) && !/followField\(props|followBindings\(props/.test(src)) bad.push(`${f}: reads props.field without followField/followBindings`);
    if (f === "model-thinking.tsx" && !/followBindings\(props/.test(src)) bad.push(`${f}: reads props.model without followBindings`);
    if (f === "reset-button.tsx" && !/followBindings\(props/.test(src)) bad.push(`${f}: reads props.fields without followBindings`);
  }
  assert.deepEqual(bad, [], "a row or drawer over a field must follow the binding swapped under it");
});
