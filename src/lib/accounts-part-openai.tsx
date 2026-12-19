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

export function OpenAiBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const shared = makeEditorShared(ctx, props);
  const { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks, claudeFlow, setClaudeFlow, claudeCode, setClaudeCode, claudeCopied, flowTarget, setFlowTarget, openaiFlow, setOpenaiFlow, openaiAnswer, setOpenaiAnswer, openaiCopied, openaiAnswering, usage, keyShown, setKeyShown, keyRefused, setKeyRefused, keyError, setKeyError, keyBusy, setKeyBusy, keyReplacing, setKeyReplacing, keyCopied, keyCopyFailed, antiBusy, antiError, actionError, fireworks, renaming, setRenaming, now, setNow, fields, claude, pool, info, oa, anti, localLogins, own, ownOut, ownShares, mark, tabRow, choose, keeperProps, openSection, partOf, AccountBlock, LoginRow, RenameBox, PinSelect, KeyRow, OtherProvider } = shared;
  return (
    <>
            <div data-item="accounts.openai-sign-in#intro">
              <h4 class="settings-type-title">OpenAI</h4>
              <p class="field-hint">{introText(oa() ?? undefined)}</p>
            </div>
            <Show when={oa()}>
              {(i) => {
                const standing = () => standingOf(i(), usage(), now());
                const note = () => sectionNote(i());
                const facts = () => signedInFacts(i(), usage(), now());
                return (
                  <>
                    <div data-item="accounts.openai" class="accounts-login" data-login="openai">
                      <div class="accounts-login-text">
                        <span class="accounts-login-name">{i().email ?? "ChatGPT subscription"}</span>
                        <Show when={standing() === "signed-in" && facts().length}>
                          <span class="accounts-login-fact">{facts().join(" · ")}</span>
                        </Show>
                        <Show when={note()}>{(n) => <span class="accounts-login-fact">{n()}</span>}</Show>
                      </div>
                      <Chip tone={standing() === "signed-in" ? "success" : standing() === "sign-in-again" ? "error" : undefined}>
                        {standing() === "signed-out" ? "Not signed in" : standing() === "sign-in-again" ? "Sign in again" : "Signed in"}
                      </Chip>
                      <div class="accounts-login-actions">
                        <Show when={!openaiFlow()}>
                          <Show when={standing() !== "signed-in"}>
                            <ButtonRow action={openaiSignIn} />
                          </Show>
                          <Show when={i().signedIn}>
                            <ButtonRow action={openaiSignOut} label="Sign Out" look="destructive" confirmCopy={{ confirm: "Sign Out of OpenAI", cancel: "Cancel" }} />
                          </Show>
                        </Show>
                      </div>
                    </div>
                    <Show when={openaiFlow()}>
                      {(f) => (
                        <fieldset class="settings-delegate-profile accounts-add" data-testid="openai-sign-in">
                          <legend class="settings-delegate-legend">Sign in to OpenAI</legend>
                          <div class="accounts-flow" aria-live="polite">
                            <Show when={f().state === "starting"}>
                              <div data-item="accounts.openai-sign-in#starting">
                                <p class="field-hint">Starting OpenAI's sign-in…</p>
                                <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                              </div>
                            </Show>
                            <Show when={f().state === "code"}>
                              {(() => {
                                const c = f() as Extract<OpenAiLoginFlow, { state: "code" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-code">
                                    <p class="field-hint">Open this link on any device, sign in, and enter this code.</p>
                                    <p class="accounts-flow-code text-mono" aria-label="Sign-in code">{c.userCode}</p>
                                    <p class="accounts-flow-url">
                                      <a href={c.url} target="_blank" rel="noopener noreferrer" class="text-mono">{c.url}</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(c.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <p class="field-hint">We'll finish here once OpenAI accepts the code.</p>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "browser"}>
                              {(() => {
                                const b = f() as Extract<OpenAiLoginFlow, { state: "browser" }>;
                                return (
                                  <div data-item="accounts.openai-sign-in#by-browser">
                                    <Show when={b.refused}><p class="field-hint">{sentence(b.refused ?? "")}</p></Show>
                                    <p class="field-hint">Open this link, sign in, then paste the address the page ends on.</p>
                                    <p class="accounts-flow-url">
                                      <a href={b.url} target="_blank" rel="noopener noreferrer">Open OpenAI's sign-in page</a>{" "}
                                      <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void copyOpenaiUrl(b.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
                                    </p>
                                    <div data-item="accounts.openai-sign-in#address-keys">
                                      <TextField
                                        {...{
                                          label: "Address after signing in",
                                          inputClass: "input-mono",
                                          placeholder: "http://localhost:1455/auth/callback?code=…",
                                          value: openaiAnswer(),
                                          error: b.error ? sentence(b.error) : null,
                                          autocomplete: "off",
                                          spellcheck: false,
                                          disabled: openaiAnswering(),
                                          onInput: setOpenaiAnswer,
                                          onKeyDown: (e: KeyboardEvent) => {
                                            if (e.key === "Enter" && openaiAnswer().trim() && !openaiAnswering()) void openaiSignIn.press(async () => true);
                                          },
                                        }}
                                      />
                                    </div>
                                    <span class="button-row">
                                      <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                      <ButtonRow action={openaiSignIn} label="Finish Sign-In" />
                                    </span>
                                  </div>
                                );
                              })()}
                            </Show>
                            <Show when={f().state === "finishing"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="field-hint">Signing in…</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" onClick={() => void cancelOpenAiFlow()}>Cancel</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "done"}>
                              <div data-item="accounts.openai-sign-in#done">
                                <p class="push-status">
                                  <Chip tone="success">Signed in</Chip>
                                  <Show when={(f() as Extract<OpenAiLoginFlow, { state: "done" }>).email}>{(e) => <span>{e()}</span>}</Show>
                                </p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm" data-local="Done OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Done</button>
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "expired"}>
                              <div data-item="accounts.openai-sign-in#expired">
                                <p class="field-error">{EXPIRED_TEXT}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                            <Show when={f().state === "failed"}>
                              <div data-item="accounts.openai-sign-in#failed">
                                <p class="field-error">{failedText((f() as { error: string }).error)}</p>
                                <span class="button-row">
                                  <button type="button" class="button button-sm button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                                  <ButtonRow action={openaiSignIn} label="Try Again" />
                                </span>
                              </div>
                            </Show>
                          </div>
                        </fieldset>
                      )}
                    </Show>
                    <div data-item="accounts.openai-sign-in#other-tab" class="visually-hidden">
                      A sign-in another tab started shows its step here; closing Settings cancels it.
                    </div>
                  </>
                );
              }}
            </Show>
            <Show when={info()}>
              <KeyRow provider="openai" title="OpenAI API key" lead="Pay-as-you-go: billed per token by OpenAI, apart from your ChatGPT subscription." info={info()!} row={undefined} />
            </Show>
    </>
  );
}
