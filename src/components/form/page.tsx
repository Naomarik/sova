/**
 * Settings kit: a screen's page drawn from its declarations (shared/settings-kit/page.ts). Each section, in order,
 * with its title; each row through the kit row its setting's declared kind picks, over its form's field binding; the
 * screen's own views and editors by name. A page item the screen hasn't given a part for throws: nothing is drawn
 * from anywhere else (rule R1).
 *
 * Marks: the page root `frame:<screen>#form`, the intro `frame:<screen>#intro`, while a form is read a polite
 * status `frame:<screen>#loading` (each row says it waits, too), each form's failed read at the top
 * `frame:<screen>#load-error`, its failed save `#save-error` and a landed save's notes `#save-notes` after the
 * sections, a section `data-section="<id>"` and its heading `frame:<screen>#section-<id>` (a titled section only),
 * an item's address `data-address`. The where-and-when line of a section heading is the frame's
 * (`span.settings-scope[data-when]`, empty until its words function lands).
 */
import { createSignal, For, Match, onCleanup, onMount, Show, Switch, type Component, type JSX } from "solid-js";
import { isServer } from "solid-js/web";
import type { ActionBinding, ButtonBinding, ButtonItemDrawer, ButtonItemDrawerProps, FactBinding, FactDrawer, FieldBinding, FoldDrawer, FoldDrawerProps, FormBinding, FormStatus, GroupDrawer, GroupDrawerProps, GroupReset, ModelThinkingCopy, ModelThinkingDrawer, ModelThinkingDrawerProps, NeedsWriteDrawer, NeedsWriteDrawerProps, OfferRead, Page, PageAction, PageCondition, PageItem, ResetDrawer, ResetDrawerProps, RowCopy, RowDrawer, RowDrawerProps, SaveFailure, Section, SettingOnlyId } from "../../../shared/settings-kit";
import { conditionValue } from "../../../shared/settings/decl-runtime";
import type { Condition, Decl, Screen } from "../../../shared/settings/declare";
import type { SyncCategory } from "../../../shared/settings/stores";
import type { WhereWord } from "../../lib/settings/where-when";
import { Banner } from "../ui";
import { clearFormSaveError, same } from "../../lib/settings-kit/form";
import { clearActionConfirms, clearActionErrors, PARTIAL_SAVE_SENTENCE, partialSaveWords, sentence } from "../../lib/settings-kit/action-state";
import { pageConditionHolds, sectionState, type SectionWorld } from "../../lib/settings-kit/section";
import { groupWhere, pageHeadWhere, sectionWhere, visibleWhere, type Syncing } from "../../lib/settings-kit/section-where";
import { Editor, type EditorDraw } from "./editor";
import { ChangedChip, ChoiceRow, controlOff, NumberRow, ReadingScope, readLineId, rowReading, SectionTitleScope, SwitchRow, TextRow } from "./rows";
import { followField } from "./follow-field";

export type { OfferRead } from "../../../shared/settings-kit";


/** The kit's own sentences on a form's banners, where a screen says none of its own (R1 finds each inside its banner). */
export const FORM_SENTENCES = {
  /** After a failed read's reason. */
  readUnchanged: "Nothing was changed.",
  /** A failed save's title. */
  saveFailed: "Couldn't save the change.",
  /** After a failed save's reason, when nothing of it landed. */
  saveUnchanged: "Your saved setting is unchanged.",
  /** After the reason of a save that landed in part (item 184, q14): every form says it; no form sets its own. */
  savePartial: PARTIAL_SAVE_SENTENCE,
  /** The title over what a landed save's server said. */
  savedWithNotes: "Saved, with notes.",
} as const;

/** The words a form's banners are said in, on this screen. Each left out is the kit's (FORM_SENTENCES). */
export interface FormWords {
  /** The read-failed title: "Couldn't read the alignment settings.". */
  readFailed: string;
  /** The failed-read banner's body (Profiles: "Your profiles are unchanged."). */
  readUnchanged?: string;
  /** The save-failed title (Experimental: "Couldn't save the experimental settings."). */
  saveFailed?: string;
  /** After the reason, never on a save that landed in part. */
  saveUnchanged?: string;
  // A save that lands in part always says the kit's own "Your other changes were saved." after the reason (item 184,
  // q14): there is no per-form savePartial opt-in.
}

/** A screen's words with the kit's filled in where it says none: what its banners say, and what R1 looks for. */
export type ResolvedFormWords = Required<FormWords> & { readonly savedWithNotes: string; readonly savePartial: string };

/**
 * A page's words: one set for every form of the screen, or each form's own (a screen with two forms that save
 * different things says a different save-failed title for each: Public links and Visitor logging).
 */
export type PageWords = FormWords | ((form: FormStatus) => FormWords);

/**
 * A page's words when the page has more than one form: it also names `readFailedPage`, the one failed-read banner's
 * title, in its own words (item 85). Required by type on PageView when `forms` has more than one form.
 */
export type MultiFormWords = PageWords & {
  readFailedPage: string;
  /**
   * Which failed read covers the others (item 151), plain data: form labels in precedence order (Models' policy form
   * "Models" covers "Request limits"). When two or more forms' reads fail, the first failed form named here covers
   * every other failed one: the page's one banner keeps that form's unchanged sentence alone, so one sentence shows,
   * as today. Left out, or none of the named forms failed, every failed form's unchanged sentence is joined as before.
   */
  readFailedCovers?: readonly string[];
};

