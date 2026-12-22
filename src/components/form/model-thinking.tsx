/**
 * Settings kit (item 69, change 66): the one picker over a model setting and its thinking sibling
 * (`PageItem.modelThinking`; Overseer's Model and Thinking, OVR-016/017), a screen-supplied drawer module (the
 * 138/147/68 pattern). A screen whose page draws such an item imports MODEL_THINKING_DRAWER from here and passes it
 * as PageView's `rowDrawers={{ modelThinking: MODEL_THINKING_DRAWER }}`; PageView throws
 * `PageView needs rowDrawers.modelThinking for <model id>` without it.
 *
 * Model select: the runnable models from the model catalogue (usable, and models that can run the Overseer), grouped
 * by provider with the model's id as its tooltip, "pi's default" first; a stored model the list doesn't hold stays
 * listed as "<name> (not available)". Thinking select: "Model default" plus the levels the chosen model takes, off
 * when the model takes one level or none; changing the model clears a level the new model doesn't take (today's
 * Overseer rule). Both write through their own field bindings (staged stages, immediate saves at once); each half is
 * drawn under its declaration's mark (`<model id>`, `<thinking id>`), so R1 checks both rows.
 */
import { For, onMount, Show, type JSX } from "solid-js";
import { modelCapabilities } from "../../../shared/antigravity";
import { providerWord } from "../../../shared/fireworks";
import type { ModelThinkingCopy, ModelThinkingDrawer, ModelThinkingDrawerProps, RowBinding } from "../../../shared/settings-kit";
import { listNames, refLabel } from "../../lib/model-names";
import { modelList, thinkingLevelsFor } from "../../lib/models";
import { usableModels } from "../../lib/model-policy";
import { Select } from "./index";
import { ensureModelCatalogue } from "./model-catalog";
import { ChangedMark, changedId, controlOff, readingId, RowLines, rowBusy, rowWhy, UnreadOption, WhyLine, type LinesCopy } from "./rows";
import { followBindings } from "./follow-field";
import "./model-row.css";

export interface ModelGroup {
  provider: string;
  label: string;
  models: { ref: string; label: string }[];
}

