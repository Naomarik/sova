/**
 * The page list's own types: one screen's file. Pure and DOM-free; the page list is the UI's own (design
 * J's groups and order), never declared in shared/settings. Sections are not Frame's: they belong to the
 * screen pages (src/lib/settings-pages/, Kit's), injected where a caller needs them.
 */
import type { Screen } from "../../../../shared/settings/declare";
import type { PageGroupId } from "./groups";

/** What a screen's own file (`pages/<screen>.ts`) declares: its id and the old screen names search finds it by. */
export interface PageDef {
  readonly id: Screen;
  /** Old screen names search finds the screen by ("Organizations"). */
  readonly aliases?: readonly string[];
}

/** A screen's page as the rail and search read it: its own file, its name from the one name table, its group. */
export interface SettingsPage extends PageDef {
  /** SETTINGS_TAB_LABEL[id] from shared/settings-screen-names.ts, never a second copy. */
  readonly title: string;
  readonly group: PageGroupId;
}
