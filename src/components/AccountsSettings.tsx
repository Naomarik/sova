import { createEffect, lazy, on, onCleanup, onMount, Suspense } from "solid-js";
import { accountSetup, followAccountSetup, followAccountSetupSubscriptions, readAccountSetup } from "../lib/account-setup";
import { createAccountsScreen, type AccountsEditorCtx } from "../lib/accounts-screen";
import type { EditorProps } from "../../shared/settings-kit";
import { ACCOUNTS_WORDS, ACCOUNTS_BUSY_REASON, createAccountsLive, isPart, makeAccountsForm, storedTab, type AccountPart } from "../lib/settings-forms/accounts";
import { PAGE } from "../lib/settings-pages/accounts";
import { followMeshHostName, followMeshLogins, followMeshSubscriptions } from "../lib/mesh";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import type { ScreenFormOptions } from "../lib/settings-kit/form";
import { accountTabRequest } from "../lib/settings-nav";
import { PageView } from "./form/page";
import "./ProviderKeys.css";

/** The editor's drawing is its own chunk, loaded once when the screen opens (src/lib/accounts-editor.tsx). */
const Editor = lazy(async () => {
  const m = await import("../lib/accounts-editor");
  return { default: (p: { props: EditorProps<any>; ctx: AccountsEditorCtx }) => m.drawAccountsEditor(p.props, p.ctx) };
});

export const accountsLive = createAccountsLive(solidCells);
export const accountsForm = makeAccountsForm(pageTransport, solidCells, accountsLive);
export const accountScreen = createAccountsScreen([accountsForm], pageTransport, solidCells, accountsLive, {
  editor: (props, ctx) => (
    <Suspense fallback={null}>
      <Editor props={props} ctx={ctx} />
    </Suspense>
  ),
});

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

/** The screen's own form options (R1's named states make the form with these too): locked while a login action runs. */
export const ACCOUNTS_OPTIONS: ScreenFormOptions = () => ({
  locked: () => (accountsLive.busy.get() ? ACCOUNTS_BUSY_REASON : null),
});

/**
 * Settings → Accounts (§app.claude-logins, §app.provider-keys, §app.openai-login, §app.antigravity-provider): one page
 * of eight provider parts in today's order, each closed to a status line, drawn by the Settings kit from its page
 * (src/lib/settings-pages/accounts.ts) over the screen's one immediate form (src/lib/settings-forms/accounts.ts) and
 * the one live factory (src/lib/accounts-screen.tsx). Mounted only while its tab is open: the parts read their
 * endpoints when first opened and follow Mesh's host name, Logins switch and subscriptions while open; closing
 * Settings forgets the form, cancels a sign-in still waiting for its code and clears the factory's timers/errors.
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
  // While Claude Code isn't installed, account setup is read again so the install line comes back with the program.
  followAccountSetup(() => accountSetup()?.claude.program === false);

  /** The Claude Code CLI line is asked again when the program comes or goes (old ClaudeCliStatusLine's resource). */
  createEffect(on(() => accountSetup()?.claude.program, () => accountScreen.state.reloadCli(), { defer: true }));

  onMount(() => {
    const asked = accountTabRequest();
    const stored = storedTab();
    const initial: AccountPart = isPart(asked) ? asked : isPart(stored) ? stored : "claude";
    accountsLive.opened.set(new Set([initial]));
    accountScreen.state.setOpen(initial);
    if (asked) accountScreen.state.request(asked);
    void accountsForm.load();
    void readAccountSetup();
    // A clock for "Checked 5m ago", the pool's usage windows and the next-check countdown (old rows ticked 30-60 s).
    const tick = setInterval(() => accountScreen.state.ui.now[1](Date.now()), 30_000);
    onCleanup(() => clearInterval(tick));
  });

  // A link to a provider while the screen is open opens its part and scrolls it into view (only when the link asks,
  // never on the open part's own change — request() reads the open signal).
  createEffect(
    on(
      accountTabRequest,
      (asked) => {
        if (asked && isPart(asked)) accountScreen.state.request(asked);
      },
      { defer: true },
    ),
  );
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
    // Closing Settings cancels a sign-in still waiting for its code (ACC-054) and clears the factory's timers/errors.
    void accountScreen.state.closeVisit();
    accountsForm.reset();
  });

  return <PageView page={PAGE} forms={[accountsForm]} words={ACCOUNTS_WORDS} editors={accountScreen.editors} actions={accountScreen.actions} facts={accountScreen.facts} />;
}

export default AccountsSettings;