/** The words PageView takes for these forms: a single form's words, or with more than one form a `readFailedPage` line. */
export type PageViewWords<F extends readonly FormBinding<any>[]> = F extends readonly [FormBinding<any>] ? PageWords : MultiFormWords;

/** The page's own failed-read title, when its words name one (a multi-form page's `readFailedPage`). */
export const readFailedPageOf = (words: PageWords | undefined): string | undefined => (words as { readFailedPage?: string } | undefined)?.readFailedPage;

/**
 * The form whose failed read covers the others (item 151), or undefined: the first form named in the page's plain-data
 * `readFailedCovers` (form labels, in precedence order) among two or more failed reads.
 */
export const readFailedCoverOf = (words: PageWords | undefined, failed: readonly FormBinding<any>[]): FormBinding<any> | undefined => {
  const c = (words as { readFailedCovers?: readonly string[] } | undefined)?.readFailedCovers;
  return c && failed.length > 1 ? c.map((l) => failed.find((f) => f.label === l)).find(Boolean) : undefined;
};

/**
 * The one failed-read banner's title: the page's `readFailedPage` when two or more forms failed (item 85b); when
 * exactly one form's read failed, that form's own `readFailed` words (even on a page with several forms).
 */
export const readFailedTitle = (words: PageWords, failed: readonly FormBinding<any>[]): string =>
  (failed.length > 1 ? readFailedPageOf(words) : undefined) ?? formWordsFor(words, readFailedCoverOf(words, failed) ?? failed[0]!).readFailed;

/**
 * The failed-read banner's body: each failed form's unchanged words, once each — or only the covering form's sentence
 * when a `readFailedCovers` form failed too (item 151); never the read's error text (item 118).
 */
export const readFailedBodies = (words: PageWords, failed: readonly FormBinding<any>[]): string => {
  const c = readFailedCoverOf(words, failed);
  return [...new Set((c ? [c] : failed).map((f) => readFailedBody(formWordsFor(words, f))))].join(" ");
};

/** The words one form's banners say on this page, resolved. */
export const formWordsFor = (words: PageWords, form: FormStatus): ResolvedFormWords => formWordsOf(typeof words === "function" ? words(form) : words);

export const formWordsOf = (w: FormWords): ResolvedFormWords => ({
  readFailed: w.readFailed,
  readUnchanged: w.readUnchanged ?? FORM_SENTENCES.readUnchanged,
  saveFailed: w.saveFailed ?? FORM_SENTENCES.saveFailed,
  saveUnchanged: w.saveUnchanged ?? FORM_SENTENCES.saveUnchanged,
  savePartial: FORM_SENTENCES.savePartial,
  savedWithNotes: FORM_SENTENCES.savedWithNotes,
});

/** A failed read's banner body: the screen's own unchanged words only, never the read's error text (item 118). */
export const readFailedBody = (w: ResolvedFormWords): string => w.readUnchanged;

/**
 * A failed save's banner body: the reason, then that the saved setting is unchanged when nothing landed. A save that
 * landed in part never says the saved setting is unchanged: every form says the kit's "Your other changes were saved."
 * after the reason (item 184, q14), never doubled when the reason already ends with similar words.
 */
export const saveFailedBody = (failure: SaveFailure, w: ResolvedFormWords): string =>
  failure.partial ? partialSaveWords(failure.message) : `${sentence(failure.message)} ${w.saveUnchanged}`;

/**
 * Whether the page draws a form's save-failed banner. An immediate form whose field rows already say how their own
 * save failed (`<id>#failed`) draws none: the failure is said once, on the row it belongs to.
 */
export const pageSaysSaveError = (form: FormBinding<any>): boolean =>
  form.error() !== null && !(form.saves === "immediate" && (form.spec.settings as readonly string[]).some((id) => form.field(id as never).atOnce()?.state === "failed"));

/** What a page hands its own views: its forms, and whether it is reading them now (item 22). */
export interface ViewContext {
  forms: readonly FormBinding<any>[];
  /** True while any form is being read (not read yet and no read error): a view's own control waits then. */
  reading: () => boolean;
}
/** A screen's own part that saves nothing, drawn from the page's context. `() => JSX.Element` still fits; a
    choicesFrom view answers its DynamicChoice[] list (item 67). */
export type View = (ctx: ViewContext) => unknown;

