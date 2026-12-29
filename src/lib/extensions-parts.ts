import type { ExtensionRow } from "../../shared/extension-loader";
import type { PartSpec } from "../../shared/settings-kit";
import { EXT_TRUST_HELD } from "./extensions-settings";
import { installedEntries } from "./settings-forms/extensions";

/**
 * Settings → Extensions' per-card switches, as parts of the three composites (shared/settings-kit/field.ts `PartSpec`):
 * - "Turn on {title}" (EXT-048): a part of `extensions.installed`, reading and writing that entry's `off`;
 * - "Let {title} link computers without asking" (EXT-049): a part of `extensions.link-trust`, reading and writing
 *   whether the extension is trusted; off, with why, while its Development mode is on;
 * - "Development mode" (`extensions.dev-mode`): the same for its own record;
 * - "Let {title} refuse edits": a part of `extensions.edits`, whose value holds the ones switched off.
 * One spec per extension key, made once, so a redraw binds the same part once (the kit refuses a second spec for a
 * key). The part's key is the row's own key, made safe for an address (`extensions.installed#<key>`).
 */
type Installed = unknown[];
/** Which extensions a switch is on for, by key: link trust's value and Development mode's. */
type Trust = Record<string, unknown>;

const safeKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9-]/g, "-");

/** The switches' words, by the title the row has now: a part keeps the ones it was made with. */
export const onLabel = (title: string): string => `Turn on ${title}`;
export const trustLabel = (title: string): string => `Let ${title} link computers without asking`;

const ON = new Map<string, PartSpec<Installed, boolean>>();
/** The "Turn on {title}" switch, as a part of `extensions.installed`. */
export function onPart(row: ExtensionRow): PartSpec<Installed, boolean> {
  let spec = ON.get(row.key);
  if (!spec) {
    spec = {
      key: `on-${safeKey(row.key)}`,
      label: onLabel(row.title),
      kind: "switch",
      // Until the form has read its own entries (a redraw over a standing only), the row's own switch says.
      read: (whole) => {
        const entry = installedEntries(whole).find((e) => e.id === row.key);
        return entry ? !entry.off : row.on === true;
      },
      toValue: (whole, on) => {
        const list = installedEntries(whole);
        const at = list.findIndex((e) => e.id === row.key);
        const entry: { id: string; off: boolean } = { id: row.key, off: !on };
        return at < 0 ? [...list, entry] : list.map((e, i) => (i === at ? entry : e));
      },
    };
    ON.set(row.key, spec);
  }
  return spec;
}

/** One extension's place in a value that names the ones a switch is on for: one it doesn't name is off, however its row
    stood when it was first drawn (`standing` speaks only while there is no value). */
const inRecord = (key: string, standing: boolean): Pick<Required<PartSpec<Trust, boolean>>, "read" | "toValue"> => ({
  read: (whole) => (whole && typeof whole === "object" ? Boolean(whole[key]) : standing),
  toValue: (whole, on) => {
    const next = { ...(whole ?? {}) };
    if (on) next[key] = true;
    else delete next[key];
    return next;
  },
});

const TRUST = new Map<string, PartSpec<Trust, boolean>>();
/** The "Let {title} link computers without asking" switch, as a part of `extensions.link-trust`. */
export function trustPart(row: ExtensionRow): PartSpec<Trust, boolean> {
  let spec = TRUST.get(row.key);
  if (!spec) {
    spec = {
      key: `trust-${safeKey(row.key)}`,
      label: trustLabel(row.title),
      kind: "switch",
      ...inRecord(row.key, row.linkTrust === true),
      inForce: (whole) => (whole?.value[row.key] === false ? { value: false, why: "overridden", stored: whole.stored?.[row.key] === true, from: EXT_TRUST_HELD } : undefined),
    };
    TRUST.set(row.key, spec);
  }
  return spec;
}

const EDITS = new Map<string, PartSpec<Trust, boolean>>();
/** The "Let {title} refuse edits" switch, as a part of `extensions.edits`. */
export function editsPart(row: ExtensionRow): PartSpec<Trust, boolean> {
  let spec = EDITS.get(row.key);
  if (!spec) {
    spec = {
      key: `edits-${safeKey(row.key)}`,
      label: `Let ${row.title} refuse edits`,
      kind: "switch",
      read: (whole) => (whole && typeof whole === "object" ? !(row.key in whole) : row.edits !== false),
      toValue: (whole, on) => {
        const next = { ...(whole ?? {}) };
        if (on) delete next[row.key];
        else next[row.key] = true;
        return next;
      },
    };
    EDITS.set(row.key, spec);
  }
  return spec;
}

const DEV = new Map<string, PartSpec<Trust, boolean>>();
/** The "Development mode" switch, as a part of `extensions.dev-mode`. */
export function devPart(row: ExtensionRow): PartSpec<Trust, boolean> {
  let spec = DEV.get(row.key);
  if (!spec) {
    spec = { key: `dev-${safeKey(row.key)}`, label: "Development mode", kind: "switch", ...inRecord(row.key, row.dev?.on === true) };
    DEV.set(row.key, spec);
  }
  return spec;
}
