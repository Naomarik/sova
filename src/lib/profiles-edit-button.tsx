// Settings → Profiles' declared composite edit button (Kit 156): one EditButton drawn by the screen's New Profile and
// More menu and by the missing-helpers block. The edit stages (./profiles-edits) and click-only helpers
// (./profiles-edit-helpers) load on the first press through profiles-lazy (Kit 167 awaits the async stage while the
// button stays busy; no retry click).
import type { FormBinding } from "../../shared/settings-kit";
import { CompositeEditButton } from "../components/form/composite-edit";
import { profilesLive } from "./profiles-draft";
import { loadProfilesEditHelpers, loadProfilesEdits, profilesEditHelpersNow, profilesEditsNow } from "./profiles-lazy";
import type { EditPartKey } from "./profiles-edits";

export function EditButton(props: { form: FormBinding<any>; part: EditPartKey; openKey?: string; disabled?: string | null; focusName?: boolean; menuRow?: boolean; ownLine?: boolean }) {
  const yours = props.part === "new" || props.part === "duplicate" || props.part === "reset" || props.part === "delete";
  const field = () => props.form.field((yours ? "profiles.yours" : "profiles.helpers") as never) as never;
  // Always handed to the stage: each one finds the open profile in the rows and its helpers in the library.
  const other = () => props.form.field((yours ? "profiles.helpers" : "profiles.yours") as never) as never;
  /** The kit names a profile's name box `setting-profiles.yours#name:<row key>`; focus that real input once the keyed editor has drawn it. */
  const focusNameInput = (key: string, tries = 10): void => {
    const run = (): void => {
      const el = typeof document !== "undefined" ? document.getElementById(`setting-profiles.yours#name:${key}`) : null;
      if (el && typeof (el as HTMLElement).focus === "function") {
        (el as HTMLElement).focus();
        return;
      }
      if (tries > 0 && typeof setTimeout !== "undefined") setTimeout(() => focusNameInput(key, tries - 1), 0);
    };
    if (typeof queueMicrotask !== "undefined") queueMicrotask(run);
    else run();
  };
  const ctx = {
    get key() {
      return props.openKey;
    },
    opened: (k: string) => {
      profilesLive.pick(k);
      if (props.focusName) focusNameInput(k);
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
      fields={[other(), props.form.field("profiles.default" as never) as never]}
      values={values}
      disabled={props.disabled ?? null}
      menuRow={props.menuRow}
      ownLine={props.ownLine}
    />
  );
}
