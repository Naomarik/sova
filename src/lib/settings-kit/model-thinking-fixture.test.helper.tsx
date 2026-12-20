// Test-side module for item 69 (the model+thinking drawer): its PageView, words, drawer and a DOM mount in one
// compiled graph. Never imported at runtime.
import type { JSX } from "solid-js";
import type { FieldBinding, ModelThinkingCopy } from "../../../shared/settings-kit";
import { MODEL_THINKING_DRAWER } from "../../components/form/model-thinking";

export { PageView, endVisit } from "../../components/form/page";
export { MODEL_THINKING_DRAWER } from "../../components/form/model-thinking";

export const MT_WORDS = { readFailed: "Couldn't read the test settings." };
export const MT_DRAWERS = { modelThinking: MODEL_THINKING_DRAWER };

/** The drawer mounted directly over the two fields (a DOM mount fixture). */
export function ModelThinkingMount(props: { model: FieldBinding<any>; thinking: FieldBinding<any>; copy?: ModelThinkingCopy }): JSX.Element {
  return MODEL_THINKING_DRAWER({ model: props.model, thinking: props.thinking, copy: props.copy }) as JSX.Element;
}
