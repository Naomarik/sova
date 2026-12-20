/** Settings → Accounts: the Other provider part — the provider picker and the chosen provider's key row. */
import { Show, type JSX } from "solid-js";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import * as keysSlice from "./accounts-slice-keys";
import { OtherProvider } from "./accounts-other-provider";

export const slice: PartSlice = { ...keysSlice };

export function OtherBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const info = () => ctx.live.keys.get();
  return (
    <>
      <div data-item="accounts.api-keys#other-intro">
        <h4 class="settings-type-title">Other provider</h4>
        <p class="field-hint">Save a key for any other provider your chats can use. Sova saves it as given and doesn't check it.</p>
      </div>
      <Show when={info()}>
        {(i) => <OtherProvider info={i()} ctx={ctx} edit={props} />}
      </Show>
    </>
  );
}
