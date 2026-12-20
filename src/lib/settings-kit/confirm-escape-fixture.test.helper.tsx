// Fixture for item 187's DOM tests (src/lib/settings-kit-confirm-escape.test.ts): mounts each confirm kind through the kit's
// real components — a ButtonRow's inline ConfirmBox, ConfirmOptions inside that ConfirmBox and drawn directly in a
// screen's own confirm (Extensions' shape), a RowConfirm, and two open ConfirmBoxes at once for the stack.
// Test-only: the app imports nothing from here.
import { createSignal, Show } from "solid-js";
import type { ButtonBinding, ConfirmAnswer, RowConfirmBinding } from "../../../shared/settings-kit";
import { ButtonRow, ConfirmBox, ConfirmOptions } from "../../components/form/button-row";
import { RowConfirm } from "../../components/form/row-confirm";

const OPTIONS = [{ key: "delete-data", label: "Also delete its data", default: false }] as const;

const yesOf = (reply: ConfirmAnswer): boolean => (typeof reply === "boolean" ? reply : reply.yes);

/** A ButtonRow over its binding: its opener button and the inline ConfirmBox (with options when declared). */
export function ButtonRowMount(props: { action: ButtonBinding }) {
  return <ButtonRow action={props.action} />;
}

/** One ConfirmBox opened by an outside button, closing again through its own answer (as a ButtonRow's does). */
export function ConfirmBoxMount(props: { onAnswer: (yes: boolean) => void }) {
  const [open, setOpen] = createSignal(false);
  return (
    <div class="harness">
      <button type="button" class="button" data-item="probe.opener" onClick={() => setOpen(true)}>
        Open
      </button>
      <Show when={open()}>
        <ConfirmBox
          id="probe.confirm"
          ask={{ question: "Open the confirm?", options: [] }}
          confirmLabel="Do It"
          groupName="Open the confirm?"
          onAnswer={(reply) => {
            setOpen(false);
            props.onAnswer(yesOf(reply));
          }}
        />
      </Show>
    </div>
  );
}

/** Extensions' own confirm shape: a confirm group around a DIRECTLY drawn ConfirmOptions, its destructive button and Keep. */
export function DirectOptionsMount(props: { onDestroy?: () => void; onCancel?: () => void }) {
  const [open, setOpen] = createSignal(false);
  const [chosen, setChosen] = createSignal<Readonly<Record<string, boolean>>>({});
  return (
    <div class="harness">
      <button type="button" class="button" data-item="extensions.remove" onClick={() => setOpen(true)}>
        Remove
      </button>
      <Show when={open()}>
        <div class="confirm exts-confirm" role="group" aria-label="Remove Notes">
          <p class="mcp-line" data-item="extensions.remove#confirm">
            Remove Notes?
          </p>
          <ConfirmOptions
            id="extensions.remove"
            options={OPTIONS as never}
            values={chosen()}
            onChange={(key, on) => setChosen((c) => ({ ...c, [key]: on }))}
          />
          <div class="button-row exts-confirm-actions">
            <button
              type="button"
              class="button button-destructive"
              data-item="extensions.remove#confirm-button"
              onClick={() => {
                setOpen(false);
                props.onDestroy?.();
              }}
            >
              Remove Notes
            </button>
            <button
              type="button"
              class="button button-sm button-ghost"
              data-item="extensions.remove#keep"
              onClick={() => {
                setOpen(false);
                props.onCancel?.();
              }}
            >
              Keep
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}

/** A row's opener button and the RowConfirm it raises over a binding (Keyboard's judged-key confirm). */
export function RowConfirmMount(props: { binding: RowConfirmBinding; onAnswer?: (reply: ConfirmAnswer) => void }) {
  const [asked, setAsked] = createSignal(false);
  return (
    <div class="harness">
      <button
        type="button"
        class="button"
        data-item="keyboard.sets#entry"
        onClick={() => {
          setAsked(true);
          void props.binding.ask("Swap, and Archive takes Alt+Y.").then((reply) => props.onAnswer?.(reply));
        }}
      >
        Record
      </button>
      <Show when={asked()}>
        <RowConfirm binding={props.binding} confirmLabel="Swap Keys" />
      </Show>
    </div>
  );
}

/** Two ConfirmBoxes open at once (the stack): the second drawn is the latest/innermost open confirm. */
export function TwoConfirmsMount(props: { onFirst: (yes: boolean) => void; onSecond: (yes: boolean) => void }) {
  const [first, setFirst] = createSignal(false);
  const [second, setSecond] = createSignal(false);
  return (
    <div class="harness">
      <button
        type="button"
        class="button"
        data-item="probe.opener"
        onClick={() => {
          setFirst(true);
          setSecond(true);
        }}
      >
        Open Both
      </button>
      <Show when={first()}>
        <ConfirmBox
          id="probe.first"
          ask={{ question: "First?", options: [] }}
          confirmLabel="First Yes"
          groupName="First?"
          onAnswer={(reply) => {
            setFirst(false);
            props.onFirst(yesOf(reply));
          }}
        />
      </Show>
      <Show when={second()}>
        <ConfirmBox
          id="probe.second"
          ask={{ question: "Second?", options: [] }}
          confirmLabel="Second Yes"
          groupName="Second?"
          onAnswer={(reply) => {
            setSecond(false);
            props.onSecond(yesOf(reply));
          }}
        />
      </Show>
    </div>
  );
}
