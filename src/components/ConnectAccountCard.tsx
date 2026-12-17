import { createEffect, createRoot, on, Show } from "solid-js";
import { CLAUDE_INSTALL_COMMAND } from "../../shared/account-setup";
import { accountSetup } from "../lib/account-setup";
import { type AccountTab, openSettings, settingsOpenAt } from "../lib/settings-nav";
import { copyText } from "../lib/ui-state";
import { CopyButton } from "./ui";
import "../connect-account.css";

/** The line that installs Claude Code, to read and to copy. */
export function ClaudeInstallCommand() {
  return (
    <div class="connect-account-command">
      <code>{CLAUDE_INSTALL_COMMAND}</code>
      <CopyButton label="Copy Command" text={() => CLAUDE_INSTALL_COMMAND} onCopy={(t) => copyText(t, "Command copied.")} />
    </div>
  );
}

/**
 * Settings at one provider's tab. When it closes with an account working, the button that opened it is gone with the
 * card: focus goes to what comes next, the message box (not on a touch screen, whose keyboard would cover it) or New
 * Session, never nowhere.
 */
function openAccounts(account: AccountTab): void {
  openSettings("accounts", null, { account });
  createRoot((dispose) =>
    createEffect(
      on(settingsOpenAt, (at) => {
        if (at !== null) return;
        dispose();
        requestAnimationFrame(() => {
          if (document.activeElement && document.activeElement !== document.body) return;
          const touchOnly = matchMedia("(hover: none) and (pointer: coarse)").matches;
          document.querySelector<HTMLElement>(`${touchOnly ? "" : ".composer-input, "}.overview .action-card`)?.focus();
        });
      }),
    ),
  );
}

/**
 * What to do first while no account here can answer: the overview's first section, and over a chat's message box.
 * Every button opens that provider's own tab in Settings → Accounts, the one place that signs in. Whoever draws it
 * decides when (lib/account-setup noAccount); it goes by itself.
 */
export function ConnectAccountCard(props: { id: string }) {
  const claude = () => accountSetup()?.claude.program === true;
  return (
    <section class="card connect-account" aria-labelledby={props.id}>
      <div class="connect-account-head">
        <h2 class="connect-account-title" id={props.id}>
          Connect an account to start
        </h2>
        <p class="connect-account-line">Sova needs one to answer you.</p>
      </div>
      <ul class="list connect-account-list">
        <li class="list-row connect-account-row">
          <div class="list-main">
            <p class="list-title">Claude</p>
            <Show
              when={claude()}
              fallback={
                <>
                  <p class="connect-account-meta">Sign-in needs Claude Code, which isn't installed. Run this in a terminal:</p>
                  <ClaudeInstallCommand />
                </>
              }
            >
              <p class="connect-account-meta">Claude Code is installed</p>
            </Show>
          </div>
          <Show when={claude()}>
            <button type="button" class="button button-primary" aria-label="Sign In to Claude" onClick={() => openAccounts("claude")}>
              Sign In
            </button>
          </Show>
        </li>
        <li class="list-row connect-account-row">
          <div class="list-main">
            <p class="list-title">OpenAI</p>
            <p class="connect-account-meta">Use your ChatGPT plan</p>
          </div>
          <button
            type="button"
            class="button"
            classList={{ "button-primary": !claude() }}
            aria-label="Sign In to OpenAI"
            onClick={() => openAccounts("openai")}
          >
            Sign In
          </button>
        </li>
        <li class="list-row connect-account-row">
          <div class="list-main">
            <p class="list-title">Another provider</p>
            <p class="connect-account-meta">Use an API key</p>
          </div>
          <button type="button" class="button" aria-label="Add Key for another provider" onClick={() => openAccounts("other")}>
            Add Key
          </button>
        </li>
      </ul>
    </section>
  );
}
