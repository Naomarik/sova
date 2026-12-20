/**
 * Settings kit (item 52; split by item 158): the maker of a declared part's button binding (createActionPart), over
 * the shared action core (action-core.ts). A screen that draws only whole declared buttons imports createAction from
 * actions.ts and loads none of this module; a screen with declared parts imports createActionPart from here.
 * Own module, never the shared page chunk.
 */
import type { ActionPartBinding, ActionPartDecl, Transport } from "../../../shared/settings-kit";
import type { Action, ActionPartSpec, Setting } from "../../../shared/settings/declare";
import { fillTemplate } from "./action-state";
import type { Cells } from "./cells";
import { made, type ActionOptions, type ActionRun, type ActionShape } from "./action-core";

export type { ActionChosen, ActionOptions, ActionRun } from "./action-core";

/**
 * Makes a part action's binding (item 52): another button of a declared action or composite setting, its words
 * from the declaration's `parts` entry for `key` (a key the declaration doesn't list throws), its mark
 * `<decl id>#<key>` and `decl.of` the declaration it belongs to. Its own question is the part's `confirm` (its
 * `{…}` placeholders filled from `opts.values`), or `opts.question` when given; press, refusal and error are as
 * createAction's.
 */
/** The templates in a part's label and variants, and whether `values` fills every one of its placeholders. */
function fillableTemplate(template: string, values: Readonly<Record<string, string>> | undefined): boolean {
  for (const m of template.matchAll(/\{([^{}]+)\}/g)) if (typeof values?.[m[1]!] !== "string") return false;
  return true;
}

/**
 * A part's label for this binding (item 142): a plain-data template filled from `values` (101's map), or a declared
 * variant. The first placeholder-bearing template of the label and its variants that `values` fills is shown; with none
 * filled, the first without placeholders ("Reset" beside "Back to {default}", "Take It From Both" beside
 * "Take It From {action}"); if neither exists, fillTemplate throws naming the missing placeholder.
 */
function partLabel(id: string, part: ActionPartSpec, values: Readonly<Record<string, string>> | undefined): string {
  const templates = [part.label, ...(part.variants ?? [])];
  const hasPlaceholder = (t: string) => /\{[^{}]+\}/.test(t);
  const chosen = templates.filter(hasPlaceholder).find((t) => fillableTemplate(t, values)) ?? templates.find((t) => !hasPlaceholder(t));
  return fillTemplate(id, chosen ?? part.label, values, "label");
}

export function createActionPart(decl: Action | Setting, key: string, run: ActionRun, transport: Transport, cells: Cells, opts: ActionOptions = {}): ActionPartBinding {
  const part = (decl.parts ?? []).find((p) => p.key === key);
  if (!part) throw new Error(`settings kit: ${decl.id}#${key} is not a declared part of ${decl.id}: declare it in its parts`);
  const id = `${decl.id}#${key}` as const;
  const partDecl: ActionPartDecl = {
    id,
    label: partLabel(id, part, opts.values),
    of: decl,
    ...(part.confirm !== undefined ? { confirm: part.confirm } : {}),
    ...(part.icon !== undefined ? { icon: part.icon } : {}),
    ...(part.iconSmall !== undefined ? { iconSmall: part.iconSmall } : {}),
    ...(part.size !== undefined ? { size: part.size } : {}),
    ...(part.look !== undefined ? { look: part.look } : {}),
  };
  const shape: ActionShape = { id, ...(part.confirm !== undefined ? { confirm: part.confirm } : {}) };
  return made(shape, run, transport, cells, opts, (core) => ({ decl: partDecl, ...core }));
}


