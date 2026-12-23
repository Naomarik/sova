/**
 * Settings → Models' instructions as its form edits them: what one save sends, and an edit carried over a newer read.
 * The rule and the words are shared/model-instructions.ts's, which the server checks too. No DOM, no Solid.
 */
import {
  applyInstructionsPatch,
  INSTRUCTION_FIELDS,
  instructionText,
  type InstructionField,
  type ModelInstructions,
  type ModelInstructionsPatch,
} from "../../shared/model-instructions";

export type InstructionTexts = ModelInstructions["models"];

/** A model's text, or "" when it has none. */
export const instructionOf = (texts: InstructionTexts | undefined, ref: string, field: InstructionField): string =>
  texts && Object.hasOwn(texts, ref) ? (texts[ref]![field] ?? "") : "";

/** `texts` with one text set: white space alone is no text, and a model with no text left has no entry. */
export const withInstruction = (texts: InstructionTexts | undefined, ref: string, field: InstructionField, text: string): InstructionTexts =>
  applyInstructionsPatch({ models: texts ?? {} }, { models: { [ref]: { [field]: instructionText(text) } } }).models;

/** The texts `next` changed from `base`, each alone; "" where it was removed. */
export function changedInstructions(base: InstructionTexts, next: InstructionTexts): ModelInstructionsPatch {
  const models: ModelInstructionsPatch["models"] = {};
  for (const ref of new Set([...Object.keys(base), ...Object.keys(next)])) {
    for (const field of INSTRUCTION_FIELDS) {
      const text = instructionOf(next, ref, field);
      if (text !== instructionOf(base, ref, field)) (models[ref] ??= {})[field] = text;
    }
  }
  return { models };
}

/** `draft` was an edit of `base` and the server now has `fresh`: the texts it changed stay, every other follows `fresh`. */
export const rebaseInstructions = (draft: InstructionTexts, base: InstructionTexts, fresh: InstructionTexts): InstructionTexts =>
  applyInstructionsPatch({ models: fresh }, changedInstructions(base, draft)).models;