export interface PageViewProps<S extends Screen> {
  page: Page<S>;
  /** The screen's forms, made by createForm from its FormSpecs. Every drawn setting is in one. */
  forms: readonly FormBinding<any>[];
  /** The banners' words: the screen's, or each form's own (PageWords); a page with several forms adds `readFailedPage`. */
  words: PageWords;
  /** The screen's live offer read (item 107): its failure state and retry drive each model row's "couldn't check" banner. */
  offer?: OfferRead;
  /**
   * A probe fact's answer now for a page-level condition (item 115: a section's or view's `when` naming a fact such as
   * voice.status): id -> value. A condition naming a setting on the page reads its form's draft instead. An absent
   * answer holds no condition.
   */
  probe?: (id: string) => unknown;
  /**
   * The screen's template values for page-row plain-data templates (item 24: RowCopy.outside / outsideHint), by
   * setting id: a function from the stored or drafted value to the `{…}` placeholder values (Memory supplies
   * `{ range: sizeLabel(...), tokens: uniichatTokens(...) }`). Called at render and re-evaluated as the value
   * changes; a placeholder key the function doesn't return throws naming the setting and placeholder. Functions in
   * props are allowed; wording stays data.
   */
  values?: Readonly<Record<string, (value: unknown) => Readonly<Record<string, string>>>>;
  /**
   * The live sync switch Frame's head reads (`SyncCategory` -> synced now), for a section's or group's derived where
   * tag (item 21). Absent, every store reads not synced. The tag is omitted when it is the head's own place.
   */
  syncing?: Syncing;
  /** The screen's own parts that save nothing, by the page's `view` name; each gets the page's context. */
  views?: Readonly<Record<string, View>>;
  /** The screen's bespoke editors, by the page's `editor` name (gate G3). */
  editors?: Readonly<Record<string, EditorDraw<any>>>;
  /**
   * Row drawers for the page rows the shared page doesn't draw itself (item 138): a screen whose page draws a `model`
   * row passes `{ model: MODEL_ROW_DRAWER }` (src/components/form/model-row.tsx), one whose page draws a `list` row
   * passes `{ list: LIST_ROW_DRAWER }` (src/components/form/list-row.tsx), imported in the screen's own module so the
   * row's code stays in that screen's chunk. A page drawing such a row with no matching drawer throws when PageView
   * builds the page ("PageView needs rowDrawers.model for <id>"), never a silent blank row.
   */
  rowDrawers?: { model?: RowDrawer; modelWorker?: RowDrawer; modelPick?: RowDrawer; list?: RowDrawer; select?: RowDrawer; choicesFrom?: RowDrawer; number?: RowDrawer; modelThinking?: ModelThinkingDrawer; fact?: FactDrawer; fold?: FoldDrawer; reset?: ResetDrawer; group?: GroupDrawer; button?: ButtonItemDrawer; needsWrite?: NeedsWriteDrawer };
  /**
   * Folds forced open by key (item 68): a folded section's id, or `<section id>/<index>` for a folded group. R1's
   * named states pass the folds their open state draws; a screen rarely needs it.
   */
  openFolds?: readonly string[];
  /** The screen's read-only facts, by declaration id, made by createFact (src/lib/settings-kit/facts.ts). */
  facts?: Readonly<Record<string, FactBinding>>;
  /** The screen's buttons, by declaration id, made by createAction (src/lib/settings-kit/actions.ts); a row-raised confirm's binding (item 142) may sit here too, so the visit's end and R1 see it. */
  actions?: Readonly<Record<string, PageAction>>;
}

/** The one form of `forms` that holds `id`, if any. */
const formOf = (forms: readonly FormBinding<any>[], id: string): FormBinding<any> | undefined => forms.find((f) => (f.spec.settings as readonly string[]).includes(id));

/** The field of `id` from the one form that holds it. */
export function fieldOf(forms: readonly FormBinding<any>[], id: SettingOnlyId): FieldBinding<unknown> {
  const form = formOf(forms, id);
  if (!form) throw new Error(`settings kit: ${id} is in no form`);
  return form.field(id);
}

/** A page item's drawer by key; a page drawing it without its drawer throws naming the prop and the item, never a silent blank. */
function drawerOf<K extends keyof NonNullable<PageViewProps<Screen>["rowDrawers"]>>(drawers: PageViewProps<Screen>["rowDrawers"], key: K, id: string): NonNullable<NonNullable<PageViewProps<Screen>["rowDrawers"]>[K]> {
  const drawer = drawers?.[key];
  if (!drawer) throw new Error(`PageView needs rowDrawers.${key} for ${id}`);
  return drawer as never;
}

/**
 * A setting's row, by its declared kind. A model or list row is drawn by the screen's own drawer (item 138), so the
 * row's code sits in that screen's chunk, never the shared page chunk; with no drawer PageView throws, naming the
 * prop and the setting, never drawing a silent blank row.
 */
