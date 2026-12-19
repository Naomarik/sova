/** Settings → Accounts: the Fireworks part — the shared key row plus its check line, findings and US-only note. */
import { Show, type JSX } from "solid-js";
import type { ProviderKeyRow } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { settingsPath } from "../../shared/settings-screen-names";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { awaitingFirstCheck, CHECK_START_MS } from "./fireworks-wait";
import { COMMAND_KEY_LINE, fireworksLine, warnsNoModels } from "./fireworks-check";
import * as fwSlice from "./accounts-slice-fireworks";
import * as keysSlice from "./accounts-slice-keys";
import { KeyRow } from "./accounts-key-row";
import { openSettings } from "./settings-nav";
import { Banner } from "../components/ui";

export const slice: PartSlice = {
  ...fwSlice,
  keyTestRun: keysSlice.keyTestRun,
  keyRemoveRun: keysSlice.keyRemoveRun,
  keyShowRun: keysSlice.keyShowRun,
  keyCopyRun: keysSlice.keyCopyRun,
};

export function FireworksBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const { live, ui } = ctx;
  const [fireworks] = ui.fireworks;
  const [now] = ui.now;
  const info = () => live.keys.get();
  const fw = () => fireworks();
  const fwChecking = (): boolean => {
    const f = fw();
    const starting = awaitingFirstCheck(f.status) && Date.now() - f.due < CHECK_START_MS;
    return !!f.status?.checking || starting;
  };
  const none = () => warnsNoModels(fw().status) && !fwChecking();
  const findings = (r: () => ProviderKeyRow | undefined): JSX.Element => (
    <Show when={r()?.provider === FIREWORKS_PROVIDER && r()?.source !== "none" && (r()!.command || fw().status?.hasKey || fw().loadError)}>
      <div class="fireworks-findings">
        <Show when={none()}>
          <div data-item="accounts.test-key#fireworks-none">
            <Banner
              tone="warn"
              title="This key can use no Fireworks models."
              body={`Fireworks accepts the key but refused every model Sova checked. ${settingsPath("models")} lists each one with the reason.`}
              action={
                <button type="button" class="button button-sm" data-local="Open Models" onClick={() => openSettings("models")}>
                  Open Models
                </button>
              }
            />
          </div>
        </Show>
        <p class="field-hint" aria-live="polite" data-item="accounts.test-key#fireworks-check">
          <Show when={!r()!.command} fallback={COMMAND_KEY_LINE}>
            <Show when={fw().status || !fw().loadError} fallback={<>Couldn't load Fireworks' last check: {sentence(fw().loadError ?? "")}</>}>
              <Show when={!fw().askError} fallback={<>Couldn't check: {sentence(fw().askError ?? "")}</>}>
                {fw().status ? fireworksLine(fw().status, now(), fwChecking()) : ""}
              </Show>
            </Show>
          </Show>{" "}
          <Show when={!r()!.command && !fw().status && fw().loadError}>
            <button type="button" class="button-link" data-local="Try Again" onClick={() => void fwSlice.readFireworks(ctx).finally(() => fwSlice.scheduleFireworks(ctx))}>
              Try Again
            </button>{" "}
          </Show>
          <Show when={!none()}>
            <button type="button" class="button-link" data-local="Open Models" onClick={() => openSettings("models")}>
              Open Models
            </button>
          </Show>
        </p>
        <Show when={fw().status?.usOnly}>
          <p class="field-hint" data-item="accounts.test-key#fireworks-us">
            This account uses US-hosted models only.
          </p>
        </Show>
      </div>
    </Show>
  );
  return (
    <Show when={info()?.rows.find((r) => r.provider === "fireworks" || r.tab === "fireworks")}>
      {(row) => <KeyRow ctx={ctx} edit={props} provider={row().provider} title={`${row().name} API key`} info={info()!} row={row()} findings={findings} />}
    </Show>
  );
}
