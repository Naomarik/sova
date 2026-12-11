import { createSignal, For, Show } from "solid-js";
import { switchMergeQueue } from "../../lib/api";
import { requestListRefresh } from "../../lib/list-refresh";
import { noteMergeChanged } from "../../lib/merge-queue-client";
import { switchedWords, switchRefusal, SWITCH_TAG, turnOffWords, type InLine } from "../../lib/queue-switch";
import { announce, toast } from "../../lib/ui-state";
import { Toggle } from "../form";

/**
 * One press of a project's merge queue switch, kept on this computer: turning it off with branches in line asks first
 * (what's in line, then what stays), and only the confirm sends it again. Each change re-reads every place that shows
 * the queue at once (§app.merge-queue/served): the rows, the composer's control, the session list and the tab.
 */
export function createQueueSwitch(projectId: () => string, onChanged?: () => void) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [asking, setAsking] = createSignal<InLine | null>(null);
  const flip = async (on: boolean, confirm = false) => {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await switchMergeQueue(projectId(), on, confirm);
      setAsking(null);
      const m = switchedWords(r);
      toast(m);
      announce(m);
      noteMergeChanged();
      requestListRefresh();
      onChanged?.();
    } catch (err) {
      const no = switchRefusal(err);
      if (no.kind === "confirm") setAsking(no.inLine);
      else {
        setAsking(null);
        setError(no.message);
        announce(no.message);
      }
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, asking, flip, cancel: () => setAsking(null) };
}
export type QueueSwitchState = ReturnType<typeof createQueueSwitch>;

/** The turn-off confirm: what's in line and what stays, the branches named, then Cancel and Turn Off Queue (outlined:
    it is the destructive one; focus starts on Cancel). */
export function TurnOffConfirm(props: { sw: QueueSwitchState }) {
  return (
    <Show when={props.sw.asking()}>
      {(n) => {
        const w = () => turnOffWords(n());
        return (
          <div
            class="mqs-confirm mqs-switch-confirm"
            role="group"
            aria-label="Confirm turning off the merge queue"
            on:keydown={(e: KeyboardEvent) => {
              if (e.key !== "Escape" || e.defaultPrevented) return;
              e.preventDefault();
              e.stopPropagation();
              props.sw.cancel();
            }}
          >
            <p class="text-body">{w().title}</p>
            <p class="text-caption">{w().line}</p>
            <Show when={w().requests}>{(r) => <p class="text-caption">{r()}</p>}</Show>
            <Show when={w().branches.length}>
              <ul class="mqs-confirm-list">
                <For each={w().branches}>{(b) => <li class="text-mono">{b}</li>}</For>
              </ul>
            </Show>
            <div class="button-row">
              <button type="button" class="button button-sm button-ghost" ref={(el) => queueMicrotask(() => el.isConnected && el.focus())} onClick={() => props.sw.cancel()}>
                Cancel
              </button>
              <button type="button" class="button button-sm button-destructive" disabled={props.sw.busy()} onClick={() => void props.sw.flip(false, true)}>
                {props.sw.busy() ? "Turning Off…" : w().confirm}
              </button>
            </div>
          </div>
        );
      }}
    </Show>
  );
}

/** Settings → Merge Queue's switch, in the project's head: On or Off, tagged This computer, its confirm under it. */
export function QueueSwitchRow(props: { projectId: string; on: boolean; onChanged?(): void }) {
  const sw = createQueueSwitch(() => props.projectId, props.onChanged);
  return (
    <div class="mqs-switch">
      <div class="mqs-row mqs-switch-row">
        <span class="mqs-label">Merge queue</span>
        <span class="mqs-value">
          <Toggle switch label={props.on ? "On" : "Off"} ariaLabel="Merge queue for this project" checked={props.on} disabled={sw.busy() || !!sw.asking()} onChange={(on, el) => {
            // The switch moves only once the server says so (a confirm, a refusal).
            el.checked = props.on;
            void sw.flip(on);
          }} />
        </span>
        <span class="mqs-end">
          <span class="chip mqs-tag">{SWITCH_TAG}</span>
        </span>
      </div>
      <TurnOffConfirm sw={sw} />
      <Show when={sw.error()}>{(m) => <p class="field-error" role="alert">{m()}</p>}</Show>
    </div>
  );
}

/** The off line's Turn On, on the project's Merge Queue tab. */
export function TurnOnButton(props: { projectId: string; onChanged?(): void; primary?: boolean }) {
  const sw = createQueueSwitch(() => props.projectId, props.onChanged);
  return (
    <span class="setup-chat-act">
      <button type="button" class={`button button-sm${props.primary ? " button-primary" : ""}`} aria-label="Turn on the merge queue" aria-busy={sw.busy() ? "true" : undefined} disabled={sw.busy()} onClick={() => void sw.flip(true)}>
        {sw.busy() ? "Turning On…" : "Turn On"}
      </button>
      <Show when={sw.error()}>{(m) => <span class="field-error" role="alert">{m()}</span>}</Show>
    </span>
  );
}
