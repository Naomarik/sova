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
import type { ClaudeAccountsInfo, OpenAiAccountInfo, ProviderKeyRow, ProviderKeysInfo } from "../../../shared/protocol";
import type { AntigravityInfo } from "../../../shared/antigravity";
import type { FormBinding, FormRead, FormSpec, SettingIdsOf, Transport, Values } from "../../../shared/settings-kit";
import { ACCOUNTS } from "../../../shared/settings/accounts";
import type { Cell, Cells } from "../settings-kit/cells";
import { knowDeclarations } from "../settings-kit/declarations";
import { createForm, same } from "../settings-kit/form";
import { readRoute } from "../settings-kit/http";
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

export function storeTab(tab: string): void {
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
  /** Read Claude again without unmounting the list and the sign-in panel underneath it. */
  refreshClaude?: boolean;
  openai: Cell<OpenAiAccountInfo | null>;
  anti: Cell<AntigravityInfo | null>;
  /** The parts opened so far: a part's own endpoints are read when it first opens (the sign-in stays alive too). */
  opened: Cell<ReadonlySet<AccountPart>>;
  /** While one of the Claude logins' own actions runs, every login control on the tab is disabled (ACC-014). */
  busy: Cell<boolean>;
  /** The live factory's side effects after a read landed (adopt a running sign-in, read usage, schedule polls). */
  afterRead?: () => void | Promise<void>;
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
export const keepHandedOver = (next: ClaudeAccountsInfo, was: ClaudeAccountsInfo | null): ClaudeAccountsInfo =>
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
 * The form's read: fetch missing answers and any requested Claude refresh (all endpoints for the static spec), and
 * answer the values they hold. A failed fetch throws, so the kit's one failed-read banner names the screen's words.
 * R1: reads are coalesced per endpoint — a load while one is in flight joins that endpoint's pending read (or starts
 * at most one follow-up after it), so opening a fold while the screen is still reading never repeats keys, Claude or
 * Antigravity (master's usable-while-loading tabs read each once); a newly opened part adds only its own endpoint.
 */
type ReadEndpoint = "keys" | "claude" | "anti" | "openai";
const inFlightReads = new WeakMap<AccountsLive, Map<ReadEndpoint, Promise<void>>>();

export async function readAccounts(t: Transport, live: AccountsLive, force = false): Promise<FormRead<Ids>> {
  const opened = live.opened.get();
  const wantClaude = opened.has("claude") && (force || live.refreshClaude || live.claude.get() === null);
  const wantKeys = force || live.keys.get() === null;
  const wantAnti = force || live.anti.get() === null;
  const wantOpenai = opened.has("openai") && (force || live.openai.get() === null);
  let pending = inFlightReads.get(live);
  if (!pending) {
    pending = new Map();
    inFlightReads.set(live, pending);
  }
  const read = (endpoint: ReadEndpoint, run: () => Promise<void>): Promise<void> => {
    const running = pending!.get(endpoint);
    const start = (before?: Promise<void>): Promise<void> => {
      let tracked!: Promise<void>;
      const work = before ? before.then(run) : run();
      tracked = work.finally(() => {
        if (pending!.get(endpoint) === tracked) pending!.delete(endpoint);
      });
      pending!.set(endpoint, tracked);
      return tracked;
    };
    if (!running) return start();
    // Another load is already reading this endpoint: join it (a forced read queues one follow-up after it).
    if (!force) return running;
    return start(running.catch(() => undefined));
  };
  const jobs: Promise<void>[] = [];
  if (wantKeys) jobs.push(read("keys", () => readRoute<ProviderKeysInfo>(t, PATHS.keys).then((v) => live.keys.set(v))));
  if (wantClaude) jobs.push(read("claude", async () => {
    const next = await readRoute<ClaudeAccountsInfo>(t, PATHS.claude);
    live.refreshClaude = false;
    live.claude.set(keepHandedOver(next, live.claude.get()));
  }));
  if (wantAnti) jobs.push(read("anti", () => readRoute<AntigravityInfo>(t, PATHS.anti).then((v) => live.anti.set(v))));
  if (wantOpenai) jobs.push(read("openai", () => readRoute<OpenAiAccountInfo>(t, PATHS.openai).then((v) => live.openai.set(v))));
  if (jobs.length) await Promise.all(jobs);
  await live.afterRead?.();
  return { values: valuesNow(live) };
}

/** Why every field of the screen's form is off while one of the Claude logins' own actions runs (ACC-014). */
export const ACCOUNTS_BUSY_REASON = "One action is running.";

/**
 * The page's form: its read answers the live cells' values without a request while the kit makes its fresh read
 * before a save, and fetches only missing or stale answers for a load or a reload.
 */
export function makeAccountsForm(t: Transport, cells: Cells, live: AccountsLive): FormBinding<Ids> {
  let self: FormBinding<Ids> | null = null;
  const spec: FormSpec<Ids> = {
    screen: "accounts",
    label: "Accounts",
    save: "immediate",
    settings: ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"],
    read: async (tr) => {
      if (self?.saving()) return { values: valuesNow(live) };
      return readAccounts(tr, live);
    },
    write: async (tr, next, fresh) => {
      const was = fresh.values;
      // This browser's part saves with no request and no slice load; anything else loads the write slice on the save.
      const changedOther = (Object.keys(next) as (keyof Values<Ids>)[]).some((id) => id !== "accounts.tab" && !same(next[id], was[id]));
      if (!changedOther) {
        if (next["accounts.tab"] !== was["accounts.tab"]) {
          const tab = next["accounts.tab"];
          if (!isPart(tab)) return { ok: false, outcome: "refused", message: "That provider isn't on this screen.", partial: false, setting: "accounts.tab" };
          storeTab(tab);
        }
        return { ok: true, read: { values: valuesNow(live) } };
      }
      return (await import(/* user-action */ "../accounts-write")).writeAccounts(tr, next, fresh, live, cells);
    },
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

export { FORMS, ACCOUNTS_FORM } from "../accounts-form-spec";
