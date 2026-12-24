import { createSignal, For, Show } from "solid-js";
import type { EditMark } from "../../shared/edit-asks";
import { allowEdit, canAllowEdit, editMarksOf, helperRefusalOf } from "../lib/edit-marks";
import { announce, openHelper } from "../lib/ui-state";
import { Icon } from "./ui";

/**
 * Under an edit's card (§app.extensions/edit-refused): the extension that refused it, its reason and Allow Once, or which
 * extension didn't check it and why. The words around the reason are Sova's, and an extension has no say in the button,
 * which stands only while that extension can still refuse edits: once it can't, the refusal stays without it.
 */
export function EditMarks(props: { path: string | undefined; callId: string | undefined; rowId?: string; failed: boolean }) {
  // A refusal is drawn on the edit it stopped alone, never on one that was made.
  return <For each={editMarksOf(props.path, props.callId, props.rowId).filter((m) => m.state === "unchecked" || props.failed)}>{(m) => <Show when={m.state !== "unchecked"} fallback={<p class="toolcard-edit toolcard-note">{`Not checked by ${m.title}: ${m.why ?? "it isn't answering"}.`}</p>}><Refusal mark={m} path={props.path!} /></Show>}</For>;
}

function Refusal(props: { mark: EditMark; path: string }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const press = () => {
    setBusy(true);
    setError(null);
    allowEdit(props.path, props.mark.id)
      .then(() => announce(`Allowed one edit of ${props.mark.file}.`))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div class="toolcard-edit toolcard-refusal" role="group" aria-label={`Refused by ${props.mark.title}`}>
      <div class="toolcard-refusal-text">
        <p class="toolcard-refusal-by">Refused by {props.mark.title}</p>
        <p class="toolcard-refusal-reason">{props.mark.reason}</p>
        <Show when={error()}>
          <p class="field-error" role="alert">
            {error()}
          </p>
        </Show>
      </div>
      <Show when={props.mark.state === "refused"} fallback={<p class="toolcard-note">Allowed once</p>}>
        <Show when={canAllowEdit(props.path, props.mark.ext)}>
          <button type="button" class="button button-sm" disabled={busy()} title={`Let ${props.mark.file} be edited once, by this chat or its helpers.`} onClick={press}>
            Allow Once
          </button>
        </Show>
      </Show>
    </div>
  );
}

/** In the chat that started a helper: the file an extension refused it, and the way to that edit. */
export function HelperRefusalRow(props: { path: string | undefined; rowId: string }) {
  const h = () => helperRefusalOf(props.path, props.rowId);
  return (
    <Show when={h()}>
      {(r) => (
        <div class="info-row" role="note">
          <span class="info-row-text">
            <Icon name="info" small />
            <span>
              {r().title} refused {r().session.name}'s edit of <code>{r().file}</code>
              {r().state === "allowed" ? ". Allowed once" : ""}
            </span>
            <button type="button" class="button button-sm button-ghost" onClick={() => openHelper({ path: props.path!, worker: r().session.open })}>
              Open Helper
            </button>
          </span>
        </div>
      )}
    </Show>
  );
}
