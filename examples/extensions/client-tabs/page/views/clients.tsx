// Client Tabs, the drawing: a row per client with a dot for each session, further right the more recently it was
// used. A press on a row picks that client's tab, a second press goes back to All. Sova builds this file itself and
// runs it in its sealed box: no network, and only this extension's own data and choices.
import { createSignal, For, Index, Show } from "solid-js";
import { listTop, mount } from "sova:list-top";

type Data = { days: number; clients: { id: string; name: string; days: number[] }[] };

const [refused, setRefused] = createSignal("");
const chosen = () => listTop.choices().client;
const choose = (id: string) =>
  listTop.choose("client", chosen() === id ? "all" : id).then(
    () => setRefused(""),
    (err) => setRefused(err.message),
  );

mount(() => (
  <>
    <style>{`
      .row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 0; height: 32px; padding: 0 6px; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
      .row[aria-pressed="true"] { background: var(--color-sunken); font-weight: 600; }
      .name { flex: 0 0 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .line { position: relative; flex: 1; height: 1px; margin-right: 6px; background: var(--color-border-strong); }
      .dot { position: absolute; top: -4px; width: 8px; height: 8px; margin-left: -4px; border-radius: 50%; background: var(--color-accent); opacity: 0.7; }
      .ends { display: flex; justify-content: space-between; height: 24px; padding: 0 12px 0 98px; font-size: 11px; line-height: 24px; color: var(--color-ink-2); }
    `}</style>
    {/* Index, not For: new data then redraws in place, so a row keeps the keyboard's focus. */}
    <Index each={listTop.data<Data>().clients}>
      {(c) => (
        <button type="button" class="row" aria-pressed={chosen() === c().id} onClick={() => choose(c().id)}>
          <span class="name">{c().name}</span>
          <span class="line">
            <For each={c().days}>{(d) => <span class="dot" style={{ left: `${100 - (d / listTop.data<Data>().days) * 100}%` }} />}</For>
          </span>
        </button>
      )}
    </Index>
    <div class="ends" role="status">
      <Show when={refused()} fallback={<><span>{listTop.data<Data>().days} days ago</span><span>Now</span></>}>
        {refused()}
      </Show>
    </div>
  </>
));
