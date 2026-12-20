/**
 * Settings kit (item 156): composite edit actions. A G3 composite editor's buttons that stage a draft change with no
 * write of their own (add, duplicate, delete, reset; row add, remove, toggle) are DECLARED PARTS of the composite
 * setting (`Setting.parts` with `edit`: what it stages and any declared server effect, shared/settings/declare.ts).
 * Their binding stages through the composite's field binding(s) (`field.pick`), so the form's own Save writes the
 * staged value; nothing is sent at the press. A declared effect (route + body, body strings 101 templates filled from
 * the binding's plain-data `values`) travels with the staged edit and is taken at save through `editEffects(next)` —
 * the screen's FormSpec.write sends it; when the press stages no change (the same value, e.g. Reset on an unsaved
 * copy), no effect is carried. Pure: no DOM, no Solid. Own module, never imported by the shared page chunk.
 */
import type { ActionPartSpec, EditVariantId, EditVariantSpec, Setting } from "../../../shared/settings/declare";
import type { EditPartBinding, EditPartDecl, FieldBinding, SettingOnlyId, StagedEditEffect } from "../../../shared/settings-kit";
import { fillTemplate } from "./action-state";
import { same } from "./form";

/** What a composite edit action's press needs: its stage, other composites it changes, and its plain-data values. */
export interface EditPartOptions {
  /**
   * The stage: every composite value the press reads (keyed by setting id; the owning setting first) and the binding's
   * plain-data values in, the new value of each setting it changes out. An entry equal to the current value is not
   * picked; an absent entry is unchanged (Profiles: New Profile appends a row and a library half; Add Fallback sets
   * one route's fallback).
   */
  stage(
    whole: Readonly<Record<string, unknown>>,
    values: Readonly<Record<string, string>>,
  ): Readonly<Record<string, unknown>>;
  /** Other composite settings of the same form the stage changes too (the owning field is always read and picked). */
  fields?: readonly FieldBinding<unknown>[];
  /** Plain data for the declared label/variants and effect body templates (101's rule: a missing key throws by name). */
  values?: Readonly<Record<string, string>>;
  /** Item 160: the declared variant to draw and press (its own label and declared change); left out, the part itself. */
  variant?: EditVariantId;
  /** The screen's own reason it can't be pressed now, plain data, or null. */
  disabled?: string | null;
}

const hasPlaceholder = (template: string): boolean => /\{[^{}]+\}/.test(template);

/** Whether `values` fills every placeholder of `template` (item 101/142). */
function fillable(template: string, values: Readonly<Record<string, string>> | undefined): boolean {
  for (const m of template.matchAll(/\{([^{}]+)\}/g)) if (typeof values?.[m[1]!] !== "string") return false;
  return true;
}

/** One declared variant of an edit part (item 160); throws naming the part and its declared ids when absent. */
function editVariantOf(id: string, part: ActionPartSpec, variant: EditVariantId): EditVariantSpec {
  const found = part.editVariants?.find((v) => v.id === variant);
  if (!found) throw new Error(`settings kit: ${id} has no declared variant "${variant}"${part.editVariants?.length ? ` (declared: ${part.editVariants.map((v) => v.id).join(", ")})` : " (it declares no variants)"}`);
  return found;
}

/**
 * A declared edit part's label for these values (item 142's rule, as actions.ts's partLabel): the first
 * placeholder-bearing template of the label and its variants that `values` fills, else the first without
 * placeholders; a missing placeholder throws naming the part. With a declared variant (item 160), that variant's
 * own label alone is used; an undeclared variant throws naming the part and its declared ids.
 */
export function editPartLabel(id: string, part: ActionPartSpec, values: Readonly<Record<string, string>> | undefined, variant?: EditVariantId): string {
  const templates =
    variant !== undefined
      ? [editVariantOf(id, part, variant).label]
      : [part.label, ...(part.variants ?? []), ...(part.editVariants ?? []).map((v) => v.label)];
  const chosen = templates.filter(hasPlaceholder).find((t) => fillable(t, values)) ?? templates.find((t) => !hasPlaceholder(t));
  return fillTemplate(id, chosen ?? part.label, values, "label");
}

/** The declared part spec of a composite edit action; throws naming the setting and key when it isn't one. */
export function editPartSpec(decl: Setting<unknown>, key: string): ActionPartSpec {
  const part = (decl.parts ?? []).find((p) => p.key === key);
  if (!part) throw new Error(`settings kit: ${decl.id}#${key} is not a declared part of ${decl.id}: declare it in its parts`);
  if (!part.edit) throw new Error(`settings kit: ${decl.id}#${key} is not an edit part: declare edit on its part`);
  return part;
}

