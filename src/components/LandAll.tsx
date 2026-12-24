import { createMemo, createSignal, For, onMount, Show } from "solid-js";
import { ordinal } from "../../shared/merge-queue";
import { landAllDone, landAllLabel, landAllPlan, landAllSaid, landAllWords, moveItem, type LandAllInput, type LandAllItem } from "../lib/land-all";
import { landAll, refusal } from "../lib/merge-queue-client";
import { announce, toast } from "../lib/ui-state";
import { ActionMenu } from "./ActionMenu";
import { BranchCautions } from "./BranchCautions";
import { Icon } from "./ui";

/**
 * Land All in the Worktrees box (the composer's window and the session pane's section): the chat's Ready to land rows as
 * one set, in the order the box lists them. Land All lands them in any order; its ▾ holds Land All in Order, each strict,
 * holding the ones after it. Either opens one confirm listing them 1st, 2nd… with arrows to rearrange, the order in one
 * line, what is said beside each branch's word, and the branches left out with why; its action queues them all or none (merge.add-set, the user's own click).
 */
export function createLandAll(rows: () => readonly LandAllInput[], onChanged?: () => void) {
  const plan = createMemo(() => landAllPlan(rows()));
  /** The confirm open: its order (in order or any), and the list as the user arranged it. */
  const [ask, setAsk] = createSignal<{ strict: boolean } | null>(null);
  const [order, setOrder] = createSignal<LandAllItem[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  let trigger: HTMLElement | undefined;
  const open = (strict: boolean) => {
    setOrder(plan().items);
    setError(null);
    setAsk({ strict });
  };
  const close = (back: boolean) => {
    setAsk(null);
    setError(null);
    if (back) queueMicrotask(() => trigger?.querySelector<HTMLElement>("[data-land-all]")?.focus());
  };
  const move = (i: number, by: -1 | 1) => {
    const next = moveItem(order(), i, by);
    setOrder(next);
    const b = order()[i]?.branch;
    const at = next.findIndex((x) => x.branch === b);
    if (b && at >= 0) announce(`${b} now lands ${ordinal(at + 1)} of ${next.length}.`);
  };
  const run = async () => {
    const a = ask();
    if (!a || busy()) return;
    const items = order();
    setBusy(true);
    setError(null);
    try {
      const r = await landAll(items, { strict: a.strict });
      const no = refusal(r);
      if (no) {
        // All or none: nothing was queued; the confirm stays, naming the branch and why.
        setError(no);
        announce(`Land All refused: ${no}`);
        return;
      }
      const words = landAllDone(items.map((i) => i.branch), a.strict);
      toast(words);
      announce(words);
      close(false);
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return {
    plan,
    /** Land All shows with 2 or more rows Ready to land. */
    shown: () => plan().items.length >= 2,
    ask,
    order,
    busy,
    error,
    open,
    close,
    move,
    run,
    triggerRef: (el: HTMLElement) => (trigger = el),
  };
}
export type LandAllState = ReturnType<typeof createLandAll>;

/** "Land All (3)" and its ▾ with Land All in Order; hidden while its confirm is open. */
export function LandAllButton(props: { state: LandAllState }) {
  const n = () => props.state.plan().items.length;
  return (
    <Show when={props.state.shown() && !props.state.ask()}>
      <div class="button-split wt-queue-split wt-land-all" ref={props.state.triggerRef}>
        <button type="button" class="button button-sm button-primary" data-land-all="" aria-label={`Land all ${n()} ready branches`} disabled={props.state.busy()} onClick={() => props.state.open(false)}>
          {landAllLabel(n())}
        </button>
        <ActionMenu label="More ways to land all" title="More ways to land all" icon="chevron-down" ghost={false} class="button-sm button-primary" menuName="Land All" panelClass="wt-land-menu" returnFocus>
          {(menu) => <menu.Item label="Land All in Order" aria={`Land all ${n()} ready branches in order`} description="Each one holds the ones after it until it lands or you remove it." onRun={() => props.state.open(true)} />}
        </ActionMenu>
      </div>
    </Show>
  );
}

/** Land All's one confirm: the branches 1st, 2nd… with arrows to rearrange, the order line, the ones left out and why. */
export function LandAllConfirm(props: { state: LandAllState }) {
  return (
    <Show when={props.state.ask()}>
      {(a) => <LandAllBox state={props.state} strict={a().strict} />}
    </Show>
  );
}

function LandAllBox(props: { state: LandAllState; strict: boolean }) {
  const s = props.state;
  const words = () => landAllWords(s.order().length, props.strict);
  let box: HTMLDivElement | undefined;
  let primary: HTMLButtonElement | undefined;
  onMount(() => {
    box?.scrollIntoView({ block: "nearest" });
    primary?.focus();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    s.close(true);
  };
  /** The arrow pressed keeps focus once its branch moved (the other arrow at an edge). */
  const moveAndKeep = (i: number, by: -1 | 1, branch: string) => {
    s.move(i, by);
    queueMicrotask(() => {
      const item = box?.querySelector(`[data-item="${CSS.escape(branch)}"]`);
      const same = item?.querySelector<HTMLButtonElement>(by < 0 ? "[data-earlier]" : "[data-later]");
      (same && !same.disabled ? same : item?.querySelector<HTMLButtonElement>(by < 0 ? "[data-later]" : "[data-earlier]"))?.focus();
    });
  };
  return (
    <div class="wt-queue-confirm wt-land-all-confirm" role="group" aria-label={props.strict ? "Land all in order" : "Land all"} ref={box} on:keydown={onKey}>
      <p class="wt-queue-confirm-title">{words().title}</p>
      <p class="text-caption wt-queue-confirm-line">{words().line}</p>
      <ol class="wt-land-all-list" aria-label="Land order">
        <For each={s.order()}>
          {(item, i) => (
            <li class="wt-land-all-item" data-item={item.branch}>
              <span class="text-caption text-muted wt-land-all-place">{ordinal(i() + 1)}</span>
              <span class="text-mono wt-land-all-branch">{item.branch}</span>
              <span class="wt-land-all-move">
                <button type="button" class="button button-sm button-ghost button-icon" data-earlier="" aria-label={`Move ${item.branch} earlier`} title="Earlier" disabled={i() === 0 || s.busy()} onClick={() => moveAndKeep(i(), -1, item.branch)}>
                  <Icon name="chevron-down" class="wt-land-all-up" />
                </button>
                <button type="button" class="button button-sm button-ghost button-icon" data-later="" aria-label={`Move ${item.branch} later`} title="Later" disabled={i() === s.order().length - 1 || s.busy()} onClick={() => moveAndKeep(i(), 1, item.branch)}>
                  <Icon name="chevron-down" />
                </button>
              </span>
            </li>
          )}
        </For>
      </ol>
      <p class="text-caption wt-queue-confirm-order" data-order="">{words().order}</p>
      <For each={landAllSaid(s.order(), s.plan().items)}>
        {(b) => (
          <div class="wt-land-all-said" role="group" aria-label={`Said of ${b.branch}`} data-said={b.branch}>
            <p class="text-mono wt-land-all-branch">{b.branch}</p>
            <BranchCautions cautions={b.cautions} class="text-caption wt-queue-confirm-line" />
          </div>
        )}
      </For>
      <Show when={s.plan().leftOut.length}>
        <div class="wt-land-all-left" data-left-out="">
          <p class="text-caption text-muted">Left out, not ready:</p>
          <ul>
            <For each={s.plan().leftOut}>
              {(l) => (
                <li class="text-caption">
                  <span class="text-mono">{l.branch}</span> · {l.why}
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
      <Show when={s.error()}>{(m) => <p class="list-meta wt-queue-error" role="alert">{m()}</p>}</Show>
      <div class="button-row wt-queue-confirm-act">
        <button type="button" class="button button-sm button-ghost" onClick={() => s.close(true)}>
          Not Yet
        </button>
        <button type="button" class="button button-sm button-primary" ref={primary} disabled={s.busy()} aria-busy={s.busy() ? "true" : undefined} onClick={() => void s.run()}>
          {words().confirm}
        </button>
      </div>
    </div>
  );
}