function Row(props: {
  field: FieldBinding<unknown>;
  copy?: RowCopy<unknown>;
  offer?: OfferRead;
  drawers?: PageViewProps<Screen>["rowDrawers"];
  values?: (value: unknown) => Readonly<Record<string, string>>;
  page?: RowDrawerProps["page"];
}): JSX.Element {
  return followField(props, RowFor);
}
function RowFor(props: {
  field: FieldBinding<unknown>;
  copy?: RowCopy<unknown>;
  offer?: OfferRead;
  drawers?: PageViewProps<Screen>["rowDrawers"];
  values?: (value: unknown) => Readonly<Record<string, string>>;
  page?: RowDrawerProps["page"];
}): JSX.Element {
  const field = props.field;
  const d = field.decl;
  const id = d.id;
  const kind = d.kind;
  const copy = props.copy as { as?: string; unlimited?: unknown; after?: unknown; repairOnBlur?: unknown; choicesFrom?: unknown; picker?: string } | undefined;
  // The rows the screen draws itself: model rows (items 138/158/168: a model row routes by copy.picker to modelWorker
  // or modelPick, falling back to model; none of them throws naming rowDrawers.model), list rows (138), a number row
  // with ∞ Unlimited, an after view or repair on blur (items 70/71/66), and a choice drawn as a select or with options
  // from another setting's live value (items 24/142/147). Without the screen's drawer PageView throws naming the prop
  // and the setting, never drawing a silent blank row.
  const drawers = props.drawers;
  let drawer: RowDrawer | undefined;
  if (kind === "model") {
    const picker = copy?.picker;
    drawer = picker === "worker" ? (drawers?.modelWorker ?? drawers?.model) : picker === "pick" ? (drawers?.modelPick ?? drawers?.model) : drawers?.model;
    drawer ??= drawerOf(drawers, "model", id);
  } else if (kind === "list" || (kind === "number" && (copy?.unlimited || copy?.after || copy?.repairOnBlur))) {
    drawer = drawerOf(drawers, (kind === "number" ? "number" : "list") as "list", id) as RowDrawer;
  } else if (kind === "choice" && (copy?.as === "select" || copy?.choicesFrom || (d as { optionsFrom?: unknown }).optionsFrom !== undefined)) {
    drawer = drawerOf(drawers, copy?.choicesFrom ? "choicesFrom" : "select", id) as RowDrawer;
  }
  if (drawer !== undefined) {
    const Drawer = drawer as unknown as Component<RowDrawerProps>;
    return <Drawer field={field} copy={props.copy} offer={props.offer} values={props.values} page={props.page} />;
  }
  const p = props as never;
  switch (kind) {
    case "switch":
      return SwitchRow(p);
    case "choice":
      return ChoiceRow(p);
    case "number":
      return NumberRow(p);
    case "text":
      return TextRow(p);
    default:
      throw new Error(`settings kit: ${id} is a ${kind}: not a row`);
  }
}

/** The place words a section's head already says, so a group inside it never repeats them. */
function sectionWord(view: PageViewProps<any>, sectionId: string): string | undefined {
  const s = view.page.sections.find((x) => x.id === sectionId);
  return s?.title ? pageWhereTag(view, sectionWhere(s.items as readonly PageItem<Screen>[], pageSyncing(view), (id) => pageDecl(view, id)))?.word : undefined;
}

/**
 * Whether an item is a plain row (SettingsDialog.css, .form-list): every setting row but choice cards, a fact, and a
 * model with its thinking. Everything else (cards, groups, editors, views, buttons) is a block of its own.
 */
function isListed(item: PageItem<Screen>, view: PageViewProps<any>): boolean {
  if ("fact" in item || "modelThinking" in item) return true;
  if (!("row" in item)) return false;
  const decl = pageDecl(view, item.row) as { kind?: string } | undefined;
  return decl?.kind !== "choice" || (item.copy as { as?: string } | undefined)?.as === "select";
}

/** A section's, group's or fold's items: each run of plain rows in one bordered list, the rest as they are. */
function Items(props: { items: readonly PageItem<Screen>[]; view: PageViewProps<Screen>; sectionId: string; path: (index: number) => string }): JSX.Element {
  const runs: { list: boolean; items: { item: PageItem<Screen>; path: string }[] }[] = [];
  props.items.forEach((item, i) => {
    const list = isListed(item, props.view);
    const last = runs.at(-1);
    const entry = { item, path: props.path(i) };
    if (last && last.list && list) last.items.push(entry);
    else runs.push({ list, items: [entry] });
  });
  return (
    <For each={runs}>
      {(run) => {
        const drawn = <For each={run.items}>{(x) => <Item item={x.item} view={props.view} sectionId={props.sectionId} path={x.path} />}</For>;
        return run.list ? <div class="form-list">{drawn}</div> : drawn;
      }}
    </For>
  );
}

