/**
 * The buttons of today's Settings that do something ("saves: action" in the parity inventory) and sit as a part of a
 * SETTING (`<id>#<part>`, shared/settings/parity/<screen>.json), not as an action of their own: Save Secret, Clear
 * Override, Use This Model. Each one's route is its setting's to prove, so its binding names it (server/settings-proof: a
 * binding's `parts`); ACTION_PARTS lists them. The same holds for a button that is a step of an action (Resume Move,
 * Cancel Download, Open a PR): PARTS_OF_ACTIONS lists those, for the action's binding to name. A button that only
 * changes the page (Show, Cancel, a filter, a form's draft the footer then saves) is on LOCAL_PARTS instead, one
 * reviewed file per screen under shared/settings/action-parts/local/<screen>.ts, each reviewed against the code with why.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SCREENS } from "./declare";
import { declOf, isAction, isSetting } from "./index";
import { readParity } from "./parity-files.test.helper";

interface Item {
  kind: string;
  text: string;
  to: string | null;
}
const items = readParity().items;

/** The per-screen reviewed files' folder. */
export const localPartsDir = (): string => join(import.meta.dirname, "action-parts", "local");
/** The per-screen files, sorted, checked against SCREENS by registry-totals.test.ts. */
export const localPartsFiles = (): string[] => readdirSync(localPartsDir()).filter((f) => f.endsWith(".ts")).sort();

/** Reviewed: buttons on a setting's or an action's part that change only the page, by item id. */
export const LOCAL_PARTS: Readonly<Record<string, string>> = Object.fromEntries(
  await Promise.all(
    SCREENS.map(async (screen) => {
      const mod = (await import(pathToFileURL(join(localPartsDir(), `${screen}.test.helper.ts`)).href)) as { LOCAL_PARTS?: Readonly<Record<string, string>> };
      if (!mod.LOCAL_PARTS) throw new Error(`shared/settings/action-parts/local/${screen}.ts: no LOCAL_PARTS export`);
      return Object.entries(mod.LOCAL_PARTS);
    }),
  ).then((parts) => parts.flat()),
);

/** Whether an item is a button that does something, mapped to a part of a declared setting. */
export const isActionPart = (item: Item | undefined): boolean => {
  if (!item || item.kind !== "button" || !/saves: action; kept: /.test(item.text) || !item.to?.includes("#") || /^(frame|way|retired):/.test(item.to)) return false;
  const d = declOf(item.to.split("#")[0]!);
  return !!d && isSetting(d);
};

/** Whether an item is a button that does something, mapped to a part of a declared action (one of its steps). */
export const isPartOfAction = (item: Item | undefined): boolean => {
  if (!item || item.kind !== "button" || !/saves: action; kept: /.test(item.text) || !item.to?.includes("#") || /^(frame|way|retired):/.test(item.to)) return false;
  const d = declOf(item.to.split("#")[0]!);
  return !!d && isAction(d);
};

/** Each action part a button that does something holds ("<id>#<part>"), but those reviewed as local. */
export const PARTS_OF_ACTIONS: readonly string[] = [
  ...new Set(
    Object.entries(items)
      .filter(([id, i]) => isPartOfAction(i) && !LOCAL_PARTS[id])
      .map(([, i]) => i.to!),
  ),
];

/** Each setting part a button that does something holds ("<id>#<part>"), but those reviewed as local. */
export const ACTION_PARTS: readonly string[] = [
  ...new Set(
    Object.entries(items)
      .filter(([id, i]) => isActionPart(i) && !LOCAL_PARTS[id])
      .map(([, i]) => i.to!),
  ),
];
