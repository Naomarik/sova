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

export function ClaudeBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const shared = makeEditorShared(ctx, props);
  const { live, form, cliFact, ui, open, setOpenPart, claudeBusyNow, loginAction, keyActionFor, takeBackFor, addLogin, openaiSignIn, openaiSignOut, antiCheck, keyRow, movePoolOrder, moveLocalOrder, copyClaudeUrl, copyOpenaiUrl, cancelClaudeFlow, cancelOpenAiFlow, maybeFirstOpenKey, readFireworks, scheduleFireworks, claudeFlow, setClaudeFlow, claudeCode, setClaudeCode, claudeCopied, flowTarget, setFlowTarget, openaiFlow, setOpenaiFlow, openaiAnswer, setOpenaiAnswer, openaiCopied, openaiAnswering, usage, keyShown, setKeyShown, keyRefused, setKeyRefused, keyError, setKeyError, keyBusy, setKeyBusy, keyReplacing, setKeyReplacing, keyCopied, keyCopyFailed, antiBusy, antiError, actionError, fireworks, renaming, setRenaming, now, setNow, fields, claude, pool, info, oa, anti, localLogins, own, ownOut, ownShares, mark, tabRow, choose, keeperProps, openSection, partOf, AccountBlock, LoginRow, RenameBox, PinSelect, KeyRow, OtherProvider } = shared;
  return (
    <>
            <Show when={claude()}>
              {/* ACC-010 / ACC-009: the Claude part's intro (pool intro while the mesh is on). */}
              <Show
                when={pool()}
                fallback={
                  <div data-item="accounts.claude-logins#intro">
                    <h4 class="settings-type-title">Claude Logins</h4>
                    <p class="field-hint">
                      Every Claude process on <strong>{claude()?.device.label ?? "this device"}</strong> runs on the first ready login in this order. When one hits a usage limit or its sign-in fails, the work moves to the next.
                    </p>
                  </div>
                }
              >
                <p class="field-hint" data-item="accounts.pool-logins#intro">
                  Every device on the mesh shares these logins, one device at a time. A device that needs Claude borrows a free one from the keeper, and gives it back after a usage limit, when you ask, or, on a device other than the keeper, after 30 minutes idle unless a chat there picked it. Claude Code's own login on each device is its last resort.
                </p>
              </Show>
              <Show when={claude()!.error}>
                <p class="field-error" data-item="accounts.claude-logins#unreadable">
                  The Claude accounts file can't be read, so every Claude process uses Claude Code's own login. {claude()!.error}
                </p>
              </Show>
              <div data-item={claudeBusyNow() ? "accounts.claude-logins#busy" : undefined}>
              {/* Pool (§3 Shared logins) */}
              <Show when={pool()}>
                {(pl) => (
                  <>
                    <div class="accounts-keeper" data-item="accounts.pool-keeper">
                      <label class="field-label" for="accounts-keeper">Keeper</label>
                      <Select {...keeperProps()}>
                        <Show when={!pl()!.keeper.id}>
                          <option value="">Choose a device</option>
                        </Show>
                        <For each={pl()!.devices}>
                          {(d) => (
                            <option value={d.id}>
                              {d.label}
                              {d.self ? " (this device)" : d.up ? "" : " (offline)"}
                            </option>
                          )}
                        </For>
                      </Select>
                      <p class="field-hint" data-item="accounts.pool-keeper#about">
                        <Show
                          when={pl().keeper.id && !pl().keeper.up}
                          fallback="Keeps every free login and never runs Claude on them. A device borrows from it when it needs Claude."
                        >
                          {pl().keeper.label} is offline: no device can borrow until it's back. Devices holding a login keep working.
                        </Show>
                      </p>
                    </div>
                    <Show when={keysOnlyNote(pl())}>
                      {(n) => (
                        <div data-item="accounts.pool-logins#keys-only">
                          <Banner tone="info" title={n().title} body={n().body} />
                        </div>
                      )}
                    </Show>
                    <Show when={pl().logins.length > 0} fallback={<p class="field-hint" data-item="accounts.pool-logins#empty">No logins in the pool yet. Add one below: it starts on this device; away from the keeper it goes back when it's idle.</p>}>
                      <ol class="accounts-accounts" data-testid="claude-pool">
                        <For each={accountGroups(pl().logins, loginFacts)}>
                          {(group, gi) => (
                            <AccountBlock
                              identity={group.logins[0]!.identity}
                              count={group.logins.length}
                              index={gi()}
                              total={accountGroups(pl().logins, loginFacts).length}
                              usage={accountUsage(group.logins, now())}
                              onMove={(by) => {
                                const ids = moveAccount(accountGroups(pl().logins, loginFacts), gi(), by, loginFacts);
                                if (ids) void movePoolOrder(ids);
                              }}
                            >
                              <For each={group.logins}>
                                {(l, li) => (
                                  <LoginRow
                                    l={l as unknown as ClaudeLoginRow}
                                    groupLogins={group.logins as unknown as ClaudeLoginRow[]}
                                    pooled
                                    index={li()}
                                    count={group.logins.length}
                                    onMove={(by) => {
                                      const ids = moveLogin(accountGroups(pl().logins, loginFacts), gi(), li(), by, loginFacts);
                                      if (ids) void movePoolOrder(ids);
                                    }}
                                    onOrder={() => {}}
                                  />
                                )}
                              </For>
                            </AccountBlock>
                          )}
                        </For>
                      </ol>
                    </Show>
                  </>
                )}
              </Show>

              {/* Local logins (mesh off, and reserved ones with the pool on) */}
              <Show when={localLogins().length > 0}>
                <ol class="accounts-accounts" data-testid="claude-logins">
                  <For each={accountGroups(localLogins(), loginFacts)}>
                    {(group, gi) => (
                      <AccountBlock
                        identity={group.logins[0]!.identity}
                        count={group.logins.length}
                        index={gi()}
                        total={accountGroups(localLogins(), loginFacts).length}
                        onMove={(by) => {
                          const ids = moveAccount(accountGroups(localLogins(), loginFacts), gi(), by, loginFacts);
                          if (ids) void moveLocalOrder(ids);
                        }}
                      >
                        <For each={group.logins}>
                          {(l, li) => (
                            <LoginRow
                              l={l}
                              groupLogins={group.logins}
                              pooled={false}
                              index={li()}
                              count={group.logins.length}
                              onMove={(by) => {
                                const ids = moveLogin(accountGroups(localLogins(), loginFacts), gi(), li(), by, loginFacts);
                                if (ids) void moveLocalOrder(ids);
                              }}
                              onOrder={() => {}}
                            />
                          )}
                        </For>
                      </AccountBlock>
                    )}
                  </For>
                </ol>
              </Show>

              </div>

              {/* This device's own login (ACC-038..040) */}
              <Show when={own()}>
                {(l) => (
                  <div data-item="accounts.claude-order#own-login">
                    <h4 class="accounts-own-title">This device's own login</h4>
                    <ol class="accounts-logins">
                      <li class="accounts-login" data-login="default">
                        <div class="accounts-login-text">
                          <span class="accounts-login-name">{nameOf(l())}</span>
                          <span class="accounts-login-fact">{factsOf(l())}</span>
                          <Show when={ownShares()}>{(email) => <span class="accounts-login-fact">Same account as {email()} above: they share one quota.</span>}</Show>
                          <Show when={claude()?.usedBy?.default?.length}>
                            <span class="accounts-login-fact">Used by: {claude()!.usedBy!.default!.join(", ")}</span>
                          </Show>
                        </div>
                        <Standing login={l()} ownOut={ownOut()} />
                        <div class="accounts-login-actions" data-item="accounts.claude-order" aria-labelledby="own-login-order-title">
                          <span class="visually-hidden" id="own-login-order-title">
                            Login order
                          </span>
                          <span class="accounts-login-toggle">
                            <SwitchRow
                              field={partOf(props, "accounts.claude-logins", `use:default`, {
                                label: `Use ${nameOf(l())}`,
                                kind: "switch",
                                read: (whole: ClaudeLoginRow[] | undefined) => (whole ?? []).find((r) => r.id === "default")?.enabled ?? true,
                                toValue: (whole: ClaudeLoginRow[] | undefined, v: boolean) => (whole ?? []).map((r) => (r.id === "default" ? { ...r, enabled: v } : r)),
                              })}
                              copy={{}}
                            />
                          </span>
                          <Show when={l().standing.state !== "ready"}>
                            <ButtonRow action={loginAction("default", false).clear} />
                          </Show>
                        </div>
                      </li>
                    </ol>
                  </div>
                )}
              </Show>
              <Show when={claude()?.claudeOwnLoginUnreadable}>
                <p class="field-hint" data-item="accounts.claude-order#keychain">On macOS, add your Claude login under {settingsPath("accounts")} → Claude.</p>
              </Show>
              <Show when={claude()?.reservationsUnreadable}>
                <p class="field-error" role="alert" data-item="accounts.claude-logins#reservations-unreadable">
                  Login reservations on this Sova can't be read right now, so chats here don't run. Fix or remove login-reservations.json.
                </p>
              </Show>
              <Show when={!pool() && (claude()?.elsewhere.length ?? 0) > 0}>
                <p class="field-hint" data-item="accounts.claude-order#other-devices">
                  {claude()!.elsewhere.length} other {claude()!.elsewhere.length === 1 ? "login belongs" : "logins belong"} to another device and {claude()!.elsewhere.length === 1 ? "isn't" : "aren't"} used here.
                </p>
              </Show>
              <Show when={claude()?.handedOver?.length}>
                <div data-item="accounts.take-back#list">
                  <h4 class="accounts-own-title">Logins moved to another Sova</h4>
                  <ul class="accounts-logins" data-testid="claude-moved">
                    <For each={claude()!.handedOver!}>
                      {(login) => {
                        const row = () => movedLoginRow(login);
                        return (
                          <li class="accounts-login" data-login={login.id} data-item="accounts.take-back" aria-busy={takingBack(login)}>
                            <div class="accounts-login-text">
                              <span class="accounts-login-name">{row().name}</span>
                              <span class="accounts-login-fact">{row().facts}</span>
                              <span class="accounts-login-fact">{row().state}</span>
                              <Show when={takingBack(login)}>
                                <span class="accounts-login-fact">Waiting for {row().sova}. A reply using this login there finishes first, so this can take up to 3 minutes.</span>
                              </Show>
                              <Show when={row().offer && takeBackError(login)}>{(e) => <span class="field-error" role="alert">{sentence(e())}</span>}</Show>
                            </div>
                            <Show when={row().offer}>
                              <div class="accounts-login-actions" data-item="accounts.take-back">
                                <ButtonRow action={takeBackFor(login.id)} label={takingBack(login) ? "Taking Back…" : "Take Back"} />
                              </div>
                            </Show>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </div>
              </Show>

              <Show when={actionError() ?? (form.error() ? sentence(form.error()!.message) : null)}>
                {(e) => (
                  <p class="field-error" role="alert" data-item="accounts.claude-logins#action-failed">
                    {e()}
                  </p>
                )}
              </Show>

              {/* Add a login (§5) */}
              <fieldset class="settings-delegate-profile accounts-add">
                <legend class="settings-delegate-legend">{flowTarget() && claudeFlow() ? "Sign a login in again" : "Add a login"}</legend>
                <Show
                  when={claudeFlow()}
                  fallback={
                    <>
                      <p class="field-hint" data-item="accounts.add-login#intro">{addLoginWords(!!pool())}</p>
                      <Show
                        when={accountSetup()?.claude.program === false}
                        fallback={
                          <div data-item="accounts.add-login">
                            <ButtonRow action={addLogin} />
                          </div>
                        }
                      >
                        <div data-item="accounts.add-login#not-installed">
                          <p class="field-hint">{CLAUDE_MISSING} Run this in a terminal:</p>
                          <ClaudeInstallCommand />
                        </div>
                      </Show>
                    </>
                  }
                >
                  {(f) => (
                    <div class="accounts-flow" aria-live="polite">
                      <Show when={f().state === "starting"}>
                        <p class="field-hint" data-item="accounts.add-login#starting">Starting Claude Code's sign-in…</p>
                      </Show>
                      <Show when={f().state === "waiting" || f().state === "finishing"}>
                        <div data-item="accounts.add-login#code">
                          <p class="field-hint">Open this link in any browser, sign in, then paste the code the page shows.</p>
                          <Show when={(f() as { url?: string }).url}>
                            {(url) => (
                              <p class="accounts-flow-url">
                                <a href={url()} target="_blank" rel="noopener noreferrer" class="text-mono">{url()}</a>
                                <button type="button" class="button button-sm button-ghost" data-local="Copy Link" onClick={() => void copyClaudeUrl(url())}>{claudeCopied() ? "Copied" : "Copy Link"}</button>
                              </p>
                            )}
                          </Show>
                          <div data-item="accounts.add-login#code-keys">
                            <TextField
                              {...{
                                label: "Code",
                                inputClass: "input-mono",
                                value: claudeCode(),
                                error: (f() as { error?: string }).error,
                                autocomplete: "off",
                                spellcheck: false,
                                disabled: f().state === "finishing",
                                onInput: setClaudeCode,
                                onKeyDown: (e: KeyboardEvent) => {
                                  if (e.key === "Enter") void addLogin.press(async () => true);
                                },
                              }}
                            />
                          </div>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" disabled={false} onClick={() => void cancelClaudeFlow()}>Cancel</button>
                            <ButtonRow action={addLogin} label={f().state === "finishing" ? "Signing In…" : "Finish Sign-In"} />
                          </span>
                        </div>
                      </Show>
                      <Show when={f().state === "done"}>
                        <div data-item="accounts.add-login#done">
                          <p class="push-status">
                            <Chip tone="success">{flowTarget() ? "Signed in again" : "Added"}</Chip>
                            <span>{nameOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}{factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login) ? ` · ${factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}` : ""}</span>
                          </p>
                          <Show when={(f() as Extract<ClaudeLoginFlowState, { state: "done" }>).sharedAccount}>
                            <p class="field-hint">This account is already here, so the two share usage limits: the new login only helps when the other one's sign-in fails.</p>
                          </Show>
                          <button type="button" class="button button-sm" data-local="Done Claude Sign-In" onClick={() => setClaudeFlow(null)}>Done</button>
                        </div>
                      </Show>
                      <Show when={f().state === "failed"}>
                        <div data-item="accounts.add-login#failed">
                          <p class="field-error">{sentence((f() as { error: string }).error)} Nothing was added.</p>
                          <span class="button-row">
                            <button type="button" class="button button-sm button-ghost" data-local="Close Claude Sign-In" onClick={() => setClaudeFlow(null)}>Close</button>
                            <ButtonRow action={addLogin} label="Try Again" />
                          </span>
                        </div>
                      </Show>
                    </div>
                  )}
                </Show>
              </fieldset>

              {/* The Claude Code CLI line (ACC-045) */}
              <p class="settings-intro" data-item="accounts.claude-cli">
                {cliFact.loading() ? "Checking for the Claude Code CLI…" : cliFact.error() ?? cliFact.text() ?? ""}
              </p>
            </Show>
            <Show when={info()}>
              <KeyRow provider="anthropic" title="Anthropic API key" lead="Pay-as-you-go: billed per token by Anthropic, apart from any Claude subscription." info={info()!} row={undefined} />
            </Show>
    </>
  );
}
