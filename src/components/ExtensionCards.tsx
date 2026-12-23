import { createEffect, For, Index, Show } from "solid-js";
import type { ExtensionInfo } from "../../shared/protocol";
import { extHref } from "../lib/ext-route";
import { cardLines, createCardAdditions, type CardLine } from "../lib/card-place";
import { Chip } from "./ui";
import "../extensions.css";

/** The manifest's icon name, as a mask like <Icon>; a card with none gets the generic one. */
export function ExtIcon(props: { name?: string }) {
  return <span class="icon ext-card-icon" style={{ "--icon": `url(/icons/${props.name ?? "sliders"}.svg)` }} aria-hidden="true" />;
}

/** Development mode is on: edits to its folder go live without review (Settings → Extensions). */
export const DevChip = () => (
  <Chip tone="info" title="Edits to its folder go live without your review.">
    Development
  </Chip>
);

/** Status is said in a word as well as a colour; "down" also carries the reason the host saw. */
export function ExtStatus(props: { info: ExtensionInfo }) {
  return (
    <Show when={props.info.status === "down"} fallback={<Chip tone="success">Running</Chip>}>
      <Chip tone="error" title={props.info.error}>
        Down
      </Chip>
    </Show>
  );
}

const TONE_CLASS: Record<NonNullable<CardLine["tone"]>, string> = { ok: " chip-success", warn: " chip-warn", error: " chip-error", info: " chip-info", muted: "" };

/** One line of the card place: Sova's reason line as it always was, or an extension's status line. */
function CardLineView(props: { line: CardLine }) {
  return (
    <Show when={props.line.kind === "status"} fallback={<p class="ext-card-error">Its backend isn't answering: {props.line.reason}.</p>}>
      <p class="ext-card-status">
        <i class={`chip-dot${TONE_CLASS[props.line.tone ?? "muted"]}`} aria-hidden="true" />
        <span>{props.line.text}</span>
      </p>
    </Show>
  );
}

/**
 * The landing page's Extensions section: one card per installed extension, each a link to its
 * route. A card whose backend is down stays a link (its UI may still explain itself) and says why.
 */
export function ExtensionCards(props: { extensions: ExtensionInfo[] }) {
  // The card place's extension lane (lib/card-place): asks each extension once per drawing.
  const card = createCardAdditions();
  createEffect(() => card.sync(props.extensions));
  return (
    <section class="explain-section" aria-labelledby="ext-section-title">
      <h2 class="explain-section-head" id="ext-section-title">
        Extensions <span class="text-num">{props.extensions.length}</span>
      </h2>
      <ul class="ext-grid">
        <For each={props.extensions}>
          {(ext) => (
            <li>
              <a class="card ext-card" href={extHref(ext.id)}>
                <div class="ext-card-head">
                  <ExtIcon name={ext.icon} />
                  <h3 class="ext-card-title">{ext.title}</h3>
                  <ExtStatus info={ext} />
                  <Show when={ext.dev}>
                    <DevChip />
                  </Show>
                </div>
                <Show when={ext.description}>
                  <p class="ext-card-body">{ext.description}</p>
                </Show>
                <Index each={cardLines(ext, () => card.line(ext.id))}>{(line) => <CardLineView line={line()} />}</Index>
              </a>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}
