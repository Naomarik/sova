/**
 * Settings → Accounts' key-row slice: the Test action (runs on open for a never-checked key in use) and the click
 * entry points for Remove, Show and Copy (their bodies load on a user action).
 */
import type { ProviderKeyRow, ProviderKeyWrite } from "../../shared/protocol";
import type { SaveOutcome, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { withKeyRow } from "./settings-forms/accounts";
import { route } from "./settings-kit/http";

export const keyFailure = (rt: AccountsRuntime, provider: string, msg: string): SaveOutcome => {
  rt.ui.keyError[1]((s) => ({ ...s, [provider]: sentence(msg) }));
  rt.ui.now[1](Date.now());
  return { status: "skipped", why: "clean" };
};

export async function keyTestRun(rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.keyError[1]((s) => ({ ...s, [provider]: null }));
  rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: "test" }));
  try {
    const res = await route<ProviderKeyRow>(tr, rt.keyUrl(provider, "/test"), { method: "POST" });
    if (res.ok && rt.live.keys.get()) rt.live.keys.set(withKeyRow(rt.live.keys.get(), res.body));
    rt.ui.now[1](Date.now());
    if (!res.ok) return keyFailure(rt, provider, res.message);
    return { status: "saved", notes: [] };
  } finally {
    rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: null }));
  }
}

const actions = () => import(/* user-action */ "./accounts-key-actions");
export const keyRemoveRun = async (rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome> => (await actions()).keyRemoveRun(rt, provider, tr);
export const keyShowRun = async (rt: AccountsRuntime, provider: string): Promise<void> => (await actions()).keyShowRun(rt, provider);
export const keyCopyRun = async (rt: AccountsRuntime, provider: string): Promise<void> => (await actions()).keyCopyRun(rt, provider);

export type { ProviderKeyWrite };
