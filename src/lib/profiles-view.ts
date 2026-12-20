// Settings → Profiles' view helpers (the open profile, its draft halves and a raw local button's off state), shared by
// the screen and its lazily loaded bodies (the Starts tab body, the open-row worker details).
import { OFF_KEY } from "../../shared/profiles";
import type { FormBinding } from "../../shared/settings-kit";
import { mergedDraft } from "./profiles-parts";
import { editableDraftOf, listGroups, type DraftRow, type ListRow, type ProfilesDraft } from "./profiles-settings";
import { profilesCopiesNow, profilesListingNow, profilesPickedNow } from "./profiles-state";

/** The page's form (the one holding profiles.yours). */
export const formIn = (forms: readonly FormBinding<any>[]): FormBinding<any> => forms.find((f) => (f.spec.settings as readonly string[]).includes("profiles.yours"))!;

/** The draft in the form's three fields: rows and library, default key. */
export function draftOfForm(form: FormBinding<any>): ProfilesDraft {
  return mergedDraft(
    form.field("profiles.yours" as never).value(),
    form.field("profiles.helpers" as never).value(),
    form.field("profiles.default" as never).value() as string | null,
  );
}

export const thisChatOf = (l: ReturnType<typeof profilesListingNow>): string | null => (l?.thisChat && l.thisChat !== OFF_KEY ? l.thisChat : null);

/** The draft as it was read (yours and the built-ins), for the list's unchanged-built-in and footprint checks. */
export function savedDraftNow(): ProfilesDraft | null {
  const l = profilesListingNow();
  return l ? editableDraftOf(l.joined ?? [], l.defaultProfile?.key ?? OFF_KEY) : null;
}

export function groupsOf(form: FormBinding<any>): ReturnType<typeof listGroups> {
  const l = profilesListingNow();
  return listGroups(draftOfForm(form), l?.joined ?? [], savedDraftNow(), thisChatOf(l), profilesCopiesNow());
}

export const allRowsOf = (form: FormBinding<any>): ListRow[] => {
  const g = groupsOf(form);
  return [...g.yours, ...g.project, ...g.builtin];
};

/** The open profile: the one picked (or asked for), else this chat's, else the default, else the first. */
export function currentRowOf(form: FormBinding<any>): ListRow | undefined {
  const all = allRowsOf(form);
  const copies = profilesCopiesNow();
  const picked = profilesPickedNow();
  const hit = picked ? (all.find((r) => r.key === picked) ?? all.find((r) => r.key === copies[picked]) ?? all.find((r) => r.wire?.replaces === picked)) : undefined;
  return hit ?? all.find((r) => r.thisChat) ?? all.find((r) => r.isDefault) ?? all[0];
}

/** The row's draft half, when it is one of yours in the draft. */
export const draftRowOf = (form: FormBinding<any>, r: ListRow | undefined): DraftRow | undefined => {
  if (!r) return undefined;
  return draftOfForm(form).rows.find((x) => x.key === r.key);
};

/**
 * The open profile's editor identity (the kit rows capture their field at setup, so the editor remounts when this
 * changes, as master's keyed editor did): the open row's key; a built-in edited in place keeps its own key, so its
 * first change never remounts it (focus and open rows stay).
 */
export function editorKeyOf(form: FormBinding<any>): string | undefined {
  const c = currentRowOf(form);
  if (!c) return undefined;
  const picked = profilesPickedNow();
  return picked && c.key !== picked && draftOfForm(form).rows.some((r) => r.key === picked) ? picked : c.key;
}

export const canEdit = (r: ListRow | undefined): boolean => !!r && (r.group === "yours" || r.group === "builtin");
export const readingBy = (f: FormBinding<any>): string | undefined => (!f.loaded() && f.loadError() === null ? `settings-${f.screen}-not-read` : undefined);

/** A raw view-only local button's off state (Kit 88/119): declared reason native disabled, saving aria-disabled. */
export function localOff(form: FormBinding<any>, declared = false): { disabled?: boolean; "aria-disabled"?: "true" } {
  if (form.saving()) return { "aria-disabled": "true" };
  return declared ? { disabled: true } : {};
}
