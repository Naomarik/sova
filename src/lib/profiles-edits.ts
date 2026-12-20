// Settings → Profiles' declared composite edit actions (Kit item 156): the pure stage for each declared edit part
// (profiles.yours#new/#duplicate/#reset/#delete, profiles.helpers#choose-helpers/#choose-models/#fallback), shared by
// the screen's CompositeEditButtons and R2's editParts bindings. Each stage reads the form's composite values and
// returns the new values of the settings it changes; the form's Save writes them (and any declared effect).
import type { EditPartBinding, FieldBinding, FormBinding } from "../../shared/settings-kit";
import type { Setting } from "../../shared/settings/declare";
import { createEditPart } from "./settings-kit/composite-edit";
import { mergedDraft, teamsSeedOf } from "./profiles-parts";
import { deleteRefusal, derivedDefaultOf, editableDraftOf, helpersOf, listGroups, type Helpers, type ProfilesDraft } from "./profiles-settings";
import { withDeleted, withDuplicate, withNewProfile, withReset } from "./profiles-edit-helpers";
import { fallbackStage as toggleFallback, type FallbackTarget, type FallbackVariant } from "./profiles-fallback";
import { profilesCopiesNow, profilesListingNow, profilesPickedNow, profilesTeamDefaultsNow } from "./profiles-state";

export type EditPartKey = "new" | "duplicate" | "reset" | "delete" | "choose-helpers" | "choose-models" | "fallback";

export interface ProfilesEditContext {
  /** The open profile key (the screen's row); left out, the picked/default one. */
  key?: string;
  /** Called after a new profile or copy is staged, with its draft key. */
  opened?: (key: string) => void;
  /** Called after a delete is staged. */
  deleted?: () => void;
  /** Called after a reset is staged, with the key of the row to open (a built-in's key when known). */
  reset?: (key: string | null) => void;
  /** The fallback toggle's target route or reviewer (default: Planning, as R2's sample presses). */
  fallbackTarget?: FallbackTarget;
}

type Whole = Readonly<Record<string, unknown>>;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const draftOfWhole = (whole: Whole): ProfilesDraft => mergedDraft(whole["profiles.yours"], whole["profiles.helpers"], (whole["profiles.default"] as string | null | undefined) ?? null);

/** The profile a stage works on: the context's open row, else the picked/default/first row in the draft. */
function targetKeyOf(whole: Whole, ctx: ProfilesEditContext | undefined): string | undefined {
  if (ctx?.key) return ctx.key;
  const d = draftOfWhole(whole);
  const picked = profilesPickedNow();
  const listing = profilesListingNow();
  if (picked && d.rows.some((r) => r.key === picked)) return picked;
  const def = listing?.defaultProfile?.key ?? null;
  if (picked) return picked;
  if (def && d.rows.some((r) => r.key === def)) return def;
  return d.rows[0]?.key;
}

/** The library template new profiles and copies get. */
const templateOf = (): Helpers | null => profilesListingNow()?.template ?? null;

function newProfileStage(whole: Whole, ctx: ProfilesEditContext | undefined): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const listing = profilesListingNow();
  const key = ctx?.key ?? targetKeyOf(whole, ctx);
  const all = listGroups(d, listing?.joined ?? [], null, null, profilesCopiesNow());
  const rowsAll = [...all.yours, ...all.project, ...all.builtin];
  const c = rowsAll.find((r) => r.key === key) ?? rowsAll.find((r) => r.isDefault) ?? rowsAll[0];
  const src = c ? d.rows.find((r) => r.key === c.key) : undefined;
  const wired = c && !src ? (listing?.joined ?? []).find((w) => w.key === c.key) : undefined;
  const from = src
    ? { model: src.model, thinking: src.thinking, helpers: src.lib ? (d.library[src.lib] ?? null) : null }
    : wired
      ? { model: wired.session?.model ?? null, thinking: wired.session?.thinking ?? null, helpers: wired.library ? helpersOf(wired.library) : null }
      : null;
  const out = withNewProfile(d, from, templateOf());
  ctx?.opened?.(out.key);
  return { "profiles.yours": { rows: out.draft.rows }, "profiles.helpers": { library: out.draft.library } };
}

function duplicateStage(whole: Whole, ctx: ProfilesEditContext | undefined): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = targetKeyOf(whole, ctx);
  if (!key) return {};
  const out = withDuplicate(d, key, templateOf());
  if (out.key === key && !d.rows.some((r) => r.key === out.key)) return {};
  ctx?.opened?.(out.key);
  return { "profiles.yours": { rows: out.draft.rows }, "profiles.helpers": { library: out.draft.library } };
}

function resetStage(whole: Whole, ctx: ProfilesEditContext | undefined, values: Readonly<Record<string, string>>): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = values.key || targetKeyOf(whole, ctx) || "";
  if (!key) return {};
  const listing = profilesListingNow();
  const wire = (listing?.joined ?? []).find((w) => w.key === key);
  // An edited built-in not saved yet: put back the built-in as it was read (the draft becomes clean again, no effect).
  const row = d.rows.find((r) => r.key === key);
  if (row && wire?.group === "builtin" && !wire.replaces && listing) {
    const savedDraft = editableDraftOf(listing.joined ?? [], listing.defaultProfile?.key ?? "sova:default");
    const savedRow = savedDraft.rows.find((r) => r.key === key);
    if (savedRow) {
      const rows = d.rows.map((r) => (r.key === key ? clone(savedRow) : r));
      const library = clone(d.library);
      for (const lib of new Set([row.lib, savedRow.lib].filter((x): x is string => !!x))) {
        const keep = savedDraft.library[lib];
        if (keep) library[lib] = clone(keep);
        else delete library[lib];
      }
      ctx?.reset?.(key);
      return { "profiles.yours": { rows }, "profiles.helpers": { library } };
    }
  }
  const next = withReset(d, key);
  const back = wire?.replaces ?? Object.entries(profilesCopiesNow()).find(([, k]) => k === key)?.[0] ?? null;
  ctx?.reset?.(back);
  return { "profiles.yours": { rows: next.rows }, "profiles.helpers": { library: next.library } };
}

