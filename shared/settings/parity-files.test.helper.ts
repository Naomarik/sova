/**
 * The Settings parity inventory, split one JSON file per screen (shared/settings/parity/<screen>.json, plus shell and
 * ways): gathered by folder and checked against SCREENS by server/settings-proof/registry-totals.test.ts, so a
 * missing screen file fails. Test code only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SCREENS } from "./declare";

export interface ParityItem {
  kind: string;
  /** The item's wording in the inventory: a mapping is reviewed against it, and cleared when it changes. */
  text: string;
  to: string | null;
}
export interface ParitySnapshot {
  screens: Record<string, string>;
  dropped: Record<string, string>;
  items: Record<string, ParityItem>;
}
interface ParityFile extends ParitySnapshot {
  screen: string;
  prefix: string;
}

/** The dialog's own shell and the ways into it, followed by the 22 screens in their order. */
export const PARITY_FILE_SCREENS = ["shell", "ways", ...SCREENS] as const;

export const parityDir = (): string => join(import.meta.dirname, "parity");

/** The inventory's JSON files, sorted. */
export const parityFiles = (): string[] => readdirSync(parityDir()).filter((f) => f.endsWith(".json")).sort();

/** Gather all screen files in their order, checking each file's own screen and prefix. */
export function readParity(): ParitySnapshot {
  const out: ParitySnapshot = { screens: {}, dropped: {}, items: {} };
  for (const screen of PARITY_FILE_SCREENS) {
    const file = JSON.parse(readFileSync(join(parityDir(), `${screen}.json`), "utf8")) as Partial<ParityFile>;
    if (file.screen !== screen || typeof file.prefix !== "string" || !file.items || !file.dropped) throw new Error(`shared/settings/parity/${screen}.json: malformed parity file`);
    out.screens[file.prefix] = file.screen;
    Object.assign(out.dropped, file.dropped);
    Object.assign(out.items, file.items);
  }
  return out;
}