/** A declared edit part's handle: mark, filled label, the owning setting and its plain-data change spec (or variant's). */
export function editPartDecl(decl: Setting<unknown>, key: string, values?: Readonly<Record<string, string>>, variant?: EditVariantId): EditPartDecl {
  const part = editPartSpec(decl, key);
  const id = `${String(decl.id)}#${key}` as EditPartDecl["id"];
  const chosen = variant !== undefined ? editVariantOf(id, part, variant) : undefined;
  return {
    id,
    of: decl,
    label: editPartLabel(id, part, values, variant),
    edit: chosen ? chosen.edit : part.edit!,
    ...(variant !== undefined ? { variant } : {}),
    ...(part.icon !== undefined ? { icon: part.icon } : {}),
    ...(part.iconSmall !== undefined ? { iconSmall: part.iconSmall } : {}),
    ...(part.size !== undefined ? { size: part.size } : {}),
    ...(part.look !== undefined ? { look: part.look } : {}),
  };
}

/** One declared effect filled from the binding's plain-data values: its route, method (POST when left out) and body. */
function filledEffect(id: string, effect: NonNullable<ActionPartSpec["edit"]>["effect"], values: Readonly<Record<string, string>>): Omit<StagedEditEffect, "setting"> {
  const src = effect!;
  const method = src.method ?? "POST";
  const body = src.body
    ? Object.fromEntries(
        Object.entries(src.body).map(([k, v]) => [k, typeof v === "string" ? fillTemplate(id, v, values, "effect body") : v]),
      )
    : undefined;
  return { route: src.route, method, ...(body !== undefined ? { body } : {}) };
}

interface PendingEdit {
  setting: SettingOnlyId;
  staged: unknown;
  effect: StagedEditEffect;
}

/** The staged edits' declared effects not yet taken at a save (keyed by the composite setting's staged value). */
const pending: PendingEdit[] = [];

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
 * The binding of one declared composite edit action: pressing stages through the owning field binding (and any other
 * composite fields the stage changes), never writing to the server; a declared effect is carried to the save when the
 * press changed a value. The declaration's part key must exist and carry `edit` (throws naming the setting and key).
 */
export function createEditPart(field: FieldBinding<unknown>, key: string, opts: EditPartOptions): EditPartBinding {
  const values = opts.values ?? {};
  const decl = editPartDecl(field.decl as unknown as Setting<unknown>, key, values, opts.variant);
  const fields = [field, ...(opts.fields ?? []).filter((f) => f !== field)];
  const effect = decl.edit.effect ? filledEffect(decl.id, decl.edit.effect, values) : null;
  const own = () => opts.disabled ?? null;
  return {
    decl,
    disabled: own,
    press() {
      if (own() !== null || field.disabled() !== null) return;
      const whole = Object.fromEntries(fields.map((f) => [f.decl.id, f.value()]));
      const next = opts.stage(whole, values) ?? {};
      const changes: { f: FieldBinding<unknown>; before: unknown; after: unknown }[] = [];
      for (const f of fields) {
        if (!Object.hasOwn(next, f.decl.id)) continue;
        const before = f.value();
        const after = (next as Record<string, unknown>)[f.decl.id];
        if (same(before, after)) continue;
        changes.push({ f, before, after });
      }
      if (changes.length === 0) return;
      for (const c of changes) c.f.pick(c.after);
      if (effect) pending.push({ setting: field.decl.id as SettingOnlyId, staged: field.value(), effect: { setting: field.decl.id as SettingOnlyId, ...effect } });
    },
  };
}

/** Whether an edit button is off, its native/aria state, why it is off for screen readers, and whether a press is ignored (as pickOff, item 120). */
export function editOff(
  binding: EditPartBinding,
  field: FieldBinding<unknown>,
  fields: readonly FieldBinding<unknown>[] = [],
): { disabled: boolean; ariaDisabled: "true" | undefined; ignore: boolean; why: string | null } {
  const own = binding.disabled();
  const fieldWhy = [field, ...fields].map((f) => f.disabled()).find((w) => w !== null) ?? null;
  const writing = [field, ...fields].some((f) => f.form.saving()) || [field, ...fields].some((f) => f.atOnce()?.state === "saving");
  const off = own !== null || fieldWhy !== null || writing;
  return {
    disabled: off && !writing,
    ariaDisabled: writing ? "true" : undefined,
    ignore: off,
    why: field.form.loaded() ? (own ?? fieldWhy) : null,
  };
}
