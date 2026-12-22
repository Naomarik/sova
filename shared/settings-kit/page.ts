/**
 * Settings kit contract (a): the page and its sections. Types, and one list of kinds: no DOM, no Solid.
 *
 * Each screen has one page file, `src/lib/settings-pages/<screen>.ts`, gathered by that folder's index, which the
 * screen list (shared/settings/declare.ts SCREENS) holds complete. A page says only what the declarations don't:
 * its sections, their order, the words a row adds (a hint, the options' words), and which bespoke editors and
 * views it has. Every label, rule, choice, default, store and save kind is the declaration's. A page names only
 * its own screen's declarations (the types hold it), so a row can't be drawn from anywhere else.
 *
 * Rendered, every element a page item draws carries its parity target (shared/settings/parity/<screen>.json `to`), as
 * `data-item="<id>"` or `data-item="<id>#<part>"`, and the frame's parts carry `data-item="frame:<screen>#<part>"`.
 * Rule R1's check finds each parity item of the screen by that mark in the string render.
 *
 * These pages are the one source of a screen's sections: the frame's address resolver, its search and the screen
 * itself read them here, and nothing keeps a second list. Whether a section is hidden or unavailable, and why, is
 * not written in it: it is derived at run time from its items' declarations (`visibleWhen`, `enabledWhen`) and a
 * section's or view's own page condition (`when`, item 115) by src/lib/settings-kit/section.ts `sectionState`.
 *
 * What the types can't hold (a declaration's kind isn't in its type), rule tests over every page do
 * (src/lib/settings-pages.test.ts): a row's declared kind is one `ROW_KINDS` names, and a model row names its
 * picker; a choice row's words name exactly the declared choices; a setting is placed once on its page; section ids
 * and addresses are unique per screen; and every address a way in opens today is on its screen's page.
 */
import type { SETTINGS, SettingId } from "../settings/index";
import type { Screen } from "../settings/declare";
import type { SettingIdsOf, ValueOf } from "./read-point";
import type { EditorCopy, IsChoice, ModelThinkingCopy, RowCopy } from "./field";

type Decls = typeof SETTINGS;
type OwnIds<S extends Screen> = Extract<SettingId, `${S}.${string}`>;
type IdsOfKind<S extends Screen, K extends "action" | "fact"> = { [I in OwnIds<S>]: Decls[I] extends { readonly kind: K } ? I : never }[OwnIds<S>];

/**
 * The declared kinds the kit draws as a row: switch, choice, number, text (gate G1); list and model (G2). A
 * `composite` is never a row: a bespoke editor draws it (an `editor` item).
 */
export const ROW_KINDS = ["switch", "choice", "number", "text", "list", "model"] as const;

/**
 * A parity target inside the screen: a frame part (`frame:<screen>#<part>`) or a part of one of its declarations
 * (`<id>#<part>`). A view's parts are these only; a declared action's bare id is a reset's part (change 5,
 * `ResetPartOf`).
 */
export type PartOf<S extends Screen> = `frame:${S}#${string}` | `${OwnIds<S>}#${string}`;
/** A reset's part: as `PartOf`, or one of the screen's declared actions by its own id (Alignment's reset). */
export type ResetPartOf<S extends Screen> = PartOf<S> | IdsOfKind<S, "action">;

/**
 * Addresses a way in may open at, inside an item: a link, a search hit or an opener brings that item, or the part of
 * an editor that answers it, into view ("spec": Profiles' editor, at the Spec writer's row). Unique per screen, with
 * the section ids.
 */
interface Addressed {
  addresses?: readonly string[];
}

/**
 * A setting's row; its control is chosen by the declaration's kind. A choice's row must give its options' words.
 * `facts` (item 172): the declared read-only facts whose marks the row's `copy.after` slot draws (Overseer's
 * "Now: <running> running." under its number row), each counted for the section the row is placed in; R1 checks each
 * declared fact's mark is drawn inside the row, and that no other fact's mark is.
 */
export type RowItem<S extends Screen> = {
  [I in SettingIdsOf<S>]: (IsChoice<ValueOf<I>> extends true ? { row: I; copy: RowCopy<ValueOf<I>> } : { row: I; copy?: RowCopy<ValueOf<I>> }) & Addressed;
}[SettingIdsOf<S>] & { facts?: readonly IdsOfKind<S, "fact">[] };

