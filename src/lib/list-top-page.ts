/**
 * The page's side of the top of the session list (lib/list-top): asking the extensions that name
 * `list-top`, remembering their last answers and the person's choices in this browser, and the one
 * object the pane draws from. Made once, by App.
 */
import { createContext, type Accessor } from "solid-js";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import type { ListPlace } from "./list-place";
import type { TopPlace } from "./list-top";
import type { TopCounts, TopRead } from "./list-top-filter";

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
  read: (pool) => ({ rows: pool, passes: () => true, hides: false, hidden: { open: 0, archived: 0 }, keptOpen: false }),
  counts: () => () => null,
};

/** The page's list top, handed down from App to the pane. */
export const ListTopContext = createContext<ListTop>(NO_LIST_TOP);

export function createListTop(_opts: { sessions: Accessor<readonly SessionSummary[] | undefined>; extensions: Accessor<readonly ExtensionInfo[] | undefined>; listPlace: ListPlace }): ListTop {
  return NO_LIST_TOP;
}
