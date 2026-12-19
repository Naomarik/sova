/**
 * Settings whose places are proven in several test files, each one group of its contexts (a file per group keeps each
 * file in the unit tier's time), listed once here by screen: `proveScreen(screen, i)` proves part i.
 * settings-proof/bindings.test.ts checks that a setting's parts hold each of its contexts once, and that each part
 * has its file; registry-totals.test.ts checks the folder has one file per screen.
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { SCREENS, type Context } from "../../shared/settings";

/** The per-screen files' folder. */
export const partsDir = (): string => join(import.meta.dirname, "parts");
/** The per-screen files, sorted, checked against SCREENS by registry-totals.test.ts. */
export const partsFiles = (): string[] => readdirSync(partsDir()).filter((f) => f.endsWith(".ts")).sort();

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = Object.fromEntries(
  (
    await Promise.all(
      SCREENS.map(async (screen) => {
        const mod = (await import(pathToFileURL(join(partsDir(), `${screen}.test.helper.ts`)).href)) as { PARTS?: Readonly<Record<string, readonly (readonly Context[])[]>> };
        if (!mod.PARTS) throw new Error(`server/settings-proof/parts/${screen}.ts: no PARTS export`);
        return Object.entries(mod.PARTS);
      }),
    )
  ).flat(),
);
