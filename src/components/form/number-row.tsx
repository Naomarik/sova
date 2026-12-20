/**
 * Settings kit (item 70, change 62): a number row with the ∞ Unlimited button on a number that may hold null
 * (`copy.unlimited`), moved out of the shared page chunk into the screen's own module (the 138/147/68 drawer
 * pattern). A screen whose page draws such a number row imports NUMBER_ROW_DRAWER from here and passes it as
 * PageView's `rowDrawers={{ number: NUMBER_ROW_DRAWER }}`; PageView routes a number row carrying `copy.unlimited`
 * (or item 71's `copy.after`) to it and throws `PageView needs rowDrawers.number for <id>` without it.
 *
 * The ∞ button sits beside the box in its `num-line`, marked `<id>#unlimited` (the line, box and button together, so
 * R1 reads the box's "No limit" placeholder inside the mark): pressed while the value is null, the box is disabled and
 * reads "No limit"; a press picks null through the field binding and a second press picks the last valid number typed
 * before it, else the declaration's default. The field binding is the form's: staged stages, immediate saves at once.
 */
import { createSignal, Show, type JSX } from "solid-js";
import type { RowCopy, RowBinding, RowDrawer, RowDrawerProps } from "../../../shared/settings-kit";
import { NumberField, type TextFieldProps } from "./index";
import { AtOnceLines, boxProps, controlOff, readingId, rowBusy, rowWhy, WhyLine, type LinesCopy } from "./rows";

/** A number row over a number|null setting with its ∞ Unlimited button (item 70). */
export function UnlimitedNumberRow(props: RowDrawerProps): JSX.Element {
  const field = props.field as RowBinding<number | null>;
  const copy = props.copy as RowCopy<number | null> | undefined;
  const unlimited = copy?.unlimited;
  const id = field.decl.id;
  const fid = `setting-${id}`;
  const base = boxProps(field, copy as LinesCopy | undefined, fid, id);
  const why = rowWhy(field);
  const off = () => controlOff(field);
  const isNull = () => unlimited !== undefined && field.value() === null;
  // The last valid number the box held before ∞ was pressed: releasing restores it, else the default.
  const [kept, setKept] = createSignal<number | undefined>(undefined);
  const press = () => {
    if (!unlimited || off().ignore) return;
    if (isNull()) {
      field.pick((kept() ?? (field.decl as { default?: unknown }).default) as never);
      return;
    }
    const v = field.value();
    setKept(typeof v === "number" ? v : undefined);
    field.pick(null as never);
  };
  // Item 71: the row's after slot names one of the page's views (drawn with the page's forms and reading state) or a
  // bound fact (its text, marked by the fact's id); a name the page draws neither throws naming it.
  const afterName = copy?.after;
  const afterNode = (): unknown => {
    if (afterName === undefined) return null;
    const page = props.page;
    const draw = page?.views?.[afterName];
    if (draw) return draw({ forms: page!.forms, reading: () => page!.forms.some((f) => !f.loaded() && f.loadError() === null) });
    const fact = page?.facts?.[afterName];
    if (fact) {
      const text = fact.text();
      return text === null ? null : <span data-item={afterName}>{text}</span>;
    }
    throw new Error(`settings kit: ${field.form.screen}'s page names the view ${afterName}, which the screen doesn't draw`);
  };
  const button = () => (
    <Show when={unlimited}>
      {(u) => (
        <button
          type="button"
          class="button limit-inf"
          aria-pressed={isNull() ? "true" : "false"}
          title="Unlimited"
          disabled={off().disabled}
          aria-disabled={off().ariaDisabled}
          aria-describedby={readingId(field) || undefined}
          onClick={press}
        >
          <span aria-hidden="true">∞</span>
          <span class="visually-hidden">{u().label}</span>
        </button>
      )}
    </Show>
  );
  const box = {
    id: base.id,
    class: base.class,
    label: base.label,
    labelExtra: base.labelExtra,
    hint: base.hint,
    rule: base.rule,
    errorOnly: true,
    errorMark: base.errorMark,
    afterClass: "num-line",
    afterItem: unlimited ? `${id}#unlimited` : undefined,
    after: (
      <>
        <Show when={afterName !== undefined}>
          <span class="row-after" data-item={`${id}#after`}>
            {afterNode() as JSX.Element}
          </span>
        </Show>
        {button()}
      </>
    ) as unknown as JSX.Element,
    get placeholder() {
      return isNull() ? "No limit" : base.placeholder;
    },
    get value() {
      return base.value;
    },
    get error() {
      return base.error;
    },
    get disabled() {
      return base.disabled || isNull();
    },
    get "aria-disabled"() {
      return isNull() ? undefined : base["aria-disabled"];
    },
    get readOnly() {
      return isNull() ? undefined : base.readOnly;
    },
    get describedBy() {
      return base.describedBy;
    },
    onInput: base.onInput,
  };
  return (
    <Show when={field.shown()}>
      <div class="row-number" data-item={id} title={copy?.title} aria-busy={rowBusy(field)}>
        <NumberField {...(box as unknown as TextFieldProps)} />
        <WhyLine field={field} fid={fid} />
        <AtOnceLines field={field} fid={fid} />
      </div>
    </Show>
  );
}

/**
 * PageView's drawer for a page number row carrying `copy.unlimited` (item 70; item 71 adds `copy.after`): pass it as
 * `rowDrawers.number` from the screen's own module, so the row's code stays in that screen's chunk.
 */
export const NUMBER_ROW_DRAWER: RowDrawer = (props) => UnlimitedNumberRow(props);
