/**
 * Settings kit (item 158): the ref picker (a model ref over the model list, or a ModelRefPick pair with its effort
 * select; Profiles' "This chat model") and its slim model row, ModelRefRow, which imports only the shared shell and
 * this picker. MODEL_REF_ROW_DRAWER is the PageView drawer for a page ref row; ModelRow re-exports nextChatEffort for
 * the combined entry. Own module.
 */
import { For, onMount, Show, mergeProps } from "solid-js";
import type { ModelRefPick, ModelWords, RowDrawer, RowDrawerProps, RowProps } from "../../../shared/settings-kit";
import { loadModels, modelByRef, modelList, thinkingLevelsFor } from "../../lib/models";
import { refLabel } from "../../lib/model-names";
import { loadModelPolicy } from "../../lib/model-policy";
import { THINKING_LEVELS } from "../../../shared/profiles.ts";
import { CLAUDE_CODE_PROVIDER } from "../../../shared/account-setup.ts";
import { claudeName as claudeModelName } from "../../../pi-config/extensions/claude-code/catalog.ts";
import { Select } from "./index";
import { ChangedMark, controlOff } from "./rows";
import { ModelRowShell, type ModelRowProps } from "./model-row-shell";
import { followField } from "./follow-field";
import { NONE_SUPPORT } from "./model-none";
import { UnusableBanner } from "./model-unusable";
import { ensureModelCatalogue, providerGroups, providerOf } from "./model-catalog";

/**
 * A chat model change's effort (today's Profiles rule, src/components/SubagentProfilesSettings.tsx:346-350): a level
 * kept when the new model takes it (or its levels are unknown: `levels` undefined), "" when the model doesn't take
 * it or no level was set yet (""), null when the model is cleared or the effort was the model's own (null).
 */
export function nextChatEffort(nextRef: string, prev: string | null | undefined, levels: readonly string[] | undefined): string | null {
  if (!nextRef) return null;
  if (prev && (!levels || levels.includes(prev))) return prev;
  if (prev !== null && prev !== undefined) return "";
  return null;
}

/**
 * A model ref string (or null = pi's default) over the model list, grouped by provider; or, when the value is a
 * ModelRefPick pair (item 113: Profiles' "This chat model" and "This chat effort"), also its effort select over the
 * model's thinking levels. Words are plain data (`words`: own model first, Claude Code suffix, "Its default", labels);
 * left out, the kit's own wording stays (Overseer's "pi's default" / "(not available)").
 */
