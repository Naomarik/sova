/**
 * Settings → Accounts' one immediate form (shared/settings-kit/field.ts `FormSpec`): every change on the screen saves
 * or acts at once (ACC-008), so there is no footer form and no staged draft. The settings:
 * - `accounts.tab` (This browser, `browser-accounts-tab`): which provider part opens by default, stored in this
 *   browser's localStorage under the store's own key; a link's part wins over it (ACC-002).
 * - `accounts.claude-logins` and `accounts.claude-order` (This computer, `claude-accounts`): this device's logins, each
 *   one's Use switch and name, and its order — saved through the server's own routes (/api/claude/accounts…), which
 *   answer the whole list again (the owner reads the registry through `claudeAccountsInForce`).
 * - `accounts.pool-keeper`, `accounts.pool-order` and `accounts.pool-logins` (This host, `claude-pool`): the mesh
 *   pool's keeper, lending order and each pooled login's pin/name/Use — saved through /api/claude/pool… routes (the
 *   owner reads the pool through `claudePoolInForce`).
 * - `accounts.api-keys` (This computer, `auth`, secret): the provider API keys. A key is never read back: the form's
 *   read holds `{}` for it (the kit refuses a read that hands a secret a stored value) and the rows' status comes
 *   from GET /api/settings/accounts/keys through the screen's live state. Typing a key into its part and saving sends
 *   PUT /api/settings/accounts/keys/:provider { key }; a refused key answers refused with the provider's reason.
 *
 * The read fetches each part's endpoints once when its part is first opened and keeps them in the screen's live cells;
 * the kit's fresh read before a save is answered from those cells (no request), so a save is exactly the one write
 * old AccountsSettings / ProviderKeys sent. A failed read throws, so the kit draws its one failed-read banner.
 */
