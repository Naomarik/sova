/** Settings → Accounts' Fireworks slice: the check line read on open, its poll while checking, and the re-read after a key save. */
import type { FireworksCheckStatus } from "../../shared/protocol";
import type { AccountsRuntime } from "./accounts-runtime";
import { awaitingFirstCheck, CHECK_START_MS } from "./fireworks-wait";
import { route } from "./settings-kit/http";

const PATH = "/api/settings/models/check/fireworks";

export const fwChecking = (rt: AccountsRuntime): boolean => {
  const f = rt.ui.fireworks[0]();
  const starting = awaitingFirstCheck(f.status) && Date.now() - f.due < CHECK_START_MS;
  return !!f.status?.checking || starting;
};

export async function readFireworks(rt: AccountsRuntime): Promise<void> {
  const res = await route<FireworksCheckStatus>(rt.t, PATH);
  if (!res.ok) {
    rt.ui.fireworks[1]((f) => ({ ...f, loadError: res.message }));
    return;
  }
  const prev = rt.ui.fireworks[0]().status;
  const next = res.body;
  const findings = (x: FireworksCheckStatus | undefined) => (x ? JSON.stringify([x.hasKey, x.checkedAt, x.models.map((m) => [m.ref, m.state])]) : "");
  const changed = findings(next) !== findings(prev);
  rt.ui.fireworks[1]((f) => ({ ...f, status: next, loadError: null, askError: null }));
  if (changed) void rt.reloadModels();
  rt.ui.now[1](Date.now());
}

export function scheduleFireworks(rt: AccountsRuntime): void {
  rt.clearTimer("fireworks");
  if (rt.open() !== "fireworks") return;
  if (!rt.live.keys.get()) return;
  rt.arm("fireworks", fwChecking(rt) ? rt.timing.fireworksPollMs : rt.timing.fireworksIdleMs, () => void readFireworks(rt).finally(() => scheduleFireworks(rt)));
}

export function keyChanged(rt: AccountsRuntime): void {
  rt.ui.fireworks[1]((f) => ({ ...f, due: Date.now(), askError: null }));
  void readFireworks(rt).finally(() => scheduleFireworks(rt));
}

export function onOpen(rt: AccountsRuntime): void {
  if (rt.open() === "fireworks" && rt.live.keys.get()?.rows.some((r) => r.provider === "fireworks") && !rt.flags.fireworksAsked) {
    rt.flags.fireworksAsked = true;
    void readFireworks(rt).finally(() => scheduleFireworks(rt));
  } else scheduleFireworks(rt);
}
