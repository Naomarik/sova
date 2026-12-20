// Settings → Profiles' declared composite edit button (Kit 156): one EditButton drawn by the screen's New Profile and
// More menu and by the missing-helpers block. The edit stages (./profiles-edits) and click-only helpers
// (./profiles-edit-helpers) load on the first press through profiles-lazy (Kit 167 awaits the async stage while the
// button stays busy; no retry click).
import type { FormBinding } from "../../shared/settings-kit";
import { CompositeEditButton } from "../components/form/composite-edit";
import { profilesLive } from "./profiles-draft";
import { loadProfilesEditHelpers, loadProfilesEdits, profilesEditHelpersNow, profilesEditsNow } from "./profiles-lazy";
import type { EditPartKey } from "./profiles-edits";

export function EditButton(props: { form: FormBinding<any>; part: EditPartKey; openKey?: string; disabled?: string | null; focusName?: boolean; both?: boolean }) {
  const yours = props.part === "new" || props.part === "duplicate" || props.part === "reset" || props.part === "delete";
  const field = () => props.form.field((yours ? "profiles.yours" : "profiles.helpers") as never) as never;
  const other = () => props.form.field((yours ? "profiles.helpers" : "profiles.yours") as never) as never;
  const ctx = {
    get key() {
      return props.openKey;
    },
    opened: (k: string) => {
      profilesLive.pick(k);
      if (props.focusName) queueMicrotask(() => (typeof document !== "undefined" ? document.getElementById("profile-name")?.focus() : undefined));
    },
    deleted: () => profilesLive.pick(null),
    reset: (k: string | null) => {
      if (k) profilesLive.pick(k);
    },
  };
  const values = props.part === "reset" ? ({ get key() { return props.openKey ?? ""; } } as Record<string, string>) : undefined;
  // The edit stages and click-only helpers load on the first press (profiles-lazy.ts); Kit 167 awaits this stage.
  const stage = async (whole: Readonly<Record<string, unknown>>, vals: Readonly<Record<string, string>>): Promise<Readonly<Record<string, unknown>>> => {
    let mod = profilesEditsNow();
    if (!mod) mod = await loadProfilesEdits();
    if (!profilesEditHelpersNow()) await loadProfilesEditHelpers();
    return mod.editStage(props.part, ctx)(whole, vals);
  };
  return (
    <CompositeEditButton
      field={field()}
      part={props.part}
      stage={stage}
      fields={[...(props.both === false ? [] : [other()]), props.form.field("profiles.default" as never) as never]}
      values={values}
      disabled={props.disabled ?? null}
    />
  );
}
