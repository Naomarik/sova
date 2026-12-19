/**
 * The page list's own types: one screen's file and one section inside it. Pure and DOM-free; the page
 * list is the UI's own (design J's groups and order), never declared in shared/settings.
 */
import type { Screen } from "../../../../shared/settings/declare";
import type { PageGroupId } from "./groups";

/** One section of a screen, in J's sections for it; written from the screen's brief (empty until then). */
export interface PageSection {
  /** The section's address part: `#/settings/<screen>/<id>`. */
  readonly id: string;
  /** Its heading on the screen. */
  readonly title: string;
  /** The declaration ids it shows (settings, buttons, facts), in order. */
  readonly items: readonly string[];
  /** The whole section isn't shown now, and why. */
  readonly hidden?: { readonly because: string };
  /** The whole section can't be had on this computer now, and why. */
  readonly unavailable?: { readonly because: string };
}

/** What a screen's own file (`pages/<screen>.ts`) declares: its id, old screen names, its sections. */
export interface PageDef {
  readonly id: Screen;
  /** Old screen names search finds the screen by ("Organizations"). */
  readonly aliases?: readonly string[];
  /** In order; empty until the screen's brief fills it. */
  readonly sections: readonly PageSection[];
}

/** A screen's page as the rail and search read it: its own file, its name from the one name table, its group. */
export interface SettingsPage extends PageDef {
  /** SETTINGS_TAB_LABEL[id], never a second copy. */
  readonly title: string;
  readonly group: PageGroupId;
}
