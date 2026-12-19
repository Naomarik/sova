/**
 * Settings → Accounts' Claude slice: the CLI line read on open, and the click-action entry points that load the
 * Claude flow bodies (user action). The body and flow modules live with the Claude part.
 */
import { ACCOUNTS } from "../../shared/settings/accounts";
import type { Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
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

export const onOpen = ensureCli;

const actions = () => import(/* user-action */ "./accounts-claude-actions");
export const addLoginRun = async (rt: AccountsRuntime, tr: Transport) => (await actions()).addLoginRun(rt, tr);
export const clearRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).clearRun(rt, id, tr);
export const removeRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).removeRun(rt, id, tr);
export const signInAgainRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).signInAgainRun(rt, id, tr);
export const returnRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).returnRun(rt, id, tr);
export const takeBackRun = async (rt: AccountsRuntime, id: string, tr: Transport) => (await actions()).takeBackRun(rt, id, tr);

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
