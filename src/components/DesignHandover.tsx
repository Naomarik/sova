import { createSignal, For, Show } from "solid-js";
import type { DesignHandoverFacts, DesignHandoverItem, DesignHandoverSide } from "../../shared/design";
import { HANDOVER_TITLE, handoverGroups, handoverKey, handoverMeta, handoverNote, handoverOpen, handoverSub } from "../lib/design-handover";
import type { DesignRunView } from "../lib/design-ui";
import { Icon } from "./ui";

/**
 * The brief's What Was Handed Over: one small file explorer, in two groups — the Creative Director's and the
 * designers' — each item with its name and its size, and pressing one opens it read only, as it was taken. The list is
 * Sova's own (shared/design.ts `handoverLines`), from the same data the messages are built from; this draws it, it
 * never works it out. Future tense before Start, past tense after.
 *
 * The opened item reads inside the explorer, not in a second dialog: the brief is already one, and a modal on a modal
 * loses the thread. It is the brief's own pattern for an image's details.
 */
export function DesignHandover(props: {
  run: DesignRunView;
  facts?: DesignHandoverFacts;
  /** A picture row's own address: the catalogue's image by name, or a found screen's shot by its id. "" when the chat
      holds no such picture, and the row then shows none rather than a broken one. */
  pictureUrl?(name: string): string;
}) {
  // Keyed by side and item: a run's material is on both sides, and opening it under The Designers must not also open the
  // Creative Director's row.
  const [open, setOpen] = createSignal<string | null>(null);
  const groups = () => handoverGroups(props.run, props.facts ?? {});
  // An item the run no longer carries (the chat took a file off) stops being shown rather than a stale one staying.
  const shown = () => handoverOpen(groups().map((g) => ({ side: g.side, items: g.items })), open());
  const isOpen = (side: DesignHandoverSide["side"], item: DesignHandoverItem) => open() === handoverKey(side, item);
  const openGroup = () => shown()?.side;
  const openItem = () => shown()?.item;
  const picture = (item: DesignHandoverItem) => item.kind === "image" || item.kind === "picture";
  const press = (side: DesignHandoverSide["side"], item: DesignHandoverItem) => setOpen(isOpen(side, item) ? null : handoverKey(side, item));
  return (
    <section class="design-handover" aria-label={HANDOVER_TITLE}>
      <h4 class="design-brief-title">{HANDOVER_TITLE}</h4>
      <For each={groups()}>
        {(group) => (
          <section class="design-handover-group" aria-label={group.title}>
            <p class="list-group-label design-handover-side">{group.title}</p>
            <p class="text-caption text-muted design-handover-tense">{group.tense}</p>
            <Show
              when={group.items.length > 0}
              fallback={<p class="text-caption text-muted design-handover-empty">{group.empty}</p>}
            >
              <ul class="list design-handover-list">
                <For each={group.items}>
                  {(item) => (
                    <li>
                      <button
                        type="button"
                        class="list-row list-row-interactive design-handover-row"
                        classList={{ "list-row-selected": isOpen(group.side, item) }}
                        aria-expanded={isOpen(group.side, item) ? "true" : "false"}
                        aria-label={`${isOpen(group.side, item) ? "Close" : "Read"} ${item.name}: ${handoverMeta(item)}`}
                        title={[item.name, handoverNote(item)].filter(Boolean).join(" · ")}
                        onClick={() => press(group.side, item)}
                      >
                        <span class="list-main">
                          <p class="list-title">{item.name}</p>
                          <p class="list-meta">{handoverMeta(item)}</p>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
            <Show when={openGroup() === group.side && openItem()}>
              {(item) => (
                <div class="design-handover-read" role="group" aria-label={`${item().name}, as it was taken`}>
                  <div class="design-handover-read-head">
                    <span class="design-handover-read-text">
                      <span class="design-brief-title design-handover-read-name" title={item().name}>
                        {item().name}
                      </span>
                      <span class="text-caption text-muted design-handover-read-sub">{handoverSub(item())}</span>
                    </span>
                    <button type="button" class="button button-sm button-ghost" aria-label={`Close ${item().name}`} onClick={() => setOpen(null)}>
                      <Icon name="close" small />
                    </button>
                  </div>
                  <Show when={picture(item()) && (props.pictureUrl?.(item().name) ?? "")}>
                    <img class="design-handover-picture" src={props.pictureUrl!(item().name)} alt={item().name} />
                  </Show>
                  <Show when={handoverNote(item())}>
                    <p class="design-handover-note">{handoverNote(item())}</p>
                  </Show>
                  <Show when={item().text}>
                    <div class="design-handover-text">{item().text}</div>
                  </Show>
                </div>
              )}
            </Show>
          </section>
        )}
      </For>
    </section>
  );
}
