import { createSignal, Match, Switch } from "solid-js";
import type { SettingsToolDetails } from "../../shared/project-settings";
import { chunkCache } from "../lib/settings/chunk-cache";
import { chunkState, type ChunkState } from "../lib/settings/chunk-state";
import { recheckHost } from "../lib/mesh";
import { NewerSovaBox } from "./NewerSovaBox";

/**
 * The Settings change card at a sova_settings call (§app.project-overseer/settings, §chat.create-mode/settings-cards),
 * its code loaded only when a transcript draws one, so the app's first load never carries it. Until the code comes,
 * the row holds a placeholder at the card's estimated height, so the rows below don't move; if it fails, a line says
 * so and Try Again loads it afresh (the cache forgets a failed load); if that fails too, this page's build can't load
 * it, and the toolkit's box asks for the newer Sova (Reload Page), as a card whose code won't load does.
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

/**
 * A card's height before its code comes, from what the transcript already says, part by part as the card draws
 * (measured in Chrome, server/forms-settings-card-browser.integration.test.ts): its border, head and foot, the body's
 * padding, then each body part (the why line, where it lands, and a list group per kind of row: a label and a line
 * per row) with the gap between parts. A label that wraps on a phone adds a line it can't know.
 */
export function settingsCardEstimate(details: Pick<SettingsToolDetails, "card" | "appliedNow">): number {
  const c = details.card;
  if (!c && !details.appliedNow.length) return 0;
  const group = (rows: number) => (rows ? [18 + Math.round(26.5 * rows)] : []);
  const parts = [
    ...(c?.why ? [22] : []),
    ...(c?.place ? [44] : []),
    ...group(details.appliedNow.length),
    ...group(c?.kept.length ?? 0),
    ...(c?.files.length ? [group(c.files.length)[0]! + (c.lands ? 22 : 0)] : []),
    ...group(c?.grants.length ?? 0),
    ...(c?.diff ? [30] : []),
  ];
  const body = parts.reduce((a, b) => a + b, 0) + 12 * Math.max(parts.length - 1, 0);
  return 2 + 44 + 44 + 32 + body;
}

export function LazySettingsToolCard(props: { details: SettingsToolDetails }) {
  const Card = loadedCard?.SettingsToolCard;
  if (Card) return <Card details={props.details} />;
  const chunk = chunkState(() => cardCode.load("card"));
  const [retried, setRetried] = createSignal(false);
  const retry = () => {
    setRetried(true);
    chunk.retry();
  };
  return <SettingsCardSlot details={props.details} state={chunk.state()} retry={retry} retried={retried()} />;
}

/** What a card's row draws for where its code stands: the card once it came, the failure line with Try Again (after a
    failed Try Again, the newer-Sova box), else the placeholder. */
export function SettingsCardSlot(props: { details: SettingsToolDetails; state: ChunkState<CardModule>; retry: () => void; retried?: boolean }) {
  const ready = () => (props.state.kind === "ready" ? props.state.value : null);
  return (
    <Switch>
      <Match when={ready()}>
        {(m) => {
          const Card = m().SettingsToolCard;
          // After Try Again the button the person pressed is gone: focus goes to the card's title, not to the page.
          const landFocus = (el: HTMLElement) => {
            if (!props.retried) return;
            queueMicrotask(() => {
              const title = el.querySelector<HTMLElement>(".card-title");
              if (!title) return;
              title.tabIndex = -1;
              title.focus();
            });
          };
          return (
            <div style={{ display: "contents" }} ref={landFocus}>
              <Card details={props.details} />
            </div>
          );
        }}
      </Match>
      <Match when={props.state.kind === "failed" && props.retried}>
        {(() => {
          // The host is asked now, as the toolkit's card failure does: the tab learns at once that it is the older build.
          recheckHost();
          return <NewerSovaBox />;
        })()}
      </Match>
      <Match when={props.state.kind === "failed"}>
        <div class="banner banner-error card-error" role="status" data-settings-card-failed="">
          <div class="banner-main">
            <p class="banner-title">This settings card couldn't load.</p>
          </div>
          <div class="banner-action">
            <button type="button" class="button button-sm" onClick={() => props.retry()} data-settings-card-retry="">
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
