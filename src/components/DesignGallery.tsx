import { type JSX, Show } from "solid-js";
import { useDesignOpen } from "../lib/design-history";
import { hostOf } from "../lib/mesh";
import { useDesignStore } from "../lib/design-store";
import { coordinatorOf } from "../lib/design-ui";
import { designGrid, DesignTiles } from "./DesignCard";
import { DesignOpenSlot } from "./DesignOpen";
import { createFontsSettled } from "./DesignFrame";
import "./DesignCard.css";

/** The Gallery tab's prototypes: every design of this chat, in the order they were made. The tab draws it only in a
    chat with a Lookbook run; before the run's first design it is its heading, with the Creative Director's button. */
export function DesignGallery(props: {
  path: string;
  /** The tab's Show in Chat for the card of `runId`, `what` naming the item. */
  showInChat?(runId: string | undefined, what: string): JSX.Element;
}) {
  const store = useDesignStore(props.path, hostOf(props.path));
  // Shared with the chat's Lookbook card, and kept in the browser's history.
  const nav = useDesignOpen(props.path, hostOf(props.path));
  const designs = () => designGrid(store.view());
  const fontsSettled = createFontsSettled();
  return (
    <section class="gallery-section gallery-prototypes" aria-labelledby="gallery-prototypes">
      <div class="gallery-head">
        <h3 class="text-eyebrow" id="gallery-prototypes">
          Prototypes
        </h3>
        <Show when={coordinatorOf(store.view())}>
          <button
            type="button"
            class="button button-sm"
            onClick={() => nav.open({ kind: "coordinator" })}
          >
            Open Creative Director
          </button>
        </Show>
      </div>
      <Show when={fontsSettled() && designs().length > 0}>
        <div class="gallery-scroll">
          <DesignTiles
            designs={designs()}
            store={store}
            cacheKey={props.path}
            class="gallery-grid"
            onOpen={(label) => nav.open({ kind: "design", label })}
            foot={(d) => props.showInChat?.(d.runId, `${d.label} ${d.direction}`)}
          />
        </div>
      </Show>
      <DesignOpenSlot nav={nav} store={store} path={props.path} />
    </section>
  );
}
