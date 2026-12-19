import type { ExtensionRow } from "../../shared/extension-loader";
import type { PartSpec } from "../../shared/settings-kit";
import { installedEntries } from "./settings-forms/extensions";

/**
 * Settings → Extensions' per-card switches, as parts of the two composites (shared/settings-kit/field.ts `PartSpec`):
 * - "Turn on {title}" (EXT-048): a part of `extensions.installed`, reading and writing that entry's `off`;
 * - "Let {title} link computers without asking" (EXT-049): a part of `extensions.link-trust`, reading and writing
 *   whether the extension is trusted.
 * One spec per extension key, made once, so a redraw binds the same part once (the kit refuses a second spec for a
 * key). The part's key is the row's own key, made safe for an address (`extensions.installed#<key>`).
 */
type Installed = unknown[];
type Trust = Record<string, unknown>;

const safeKey = (key: string): string => key.toLowerCase().replace(/[^a-z0-9-]/g, "-");

const ON = new Map<string, PartSpec<Installed, boolean>>();
/** The "Turn on {title}" switch, as a part of `extensions.installed`. */
export function onPart(row: ExtensionRow): PartSpec<Installed, boolean> {
  let spec = ON.get(row.key);
  if (!spec) {
    spec = {
      key: `on-${safeKey(row.key)}`,
      label: `Turn on ${row.title}`,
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

const TRUST = new Map<string, PartSpec<Trust, boolean>>();
/** The "Let {title} link computers without asking" switch, as a part of `extensions.link-trust`. */
export function trustPart(row: ExtensionRow): PartSpec<Trust, boolean> {
  let spec = TRUST.get(row.key);
  if (!spec) {
    spec = {
      key: `trust-${safeKey(row.key)}`,
      label: `Let ${row.title} link computers without asking`,
      kind: "switch",
      read: (whole) => (whole && typeof whole === "object" && row.key in whole ? Boolean(whole[row.key]) : row.linkTrust === true),
      toValue: (whole, on) => {
        const next = { ...(whole ?? {}) };
        if (on) next[row.key] = true;
        else delete next[row.key];
        return next;
      },
    };
    TRUST.set(row.key, spec);
  }
  return spec;
}
