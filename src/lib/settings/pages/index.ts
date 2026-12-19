/**
 * Settings' page list: the 22 screens (one file each, `pages/<screen>.ts`) gathered in design J's five
 * groups and order, each named by the one name table (`shared/settings-screen-names.ts`). Pure and DOM-
 * and Solid-free: the dialog's rail, the search index and the ways in read this list.
 */
import type { Screen } from "../../../../shared/settings/declare";
import { SETTINGS_TAB_LABEL } from "../../../../shared/settings-screen-names";
import { accounts } from "./accounts";
import { alignment } from "./alignment";
import { decisions } from "./decisions";
import { experimental } from "./experimental";
import { extensions } from "./extensions";
import { general } from "./general";
import { keyboard } from "./keyboard";
import { mcpServers } from "./mcp-servers";
import { memory } from "./memory";
import { mergeQueue } from "./merge-queue";
import { mesh } from "./mesh";
import { models } from "./models";
import { notifications } from "./notifications";
import { organizations } from "./organizations";
import { outreach } from "./outreach";
import { overseer } from "./overseer";
import { profiles } from "./profiles";
import { publicLinks } from "./public-links";
import { search } from "./search";
import { summaries } from "./summaries";
import { themes } from "./themes";
import { voice } from "./voice";
import { PAGE_GROUPS, type PageGroupId } from "./groups";
import type { PageDef, SettingsPage } from "./page";

export { PAGE_GROUPS, type PageGroup, type PageGroupId } from "./groups";
export type { PageDef, SettingsPage } from "./page";

/** Each screen's own file, keyed by the screen id: the type makes a missing screen a compile error. */
const DEFS = {
  general,
  themes,
  keyboard,
  notifications,
  voice,
  accounts,
  models,
  profiles,
  alignment,
  overseer,
  decisions,
  summaries,
  memory,
  extensions,
  "mcp-servers": mcpServers,
  search,
  experimental,
  "merge-queue": mergeQueue,
  organizations,
  mesh,
  "public-links": publicLinks,
  outreach,
} satisfies Record<Screen, PageDef>;

/** The 22 screens in rail order: J's groups, then each group's screens in order. */
export const PAGES: readonly SettingsPage[] = PAGE_GROUPS.flatMap((g) =>
  g.screens.map((id) => {
    const def = (DEFS as Record<Screen, PageDef>)[id];
    return { ...def, title: SETTINGS_TAB_LABEL[id], group: g.id };
  }),
);

/** Every screen by id. */
export const PAGES_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p])) as Record<Screen, SettingsPage>;

export const pageOf = (id: Screen): SettingsPage | undefined => PAGES_BY_ID[id];

/** One group's screens, in order. */
export const pagesInGroup = (id: PageGroupId): readonly SettingsPage[] => PAGES.filter((p) => p.group === id);
