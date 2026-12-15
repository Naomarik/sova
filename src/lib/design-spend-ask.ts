/** The brief card's question before a large launch. It stands only for the number of designs it names: a change of the
    setup's count drops it, and one whose answer comes after such a change is never shown. No DOM, so the
    browser-conditions tests drive it. */
import { createEffect, createSignal, on, untrack, type Accessor } from "solid-js";
import type { DesignSpendAsk } from "./design-api";

export interface SpendAsk {
  ask: Accessor<DesignSpendAsk | null>;
  /** Press Start: `send` gets the count the standing question named, if one stands, and answers with the question to
      put, or null when the designs started. True when they did. */
  press(send: (confirmed: number | undefined) => Promise<DesignSpendAsk | null>): Promise<boolean>;
  cancel(): void;
}

/** `designs`: how many designs the card's setup makes now. */
export function createSpendAsk(designs: Accessor<number>): SpendAsk {
  const [ask, setAsk] = createSignal<DesignSpendAsk | null>(null);
  createEffect(on(designs, (n) => void (untrack(ask)?.designs !== n && setAsk(null)), { defer: true }));
  return {
    ask,
    async press(send) {
      const before = untrack(designs);
      const asks = await send(untrack(ask)?.designs);
      const now = untrack(designs);
      // Changed while the server answered: the question is about a setup no longer on the card.
      setAsk(asks && (now === before || now === asks.designs) ? asks : null);
      return !asks;
    },
    cancel: () => void setAsk(null),
  };
}