function Item<S extends Screen>(props: { item: PageItem<S>; view: PageViewProps<S>; sectionId: string; path: string }): JSX.Element {
  const item = props.item as PageItem<Screen>;
  const forms = props.view.forms;
  const addresses = "addresses" in item ? item.addresses : undefined;
  const addressed = (el: JSX.Element) => (addresses?.length ? <div data-address={addresses.join(" ")}>{el}</div> : el);
  if ("modelThinking" in item) {
    // Item 69: one picker over a model setting and its thinking sibling; the screen's own model-thinking drawer draws it.
    const mt = item.modelThinking as { model: SettingOnlyId; thinking: SettingOnlyId; copy?: ModelThinkingCopy };
    const Drawer = drawerOf(props.view.rowDrawers, "modelThinking", mt.model) as unknown as Component<ModelThinkingDrawerProps>;
    return addressed(<Drawer model={fieldOf(forms, mt.model)} thinking={fieldOf(forms, mt.thinking)} copy={mt.copy} />);
  }
  if ("row" in item)
    return addressed(
      <Row
        field={fieldOf(forms, item.row)}
        copy={item.copy as RowCopy<unknown> | undefined}
        offer={props.view.offer}
        drawers={props.view.rowDrawers}
        values={props.view.values?.[item.row]}
        page={props.view}
      />,
    );
  if ("fact" in item) {
    const fact = props.view.facts?.[item.fact];
    if (!fact) throw new Error(`settings kit: ${props.view.page.screen}'s page draws the fact ${item.fact}, which the screen doesn't bind`);
    // Item 151 trim: a page fact row is its own drawer module (FACT_ROW_DRAWER), so the shared page chunk carries none
    // of it; without the drawer PageView throws, never a silent blank row.
    const Drawer = drawerOf(props.view.rowDrawers, "fact", item.fact) as unknown as Component<{ fact: FactBinding; hint?: string }>;
    return addressed(<Drawer fact={fact} hint={item.hint} />);
  }
  if ("button" in item) {
    const action = props.view.actions?.[item.button];
    if (!action || !("press" in action)) throw new Error(`settings kit: ${props.view.page.screen}'s page draws the button ${item.button}, which the screen doesn't bind`);
    const Drawer = drawerOf(props.view.rowDrawers, "button", item.button) as unknown as Component<ButtonItemDrawerProps>;
    return addressed(<Drawer action={action as ButtonBinding} hint={item.hint} />);
  }
  if ("group" in item) {
    // Item 68 trim: a group (and its fold) is the screen's group drawer (GROUP_DRAWER); missing throws naming the prop.
    const Drawer = drawerOf(props.view.rowDrawers, "group", props.path) as unknown as Component<GroupDrawerProps>;
    const head = item.group as string | { switch: string };
    const switchId = typeof head === "object" ? head.switch : undefined;
    const where = pageWhereTag(
      props.view,
      groupWhere(switchId, item.items as readonly PageItem<Screen>[], pageSyncing(props.view), (id) => pageDecl(props.view, id)),
    );
    const reset = (item as { reset?: GroupReset<Screen> }).reset;
    return addressed(
      <Drawer
        view={props.view as FoldDrawerProps["view"]}
        group={head}
        end={reset && (() => resetButton(props.view as PageViewProps<Screen>, reset))}
        copy={(item as { copy?: RowCopy<unknown> }).copy}
        hint={item.hint}
        fold={(item as { fold?: FoldDrawerProps["fold"] }).fold}
        items={item.items as readonly unknown[]}
        sectionId={props.sectionId}
        path={props.path}
        where={where?.word === sectionWord(props.view, props.sectionId) ? undefined : where?.word}
        renderItems={(items, prefix) => <Items items={items as readonly PageItem<Screen>[]} view={props.view as PageViewProps<Screen>} sectionId={props.sectionId} path={(j) => `${prefix}.${j}`} />}
      />,
    );
  }
  if ("view" in item) {
    const when = item.when;
    // Read the reactive page props once here, outside the Show's child getter (which runs reactively): reading them in
    // the getter made a view of live screen state (Merge Queue's Proposed changes) re-run and remount on every change.
    const screen = props.view.page.screen;
    const views = props.view.views;
    // A view's own page condition (item 115): hidden (drawing nothing) while it fails.
    return addressed(
      <Show when={when === undefined || (pageSectionWorld(props.view).holds?.(when) ?? true)}>
        {viewOf(screen, views, item.view, forms, pageReading(forms)) as JSX.Element}
      </Show>,
    );
  }
  if ("editor" in item) {
    // An editor's settings may span several forms (item 98): each field is its form's, and each form saves on its own.
    return addressed(<Editor item={item} forms={forms} editors={props.view.editors ?? {}} offer={props.view.offer} />);
  }
  if ("reset" in item) {
    // Item 68 trim: a reset item's button is its own drawer module (RESET_ITEM_DRAWER); no drawer throws, never silent.
    const Drawer = drawerOf(props.view.rowDrawers, "reset", item.part ?? item.label) as unknown as Component<ResetDrawerProps>;
    return addressed(<Drawer alone screen={props.view.page.screen} label={item.label} part={item.part} fields={item.reset.map((id) => fieldOf(forms, id))} />);
  }
  throw new Error(`settings kit: ${props.view.page.screen}: item the kit can't draw (${Object.keys(item)[0]})`);
}

/**
 * The page's one "Not read yet." line (rule: once per page, never under each row), in the first section's head
 * beside its title. Its box is there in every state, empty once read, in a row the title already takes, so nothing
 * moves when the read lands. Every control names it (`readLineId`) as its description while its form reads.
 */
function ReadLine(props: { screen: Screen; loading: boolean }): JSX.Element {
  return (
    <span class="field-hint" role="status" id={readLineId(props.screen)} data-item={props.loading ? `frame:${props.screen}#loading` : undefined}>
      {props.loading ? "Not read yet." : ""}
    </span>
  );
}

/**
 * Whether a read-only fact's or a button's declaration is shown now: its `visibleWhen` holds over the form that holds
 * the setting it names, and that declaration is itself shown (transitive, item 11).
 */
function declarationShown(decl: { visibleWhen?: Condition }, forms: readonly FormBinding<any>[]): boolean {
  const c = decl.visibleWhen;
  if (!c) return true;
  const form = formOf(forms, c.setting);
  if (!form) return true;
  const field = form.field(c.setting as SettingOnlyId);
  return field.shown() && same(conditionValue(c, field.value()), c.equals);
}

/**
 * The world `sectionState` reads for this page as drawn (item 40b): each item shown by its own binding — a setting's
 * field (`shown()`), or a fact's or button's declaration — so a section whose every item is hidden draws nothing.
 * Availability is not read here: an unavailable section is still drawn, its own rows' reasons saying why.
 */
