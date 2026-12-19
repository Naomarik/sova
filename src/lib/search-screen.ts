import type { SearchSettingsInfo } from "../../shared/protocol";
import type { ActionBinding } from "../../shared/settings-kit";

/**
 * What Settings → Search's screen views read: the last good standing the tab polled, the immediate switch's
 * failure (turned on or off), and its Try Again action. A live source reads Solid signals; a named state for R1
 * reads a snapshot (src/lib/search-states.ts).
 */
export interface SearchViewSource {
  info(): SearchSettingsInfo | undefined;
  /** The last switch announcement ("Local search service on." / "Local search service off."), or null before any. */
  announcement(): string | null;
  action: ActionBinding;
  copy(text: string): Promise<boolean>;
}

/** One named state Search can be drawn in (rule R1's per-state render). */
export interface SearchSnapshot {
  /** The standing, or absent before the first answer / when the read failed. */
  info?: SearchSettingsInfo;
  /** Try Again's failure line: "Couldn't start the local search service." + reason. */
  startError?: string | null;
  /** The switch is saving now (Try Again waits while it does). */
  saving?: boolean;
  /** The switch's last announcement, for the live region's words. */
  announcement?: string | null;
}
