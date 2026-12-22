// Settings → Profiles' More menu contents, loaded when the More disclosure first opens (profiles-lazy.ts): Duplicate
// (yours), Hide/Show In Picker (saved profiles, at once with its error line), Reset to Defaults (your version of a
// built-in) and Delete (yours, disabled with its refused reason on the default). The summary stays in the screen.
import { Show } from "solid-js";
import type { FormBinding } from "../../shared/settings-kit";
import { ButtonRow } from "../components/form/button-row";
import { EditButton } from "./profiles-edit-button";
import { profilesActionsFor } from "./profiles-live";
import { deleteRefusal, derivedDefaultOf } from "./profiles-settings";
import { currentRowOf, draftOfForm, draftRowOf } from "./profiles-view";
import { profilesHideErrorNow, profilesListingNow } from "./profiles-state";

export function MoreMenu(props: { form: FormBinding<any> }) {
  const form = () => props.form;
  const row = () => currentRowOf(form());
  const draft = () => draftOfForm(form());
  const yours = () => row()?.group === "yours" && !!draftRowOf(form(), row());
  const refusedDelete = () => (row() ? deleteRefusal(draft(), row()!.key, derivedDefaultOf(profilesListingNow())) : null);
  const hideAction = () => {
    const a = profilesActionsFor(form()).hide;
    return row()?.hidden ? { ...a, decl: { ...a.decl, label: "Show In Picker" } } : a;
  };
  return (
    <div class="popover profiles-more-menu">
      <Show when={row()}>
        {(r) => (
          <>
            <Show when={yours()}>
              <span data-item="profiles.yours#duplicate" title={`${r().name} copy`}>
                <EditButton form={form()} part="duplicate" openKey={r().key} both menuRow />
              </span>
            </Show>
            <Show when={!r().unsaved}>
              <span data-item="profiles.hide">
                <ButtonRow action={hideAction()} menuRow />
                {/* The ButtonRow draws a failed action's own error; this line draws only the named-state override. */}
                <Show when={profilesHideErrorNow()}>
                  {(msg) => (
                    <span class="field-error" role="alert">
                      {msg()}
                    </span>
                  )}
                </Show>
              </span>
            </Show>
            <Show when={yours() && r().editedBuiltin}>
              <EditButton form={form()} part="reset" openKey={r().key} both menuRow />
            </Show>
            <Show when={yours() && !r().editedBuiltin}>
              <div class="popover-sep" role="separator" />
              <span data-item="profiles.yours#delete" title={refusedDelete() ?? undefined}>
                <EditButton form={form()} part="delete" openKey={r().key} disabled={refusedDelete() ?? null} both menuRow />
                <Show when={refusedDelete()}>
                  {(why) => <span class="field-hint profiles-more-why">{why()}</span>}
                </Show>
              </span>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}
