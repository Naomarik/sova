import { createEffect, onCleanup, onMount } from "solid-js";
import type { ClaudeAccountsInfo, OpenAiAccountInfo } from "../../shared/protocol";
import { followAccountSetupSubscriptions, readAccountSetup } from "../lib/account-setup";
import { createAccountsScreen } from "../lib/accounts-screen";
import { ACCOUNTS_WORDS, createAccountsLive, isPart, makeAccountsForm, storedTab, type AccountPart } from "../lib/settings-forms/accounts";
import { PAGE } from "../lib/settings-pages/accounts";
import { followMeshHostName, followMeshLogins, followMeshSubscriptions } from "../lib/mesh";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { route } from "../lib/settings-kit/http";
import { accountTabRequest } from "../lib/settings-nav";
import { PageView } from "./form/page";
import "./ProviderKeys.css";

export const accountsLive = createAccountsLive(solidCells);
export const accountsForm = makeAccountsForm(pageTransport, solidCells, accountsLive);
export const accountScreen = createAccountsScreen([accountsForm], pageTransport, solidCells, accountsLive);

/** The words the screen's one failed-read / failed-save banner says. */
export { ACCOUNTS_WORDS };
/** The screen's bespoke editor (its page names `accounts`). */
export const ACCOUNTS_EDITORS = accountScreen.editors;
/** The declared buttons, by declaration id, the editor draws. */
export const ACCOUNTS_ACTIONS = accountScreen.actions;
/** The declared facts, by declaration id. */
export const ACCOUNTS_FACTS = accountScreen.facts;
/** The screen's live state (tests and R1 named states read and set it). */
export const accountsScreenState = accountScreen.state;

const claudeOpen = () => {
  const f = accountScreen.state.ui.claudeFlow[0]();
  return !!f && f.state !== "done" && f.state !== "failed";
};
const openaiOpen = () => {
  const f = accountScreen.state.ui.openaiFlow[0]();
  return !!f && (f.state === "starting" || f.state === "code" || f.state === "browser" || f.state === "finishing");
};

/**
 * Settings → Accounts (§app.claude-logins, §app.provider-keys, §app.openai-login, §app/antigravity-provider): one page
 * of eight provider parts in today's order, each closed to a status line, drawn by the Settings kit from its page
 * (src/lib/settings-pages/accounts.ts) over the screen's one immediate form (src/lib/settings-forms/accounts.ts) and
 * the one live factory (src/lib/accounts-screen.tsx). Mounted only while its tab is open: the parts read their
 * endpoints when first opened and follow Mesh's host name, Logins switch and subscriptions while open; closing
 * Settings forgets the form and cancels a sign-in still waiting for its code.
 */
export function AccountsSettings() {
  const refetchClaude = () => {
    accountsLive.claude.set(null);
    void accountsForm.load();
  };
  const refetchKeys = () => {
    accountsLive.keys.set(null);
    void accountsForm.load();
  };
  const refetchOpenai = () => {
    if (accountsLive.openai.get() !== null) accountsLive.openai.set(null);
    void accountsForm.load();
  };
  // Mesh's four follows (src/lib/accounts-mesh-open.browser.test.ts, accounts-banner-open.browser.test.ts): the
  // device/pool names, the ChatGPT row and Keys Remove question, the pool banner and account setup follow Mesh.
  followMeshHostName(refetchClaude);
  followMeshSubscriptions(() => {
    refetchClaude();
    refetchOpenai();
  });
  followMeshLogins(() => {
    refetchKeys();
    refetchOpenai();
  });
  followAccountSetupSubscriptions();

  onMount(() => {
    const asked = accountTabRequest();
    const stored = storedTab();
    const initial: AccountPart = isPart(asked) ? asked : isPart(stored) ? stored : "claude";
    accountsLive.opened.set(new Set([initial]));
    accountScreen.state.setOpen(initial);
    if (asked) accountScreen.state.request(asked);
    void accountsForm.load();
    void readAccountSetup();
  });

  // A sign-in another tab started shows its step when the OpenAI part opens (ACC-096).
  createEffect(() => {
    const f = accountsLive.openai.get()?.flow;
    const open = accountScreen.state.ui.openaiFlow[0]();
    if (f && (f.state === "starting" || f.state === "code" || f.state === "browser" || f.state === "finishing" || f.state === "done" || f.state === "expired" || f.state === "failed") && !open && !accountsForm.saving()) {
      if (f.state === "code" || f.state === "browser" || f.state === "finishing") accountScreen.state.ui.openaiFlow[1](f);
    }
  });
  // A link to a provider while the screen is open opens its part and scrolls it into view.
  createEffect(() => {
    const asked = accountTabRequest();
    if (asked && isPart(asked)) accountScreen.state.request(asked);
  });
  // An asked or remembered Antigravity part opens on Claude when Experimental's switch is off.
  createEffect(() => {
    const a = accountsLive.anti.get();
    if (a && !a.enabled && accountScreen.state.openPart() === "antigravity") accountScreen.state.setOpen("claude");
  });
  // A requested part scrolls into view once drawn (desktop and phone).
  createEffect(() => {
    const target = accountScreen.state.scrollTo();
    if (!target || typeof document === "undefined") return;
    const el = document.querySelector(`[data-part="${target}"]`);
    el?.scrollIntoView?.({ block: "start" });
    accountScreen.state.clearScroll();
  });

  onCleanup(() => {
    if (claudeOpen()) void route<ClaudeAccountsInfo>(pageTransport, "/api/claude/accounts/flow", { method: "DELETE" }).catch(() => {});
    if (openaiOpen()) void route<OpenAiAccountInfo>(pageTransport, "/api/settings/accounts/openai/login", { method: "DELETE" }).catch(() => {});
    accountScreen.state.reset();
    accountsForm.reset();
  });

  return <PageView page={PAGE} forms={[accountsForm]} words={ACCOUNTS_WORDS} editors={accountScreen.editors} actions={accountScreen.actions} facts={accountScreen.facts} />;
}

export default AccountsSettings;
