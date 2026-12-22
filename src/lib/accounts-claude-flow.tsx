/** Settings → Accounts' Claude add-login flow panel (starting, the code step, done, failed), loaded on a click. */
import { Show, type JSX } from "solid-js";
import type { ClaudeLoginFlowState } from "../../shared/protocol";
import type { AccountsEditorCtx } from "./accounts-runtime";
import { sentence, nameOf } from "./accounts-text";
import { factsOf } from "./accounts-view";
import * as claudeSlice from "./accounts-slice-claude";
import { TextField } from "../components/form";
import { ButtonRow } from "../components/form/button-row";
import { Chip } from "../components/ui";
import { revealSignIn, SignInLink } from "./accounts-sign-in";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-claude-flow");

export function ClaudeFlowPanel(p: { ctx: AccountsEditorCtx }): JSX.Element {
  const ctx = p.ctx;
  const [flow, setFlow] = ctx.ui.claudeFlow;
  const [code, setCode] = ctx.ui.claudeCode;
  const [copied] = ctx.ui.claudeCopied;
  const [target] = ctx.ui.flowTarget;
  const f = flow;
  const cancelPart = claudeSlice.addLoginCancel(ctx);
  const copyUrl = async (url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      ctx.ui.claudeCopied[1](true);
      ctx.arm("claude-copy", 1500, () => ctx.ui.claudeCopied[1](false));
    } catch {
      /* the link is still there to open */
    }
  };
  return (
    <div class="accounts-flow" aria-live="polite">
      <Show when={f()?.state === "starting"}>
        <p class="field-hint" data-item="accounts.add-login#starting">Starting Claude Code's sign-in…</p>
      </Show>
      <Show when={f()?.state === "waiting" || f()?.state === "finishing"}>
        <div class="form-stack" data-item="accounts.add-login#code" ref={(el) => revealSignIn(el, !!target())}>
          <p class="field-hint">Open this link in any browser, sign in, then paste the code the page shows.</p>
          <Show when={(f() as { url?: string }).url}>
            {(url) => (
              <SignInLink url={url()} copied={copied()} copy={copyUrl} />
            )}
          </Show>
          <div data-item="accounts.add-login#code-keys">
            <TextField
              {...{
                label: "Code",
                inputClass: "input-mono",
                value: code(),
                error: (f() as { error?: string }).error,
                autocomplete: "off",
                spellcheck: false,
                disabled: f()?.state === "finishing",
                onInput: setCode,
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key === "Enter") void ctx.addLogin.press(async () => true);
                },
              }}
            />
          </div>
          <div class="form-actions">
            <ButtonRow action={ctx.addLogin} look="primary" label={f()?.state === "finishing" ? "Signing In…" : "Finish Sign-In"} />
            <ButtonRow action={cancelPart} look="quiet" />
          </div>
        </div>
      </Show>
      <Show when={f()?.state === "done"}>
        <div class="form-stack" data-item="accounts.add-login#done">
          <p class="cluster">
            <Chip tone="success">{target() ? "Signed in again" : "Added"}</Chip>
            <span>{nameOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}{factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login) ? ` · ${factsOf((f() as Extract<ClaudeLoginFlowState, { state: "done" }>).login)}` : ""}</span>
          </p>
          <Show when={(f() as Extract<ClaudeLoginFlowState, { state: "done" }>).sharedAccount}>
            <p class="field-hint">This account is already here, so the two share usage limits: the new login only helps when the other one's sign-in fails.</p>
          </Show>
          <div class="form-actions">
            <button type="button" class="button" data-local="Done Claude Sign-In" onClick={() => setFlow(null)}>Done</button>
          </div>
        </div>
      </Show>
      <Show when={f()?.state === "failed"}>
        <div class="form-stack" data-item="accounts.add-login#failed">
          <p class="field-error">{sentence((f() as { error: string }).error)} Nothing was added.</p>
          <div class="form-actions">
            <ButtonRow action={ctx.addLogin} label="Try Again" look="primary" />
            <button type="button" class="button button-ghost" data-local="Close Claude Sign-In" onClick={() => setFlow(null)}>Close</button>
          </div>
        </div>
      </Show>
    </div>
  );
}