function pageSectionWorld(view: PageViewProps<any>): SectionWorld {
  /** What a condition names: a form's draft value, or the screen's probe answer for a fact. */
  const valueOf = (id: string): unknown => {
    const form = formOf(view.forms, id);
    return form ? form.field(id as SettingOnlyId).value() : view.probe?.(id);
  };
  return {
    holds: (when: PageCondition) => pageConditionHolds(when, valueOf(when.setting)),
    shown: (id) => {
      const form = formOf(view.forms, id);
      if (form) return form.field(id as SettingOnlyId).shown();
      const fact = view.facts?.[id];
      if (fact) return declarationShown(fact.decl, view.forms);
      const action = view.actions?.[id];
      if (action) return declarationShown("of" in action.decl ? action.decl.of : action.decl, view.forms);
      return true;
    },
    unavailable: () => null,
  };
}

/** The live sync switch PageView reads: the screen's, or every store not synced. */
const pageSyncing = (view: PageViewProps<any>): Syncing => view.syncing ?? (() => false);

/** A declaration the page draws, by id: a form's field, a bound fact or a bound action. */
function pageDecl(view: PageViewProps<any>, id: string): Decl | undefined {
  const f = formOf(view.forms, id);
  if (f) return f.field(id as SettingOnlyId).decl;
  const action = view.actions?.[id];
  return view.facts?.[id]?.decl ?? (action ? ("of" in action.decl ? action.decl.of : action.decl) : undefined);
}

/** The page's settings declarations, for the screen head's scope (screenScope counts settings only). */
const pageDecls = (view: PageViewProps<any>): Decl[] => view.forms.flatMap((f) => (f.spec.settings as readonly string[]).map((id) => f.field(id as SettingOnlyId).decl));

/** One of the screen's views by name (item 59's suffix, item 74's intro, a view item): throws when the screen doesn't draw it. */
export function viewOf(screen: Screen, views: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => unknown>> | undefined, name: string, forms: readonly FormBinding<any>[], reading: () => boolean): unknown {
  const draw = views ? views[name] : undefined;
  if (!draw) throw new Error(`settings kit: ${screen}'s page names the view ${name}, which the screen doesn't draw`);
  return draw({ forms, reading });
}

/** A derived where tag as PageView draws it (item 21): omitted when it is the screen head's own place. */
function pageWhereTag(view: PageViewProps<any>, word: WhereWord | undefined): WhereWord | undefined {
  return visibleWhere(word, pageHeadWhere(view.page.screen, pageSyncing(view), pageDecls(view)));
}

/** A heading's own reset (a section's or a group's), by the screen's reset drawer; missing throws naming the prop. */
function resetButton(view: PageViewProps<Screen>, r: GroupReset<Screen>): JSX.Element {
  const Drawer = drawerOf(view.rowDrawers, "reset", r.part ?? r.label) as unknown as Component<ResetDrawerProps>;
  return <Drawer screen={view.page.screen} label={r.label} part={r.part} fields={r.settings.map((id) => fieldOf(view.forms, id))} />;
}

