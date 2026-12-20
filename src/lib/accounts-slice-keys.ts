/**
 * Settings → Accounts' key-row slice: the Test action (runs on open for a never-checked key in use) and the click
 * entry points for Remove, Show and Copy (their bodies load on a user action).
 */
import type { ProviderKeyRow, ProviderKeyWrite } from "../../shared/protocol";
import { ACCOUNTS } from "../../shared/settings/accounts";
import type { ActionBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { makeAction } from "./accounts-action";
import { sentence } from "./accounts-text";
import { removeConfirmText } from "./provider-keys";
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

/** Key-row action bindings, one set per provider (the confirm question names the provider's row and the mesh sharing). */
export function keyActionFor(rt: AccountsRuntime, provider: string): { remove: ActionBinding; test: ActionBinding } {
  let set = rt.keyActions.get(provider);
  if (!set) {
    const row = (): ProviderKeyRow | undefined => rt.live.keys.get()?.rows.find((r) => r.provider === provider);
    const keyBusyNow = (): boolean => !!rt.ui.keyBusy[0]()[provider];
    const remove = makeAction(ACCOUNTS["accounts.remove-key"], async (tr) => keyRemoveRun(rt, provider, tr), rt.t, rt.cells, {
      question: () => {
        const r = row();
        const info = rt.live.keys.get();
        return removeConfirmText(r ?? { provider, name: provider, envSet: false }, info?.meshSharesLogins === true);
      },
      disabled: () => (keyBusyNow() ? "One action is running." : null),
    });
    const test = makeAction(
      ACCOUNTS["accounts.test-key"],
      async (tr) => keyTestRun(rt, provider, tr),
      rt.t,
      rt.cells,
      {
        disabled: () => {
          if (row()?.command) return "A command key isn't checked.";
          return keyBusyNow() ? "One action is running." : null;
        },
        // Remove Key's inline question replaces the row's other actions until it is answered or cancelled.
        hidden: () => (rt.keyActions.get(provider)?.remove.asking() ?? null) !== null,
      },
    );
    set = { remove, test };
    rt.keyActions.set(provider, set);
  }
  return set;
}

/** A key in use that was never checked is checked once when its row opens (old KeyRow onMount, ACC-073). */
export function maybeFirstOpenKey(rt: AccountsRuntime, provider: string): void {
  const part = rt.open();
  if (!part) return;
  const row = rt.live.keys.get()?.rows.find((r) => r.provider === provider);
  if (!row) return;
  const key = `${part}:${provider}`;
  if (rt.flags.firstChecked.has(key)) return;
  rt.flags.firstChecked.add(key);
  if (!(row.checkable && row.source !== "none" && !row.lastCheck && !row.command)) return;
  void keyActionFor(rt, provider).test.press(async () => false);
}

const actions = () => import(/* user-action */ "./accounts-key-actions");
export const keyRemoveRun = async (rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome> => (await actions()).keyRemoveRun(rt, provider, tr);
export const keyShowRun = async (rt: AccountsRuntime, provider: string): Promise<void> => (await actions()).keyShowRun(rt, provider);
export const keyCopyRun = async (rt: AccountsRuntime, provider: string): Promise<void> => (await actions()).keyCopyRun(rt, provider);

export type { ProviderKeyWrite };
