/**
 * Settings kit buttons and confirms: ButtonRow (a declared action's opener and its inline confirm, item 65), the
 * confirm group ConfirmBox drawn by it and by RowConfirm (item 142), the confirm's offered options ConfirmOptions,
 * and the helper confirmActionOf for an action shown inside another's confirm. Own module (not the shared page
 * chunk): only screens that draw a button or confirm carry it.
 */
import { createSignal, For, Show, useContext, type JSX } from "solid-js";
import type {
  ActionBinding,
  ButtonBinding,
  ButtonRowProps,
  ConfirmAnswer,
  ConfirmAsk,
  ConfirmOptionAsk,
  ConfirmQuestion,
} from "../../../shared/settings-kit";
import type { ConfirmGate } from "../../../shared/settings/declare";
import { actionLook, fillConfirmName } from "../../lib/settings-kit/action-state";
import { Icon } from "../ui";
import type { IconName } from "../../lib/icon-names";
import { TextField } from "./index";
import { checkboxChange, PageReading, readLineId } from "./rows";


/** A confirm option's props: the action whose question is open, the options offered, and their values. */
export interface ConfirmOptionsProps {
  /** The action's id: each option's mark is `<id>#<key>` (EXT-069: `extensions.remove#delete-data`). */
  id: string;
  /** The options the ask offered (ConfirmOptionAsk: key, label, default). */
  options: readonly ConfirmOptionAsk[];
  /** Each option's value by key; a key left out is its `default`. */
  values: Readonly<Record<string, boolean>>;
  /** A checkbox changed. */
  onChange(key: string, on: boolean): void;
  /** While the action runs or the screen is busy: the boxes wait. */
  disabled?: boolean;
}

/**
 * The checkboxes a button's confirm asks beside its question. ButtonRow draws them inline, and a screen that shows
 * its own confirm draws them the same way (its `ask` answers `{ yes, options }` from them), so no rebuilt screen
 * draws a raw checkbox. Each is labelled with its declared words, inside `<label class="confirm-option">` carrying
 * `data-item="<action id>#<key>"`, checked by `default` (or the value given).
 */
export function ConfirmOptions(props: ConfirmOptionsProps): JSX.Element {
  return (
    <Show when={props.options.length}>
      <div class="confirm-options">
        <For each={props.options}>
          {(o) => (
            <label class="confirm-option" data-item={`${props.id}#${o.key}`}>
              <input
                type="checkbox"
                checked={props.values[o.key] ?? o.default}
                aria-disabled={props.disabled ? "true" : undefined}
                onClick={(e) => props.disabled && e.preventDefault()}
                onChange={(e) =>
                  void checkboxChange(e.currentTarget, props.values[o.key] ?? o.default, props.disabled === true, () => props.onChange(o.key, e.currentTarget.checked))
                }
              />
              <span class="confirm-option-label">{o.label}</span>
            </label>
          )}
        </For>
      </div>
    </Show>
  );
}


/**
 * A button row's extra declared action inside an open confirm (item 65: General's "Read Their Notes"): drawn as its
 * own ButtonRow with its own mark and label from its declaration; its own ask is skipped (it runs where the confirm
 * already is), and it is off while it or the confirm's action runs.
 */
function confirmActionOf(binding: ActionBinding, parent: ButtonBinding): ActionBinding {
  return {
    decl: binding.decl,
    press: () => binding.press(async () => true),
    running: () => binding.running(),
    error: () => binding.error(),
    disabled: () => binding.disabled() ?? (parent.running() ? "Saving…" : null),
    asking: () => binding.asking(),
    typed: () => binding.typed(),
    input: (raw: string) => binding.input(raw),
  };
}

/**
 * One confirm group, drawn by a ButtonRow's inline confirm and by a row-raised confirm (RowConfirm, item 142): the
 * question's lines, the gate's input (item 110), the declared options' checkboxes (item 62), the yes and Cancel
 * buttons, and an optional declared action inside it (confirmAction). Marks: the group `<id>#<question part>` (default
 * "confirm"), yes `<id>#<yes part>` (default "now"), Cancel `<id>#<cancel part>` (default "cancel"), an optional wrapper
 * around the buttons `<id>#<actions part>`; the gate input `<id>#input`.
 */
export interface ConfirmBoxParts {
  question?: string;
  yes?: string;
  cancel?: string;
  actions?: string;
}

