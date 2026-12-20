/** Settings → Accounts' Antigravity slice: the section's own read on open, the follow-up read while checking, and Check Again. */
import type { AntigravityInfo } from "../../shared/antigravity";
import { ACCOUNTS } from "../../shared/settings/accounts";
import type { ActionBinding, SaveOutcome, Transport } from "../../shared/settings-kit";
import { makeAction } from "./accounts-action";
import type { AccountsRuntime } from "./accounts-runtime";
import { sentence } from "./accounts-text";
import { checkButton } from "./antigravity-account";
import { route } from "./settings-kit/http";

const ANTI = "/api/settings/accounts/antigravity";

async function readAntiOnce(rt: AccountsRuntime): Promise<void> {
  const res = await route<AntigravityInfo>(rt.t, ANTI);
  if (res.ok) rt.live.anti.set(res.body);
  scheduleAnti(rt);
}

export function scheduleAnti(rt: AccountsRuntime): void {
  rt.clearTimer("anti");
  if (rt.open() !== "antigravity") return;
  const b = checkButton(rt.live.anti.get() ?? undefined, rt.ui.antiBusy[0]());
  if (b.rereadInMs === null) return;
  rt.arm("anti", rt.timing.antiRereadMs, () => void readAntiOnce(rt));
}

export function onOpen(rt: AccountsRuntime): void {
  if (rt.open() === "antigravity" && rt.live.opened.get().has("antigravity") && rt.live.anti.get()?.enabled && !rt.flags.antiSectionRead) {
    rt.flags.antiSectionRead = true;
    void readAntiOnce(rt);
  }
  scheduleAnti(rt);
}

const antiChecks = new WeakMap<AccountsRuntime, ActionBinding>();
export function antiCheck(rt: AccountsRuntime): ActionBinding {
  let b = antiChecks.get(rt);
  if (!b) {
    b = makeAction(ACCOUNTS["accounts.antigravity-check"], async (tr) => antiCheckRun(rt, tr), rt.t, rt.cells, { disabled: () => antiCheckDisabled(rt) });
    antiChecks.set(rt, b);
  }
  return b;
}

export function antiCheckDisabled(rt: AccountsRuntime): string | null {
  return rt.live.anti.get()?.checking === true || rt.ui.antiBusy[0]() ? "Checking…" : null;
}

export async function antiCheckRun(rt: AccountsRuntime, tr: Transport): Promise<SaveOutcome> {
  rt.ui.antiBusy[1](true);
  rt.ui.antiError[1](null);
  try {
    const res = await route<AntigravityInfo>(tr, `${ANTI}/check`, { method: "POST" });
    if (!res.ok) {
      rt.ui.antiError[1](sentence(res.message));
      scheduleAnti(rt);
      return { status: "skipped", why: "clean" };
    }
    rt.live.anti.set(res.body);
    void rt.reloadModels();
    scheduleAnti(rt);
    return { status: "saved", notes: [] };
  } finally {
    rt.ui.antiBusy[1](false);
    scheduleAnti(rt);
  }
}
