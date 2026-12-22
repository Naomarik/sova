/** Settings → Accounts: the OpenAI part — ChatGPT sign-in and its key row. */
import { Show, type JSX } from "solid-js";
import type { OpenAiLoginFlow } from "../../shared/protocol";
import type { EditorProps } from "../../shared/settings-kit";
import type { AccountsEditorCtx, PartSlice } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { Address } from "./accounts-view";
import { EXPIRED_TEXT, failedText, introText, sectionNote, signedInFacts, standingOf } from "./openai-login-view";
import * as openaiSlice from "./accounts-slice-openai";
import * as keysSlice from "./accounts-slice-keys";
import { KeyRow } from "./accounts-key-row";
import { TextField } from "../components/form";
import { ButtonRow } from "../components/form/button-row";
import { OpenRow } from "../components/form/open-row";
import { Chip } from "../components/ui";
import { revealSignIn, SignInLink } from "./accounts-sign-in";

export const slice: PartSlice = { ...openaiSlice, ...keysSlice };

export function OpenAiBody(props: EditorProps<any>, ctx: AccountsEditorCtx): JSX.Element {
  const { live, ui, openaiSignIn, openaiSignOut } = ctx;
  const [openaiFlow, setOpenaiFlow] = ui.openaiFlow;
  const [openaiAnswer, setOpenaiAnswer] = ui.openaiAnswer;
  const [openaiCopied] = ui.openaiCopied;
  const [openaiAnswering] = ui.openaiAnswering;
  const [usage] = ui.usage;
  const [now] = ui.now;
  const info = () => live.keys.get();
  const oa = () => live.openai.get();
  const cancelPart = openaiSlice.openaiCancel(ctx);
  const Cancel = () => <ButtonRow action={cancelPart} look="quiet" />;
  const copyLink = (url: string) => void openaiSlice.copyUrl(ctx, url);
  return (
    <>
      <div data-item="accounts.openai-sign-in#intro">
        <h4 class="visually-hidden">OpenAI</h4>
        <p class="form-lead">{introText(oa() ?? undefined)}</p>
      </div>
      <Show when={oa()}>
        {(i) => {
          const standing = () => standingOf(i(), usage(), now());
          const note = () => sectionNote(i());
          const facts = () => signedInFacts(i(), usage(), now());
          return (
            <>
              <div data-item="accounts.openai" class="form-stack" data-login="openai">
                <div class="form-list">
                  <OpenRow
                    id="accounts-login-openai"
                    label={<Address text={i().email ?? "ChatGPT subscription"} />}
                    tag={
                      <Chip tone={standing() === "signed-in" ? "success" : standing() === "sign-in-again" ? "error" : undefined}>
                        {standing() === "signed-out" ? "Not signed in" : standing() === "sign-in-again" ? "Sign in again" : "Signed in"}
                      </Chip>
                    }
                    hint={
                      <>
                        <Show when={standing() === "signed-in" && facts().length}>
                          <span class="accounts-line">{facts().join(" · ")}</span>
                        </Show>
                        <Show when={note()}>{(n) => <span class="accounts-line">{n()}</span>}</Show>
                      </>
                    }
                  />
                </div>
                <Show when={!openaiFlow()}>
                  <div class="form-actions">
                    <Show when={standing() !== "signed-in"}>
                      <ButtonRow action={openaiSignIn} look="primary" />
                    </Show>
                    <Show when={i().signedIn}>
                      <ButtonRow action={openaiSignOut} label="Sign Out" look="destructive" confirmCopy={{ confirm: "Sign Out of OpenAI", cancel: "Cancel" }} />
                    </Show>
                  </div>
                </Show>
              </div>
              <Show when={openaiFlow()}>
                {(f) => (
                  <fieldset class="form-group accounts-add" data-testid="openai-sign-in">
                    <legend class="form-legend">Sign in to OpenAI</legend>
                    <div class="accounts-flow" aria-live="polite">
                      <Show when={f().state === "starting"}>
                        <div class="form-stack" data-item="accounts.openai-sign-in#starting">
                          <p class="field-hint">Starting OpenAI's sign-in…</p>
                          <div class="form-actions"><Cancel /></div>
                        </div>
                      </Show>
                      <Show when={f().state === "code"}>
                        {(() => {
                          const c = f() as Extract<OpenAiLoginFlow, { state: "code" }>;
                          return (
                            <div class="form-stack" data-item="accounts.openai-sign-in#by-code" ref={revealSignIn}>
                              <p class="field-hint">Open this link on any device, sign in, and enter this code.</p>
                              <p class="accounts-flow-code text-mono" aria-label="Sign-in code">{c.userCode}</p>
                              <SignInLink openai url={c.url} copied={openaiCopied()} copy={copyLink} />
                              <p class="field-hint">We'll finish here once OpenAI accepts the code.</p>
                              <div class="form-actions"><Cancel /></div>
                            </div>
                          );
                        })()}
                      </Show>
                      <Show when={f().state === "browser"}>
                        {(() => {
                          const b = f() as Extract<OpenAiLoginFlow, { state: "browser" }>;
                          return (
                            <div class="form-stack" data-item="accounts.openai-sign-in#by-browser" ref={revealSignIn}>
                              <Show when={b.refused}><p class="field-hint">{sentence(b.refused ?? "")}</p></Show>
                              <p class="field-hint">Open this link, sign in, then paste the address the page ends on.</p>
                              <SignInLink openai url={b.url} label="Open OpenAI's sign-in page" copied={openaiCopied()} copy={copyLink} />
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
                              <div class="form-actions">
                                <ButtonRow action={openaiSignIn} label="Finish Sign-In" look="primary" />
                                <Cancel />
                              </div>
                            </div>
                          );
                        })()}
                      </Show>
                      <Show when={f().state === "finishing"}>
                        <div class="form-stack" data-item="accounts.openai-sign-in#done">
                          <p class="field-hint">Signing in…</p>
                          <div class="form-actions"><Cancel /></div>
                        </div>
                      </Show>
                      <Show when={f().state === "done"}>
                        <div class="form-stack" data-item="accounts.openai-sign-in#done">
                          <p class="cluster">
                            <Chip tone="success">Signed in</Chip>
                            <Show when={(f() as Extract<OpenAiLoginFlow, { state: "done" }>).email}>{(e) => <span>{e()}</span>}</Show>
                          </p>
                          <div class="form-actions">
                            <button type="button" class="button" data-local="Done OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Done</button>
                          </div>
                        </div>
                      </Show>
                      <Show when={f().state === "expired"}>
                        <div class="form-stack" data-item="accounts.openai-sign-in#expired">
                          <p class="field-error">{EXPIRED_TEXT}</p>
                          <div class="form-actions">
                            <ButtonRow action={openaiSignIn} label="Try Again" look="primary" />
                            <button type="button" class="button button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                          </div>
                        </div>
                      </Show>
                      <Show when={f().state === "failed"}>
                        <div class="form-stack" data-item="accounts.openai-sign-in#failed">
                          <p class="field-error">{failedText((f() as { error: string }).error)}</p>
                          <div class="form-actions">
                            <ButtonRow action={openaiSignIn} label="Try Again" look="primary" />
                            <button type="button" class="button button-ghost" data-local="Close OpenAI Sign-In" onClick={() => setOpenaiFlow(null)}>Close</button>
                          </div>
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
