/**
 * The top of the session list as the first load knows it (lib/list-top, extension contract 25): what the pane reads, and
 * the door to the rest. The rules, the asking and the drawing are code of their own (src/lib/list-top-page.ts,
 * src/components/ListTop.tsx), loaded only when an extension names `list-top` or this browser kept something of one: with
 * neither there is no import, no request and no timer, and every reader below answers "nothing".
 *
 * With last time's answer kept, the list's first draw waits for that code, so it doesn't show every session and then
 * shrink. It never waits past LIST_TOP_HOLD_MS after the list landed, nor for code that can't be loaded: then every
 * session shows, and the controls come when they can.
 */
import { createContext, createEffect, createMemo, createSignal, getOwner, on, onCleanup, runWithOwner, type Accessor } from "solid-js";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import { offersPlace } from "../../shared/extension-offers";
import { LABELS_READ_TOP_KEY } from "./labels-ask";
import type { ListPlace } from "./list-place";
import type { TopPlace } from "./list-top";
import type { TopCounts, TopRead } from "./list-top-filter";

/** Where the last answers drawn are kept. */
export const LIST_TOP_KEY = "sova:list-top";
/** The list's first draw waits at most this long for the code, once its rows are there. */
export const LIST_TOP_HOLD_MS = 2000;

/** What the pane reads and does with the top of the list. */
export interface ListTop {
  /** What is drawn, at most two, in order. Empty: draw nothing. */
  places(): readonly TopPlace[];
  /** Extensions with something to draw that two others leave no room for. */
  waiting(): readonly { id: string; title: string }[];
  /** A filter is in force: an option that shows only some sessions, or a person chosen up here. */
  active(): boolean;
  /** The person menu stands up here: the foot has none, also while a `when` hides this one. */
  peopleAtTop(): boolean;
  /** Choose an option of a control that is drawn; false when it isn't, or the option can't be chosen. */
  choose(ext: string, control: string, option: string): boolean;
  /** Every tabs and menu control on its first option that shows all, and the person menu up here on Everyone. */
  showAll(): void;
  /** Run one of the extension's own commands, then ask for its answer again. `text` is what to tell the person. */
  run(ext: string, command: string): Promise<{ ok: boolean; text: string }>;
  /** The pool's rows through the filter. `archivedUnread`: archived rows the page hasn't read yet. Read in a memo. */
  read(pool: readonly SessionSummary[], o: { selected?: string | null; archivedUnread: number }): TopRead;
  /** Each option's number over the same pool. Read in a memo of its own: it doesn't move with a choice. */
  counts(pool: readonly SessionSummary[]): TopCounts;
}

/** Nothing at the top, ever: outside the provider, and the whole page while no extension names the place. */
export const NO_LIST_TOP: ListTop = {
  places: () => [],
  waiting: () => [],
  active: () => false,
  peopleAtTop: () => false,
  choose: () => false,
  showAll: () => {},
  run: async () => ({ ok: false, text: "" }),
  read: (pool) => ({ rows: pool, passes: () => true, hides: false, outside: [], hidden: { open: 0, archived: 0 } }),
  counts: () => () => null,
};

/** The page's list top, handed down from App to the pane. */
export const ListTopContext = createContext<ListTop>(NO_LIST_TOP);

/** What the page gives the place, whichever side of the door it is on. */
export interface ListTopPage {
  sessions: Accessor<readonly SessionSummary[] | undefined>;
  extensions: Accessor<readonly ExtensionInfo[] | undefined>;
  listPlace: ListPlace;
}

const keeps = (key: string): boolean => {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

/** The page's list top, made once by App. `load`: the code behind the door, and everything it draws with. */
export function createListTopDoor(page: ListTopPage, load: () => Promise<(page: ListTopPage) => ListTop>): ListTop & { holding: Accessor<boolean> } {
  const owner = getOwner();
  const [top, setTop] = createSignal(NO_LIST_TOP);
  // Only an answer draws something. Label pairs alone need the code too: it stops asking for them in its time.
  const kept = keeps(LIST_TOP_KEY);
  const [holding, setHolding] = createSignal(kept);
  const wanted = createMemo(() => kept || keeps(LABELS_READ_TOP_KEY) || (page.extensions() ?? []).some((e) => offersPlace(e.offers, "list-top")), false, { equals: (was, now) => was || was === now });
  createEffect(
    on(wanted, (yes) => {
      if (!yes) return;
      load()
        .then((create) => runWithOwner(owner, () => setTop(create(page))))
        .catch((err: unknown) => console.warn(`[extensions] the top of the session list couldn't be loaded: ${err instanceof Error ? err.message : String(err)}`))
        .finally(() => setHolding(false));
    }),
  );
  // Its rows there, not each change of them: a busy list must not start the wait anew.
  const landed = createMemo(() => page.sessions() !== undefined);
  createEffect(() => {
    if (!holding() || !landed()) return;
    const timer = setTimeout(() => setHolding(false), LIST_TOP_HOLD_MS);
    onCleanup(() => clearTimeout(timer));
  });
  return {
    holding,
    places: () => top().places(),
    waiting: () => top().waiting(),
    active: () => top().active(),
    peopleAtTop: () => top().peopleAtTop(),
    choose: (...a) => top().choose(...a),
    showAll: () => top().showAll(),
    run: (...a) => top().run(...a),
    read: (...a) => top().read(...a),
    counts: (...a) => top().counts(...a),
  };
}
