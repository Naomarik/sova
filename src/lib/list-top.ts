/**
 * The top of the session list (`list-top`, extension contract 25): what an extension answers for the
 * place between the search field and the list, checked into data Sova draws itself (tabs, menus, the
 * person menu, buttons, status text) and at most one area it draws in the sealed box. This file is the
 * answer's shape and its rules: what a good answer keeps, which option counts, and what is drawn
 * within the place's two lines. Which rows that shows is list-top-filter.ts; asking and remembering is
 * list-top-page.ts. Pure: no DOM, no Solid.
 */
import { distPathError } from "../../shared/drawing-kinds";
import { isLabelValue, LABEL_KEY_RE, validExtId } from "../../shared/session-labels";
import { EXT_SUB_RE, extHref } from "./ext-route";
import type { ListDeclaration } from "./list-place";
import { menuName } from "./menu-place";
import { CHIP_ICONS, CHIP_TONES, type ChipTone } from "./reply-slot";

/** Extensions with the place at once, and the lines each has. */
export const TOP_PLACES_MAX = 2;
export const TOP_LINES_MAX = 2;
/** Controls on one line; a tabs control has a line to itself. */
export const TOP_LINE_CONTROLS = 2;
export const TOP_CONTROLS_MAX = 8;
export const TOP_TABS_MAX = 5;
export const TOP_MENU_MAX = 32;
export const TOP_VALUES_MAX = 32;
export const TOP_LABEL_MAX = 40;
export const TOP_OPTION_LABEL_MAX = 24;
export const TOP_BUTTON_MAX = 20;
export const TOP_CONFIRM_MAX = 120;
export const TOP_STATUS_MAX = 60;
export const TOP_ROUTE_MAX = 200;
export const TOP_REFRESH_MIN_S = 10;
export const TOP_REFRESH_MAX_S = 3600;
export const TOP_VIEW_HEIGHT_MIN = 32;
export const TOP_VIEW_HEIGHT_MAX = 240;
export const TOP_VIEW_DATA_MAX_BYTES = 16 * 1024;
/** One whole answer, the drawn area's data included. */
export const TOP_ANSWER_MAX_BYTES = 64 * 1024;

export type ChipIcon = (typeof CHIP_ICONS)[number];

/** The extension as the place knows it: what its answer is checked against. */
export interface TopExtension {
  id: string;
  title: string;
  /** Its manifest's commands, by name. */
  commands: readonly string[];
  /** It has a page of its own. */
  page: boolean;
  /** Its files changed since they were approved: its program still answers, its drawing isn't run. */
  changed?: true;
}

/** Which sessions an option shows, by one label. */
export interface TopShow {
  ext: string;
  key: string;
  is: readonly string[];
  /** Sessions with no value under the label: hidden (absent), this computer's shown, or all shown. */
  unlabelled?: "here" | "all";
}
/** The `<extension id>:<key>` pair a condition reads (lib/labels-ask). */
export const pairOf = (s: Pick<TopShow, "ext" | "key">): string => `${s.ext}:${s.key}`;

export interface TopWhen {
  control: string;
  option: string;
}
export interface AnswerOption {
  id: string;
  label: string;
  show?: TopShow;
}
export interface AnswerChoice {
  kind: "tabs" | "menu";
  id: string;
  label: string;
  options: AnswerOption[];
  default?: string;
  when?: TopWhen;
}
export interface AnswerPeople {
  kind: "people";
  when?: TopWhen;
}
export interface AnswerButton {
  kind: "button";
  label: string;
  icon?: ChipIcon;
  confirm?: string;
  run?: string;
  open?: string;
  when?: TopWhen;
}
export interface AnswerStatus {
  kind: "status";
  text: string;
  tone: ChipTone;
  open?: string;
  when?: TopWhen;
}
/** The area the extension draws itself (src/lib/list-top-view.ts runs it). */
export interface TopView {
  kind: "view";
  label: string;
  view: string;
  height: number;
  data?: unknown;
  when?: TopWhen;
}
export type AnswerControl = AnswerChoice | AnswerPeople | AnswerButton | AnswerStatus | TopView;
export interface ListTopAnswer {
  controls: AnswerControl[];
  /** Seconds between asks while the page is looked at. */
  refresh?: number;
}

