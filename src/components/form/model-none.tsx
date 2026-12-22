/**
 * Settings kit (items 9/163/169/182): a model row's "none" control — the switch, select and cards forms — with its
 * chooseNone/fillNoneSeed rules, in their own module so a row that draws no none (Overseer's explorer row) never
 * loads them. A row wrapper that may hold none passes NONE_SUPPORT as ModelRowShell's `none` prop (the delegate and
 * background worker rows, the ref and pick rows); the shell keeps the choosing state and the picker's show rule.
 * Own module, never the shared page chunk.
 */
import { For, Show } from "solid-js";
import type { ModelNoneSeed, RowProps } from "../../../shared/settings-kit";
import { fillTemplate } from "../../lib/settings-kit/action-state";
import { checkboxChange, controlOff, readingId } from "./rows";
import type { NoneHeadProps, NoneSupport } from "./model-row-shell";

/**
 * A switch-form none's seed filled from the row's values map (item 163), or undefined when it declares none: each
 * field is a 101 template (`{backend}` from the screen's values map); `model` and `effort` left out are "". A missing
 * placeholder throws naming the setting and the seed field.
 */
export function fillNoneSeed(id: string, seed: ModelNoneSeed | undefined, values: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined {
  if (seed === undefined) return undefined;
  return {
    backend: fillTemplate(id, seed.backend, values, "seed backend"),
    model: fillTemplate(id, seed.model ?? "", values, "seed model"),
    effort: fillTemplate(id, seed.effort ?? "", values, "seed effort"),
  };
}

/**
 * Choosing "none" or a model in a row that may hold none (`copy.none`): `"none"` (the None card, or a switch turned
 * off) picks null when the draft holds a model, and stages nothing when it already holds none; `"some"` (the "A
 * model" card, or the switch turned on) starts choosing — the picker shows and the value stays null until a whole
 * model is picked (with a declared switch `seed`, item 163, that filled choice is staged at once). The row's switch
 * on is `value !== null || choosing`.
 */
export function chooseNone(field: RowProps<any>["field"], choice: "none" | "some", setChoosing: (choosing: boolean) => void, seed?: unknown): void {
  if (choice === "some") {
    // Stage the seed before opening the picker, so its first draw reads the seeded backend.
    if (seed !== undefined) field.pick(seed as never);
    setChoosing(true);
    return;
  }
  setChoosing(false);
  if (field.value() !== null) field.pick(null);
}

/** The row's "none" head above the picker: the switch form (items 9/163), the select form, or the cards form (items 9/169). */
function NoneHead(props: NoneHeadProps): ReturnType<NonNullable<NoneSupport["Head"]>> {
  const field = props.field;
  const { id, fid, none } = { id: props.id, fid: props.fid, none: props.copy.none! };
  const ctl = () => controlOff(field);
  if (none.form === "switch") {
    const offId = `${fid}-off`;
    return (
      <div class="form-switch row-none">
        <label class="toggle toggle-switch spread" data-item={`${id}#none`}>
          <span class="toggle-text">
            <span class="toggle-title">{none.label}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={props.on()}
            disabled={ctl().disabled}
            aria-disabled={ctl().ariaDisabled}
            aria-describedby={[props.describedBy(), !props.on() && offId].filter(Boolean).join(" ") || undefined}
            onClick={(e) => {
              if (ctl().ignore) e.preventDefault();
            }}
            onChange={(e) => void checkboxChange(e.currentTarget, props.on(), ctl().ignore, () => props.choose(e.currentTarget.checked ? "some" : "none"))}
          />
          <span class="toggle-box" aria-hidden="true" />
        </label>
        {props.changed}
        <Show when={!props.on()}>
          <p class="field-hint row-off" id={offId}>
            {none.offLine}
          </p>
        </Show>
      </div>
    );
  }
  if (none.form === "select") {
    // The row's own line: its name, then None or A model where every control of the list starts.
    const options = [
      { key: "none", label: none.none.label, mark: `${id}#none`, chosen: () => !props.on() },
      { key: "some", label: none.some.label, mark: `${id}#model`, chosen: () => props.on() },
    ] as const;
    return (
      <div class="form-row row-none">
        <div class="form-row-text">
          <div class="cluster">
            <label class="field-label" for={`${fid}-none`}>
              {field.decl.label}
            </label>
            {props.changed}
          </div>
        </div>
        <div class="form-row-control">
          <div class="select-wrap">
            <select
              class="select"
              id={`${fid}-none`}
              disabled={ctl().disabled}
              aria-disabled={ctl().ariaDisabled}
              aria-describedby={props.describedBy() || undefined}
              onChange={(e) => {
                if (ctl().ignore) e.currentTarget.value = props.on() ? "some" : "none";
                else props.choose(e.currentTarget.value === "none" ? "none" : "some");
              }}
            >
              <For each={options}>
                {(o) => (
                  <option value={o.key} data-item={o.mark} selected={o.chosen()}>
                    {o.label}
                  </option>
                )}
              </For>
            </select>
            <span class="select-caret" aria-hidden="true">
              ▾
            </span>
          </div>
        </div>
      </div>
    );
  }
  const cards: readonly { key: "none" | "some"; words: { label: string; hint?: string; part?: string }; part: string }[] = [
    { key: "none", words: none.none, part: none.none.part ?? "none" },
    { key: "some", words: none.some, part: none.some.part ?? "model" },
  ];
  return (
    <div class="choices row-none" role="radiogroup" aria-label={field.decl.label}>
      <For each={cards}>
        {(o) => {
          const oid = `${fid}-${o.key}`;
          const radioDescribedBy = [readingId(field), o.words.hint && `${oid}-desc`].filter(Boolean).join(" ") || undefined;
          return (
            <label class="choice" data-item={`${id}#${o.part}`}>
              <input
                type="radio"
                name={`${fid}-none`}
                checked={o.key === "none" ? !props.on() : props.on()}
                disabled={ctl().disabled}
                aria-disabled={ctl().ariaDisabled}
                aria-labelledby={`${oid}-title`}
                aria-describedby={radioDescribedBy}
                onClick={(e) => {
                  if (ctl().ignore) e.preventDefault();
                }}
                onChange={(e) => void checkboxChange(e.currentTarget, o.key === "none" ? !props.on() : props.on(), ctl().ignore, () => props.choose(o.key))}
              />
              <span class="toggle-box" aria-hidden="true" />
              <span class="choice-text">
                <span class="choice-title" id={`${oid}-title`}>
                  {o.words.label}
                </span>
                <Show when={o.words.hint}>{(h) => <span class="choice-desc" id={`${oid}-desc`}>{h()}</span>}</Show>
              </span>
            </label>
          );
        }}
      </For>
    </div>
  );
}

/** What a row that may hold none hands ModelRowShell as its `none` prop. */
export const NONE_SUPPORT: NoneSupport = { Head: NoneHead, choose: chooseNone, seed: fillNoneSeed };