function SectionView<S extends Screen>(props: { section: Section<S>; view: PageViewProps<S>; line?: () => boolean }): JSX.Element {
  const s = props.section;
  const screen = props.view.page.screen;
  const view = props.view as PageViewProps<Screen>;
  // A section whose every declared item is hidden now (its items' visibleWhen; sectionState) draws nothing at all:
  // no heading, no body — each route's section shows only on its own route. A hidden row draws no because words.
  const hidden = () => sectionState(s, pageSectionWorld(props.view)).hidden !== undefined;
  // A section's derived where tag (item 21): the place its declared items agree on, never typed on the page.
  const where = () => pageWhereTag(props.view, sectionWhere(s.items as readonly PageItem<Screen>[], pageSyncing(props.view), (id) => pageDecl(props.view, id)));
  // A live suffix (item 59) is one of the screen's views, drawn inside the same heading after its title; never
  // drawn without a title, and a name the screen doesn't supply throws as any named view does.
  const suffix = (): JSX.Element | null => (s.suffix === undefined ? null : (viewOf(screen, props.view.views, s.suffix, props.view.forms, pageReading(props.view.forms)) as JSX.Element));
  // What adds to the section's list, at its head's end (Section.end): one of the screen's views.
  const headEnd = (): JSX.Element | null => (s.end === undefined ? null : (viewOf(screen, props.view.views, s.end, props.view.forms, pageReading(props.view.forms)) as JSX.Element));
  // Item 75: the section's head reset (Section.reset), drawn in the section's head by the screen's reset drawer.
  const headReset = (): JSX.Element | null => {
    return s.reset ? resetButton(view, s.reset as GroupReset<Screen>) : null;
  };
  // Item 68: a folded section is the screen's fold drawer (FOLD_DRAWER; a fold without it throws naming the prop).
  if (s.fold) {
    const Drawer = drawerOf(props.view.rowDrawers, "fold", s.id) as unknown as Component<FoldDrawerProps>;
    return (
      <Show when={!hidden()}>
        <Drawer
          view={view as FoldDrawerProps["view"]}
          id={s.id}
          sectionId={s.id}
          kind="section"
          fold={s.fold}
          section={s as Section<any>}
          where={where()?.word}
          head={
            props.line || s.reset
              ? () => (
                  <>
                    {props.line ? <ReadLine screen={screen} loading={props.line()} /> : null}
                    {headReset()}
                  </>
                )
              : undefined
          }
          renderItems={(items, prefix) => <Items items={items as readonly PageItem<Screen>[]} view={view} sectionId={s.id} path={(i) => `${prefix}/${i}`} />}
          prefix={s.id}
        />
      </Show>
    );
  }
  // The rows this title is the heading of, that changed: said on its line (HeadedChangedMark).
  const [headChanged, setHeadChanged] = createSignal<readonly string[]>([]);
  const markHead = (id: string, on: boolean): void => void setHeadChanged((ids) => (ids.includes(id) === on ? ids : on ? [...ids, id] : ids.filter((x) => x !== id)));
  const title = (t: string) => (
    <h3 class="form-title" id={`settings-${screen}-${s.id}-title`} data-item={`frame:${screen}#section-${s.id}`} tabindex="-1">
      {t}
      {s.suffix !== undefined ? suffix() : null}
    </h3>
  );
  return (
    <Show when={!hidden()}>
      <section class="form-section" data-section={s.id} id={`settings-${screen}-${s.id}`} aria-labelledby={s.title ? `settings-${screen}-${s.id}-title` : undefined}>
        <Show when={s.title || props.line || s.reset || s.end}>
          <div class="form-head">
            <div class="cluster">
              {s.title ? title(s.title) : null}
              {s.help === undefined ? null : (viewOf(screen, props.view.views, s.help, props.view.forms, pageReading(props.view.forms)) as JSX.Element)}
              <Show when={headChanged().length > 0}>
                <ChangedChip />
              </Show>
              <Show when={props.line}>{(line) => <ReadLine screen={screen} loading={line()()} />}</Show>
            </div>
            <div class="form-head-end">
              <span class="settings-scope" data-when="">
                {where()?.word}
              </span>
              {headEnd()}
              {headReset()}
            </div>
          </div>
        </Show>
        <Show when={s.hint}>{(h) => <p class="field-hint">{h()}</p>}</Show>
        <div class="form-body">
          <SectionTitleScope title={s.title} changed={markHead}>
            <Items items={s.items as readonly PageItem<Screen>[]} view={view} sectionId={s.id} path={(i) => `${s.id}/${i}`} />
          </SectionTitleScope>
        </div>
      </section>
    </Show>
  );
}

/**
 * A page visit ends (leaving the screen or closing Settings): every form's save error and failed at-once states, and
 * every action's error, are cleared; drafts, Changed marks and declarations stay (item 92). Kit-internal: PageView
 * calls it on mount and on cleanup; tests call it to end a visit.
 */
export function endVisit(forms: readonly FormBinding<any>[], actions: readonly PageAction[] = []): void {
  for (const f of forms) clearFormSaveError(f);
  clearActionErrors(actions);
  clearActionConfirms(actions);
}

/** Try Again on a read that failed: reads the form again (what its button runs). */
export const tryAgain = (form: Pick<FormBinding<any>, "load">) => (): void => void form.load();

/** Try Again on the page's failed read: reads every form whose read failed, again (one button for the page). */
export const tryAgainFailed = (forms: readonly FormBinding<any>[]) => (): void => {
  for (const f of forms) if (f.loadError() !== null) void f.load();
};

/**
 * The page's one failed read, at the top of the page, in the screen's own words only (never the server's error text,
 * item 118), with one Try Again that reads every failed form again (item 85: one banner for the page, never one per
 * form).
 */
function ReadFailed(props: { forms: readonly FormBinding<any>[]; words: PageWords; screen: Screen }): JSX.Element {
  const failed = () => props.forms.filter((f) => f.loadError() !== null);
  return (
    <Show when={failed().length > 0}>
      <div data-item={`frame:${props.screen}#load-error`}>
        <Banner
          tone="error"
          title={readFailedTitle(props.words, failed())}
          body={readFailedBodies(props.words, failed())}
          action={
            <button type="button" class="button button-sm" onClick={tryAgainFailed(props.forms)}>
              Try Again
            </button>
          }
        />
      </div>
    </Show>
  );
}

/**
 * Whether a drawn row of this page says a failed save's reason itself: the failure names a setting (`SaveFailure.setting`)
 * and that setting's page row is drawn (shown) with the row's own `refused` words. The page's banner then keeps its
 * title alone; one no drawn row says stays in the banner with its reason and the unchanged sentence.
 */
export function rowSaysRefusal<S extends Screen>(page: Page<S>, forms: readonly FormBinding<any>[], failure: SaveFailure): boolean {
  const id = failure.setting;
  if (id === undefined) return false;
  const items = <T extends PageItem<S>>(list: readonly T[]): T[] => list.flatMap((it) => ("group" in it ? [it, ...items((it as unknown as { items: readonly T[] }).items)] : [it]));
  const item = items(page.sections.flatMap((s) => s.items)).find((it) => "row" in it && it.row === id);
  if (!item || !("row" in item)) return false;
  if (!(item.copy as { refused?: string } | undefined)?.refused) return false;
  const form = formOf(forms, id);
  return form ? form.field(id as never).shown() : false;
}

/**
 * A form's failed save, and what a landed save's server said, after the sections. A save that landed in part never
 * says the saved setting is unchanged (as Experimental's banner already says it). A refusal a drawn row says itself
 * (`rowSaysRefusal`) keeps the banner's title alone.
 */
