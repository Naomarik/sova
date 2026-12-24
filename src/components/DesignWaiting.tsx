import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type Accessor } from "solid-js";
import type { DesignWaiting } from "../../shared/design";
import type { TranscriptItem } from "../../shared/protocol";
import { nextHeld, NOTHING_HELD, waitingRows, type Held, type Outbox, type OutboxApi, type WaitingRow } from "../lib/design-outbox";
import { queueRowActions } from "../lib/queue-actions";
import { MessageActions } from "./MessageActions";
import { LookbookMessage } from "./MessageRows";

/** An open chat's waiting messages: what the server lists, this page's own sends, and what each row may do. */
export interface WaitingChat {
  rows(transcript: readonly TranscriptItem[]): WaitingRow[];
  removing: Accessor<readonly string[]>;
  remove(row: WaitingRow): void;
  sends: Accessor<number>;
}

/** Follows one target's list while its chat is on screen, and puts back in its box what couldn't be delivered. */
export function createWaitingChat(o: { box: Outbox; api: OutboxApi; waiting: Accessor<readonly DesignWaiting[]>; where: DesignWaiting["where"] }): WaitingChat {
  const [tick, setTick] = createSignal(0);
  const held = createMemo<Held>((prev) => {
    tick();
    return nextHeld(prev, o.waiting(), { takenBack: o.box.takenBack, own: o.box.own, now: Date.now() });
  }, NOTHING_HELD);
  // One that left and never shows in the transcript goes after a while.
  createEffect(() => {
    const next = Math.min(...held().left.map((x) => x.until));
    if (next === Infinity) return;
    const t = setTimeout(() => setTick((n) => n + 1), Math.max(0, next - Date.now()) + 50);
    onCleanup(() => clearTimeout(t));
  });
  createEffect(
    on(o.waiting, (list) => {
      let t: ReturnType<typeof setTimeout> | undefined;
      const settle = () => {
        const again = o.box.settle(list, o.api);
        if (again !== null) t = setTimeout(settle, again);
      };
      settle();
      onCleanup(() => clearTimeout(t));
    }),
  );
  return {
    rows: (transcript) => waitingRows(held(), o.box.local(), o.box.own, transcript, o.where, o.box.restored()),
    removing: o.box.removing,
    remove: (row) => void o.box.remove(row.key, o.api, { undelivered: row.state === "undelivered" }),
    sends: o.box.sends,
  };
}

/** The waiting messages under a Lookbook chat's transcript, each as its sent row will read, with where it stands. */
export function DesignWaitingRows(props: { rows: readonly WaitingRow[]; chat: WaitingChat }) {
  // Keyed by message: a row changes its words in place as it goes from Sending… to Queued.
  const keys = createMemo(() => props.rows.map((r) => r.key), undefined, { equals: (a, b) => a.length === b.length && a.every((k, i) => k === b[i]) });
  return (
    <For each={keys()}>
      {(key) => {
        const row = createMemo<WaitingRow>((prev) => props.rows.find((r) => r.key === key) ?? prev, props.rows.find((r) => r.key === key)!);
        const actions = () => {
          if (!row().canRemove) return [];
          const items = queueRowActions({ id: key, state: "queued", text: row().text }, { removing: props.chat.removing(), sharedQueue: [], remove: () => props.chat.remove(row()) });
          return row().state === "undelivered" || row().by !== "user" ? items.map((i) => ({ ...i, label: "Remove this message" })) : items;
        };
        return (
          <div class="message-actions-host">
            <LookbookMessage
              row={{ from: row().by === "coordinator" ? "coordinator" : "you", where: row().where, words: row().text }}
              state={row().state}
              error={row().error}
              time={row().at}
              attachments={row().images.map((x) => ({ path: x.path, name: x.name, mimeType: x.mimeType, available: true, ...(x.size ? { size: x.size } : {}) }))}
            />
            {/* A row with nothing to press keeps the strip's height, so becoming Queued moves nothing. */}
            <Show when={actions().length > 0} fallback={<div class="message-actions message-actions-end" aria-hidden="true" />}>
              <MessageActions label={row().state === "undelivered" ? "Actions for this message" : row().by === "user" ? "Actions for your queued message" : "Actions for this queued message"} align="end" items={actions()} />
            </Show>
          </div>
        );
      }}
    </For>
  );
}
