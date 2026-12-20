/**
 * Settings kit (item 167): the save-time half of composite edit actions — pressing (awaiting a screen's stage and
 * staging its change through the field bindings), filling a declared effect's route body from the binding's plain-data
 * values, the pending list of staged edits' effects, taking them at save (`editEffects`) and forgetting them
 * (`clearEditEffects`). Its own module, loaded through the exact user-action import in composite-edit.ts on a press
 * (never on open); the core's own exports delegate here. Pure: no DOM, no Solid. Own module, never imported by the
 * shared page chunk.
 */
import type { ActionPartSpec, EditVariantId } from "../../../shared/settings/declare";
import type { EditPartDecl, FieldBinding, SettingOnlyId, StagedEditEffect } from "../../../shared/settings-kit";
import { fillTemplate } from "./action-state";
import { same } from "./form";

/** A declared edit part's effect spec (the declaration's own, plain data). */
export type EditEffectSpec = NonNullable<ActionPartSpec["edit"]>["effect"];

/** What a press stages: the screen's stage (sync or answering a promise), the fields it reads and changes, and its values. */
export interface PressEditPart {
  field: FieldBinding<unknown>;
  fields: readonly FieldBinding<unknown>[];
  decl: EditPartDecl;
  values: Readonly<Record<string, string>>;
  stage(
    whole: Readonly<Record<string, unknown>>,
    values: Readonly<Record<string, string>>,
  ):
    | Readonly<Record<string, unknown>>
    | Promise<Readonly<Record<string, unknown>>>;
}

/** One declared effect filled from the binding's plain-data values: its route, method (POST when left out) and body. */
export function filledEffect(id: string, effect: EditEffectSpec, values: Readonly<Record<string, string>>): Omit<StagedEditEffect, "setting"> {
  const src = effect!;
  const method = src.method ?? "POST";
  const body = src.body
    ? Object.fromEntries(
        Object.entries(src.body).map(([k, v]) => [k, typeof v === "string" ? fillTemplate(id, v, values, "effect body") : v]),
      )
    : undefined;
  return { route: src.route, method, ...(body !== undefined ? { body } : {}) };
}

/** A staged edit's declared effect, not yet taken at a save (keyed by the composite setting's staged value). */
export interface PendingEdit {
  setting: SettingOnlyId;
  staged: unknown;
  effect: StagedEditEffect;
}

/** The staged edits' declared effects not yet taken at a save (keyed by the composite setting's staged value). */
const pending: PendingEdit[] = [];

/** Records a staged edit's declared effect, carried to the save while its staged value is still the draft's. */
export function recordEditEffect(edit: PendingEdit): void {
  pending.push(edit);
}

/** Forgets every pending edit effect (a form's reset/discard at the visit's end, and tests). */
export function clearEditEffects(): void {
  pending.length = 0;
}

/**
 * The declared effects a save of `next` carries (item 156): those whose staged value is still the composite setting's
 * value in `next` (the edit is still in the draft). Entries whose staged value is no longer there (discarded or
 * replaced by another edit) are dropped. Returns each effect once, in the order they were staged; the screen's
 * FormSpec.write sends them (route, method, body) at save, never before it.
 */
export function editEffects(next: Readonly<Record<string, unknown>>): readonly StagedEditEffect[] {
  const out: StagedEditEffect[] = [];
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i]!;
    if (!Object.hasOwn(next, p.setting)) continue;
    if (!same(next[p.setting], p.staged)) {
      pending.splice(i, 1);
      continue;
    }
    if (!out.some((e) => e.setting === p.setting && e.route === p.effect.route && e.method === p.effect.method && JSON.stringify(e.body) === JSON.stringify(p.effect.body))) out.push(p.effect);
  }
  return out.reverse();
}

/**
 * A press of a declared composite edit action (item 156/167): awaits the screen's stage over the current composite
 * values, picks each changed setting through its field binding (never writing to the server), and records the
 * declared effect, filled from the binding's plain-data values, with the staged value when one is declared.
 */
export async function pressEditPart(args: PressEditPart): Promise<void> {
  const { field, fields, decl, values } = args;
  const effectSpec = decl.edit.effect;
  const setting = field.decl.id as SettingOnlyId;
  const effect = effectSpec ? { setting, ...filledEffect(decl.id, effectSpec, values) } : null;
  const whole = Object.fromEntries(fields.map((f) => [f.decl.id, f.value()]));
  const staged = await args.stage(whole, values);
  const next = (staged ?? {}) as Readonly<Record<string, unknown>>;
  const changes: { f: FieldBinding<unknown>; after: unknown }[] = [];
  for (const f of fields) {
    if (!Object.hasOwn(next, f.decl.id)) continue;
    const before = f.value();
    const after = (next as Record<string, unknown>)[f.decl.id];
    if (same(before, after)) continue;
    changes.push({ f, after });
  }
  if (changes.length === 0) return;
  for (const c of changes) c.f.pick(c.after);
  if (effect) recordEditEffect({ setting, staged: field.value(), effect });
}
