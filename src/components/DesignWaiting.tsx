import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type Accessor } from "solid-js";
import type { DesignWaiting } from "../../shared/design";
import type { TranscriptItem } from "../../shared/protocol";
import { HANDOVER_MS, nextHeld, NOTHING_HELD, waitingRows, type Held, type Outbox, type OutboxApi, type WaitingRow } from "../lib/design-outbox";
import { queueRowActions } from "../lib/queue-actions";
import { MessageActions } from "./MessageActions";
import { LookbookMessage } from "./MessageRows";

/** An open chat's waiting messages: what the server lists, this page's own sends, and what each row may do. */
export interface WaitingChat {
  rows(transcript: readonly TranscriptItem[]): WaitingRow[];
  removing: Accessor<readonly string[]>;
  remove(key: string): void;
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
    if (!held().left.length) return;
    const t = setTimeout(() => setTick((n) => n + 1), HANDOVER_MS + 50);
    onCleanup(() => clearTimeout(t));
  });
  createEffect(on(o.waiting, (list) => o.box.settle(list, o.api)));
  return {
    rows: (transcript) => waitingRows(held(), o.box.local(), o.box.own, transcript, o.where, o.box.restored()),
    removing: o.box.removing,
    remove: (key) => void o.box.remove(key, o.api),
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
        const actions = () => (row().canRemove ? queueRowActions({ id: key, state: "queued", text: row().text }, { removing: props.chat.removing(), sharedQueue: [], remove: props.chat.remove }) : []);
        return (
          <div class="message-actions-host">
            <LookbookMessage
              row={{ from: row().by === "coordinator" ? "coordinator" : "you", where: row().where, words: row().text }}
              state={row().state === "sent" ? undefined : (row().state as DesignWaiting["state"])}
              error={row().error}
              time={row().at}
              attachments={row().images.map((x) => ({ path: x.path, name: x.name, mimeType: x.mimeType, available: true, ...(x.size ? { size: x.size } : {}) }))}
            />
            {/* A row with nothing to press keeps the strip's height, so becoming Queued moves nothing. */}
            <Show when={actions().length > 0} fallback={<div class="message-actions message-actions-end" aria-hidden="true" />}>
              <MessageActions label="Actions for your queued message" align="end" items={actions()} />
            </Show>
          </div>
        );
      }}
    </For>
  );
}
