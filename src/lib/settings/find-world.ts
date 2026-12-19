/**
 * What Settings knows now of which declarations are shown and available, for the find box and a section link: the
 * declarations' own conditions (`visibleWhen` on another setting's value, `available` on a fact of this computer)
 * read against the facts the server answered. A condition whose fact isn't known reads as not holding, so a
 * declaration it guards is left out rather than offered where it may not be. Pure, DOM- and Solid-free.
 */
import type { Decl } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import type { SectionWorld } from "../settings-kit/section";
import type { VisibilityOf } from "./search";

/** The facts the conditions name: a setting's value by its id, and whether a computer's condition holds by its id. */
export interface SettingsFacts {
  readonly values: Readonly<Record<string, unknown>>;
  readonly holds: Readonly<Record<string, boolean>>;
}

/** The setting values and the computer's conditions every listable declaration's conditions name. */
export function conditionsNamed(decls: readonly Decl[] = settingsList()): { values: string[]; holds: string[] } {
  const listable = decls.filter((d) => !d.secret);
  const values = new Set(listable.flatMap((d) => [d.visibleWhen?.setting].filter((x): x is string => !!x)));
  const holds = new Set(listable.flatMap((d) => [d.available?.when].filter((x): x is string => !!x)));
  return { values: [...values].sort(), holds: [...holds].sort() };
}

/** Kit's section world as Settings gives it: a hidden section always says why, in its declaration's own words. */
export interface FrameWorld extends SectionWorld {
  hiddenBecause(id: string): string | undefined;
}

/** Each declaration's shown/available state under these facts (search's lookup) and the same as Kit's section world. */
export function settingsWorld(facts: SettingsFacts, decl: (id: string) => Decl | undefined = declOf): { visibility: VisibilityOf; world: FrameWorld } {
  const shown = (id: string): boolean => {
    const c = decl(id)?.visibleWhen;
    return !c || (Object.hasOwn(facts.values, c.setting) && facts.values[c.setting] === c.equals);
  };
  const unavailable = (id: string): string | null => {
    const a = decl(id)?.available;
    return !a || facts.holds[a.when] === true ? null : a.because;
  };
  const hiddenBecause = (id: string): string | undefined => decl(id)?.visibleWhen?.because;
  return { visibility: (id) => ({ shown: shown(id), available: unavailable(id) === null }), world: { shown, unavailable, hiddenBecause } };
}