function deleteStage(whole: Whole, ctx: ProfilesEditContext | undefined): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = targetKeyOf(whole, ctx);
  if (!key) return {};
  const out = withDeleted(d, key, derivedDefaultOf(profilesListingNow()));
  if (typeof out === "string") return {};
  ctx?.deleted?.();
  return { "profiles.yours": { rows: out.rows }, "profiles.helpers": { library: out.library } };
}

function chooseHelpersStage(whole: Whole, ctx: ProfilesEditContext | undefined): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = targetKeyOf(whole, ctx);
  const template = templateOf();
  const row = key ? d.rows.find((r) => r.key === key) : undefined;
  if (!key || !row || !template) return {};
  const lib = `new:${key}`;
  d.library[lib] = clone(template);
  row.lib = lib;
  return { "profiles.yours": { rows: d.rows }, "profiles.helpers": { library: d.library } };
}

function chooseModelsStage(whole: Whole, ctx: ProfilesEditContext | undefined): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = targetKeyOf(whole, ctx);
  const row = key ? d.rows.find((r) => r.key === key) : undefined;
  const h = row?.lib ? d.library[row.lib] : undefined;
  if (!row || !h) return {};
  const seed = teamsSeedOf(h.teams, profilesTeamDefaultsNow()?.defaults);
  if (!seed) return {};
  h.teams = seed;
  return { "profiles.helpers": { library: d.library } };
}

/** The stage of one declared edit part (Kit 156), over the form's composite values. */
export function editStage(part: EditPartKey, ctx?: ProfilesEditContext, variant?: FallbackVariant): (whole: Whole, values: Readonly<Record<string, string>>) => Record<string, unknown> {
  switch (part) {
    case "new":
      return (whole) => newProfileStage(whole, ctx);
    case "duplicate":
      return (whole) => duplicateStage(whole, ctx);
    case "reset":
      return (whole, values) => resetStage(whole, ctx, values);
    case "delete":
      return (whole) => deleteStage(whole, ctx);
    case "choose-helpers":
      return (whole) => chooseHelpersStage(whole, ctx);
    case "choose-models":
      return (whole) => chooseModelsStage(whole, ctx);
    case "fallback":
      return (whole) => fallbackStage(whole, ctx, variant);
  }
}

function fallbackStage(whole: Whole, ctx: ProfilesEditContext | undefined, variant?: FallbackVariant): Record<string, unknown> {
  const d = draftOfWhole(whole);
  const key = targetKeyOf(whole, ctx);
  const row = key ? d.rows.find((r) => r.key === key) : undefined;
  const h = row?.lib ? d.library[row.lib] : undefined;
  if (!row || !h || !row.lib) return {};
  const next = toggleFallback(whole["profiles.helpers"], row.lib, ctx?.fallbackTarget ?? { kind: "delegate", route: "planning" }, variant);
  return { "profiles.helpers": next };
}

/** Delete's refused reason for the open row (the screen's own disabled reason), or null. */
export function deleteEditOff(form: FormBinding<any>, key: string): string | null {
  const d = mergedDraft(form.field("profiles.yours" as never).value(), form.field("profiles.helpers" as never).value(), form.field("profiles.default" as never).value() as string | null);
  return deleteRefusal(d, key, derivedDefaultOf(profilesListingNow()));
}

/** The key R2's edit-part bindings act on: the draft's first row (the seeded sample) or the built-in. */
function r2Key(form: FormBinding<any>): string {
  const d = mergedDraft(form.field("profiles.yours" as never).value(), form.field("profiles.helpers" as never).value(), form.field("profiles.default" as never).value() as string | null);
  return profilesPickedNow() ?? d.rows[0]?.key ?? "user:mine";
}

/**
 * The declared edit parts of a composite setting as bindings over the form's fields (R2's editParts): the screen's
 * own stage functions, with the draft's first row as the open profile for Reset's {key} template.
 */
export function profilesEditParts(decl: Setting<unknown>, form: FormBinding<any>): readonly EditPartBinding[] {
  const field = form.field(decl.id as never) as unknown as FieldBinding<unknown>;
  const otherId = decl.id === "profiles.yours" ? "profiles.helpers" : "profiles.yours";
  const other = form.field(otherId as never) as unknown as FieldBinding<unknown>;
  const defaultField = form.field("profiles.default" as never) as unknown as FieldBinding<unknown>;
  const parts = (decl.parts ?? []).filter((p) => p.edit !== undefined);
  const key = r2Key(form);
  return parts.flatMap((p) => {
    const base = { ...(p.key === "reset" ? { values: { key } } : {}), fields: [other, defaultField] };
    if (p.editVariants?.length)
      return p.editVariants.map((v) =>
        createEditPart(field, p.key, { ...base, variant: v.id, stage: editStage(p.key as EditPartKey, { key }, v.id as FallbackVariant) }),
      );
    return [createEditPart(field, p.key, { ...base, stage: editStage(p.key as EditPartKey, { key }) })];
  });
}

