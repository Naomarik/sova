/**
 * Settings kit buttons and confirms: ButtonRow (a declared action's opener and its inline confirm, item 65), the
 * confirm group ConfirmBox drawn by it and by RowConfirm (item 142), the confirm's offered options ConfirmOptions,
 * and the helper confirmActionOf for an action shown inside another's confirm. Own module (not the shared page
 * chunk): only screens that draw a button or confirm carry it.
 */
import { createContext, createEffect, createSignal, For, onCleanup, onMount, Show, useContext, type JSX } from "solid-js";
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
import { registerConfirmEscape } from "../../lib/settings-kit/confirm-escape";
import { Icon } from "../ui";
import type { IconName } from "../../lib/icon-names";
import { TextField } from "./index";
import { PageReading, checkboxChange, readLineId } from "./rows";

/** A ConfirmOptions drawn inside a ConfirmBox is part of that confirm: the ConfirmBox owns Escape for the whole group. */
const InConfirmBox = createContext(false);

type MaybeEl = {
  parentElement?: MaybeEl | null;
  parent?: MaybeEl | null;
  getAttribute?(name: string): unknown;
  querySelectorAll?(sel: string): ArrayLike<unknown>;
  click?(): void;
  disabled?: boolean;
};

const attrOf = (el: MaybeEl, name: string): string => {
  const value = typeof el.getAttribute === "function" ? el.getAttribute(name) : (el as unknown as Record<string, unknown>)[name];
  return value == null ? "" : String(value);
};

/**
 * A directly drawn ConfirmOptions (a screen's own confirm, e.g. Extensions' remove confirm) answers Escape as that
 * confirm's Cancel: it finds the nearest confirm group around it and presses its Cancel or Keep control (a #cancel or
 * #keep button, else a ghost button), never the destructive one. Answers false when there is no such control or it
 * is disabled (nothing to cancel).
 */
function cancelEnclosingConfirm(root: MaybeEl | undefined): boolean {
  let el: MaybeEl | null | undefined = root;
  let group: MaybeEl | null = null;
  while (el) {
    if (attrOf(el, "role") === "group") {
      group = el;
      break;
    }
    el = el.parentElement ?? el.parent ?? null;
  }
  if (!group || typeof group.querySelectorAll !== "function") return false;
  const buttons = Array.from(group.querySelectorAll("button") as ArrayLike<MaybeEl>);
  const view = buttons.map((b) => ({ b, mark: attrOf(b, "data-item"), cls: attrOf(b, "class").split(/\s+/).filter(Boolean) }));
  const chosen =
    view.find((v) => v.mark.endsWith("#cancel")) ??
    view.find((v) => v.mark.endsWith("#keep")) ??
    [...view].reverse().find((v) => v.cls.includes("button-ghost"));
  const button = chosen?.b;
  if (!button || typeof button.click !== "function" || button.disabled === true) return false;
  button.click();
  return true;
}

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
  /** What an option means, by its key: a line under its box, read with it. */
  hints?: Readonly<Record<string, string>>;
}

/**
 * The checkboxes a button's confirm asks beside its question. ButtonRow draws them inline, and a screen that shows
 * its own confirm draws them the same way (its `ask` answers `{ yes, options }` from them), so no rebuilt screen
 * draws a raw checkbox. Each is labelled with its declared words, inside `<label class="confirm-option">` carrying
 * `data-item="<action id>#<key>"`, checked by `default` (or the value given).
 */