function RefPicker(props: { field: RowProps<unknown>["field"]; fid: string; problem: string | null; describedBy: string | undefined; words?: ModelWords }) {
  const raw = () => props.field.value();
  const pair = (): ModelRefPick | null => (raw() !== null && typeof raw() === "object" ? (raw() as ModelRefPick) : null);
  const ref = () => (pair() ? (pair()!.model ?? "") : ((raw() as string | null | undefined) ?? ""));
  const thinking = (): string | null => {
    const p = pair();
    if (!p) return null;
    return p.thinking === undefined ? null : p.thinking;
  };
  const groups = () => providerGroups();
  const listed = () => groups().some((g) => g.models.some((m) => m.ref === ref()));
  const off = () => controlOff(props.field);
  const words = () => props.words;
  // A Claude Code model reads "<name> · Claude Code" when the screen gives the plain-data suffix.
  const claudeLabel = (provider: string, m: { id: string; label: string }): string =>
    provider === CLAUDE_CODE_PROVIDER && words()?.claudeCode !== undefined ? `${claudeModelName(m.id) ?? m.id}${words()!.claudeCode}` : m.label;
  // An out-of-list saved ref stays listed: today's Profiles labels it by refLabel; without words the kit says not available.
  const outsideLabel = (): string => (words()?.keepOwn !== undefined || words()?.claudeCode !== undefined ? refLabel(ref()) : `${ref()} (not available)`);
  const pickRef = (v: string) => {
    const p = pair();
    if (!p) {
      props.field.pick(v === "" ? null : v);
      return;
    }
    const levels = v !== "" && modelByRef(v) ? modelByRef(v)!.thinkingLevels : undefined;
    props.field.pick({ model: v === "" ? null : v, thinking: nextChatEffort(v, p.thinking, levels) } as never);
  };
  // A saved effort the model doesn't list stays listed: the select never shows another value than the one held.
  const levels = (): readonly string[] => {
    const list: readonly string[] = modelList()?.find((m) => m.ref === ref())?.thinkingLevels ?? THINKING_LEVELS;
    const held = thinking();
    return held && !list.includes(held) ? [held, ...list] : list;
  };
  const pickThinking = (v: string) => {
    const p = pair();
    if (!p) return;
    props.field.pick({ model: p.model, thinking: v === "default" ? null : v } as never);
  };
  return (
    <>
      <Select
        id={`${props.fid}-model`}
        aria-invalid={props.problem ? "true" : undefined}
        describedBy={props.describedBy}
        row="column"
        label={words()?.modelLabel ?? "Model"}
        labelExtra={
          <Show when={props.field.dirty()}>
            <ChangedMark fid={props.fid} />
          </Show>
        }
        data-item={`${props.field.decl.id}#value`}
        selectClass="text-mono"
        title={ref() || undefined}
        value={ref()}
        disabled={off().disabled}
        aria-disabled={off().ariaDisabled}
        onChange={(v) => pickRef(v)}
      >
        <option value="" selected={ref() === ""}>
          {words()?.keepOwn ?? "pi's default"}
        </option>
        <Show when={ref() !== "" && !listed()}>
          <option value={ref()} selected title={ref()}>
            {outsideLabel()}
          </option>
        </Show>
        <For each={groups()}>
          {(g) => (
            <optgroup label={g.label}>
              <For each={g.models}>
                {(m) => (
                  <option value={m.ref} selected={m.ref === ref()} title={m.ref}>
                    {claudeLabel(g.provider, m)}
                  </option>
                )}
              </For>
            </optgroup>
          )}
        </For>
      </Select>
      <Show when={pair()}>
        <Select
          id={`${props.fid}-effort`}
          aria-invalid={props.problem ? "true" : undefined}
          describedBy={props.describedBy}
          row="column"
          label={words()?.effortLabel ?? "Effort"}
          data-item={`${props.field.decl.id}#effort`}
          value={thinking() === "" ? "" : (thinking() ?? "default")}
          disabled={off().ariaDisabled !== "true" && (off().disabled || !ref())}
          aria-disabled={off().ariaDisabled === "true" || off().disabled || !ref() ? "true" : undefined}
          onChange={(v) => pickThinking(v)}
        >
          <Show when={thinking() === ""}>
            <option value="" selected disabled>
              {words()?.chooseEffort ?? "Choose"}
            </option>
          </Show>
          <option value="default" selected={thinking() === null}>
            {words()?.effortDefault ?? "Model default"}
          </option>
          <For each={levels()}>{(level) => <option value={level} selected={level === thinking()}>{level}</option>}</For>
        </Select>
      </Show>
    </>
  );
}


/** The model row with the ref picker (item 158): the shared shell and this picker alone; no worker or pick picker code. */
export function ModelRefRow<T>(props: ModelRowProps<T>) {
  return followField(props, ModelRefRowFor);
}
function ModelRefRowFor<T>(props: ModelRowProps<T>) {
  const id = props.field.decl.id;
  const picker = props.copy?.picker;
  if (picker !== undefined && picker !== "ref") throw new Error(`settings kit: ${id} is a ${picker} model row: pass ${picker === "worker" ? "MODEL_WORKER_ROW_DRAWER as rowDrawers.modelWorker" : "MODEL_PICK_ROW_DRAWER as rowDrawers.modelPick"} (or MODEL_ROW_DRAWER as rowDrawers.model)`);
  onMount(() => ensureModelCatalogue());
  // Item 173: mergeProps keeps the drawer's reactive getters (optionsFailed/retryOptions) instead of freezing them.
  return ModelRowShell(
    mergeProps(props, {
      kind: "ref",
      Picker: RefPicker,
      none: NONE_SUPPORT,
      unusable: UnusableBanner,
      retryCatalog: () => {
        void loadModels().catch(() => undefined);
        void loadModelPolicy().catch(() => undefined);
      },
    }) as never,
  );
}

/** PageView's drawer for a page ref model row (item 158): draw with rowDrawers.model. */
export const MODEL_REF_ROW_DRAWER: RowDrawer = (props: RowDrawerProps) =>
  ModelRefRow({
    get field() {
      return props.field;
    },
    get copy() {
      return props.copy;
    },
    get values() {
      return props.values;
    },
    get optionsFailed() {
      return props.offer?.failed() === true;
    },
    get retryOptions() {
      return props.offer?.retry;
    },
  } as never);
