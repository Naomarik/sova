import { settingsPath } from "../../shared/settings-screen-names";
import { createMemo, For, Show } from "solid-js";
import { checkNowBlocked, COMMAND_KEY_LINE, fireworksLine, reasonText, refusedModels, unansweredModels, warnsNoModels } from "../lib/fireworks-check";
import type { FireworksStatus } from "../lib/fireworks-status";
import { listNames, matchesWords } from "../lib/model-names";
import { openSettings } from "../lib/settings-nav";
import type { FireworksModelState } from "../../shared/protocol";
import { Banner } from "./ui";
import { RetryButton, sentence } from "./WorkerSlotRow";
import "./FireworksModels.css";

/** The line about the last check, or why it can't be shown (§app.fireworks-provider/settings-group, /failures). */
function CheckLine(props: { check: FireworksStatus }) {
  const c = props.check;
  return (
    <Show when={c.status() || !c.loadError()} fallback={<>Couldn't load Fireworks' last check: {sentence(c.loadError() ?? "")}</>}>
      <Show when={c.askError()} fallback={c.status() ? fireworksLine(c.status(), c.now(), c.checking()) : ""}>
        {(why) => <>Couldn't check: {sentence(why())}</>}
      </Show>
    </Show>
  );
}

/** Settings → Models' line under the Fireworks group, with Check Now. */
export function FireworksCheckRow(props: { check: FireworksStatus }) {
  const c = props.check;
  const blocked = () => checkNowBlocked(c.status());
  return (
    <div class="model-policy-check fireworks-check" aria-live="polite">
      <span class="model-policy-check-line">
        <CheckLine check={c} />
        <Show when={c.status() && !c.status()!.hasKey}>
          {" "}
          <button type="button" class="button-link" onClick={() => openSettings("accounts", null, { account: "fireworks" })}>
            Add a key in Accounts
          </button>
        </Show>
      </span>
      <Show when={!c.status() && c.loadError()} fallback={
        <button type="button" class="button button-sm" disabled={c.checking() || !!blocked()} title={blocked() ?? "Check which Fireworks models this key can use now"} onClick={() => void c.checkNow()}>
          Check Now
        </button>
      }>
        <RetryButton label="Try Again" onClick={() => void c.refresh()} />
      </Show>
    </div>
  );
}

/** The models without switches that `words` finds; `all` when the search named the provider itself. */
export function fireworksUnoffered(check: FireworksStatus, words: readonly string[], all: boolean): { refused: FireworksModelState[]; unanswered: FireworksModelState[] } {
  const keep = (m: FireworksModelState) => all || matchesWords(m, words);
  return { refused: refusedModels(check.status()).filter(keep), unanswered: unansweredModels(check.status()).filter(keep) };
}

/** Below the models with switches: each one this key is refused with Fireworks' reason, then those with no answer yet. */
export function FireworksUnoffered(props: { refused: FireworksModelState[]; unanswered: FireworksModelState[] }) {
  const name = createMemo(() => listNames([...props.refused, ...props.unanswered]));
  const List = (p: { title: string; id: string; models: FireworksModelState[] }) => (
    <Show when={p.models.length > 0}>
      <section class="fireworks-unoffered" aria-labelledby={p.id}>
        <h4 class="fireworks-unoffered-title" id={p.id}>
          {p.title}
        </h4>
        <ul>
          <For each={p.models}>
            {(m) => (
              <li title={m.ref}>
                <span class="fireworks-unoffered-name">{name()(m.ref) ?? m.name}</span>
                <span class="fireworks-unoffered-why">{reasonText(m)}</span>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
  return (
    <>
      <List title="Not available with this key" id="fireworks-refused" models={props.refused} />
      <List title="Couldn't be checked" id="fireworks-unanswered" models={props.unanswered} />
    </>
  );
}

/** Settings → Accounts → Fireworks, below the key: what the last check of its models found (§app.provider-keys/key-tab). */
export function FireworksKeyFindings(props: { check: FireworksStatus; command: boolean }) {
  const c = props.check;
  const none = () => warnsNoModels(c.status()) && !c.checking();
  return (
    <Show when={props.command || c.status()?.hasKey || c.loadError()}>
      <div class="fireworks-findings">
        <Show when={none()}>
          <Banner
            tone="warn"
            title="This key can use no Fireworks models."
            body={`Fireworks accepts the key but refused every model Sova checked. ${settingsPath("models")} lists each one with the reason.`}
            action={
              <button type="button" class="button button-sm" onClick={() => openSettings("models")}>
                Open Models
              </button>
            }
          />
        </Show>
        <p class="field-hint" aria-live="polite">
          <Show when={!props.command} fallback={COMMAND_KEY_LINE}>
            <CheckLine check={c} />
          </Show>{" "}
          <Show when={!props.command && !c.status() && c.loadError()}>
            <button type="button" class="button-link" onClick={() => void c.refresh()}>
              Try Again
            </button>{" "}
          </Show>
          <Show when={!none()}>
            <button type="button" class="button-link" onClick={() => openSettings("models")}>
              Open Models
            </button>
          </Show>
        </p>
        <Show when={c.status()?.usOnly}>
          <p class="field-hint">This account uses US-hosted models only.</p>
        </Show>
      </div>
    </Show>
  );
}
