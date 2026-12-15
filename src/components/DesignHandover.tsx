import { createSignal, For, Show } from "solid-js";
import type { DesignHandoverFacts, DesignHandoverItem } from "../../shared/design";
import type { DesignStore } from "../lib/design-store";
import { HANDOVER_TITLE, handoverGroups, handoverMeta, handoverNote, handoverSub } from "../lib/design-handover";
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
export function DesignHandover(props: { run: DesignRunView; store: DesignStore; facts?: DesignHandoverFacts }) {
  const [open, setOpen] = createSignal<DesignHandoverItem | null>(null);
  const groups = () => handoverGroups(props.run, props.facts ?? {});
  const shown = () => open();
  const isOpen = (item: DesignHandoverItem) => shown()?.kind === item.kind && shown()?.name === item.name;
  // An item that left the run (the chat took a file off) stops being shown rather than a stale one staying.
  const opened = () => groups().flatMap((g) => g.items).find((i) => isOpen(i));
  // The group whose list holds the open item: its reader sits under that list, where it was pressed.
  const openGroup = () => groups().find((g) => g.items.some((i) => isOpen(i)))?.side;
  const picture = (item: DesignHandoverItem) => item.kind === "image" || item.kind === "picture";
  const press = (item: DesignHandoverItem) => setOpen(isOpen(item) ? null : item);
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
                        classList={{ "list-row-selected": isOpen(item) }}
                        aria-expanded={isOpen(item) ? "true" : "false"}
                        aria-label={`${isOpen(item) ? "Close" : "Read"} ${item.name}: ${handoverMeta(item)}`}
                        title={[item.name, handoverNote(item)].filter(Boolean).join(" · ")}
                        onClick={() => press(item)}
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
            <Show when={openGroup() === group.side && opened()}>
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
                  <Show when={picture(item())}>
                    <img class="design-handover-picture" src={props.store.api.assetUrl(item().name, "small")} alt={item().name} />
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