/** A Reset to Defaults button that belongs to a heading: it stages these settings' defaults, as a reset item does. */
export interface GroupReset<S extends Screen> {
  settings: readonly SettingIdsOf<S>[];
  label: string;
  part?: ResetPartOf<S>;
}

/** A page item, in the order it is drawn. */
export type PageItem<S extends Screen> =
  | RowItem<S>
  /**
   * One picker over a model setting and its thinking sibling (item 69, change 66; Overseer's Model and Thinking,
   * OVR-016/017): the model select lists the runnable models (models that can run the Overseer) grouped by provider,
   * `pi's default` first, a stored model the list doesn't hold as "(not available)"; the thinking select offers
   * "Model default" plus the levels the chosen model takes, off when the model takes one level or none, and changing
   * the model clears a level the new model doesn't take. Plain data copy (hint, first-option words). Drawn by the
   * screen's model-thinking drawer (`rowDrawers.modelThinking`, MODEL_THINKING_DRAWER from
   * src/components/form/model-thinking.tsx); missing throws `PageView needs rowDrawers.modelThinking for <id>`.
   * Both name the screen's own declared settings (the rule test holds the model one is a model setting and its thinking
   * sibling a choice or text; types hold they are the screen's). `thinking`'s default is the picker's first option.
   */
  | ({ modelThinking: { model: SettingIdsOf<S>; thinking: SettingIdsOf<S>; copy?: ModelThinkingCopy } } & Addressed)
  /** A declared read-only fact. */
  | { fact: IdsOfKind<S, "fact">; hint?: string }
  /** A declared button. */
  | { button: IdsOfKind<S, "action">; hint?: string }
  /**
   * A bespoke editor (gate G3), drawn by the screen's own component over these settings' field bindings
   * (field.ts `EditorProps`), with the page's words for it by part. `actions`: the declared buttons whose marks
   * the editor draws inside it, and `facts`: the declared read-only facts whose marks it draws (each counted for its
   * section, and R1 checks each declared action's or fact's mark is drawn inside the editor, and that no other
   * action's or fact's mark is).
   */
  | ({ editor: string; settings: readonly SettingIdsOf<S>[]; copy?: EditorCopy; actions?: readonly IdsOfKind<S, "action">[]; facts?: readonly IdsOfKind<S, "fact">[] } & Addressed)
  /**
   * Rows under one legend, with a line saying what they share; `fold` folds the group under a summary disclosure (item
   * 68). `reset`: the group's own Reset to Defaults, at the end of its legend's line, as `Section.reset` is in a
   * section's head; a folded group takes none.
   */
  | ({ group: string; hint?: string; fold?: FoldSpec<S>; reset?: GroupReset<S>; items: readonly PageItem<S>[] } & Addressed)
  /**
   * A group whose legend is the switch's own row (item 21; Experimental's three Features parts): the switch's label
   * and control in the legend, marked `<id>`, with `copy` for its words (hint, notes, title). The items under it are
   * the group's body; the switch is never also a row inside the group. `hint` is the group's shared line under the
   * legend.
   */
  | ({ group: { switch: SettingIdsOf<S> }; copy?: RowCopy<ValueOf<SettingIdsOf<S>>>; hint?: string; items: readonly PageItem<S>[] } & Addressed)
  /** Stages these settings' defaults; Save Changes writes them, as any edit. */
  | { reset: readonly SettingIdsOf<S>[]; label: string; part?: ResetPartOf<S> }
  /**
   * A part of the screen's own that changes nothing (a sample, a list of what elsewhere overrides these, with
   * links), drawn by the screen's component under the parity parts it names. `facts`: the declared read-only facts
   * whose marks the view draws, and `actions`: the declared buttons whose marks it draws (each counted for its
   * section, and R1 checks each is drawn inside the view's parts, and that no other fact's or action's mark is,
   * unless the view's parts already name it).
   */
  | ({ view: string; parts: readonly PartOf<S>[]; facts?: readonly IdsOfKind<S, "fact">[]; actions?: readonly IdsOfKind<S, "action">[]; when?: PageCondition } & Addressed);