/** The models the Overseer's picker offers: usable models (policy) that can run the Overseer, grouped by provider. */
export function overseerGroups(): ModelGroup[] {
  const list = usableModels(modelList() ?? []).filter((m) => modelCapabilities(m.ref).overseer);
  const named = listNames(list);
  const by = new Map<string, ModelGroup>();
  for (const m of list) {
    let g = by.get(m.provider);
    if (!g) by.set(m.provider, (g = { provider: m.provider, label: providerWord(m.provider), models: [] }));
    g.models.push({ ref: m.ref, label: named(m.ref) ?? m.ref });
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The one model+thinking row (item 69) over the two fields of PageView's modelThinking item. */
export function ModelThinkingRow(props: ModelThinkingDrawerProps): JSX.Element {
  return followBindings(props, (p) => [p.model, p.thinking], ModelThinkingRowFor);
}
function ModelThinkingRowFor(props: ModelThinkingDrawerProps): JSX.Element {
  const model = props.model as RowBinding<string | null>;
  const thinking = props.thinking as RowBinding<string | null>;
  const copy = props.copy as ModelThinkingCopy | undefined;
  const words = copy?.words;
  const mid = model.decl.id;
  const tid = thinking.decl.id;
  const mfid = `setting-${mid}`;
  const tfid = `setting-${tid}`;
  const ref = () => model.value() ?? "";
  const held = () => thinking.value() ?? null;
  const groups = () => overseerGroups();
  const listed = () => groups().some((g) => g.models.some((m) => m.ref === ref()));
  const levels = () => thinkingLevelsFor(model.value());
  const mOff = () => controlOff(model);
  const tOff = () => controlOff(thinking);
  const mWhy = rowWhy(model);
  const tWhy = rowWhy(thinking);
  // A select's description: the page's reading line while reading, the hint under both (the model's), its why, its problem and its Changed word.
  const described = (f: RowBinding<string | null>, fid: string, why: () => string | null): string | undefined =>
    [readingId(f), fid === mfid && copy && `${mfid}-hint`, why() && `${fid}-why`, f.problem() && `${fid}-error`, f.dirty() && changedId(fid)].filter(Boolean).join(" ") || undefined;
  const pickModel = (v: string) => {
    if (mOff().ignore) return;
    const next = v || null;
    const prev = thinking.value();
    const ladder = thinkingLevelsFor(next);
    // One ref pair (ModelRefPick { model, thinking }): the model through its field, then the thinking through its own
    // when the new model doesn't take the level held (to "Model default", null): today's Overseer rule.
    model.pick(next as never);
    if (prev && ladder.length && !ladder.includes(prev)) thinking.pick(null as never);
  };
  const pickThinking = (v: string) => {
    if (tOff().ignore) return;
    thinking.pick((v === "" ? null : v) as never);
  };
  onMount(() => ensureModelCatalogue());
  const none = () => levels().length <= 1;
  return (
    <fieldset class="field picker row-model" data-picker="line">
      <legend class="visually-hidden">{model.decl.label}</legend>
      <div class="picker-grid form-picks form-picks-no-first">
        <div class="field" data-item={mid} aria-busy={rowBusy(model)}>
          <Select
            id={mfid}
            label={model.decl.label}
            labelExtra={
              <Show when={model.dirty()}>
                <ChangedMark fid={mfid} />
              </Show>
            }
            error={model.problem()}
            errorMark={`${mid}#problems`}
            describedBy={described(model, mfid, mWhy)}
            selectClass="text-mono"
            title={ref() || undefined}
            value={ref()}
            disabled={mOff().disabled}
            aria-disabled={mOff().ariaDisabled}
            onChange={pickModel}
          >
            <UnreadOption field={model} />
            <option value="" selected={model.form.loaded() && ref() === ""}>
              {words?.keepOwn ?? "pi's default"}
            </option>
            <Show when={ref() !== "" && !listed()}>
              <option value={ref()} selected title={ref()}>
                {refLabel(ref())} (not available)
              </option>
            </Show>
            <For each={groups()}>
              {(g) => (
                <optgroup label={g.label}>
                  <For each={g.models}>
                    {(m) => (
                      <option value={m.ref} selected={m.ref === ref()} title={m.ref}>
                        {m.label}
                      </option>
                    )}
                  </For>
                </optgroup>
              )}
            </For>
          </Select>
          <WhyLine field={model} fid={mfid} />
        </div>
        <div class="field" data-item={tid} aria-busy={rowBusy(thinking)}>
          <Select
            id={tfid}
            label={thinking.decl.label}
            labelExtra={
              <Show when={thinking.dirty()}>
                <ChangedMark fid={tfid} />
              </Show>
            }
            error={thinking.problem()}
            errorMark={`${tid}#problems`}
            describedBy={described(thinking, tfid, tWhy)}
            value={held() ?? ""}
            disabled={tOff().ariaDisabled !== "true" && (tOff().disabled || none())}
            aria-disabled={tOff().ariaDisabled === "true" || tOff().disabled || none() ? "true" : undefined}
            onChange={pickThinking}
          >
            <UnreadOption field={thinking} />
            <option value="" selected={thinking.form.loaded() && held() === null}>
              {words?.effortDefault ?? "Model default"}
            </option>
            <For each={levels()}>{(level) => <option value={level} selected={level === held()}>{level}</option>}</For>
          </Select>
          <WhyLine field={thinking} fid={tfid} />
        </div>
      </div>
      <span class="field-hint row-hint" id={`${mfid}-hint`}>
        <RowLines id={mid} copy={copy as LinesCopy | undefined} />
      </span>
    </fieldset>
  );
}

/**
 * PageView's drawer for a page `modelThinking` item (item 69): pass it as `rowDrawers.modelThinking` from the screen's
 * own module, so the row's code stays in that screen's chunk.
 */
export const MODEL_THINKING_DRAWER: ModelThinkingDrawer = (props) => ModelThinkingRow(props);
