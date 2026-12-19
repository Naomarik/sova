import type { SearchSettingsInfo } from "../../shared/protocol";
import type { ActionBinding, SaveFailure } from "../../shared/settings-kit";

/**
 * What Settings → Search's screen views read: the last good standing the tab polled, the immediate switch's
 * failure (turned on or off), and its Try Again action. A live source reads Solid signals; a named state for R1
 * reads a snapshot (src/lib/search-states.ts).
 */
export interface SearchViewSource {
  info(): SearchSettingsInfo | undefined;
  formError(): SaveFailure | null;
  action: ActionBinding;
  copy(text: string): Promise<boolean>;
}

/** One named state Search can be drawn in (rule R1's per-state render). */
export interface SearchSnapshot {
  /** The standing, or absent before the first answer / when the read failed. */
  info?: SearchSettingsInfo;
  /** The switch's failure line, under the local service state: "Couldn't turn the local search service on/off." + reason. */
  formError?: string | null;
  /** Try Again's failure line: "Couldn't start the local search service." + reason. */
  startError?: string | null;
  /** The switch is saving now (Try Again waits while it does). */
  saving?: boolean;
}