import type { ClaudeAccountsInfo, ClaudeLoginRow, ClaudePoolInfo, OpenAiAccountInfo, ProviderKeyRow, ProviderKeysInfo, ProviderKeyWrite } from "../../../shared/protocol";
import type { AntigravityInfo } from "../../../shared/antigravity";
import type { FormBinding, FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { ACCOUNTS } from "../../../shared/settings/accounts";
import type { Cell, Cells } from "../settings-kit/cells";
import { knowDeclarations } from "../settings-kit/declarations";
import { createForm, same } from "../settings-kit/form";
import { readRoute, route } from "../settings-kit/http";
import { accountsTabInForce } from "../provider-keys";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(ACCOUNTS);

type Ids = SettingIdsOf<"accounts">;

/** The eight provider parts, in today's order (src/lib/provider-keys.ts ACCOUNT_TAB_LABELS). */
export type AccountPart = "claude" | "openai" | "antigravity" | "ollama-cloud" | "deepseek" | "zai" | "fireworks" | "other";
export const ACCOUNT_PARTS: readonly AccountPart[] = ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"];

/** Where the provider tab last open is kept, in this browser (src/lib/provider-keys.ts ACCOUNT_TAB_STORAGE). */
export const ACCOUNT_TAB_KEY = "sova.settings.accountsTab";

/** What this browser remembers as the open part, or null: the browser store's one read point (provider-keys.ts). */
export function storedTab(): string | null {
  return accountsTabInForce()["accounts.tab"].stored ?? null;
}

function storeTab(tab: string): void {
  try {
    localStorage.setItem(ACCOUNT_TAB_KEY, tab);
  } catch {
    /* private mode: Claude next time */
  }
}

export const isPart = (v: unknown): v is AccountPart => typeof v === "string" && (ACCOUNT_PARTS as readonly string[]).includes(v);

/** The live state a screen and its form share: each part's last read, reactive through the kit's cells. */
export interface AccountsLive {
  keys: Cell<ProviderKeysInfo | null>;
  claude: Cell<ClaudeAccountsInfo | null>;
  openai: Cell<OpenAiAccountInfo | null>;
  anti: Cell<AntigravityInfo | null>;
  /** The parts opened so far: a part's own endpoints are read when it first opens (the sign-in stays alive too). */
  opened: Cell<ReadonlySet<AccountPart>>;
  /** While one of the Claude logins' own actions runs, every login control on the tab is disabled (ACC-014). */
  busy: Cell<boolean>;
  /** The live factory's side effects after a read landed (adopt a running sign-in, read usage, schedule polls). */
  afterRead?: () => void;
  /** A key save landed: the factory updates its key row's temporary state and reads models/setup again. */
  keySaved?: (provider: string, row: ProviderKeyRow | undefined) => void;
  /** A key save was refused or failed: the factory says why on the row (the refused line or the error line). */
  keySaveFailed?: (provider: string, kind: "refused" | "failed", message: string) => void;
}

export function createAccountsLive(cells: Cells): AccountsLive {
  return {
    keys: cells.cell<ProviderKeysInfo | null>(null),
    claude: cells.cell<ClaudeAccountsInfo | null>(null),
    openai: cells.cell<OpenAiAccountInfo | null>(null),
    anti: cells.cell<AntigravityInfo | null>(null),
    opened: cells.cell<ReadonlySet<AccountPart>>(new Set()),
    busy: cells.cell<boolean>(false),
  };
}

const PATHS = {
  keys: "/api/settings/accounts/keys",
  claude: "/api/claude/accounts",
  openai: "/api/settings/accounts/openai",
  anti: "/api/settings/accounts/antigravity",
} as const;

/** A Claude change's answer keeps the moved logins it doesn't carry (old AccountsSettings `changed`). */
const keepHandedOver = (next: ClaudeAccountsInfo, was: ClaudeAccountsInfo | null): ClaudeAccountsInfo =>
  was?.handedOver && !next.handedOver ? { ...next, handedOver: was.handedOver } : next;

/** The values as the live state holds them (stored, else the declarations' defaults). */
export function valuesNow(live: AccountsLive): Values<Ids> {
  const claude = live.claude.get();
  const pool = claude?.pool;
  const tab = storedTab();
  return {
    "accounts.tab": isPart(tab) ? tab : "claude",
    "accounts.claude-logins": claude?.logins ?? [],
    "accounts.claude-order": { order: (claude?.logins ?? []).map((l) => l.id) },
    "accounts.pool-keeper": pool?.keeper.id ?? null,
    "accounts.pool-order": (pool?.logins ?? []).map((l) => l.id),
    "accounts.pool-logins": Object.fromEntries((pool?.logins ?? []).map((l) => [l.id, { enabled: l.enabled, label: l.label ?? null, pin: l.pin }])),
    "accounts.api-keys": {},
  };
}

/** The provider keys info after a row's write, as old ProviderKeys `onRow` merged it. */
export function withKeyRow(info: ProviderKeysInfo | null, row: ProviderKeyRow): ProviderKeysInfo | null {
  if (!info) return null;
  const rows = info.rows.some((r) => r.provider === row.provider) ? info.rows.map((r) => (r.provider === row.provider ? row : r)) : [...info.rows, row];
  return { ...info, rows };
}

/**
 * The form's read: fetch each part's endpoints that have no answer yet (or all of them for the static spec), and
 * answer the values they hold. A failed fetch throws, so the kit's one failed-read banner names the screen's words.
 */
export async function readAccounts(t: Transport, live: AccountsLive, force = false): Promise<FormRead<Ids>> {
  const opened = live.opened.get();
  const wantClaude = opened.has("claude") && (force || live.claude.get() === null);
  const wantKeys = force || live.keys.get() === null;
  const wantAnti = force || live.anti.get() === null;
  const wantOpenai = opened.has("openai") && (force || live.openai.get() === null);
  const jobs: Promise<void>[] = [];
  if (wantKeys) jobs.push(readRoute<ProviderKeysInfo>(t, PATHS.keys).then((v) => live.keys.set(v)));
  if (wantClaude) jobs.push(readRoute<ClaudeAccountsInfo>(t, PATHS.claude).then((v) => live.claude.set(keepHandedOver(v, live.claude.get()))));
  if (wantAnti) jobs.push(readRoute<AntigravityInfo>(t, PATHS.anti).then((v) => live.anti.set(v)));
  if (wantOpenai) jobs.push(readRoute<OpenAiAccountInfo>(t, PATHS.openai).then((v) => live.openai.set(v)));
  if (jobs.length) await Promise.all(jobs);
  live.afterRead?.();
  return { values: valuesNow(live) };
}

/** The static form spec's read: a fresh live state every time (the page and the proof make their own with makeAccountsForm). */
export const ACCOUNTS_FORM: FormSpec<Ids> & { readonly screen: "accounts" } = {
  screen: "accounts",
  label: "Accounts",
  save: "immediate",
  settings: [
    "accounts.tab",
    "accounts.claude-logins",
    "accounts.claude-order",
    "accounts.pool-keeper",
    "accounts.pool-order",
    "accounts.pool-logins",
    "accounts.api-keys",
  ],
  read: async (t) => {
    const { plainCells } = await import("../settings-kit/cells");
    return readAccounts(t, createAccountsLive(plainCells), true);
  },
  write: (t, next, fresh) => writeAccounts(t, next, fresh, null, null),
};

type Failure = { outcome: "refused" | "failed"; message: string; status?: number; setting?: Ids; partial: boolean };

const failOf = (a: { outcome: "refused" | "failed"; message: string; status?: number }, setting?: Ids, partial = false): Failure => ({
  outcome: a.outcome,
  message: a.message,
  ...(a.status ? { status: a.status } : {}),
  ...(setting ? { setting } : {}),
  partial,
});

/**
 * The form's write: each changed setting goes to its own route; each answer updates the live state (never a re-read
 * of the whole list for a change the answer already carries), so a save's requests are today's. A failure stops the
 * rest and answers the failure with what already landed (`partial`).
 */
export async function writeAccounts(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>, live: AccountsLive | null, cells: Cells | null): Promise<WriteAnswer<Ids>> {
  const was = fresh.values;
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
    const res = await route<ProviderKeyWrite>(t, `${PATHS.keys}/${encodeURIComponent(provider)}`, { method: "PUT", body: { key: value } });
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

  if (!live) return { ok: true, read: { values: was } };
  return answer();
}

/** Why every field of the screen's form is off while one of the Claude logins' own actions runs (ACC-014). */
export const ACCOUNTS_BUSY_REASON = "One action is running.";

/** Settings → Accounts' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"accounts">[] = [ACCOUNTS_FORM];

/**
 * The page's form: its read answers the live cells' values without a request while the kit makes its fresh read
 * before a save, and fetches only the endpoints with no answer yet for a load or a reload.
 */
export function makeAccountsForm(t: Transport, cells: Cells, live: AccountsLive): FormBinding<Ids> {
  let self: FormBinding<Ids> | null = null;
  const spec: FormSpec<Ids> = {
    ...ACCOUNTS_FORM,
    read: async (tr) => {
      if (self?.saving()) return { values: valuesNow(live) };
      return readAccounts(tr, live);
    },
    write: (tr, next, fresh) => writeAccounts(tr, next, fresh, live, cells),
  };
  self = createForm(spec, t, cells, { locked: () => (live.busy.get() ? ACCOUNTS_BUSY_REASON : null) });
  return self;
}

/** The failure words the screen's one banner says (shared by the component and the R1 check). */
export const ACCOUNTS_WORDS = {
  readFailed: "Couldn't load this computer's API keys.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the change.",
  saveUnchanged: "Your saved setting is unchanged.",
} as const;
