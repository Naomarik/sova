import { createEffect, onCleanup } from "solid-js";
import type { SearchSettingsInfo } from "../../shared/protocol";
import { SEARCH } from "../../shared/settings/search";
import type { ActionBinding, FieldBinding, FormBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { Poll } from "./poll";
import { settling, startFailure, switchedAnnouncement } from "./search-settings";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { route, type RouteAnswer } from "./settings-kit/http";

/**
 * What Settings → Search's screen views read: the last good standing the tab polled, the immediate switch's
 * failure (turned on or off), and its Try Again action. A live source reads Solid signals; a named state for R1
 * reads a snapshot (src/lib/search-states.ts).
 */
export interface SearchViewSource {
  info(): SearchSettingsInfo | undefined;
  /** Why the standing couldn't be read when there is none (the form loaded but the poll failed), or null. */
  readError?: () => string | null;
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
  /** The poll's read failure, shown when there is no standing (the form itself read). */
  readError?: string | null;
}

/** How often the tab reads again while nothing moves, and while Sova builds or starts the service. */
export const SEARCH_POLL_MS = 5000;
export const SEARCH_SETTLING_MS = 1500;
const SEARCH_PATH = "/api/settings/search";
const START_PATH = "/api/settings/search/local/start";

/**
 * The form's transport with every standing answer handed to the poll: the form's own read (GET) and the switch's
 * write (PUT) both answer SearchSettingsInfo, so the standing the views draw (the chip, the lists, the counts, Try
 * Again) follows the switch at once, without another read. A refused or failed answer is not the standing.
 */
export function standingTransport(base: Transport, poll: Pick<Poll<SearchSettingsInfo>, "set">): Transport {
  return async (path, init) => {
    const res = await base(path, init);
    if (path === SEARCH_PATH && res.ok) {
      try {
        poll.set((await res.clone().json()) as SearchSettingsInfo);
      } catch {
        /* not a standing answer: the form's own read reports it */
      }
    }
    return res;
  };
}

export interface SearchLiveOptions {
  poll: Poll<SearchSettingsInfo>;
  form: FormBinding<"search.local-service">;
  field: FieldBinding<boolean>;
  announce: (text: string) => void;
  /** Whether the tab is hidden (the settling timer skips a hidden tab). Defaults to document.hidden when there is a document. */
  hidden?: () => boolean;
  /** Read the form when the live part starts (the page does). Defaults to true. */
  load?: boolean;
}

export interface SearchLive {
  /** Why the standing couldn't be read when the form loaded and the poll has none, or null. */
  readError: () => string | null;
}

/**
 * Settings → Search's live part, DOM-free (solid-js only; call inside a reactive owner so its effects and timers
 * stop on cleanup):
 * - reads the form at start;
 * - reads the standing again every 1.5 s while the service is settling (the 5 s read is the poll's own);
 * - announces a saved switch change once through the app's own live region (`announce`), and leaves the standing to
 *   the PUT's answer (standingTransport); a failed change announces nothing;
 * - follows a standing read elsewhere into the switch while the form holds no edit, and retries a failed form read
 *   once the poll has data;
 * - says why when the form loaded but the poll has no standing.
 */
export function createSearchLive(opts: SearchLiveOptions): SearchLive {
  const { poll, form, field, announce } = opts;
  const hidden = opts.hidden ?? (() => typeof document !== "undefined" && document.hidden === true);
  if (opts.load !== false) void form.load();

  // A timer, never an effect on the data: an unchanged answer changes no field, so an effect would never fire again.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settleTick = () => {
    if (!hidden() && settling(poll.data())) poll.refetch();
    timer = setTimeout(settleTick, SEARCH_SETTLING_MS);
  };
  timer = setTimeout(settleTick, SEARCH_SETTLING_MS);
  onCleanup(() => clearTimeout(timer));

  let lastAtOnce: string | null = null;
  createEffect(() => {
    const state = field.atOnce()?.state ?? null;
    if (state === "saved" && lastAtOnce !== "saved") announce(switchedAnnouncement(field.saved() === true));
    lastAtOnce = state;
  });

  createEffect(() => {
    const d = poll.data();
    if (!d) return;
    if (form.loadError() !== null) {
      // A read that failed at open heals when the poll brings the standing.
      void form.load();
      return;
    }
    const saved = field.saved();
    if (saved === undefined) return; // its first read is still in flight
    if (form.saving() || field.dirty() || saved === d.settings.localService) return;
    void form.load();
  });

  return {
    readError: () => (form.loaded() && !poll.data() ? poll.error() : null),
  };
}

/** Try Again: starts the local service now and adopts the standing it answers as the poll's. */
export function searchStartAction(
  poll: Pick<Poll<SearchSettingsInfo>, "set">,
  form: FormBinding<"search.local-service">,
  transport: Transport,
  cells: Cells,
): ActionBinding {
  return createAction(
    SEARCH["search.start"],
    async (t): Promise<SaveOutcome> => {
      const a: RouteAnswer<SearchSettingsInfo> = await route<SearchSettingsInfo>(t, START_PATH, { method: "POST" });
      if (!a.ok) return { status: a.outcome === "refused" ? "refused" : "failed", message: startFailure(a.message), partial: false };
      poll.set(a.body);
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
    { disabled: () => (!form.loaded() ? "Not read yet." : form.saving() ? "Saving…" : null) },
  );
}
