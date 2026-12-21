/**
 * Settings → Accounts' key row words that only the provider parts draw: the masked key, where the key comes from,
 * its last check line and the revealed key's clock. Kept out of provider-keys.ts so the screen's entry chunk does
 * not carry the ago words' module.
 */
import type { ProviderKeyCheck, ProviderKeyRow } from "../../shared/protocol";
import { agoWords } from "./ago";

/** The masked field: only the last 4 characters. */
export const maskKey = (last4: string | undefined): string => `••••••••${last4 ?? ""}`;

/** "Saved here", "Environment" or "None", with the variable's name for the environment. */
export function sourceText(row: Pick<ProviderKeyRow, "source" | "envName">): string {
  if (row.source === "saved") return "Saved here";
  if (row.source === "env") return row.envName ? `Environment (${row.envName})` : "Environment";
  return "None";
}

/** "Checked 2 minutes ago: accepted", or "Not checked yet". */
export function lastCheckedText(check: ProviderKeyCheck | undefined, now: number): string {
  if (!check) return "Not checked yet";
  const what = check.result === "accepted" ? "accepted" : check.result === "refused" ? "refused" : "couldn't reach the provider";
  return `Checked ${agoWords(check.at, now)}: ${what}`;
}

/** How long a revealed key stays shown. */
export const REVEAL_MS = 30_000;

export interface RevealClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * The reveal's life (§app.provider-keys/show-copy): `show` holds the key and hides it after 30 s; `hide` (Hide,
 * a tab switch, closing Settings: the row's cleanup) drops it at once. `onChange` hears the key, or null.
 */
export function createReveal(onChange: (key: string | null) => void, clock: RevealClock = globalThis, ms = REVEAL_MS) {
  let timer: unknown;
  let shown: string | null = null;
  const hide = () => {
    if (timer !== undefined) clock.clearTimeout(timer);
    timer = undefined;
    if (shown === null) return;
    shown = null;
    onChange(null);
  };
  return {
    show(key: string) {
      if (timer !== undefined) clock.clearTimeout(timer);
      shown = key;
      onChange(key);
      timer = clock.setTimeout(hide, ms);
    },
    hide,
    shown: () => shown,
  };
}
