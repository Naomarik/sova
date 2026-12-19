/**
 * Settings kit contract (a): the page and its sections. Types only: no runtime code, no DOM, no Solid.
 *
 * Each screen has one page file, `src/lib/settings-pages/<screen>.ts`, gathered by that folder's index, which the
 * screen list (shared/settings/declare.ts SCREENS) holds complete. A page says only what the declarations don't:
 * its sections, their order, the words a row adds (a hint, the options' words), and which bespoke editors and
 * views it has. Every label, rule, choice, default, store and save kind is the declaration's. A page names only
 * its own screen's declarations (the types hold it), so a row can't be drawn from anywhere else.
 *
 * Rendered, every element a page item draws carries its parity target (shared/settings/parity.json `to`), as
 * `data-item="<id>"` or `data-item="<id>#<part>"`, and the frame's parts carry `data-item="frame:<screen>#<part>"`.
 * Rule R1's check finds each parity item of the screen by that mark in the string render.
 */
import type { SETTINGS, SettingId } from "../settings/index";
import type { Screen } from "../settings/declare";
import type { SettingIdsOf, ValueOf } from "./read-point";
import type { IsChoice, RowCopy } from "./field";

type Decls = typeof SETTINGS;
type OwnIds<S extends Screen> = Extract<SettingId, `${S}.${string}`>;
type IdsOfKind<S extends Screen, K extends "action" | "fact"> = { [I in OwnIds<S>]: Decls[I] extends { readonly kind: K } ? I : never }[OwnIds<S>];

/** A setting's row; its control is chosen by the declaration's kind. A choice's row must give its options' words. */
export type RowItem<S extends Screen> = {
  [I in SettingIdsOf<S>]: IsChoice<ValueOf<I>> extends true ? { row: I; copy: RowCopy<ValueOf<I>> } : { row: I; copy?: RowCopy<ValueOf<I>> };
}[SettingIdsOf<S>];

/** A page item, in the order it is drawn. */
export type PageItem<S extends Screen> =
  | RowItem<S>
  /** A declared read-only fact. */
  | { fact: IdsOfKind<S, "fact">; hint?: string }
  /** A declared button. */
  | { button: IdsOfKind<S, "action">; hint?: string }
  /** A bespoke editor (gate G3), drawn by the screen's own component over these settings' field bindings. */
  | { editor: string; settings: readonly SettingIdsOf<S>[] }
  /** Rows under one legend, with a line saying what they share ("Added to a plan"). */
  | { group: string; hint?: string; items: readonly PageItem<S>[] }
  /** Stages these settings' defaults; Save Changes writes them, as any edit. */
  | { reset: readonly SettingIdsOf<S>[]; label: string; part?: string }
  /**
   * A part of the screen's own that changes nothing (a sample, a list of what elsewhere overrides these, with
   * links), drawn by the screen's component under the parity parts it names (`frame:<screen>#<part>` or `<id>#<part>`).
   */
  | { view: string; parts: readonly string[] };

/**
 * A section of a page. `id` is its address within the screen (a way in may open at it); `title` is drawn as the
 * section's heading, none for a screen's opening section. Where its values are kept and when they apply are drawn
 * from its rows' declarations, never written here.
 */
export interface Section<S extends Screen> {
  id: string;
  title?: string;
  hint?: string;
  items: readonly PageItem<S>[];
}

/** A screen's page. `intro`: the line under its title (`frame:<screen>#intro`). */
export interface Page<S extends Screen> {
  screen: S;
  intro?: string;
  sections: readonly Section<S>[];
}

/** Every screen's page, by screen: the folder's index is checked against this. */
export type Pages = { readonly [S in Screen]: Page<S> };
