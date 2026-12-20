import { createEffect, on, onCleanup, onMount } from "solid-js";
import { accountSetup, followAccountSetup, followAccountSetupSubscriptions, readAccountSetup } from "../lib/account-setup";
import { createAccountsScreen, type AccountsEditorCtx } from "../lib/accounts-screen";
import type { EditorProps } from "../../shared/settings-kit";
import { drawAccountsShell, loadPartSlice } from "../lib/accounts-shell";
import { ACCOUNTS_WORDS, createAccountsLive, isPart, makeAccountsForm, storedTab, type AccountPart } from "../lib/settings-forms/accounts";
import { PAGE } from "../lib/settings-pages/accounts";
import { followMeshHostName, followMeshLogins, followMeshSubscriptions } from "../lib/mesh";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { accountTabRequest } from "../lib/settings-nav";
import { PageView } from "./form/page";
import { FOLD_DRAWER } from "./form/fold";
import { GROUP_DRAWER } from "./form/group";
import "./ProviderKeys.css";

/** Accounts' page drawers (Kit 68): its provider parts are folded groups with an exclusive accounts.tab. */
export const ACCOUNTS_ROW_DRAWERS = { fold: FOLD_DRAWER, group: GROUP_DRAWER };

const accountsLive = createAccountsLive(solidCells);
const accountsForm = makeAccountsForm(pageTransport, solidCells, accountsLive);
const accountScreen = createAccountsScreen([accountsForm], pageTransport, solidCells, accountsLive, {
  // The panel (src/lib/accounts-parts.tsx) draws in the entry chunk; each provider's editor (src/lib/accounts-shell.tsx)
  // loads when its part is opened, so opening Accounts costs the entry plus at most the opening part's editor.
  editor: (props: EditorProps<any>, ctx: AccountsEditorCtx) => drawAccountsShell(props, ctx),
  loadSlice: loadPartSlice,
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
  const load = () => void accountsForm.load();
  const refetchClaude = () => {
    accountsLive.claude.set(null);
    load();
  };
  const refetchKeys = () => {
    accountsLive.keys.set(null);
    load();
  };
  const refetchOpenai = () => {
    if (accountsLive.openai.get() !== null) accountsLive.openai.set(null);
    load();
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
    // The first open uses the asked/stored part without rewriting the store (master's initialAccountTab + setTab).
    accountScreen.state.setOpen(initial, false);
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
  // An asked or remembered Antigravity part opens on Claude when Experimental's switch is off (without storing it).
  createEffect(() => {
    const a = accountsLive.anti.get();
    if (a && !a.enabled && accountScreen.state.openPart() === "antigravity") accountScreen.state.setOpen("claude", false);
  });
  // A requested part scrolls into view once drawn (desktop and phone). The folds draw at once, except Antigravity
  // while its switch is unread or off: the effect tracks the switch and the open part, so an asked Antigravity waits
  // for its fold (or follows the switch-off snap to Claude), and retries briefly if the lazy panel is still mounting.
  const foldShown = (part: AccountPart): boolean => part !== "antigravity" || accountsLive.anti.get()?.enabled === true;
  createEffect(() => {
    const target = accountScreen.state.scrollTo();
    if (!target || typeof document === "undefined") return;
    const effective = foldShown(target) ? target : accountScreen.state.openPart();
    if (!effective || !foldShown(effective)) return;
    let cancelled = false;
    let tries = 0;
    const attempt = (): void => {
      if (cancelled) return;
      const el = document.querySelector(`[data-fold-group="providers-${effective}"]`);
      if (el) {
        el.scrollIntoView?.({ block: "start" });
        accountScreen.state.clearScroll();
        return;
      }
      if (tries++ < 60) setTimeout(attempt, 16);
    };
    onCleanup(() => {
      cancelled = true;
    });
    attempt();
  });

  onCleanup(() => {
    // Closing Settings cancels a sign-in still waiting for its code (ACC-054) and clears the factory's timers/errors.
    void accountScreen.state.closeVisit();
    accountsForm.reset();
  });

  return <PageView page={PAGE} forms={[accountsForm]} words={ACCOUNTS_WORDS} editors={accountScreen.editors} actions={accountScreen.actions} facts={accountScreen.facts} rowDrawers={ACCOUNTS_ROW_DRAWERS} />;
}

export default AccountsSettings;