export interface ConfirmBoxProps {
  /** The declaration's id: every mark starts with it. */
  id: string;
  /** What is asked now: the question (one line or several), offered options, gate and declared name. */
  ask: ConfirmAsk;
  /** The yes button's visible words (the action's label, a placement's confirm word, a row's judge word). */
  confirmLabel: string;
  /** The Cancel button's words; left out, "Cancel". */
  cancelLabel?: string;
  /** The group's accessible name (already resolved from placement or declaration). */
  groupName: string;
  parts?: ConfirmBoxParts;
  /** The gate's text now and its input handler (item 110). */
  typed?: string;
  onTyped?: (raw: string) => void;
  /** Off while the action runs (the yes waits, its presses ignored). */
  busy?: boolean;
  /** A declared action drawn inside the confirm (ButtonRow's confirmAction). */
  renderExtra?: () => JSX.Element;
  extraBeforeCancel?: boolean;
  /** Answered: yes with every option's value and the gate's text; false on Cancel. */
  onAnswer(answer: ConfirmAnswer): void;
}

export function ConfirmBox(props: ConfirmBoxProps): JSX.Element {
  const a = props.ask;
  const [chosen, setChosen] = createSignal<Readonly<Record<string, boolean>>>({});
  const gateOpen = (): boolean => a.gate !== undefined && (props.typed ?? "") !== a.gate.word;
  const reply = (yes: boolean) => {
    if (props.busy) return;
    if (yes && gateOpen()) return;
    props.onAnswer(yes ? { yes: true, options: Object.fromEntries(a.options.map((o) => [o.key, chosen()[o.key] ?? o.default])), ...(a.gate ? { typed: props.typed ?? "" } : {}) } : false);
  };
  return (
    <div class="confirm" role="group" aria-label={props.groupName} data-item={`${props.id}#${props.parts?.question ?? "confirm"}`}>
      <For each={typeof a.question === "string" ? [a.question] : a.question}>{(line) => <p>{line}</p>}</For>
      <Show when={a.gate}>
        {(g) => (
          <div data-item={`${props.id}#input`}>
            <TextField
              id={`${props.id}-gate`}
              label={g().label}
              value={props.typed ?? ""}
              onInput={(v) => {
                if (!props.busy) props.onTyped?.(v);
              }}
              aria-disabled={props.busy ? "true" : undefined}
              readOnly={props.busy ? true : undefined}
            />
          </div>
        )}
      </Show>
      <ConfirmOptions
        id={props.id}
        options={a.options}
        values={chosen()}
        onChange={(key, on) => setChosen((c) => ({ ...c, [key]: on }))}
        disabled={props.busy}
      />
      <div class="confirm-actions" data-item={props.parts?.actions !== undefined ? `${props.id}#${props.parts.actions}` : undefined}>
        <button
          type="button"
          class="button"
          data-item={`${props.id}#${props.parts?.yes ?? "now"}`}
          disabled={gateOpen()}
          aria-disabled={props.busy || gateOpen() ? "true" : undefined}
          onClick={() => reply(true)}
        >
          {props.confirmLabel}
        </button>
        <Show when={props.extraBeforeCancel === true}>{props.renderExtra?.()}</Show>
        <button type="button" class="button button-ghost" data-item={`${props.id}#${props.parts?.cancel ?? "cancel"}`} onClick={() => reply(false)}>
          {props.cancelLabel ?? "Cancel"}
        </button>
      </div>
      <Show when={props.extraBeforeCancel !== true}>{props.renderExtra?.()}</Show>
    </div>
  );
}

/**
 * A button: its declared label, pressed through the binding (which asks the declaration's question
 * first, through the inline confirm below, with its declared options beside it), saying when it is
 * running, why it can't be pressed, and why the last press failed.
 */
