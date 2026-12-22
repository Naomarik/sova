/**
 * Settings kit (items 70, 71, 66): a number row moved out of the shared page chunk into the screen's own module
 * (the 138/147/68 drawer pattern). A screen whose page draws a number row carrying `copy.unlimited` (item 70),
 * `copy.after` (item 71) or `copy.repairOnBlur` (item 66) imports NUMBER_ROW_DRAWER from here and passes it as
 * PageView's `rowDrawers={{ number: NUMBER_ROW_DRAWER }}`; PageView routes such a row to it and throws
 * `PageView needs rowDrawers.number for <id>` without it.
 *
 * Item 70: the ∞ button sits beside the box in its `form-number`, marked `<id>#unlimited` (the line, box and button
 * together, so R1 reads the box's "No limit" placeholder inside the mark): pressed while the value is null, the box is
 * disabled and reads "No limit"; a press picks null through the field binding and a second press picks the last valid
 * number typed before it, else the declaration's default. The field binding is the form's: staged stages, immediate
 * saves at once.
 *
 * Item 66: a row with `copy.repairOnBlur` repairs an invalid number on leaving its box: the nearest value the
 * declaration's rule takes (a typed number rounded and clamped into min..max, the default when it states none),
 * typed back through the same binding and announced with its sentence; the row is marked `<id>#repair` around the box.
 */
import { createSignal, Show, type JSX } from "solid-js";
import type { Rule } from "../../../shared/form-rules";
import type { RowCopy, RowBinding, RowDrawer, RowDrawerProps } from "../../../shared/settings-kit";
import { announce } from "../../lib/ui-state";
import { NumberField, type TextFieldProps } from "./index";
import { AtOnceLines, boxProps, controlOff, readingId, rowBusy, rowWhy, WhyLine, type LinesCopy } from "./rows";
import { followField } from "./follow-field";

/**
 * Item 66: what leaving a number box whose text is invalid does. The repaired value is the nearest the declaration's
 * rule takes: a typed number rounds and clamps into the whole rule's min..max; text that states no number means the
 * declaration's default (in the box's units). Typed back through the same field binding (`input`: a staged form
 * stages an edit, an immediate form saves it at once), then the copy's sentence announced with `{n}` replaced. A
 * valid text, a row without `copy.repairOnBlur`, a row that is off while reading, or a rule taking no number changes
 * nothing.
 */
export function repairNumberOnBlur(field: RowBinding<number | null>, copy: RowCopy<number | null> | undefined): void {
  const repair = copy?.repairOnBlur;
  if (!repair || field.problem() === null || controlOff(field).ignore) return;
  const decl = field.decl as { rule?: Rule; default?: unknown; scale?: number };
  const rule = decl.rule?.kind === "whole" ? decl.rule : undefined;
  const raw = field.text().trim();
  const parsed = raw === "" ? Number.NaN : Number(raw);
  const nearest = Number.isFinite(parsed) ? Math.round(parsed) : typeof decl.default === "number" ? decl.default / (decl.scale ?? 1) : Number.NaN;
  const n = rule ? Math.min(rule.max, Math.max(rule.min, Number.isFinite(nearest) ? nearest : rule.min)) : nearest;
  if (!Number.isFinite(n)) return;
  field.input(String(n));
  announce(repair.announce.replace(/\{n\}/g, String(n)));
}

/** Item 177: a binding a drawer's read gate checks must be a real FormBinding (`loaded()`/`loadError()`), never a plain
 * stand-in: fail at mount naming it, never later with "... is not a function". */
const isFormBinding = (f: unknown): boolean =>
  typeof f === "object" && f !== null && typeof (f as { loaded?: unknown }).loaded === "function" && typeof (f as { loadError?: unknown }).loadError === "function";

/** A number row over a number|null setting with its ∞ Unlimited button (item 70). */
export function UnlimitedNumberRow(props: RowDrawerProps): JSX.Element {
  return followField(props, UnlimitedNumberRowFor);
}
function UnlimitedNumberRowFor(props: RowDrawerProps): JSX.Element {
  const field = props.field as RowBinding<number | null>;
  const copy = props.copy as RowCopy<number | null> | undefined;
  // Item 177: the after-slot read gate (B4) reads field.form.loaded()/loadError(); a binding that isn't a real
  // FormBinding fails here at mount, named, never later with "field.form.loaded is not a function".
  if (copy?.after !== undefined && !isFormBinding(field.form)) throw new Error(`after ${field.decl.id}: field.form is not a FormBinding (needs loaded/loadError)`);
  const unlimited = copy?.unlimited;
  const repair = copy?.repairOnBlur;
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
  // Desk 6 B4: a live after line is drawn only once the row's form has read successfully (loaded with no read error),
  // never while reading or after a failed read, when it would be built from defaults (master gates it on loaded():
  // OverseerSettings.tsx:255, runningNowLine at :263).
  const afterName = copy?.after;
  const afterNode = (): unknown => {
    if (afterName === undefined) return null;
    if (!field.form.loaded() || field.form.loadError() !== null) return null;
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
    afterClass: "form-number",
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
    onFocusOut: () => {
      if (repair) repairNumberOnBlur(field, copy);
    },
  };
  const body = () => (
    <div class="row-number" data-item={id} title={copy?.title} aria-busy={rowBusy(field)}>
      <NumberField {...(box as unknown as TextFieldProps)} row="short" inputClass="input-num" />
      <WhyLine field={field} fid={fid} />
      <AtOnceLines field={field} fid={fid} />
    </div>
  );
  return (
    <Show when={field.shown()}>
      {repair ? (
        <div data-item={`${id}#repair`}>{body()}</div>
      ) : (
        body()
      )}
    </Show>
  );
}

/**
 * PageView's drawer for a number row carrying `copy.unlimited` (item 70), `copy.after` (item 71) or
 * `copy.repairOnBlur` (item 66): pass it as `rowDrawers.number` from the screen's own module, so the row's code stays
 * in that screen's chunk.
 */
export const NUMBER_ROW_DRAWER: RowDrawer = (props) =>
  UnlimitedNumberRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return props.values;
    },
    get page() {
      return props.page;
    },
    get offer() {
      return props.offer;
    },
  });
