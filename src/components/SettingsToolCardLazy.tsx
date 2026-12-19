import { Match, Switch } from "solid-js";
import type { SettingsToolDetails } from "../../shared/project-settings";
import { chunkCache } from "../lib/settings/chunk-cache";
import { chunkState, type ChunkState } from "../lib/settings/chunk-state";

/**
 * The Settings change card at a sova_settings call (§app.project-overseer/settings, §chat.create-mode/settings-cards),
 * its code loaded only when a transcript draws one, so the app's first load never carries it. Until the code comes,
 * the row holds a placeholder at the card's estimated height, so the rows below don't move; if it fails, a line says
 * so and Try Again loads it afresh (the cache forgets a failed load).
 */
type CardModule = Pick<typeof import("./SettingsChangeCard"), "SettingsToolCard">;
/** The card's code once it has come: every card drawn after that draws at once, with no placeholder. */
let loadedCard: CardModule | null = null;
const cardCode = chunkCache<"card", CardModule>({ card: () => import("./SettingsChangeCard").then((m) => (loadedCard = m)) });

/** Loads the card's code ahead of need; settles once every card can draw at once (a failed load resolves too). */
export const settingsCardReady = (): Promise<void> => cardCode.load("card").then(
  () => undefined,
  () => undefined,
);

/** A card's height before its code comes, from what the transcript already says: its head, a row per setting, its buttons. */
export function settingsCardEstimate(details: Pick<SettingsToolDetails, "card" | "appliedNow">): number {
  const rows = details.card ? details.card.kept.length + details.card.grants.length : details.appliedNow.length;
  return details.card || rows ? 104 + 44 * Math.max(rows, 1) : 0;
}

export function LazySettingsToolCard(props: { details: SettingsToolDetails }) {
  const Card = loadedCard?.SettingsToolCard;
  if (Card) return <Card details={props.details} />;
  const chunk = chunkState(() => cardCode.load("card"));
  return <SettingsCardSlot details={props.details} state={chunk.state()} retry={chunk.retry} />;
}

/** What a card's row draws for where its code stands: the card once it came, the failure line with Try Again, else the placeholder. */
export function SettingsCardSlot(props: { details: SettingsToolDetails; state: ChunkState<CardModule>; retry: () => void }) {
  const ready = () => (props.state.kind === "ready" ? props.state.value : null);
  return (
    <Switch>
      <Match when={ready()}>
        {(m) => {
          const Card = m().SettingsToolCard;
          return <Card details={props.details} />;
        }}
      </Match>
      <Match when={props.state.kind === "failed"}>
        <div class="banner banner-error card-error" role="status" data-settings-card-failed="">
          <div class="banner-main">
            <p class="banner-title">This settings card couldn't load.</p>
          </div>
          <div class="banner-action">
            <button type="button" class="button button-sm" onClick={() => props.retry()}>
              Try Again
            </button>
          </div>
        </div>
      </Match>
      <Match when={props.state.kind === "loading"}>
        <div class="kind-pending" style={{ "min-height": `${settingsCardEstimate(props.details)}px` }} aria-busy="true" data-settings-card-pending="" />
      </Match>
    </Switch>
  );
}