/**
 * A page-level visibility condition (item 115), on a section or a view item: shown while the value of the declaration
 * it names matches. `setting` names a setting of the screen (its draft value) or a probe fact (the screen's answer,
 * through PageView's `probe`). Plain data: `equals` one value, or `in` a list of values, never both. `variant`
 * compares a composite's variant (`variantOf` in declare.ts: `{ via: {…} }` is "via"), as a declaration's
 * visibleWhen does. A failing condition hides the section or the view; no because words are drawn.
 */
export interface PageCondition {
  setting: string;
  equals?: unknown;
  in?: readonly unknown[];
  variant?: true;
}

/**
 * A folded disclosure on a section or a group page item (item 68): closed by default, its body opened by its summary
 * button. Plain data; drawn by the screen's fold drawer (FOLD_DRAWER from src/components/form/fold.tsx, passed as
 * PageView's rowDrawers.fold; a fold without it throws naming the prop).
 */
export interface FoldSpec<S extends Screen = Screen> {
  /** The summary line beside the toggle (plain words). */
  summary: string;
  /** Starts open when nothing else says; left out, closed (a blocking problem inside opens it on its own). */
  open?: boolean;
  /** A view (name in PageView views) drawn inside the summary after its words: a live dot and word or count. */
  status?: string;
  /**
   * An exclusive fold group (Accounts' provider parts): this member is open while the choice setting `field` holds
   * `value`; opening it picks `value` through the field's binding (the form saves as that setting does), and another
   * member sharing the field closes it, so one is open at a time. A body mounts when first opened and stays mounted
   * (hidden) while the screen is open, never unmounted by closing or another opening. `open` is not used with it.
   */
  exclusive?: { field: SettingIdsOf<S>; value: string };
}

/**
 * A section of a page. `id` is its address within the screen (a way in may open at it); `title` is drawn as the
 * section's heading, none for a screen's opening section. Where its values are kept and when they apply are drawn
 * from its rows' declarations, never written here.
 */
export interface Section<S extends Screen> {
  id: string;
  title?: string;
  /**
   * A live suffix drawn after the title inside the same heading (" · 4"): the name of one of the screen's views
   * (PageViewProps.views), which returns what follows the title and follows the screen's live data. The heading keeps
   * its id (`settings-<screen>-<id>-title`) and its mark `frame:<screen>#section-<id>`; the suffix is no item and has
   * no mark or parts of its own. Not drawn without a title.
   */
  suffix?: string;
  /** Help about the section (Memory's "?"), straight after its title but outside the heading: one of the screen's views. */
  help?: string;
  /**
   * What the section's list is added to with, at the far end of its head (Add Server, Add Extension): the name of one
   * of the screen's views (PageViewProps.views), drawn after the place words. It is no item: its marks and actions are
   * named by the item that holds the form it opens.
   */
  end?: string;
  hint?: string;
  /** Shown only while this condition holds (item 115): a page-level condition over the draft or a probe fact. */
  when?: PageCondition;
  /** Folded under its summary disclosure (item 68): the section's heading is its summary and its items its body. */
  fold?: FoldSpec<S>;
  /**
   * A Reset to Defaults button drawn in the section's head beside its title, in place of a reset item at the end (item
   * 75, change 59): stages these settings' defaults through the same field bindings as a reset item (Save writes
   * them), off while every setting named already holds its default or a save runs. Plain data; drawn by the screen's
   * reset drawer (rowDrawers.reset, RESET_ITEM_DRAWER from src/components/form/reset-button.tsx) in the section's
   * head, with the part's parity mark; without the drawer PageView throws naming the prop.
   */
  reset?: GroupReset<S>;
  items: readonly PageItem<S>[];
}

/**
 * A screen's page. `intro`: the line under its title (`frame:<screen>#intro`); `introView` (item 74, change 61) names
 * one of the screen's views whose drawn text is that line instead (a line that follows the screen's live data). One of
 * the two, never both (rule test).
 */
export interface Page<S extends Screen> {
  screen: S;
  intro?: string;
  introView?: string;
  sections: readonly Section<S>[];
}

/** Every screen's page, by screen: the folder's index is checked against this. */
export type Pages = { readonly [S in Screen]: Page<S> };