export function ButtonRow(props: ButtonRowProps) {
  const action: ButtonBinding = props.action;
  const id = action.decl.id;
  let answer: ((reply: ConfirmAnswer) => void) | null = null;
  // The open confirm lives on the binding (item 65): createAction sets asking() before calling this ask, clears it on
  // the answer, a cancel and the visit's end; a named state opens it by calling action.press with an ask that waits.
  const ask = (_q: ConfirmQuestion, _options: readonly ConfirmOptionAsk[], _gate?: ConfirmGate) =>
    new Promise<ConfirmAnswer>((resolve) => {
      answer = resolve;
    });
  // While its page reads and it is off, it waits as a field row does: it names the page's one "Not read yet." line,
  // draws no why line of its own, and its row is busy until the read ends.
  const page = useContext(PageReading);
  const reading = () => page !== null && page.reading() && action.disabled() !== null;
  const reason = () => action.disabled();
  const why = () => (reading() ? null : reason());
  const whyId = `action-${id}-why`;
  // What it says while it runs, and whether the screen leaves it out now (createAction's options).
  const look = actionLook(action);
  // Its visible words (item 82: a per-placement label), its accessible name (item 78: a per-row name) and its look
  // (item 90: base.css classes only; item 142 adds "primary"). Read on each render, so a view's live label words change.
  const label = (): string => props.label ?? declared.label;
  const name = (): string => props.name ?? label();
  const declared = action.decl as unknown as { label: string; icon?: string; iconSmall?: boolean; size?: "sm"; look?: "destructive" | "quiet" | "primary" };
  const icon = (): string | undefined => props.icon ?? declared.icon;
  const iconSmall = (): boolean => props.iconSmall ?? declared.iconSmall ?? false;
  const lookClass = (): string => {
    const l = props.look ?? declared.look;
    return `${l === "destructive" ? " button-destructive" : l === "quiet" ? " button-ghost" : l === "primary" ? " button-primary" : ""}${(props.size ?? declared.size) === "sm" ? " button-sm" : ""}`;
  };
  // Item 142: a button off for a declared reason may opt to stay focusable (aria-disabled, the reason described, presses
  // ignored as item 119 does); left out, it keeps the native disabled attribute.
  const focusableOff = (): boolean => props.focusableWhenDisabled === true && reason() !== null;
  return (
    <Show when={!look.hidden()}>
      <div class="field row-button" data-row={id} data-item={id} data-error-placement={props.errorPlacement} aria-busy={reading() ? "true" : undefined}>
        <div class="cluster">
          <button
            type="button"
            class={`button${lookClass()}`}
            data-item={props.part ? `${id}#${props.part}` : undefined}
            title={props.title}
            aria-label={props.name}
            disabled={reason() !== null && !focusableOff()}
            aria-disabled={focusableOff() || (reason() === null && action.running()) ? "true" : undefined}
            aria-busy={action.running() ? "true" : undefined}
            aria-describedby={[reading() && readLineId(page!.screen), why() && whyId].filter(Boolean).join(" ") || undefined}
            onClick={() => {
              if (reason() === null && !action.running()) void action.press(ask);
            }}
          >
            <Show when={icon()}>{(name) => <Icon name={name() as IconName} small={iconSmall()} />}</Show>
            {icon() !== undefined ? " " : null}
            {action.running() && look.busy ? look.busy : label()}
          </button>
        </div>
        <Show when={props.hint}>
          <span class="field-hint row-hint">{props.hint}</span>
        </Show>
        <Show when={action.asking()}>
          {(a) => {
            const parts = () => props.confirmCopy?.parts;
            // Item 131: the confirm group's accessible name — this placement's plain-data name (its {…} filled from the
            // action's values), else the declaration's filled confirmName, else `${name}?` as before.
            const groupName = (): string => {
              const own = props.confirmCopy?.name;
              if (own !== undefined) return fillConfirmName(action, own);
              const declared = a().name;
              return declared !== undefined ? declared : `${name()}?`;
            };
            const Extra = () => <Show when={props.confirmAction}>{(ca) => <ButtonRow action={confirmActionOf(ca(), action)} />}</Show>;
            return (
              <ConfirmBox
                id={id}
                ask={a()}
                confirmLabel={props.confirmCopy?.confirm ?? label()}
                cancelLabel={props.confirmCopy?.cancel}
                groupName={groupName()}
                parts={parts()}
                typed={action.typed()}
                onTyped={(raw) => {
                  if (!action.running()) action.input(raw);
                }}
                busy={action.running()}
                renderExtra={props.confirmAction ? Extra : undefined}
                extraBeforeCancel={props.confirmActionBeforeCancel === true}
                onAnswer={(reply) => {
                  const resolve = answer;
                  answer = null;
                  resolve?.(reply);
                }}
              />
            );
          }}
        </Show>
        {/* Item 161: errorPlacement "slot" leaves the failure to the screen's ActionErrorSlot (marked <id>#error). */}
        <Show when={props.errorPlacement === "slot" ? null : action.error()}>
          {(err) => (
            <span class="field-error" role="alert">
              {err().message}
            </span>
          )}
        </Show>
        <Show when={why()}>
          {(w) => (
            <span class="visually-hidden row-why" id={whyId}>
              {w()}
            </span>
          )}
        </Show>
      </div>
    </Show>
  );
}
