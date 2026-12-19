/** Settings → Accounts' key-row click bodies (user action): Remove, Show and Copy. */
import type { ProviderKeyWrite } from "../../shared/protocol";
import type { SaveOutcome, Transport } from "../../shared/settings-kit";
import type { AccountsRuntime } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { keyFailure } from "./accounts-slice-keys";
import { readAccountSetup } from "./account-setup";
import { withKeyRow } from "./settings-forms/accounts";
import { route } from "./settings-kit/http";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-key-actions");

export async function keyRemoveRun(rt: AccountsRuntime, provider: string, tr: Transport): Promise<SaveOutcome> {
  rt.ui.keyError[1]((s) => ({ ...s, [provider]: null }));
  rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: "remove" }));
  try {
    const res = await route<ProviderKeyWrite>(tr, rt.keyUrl(provider), { method: "DELETE" });
    const was = rt.live.keys.get();
    if (res.ok && was && res.body.row) rt.live.keys.set(withKeyRow(was, res.body.row));
    rt.ui.now[1](Date.now());
    if (!res.ok) return keyFailure(rt, provider, res.message);
    rt.ui.keyShown[1]((s) => ({ ...s, [provider]: null }));
    void rt.reloadModels();
    if (provider === "fireworks") rt.sliceNow("fireworks")?.keyChanged?.(rt);
    void readAccountSetup();
    return { status: "saved", notes: [] };
  } finally {
    rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: null }));
  }
}

export async function keyShowRun(rt: AccountsRuntime, provider: string): Promise<void> {
  rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: "show" }));
  rt.ui.keyError[1]((s) => ({ ...s, [provider]: null }));
  rt.ui.keyCopyFailed[1]((s) => ({ ...s, [provider]: null }));
  try {
    const res = await route<{ key: string }>(rt.t, rt.keyUrl(provider, "/reveal"), { method: "POST" });
    if (!res.ok) throw new Error(res.message);
    rt.ui.keyShown[1]((s) => ({ ...s, [provider]: res.body.key }));
    rt.arm(`reveal:${provider}`, rt.timing.revealMs, () => rt.ui.keyShown[1]((s) => ({ ...s, [provider]: null })));
  } catch (e) {
    rt.ui.keyError[1]((s) => ({ ...s, [provider]: sentence(e instanceof Error ? e.message : String(e)) }));
  } finally {
    rt.ui.keyBusy[1]((s) => ({ ...s, [provider]: null }));
    rt.ui.now[1](Date.now());
  }
}

export async function keyCopyRun(rt: AccountsRuntime, provider: string): Promise<void> {
  const key = rt.ui.keyShown[0]()[provider] ?? null;
  if (!key) return;
  try {
    await navigator.clipboard.writeText(key);
    rt.ui.keyCopyFailed[1]((s) => ({ ...s, [provider]: null }));
    rt.ui.keyCopied[1]((s) => ({ ...s, [provider]: true }));
    rt.arm(`copy:${provider}`, rt.timing.copyMs, () => rt.ui.keyCopied[1]((s) => ({ ...s, [provider]: false })));
  } catch {
    rt.ui.keyCopyFailed[1]((s) => ({ ...s, [provider]: "Couldn't copy the key. Select it in the field and copy it instead." }));
  }
}
