import { settingsPath } from "../../shared/settings-screen-names";
import { createEffect, createSignal, on, onCleanup, onMount } from "solid-js";
import { type AccountSetup, sendBlock, type SendBlock } from "../../shared/account-setup";
import { getAccountSetup } from "./api";
import { followMeshSubscriptions } from "./mesh";
import { pollReads } from "./request-gate";

/** While nothing works here, or a place waits for Claude Code: a sign-in or an install elsewhere shows this soon. */
export const SETUP_POLL_MS = 5000;
/** While nobody knows: asked again, calmly. */
export const SETUP_RETRY_MS = 30_000;

const [setup, setSetup] = createSignal<AccountSetup | null>(null, {
  equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
});
/** What this computer's server last said; null until it has. A failed read keeps the last answer. */
export const accountSetup = setup;
/** No account here works, and that is known: the one state that shows the card. */
export const noAccount = (): boolean => setup()?.connected === "no";

/** The places on screen that wait for a change (the Claude tab with no program, a chat Claude can't answer). */
const [waiting, setWaiting] = createSignal(0);
/** Keep the answer fresh while `when()`, for as long as the caller is on screen. */
export function followAccountSetup(when: () => boolean): void {
  createEffect(() => {
    if (!when()) return;
    setWaiting((n) => n + 1);
    onCleanup(() => setWaiting((n) => n - 1));
  });
}

/** When to ask again: soon while a change would show, calmly while nobody knows, never once an account works. */
export function setupPollMs(now: AccountSetup | null, followed: boolean): number | null {
  if (followed || now?.connected === "no") return SETUP_POLL_MS;
  return !now || now.connected === "unknown" ? SETUP_RETRY_MS : null;
}

let reads = 0;
/** Read it now. The newest read wins; a failed one changes nothing. */
export function readAccountSetup(read: () => Promise<AccountSetup> = getAccountSetup): Promise<void> {
  const mine = ++reads;
  return read().then(
    (next) => {
      if (mine === reads) setSetup(next);
    },
    () => {},
  );
}

/** Read the setup again when this host's "Sync subscriptions to this host" changes while the page is open. */
export function followAccountSetupSubscriptions(): void {
  followMeshSubscriptions(() => void readAccountSetup());
}

/** App's one watcher: a read at the start, whenever Settings closes and when the tab is shown again, and the poll above. */
export function watchAccountSetup(settingsOpen: () => boolean): void {
  onMount(() => {
    const gate = pollReads();
    const [asked, setAsked] = createSignal(0);
    const ask = () => void gate.run(() => readAccountSetup()).finally(() => setAsked((n) => n + 1));
    let timer: ReturnType<typeof setTimeout> | undefined;
    createEffect(() => {
      asked();
      const ms = setupPollMs(setup(), waiting() > 0);
      clearTimeout(timer);
      if (ms !== null && !document.hidden) timer = setTimeout(ask, ms);
    });
    createEffect(on(settingsOpen, (open, was) => was && !open && ask(), { defer: true }));
    const onVisibility = () => {
      clearTimeout(timer);
      if (!document.hidden && setupPollMs(setup(), waiting() > 0) !== null) ask();
    };
    document.addEventListener("visibilitychange", onVisibility);
    onCleanup(() => {
      clearTimeout(timer);
      gate.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    });
    ask();
  });
}

/** What adding a Claude login says in Settings → Accounts: "your" subscription while Claude is known to have none here. */
export const addLoginWords = (pool: boolean): string =>
  `Sign in to ${setup()?.claude.signedIn === false ? "your" : "another"} Claude subscription. ${pool ? "It starts on this device and joins the pool." : "Claude Code keeps its sign-in in its own directory on this device."}`;

/** What the message box says while a chat here can't send for want of an account; the first has the card above it. */
export const SEND_BLOCK_WORDS: Record<SendBlock, string> = {
  "no-account": "Connect an account, then send this. Your message stays here.",
  "claude-missing": `Claude Code isn't installed here, so Claude models can't answer. Pick another model, or add Claude Code in ${settingsPath("accounts")}.`,
  "claude-signed-out": `Claude isn't signed in here, so Claude models can't answer. Pick another model, or sign in in ${settingsPath("accounts")}.`,
};

/** Why a chat can't send, from what is known now; `host`: the peer that runs it, whose accounts this answer isn't about. */
export const accountBlock = (model: string | null | undefined, host: string | null | undefined): SendBlock | null =>
  host ? null : sendBlock(setup(), model);
