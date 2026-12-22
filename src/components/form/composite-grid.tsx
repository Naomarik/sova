/**
 * Settings kit (item 146): the card-grid mode of CompositeChoice — the same choice semantics over a composite's
 * field binding (one radio per option, a pick through `field.pick`, Changed, problems, why), drawn as a grid of preview
 * cards with a body slot for each option's visual body (Themes' swatches and font sample). Own module, not the shared
 * page chunk: only a screen that draws a card grid imports it (Themes).
 *
 * Placement props: `body(option)` renders each option's visual body inside its body wrapper; `copy` is the page
 * editor's declared grid copy (marks: keys on the list, body around each option's body, broken on a disabled option;
 * disabled reason/spoken templates with `{error}` filled from the option's error through 101's values; subMarks the
 * option's `mark` may name). A disabled option (`option.error`) stays listed, is never picked, its reason words drawn,
 * and the keyboard skips it.
 *
 * Marks: the root `data-item="<field id>"` (the composite's editor root), the options list `role="radiogroup"`
 * `data-grid-choice="<field id>"` (and the declared keys mark), each option element `data-item="<field id>#<key>"` and
 * `data-grid-option="<key>"`, its body wrapper the declared body mark with the option's declared sub-mark inside, and a
 * disabled option's content the declared broken mark. R1 checks them against the page editor's declared copy.
 */
import "./composite-grid.css";
import { For, Show, type JSX } from "solid-js";
import type { CompositeGridCopy, FieldBinding } from "../../../shared/settings-kit";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { columnsFromTops, gridNextIndex, gridTabStop } from "../../lib/settings-kit/grid-keyboard";
import { checkOption, chooseComposite, compositeRadios, type CompositeOption } from "./composite-choice";
import { ChangedMark, changedId, controlOff, readingId, rowBusy, rowPinned, rowWhy } from "./rows";
import { followField } from "./follow-field";

export interface CompositeGridProps<C> {
  field: FieldBinding<C>;
  options: readonly CompositeOption<C>[];
  /** The options list's accessible name (role="radiogroup"), e.g. "Dark theme". */
  label: string;
  /** The placement's declared copy (the page editor item's copy.grid): marks, disabled reason, sub-marks. */
  copy?: CompositeGridCopy;
  /** Each option's visual body (swatches, a sample in its faces), drawn inside its body wrapper. */
  body?(option: CompositeOption<C>): JSX.Element;
  /** The group's legend; left out, the declaration's label. Ignored when `labelledBy` is given. */
  legend?: string;
  /** The id of the heading that names the choice; drops the legend and names the fieldset by it. */
  labelledBy?: string;
}

/**
 * One keydown on the grid's radios (item 149): the focused radio's index is its data-grid-index; returns the next
 * usable index (null = stay) and prevents the native event whenever the grid moves to an option OR stops at an edge
 * on an arrow (Up/Down at the top or bottom row, Left/Right at the ends where they wrap, Home/End). A native radio
 * group moves and selects on every arrow key even when no listener acts, so a stopped edge still calls
 * preventDefault; other keys (Tab, letters) are left alone. Exported so the edge rules are testable without a DOM.
 */
export function gridKeyDown(e: { key: string; target: unknown; preventDefault(): void }, count: number, columns: number): number | null {
  const index = (e.target as { dataset?: { gridIndex?: string } } | null)?.dataset?.gridIndex;
  if (index === undefined) return null;
  const to = gridNextIndex(e.key, Number(index), count, columns);
  const nav = e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End";
  if (to !== null || nav) e.preventDefault();
  return to;
}

