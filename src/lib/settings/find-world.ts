/**
 * What Settings knows now of which declarations are shown and available, for the find box and a section link: the
 * declarations' own conditions (`visibleWhen` on another setting's value, `available` on a fact of this computer)
 * read against the facts the server answered. A condition whose fact isn't known reads as not holding, so a
 * declaration it guards is left out rather than offered where it may not be. Pure, DOM- and Solid-free.
 */
import type { Page, Pages } from "../../../shared/settings-kit";
import type { Decl, Screen } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { PAGES as KIT_PAGES } from "../settings-pages";
import { pageConditions } from "../settings-kit/section";
import { worldOf, type ConditionsOf, type FrameWorld, type SettingsFacts } from "./find-conditions";
import type { VisibilityOf } from "./find-core";

export type { FrameWorld, SettingsFacts } from "./find-conditions";

/**
 * The setting values and the computer's conditions every declaration's conditions name, a secret one's too: a secret
 * is never found, but the section that holds it is hidden or unavailable by its conditions (Decisions' key).
 */
export function conditionsNamed(decls: readonly Decl[] = settingsList(), pages: Pages = KIT_PAGES): { values: string[]; holds: string[] } {
  const pageIds = Object.values(pages).flatMap((page) => pageConditions(page as Page<Screen>).map((c) => c.setting));
  const values = new Set([...decls.flatMap((d) => [d.visibleWhen?.setting].filter((x): x is string => !!x)), ...pageIds]);
  const holds = new Set(decls.flatMap((d) => [d.available?.when].filter((x): x is string => !!x)));
  return { values: [...values].sort(), holds: [...holds].sort() };
}

/** Each declaration's shown/available state under these facts (search's lookup) and the same as Kit's section world. */
export const settingsWorld = (facts: SettingsFacts, decl: ConditionsOf = declOf): { visibility: VisibilityOf; world: FrameWorld } => worldOf(facts, decl);
