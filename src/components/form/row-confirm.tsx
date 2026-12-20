/**
 * Settings kit (item 142): a declared confirm with no opener, drawn while its binding asks — Keyboard's judged key
 * confirm, raised by KeyRecorderRow from keyboard.sets' `confirmBy` (recordingQuestion). The same confirm group and
 * marks as a ButtonRow's inline confirm (ConfirmBox): the group `<id>#<question part>` (default "confirm"), the yes
 * button `<id>#<yes part>` (default "now"), Cancel `<id>#<cancel part>` (default "cancel"), an optional wrapper around
 * the buttons `<id>#<actions part>` (Keyboard's taken-key confirm marks it `swap`), the question's lines, options and
 * gate. Own module (not the shared page chunk): a screen's own module imports it, so only screens that raise such a
 * confirm carry it.
 */
import { Show, type JSX } from "solid-js";
import type { RowConfirmBinding, RowConfirmCopy } from "../../../shared/settings-kit";
import { fillConfirmName } from "../../lib/settings-kit/action-state";
import { ConfirmBox } from "./button-row";

export interface RowConfirmProps {
  /** The declaration's confirm, made by createRowConfirm (keyboard.sets' confirmBy). */
  binding: RowConfirmBinding;
  /** The yes button's visible words, read each render ("Use It Anyway", "Reset Anyway", "Swap Keys", "Use It Here"). */
  confirmLabel: string;
  /** Words and part names, as a ButtonRow's confirmCopy (`cancel`, the group's `name`, and the marks' `parts`). */
  copy?: RowConfirmCopy;
  /** The fallback group name (`${name}?`) when neither copy.name nor the declaration's confirmName names it; left out, the declaration's label. */
  name?: string;
}

export function RowConfirm(props: RowConfirmProps): JSX.Element {
  const b = props.binding;
  const groupName = (): string => {
    const own = props.copy?.name;
    if (own !== undefined) return fillConfirmName(b, own);
    const declared = b.asking()?.name;
    if (declared !== undefined) return declared;
    return `${props.name ?? b.decl.label}?`;
  };
  return (
    <Show when={b.asking()}>
      {(ask) => (
        <ConfirmBox
          id={b.decl.id}
          ask={ask()}
          confirmLabel={props.confirmLabel}
          cancelLabel={props.copy?.cancel}
          groupName={groupName()}
          parts={props.copy?.parts}
          typed={b.typed()}
          onTyped={(raw) => b.input(raw)}
          busy={false}
          onAnswer={(reply) => b.answer(reply)}
        />
      )}
    </Show>
  );
}
