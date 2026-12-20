/** Settings → Accounts' OpenAI slice: the sign-in flow state machine, usage reading, and the Sign In/Sign Out/Copy entry points. */
import type { OpenAiAccountInfo, OpenAiLoginFlow, UsageProvider } from "../../shared/protocol";
import type { ActionBinding, ActionPartBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { ACCOUNTS } from "../../shared/settings/accounts";
import { makeAction, makeActionPart } from "./accounts-action";
import { sentence } from "./accounts-text";
import { flowOpen } from "./openai-login";
import { signOutText } from "./openai-login";
import { readAccountSetup } from "./account-setup";
import { route } from "./settings-kit/http";

const OPENAI = "/api/settings/accounts/openai";

async function readUsage(rt: AccountsRuntime): Promise<UsageProvider | undefined> {
  const res = await route<{ providers?: UsageProvider[] }>(rt.t, "/api/insights/usage");
  if (!res.ok) return undefined;
  return res.body.providers?.find((p) => p.id === "openai");
}
function followUsage(rt: AccountsRuntime, left = rt.timing.usageTries): void {
  rt.arm("usage-follow", rt.timing.usageTryMs, async () => {
    const p = await readUsage(rt);
    if (p) rt.ui.usage[1](p);
    if (left > 1 && (!p || (p as { state?: string }).state === "nologin")) followUsage(rt, left - 1);
  });
}

async function rereadOpenai(rt: AccountsRuntime): Promise<void> {
  const res = await route<OpenAiAccountInfo>(rt.t, OPENAI);
  if (res.ok) rt.live.openai.set(res.body);
}

export function settleOpenAi(rt: AccountsRuntime, next: OpenAiLoginFlow | null): void {
  rt.ui.openaiFlow[1](next);
  if (flowOpen(next)) {
    scheduleOpenAiPoll(rt);
    return;
  }
  rt.clearTimer("openai-poll");
  void rereadOpenai(rt);
  if (next?.state === "done") {
    rt.ui.openaiAnswer[1]("");
    void rt.reloadModels();
    void readAccountSetup();
    followUsage(rt);
  }
}

async function pollOpenAi(rt: AccountsRuntime, f: OpenAiLoginFlow): Promise<void> {
  const [flow, setFlow] = rt.ui.openaiFlow;
  const res = await route<OpenAiLoginFlow | null>(rt.t, `${OPENAI}/login`);
  if (flow() !== f || rt.ui.openaiAnswering[0]()) return;
  if (!res.ok) {
    // Old catch: the same step again, so the effect schedules the next poll.
    setFlow({ ...f });
    scheduleOpenAiPoll(rt);
    return;
  }
  const next = res.body;
  if (!next) {
    settleOpenAi(rt, { state: "failed", error: "The sign-in ended." });
    return;
  }
  if (next.state === "browser" && f.state === "browser") {
    const was = (f as { error?: string }).error;
    const has = (next as { error?: string }).error;
    setFlow({ ...next, ...(was && !has ? { error: was } : {}) });
    scheduleOpenAiPoll(rt);
    return;
  }
  if (next.state === f.state) {
    setFlow({ ...next });
    scheduleOpenAiPoll(rt);
    return;
  }
  settleOpenAi(rt, next);
}

export function scheduleOpenAiPoll(rt: AccountsRuntime): void {
  rt.clearTimer("openai-poll");
  const f = rt.ui.openaiFlow[0]();
  if (!f || rt.ui.openaiAnswering[0]() || (f.state !== "code" && f.state !== "browser" && f.state !== "finishing")) return;
  rt.arm("openai-poll", rt.timing.pollMs, () => void pollOpenAi(rt, f));
}

export function onOpen(rt: AccountsRuntime): void {
  const oaFlow = rt.live.openai.get()?.flow;
  if (oaFlow && flowOpen(oaFlow) && !rt.ui.openaiFlow[0]()) rt.ui.openaiFlow[1](oaFlow);
  if (rt.open() === "openai" && rt.live.opened.get().has("openai") && !rt.flags.usageAsked) {
    rt.flags.usageAsked = true;
    void readUsage(rt).then((p) => {
      if (p) rt.ui.usage[1](p);
    });
  }
  scheduleOpenAiPoll(rt);
}

async function cancelOpenAiFlow(rt: AccountsRuntime): Promise<void> {
  rt.clearTimer("openai-poll");
  rt.ui.openaiFlow[1](null);
  rt.ui.openaiAnswer[1]("");
  rt.ui.openaiAnswering[1](false);
  const res = await route<OpenAiAccountInfo>(rt.t, `${OPENAI}/login`, { method: "DELETE" });
  if (res.ok) rt.live.openai.set(res.body);
  else {
    const r = await route<OpenAiAccountInfo>(rt.t, OPENAI);
    if (r.ok) rt.live.openai.set(r.body);
  }
}
const actionCache = new WeakMap<AccountsRuntime, { signIn: ActionBinding; signOut: ActionBinding }>();
function openaiActions(rt: AccountsRuntime): { signIn: ActionBinding; signOut: ActionBinding } {
  let a = actionCache.get(rt);
  if (!a) {
    const signIn = makeAction(ACCOUNTS["accounts.openai-sign-in"], async (tr) => openaiSignInRun(rt, tr), rt.t, rt.cells, { disabled: () => openaiSignInDisabled(rt) });
    const signOut = makeAction(ACCOUNTS["accounts.openai-sign-out"], async (tr) => openaiSignOutRun(rt, tr), rt.t, rt.cells, { question: () => openaiSignOutQuestion(rt) });
    a = { signIn, signOut };
    actionCache.set(rt, a);
  }
  return a;
}
export const openaiSignIn = (rt: AccountsRuntime): ActionBinding => openaiActions(rt).signIn;
export const openaiSignOut = (rt: AccountsRuntime): ActionBinding => openaiActions(rt).signOut;

const cancelParts = new WeakMap<AccountsRuntime, ActionPartBinding>();
/** The OpenAI sign-in flow's Cancel buttons: the one declared accounts.openai-sign-in#cancel part (Kit 52/127). */
export function openaiCancel(rt: AccountsRuntime): ActionPartBinding {
  let b = cancelParts.get(rt);
  if (!b) {
    b = makeActionPart(ACCOUNTS["accounts.openai-sign-in"], "cancel", async () => {
      await cancelOpenAiFlow(rt);
      return { status: "saved", notes: [] };
    }, rt.t, rt.cells);
    cancelParts.set(rt, b);
  }
  return b;
}

export function openaiSignInDisabled(rt: AccountsRuntime): string | null {
  const f = rt.ui.openaiFlow[0]();
  if (f?.state === "finishing") return "Signing in…";
  if (f?.state === "browser") {
    if (rt.ui.openaiAnswering[0]()) return "Signing in…";
    return rt.ui.openaiAnswer[0]().trim() ? null : "Paste the address first.";
  }
  return null;
}

export function openaiSignOutQuestion(rt: AccountsRuntime): string {
  return signOutText(rt.live.openai.get() ?? { signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
}

export async function openaiSignInRun(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome> {
  const [flow, setFlow] = rt.ui.openaiFlow;
  const [answer, setAnswer] = rt.ui.openaiAnswer;
  rt.ui.actionError[1](null);
  const f = flow();
  if (f?.state === "browser" && answer().trim()) {
    const was = f;
    rt.ui.openaiAnswering[1](true);
    setFlow({ state: "finishing" });
    try {
      const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login/answer`, { method: "POST", body: { text: answer().trim() } });
      if (!res.ok) {
        // A refused address keeps the step waiting, with the reason under the box.
        if (flow()) setFlow({ ...was, error: sentence(res.message) });
        return { status: "skipped", why: "clean" };
      }
      if (res.body.state === "done") setAnswer("");
      if (flow()) settleOpenAi(rt, res.body);
      return { status: "saved", notes: [] };
    } finally {
      rt.ui.openaiAnswering[1](false);
    }
  }
  setAnswer("");
  setFlow({ state: "starting" });
  const res = await route<OpenAiLoginFlow>(tr, `${OPENAI}/login`, { method: "POST" });
  if (!res.ok) {
    settleOpenAi(rt, { state: "failed", error: sentence(res.message) });
    return { status: "skipped", why: "clean" };
  }
  settleOpenAi(rt, res.body);
  return { status: "saved", notes: [] };
}

export async function openaiSignOutRun(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome> {
  rt.ui.actionError[1](null);
  const res = await route<OpenAiAccountInfo>(tr, OPENAI, { method: "DELETE" });
  if (!res.ok) {
    void rereadOpenai(rt);
    return { status: res.outcome, message: sentence(res.message), partial: false };
  }
  rt.live.openai.set(res.body);
  rt.ui.openaiFlow[1](null);
  void rt.reloadModels();
  void readAccountSetup();
  return { status: "saved", notes: [] };
}

export async function copyUrl(rt: AccountsRuntime, url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    rt.ui.openaiCopied[1](true);
    rt.arm("openai-copy", 1500, () => rt.ui.openaiCopied[1](false));
  } catch {
    /* the link is still there to open */
  }
}