// ---- checking an answer ------------------------------------------------------------------------

/** Control, invisible formatting, line and unassigned characters; a joiner inside a word is part of the word. */
const HIDDEN_CHAR_RE = /[^\P{C}\u200c\u200d]|[\p{Zl}\p{Zp}]/u;
/** One character that can be seen (the Hangul fillers and the empty Braille cell draw as nothing). */
const VISIBLE_CHAR_RE = /(?![\u115f\u1160\u3164\uffa0\u2800])[\p{L}\p{N}\p{P}\p{S}]/u;
/** Text Sova may draw as text, whatever its script. */
export const isPlainText = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !HIDDEN_CHAR_RE.test(v) && VISIBLE_CHAR_RE.test(v);

/** Sova's own button in the place, and its own lines about what a filter hides. */
export const TOP_SHOW_ALL = "Show All";
const isShowAll = (label: string): boolean => menuName(label) === menuName(TOP_SHOW_ALL);
const SOVA_LINE_RE = /\bhidden\s+by\b|\boutside\s+this\s+filter\b/i;

/** A route of an extension's own page, without its `#/`; "" is its home. */
export const isTopRoute = (v: unknown): v is string => typeof v === "string" && v.length <= TOP_ROUTE_MAX && EXT_SUB_RE.test(v);

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const only = (o: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(o).every((k) => keys.includes(k));

/** One condition, or null. A key it doesn't know drops it: a newer condition must not show the wrong sessions. */
function validShow(raw: unknown, ext: string): TopShow | null {
  if (!isObj(raw) || !only(raw, ["label", "is", "unlabelled"])) return null;
  const l = raw.label;
  if (!isObj(l) || !only(l, ["ext", "key"])) return null;
  if (typeof l.key !== "string" || !LABEL_KEY_RE.test(l.key)) return null;
  if (l.ext !== undefined && (typeof l.ext !== "string" || !validExtId(l.ext))) return null;
  if (!Array.isArray(raw.is) || raw.is.length > TOP_VALUES_MAX || !raw.is.every(isLabelValue)) return null;
  if (raw.unlabelled !== undefined && raw.unlabelled !== "here" && raw.unlabelled !== "all") return null;
  if (!raw.is.length && raw.unlabelled === undefined) return null;
  const show: TopShow = { ext: (l.ext as string | undefined) ?? ext, key: l.key, is: [...new Set(raw.is as string[])] };
  if (raw.unlabelled !== undefined) show.unlabelled = raw.unlabelled;
  return show;
}

/** The first option that shows every session: what Show All chooses, and what a lost choice falls to. */
export const freeOption = (c: Pick<AnswerChoice, "options">): AnswerOption => c.options.find((o) => !o.show)!;

export interface CheckedAnswer {
  /** What may be drawn: no controls when there is nothing to show. Meaningless while `malformed`. */
  answer: ListTopAnswer;
  /** Not an answer at all: dropped whole, and a strike against its extension. */
  malformed: boolean;
  /** What was dropped alone, and why, for its author (the browser's console). */
  problems: string[];
}

/** Every kind of control this version knows. A newer extension may send others. */
const KINDS: readonly string[] = ["tabs", "menu", "people", "button", "status", "view"] satisfies AnswerControl["kind"][];

/** One extension's answer into what may be drawn. `null` (a 204), no controls, and none but kinds this version doesn't know
    mean "nothing now". */
export function validateListTopAnswer(raw: unknown, ext: TopExtension): CheckedAnswer {
  const problems: string[] = [];
  const none = (malformed: boolean): CheckedAnswer => ({ answer: { controls: [] }, malformed, problems });
  if (raw === null) return none(false);
  if (!isObj(raw) || !Array.isArray(raw.controls)) return none(true);
  if (!raw.controls.length) return none(false);
  const answer: ListTopAnswer = { controls: [] };
  if (raw.refresh !== undefined) {
    if (typeof raw.refresh !== "number" || !Number.isFinite(raw.refresh)) problems.push("refresh is not a number of seconds");
    else answer.refresh = Math.min(TOP_REFRESH_MAX_S, Math.max(TOP_REFRESH_MIN_S, Math.round(raw.refresh)));
  }
  if (raw.controls.length > TOP_CONTROLS_MAX) problems.push(`only the first ${TOP_CONTROLS_MAX} controls are read`);
  /** The tabs and menus kept so far: what a later `when` may name. */
  const choices = new Map<string, AnswerChoice>();
  let people = false;
  let view = false;
  let unknown = 0;
  const read: unknown[] = raw.controls.slice(0, TOP_CONTROLS_MAX);
  read.forEach((c, i) => {
    const bad = (why: string) => void problems.push(`control ${i + 1}: ${why}`);
    if (!isObj(c)) return bad("not an object");
    if (typeof c.kind === "string" && !KINDS.includes(c.kind)) {
      unknown++;
      return bad(`Sova doesn't know the kind ${JSON.stringify(c.kind.slice(0, 32))}`);
    }
    let when: TopWhen | undefined;
    if (c.when !== undefined) {
      const w = c.when;
      const of = isObj(w) && typeof w.control === "string" ? choices.get(w.control) : undefined;
      if (!of || !of.options.some((o) => o.id === (w as Record<string, unknown>).option)) return bad("when names no option of an earlier tabs or menu control");
      when = { control: of.id, option: (w as { option: string }).option };
    }
    const keep = (control: AnswerControl) => void answer.controls.push(when ? { ...control, when } : control);
    const route = (v: unknown): v is string => ext.page && isTopRoute(v);
    switch (c.kind) {
      case "tabs":
      case "menu": {
        if (typeof c.id !== "string" || !LABEL_KEY_RE.test(c.id) || choices.has(c.id)) return bad("id is bad, or taken");
        if (!isPlainText(c.label, TOP_LABEL_MAX)) return bad("label is bad");
        if (!Array.isArray(c.options)) return bad("options is not a list");
        const max = c.kind === "tabs" ? TOP_TABS_MAX : TOP_MENU_MAX;
        if (c.options.length > max) bad(`only the first ${max} options are read`);
        const options: AnswerOption[] = [];
        for (const o of c.options.slice(0, max)) {
          const show = isObj(o) && o.show !== undefined ? validShow(o.show, ext.id) : undefined;
          if (!isObj(o) || typeof o.id !== "string" || !LABEL_KEY_RE.test(o.id) || options.some((x) => x.id === o.id) || !isPlainText(o.label, TOP_OPTION_LABEL_MAX) || show === null || (show && isShowAll(o.label))) {
            bad(`option ${isObj(o) && typeof o.id === "string" ? JSON.stringify(o.id.slice(0, 32)) : "without an id"} is bad, or its id taken`);
            continue;
          }
          options.push(show ? { id: o.id, label: o.label, show } : { id: o.id, label: o.label });
        }
        if (options.length < 2) return bad("fewer than 2 good options");
        if (!options.some((o) => !o.show)) return bad("no option without show: Show All would have nothing to choose");
        const choice: AnswerChoice = { kind: c.kind, id: c.id, label: c.label, options };
        if (c.default !== undefined) {
          if (options.some((o) => o.id === c.default)) choice.default = c.default as string;
          else bad("default is not one of its options");
        }
        choices.set(choice.id, choice);
        return keep(choice);
      }
      case "people":
        if (people) return bad("a second people control");
        people = true;
        return keep({ kind: "people" });
      case "button": {
        if (!isPlainText(c.label, TOP_BUTTON_MAX) || isShowAll(c.label)) return bad("label is bad, or Sova's own");
        if ((c.run === undefined) === (c.open === undefined)) return bad("a button has either run or open");
        const b: AnswerButton = { kind: "button", label: c.label };
        if (c.run !== undefined) {
          if (typeof c.run !== "string" || !ext.commands.includes(c.run)) return bad("run is not one of its declared commands");
          b.run = c.run;
        } else {
          if (!route(c.open)) return bad("open is not a route of its own page");
          b.open = c.open;
        }
        if (c.confirm !== undefined) {
          // Dropped whole: without its question the button would act at once.
          if (!isPlainText(c.confirm, TOP_CONFIRM_MAX)) return bad("confirm is bad");
          if (b.run !== undefined) b.confirm = c.confirm;
          else bad("only a run button asks its confirm");
        }
        if (c.icon !== undefined) {
          if ((CHIP_ICONS as readonly unknown[]).includes(c.icon)) b.icon = c.icon as ChipIcon;
          else bad("icon is not one a button may name");
        }
        return keep(b);
      }
      case "status": {
        if (!isPlainText(c.text, TOP_STATUS_MAX) || SOVA_LINE_RE.test(c.text)) return bad("text is bad, or Sova's own words");
        const s: AnswerStatus = { kind: "status", text: c.text, tone: "muted" };
        if (c.tone !== undefined) {
          if ((CHIP_TONES as readonly unknown[]).includes(c.tone)) s.tone = c.tone as ChipTone;
          else bad("tone is not one of ok, warn, error, info, muted");
        }
        if (c.open !== undefined) {
          if (route(c.open)) s.open = c.open;
          else bad("open is not a route of its own page");
        }
        return keep(s);
      }
      case "view": {
        if (view) return bad("a second view");
        if (!isPlainText(c.label, TOP_LABEL_MAX)) return bad("label is bad");
        const path = distPathError(c.view);
        if (path) return bad(`view ${path}`);
        if (typeof c.height !== "number" || !Number.isInteger(c.height) || c.height < TOP_VIEW_HEIGHT_MIN || c.height > TOP_VIEW_HEIGHT_MAX) return bad(`height is not ${TOP_VIEW_HEIGHT_MIN} to ${TOP_VIEW_HEIGHT_MAX}`);
        const v: TopView = { kind: "view", label: c.label, view: c.view as string, height: c.height };
        if (c.data !== undefined) {
          if (new TextEncoder().encode(JSON.stringify(c.data)).length > TOP_VIEW_DATA_MAX_BYTES) return bad("data is over 16 KB");
          v.data = c.data;
        }
        view = true;
        return keep(v);
      }
      default:
        return bad("it has no kind");
    }
  });
  return answer.controls.length ? { answer, malformed: false, problems } : none(unknown < read.length);
}

// ---- what counts and what is drawn -----------------------------------------------------------------

export interface TopOption {
  id: string;
  label: string;
  /** It shows only some sessions. */
  filters: boolean;
  /** Its label is past what one page may read (lib/labels-ask): seen, never chosen. */
  refused?: "labels";
}
/** One control ready to draw. `key` is unique in its place and the same from one answer to the next. */
export type TopControl =
  | { kind: "tabs" | "menu"; key: string; id: string; label: string; chosen: string; options: TopOption[] }
  /** `person`: the one chosen, as the filter takes it (null: Everyone). */
  | { kind: "people"; key: string; declaration: ListDeclaration; person: string | null }
  | { kind: "button"; key: string; label: string; icon?: ChipIcon; confirm?: string; run?: string; href?: string }
  | { kind: "status"; key: string; text: string; tone: ChipTone; href?: string };

/** One extension's share of the place, as it is drawn now. */
export interface TopPlace {
  id: string;
  title: string;
  /** Its last asks went unanswered: what it shows may be old. */
  stale: boolean;
  lines: readonly (readonly TopControl[])[];
  view?: TopView;
  /** The tabs and menus drawn: the option that counts in each. */
  choices: Readonly<Record<string, string>>;
  commands: readonly string[];
  /** The question each of its commands asks first: its button's, drawn or not. */
  confirms: Readonly<Record<string, string>>;
  changed?: true;
}

/** What one extension answered, for drawing. */
export interface TopAnswered {
  ext: TopExtension;
  answer: ListTopAnswer;
  stale: boolean;
}

export interface TopResolved {
  places: TopPlace[];
  /** Every condition in force, all of them to be met: the options that count and the person chosen up here. */
  conditions: TopShow[];
  /** The person menu stands up here, not in the foot: also while its `when` hides it, not when it has no room. */
  peopleAtTop: boolean;
}

export interface TopContext {
  /** The person's own choices, by extension and then control. */
  choices: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Whether the page reads this label pair (lib/labels-ask). */
  reads(pair: string): boolean;
  /** The list declaration in use, and the person chosen in its menu (null: Everyone). */
  declaration: ListDeclaration | null;
  person: string | null;
}

/** The option that counts: the person's while it is there, else the default they never overruled, else the one that shows all. */
export function chosenOption(c: AnswerChoice, stored: string | undefined, reads: (pair: string) => boolean): AnswerOption {
  const o = c.options.find((x) => x.id === (stored ?? c.default));
  return o && (!o.show || reads(pairOf(o.show))) ? o : freeOption(c);
}

const ownOf = <T>(o: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (o && Object.hasOwn(o, key) ? o[key] : undefined);

/**
 * The answers of the extensions that have the place, in order, into what is drawn now and what that
 * filters by. Controls are taken in their order: one whose `when` isn't met, or that no longer fits
 * its extension's two lines, isn't drawn and filters nothing.
 */
export function resolveTop(answered: readonly TopAnswered[], cx: TopContext): TopResolved {
  const conditions: TopShow[] = [];
  let peopleAtTop = false;
  const places = answered.map(({ ext, answer, stale }): TopPlace => {
    const lines: TopControl[][] = [];
    const choices: Record<string, string> = {};
    const confirms: Record<string, string> = {};
    for (const c of answer.controls) if (c.kind === "button" && c.run !== undefined && c.confirm && !Object.hasOwn(confirms, c.run)) confirms[c.run] = c.confirm;
    const nth: Record<string, number> = {};
    let view: TopView | undefined;
    /** Put it on a line, or say there is no room. */
    const place = (c: TopControl): boolean => {
      const last = lines.at(-1);
      if (c.kind !== "tabs" && last && last.length < TOP_LINE_CONTROLS && last[0]!.kind !== "tabs") last.push(c);
      else if (lines.length < TOP_LINES_MAX) lines.push([c]);
      else return false;
      return true;
    };
    for (const c of answer.controls) {
      const n = (nth[c.kind] = (nth[c.kind] ?? 0) + 1);
      const key = `${c.kind}:${n}`;
      const people = c.kind === "people" && cx.declaration?.extension === ext.id;
      if (c.when && choices[c.when.control] !== c.when.option) {
        if (people) peopleAtTop = true;
        continue;
      }
      switch (c.kind) {
        case "tabs":
        case "menu": {
          const chosen = chosenOption(c, ownOf(ownOf(cx.choices, ext.id), c.id), cx.reads);
          const options = c.options.map((o): TopOption => ({ id: o.id, label: o.label, filters: !!o.show, ...(o.show && !cx.reads(pairOf(o.show)) ? { refused: "labels" as const } : {}) }));
          if (!place({ kind: c.kind, key: `choice:${c.id}`, id: c.id, label: c.label, chosen: chosen.id, options })) break;
          choices[c.id] = chosen.id;
          if (chosen.show) conditions.push(chosen.show);
          break;
        }
        case "people": {
          const d = cx.declaration;
          if (!people || !d || !place({ kind: "people", key, declaration: d, person: cx.person })) break;
          peopleAtTop = true;
          if (cx.person !== null) conditions.push({ ext: d.ownerExt, key: d.ownerKey, is: [cx.person] });
          break;
        }
        case "button":
          place({ kind: "button", key, label: c.label, ...(c.icon ? { icon: c.icon } : {}), ...(c.confirm ? { confirm: c.confirm } : {}), ...(c.run !== undefined ? { run: c.run } : { href: extHref(ext.id, c.open) }) });
          break;
        case "status":
          place({ kind: "status", key, text: c.text, tone: c.tone, ...(c.open !== undefined ? { href: extHref(ext.id, c.open) } : {}) });
          break;
        case "view":
          view = c;
      }
    }
    return { id: ext.id, title: ext.title, stale, lines, ...(view ? { view } : {}), choices, commands: ext.commands, confirms, ...(ext.changed ? { changed: true as const } : {}) };
  });
  return { places, conditions, peopleAtTop };
}

/** Every label pair the answers' options read, drawn or not, in order: choosing a tab never changes it. */
export const pairsOf = (answered: readonly Pick<TopAnswered, "answer">[]): string[] => [
  ...new Set(answered.flatMap(({ answer }) => answer.controls.flatMap((c) => (c.kind === "tabs" || c.kind === "menu" ? c.options.flatMap((o) => (o.show ? [pairOf(o.show)] : [])) : [])))),
];
