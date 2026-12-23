import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyInstructionsPatch, checkInstructionsPatch, parseInstructionsFile, type InstructionField, type ModelInstructions } from "../shared/model-instructions";
import { inForce } from "../shared/settings/in-force";
import { MODELS } from "../shared/settings/models";
import type { InForceOf } from "../shared/settings-kit/read-point";
import { readStore, storeBlocked, StoreBlockedError, writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

/**
 * Instructions per model (Settings → Models): `<state root>/model-instructions.json`, `{version: 1, models:
 * {"provider/modelId": {main?, subagents?}}}`. The server saves it; every chat process reads it, so this module loads
 * only node built-ins and pure shared files.
 *
 * A chat's read never throws and never moves the file: its run goes on without the texts when the file is missing or
 * damaged. It is read afresh at every call, once per run and per worker start, never kept: a file rewritten at the same
 * size and time would otherwise be missed. Settings reads and saves it as the state files are (server/state-file.ts): a
 * damaged one is kept aside and the texts start empty, a newer or unreadable one is left alone and says so.
 */
export const modelInstructionsPath = (): string => join(stateRoot(), "model-instructions.json");

export type ModelInstructionsInForce = InForceOf<"models.instructions">;

/** The store's one read point: every model's texts in force, what is stored and why, read afresh at every call. */
export function modelInstructionsInForce(): ModelInstructionsInForce {
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(modelInstructionsPath(), "utf8"));
  } catch {
    // missing or damaged: no texts
  }
  const parse = (_raw: unknown, whole: unknown) => {
    const r = parseInstructionsFile(whole);
    return r.ok ? r.value.models : undefined;
  };
  return { "models.instructions": inForce(MODELS["models.instructions"], { doc, parse }) };
}
export const readModelInstructions = (): ModelInstructions => ({ models: modelInstructionsInForce()["models.instructions"].value });

function textFor(ref: string, field: InstructionField): string {
  const { models } = readModelInstructions();
  return (Object.hasOwn(models, ref) && models[ref]![field]) || "";
}
/** The Main chat text saved for "provider/modelId", or "" when it has none. */
export const mainTextFor = (ref: string): string => textFor(ref, "main");
/** The Subagents text saved for "provider/modelId", or "" when it has none. */
export const subagentTextFor = (ref: string): string => textFor(ref, "subagents");

export type InstructionsOutcome = { status: 200; body: ModelInstructions } | { status: 400 | 409; body: { error: string } };

/** The saved texts as Settings reads and saves them, or why the file must be left as it is. */
export function modelInstructionsInfo(): InstructionsOutcome {
  const file = modelInstructionsPath();
  // One read, judged and used: a second that failed for a moment would read as no texts, and a save over it lose them all.
  const read = readStore<ModelInstructions>(file, parseInstructionsFile, { label: "model instructions" });
  const block = storeBlocked(file);
  if (block) return { status: 409, body: { error: new StoreBlockedError(file, block.state, block.why).message } };
  return { status: 200, body: read.state === "ok" ? read.value : { models: {} } };
}

/** Save a patch (shared/model-instructions.ts) over what is saved now: only the fields it names change, or nothing does. */
export function saveModelInstructions(body: unknown): InstructionsOutcome {
  const checked = checkInstructionsPatch(body);
  if (!checked.ok) return { status: 400, body: { error: checked.error } };
  const now = modelInstructionsInfo();
  if (now.status !== 200) return now;
  const next = applyInstructionsPatch(now.body, checked.patch);
  writeJsonStore(modelInstructionsPath(), { version: 1, ...next }, { pretty: true });
  return { status: 200, body: next };
}
