/** Settings → Accounts: one provider part's editor body (split from src/lib/accounts-editor.tsx). */
import { createSignal, For, onMount, Show, type JSX } from "solid-js";
import { ANTIGRAVITY_PROVIDER, type AntigravityInfo } from "../../shared/antigravity";
import type { AccountSetup } from "../../shared/account-setup";
import type {
  ClaudeAccountsInfo,
  ClaudeLoginFlowState,
  ClaudeLoginRow,
  ClaudePoolLogin,
  FireworksCheckStatus,
  OpenAiAccountInfo,
  OpenAiLoginFlow,
  ProviderKeyRow,
  ProviderKeysInfo,
} from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FieldBinding, FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { LOGIN_NAME_RULE } from "../../shared/account-limits";
import { CLAUDE_MISSING } from "../../shared/account-setup";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import { settingsPath } from "../../shared/settings-screen-names";
import { accountSetup, addLoginWords } from "./account-setup";
import { ANTIGRAVITY_INTRO, antigravityChip, antigravityFacts, antigravityLine, bucketLabel, bucketReset, checkButton, checkedText, usageError, usageMeta, usedPct } from "./antigravity-account";
import { accountGroups, addedText, loginName, moveAccount, moveLogin, sharedQuotaText } from "./claude-login-groups";
import { accountUsage, holderChip, keysOnlyNote, movingText, poolActions } from "./claude-pool";
import { awaitingFirstCheck, CHECK_START_MS, COMMAND_KEY_LINE, fireworksLine, warnsNoModels } from "./fireworks-check";
import { modelList } from "./models";
import { enabledCount, modelPolicy } from "./model-policy";
import { EXPIRED_TEXT, failedText, introText, sectionNote, signedInFacts, standingOf } from "./openai-login";
import { ACCOUNT_TAB_LABELS, chipOf, lastCheckedText, maskKey, sourceText, tabMark, type ChipTone } from "./provider-keys";
import { closeSettings, openSettings, type AccountTab } from "./settings-nav";
import { clearFormSaveError } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { movedLoginRow, takeBackError, takingBack } from "./take-back";
import { Dot, Standing, factsOf, loginFacts, nameOf, type AccountsEditorCtx } from "./accounts-screen";
import type { AccountPart } from "./settings-forms/accounts";
import { withKeyRow } from "./settings-forms/accounts";
import { ClaudeInstallCommand } from "../components/ConnectAccountCard";
import { Select, TextField } from "../components/form";
import { ButtonRow, SwitchRow, TextRow } from "../components/form/rows";
import { Banner, Chip } from "../components/ui";
import { makeEditorShared } from "./accounts-editor-shared";

const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

export function AntigravityBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const shared = makeEditorShared(ctx, props);
  const { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks, claudeFlow, setClaudeFlow, claudeCode, setClaudeCode, claudeCopied, flowTarget, setFlowTarget, openaiFlow, setOpenaiFlow, openaiAnswer, setOpenaiAnswer, openaiCopied, openaiAnswering, usage, keyShown, setKeyShown, keyRefused, setKeyRefused, keyError, setKeyError, keyBusy, setKeyBusy, keyReplacing, setKeyReplacing, keyCopied, keyCopyFailed, antiBusy, antiError, actionError, fireworks, renaming, setRenaming, now, setNow, fields, claude, pool, info, oa, anti, localLogins, own, ownOut, ownShares, mark, tabRow, choose, keeperProps, openSection, partOf, AccountBlock, LoginRow, RenameBox, PinSelect, KeyRow, OtherProvider } = shared;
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
