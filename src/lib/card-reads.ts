/**
 * The setup card's first three reads for one session: what pi loads (setup), the repository around
 * its folder, and the tools its model is offered. They land together, and they belong to a
 * generation: moving to another session, or leaving the card, aborts the generation's requests, so a
 * card you leave stops them (q2). A read the card no longer wants resolves null and never draws.
 *
 * Solid- and DOM-free, so the card's own leave is testable without a view (card-reads.test.ts).
 */
import type { GitSummary, SessionSetup } from "../../shared/protocol";

export type CardAnswer<T> = { ok: T } | { error: string };

/** The setup answer with its read number: the card retires its in-flight row flips by it (lib/approval-overlay). */
export interface CardSetupAnswer {
  answer: CardAnswer<SessionSetup>;
  n: number;
}

export interface CardReads {
  /** Read the three for a new generation; null when the card moved on or was left before they landed. */
  read(): Promise<{ setup: CardSetupAnswer; git: CardAnswer<GitSummary> } | null>;
  /** The generation's signal, or null once the card is left. A later read of the same card uses it. */
  signal(): AbortSignal | null;
  /** The card went away: every request it started stops, and a queued one never starts. */
  stop(): void;
}

export function cardReads(sources: {
  setup(signal: AbortSignal): Promise<CardSetupAnswer>;
  git(signal: AbortSignal): Promise<CardAnswer<GitSummary>>;
  tools(signal: AbortSignal): Promise<void>;
}): CardReads {
  let current: AbortController | null = null;
  return {
    async read() {
      current?.abort();
      const mine = (current = new AbortController());
      const [setup, git] = await Promise.all([sources.setup(mine.signal), sources.git(mine.signal), sources.tools(mine.signal)]).then(([setup, git]) => [setup, git] as const);
      return mine.signal.aborted ? null : { setup, git };
    },
    signal: () => current?.signal ?? null,
    stop() {
      current?.abort();
      current = null;
    },
  };
}
