import { createMemo, createSignal, Show } from "solid-js";
import { Portal } from "solid-js/web";
import type { OverseerCard } from "../../shared/overseer-card";
import type { OfferCard } from "../../shared/session-offers";
import type { AlignEntry } from "../lib/align";
import type { ContextInfo } from "../../shared/protocol";
import { waitingCounts, waitingLabel, waitingLook, type WaitingCounts, type WaitingExtensionCard, type WaitingLook } from "../lib/waiting";
import type { OfferControls } from "./OfferCard";
import { WaitingDialog } from "./WaitingDialog";
import { WaitingGlyph } from "./WaitingGlyph";
import "../waiting.css";

/** What in a chat waits for the user, and how to reach each (§chat.composer/waiting-badge). */
export interface WaitingSource {
  /** The branch's alignments (the badge counts the open ones). */
  aligns: AlignEntry[];
  /** An ordinary chat's offer cards. */
  offers?: OfferControls;
  /** The Overseer's open cards. */
  overseerCards: OverseerCard[];
  /** The extensions' cards in this chat that wait for an answer. */
  extensionCards?: WaitingExtensionCard[];
  jumpExtensionCard?(id: string): void;
  jumpAlign(entry: AlignEntry): void;
  jumpOverseerCard(card: OverseerCard): void;
  jumpOffer(card: OfferCard): void;
}

/** Nothing waits: a chat with no waiting source still shows its context ring, and its press says so. */
const NOTHING_WAITING: WaitingSource = { aligns: [], overseerCards: [], jumpAlign() {}, jumpOverseerCard() {}, jumpOffer() {} };

/**
 * The badge's counts, look and context reading, for the composer (the box's text makes room only
 * while it shows). `context` is the chat's reading (src/lib/context.ts contextReading): with one,
 * the badge shows even when nothing waits.
 */
export function createWaiting(source: () => WaitingSource | undefined, context: () => ContextInfo | null = () => null) {
  const counts = createMemo<WaitingCounts>(() => {
    const s = source();
    if (!s) return waitingCounts([], 0);
    return waitingCounts(s.aligns, (s.offers?.open().length ?? 0) + s.overseerCards.length + (s.extensionCards?.length ?? 0));
  });
  const look = createMemo<WaitingLook>(() => waitingLook(counts(), !!context()));
  const src = () => source() ?? NOTHING_WAITING;
  return { counts, look, context, source: src };
}

/**
 * The composer's waiting badge (§chat.composer/waiting-badge): inside the message box at its left
 * edge, on the last text line; with a context reading it shows even when nothing waits (the ring
 * and its arc alone). A press opens the Waiting on you dialog
 * (§chat.composer/waiting-dialog); the dialog stays open, saying nothing is left, when the last
 * item goes and the badge with it.
 */
export function WaitingBadge(props: { source: WaitingSource; counts: WaitingCounts; look: WaitingLook; context?: ContextInfo | null }) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Show when={props.look !== "hidden"}>
        <button
          type="button"
          class="waiting-badge"
          data-look={props.look}
          aria-haspopup="dialog"
          aria-expanded={open() ? "true" : "false"}
          aria-label={waitingLabel(props.counts, props.context)}
          title={waitingLabel(props.counts, props.context).replace(" — show what's waiting", "")}
          onClick={() => setOpen(true)}
        >
          <WaitingGlyph counts={props.counts} look={props.look} context={props.context} />
        </button>
      </Show>
      <Show when={open()}>
        <Portal>
          <WaitingDialog source={props.source} onClose={() => setOpen(false)} />
        </Portal>
      </Show>
    </>
  );
}
