/** Settings → Accounts' shared API key row (§6 Provider API keys), used by every key provider's part. */
import { onMount, Show, type JSX } from "solid-js";
import type { ProviderKeyRow, ProviderKeysInfo } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import { settingsPath } from "../../shared/settings-screen-names";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { partOf } from "./accounts-part-utils";
import { modelList } from "./models";
import { enabledCount, modelPolicy } from "./model-policy";
import { chipOf } from "./provider-keys-view";
import { lastCheckedText, maskKey, sourceText } from "./provider-keys-row";
import { openSettings } from "./settings-nav";
import { clearFormSaveError } from "./settings-kit/form";
import * as keysSlice from "./accounts-slice-keys";
import { TextField } from "../components/form";
import { ButtonRow } from "../components/form/button-row";
import { TextRow } from "../components/form/rows";
import { PartSaveButton } from "../components/form/part-save";
import { Chip } from "../components/ui";
import "../components/ProviderKeysBody.css";

/** One provider's API key row (§6 Provider API keys). */
export function KeyRow(props: {
  ctx: AccountsEditorCtx;
  edit: EditorProps<any>;
  provider: string;
  title: string;
  lead?: string;
  row: ProviderKeyRow | undefined;
  info: ProviderKeysInfo;
  findings?: (r: () => ProviderKeyRow | undefined) => JSX.Element;
}): JSX.Element {
  const ctx = props.ctx;
  const { live, form, ui, keyRow } = ctx;
  const [keyShown, setKeyShown] = ui.keyShown;
  const [keyRefused, setKeyRefused] = ui.keyRefused;
  const [keyError, setKeyError] = ui.keyError;
  const [keyBusy] = ui.keyBusy;
  const [keyReplacing, setKeyReplacing] = ui.keyReplacing;
  const [keyCopied] = ui.keyCopied;
  const [keyCopyFailed] = ui.keyCopyFailed;
  const [now] = ui.now;
  const info = () => props.info;
  const r = () => live.keys.get()?.rows.find((x) => x.provider === props.provider) ?? props.row;
  const acts = () => keysSlice.keyActionFor(ctx, props.provider);
  const chip = () => chipOf(r() ?? { status: "nokey" }, !!keyRefused()[props.provider]);
  const editing = () => !r()?.saved || !!keyReplacing()[props.provider];
  const shown = () => keyShown()[props.provider] ?? null;
  const busy = () => keyBusy()[props.provider] ?? null;
  const keyBusyNow = (): boolean => !!busy() || acts().remove.running() || acts().test.running();
  const keyPart = () =>
    partOf(props.edit, "accounts.api-keys", props.provider, {
      label: `Paste the ${r()?.name ?? props.provider} key`,
      kind: "text",
      secret: true,
      // The key is never read back from the server (the read holds no secret); the sent value is the part's text.
      read: (whole: Record<string, unknown> | undefined) => String((whole ?? {})[props.provider] ?? ""),
      toValue: (whole: Record<string, unknown> | undefined, v: string) => ({ ...(whole ?? {}), [props.provider]: v }),
      inForce: () =>
        r()?.otherSignIn
          ? { value: "", stored: undefined, why: "overridden" as const, from: `${r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.` }
          : undefined,
    });
  const masked = () => shown() ?? (r()!.command ? "A command saved on this computer" : maskKey(r()!.last4));
  const show = () => keyRow.show(props.provider);
  const copy = () => keyRow.copy(props.provider);
  const hideShown = () => keyRow.hide(props.provider);
  const cancelReplace = () => {
    setKeyReplacing((s) => ({ ...s, [props.provider]: false }));
    keyPart().input("");
    setKeyRefused((s) => ({ ...s, [props.provider]: null }));
    setKeyError((s) => ({ ...s, [props.provider]: null }));
    clearFormSaveError(form);
  };
  // A key in use that was never checked (saved before, or from the environment) is checked once on opening.
  onMount(() => keysSlice.maybeFirstOpenKey(ctx, props.provider));
  const modelsCount = () => {
    const list = modelList();
    const pol = modelPolicy();
    if (!list || !pol) return null;
    const mine = list.filter((m) => m.provider === r()?.provider);
    return mine.length ? { n: enabledCount(pol, mine), m: mine.length } : null;
  };

  return (
    <div class="accounts-key" data-testid={`key-row-${props.provider}`}>
      <div class="accounts-key-head">
        <h4 class="accounts-key-title" data-item="accounts.api-keys#chip">
          {props.title}{" "}
          <span data-item={keyRefused()[props.provider] ? "accounts.api-keys#refused" : undefined}>
            <Chip tone={chip().tone}>{chip().text}</Chip>
          </span>
        </h4>
      </div>
      <Show when={props.lead}>{(l) => <p class="field-hint" data-item="accounts.api-keys#billing">{l()}</p>}</Show>
      <Show when={r()?.envName}>
        <p class="field-hint" data-item="accounts.api-keys#in-use">
          Key in use: {sourceText(r()!)}
          {r()!.source === "saved" && r()!.envSet ? `. The saved key wins over ${r()!.envName}.` : ""}
        </p>
      </Show>
      <Show when={r()?.otherSignIn}>
        <p class="field-hint" data-item="accounts.api-keys#other-sign-in">
          {r()!.name} holds a sign-in of another kind on this computer, so no key can be saved over it here.
        </p>
      </Show>
      <Show
        when={editing()}
        fallback={
          <div class="accounts-key-field">
            <div data-item="accounts.api-keys#masked" title={masked()}>
              <TextField
                {...{
                  label: `${r()!.name} key`,
                  hideLabel: true,
                  inputClass: "input-mono",
                  readOnly: true,
                  value: masked(),
                  onInput: () => {},
                }}
              />
            </div>
            <span class="button-row" data-item="accounts.api-keys#show">
              <Show when={r()!.saved && !r()!.command && info().revealAllowed}>
                <Show
                  when={shown()}
                  fallback={
                    <button type="button" class="button button-sm" data-local="Show Key" disabled={keyBusyNow()} onClick={() => void show()}>
                      Show
                    </button>
                  }
                >
                  <button type="button" class="button button-sm" data-local="Copy Key" onClick={() => void copy()}>
                    {keyCopied()[props.provider] ? "Copied" : "Copy"}
                  </button>
                  <button type="button" class="button button-sm button-ghost" data-local="Hide Key" onClick={hideShown}>
                    Hide
                  </button>
                </Show>
              </Show>
              <Show when={!acts().remove.asking()}>
                <button
                  type="button"
                  class="button button-sm"
                  data-local="Replace Key"
                  data-item="accounts.api-keys#replace"
                  disabled={keyBusyNow()}
                  onClick={() => {
                    hideShown();
                    setKeyReplacing((s) => ({ ...s, [props.provider]: true }));
                  }}
                >
                  Replace
                </button>
              </Show>
              <ButtonRow action={acts().remove} label="Remove" look="destructive" confirmCopy={{ confirm: "Remove Key", cancel: "Cancel" }} />
            </span>
            <Show when={r()!.saved && !r()!.command && !info().revealAllowed}>
              <p class="field-hint" data-item="accounts.api-keys#show-here-only">
                Keys can only be read back on this computer.
              </p>
            </Show>
          </div>
        }
      >
        <div class="accounts-key-field">
          <div data-item="accounts.api-keys" aria-labelledby={`key-paste-title-${props.provider}`}>
            <span class="visually-hidden" id={`key-paste-title-${props.provider}`}>
              API key
            </span>
            <TextRow field={keyPart()} copy={{ placeholder: "Paste the key" }} />
          </div>
          <span class="button-row" data-item="accounts.api-keys#save">
            <PartSaveButton
              field={keyPart()}
              label={keyBusy()[props.provider] === "save" || form.saving() ? (r()?.checkable ? "Checking…" : "Saving…") : "Save"}
            />
            <Show when={keyReplacing()[props.provider]}>
              <button type="button" class="button button-sm button-ghost" data-local="Cancel Replace" data-item="accounts.api-keys#cancel" onClick={cancelReplace}>
                Cancel
              </button>
            </Show>
          </span>
        </div>
      </Show>
      <Show when={keyRefused()[props.provider]}>
        {(why) => (
          <p class="field-error" data-item="accounts.api-keys#refused">
            {sentence(why())} Nothing was saved; {r()?.saved ? "the saved key stays" : "no key is saved"}.
          </p>
        )}
      </Show>
      <Show when={keyError()[props.provider]}>
        {(e) => (
          <p class="field-error" data-item="accounts.api-keys#action-failed" role="alert">
            {e()}
          </p>
        )}
      </Show>
      <Show when={keyCopyFailed()[props.provider]}>
        {(e) => (
          <p class="field-error" data-item="accounts.api-keys#copy-failed" role="alert">
            {e()}
          </p>
        )}
      </Show>
      <Show when={r()?.checkable && r()?.source !== "none"}>
        <div class="accounts-key-check">
          <p class="field-hint" aria-live="polite" data-item="accounts.test-key#last-check">
            {busy() === "test" ? "Checking…" : r()!.command ? "A command key isn't checked." : lastCheckedText(r()!.lastCheck, now())}
            <Show when={busy() !== "test" && r()!.lastCheck?.result !== "accepted" && r()!.lastCheck?.reason}>{(why) => ` · ${why()}`}</Show>
          </p>
          <ButtonRow action={acts().test} />
        </div>
      </Show>
      {props.findings?.(r)}
      <Show when={info().meshSharesLogins}>
        <p class="field-hint" data-item="accounts.api-keys#shared">
          Shared with the computers in your mesh that get logins.{" "}
          <button type="button" class="button-link" data-local="Mesh settings" onClick={() => openSettings("mesh")}>
            Mesh settings
          </button>
        </p>
      </Show>
      <Show when={r() && !r()!.providerEnabled}>
        <p class="field-hint" data-item="accounts.api-keys#provider-off">
          {r()!.name} is switched off in {settingsPath("models")}, so its models aren't offered.{" "}
          <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
            Open Models
          </button>
          <Show when={modelsCount()}>{(c) => <span> · Models Policy · {c().n} of {c().m} enabled</span>}</Show>
        </p>
      </Show>
    </div>
  );
}
