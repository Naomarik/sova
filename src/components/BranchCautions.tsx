// What is said beside a finished branch's word and holds nothing (§chat.worktrees/check-caution, §app.extensions/ready-ask):
// Sova's own caution first, then a line per extension. One list, drawn by one component wherever a branch shows it.
import { createSignal, For, Show, useContext } from "solid-js";
import type { BranchCaution } from "../../shared/ready-asks";
import { cautionLineWords } from "../../shared/ready-asks";
import { ExtensionsContext } from "../lib/reply-place";
import { noTabWords, openTabHere } from "../lib/session-ext-tab";
import { announce, toast } from "../lib/ui-state";

/** Opens the chat's session pane on the extension's tab, at the route its answer named. */
function Details(props: { caution: BranchCaution; onOpened?(): void }) {
  const extensions = useContext(ExtensionsContext);
  const [busy, setBusy] = createSignal(false);
  const open = async () => {
    const { from, route, chat } = props.caution;
    if (busy() || !from || !route || !chat) return;
    setBusy(true);
    const ext = extensions()?.find((e) => e.id === from.id);
    const ok = await openTabHere(ext, route, { session: chat.id, path: chat.path });
    setBusy(false);
    if (ok) return props.onOpened?.();
    const none = noTabWords(from.title, ext);
    toast(none);
    announce(none);
  };
  return (
    <button type="button" class="caution-details" aria-label={`Details from ${props.caution.from!.title}`} aria-busy={busy() ? "true" : undefined} onClick={() => void open()}>
      Details
    </button>
  );
}

/** The word says it; the hue only helps. `cut`: where the line is cut short, a long title is, never what it says. */
function Words(props: { caution: BranchCaution; cut?: boolean }) {
  const w = () => cautionLineWords(props.caution);
  const title = () => (props.cut ? (props.caution.from?.title ?? "") : "");
  return (
    <>
      <span classList={{ "text-warn": w().warn }}>
        <Show when={title()}>{(t) => <span class="psess-why-title">{t()}</span>}</Show>
        {w().lead.slice(title().length)}
      </span>
      {w().rest}
    </>
  );
}

/**
 * The lines, in order. `row`: as a branch column's spans, else paragraphs of `class`. `details`: an answer that names a
 * route opens it; `onOpened` runs once it did (a dialog closes).
 */
export function BranchCautions(props: { cautions?: readonly BranchCaution[]; class?: string; row?: boolean; details?: boolean; onOpened?(): void }) {
  const opens = (c: BranchCaution) => !!props.details && !!c.route && !!c.from && !!c.chat;
  return (
    <For each={props.cautions ?? []}>
      {(c) => (
        <Show
          when={props.row}
          fallback={
            <p class={props.class ?? "list-meta wt-queue-reason"} data-caution={c.state}>
              <Words caution={c} />
              <Show when={opens(c)}>
                {" "}
                <Details caution={c} onOpened={props.onOpened} />
              </Show>
            </p>
          }
        >
          <span class="psess-why" data-caution={c.state} title={((w) => w.lead + w.rest)(cautionLineWords(c))}>
            <Words caution={c} cut />
          </span>
          <Show when={opens(c)}>
            <Details caution={c} onOpened={props.onOpened} />
          </Show>
        </Show>
      )}
    </For>
  );
}
