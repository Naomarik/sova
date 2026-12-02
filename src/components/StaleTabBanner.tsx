import { Show } from "solid-js";
import { STALE_BUILD_NOTE, type HelloChange } from "../lib/mesh";
import { Banner } from "./ui";

/**
 * The stale-tab banner: the host answering this tab is not the one that loaded it, or serves a
 * different Sova. A different protocol can't be worked around, so it has no Dismiss; another build
 * or a new host is information, and the tab keeps working. Every tab shows it, mesh on or off, in
 * the same words.
 */
export function StaleTabBanner(props: { change: HelloChange; onDismiss(): void }) {
  const c = () => props.change;
  const reload = (
    <button type="button" class="button button-sm button-primary" onClick={() => location.reload()}>
      Reload Tab
    </button>
  );
  return (
    <div class="stale-tab">
      <Show
        when={!c().protocol}
        fallback={
          <Banner
            tone="warn"
            title="This tab is older than the Sova answering it."
            body={`${c().host ? `The front door moved it to ${c().host!.to}, which` : "The host"} runs a different version, so this tab can't talk to it reliably. Reload to continue; your sessions are unchanged.`}
            action={reload}
          />
        }
      >
        <Banner
          tone="info"
          title={c().host ? `You're now on ${c().host!.to}.` : "A newer Sova is available."}
          body={
            <>
              <Show when={c().host}>
                {(h) => (
                  <>
                    The front door moved this tab from {h().from}. Every session still lives on the host that made it, and opens from
                    here while that host answers.{" "}
                  </>
                )}
              </Show>
              <Show when={c().build}>{STALE_BUILD_NOTE}</Show>
            </>
          }
          action={
            <span class="cluster">
              <Show when={c().build}>{reload}</Show>
              <button type="button" class="button button-sm button-ghost" onClick={() => props.onDismiss()}>
                Dismiss
              </button>
            </span>
          }
        />
      </Show>
    </div>
  );
}
