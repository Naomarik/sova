/** Settings → Accounts: the OpenAI part — ChatGPT sign-in and its key row. */
import { Show, type JSX } from "solid-js";
import type { OpenAiLoginFlow } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { EXPIRED_TEXT, failedText, introText, sectionNote, signedInFacts, standingOf } from "./openai-login-view";
import * as openaiSlice from "./accounts-slice-openai";
import * as keysSlice from "./accounts-slice-keys";
import { KeyRow } from "./accounts-key-row";
import { TextField } from "../components/form";
import { ButtonRow } from "../components/form/rows";
import { Chip } from "../components/ui";

export const slice: PartSlice = {
  ...openaiSlice,
  keyTestRun: keysSlice.keyTestRun,
  keyRemoveRun: keysSlice.keyRemoveRun,
  keyShowRun: keysSlice.keyShowRun,
  keyCopyRun: keysSlice.keyCopyRun,
};

export function OpenAiBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const { live, ui, openaiSignIn, openaiSignOut, cancelOpenAiFlow } = ctx;
  const [openaiFlow, setOpenaiFlow] = ui.openaiFlow;
  const [openaiAnswer, setOpenaiAnswer] = ui.openaiAnswer;
  const [openaiCopied] = ui.openaiCopied;
  const [openaiAnswering] = ui.openaiAnswering;
  const [usage] = ui.usage;
  const [now] = ui.now;
  const info = () => live.keys.get();
  const oa = () => live.openai.get();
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
                                <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void openaiSlice.copyUrl(ctx, c.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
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
                                <button type="button" class="button button-sm button-ghost" data-local="Copy OpenAI Link" onClick={() => void openaiSlice.copyUrl(ctx, b.url)}>{openaiCopied() ? "Copied" : "Copy Link"}</button>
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
        <KeyRow ctx={ctx} edit={props} provider="openai" title="OpenAI API key" lead="Pay-as-you-go: billed per token by OpenAI, apart from your ChatGPT subscription." info={info()!} row={undefined} />
      </Show>
    </>
  );
}