function SaveLines(props: { form: FormBinding<any>; words: ResolvedFormWords; screen: Screen; page: Page<any>; forms: readonly FormBinding<any>[] }): JSX.Element {
  return (
    <>
      <Show when={pageSaysSaveError(props.form) && props.form.error()}>
        {(err) => (
          <div data-item={`frame:${props.screen}#save-error`}>
            <Banner
              tone="error"
              title={props.words.saveFailed}
              body={rowSaysRefusal(props.page, props.forms, err()) ? undefined : saveFailedBody(err(), props.words)}
            />
          </div>
        )}
      </Show>
      <Show when={props.form.said()?.length ? props.form.said() : null}>
        {(notes) => (
          <div data-item={`frame:${props.screen}#save-notes`}>
            <Banner
              tone="warn"
              title={props.words.savedWithNotes}
              body={
                // One line per note.
                <For each={notes()}>
                  {(note, i) => (
                    <>
                      <Show when={i() > 0}>
                        <br />
                      </Show>
                      {note}
                    </>
                  )}
                </For>
              }
            />
          </div>
        )}
      </Show>
    </>
  );
}

/** Whether the page is reading its forms now: a form not read yet and with no read error. */
const pageReading = (forms: readonly FormBinding<any>[]) => () => forms.some((f) => !f.loaded() && f.loadError() === null);

/**
 * Draws a screen's page. `F` keeps the forms' tuple type, so a page with more than one form must name
 * `readFailedPage` in its words (`PageViewWords`): the one failed-read banner's title.
 */
export function PageView<S extends Screen, const F extends readonly FormBinding<any>[]>(
  props: Omit<PageViewProps<S>, "forms" | "words"> & { forms: F; words: PageViewWords<F> },
): JSX.Element {
  const view = props as unknown as PageViewProps<S>;
  const screen = view.page.screen;
  const loading = pageReading(view.forms);
  // Item 74: the intro line is the page's `intro`, or the text of the view its `introView` names (a line that follows
  // the screen's live data); a name the screen doesn't draw throws as any named view does.
  const introText = (): unknown => (view.page.introView === undefined ? view.page.intro : viewOf(screen, view.views, view.page.introView, view.forms, loading));
  // Item 132: the page's one "Not read yet." line goes to the first section that isn't hidden by its condition (a
  // hidden first section must not take the line with it). An untitled one right above a titled one hands it on: the
  // line stands beside a title where there is one to stand beside.
  const firstShown = (): number => {
    const world = pageSectionWorld(view);
    const shown = (from: number) => view.page.sections.findIndex((s, i) => i >= from && sectionState(s, world).hidden === undefined);
    const titled = (i: number) => (view.page.sections[i] as { title?: string } | undefined)?.title !== undefined;
    const first = shown(0);
    const next = shown(first + 1);
    return first >= 0 && !titled(first) && titled(next) ? next : first;
  };
  // One rule inside the kit (item 92): a visit ends with no stale save error or warning derived from one;
  // the forms keep their drafts and Changed marks. Screens call nothing; the page wires it on mount and on leave.
  // Client visits only (item 111): a server render's deferred cleanup (cleanNode) runs during the next render (R1's
  // named states) and would clear the next state's action error before its HTML is built.
  // A form's save error is cleared only when a visit ends, never as one starts: a Save Changes from another screen
  // whose form here failed brings the dialog to this screen, which must still show that failure (save-bar).
  if (!isServer) {
    const pageActions = () => Object.values(view.actions ?? {});
    onMount(() => endVisit([], pageActions()));
    onCleanup(() => endVisit(view.forms, pageActions()));
  }
  /** Item 50(b): the screen's drawer draws a form's needs-write banner; required only while some form says it needs one. */
  const needsWriteBanners = (): JSX.Element => {
    if (!view.forms.some((f) => f.needsWrite() !== null)) return null;
    const Drawer = drawerOf(view.rowDrawers, "needsWrite", "page") as unknown as Component<NeedsWriteDrawerProps>;
    return <Drawer screen={screen} forms={view.forms} />;
  };
  return (
    <div class="settings-page" data-item={`frame:${screen}#form`} aria-busy={loading() ? "true" : undefined}>
      <Show when={view.page.introView !== undefined || view.page.intro}>
        <p class="settings-intro" data-item={`frame:${screen}#intro`}>
          {introText() as JSX.Element}
        </p>
      </Show>
      <ReadFailed forms={view.forms} words={view.words} screen={screen} />
      {/* Item 50(b): a form whose read says it needs a write shows the screen's drawer banner above the sections. */}
      {needsWriteBanners()}
      {/* The page's one "Not read yet." line sits in the first shown section's head (ReadLine). */}
      <ReadingScope screen={screen} reading={loading} failed={() => view.forms.some((f) => f.loadError() !== null)}>
        <For each={view.page.sections}>{(s, i) => <SectionView section={s} view={view} line={i() === firstShown() ? loading : undefined} />}</For>
      </ReadingScope>
      <For each={view.forms}>{(form) => <SaveLines form={form} words={formWordsFor(view.words, form)} screen={screen} page={view.page} forms={view.forms} />}</For>
    </div>
  );
}
