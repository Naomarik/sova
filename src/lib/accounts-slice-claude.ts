/**
 * Settings → Accounts' Claude slice: the CLI line read on open, and the click-action entry points that load the
 * Claude flow bodies (user action). The body and flow modules live with the Claude part.
 */
import type { ClaudeLoginRow } from "../../shared/protocol";
import { ACCOUNTS } from "../../shared/settings/accounts";
import type { ActionBinding, ActionPartBinding, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { makeAction, makeActionPart } from "./accounts-action";
import { nameOf } from "./accounts-text";
import { removeLoginQuestion } from "./claude-pool";
import { readRoute } from "./settings-kit/http";
import { createFact } from "./settings-kit/facts";

const CLI_DECL = ACCOUNTS["accounts.claude-cli"];

/** Read the Claude Code CLI line once when the Claude part opens (old ClaudeCliStatusLine was mounted then). */
export function ensureCli(rt: AccountsRuntime): void {
  if (rt.cliHandle()) return;
  rt.setCliHandle(
    createFact(
      CLI_DECL,
      async (tr) => {
        const s = await readRoute<{ version?: string; models?: number; error?: string }>(tr, "/api/settings/claude-status");
        if (s.error) return `Claude Code CLI: ${s.error}`;
        const count = s.models ?? 0;
        return count > 0
          ? `Claude Code CLI ${s.version} · ${count} ${count === 1 ? "model" : "models"} in the picker.`
          : `Claude Code CLI ${s.version} found, but no models are registered yet — start a session, or restart the server.`;
      },
      rt.t,
      rt.cells,
      { failed: "Claude Code CLI: couldn't check." },
    ),
  );
}

const cancelParts = new WeakMap<AccountsRuntime, ActionPartBinding>();
/** The Add Login flow's Cancel button: the declared accounts.add-login#cancel part (Kit 52/127). */
export function addLoginCancel(rt: AccountsRuntime): ActionPartBinding {
  let b = cancelParts.get(rt);
  if (!b) {
    b = makeActionPart(ACCOUNTS["accounts.add-login"], "cancel", async () => {
      await rt.cancelClaudeFlow();
      return { status: "saved", notes: [] };
    }, rt.t, rt.cells);
    cancelParts.set(rt, b);
  }
  return b;
}

export const onOpen = ensureCli;

const actions = () => import(/* user-action */ "./accounts-claude-actions");
export const addLoginRun = async (rt: AccountsRuntime, tr: Transport) => (await actions()).addLoginRun(rt, tr);
export const clearRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).clearRun(rt, id, tr);
export const removeRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).removeRun(rt, id, tr);
export const signInAgainRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).signInAgainRun(rt, id, tr);
export const returnRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).returnRun(rt, id, tr);
export const takeBackRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).takeBackRun(rt, id, tr);

const claudeBusyNow = (rt: AccountsRuntime): boolean => rt.live.busy.get() || rt.form.saving();

/** Per-login action bindings (the confirm question names the login, its pool and its users). */
export function loginAction(rt: AccountsRuntime, id: string, pooled: boolean, _opts: { signInAgain?: boolean } = {}): { clear: ActionBinding; remove: ActionBinding; signInAgain: ActionBinding; ret: ActionBinding } {
  const key = `${id}:${pooled ? "pool" : "local"}`;
  let set = rt.loginActions.get(key);
  if (!set) {
    const row = (): ClaudeLoginRow | undefined => {
      const c = rt.live.claude.get();
      return [...(c?.logins ?? []), ...((c?.pool?.logins ?? []) as unknown as ClaudeLoginRow[])].find((l) => l.id === id);
    };
    const clear = makeAction(ACCOUNTS["accounts.clear-login"], async (tr) => clearRun(rt, id, tr), rt.t, rt.cells, {
      hidden: () => (row()?.standing.state ?? "ready") === "ready",
      disabled: () => (claudeBusyNow(rt) ? "One action is running." : null),
    });
    const signInAgain = makeAction(ACCOUNTS["accounts.sign-in-again"], async (tr) => signInAgainRun(rt, id, tr), rt.t, rt.cells, {
      disabled: () => (claudeBusyNow(rt) ? "One action is running." : null),
    });
    const remove = makeAction(ACCOUNTS["accounts.remove-login"], async (tr) => removeRun(rt, id, tr), rt.t, rt.cells, {
      question: () => {
        const c = rt.live.claude.get();
        const l = row();
        const usedBy = c?.usedBy?.[id];
        return removeLoginQuestion(l ? nameOf(l) : id, pooled, usedBy);
      },
      disabled: () => (claudeBusyNow(rt) ? "One action is running." : null),
    });
    const ret = makeAction(ACCOUNTS["accounts.return-login"], async (tr) => returnRun(rt, id, tr), rt.t, rt.cells, {
      disabled: () => (claudeBusyNow(rt) ? "One action is running." : null),
    });
    set = { clear, remove, signInAgain, ret };
    rt.loginActions.set(key, set);
  }
  return set;
}

export function takeBackFor(rt: AccountsRuntime, id: string): ActionBinding {
  let b = rt.takeBacks.get(id);
  if (!b) {
    b = makeAction(ACCOUNTS["accounts.take-back"], async (tr) => takeBackRun(rt, id, tr), rt.t, rt.cells, { disabled: () => null });
    rt.takeBacks.set(id, b);
  }
  return b;
}

export function addLoginDisabled(rt: AccountsRuntime): string | null {
  const f = rt.ui.claudeFlow[0]();
  if (f && (f.state === "waiting" || f.state === "finishing")) {
    if (f.state === "finishing") return "Signing in…";
    return rt.ui.claudeCode[0]().trim() ? null : "Type the code first.";
  }
  if (claudeBusyNow(rt)) return "One action is running.";
  if (rt.live.claude.get()?.error) return "The Claude accounts file can't be read.";
  return null;
}

export function movePool(rt: AccountsRuntime, ids: string[]): void {
  const f = rt.form.field("accounts.pool-order" as never) as unknown as { pick(v: string[]): void };
  f?.pick(ids);
}
export function moveLocal(rt: AccountsRuntime, ids: string[]): void {
  const f = rt.form.field("accounts.claude-order" as never) as unknown as { pick(v: Record<string, unknown>): void };
  f?.pick({ order: [...ids, "default"] });
}
export async function copyUrl(rt: AccountsRuntime, url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    rt.ui.claudeCopied[1](true);
    rt.arm("claude-copy", 1500, () => rt.ui.claudeCopied[1](false));
  } catch {
    /* the link is still there to open */
  }
}
