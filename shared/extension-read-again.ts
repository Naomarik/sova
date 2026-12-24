/**
 * An extension asking Sova to read one of its places again (§app.extensions/read-again, ext-contract-v1.27). Types and
 * constants only; erasable syntax only.
 */

/** The places drawn in an open page: each may name one session. */
export const READ_AGAIN_SCREENS = ["session-tab"] as const;
/** The questions Sova's server asks: each may name one project. */
export const READ_AGAIN_ASKS = ["asks.edit", "asks.ready"] as const;
export type ReadAgainScreen = (typeof READ_AGAIN_SCREENS)[number];
export type ReadAgainAsk = (typeof READ_AGAIN_ASKS)[number];
export type ReadAgainPlace = ReadAgainScreen | ReadAgainAsk;

/** One request, as Sova heard it: whose place, and where (absent: everywhere). It carries no content. */
export type ReadAgain =
  | { extension: string; place: ReadAgainScreen; session?: string }
  | { extension: string; place: ReadAgainAsk; project?: string };

/** The session feed's frame for a place an open page draws: the page asks that extension again, by the place's own rules. */
export interface ReadAgainFeed {
  type: "extension_read_again";
  extension: string;
  place: ReadAgainScreen;
  session?: string;
}

/** Requests one extension may make in a minute. */
export const READ_AGAIN_PER_MINUTE = 30;