export function ConfirmOptions(props: ConfirmOptionsProps): JSX.Element {
  const value = (o: ConfirmOptionAsk): boolean => props.values[o.key] ?? o.default;
  const hintId = (o: ConfirmOptionAsk): string => `${props.id}-${o.key}-hint`;
  const inBox = useContext(InConfirmBox);
  // A directly drawn ConfirmOptions owns Escape (item 187): while drawn, it registers on the window capture stack
  // and cancels its enclosing screen confirm as that confirm's Keep/Cancel would. Inside ConfirmBox, ConfirmBox owns it.
  const openedFrom = typeof document !== "undefined" ? document.activeElement : null;
  const [root, setRoot] = createSignal<HTMLDivElement | undefined>(undefined);
  createEffect(() => {
    const owner = root();
    if (inBox || props.options.length === 0 || !owner) return;
    const done = registerConfirmEscape({
      cancel: () => cancelEnclosingConfirm(owner),
      opener: openedFrom,
    });
    onCleanup(done);
  });
  return (
    <Show when={props.options.length}>
      <div class="confirm-options" ref={(el) => setRoot(el)}>
        <For each={props.options}>
          {(o) => (
            <>
              <label class="confirm-option toggle" data-item={`${props.id}#${o.key}`}>
                <input
                  type="checkbox"
                  checked={value(o)}
                  aria-disabled={props.disabled ? "true" : undefined}
                  aria-describedby={props.hints?.[o.key] ? hintId(o) : undefined}
                  onClick={(e) => props.disabled && e.preventDefault()}
                  onChange={(e) => void checkboxChange(e.currentTarget, value(o), props.disabled === true, () => props.onChange(o.key, e.currentTarget.checked))}
                />
                <span class="toggle-box" aria-hidden="true" />
                <span class="confirm-option-label">{o.label}</span>
              </label>
              <Show when={props.hints?.[o.key]}>
                {(hint) => (
                  <p class="field-hint" id={hintId(o)}>
                    {hint()}
                  </p>
                )}
              </Show>
            </>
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
  /** The yes button's look: its action's own, so the one press that acts stands out from Cancel. */
  look?: "destructive" | "quiet" | "primary";
  /**
   * It stands in the place of the button that opened it, so focus moves in when that button had it: to its first box,
   * else to Cancel, whatever its look, so a second or held Enter never confirms anything.
   */
  takesFocus?: boolean;
  /** A declared action drawn inside the confirm (ButtonRow's confirmAction). */
  renderExtra?: () => JSX.Element;
  extraBeforeCancel?: boolean;
  /** Answered: yes with every option's value and the gate's text; false on Cancel. */
  onAnswer(answer: ConfirmAnswer): void;
}

export function ConfirmBox(props: ConfirmBoxProps): JSX.Element {
  const a = props.ask;
  const openedFrom = typeof document !== "undefined" ? document.activeElement : null;
  const [chosen, setChosen] = createSignal<Readonly<Record<string, boolean>>>({});
  const gateOpen = (): boolean => a.gate !== undefined && (props.typed ?? "") !== a.gate.word;
  const reply = (yes: boolean) => {
    if (props.busy) return;
    if (yes && gateOpen()) return;
    props.onAnswer(yes ? { yes: true, options: Object.fromEntries(a.options.map((o) => [o.key, chosen()[o.key] ?? o.default])), ...(a.gate ? { typed: props.typed ?? "" } : {}) } : false);
  };
  // Item 187: while open, the confirm registers a window keydown listener in the capture phase (focus may sit on the
  // opener outside it); Escape cancels as the Cancel button does, stops the event and returns focus to the opener.
  let box: HTMLDivElement | undefined;
  let cancel: HTMLButtonElement | undefined;
  onMount(() => {
    if (props.takesFocus && box && openedFrom?.closest?.("[data-row]")?.contains(box)) (box.querySelector<HTMLElement>("input") ?? cancel)?.focus({ preventScroll: true });
    const done = registerConfirmEscape({
      cancel: () => {
        if (props.busy) return false;
        reply(false);
        return true;
      },
      opener: openedFrom,
    });
    onCleanup(done);
  });
  return (
    <InConfirmBox.Provider value={true}>
      <div class="confirm" ref={box} role="group" aria-label={props.groupName} data-item={`${props.id}#${props.parts?.question ?? "confirm"}`}>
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
          class={`button${props.look === "destructive" ? " button-destructive" : props.look === "primary" ? " button-primary" : ""}`}
          data-item={`${props.id}#${props.parts?.yes ?? "now"}`}
          disabled={gateOpen()}
          aria-disabled={props.busy || gateOpen() ? "true" : undefined}
          onClick={() => reply(true)}
        >
          {props.confirmLabel}
        </button>
        <Show when={props.extraBeforeCancel === true}>{props.renderExtra?.()}</Show>
        <button type="button" ref={cancel} class="button button-ghost" data-item={`${props.id}#${props.parts?.cancel ?? "cancel"}`} onClick={() => reply(false)}>
          {props.cancelLabel ?? "Cancel"}
        </button>
      </div>
      <Show when={props.extraBeforeCancel !== true}>{props.renderExtra?.()}</Show>
      </div>
    </InConfirmBox.Provider>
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
  const ask = (..._args: unknown[]) =>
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
  const ownLook = () => props.look ?? declared.look;
  // Its question stands in its place: the button goes while it is asked, and takes the focus back once it is answered
  // or cancelled, unless the person has gone elsewhere.
  let button: HTMLButtonElement | undefined;
  createEffect((asked: boolean) => {
    const asks = action.asking() !== null;
    if (asked && !asks && typeof document !== "undefined")
      queueMicrotask(() => {
        const at = document.activeElement;
        if (button?.isConnected && (at === null || at === document.body)) button.focus({ preventScroll: true });
      });
    return asks;
  }, false);

  const lookClass = (): string => {
    const l = ownLook();
    return `${l === "destructive" ? " button-destructive" : l === "quiet" ? " button-ghost" : l === "primary" ? " button-primary" : ""}${(props.size ?? declared.size) === "sm" ? " button-sm" : ""}`;
  };
  // Item 142: a button off for a declared reason may opt to stay focusable (aria-disabled, the reason described, presses
  // ignored as item 119 does); left out, it keeps the native disabled attribute.
  const focusableOff = (): boolean => props.focusableWhenDisabled === true && reason() !== null;
  return (
    <Show when={!look.hidden()}>
      <div class="field row-button" data-row={id} data-item={id} data-error-placement={props.errorPlacement} aria-busy={reading() ? "true" : undefined}>
        <div class="cluster" style={action.asking() !== null ? { display: "none" } : undefined}>
          <button
            type="button"
            ref={button}
            class={props.menuRow ? "popover-item" : `button${lookClass()}`}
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
            <Show when={icon()}>{(name) => <Icon name={name() as IconName} small={props.iconSmall ?? declared.iconSmall ?? false} />}</Show>
            {icon() !== undefined ? " " : null}
            {action.running() && look.busy ? look.busy : label()}
          </button>
        </div>
        <Show when={props.hint}>
          <span class="field-hint row-hint">{props.hint}</span>
        </Show>
        <Show when={action.asking()}>
          {(a) => {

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
                parts={props.confirmCopy?.parts}
                typed={action.typed()}
                onTyped={(raw) => {
                  if (!action.running()) action.input(raw);
                }}
                busy={action.running()}
                takesFocus
                look={props.confirmCopy?.look ?? ownLook()}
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
