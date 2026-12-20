/**
 * Settings → Accounts' form write (loaded on a save, user action): each changed setting goes to its own route and its
 * answer updates the live state, so a save's requests are today's. A failure stops the rest and answers with what
 * already landed (`partial`).
 */
import type { ClaudeAccountsInfo, ClaudeLoginRow, ClaudePoolInfo, ProviderKeyRow, ProviderKeyWrite } from "../../shared/protocol";
import type { FormRead, SettingIdsOf, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import type { Cells } from "./settings-kit/cells";
import { same } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { isPart, keepHandedOver, storeTab, valuesNow, withKeyRow, type AccountsLive } from "./settings-forms/accounts";
import { noteLoaded } from "./accounts-loaded";
noteLoaded("accounts-write");

type Ids = SettingIdsOf<"accounts">;
type Failure = { outcome: "refused" | "failed"; message: string; status?: number; setting?: Ids; partial: boolean };

const failOf = (a: { outcome: "refused" | "failed"; message: string; status?: number }, setting?: Ids, partial = false): Failure => ({
  outcome: a.outcome,
  message: a.message,
  ...(a.status ? { status: a.status } : {}),
  ...(setting ? { setting } : {}),
  partial,
});

const KEYS = "/api/settings/accounts/keys";

export async function writeAccounts(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>, live: AccountsLive | null, _cells: Cells | null): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
  // A typed secret never rides another setting's save: only a key save of its own carries it.
  if ((Object.keys(next) as (keyof Values<Ids>)[]).some((id) => id !== "accounts.api-keys" && !same(next[id], was[id])))
    next = { ...next, "accounts.api-keys": was["accounts.api-keys"] };
  let landed = false;
  const refuse = (f: Failure): WriteAnswer<Ids> => ({ ok: false, ...f, partial: f.partial || landed });
  const answer = (): WriteAnswer<Ids> => ({ ok: true, read: { values: live ? valuesNow(live) : was } });

  // 1. This browser's part (no request).
  if (next["accounts.tab"] !== was["accounts.tab"]) {
    const tab = next["accounts.tab"];
    if (!isPart(tab)) return refuse({ outcome: "refused", message: "That provider isn't on this screen.", partial: false, setting: "accounts.tab" });
    storeTab(tab);
  }

  const setClaude = (v: ClaudeAccountsInfo): void => {
    live?.claude.set(keepHandedOver(v, live.claude.get()));
  };

  /** Old `run` read the whole accounts info again when a login action failed (one GET). */
  const rereadClaudeLogin = async (): Promise<void> => {
    if (!live) return;
    const acc = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts");
    if (acc.ok) setClaude(acc.body);
  };

  // 2. Claude logins (Use switch, Rename): PATCH /api/claude/accounts/:id.
  const beforeLogins = (was["accounts.claude-logins"] as ClaudeLoginRow[] | undefined) ?? [];
  const nextLogins = (next["accounts.claude-logins"] as ClaudeLoginRow[] | undefined) ?? [];
  for (const row of nextLogins) {
    const old = beforeLogins.find((l) => l.id === row.id);
    if (!old) continue;
    if (old.enabled !== row.enabled) {
      const res = await route<ClaudeAccountsInfo>(t, `/api/claude/accounts/${encodeURIComponent(row.id)}`, { method: "PATCH", body: { enabled: row.enabled } });
      if (!res.ok) {
        await rereadClaudeLogin();
        return refuse(failOf(res, "accounts.claude-logins", landed));
      }
      setClaude(res.body);
      landed = true;
    }
    if ((old.label ?? null) !== (row.label ?? null)) {
      const res = await route<ClaudeAccountsInfo>(t, `/api/claude/accounts/${encodeURIComponent(row.id)}`, { method: "PATCH", body: { label: row.label || null } });
      if (!res.ok) {
        await rereadClaudeLogin();
        return refuse(failOf(res, "accounts.claude-logins", landed));
      }
      setClaude(res.body);
      landed = true;
    }
  }

  // 3. This device's login order: PUT /api/claude/accounts/order (the own login stays last, as old LocalLogins saved it).
  const beforeOrder = ((was["accounts.claude-order"] as { order?: string[] } | undefined)?.order ?? []).filter((id) => id !== "default");
  const nextOrder = ((next["accounts.claude-order"] as { order?: string[] } | undefined)?.order ?? []).filter((id) => id !== "default");
  if (!same(beforeOrder, nextOrder)) {
    const res = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts/order", { method: "PUT", body: { order: [...nextOrder, "default"] } });
    if (!res.ok) {
      await rereadClaudeLogin();
      return refuse(failOf(res, "accounts.claude-order", landed));
    }
    setClaude(res.body);
    landed = true;
  }

  // 4. The pool: keeper, lending order and each pooled login's pin/name/Use. A pool action answers only the pool;
  // old `act` read the whole accounts info again after it (one GET), so the tab's lists and logins stay in step.
  const rereadClaude = async (): Promise<void> => {
    if (!live) return;
    const acc = await route<ClaudeAccountsInfo>(t, "/api/claude/accounts");
    if (acc.ok) setClaude(acc.body);
  };
  if (next["accounts.pool-keeper"] !== was["accounts.pool-keeper"]) {
    const res = await route<ClaudePoolInfo>(t, "/api/claude/pool/keeper", { method: "PUT", body: { device: next["accounts.pool-keeper"] ?? "" } });
    await rereadClaude();
    if (!res.ok) return refuse(failOf(res, "accounts.pool-keeper", landed));
    landed = true;
  }
  if (!same(next["accounts.pool-order"], was["accounts.pool-order"])) {
    const res = await route<ClaudePoolInfo>(t, "/api/claude/pool/order", { method: "PUT", body: { order: next["accounts.pool-order"] } });
    await rereadClaude();
    if (!res.ok) return refuse(failOf(res, "accounts.pool-order", landed));
    landed = true;
  }
  const beforePoolLogins = (was["accounts.pool-logins"] as Record<string, { enabled?: boolean; label?: string | null; pin?: string | null }> | undefined) ?? {};
  const nextPoolLogins = (next["accounts.pool-logins"] as Record<string, { enabled?: boolean; label?: string | null; pin?: string | null }> | undefined) ?? {};
  for (const [id, row] of Object.entries(nextPoolLogins)) {
    const old = beforePoolLogins[id];
    if (!old) continue;
    if ((old.pin ?? null) !== (row.pin ?? null)) {
      const res = await route<ClaudePoolInfo>(t, `/api/claude/pool/${encodeURIComponent(id)}`, { method: "PATCH", body: { pin: row.pin ?? null } });
      await rereadClaude();
      if (!res.ok) return refuse(failOf(res, "accounts.pool-logins", landed));
      landed = true;
    }
    if (old.enabled !== row.enabled || (old.label ?? null) !== (row.label ?? null)) {
      const patch: { enabled?: boolean; label?: string | null } = {};
      if (old.enabled !== row.enabled) patch.enabled = row.enabled;
      if ((old.label ?? null) !== (row.label ?? null)) patch.label = row.label || null;
      const res = await route<ClaudeAccountsInfo>(t, `/api/claude/accounts/${encodeURIComponent(id)}`, { method: "PATCH", body: patch });
      if (!res.ok) return refuse(failOf(res, "accounts.pool-logins", landed));
      setClaude(res.body);
      landed = true;
    }
  }

  // 5. API keys: a key pasted into its part is saved (checked first) to PUT /api/settings/accounts/keys/:provider.
  // A refusal keeps the paste in the box (the kit's failed box keeps its text) and says why through keySaveFailed.
  const nextKeys = (next["accounts.api-keys"] as Record<string, unknown> | undefined) ?? {};
  for (const [provider, value] of Object.entries(nextKeys)) {
    if (typeof value !== "string" || value.trim() === "") continue;
    const res = await route<ProviderKeyWrite>(t, `${KEYS}/${encodeURIComponent(provider)}`, { method: "PUT", body: { key: value } });
    if (!res.ok) {
      live?.keySaveFailed?.(provider, "failed", res.message);
      return refuse(failOf(res, "accounts.api-keys", landed));
    }
    if (live && res.body.row) live.keys.set(withKeyRow(live.keys.get(), res.body.row));
    if (!res.body.saved) {
      const why = res.body.refused ?? "The provider refused this key.";
      live?.keySaveFailed?.(provider, "refused", why);
      return refuse({ outcome: "refused", message: why, partial: landed, setting: "accounts.api-keys" });
    }
    live?.keySaved?.(provider, res.body.row);
    landed = true;
  }

  // With no live form (the static ACCOUNTS_FORM), answer the values as written; a secret is never read back.
  if (!live) return { ok: true, read: { values: { ...was, ...next, "accounts.api-keys": was["accounts.api-keys"] } } };
  return answer();
}

export type { ProviderKeyRow };
