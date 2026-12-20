/** Settings → Accounts: the Antigravity part — agy's status, what to do, Check Again and the usage meters. */
import { For, Show, type JSX } from "solid-js";
import { ANTIGRAVITY_PROVIDER } from "../../shared/antigravity";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import { ANTIGRAVITY_INTRO, antigravityFacts, antigravityLine, bucketLabel, bucketReset, checkButton, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";
import { antigravityChip } from "./antigravity-chip";
import { modelList } from "./models";
import * as antiSlice from "./accounts-slice-antigravity";
import { ButtonRow } from "../components/form/button-row";
import { Chip } from "../components/ui";

export const slice: PartSlice = { ...antiSlice };

export function AntigravityBody(_props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const { live, ui, antiCheck } = ctx;
  const [antiBusy] = ui.antiBusy;
  const [antiError] = ui.antiError;
  const [now] = ui.now;
  const anti = () => live.anti.get();
  return (
    <>
      <div data-item="accounts.antigravity#intro">
        <h4 class="settings-type-title">Antigravity</h4>
        <p class="field-hint">{ANTIGRAVITY_INTRO}</p>
      </div>
      <Show when={anti()}>
        {(i) => {
          const chip = () => antigravityChip(i().status);
          const line = () => antigravityLine(i().status);
          const button = () => checkButton(i(), antiBusy());
          const modelCount = () => (modelList() ?? []).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).length;
          const Words = (p: { text: string }): JSX.Element => (
            <For each={p.text.split("`")}>
              {(part, k) => (k() % 2 === 1 ? <code>{part}</code> : <>{part}</>)}
            </For>
          );
          return (
            <>
              <div data-item="accounts.antigravity">
                <div data-item="accounts.antigravity#status" class="accounts-login" data-login="antigravity">
                  <div class="accounts-login-text">
                    <span class="accounts-login-name">Google's Antigravity program</span>
                    <Show when={antigravityFacts(i().status, modelCount()).length}>
                      <span class="accounts-login-fact">{antigravityFacts(i().status, modelCount()).join(" · ")}</span>
                    </Show>
                    <Show when={line()}>
                      {(l) => (
                        <span class="accounts-login-fact">
                          <Words text={l()} />
                        </span>
                      )}
                    </Show>
                    <Show when={checkedText(i().status, now())}>{(c) => <span class="accounts-login-fact">{c()}</span>}</Show>
                  </div>
                  <Chip tone={chip().tone === "info" ? undefined : chip().tone}>{chip().text}</Chip>
                  <div class="accounts-login-actions">
                    <div data-item="accounts.antigravity-check">
                      <ButtonRow action={antiCheck} label={button().label} />
                    </div>
                  </div>
                </div>
              </div>
              <Show when={antiError()}>{(e) => <p class="field-error" role="alert">{e()}</p>}</Show>
              <Show when={line()}>{(l) => <p class="field-hint" data-item="accounts.antigravity#what-to-do">{l()}</p>}</Show>
              <Show when={i().usage}>
                {(u) => (
                  <Show when={u().groups.length > 0 || !!u().error}>
                    <section class="antigravity-usage" aria-labelledby="settings-antigravity-usage" data-item="accounts.antigravity#usage">
                      <h4 class="settings-type-title" id="settings-antigravity-usage">
                        Usage limits
                      </h4>
                      <For each={u().groups}>
                        {(g) => (
                          <div class="antigravity-usage-group" role="group" aria-label={g.name}>
                            <p class="accounts-login-name">{g.name}</p>
                            <Show when={g.models}>{(m) => <p class="accounts-login-fact">{m()}</p>}</Show>
                            <For each={g.buckets}>
                              {(b) => {
                                const pct = () => usedPct(b);
                                return (
                                  <div class="meter">
                                    <p class="meter-head">
                                      <span class="meter-label">{bucketLabel(b)}</span>
                                      <span class="meter-value">
                                        {pct()}%<span class="meter-of"> used</span>
                                      </span>
                                    </p>
                                    <div class="meter-track" aria-hidden="true">
                                      <span
                                        class={`meter-fill${pct() >= 100 ? " meter-fill-error" : pct() >= 80 ? " meter-fill-warn" : ""}`}
                                        style={{ "--meter-pct": `${Math.min(100, pct())}%` }}
                                      />
                                    </div>
                                    <Show when={bucketReset(b, now())}>{(r) => <p class="meter-context" title={b.resetsAt}>{r()}</p>}</Show>
                                  </div>
                                );
                              }}
                            </For>
                          </div>
                        )}
                      </For>
                      <Show when={usageError(i())}>{(e) => <p class="field-hint">{e()}</p>}</Show>
                      <Show when={usageMeta(i(), now())}>{(m) => <p class="field-hint">{m()}</p>}</Show>
                    </section>
                  </Show>
                )}
              </Show>
            </>
          );
        }}
      </Show>
    </>
  );
}
