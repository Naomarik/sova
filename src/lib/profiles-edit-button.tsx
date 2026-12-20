// Settings → Profiles' declared composite edit button (Kit 156): one EditButton drawn by the screen's New Profile and
// More menu and by the missing-helpers block. The edit stages (./profiles-edits) load on the first press through
// profiles-lazy; a press before the chunk arrives is kept and retried once it loads.
import type { FormBinding } from "../../shared/settings-kit";
import { CompositeEditButton } from "../components/form/composite-edit";
import { profilesLive } from "./profiles-draft";
import { loadProfilesEdits, profilesEditsNow } from "./profiles-lazy";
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
  let holder: HTMLSpanElement | undefined;
  const retry = () => {
    const btn = holder?.querySelector("button") as (HTMLButtonElement & { props?: { onClick?: (e: unknown) => void } }) | null;
    if (!btn) return;
    if (typeof btn.click === "function") btn.click();
    else btn.props?.onClick?.({ currentTarget: btn, target: btn, preventDefault() {}, stopPropagation() {} });
  };
  // The edit stages load on the first press of an edit button (profiles-lazy.ts); the press is kept and re-run once loaded.
  const stage = (whole: Readonly<Record<string, unknown>>, vals: Readonly<Record<string, string>>): Readonly<Record<string, unknown>> => {
    const mod = profilesEditsNow();
    if (mod) return mod.editStage(props.part, ctx)(whole, vals);
    void loadProfilesEdits().then(retry);
    return {};
  };
  return (
    <span ref={(el) => (holder = el as HTMLSpanElement)}>
      <CompositeEditButton
        field={field()}
        part={props.part}
        stage={stage}
        fields={[...(props.both === false ? [] : [other()]), props.form.field("profiles.default" as never) as never]}
        values={values}
        disabled={props.disabled ?? null}
      />
    </span>
  );
}
