// Instructions per model (Settings → Models): two texts of the user's own for one provider and model, Main chat for
// the chats they talk to on it and Workers for the subagents and team members that run on it. The wire types and the one check the
// form and the save share, so both refuse the same text in the same words. In their own file, as
// shared/provider-limits.ts is: these are one computer's settings, never part of what hosts match on. Pure, no DOM.
//
// GET /api/settings/model-instructions          -> ModelInstructions ({ models: {} } when none is saved)
// PUT /api/settings/model-instructions {models} -> ModelInstructions, whole, after the change. A patch by field: a
//                                                  model or field left out is untouched, "" removes that text. 400 on a
//                                                  bad value, naming it.
// Both answer 409 while the saved file can't be read or is a newer Sova's: a save would be refused, so nothing is shown.

import { EXTRA_PROMPT_MAX } from "./extra-prompt-max";
import { namedModel } from "./fireworks";
import { problemOf, type TextRule } from "./form-rules";

/** Which of a model's two texts. */
export const INSTRUCTION_FIELDS = ["main", "subagents"] as const;
export type InstructionField = (typeof INSTRUCTION_FIELDS)[number];

/** One model's texts; a text it doesn't have is absent, never "". */
export interface ModelInstructionsEntry {
  main?: string;
  subagents?: string;
}
/** Every model with a text, by its "provider/modelId" exactly as the model list names it. */
export interface ModelInstructions {
  models: Record<string, ModelInstructionsEntry>;
}
/** What a save sends: the changed fields of the changed models only; "" removes a text. */
export interface ModelInstructionsPatch {
  models: Record<string, { main?: string; subagents?: string }>;
}

export const INSTRUCTIONS_MAX = EXTRA_PROMPT_MAX;
/** Each field's name on the screen. */
export const INSTRUCTION_LABEL: Record<InstructionField, string> = { main: "Main chat", subagents: "Workers" };

/** One box's rule: measured as typed, never trimmed, so the count, the form and the save agree. `name`: the model as the
    place that shows the sentence names it, when its list tells two alike apart. */
export const modelInstructionsRule = (ref: string, field: InstructionField, name = namedModel(ref)): TextRule => ({ kind: "text", label: `${name}'s ${INSTRUCTION_LABEL[field]} instructions`, max: INSTRUCTIONS_MAX });

/** Why `text` can't be `ref`'s `field`, in a sentence, or null. The form shows it under the box; the save refuses with it. */
export const instructionProblem = (ref: string, field: InstructionField, text: unknown): string | null => problemOf(modelInstructionsRule(ref, field), text);

/** A text as it is kept: exactly as typed, or "" when it holds nothing but white space. */
export const instructionText = (text: string): string => (text.trim() === "" ? "" : text);

/** A "provider/modelId", by the one rule the model switches have too (server/model-policy.ts): a slash in it, and the
    model id may hold anything, slashes and spaces included. A name every object has ("__proto__") is never one. */
export const isModelRef = (ref: string): boolean => ref.includes("/");

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isField = (k: string): k is InstructionField => (INSTRUCTION_FIELDS as readonly string[]).includes(k);
/** A name from a request as a refusal quotes it: never a wall of text. */
const quoted = (s: string): string => JSON.stringify(s.length > 80 ? `${s.slice(0, 80)}…` : s);

export type CheckedPatch = { ok: true; patch: ModelInstructionsPatch } | { ok: false; error: string };

/** A save's body, checked whole: the first problem refuses all of it, naming the model and the field. */
export function checkInstructionsPatch(body: unknown): CheckedPatch {
  const no = (error: string): CheckedPatch => ({ ok: false, error });
  if (!isRecord(body) || !isRecord(body.models)) return no('Expected { models: { "provider/model": { main, subagents } } }.');
  const extra = Object.keys(body).find((k) => k !== "models");
  if (extra !== undefined) return no(`${quoted(extra)} isn't a part of the model instructions; only models is.`);
  const models: ModelInstructionsPatch["models"] = {};
  for (const [ref, entry] of Object.entries(body.models)) {
    if (!isModelRef(ref)) return no(`${quoted(ref)} isn't a model: name one as provider/model.`);
    if (!isRecord(entry)) return no(`${namedModel(ref)}'s instructions must be { main, subagents }, each a text.`);
    const fields: ModelInstructionsEntry = {};
    for (const [field, text] of Object.entries(entry)) {
      if (!isField(field)) return no(`${namedModel(ref)} has no ${quoted(field)} instructions; there are only main and subagents.`);
      const problem = instructionProblem(ref, field, text);
      if (problem) return no(problem);
      fields[field] = instructionText(text as string);
    }
    models[ref] = fields;
  }
  return { ok: true, patch: { models } };
}

/** `now` with a checked patch's fields put over it: everything the patch doesn't name stays, a model left with no text goes. */
export function applyInstructionsPatch(now: ModelInstructions, patch: ModelInstructionsPatch): ModelInstructions {
  const models: ModelInstructions["models"] = { ...now.models };
  for (const [ref, fields] of Object.entries(patch.models)) {
    const entry: ModelInstructionsEntry = { ...(Object.hasOwn(models, ref) ? models[ref] : undefined), ...fields };
    for (const f of INSTRUCTION_FIELDS) if (!entry[f]) delete entry[f];
    if (Object.keys(entry).length) models[ref] = entry;
    else delete models[ref];
  }
  return { models };
}

/**
 * The saved file's document, `{version: 1, models}`, or why it can't be used. `dropped` counts the entries and texts it
 * holds that no save would have written (a hand edit): they are left out and the rest is used. A document that keeps
 * every one (`dropped` 0) is what another computer may hand over (server/sync/docs.ts).
 */
export function parseInstructionsFile(doc: unknown): { ok: true; value: ModelInstructions; dropped: number } | { ok: false; why: string; newer?: true } {
  if (!isRecord(doc)) return { ok: false, why: "not an object" };
  if (doc.version !== 1) return typeof doc.version === "number" && doc.version > 1 ? { ok: false, why: `version ${doc.version}`, newer: true } : { ok: false, why: "no version 1" };
  if (!isRecord(doc.models)) return { ok: false, why: "no models" };
  const models: ModelInstructions["models"] = {};
  let dropped = Object.keys(doc).filter((k) => k !== "version" && k !== "models").length;
  for (const [ref, raw] of Object.entries(doc.models)) {
    if (!isModelRef(ref) || !isRecord(raw)) {
      dropped++;
      continue;
    }
    const entry: ModelInstructionsEntry = {};
    for (const [field, text] of Object.entries(raw)) {
      if (!isField(field) || instructionProblem(ref, field, text)) dropped++;
      else if (instructionText(text as string)) entry[field] = text as string;
    }
    if (Object.keys(entry).length) models[ref] = entry;
  }
  return { ok: true, value: { models }, dropped };
}