export function CompositeGrid<C>(props: CompositeGridProps<C>): JSX.Element {
  return followField(props, CompositeGridFor);
}
function CompositeGridFor<C>(props: CompositeGridProps<C>): JSX.Element {
  const field = props.field;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const why = rowWhy(field);
  const problem = () => field.problem();
  const off = () => controlOff(field);
  const offNow = () => field.disabled() !== null;
  const describedBy = () =>
    [readingId(field), problem() && `${fid}-error`, why() && `${fid}-why`, field.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
  /** The usable options: a broken one (option.error) is listed but never picked and skipped by the keyboard. */
  const usable = (): CompositeOption<C>[] => props.options.filter((o) => o.error === undefined);
  const checkedUsable = (): number => usable().findIndex((o) => o.is(field.value()));
  const tabStop = (): number => gridTabStop(usable().length, checkedUsable());
  const valuesOf = (option: CompositeOption<C>): Record<string, string> => ({ error: option.error ?? "", ...(option.reasonValues ?? {}) });
  const disabledWords = (option: CompositeOption<C>, which: "reason" | "spoken"): string => {
    const t = props.copy?.disabled?.[which];
    if (t === undefined) throw new Error(`settings kit: ${id}#${option.key} is disabled and the grid names no ${which} copy (copy.grid.disabled)`);
    return fillTemplate(`${id}#${option.key}`, t, valuesOf(option), `disabled ${which}`);
  };
  // The rendered usable cards' and radios' elements, by usable index: for Up/Down's column count and for moving focus.
  const cards: (HTMLElement | undefined)[] = [];
  const inputs: (HTMLInputElement | undefined)[] = [];
  const columns = (): number => columnsFromTops(usable().map((_, u) => cards[u]?.offsetTop));
  // Item 146 (today's Themes, bffc7920f:src/components/ThemesSettings.tsx:143-181): arrows move and pick the way the
  // rail does; the index math is DOM-free in src/lib/settings-kit/grid-keyboard.ts.
  const onKeyDown = (e: KeyboardEvent) => {
    const list = usable();
    const to = gridKeyDown(e, list.length, columns());
    if (to === null) return;
    const next = list[to]!;
    if (!next.is(field.value())) chooseComposite(field, next);
    inputs[to]?.focus?.();
  };
  const radios = compositeRadios(field);
  const card = (option: CompositeOption<C>) => {
    const pos = props.options.indexOf(option);
    const oid = `${fid}-option-${pos}`;
    if (option.error !== undefined) {
      // A broken option stays listed, disabled and out of the tab order: its reason is the declared template filled
      // with its error (101's rule), and a visually hidden suffix says it can't be used.
      return (
        <div
          class="choice composite-grid-card composite-grid-broken"
          data-item={`${id}#${option.key}`}
          data-grid-option={option.key}
          data-disabled="true"
          title={option.title}
        >
          <span class="choice-text" data-item={props.copy?.marks?.broken}>
            <span class="choice-title">{option.label}</span>
            <span class="choice-desc choice-error">{disabledWords(option, "reason")}</span>
            <Show when={props.copy?.disabled?.spoken !== undefined}>
              <span class="visually-hidden">{disabledWords(option, "spoken")}</span>
            </Show>
          </span>
        </div>
      );
    }
    checkOption(id, option);
    const u = usable().indexOf(option);
    const chip = () => option.chip?.() ?? null;
    const radioDescribedBy =
      [readingId(field), option.hint && `${oid}-desc`, option.note && `${oid}-note`, problem() && `${fid}-error`].filter(Boolean).join(" ") || undefined;
    const body = (): JSX.Element => (
      <span class="choice-grid-body" data-item={props.copy?.marks?.body}>
        <Show when={option.mark !== undefined} fallback={props.body?.(option)}>
          <span data-item={option.mark}>{props.body?.(option)}</span>
        </Show>
      </span>
    );
    return (
      <label
        class="choice composite-grid-card"
        data-item={`${id}#${option.key}`}
        data-grid-option={option.key}
        data-disabled={offNow() ? "true" : undefined}
        title={option.title}
        ref={(el) => {
          cards[u] = el;
        }}
      >
        <input
          ref={(el) => {
            inputs[u] = el;
            radios.ref(() => option)(el);
          }}
          type="radio"
          name={`${fid}-choice`}
          id={oid}
          value={option.key}
          data-grid-index={u}
          checked={option.is(field.value())}
          tabindex={tabStop() === u ? 0 : -1}
          disabled={off().disabled}
          aria-disabled={off().ariaDisabled}
          aria-invalid={problem() ? "true" : undefined}
          aria-labelledby={`${oid}-title`}
          aria-describedby={radioDescribedBy}
          onClick={(e) => {
            if (off().ignore) e.preventDefault();
          }}
          onChange={(e) => radios.press(e.currentTarget, option, off().ignore)}
        />
        <span class="toggle-box" aria-hidden="true" />
        <span class="choice-text">
          <span class="choice-title" id={`${oid}-title`}>
            {option.label}
          </span>
          <Show when={option.badge ?? chip()}>
            <span class="cluster choice-tags">
              <Show when={option.badge}>{(b) => <span class="chip choice-badge">{b()}</span>}</Show>
              <Show when={chip()}>{(c) => <span class="chip choice-chip">{c()}</span>}</Show>
            </span>
          </Show>
          <Show when={option.hint}>{(hint) => <span class="choice-desc" id={`${oid}-desc`}>{hint()}</span>}</Show>
          <Show when={option.note}>{(note) => <span class="choice-desc choice-note" id={`${oid}-note`}>{note()}</span>}</Show>
          {body()}
        </span>
      </label>
    );
  };
  return (
    <fieldset class="field row-group composite-grid" data-item={id} aria-busy={rowBusy(field)} aria-labelledby={props.labelledBy} aria-describedby={describedBy()}>
      <Show when={!props.labelledBy}>
        <legend class="field-label">{props.legend ?? field.decl.label}</legend>
      </Show>
      <Show when={field.dirty()}>
        <ChangedMark fid={fid} />
      </Show>
      <div
        class="choices composite-grid-list"
        role="radiogroup"
        aria-label={props.label}
        data-grid-choice={id}
        data-item={props.copy?.marks?.keys}
        onKeyDown={onKeyDown}
      >
        <For each={props.options}>{(option) => card(option)}</For>
      </div>
      <Show when={problem()}>{(p) => <span class="field-error" id={`${fid}-error`} data-item={`${id}#problems`}>{p()}</span>}</Show>
      <Show when={why()}>
        {(w) => (
          <span class="field-hint row-why" id={`${fid}-why`} data-item={rowPinned(field) ? `${id}#pinned` : undefined}>
            {w()}
          </span>
        )}
      </Show>
    </fieldset>
  );
}
