/** Settings → Accounts' Claude action bodies (loaded on a click, user action): add login, clear, sign in again, remove, return, take back. */
import type { ClaudeAccountsInfo, ClaudeLoginFlowState, ClaudePoolInfo, TakenBack } from "../../shared/protocol";
import type { SaveOutcome, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { route } from "./settings-kit/http";
import { readAccountSetup } from "./account-setup";
import { sentence } from "./accounts-text";
import { movedLoginRow, takeBackLogin, takingBack } from "./take-back";
import { announce } from "./ui-state";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-claude-actions");

const claudeAnswer = (rt: AccountsRuntime, res: Awaited<ReturnType<typeof route<ClaudeAccountsInfo>>>): SaveOutcome => {
  if (!res.ok) return rt.claudeFailure(res.message);
  const was = rt.live.claude.get();
  rt.live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
  return { status: "saved", notes: [] };
};

export async function clearRun(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.actionError[1](null);
  rt.live.busy.set(true);
  try {
    return claudeAnswer(rt, await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}/clear`, { method: "POST" }));
  } finally {
    rt.live.busy.set(false);
  }
}

export async function signInAgainRun(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.actionError[1](null);
  rt.ui.claudeCode[1]("");
  rt.ui.flowTarget[1](id);
  rt.ui.claudeFlow[1]({ state: "starting" });
  rt.live.busy.set(true);
  try {
    const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", body: { login: id } });
    if (!res.ok) {
      rt.ui.claudeFlow[1]({ state: "failed", error: sentence(res.message) });
      rt.refetchClaude();
      return { status: "skipped", why: "clean" };
    }
    rt.ui.claudeFlow[1](res.body);
    rt.refetchClaude();
    return { status: "saved", notes: [] };
  } finally {
    rt.live.busy.set(false);
  }
}

export async function removeRun(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.actionError[1](null);
  rt.live.busy.set(true);
  try {
    return claudeAnswer(rt, await route<ClaudeAccountsInfo>(tr, `/api/claude/accounts/${encodeURIComponent(id)}`, { method: "DELETE" }));
  } finally {
    rt.live.busy.set(false);
  }
}

export async function returnRun(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.actionError[1](null);
  rt.live.busy.set(true);
  try {
    const res = await route<ClaudePoolInfo>(tr, `/api/claude/pool/${encodeURIComponent(id)}/return`, { method: "POST" });
    // Old `act`: pool routes answered only the pool, and the accounts info was read again after.
    const acc = await route<ClaudeAccountsInfo>(tr, "/api/claude/accounts");
    if (acc.ok) {
      const was = rt.live.claude.get();
      rt.live.claude.set(was?.handedOver && !acc.body.handedOver ? { ...acc.body, handedOver: was.handedOver } : acc.body);
    }
    if (!res.ok) return rt.claudeFailure(res.message);
    return { status: "saved", notes: [] };
  } finally {
    rt.live.busy.set(false);
  }
}

export async function takeBackRun(rt: AccountsRuntime, id: string, tr: Transport): Promise<SaveOutcome> {
  const loginOf = () => (rt.live.claude.get()?.handedOver ?? []).find((l) => l.id === id);
  const login = loginOf();
  if (!login || takingBack(login)) return { status: "skipped", why: "clean" };
  const r = movedLoginRow(login);
  announce(`Taking ${r.name} back from ${r.sova}.`);
  const ok = await takeBackLogin(login, async (lid) => {
    const res = await route<TakenBack>(tr, `/api/claude/accounts/${encodeURIComponent(lid)}/take-back`, { method: "POST" });
    if (!res.ok) throw new Error(res.message);
    return res.body;
  });
  if (ok) announce(`${r.name} is back on this computer.`);
  // Old: the take-backs' ended signal read the accounts info again.
  rt.refetchClaude();
  return { status: "skipped", why: "clean" };
}

export async function cancelClaudeRun(rt: AccountsRuntime): Promise<void> {
  rt.ui.claudeFlow[1](null);
  rt.ui.claudeCode[1]("");
  const res = await route<ClaudeAccountsInfo>(rt.t, "/api/claude/accounts/flow", { method: "DELETE" });
  if (res.ok) {
    const was = rt.live.claude.get();
    rt.live.claude.set(was?.handedOver && !res.body.handedOver ? { ...res.body, handedOver: was.handedOver } : res.body);
  } else rt.refetchClaude();
}

export async function addLoginRun(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome> {
  const [fFlow, setFlow] = rt.ui.claudeFlow;
  const [code, setCode] = rt.ui.claudeCode;
  const [target] = rt.ui.flowTarget;
  rt.ui.actionError[1](null);
  const f = fFlow();
  if (f && (f.state === "waiting" || f.state === "finishing")) {
    const c = code().trim();
    if (!c) return { status: "skipped", why: "clean" };
    setFlow({ state: "finishing" });
    const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow/code", { method: "POST", body: { code: c } });
    if (!res.ok) {
      setFlow({ state: "failed", error: sentence(res.message) });
      rt.refetchClaude();
      return { status: "skipped", why: "clean" };
    }
    setFlow(res.body);
    if (res.body.state === "done") {
      setCode("");
      void readAccountSetup();
    }
    rt.refetchClaude();
    return { status: "saved", notes: [] };
  }
  setCode("");
  if (!f) rt.ui.flowTarget[1](null);
  setFlow({ state: "starting" });
  // A failed "Sign In Again" keeps its target; Try Again starts that login's sign-in again.
  const res = await route<ClaudeLoginFlowState>(tr, "/api/claude/accounts/flow", { method: "POST", ...(target() ? { body: { login: target() } } : {}) });
  if (!res.ok) {
    setFlow({ state: "failed", error: sentence(res.message) });
    rt.refetchClaude();
    return { status: "skipped", why: "clean" };
  }
  setFlow(res.body);
  rt.refetchClaude();
  return { status: "saved", notes: [] };
}
