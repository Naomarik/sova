// The usage ledger's wire contract (§app.insights/usage-ledger, §app.insights/cost-history): what
// the browser asks the server, which relays the usage helper's answer unparsed. Types and constants
// only. Every figure here comes from the ledger's records priced by the one priceUsage(…, at); no
// surface computes spend another way. Main listener only: never the share listener, the owner
// page's projection or the overseer's tools (§app.project-costs/privacy).
//
// Routes (all GET unless said; tz = the browser's IANA zone, Intl…resolvedOptions().timeZone,
// which decides local days; an unknown or missing zone reads as UTC):
//   GET  /api/usage/costs?range=7d|30d|all[&provider=<p>]…[&model=<p>/<m>]…&tz=<zone>  -> UsageCosts
//   GET  /api/usage/performance?<same as costs>                                         -> UsagePerformance (./perf.ts)
//   GET  /api/usage/today?tz=<zone>                                                     -> UsageToday
//   GET  /api/usage/session?sid=<session id>                                            -> UsageSessionSpend
//   POST /api/usage/sessions  body UsageSessionsRequest                                 -> UsageSessionsTotals
//   GET  /api/usage/prices                                                              -> PricesInfo
//   POST /api/usage/prices/refresh  (pulls models.dev now; answers when the pull settles) -> PricesInfo
//   GET  /api/projects/:pid/costs  -> ProjectCost (shared/costs.ts), GET /api/orgs/:id/costs -> OrgCosts:
//        same paths and shapes as before, now answered by the helper from the ledger.
// The helper not running (starting, crashed): 503 `{error: "usage-unavailable"}`; a bad parameter:
// 400 `{error}`. The browser shows its own error state; it never falls back to another count.

import type { CostTokens } from "../costs";

export type { CostTokens };

/** The Costs tab's range: the last 7 or 30 local days (today included), or everything recorded. */
export type UsageRange = "7d" | "30d" | "all";
export const USAGE_RANGES: readonly UsageRange[] = ["7d", "30d", "all"];

/** The ledger's kinds (usage-record.ts UsageKind), in the order tables list them. */
export type UsageKind = "main" | "overseer" | "worker" | "oneshot";
export const USAGE_KIND_ORDER: readonly UsageKind[] = ["main", "overseer", "worker", "oneshot"];

/**
 * A sum of calls at API prices. `usd` adds priced and free calls (free ones add 0); unpriced
 * tokens are in `tokens` and `unpricedTokens` but add no dollars. `usdBy` splits `usd` by token
 * kind (`cacheWrite` includes `cacheWrite1h`'s).
 */
export interface UsageSpend {
  usd: number;
  tokens: CostTokens;
  usdBy: CostTokens;
  /** Records (model calls) summed. */
  calls: number;
  /** Tokens of calls with no price (all kinds). */
  unpricedTokens: number;
}

/** How a model is priced: the price key and name when priced or free; why, when free or unpriced. */
export interface UsagePricing {
  status: "priced" | "free" | "unpriced" | "mixed";
  /** models.dev key (`anthropic/claude-opus-5-5`) of the newest priced call. */
  priceKey?: string;
  /** models.dev's name, when it has one; a Fireworks version's by shared/fireworks.ts. */
  name?: string;
  /** Why free (`local`, `synthetic`) or unpriced (a sentence). */
  why?: string;
}

/** One provider's row. */
export interface UsageProviderRow extends UsageSpend {
  provider: string;
}

/** One model's row: the recorded `provider/model` (what the filter names), however it was priced. */
export interface UsageModelRow extends UsageSpend, UsagePricing, UsageModelIdentity {
  provider: string;
  model: string;
}

/** How a by-model row was grouped (§app.insights/usage-model-rows): `model` is the model that
    answered (a Claude catalog id); these say what was asked for. */
export interface UsageModelIdentity {
  /** The ids the calls asked for, when any differs from `model`. */
  requested?: string[];
  /** The calls asked for this other model and `model` answered (§app.claude-code-provider/model-identity). */
  asked?: string;
}

export interface UsageKindRow extends UsageSpend {
  kind: UsageKind;
}

/** A By project row's kind. */
export type UsageProjectKind = "project" | "folder" | "overseer" | "other";

/** One By project row: a registered project, a code checkout, the Overseer, or Other folders. */

export interface UsageProjectRow extends UsageSpend {
  /** `prj_…` for a project row, else null. */
  project: string | null;
  /** A checkout row's folder (the Overseer's: its folder), else null: what an older browser names a row by. */
  cwd: string | null;
  /** What the row groups (absent from an older server, whose rows are one per project or folder). */
  kind?: UsageProjectKind;
  /** The row's name: the project's, the checkout folder's, "Overseer", "Other folders". */
  name?: string;
  /** A project's root, a checkout's folder. */
  path?: string;
  /** How many distinct folders its calls ran in. */
  folders?: number;
  /** An archived project. */
  archived?: true;
}

/** One owning session's spend: the calls it owns (its turns, housekeeping and the side calls made for
    it). Its workers are their own rows, so no call is in two rows. */
export interface UsageSessionRow extends UsageSpend {
  /** The owner id as recorded (a pi session id, or a Claude Code worker's Claude session id). */
  sid: string;
  /** The kind of the session itself (`worker` for a worker; never `oneshot`). */
  kind: Exclude<UsageKind, "oneshot">;
  /** A worker's parent session, and its roster id: the browser opens the parent. */
  parent: string | null;
  worker?: string;
  /** The session's working directory and org project, when recorded. */
  cwd: string | null;
  project: string | null;
  /** Its newest call (ms). */
  lastAt: number;
  /** What re-sending its history to a new Claude process cost, and why; absent when none of its
      Claude launches recorded how it started (§app.insights/usage-resend). */
  resend?: UsageResend;
}

/**
 * A conversation's re-sends (§app.insights/usage-resend): the first call of each Claude Code launch
 * whose `how` is `folded` or `joined` (usage-record.ts RESEND_HOWS), counted at its input and
 * cache-write spend only (the reply's output is ordinary spend). Its own calls only, never its
 * workers' or side calls'.
 */
export interface UsageResend {
  /** Input + cache-write dollars of the re-sending calls (priced like every figure). */
  usd: number;
  /** Their input + cache-write tokens. */
  tokens: number;
  /** Launches that re-sent the history. */
  launches: number;
  /** Launches that picked up Claude's own saved copy instead (`how` `resumed`). */
  resumed: number;
  /** Every launch with `launch` recorded (fresh, resumed, re-sent, memory view). */
  recorded: number;
  /** One row per why × fallback of the re-sending launches, costliest first. */
  reasons: UsageResendReason[];
}

export interface UsageResendReason {
  /** Why the process started (usage-record.ts LAUNCH_WHYS: `reaped`, `process-start`, `system-prompt`, …). */
  why: string;
  /** Why a saved copy was not resumed (LAUNCH_FALLBACKS: `login-moved`, …), or null. */
  fallback: string | null;
  launches: number;
  usd: number;
  tokens: number;
}

/** One local day of the chart. */
export interface UsageDay {
  /** `yyyy-mm-dd` in the request's zone. */
  day: string;
  usd: number;
  tokens: number;
}

/** The price data's standing (§app.insights/cost-history's "Prices as of"). */
export interface PricesInfo {
  source: "models.dev";
  /** The last successful download (ISO), or null when the prices are the seed's, never refreshed here. */
  asOf: string | null;
  /** When a download last found a change (ISO), and what it was (models.dev keys). */
  changedAt: string | null;
  lastChange: { added: string[]; changed: string[] } | null;
  /** A pull is running now. */
  fetching: boolean;
  /** Pulling is on (`SOVA_PRICES_FETCH` not off). */
  enabled: boolean;
  /** The last failed download's message, until one succeeds. */
  error: string | null;
}

/** Which device the figures count: v1 always this one. */
export interface UsageDevice {
  /** `host.json` id, or null before Sova wrote one. */
  id: string | null;
  self: true;
}

/** GET /api/usage/costs: the Costs tab, every section under one range and one filter. */
export interface UsageCosts {
  device: UsageDevice;
  range: UsageRange;
  /** First and last local day covered (`yyyy-mm-dd`); `from` null when nothing is recorded yet. */
  from: string | null;
  to: string;
  /** ms: when the helper answered (its rollup is current to its last read of the files). */
  asOf: number;
  /** The filter as applied (unknown values are kept: they just match nothing). */
  providers: string[];
  models: string[];
  /** Every provider and model with records in the range, ignoring the filter: the filter's choices. */
  facets: { providers: string[]; models: { provider: string; model: string }[] };
  /** Total, and the stats: main = `main` + `overseer`, workers, one-shots. */
  total: UsageSpend;
  main: UsageSpend;
  workers: UsageSpend;
  oneshots: UsageSpend;
  /** Every local day of the range, oldest first, zero days included (`all`: from the first record). */
  daily: UsageDay[];
  byProvider: UsageProviderRow[];
  byModel: UsageModelRow[];
  byKind: UsageKindRow[];
  byProject: UsageProjectRow[];
  /** The 20 costliest owners by their own calls, most expensive first (a worker is its own row). */
  topSessions: UsageSessionRow[];
  prices: PricesInfo;
}

/** GET /api/usage/today: the Agents head's "$ today": this device's spend since local midnight. */
export interface UsageToday {
  device: UsageDevice;
  day: string;
  usd: number;
  tokens: number;
  calls: number;
  asOf: number;
}

/** Where a session's spend came from: its own conversation, side calls made for it, or its workers. */
export type UsageOrigin = "main" | "oneshot" | "worker";

/** One model × origin row of a session's spend. */
export interface UsageSessionModelRow extends UsageSpend, UsagePricing, UsageModelIdentity {
  origin: UsageOrigin;
  provider: string;
  model: string;
}

/** One worker (at any depth) under a session: its own calls (so the list sums to `workers`), and
    `withWorkers`, its own plus its workers' at any depth (what its row in the pane shows). */
export interface UsageWorkerRow extends UsageSpend {
  sid: string;
  parent: string;
  worker?: string;
  withWorkers: UsageSpend;
}

/**
 * GET /api/usage/session?sid=: one session's spend, for its Usage pane and the subagents pane's
 * token chip; a worker's sid gives the worker's own (and its workers'), for its transcript header.
 * Counts every call, on every branch, retries and housekeeping included; a fork counts only its
 * own calls.
 */
export interface UsageSessionSpend {
  sid: string;
  device: UsageDevice;
  asOf: number;
  /** own + oneshots + workers. */
  total: UsageSpend;
  own: UsageSpend;
  oneshots: UsageSpend;
  /** Every worker whose parent chain reaches this session, at any depth. */
  workers: UsageSpend;
  models: UsageSessionModelRow[];
  workerList: UsageWorkerRow[];
  /** The session's own conversation's re-sends (UsageResend), absent when none of its Claude launches
      recorded how it started. */
  resend?: UsageResend;
  /** The newest call (ms), or null when nothing is recorded for it. */
  lastAt: number | null;
  prices: Pick<PricesInfo, "asOf">;
}

/** POST /api/usage/sessions: totals for many sessions at once (the board's rows). At most 500 sids. */
export interface UsageSessionsRequest {
  sids: string[];
}
export const MAX_USAGE_SESSIONS = 500;
export interface UsageSessionsTotals {
  asOf: number;
  /** Per asked sid with any record: its total and its workers' part. Absent = nothing recorded. */
  sessions: Record<string, { total: UsageSpend; workers: UsageSpend }>;
}

/** GET /api/chats/:id/usage (§app.extensions/chat-usage): one top-level chat's usage and time, cut from this
    computer's own stores each time it is asked, never kept. One row per conversation: the chat, then each
    worker and team member. */
export interface ChatUsageRow {
  sid: string;
  /** `chat` for the chat itself, `member` for a team member, else the worker's kind (`worker`, `explain`, …). */
  role: string;
  /** A worker's id in its parent chat (`ag_NN`); a team member's role. Absent for the chat. */
  name?: string;
  /** The session it was started from. Absent for the chat. */
  parent?: string;
  /** Its own model calls, every model summed. */
  spend: UsageSpend;
  /** Its own model calls by model. */
  models: UsageModelRow[];
  /** Seconds its turns ran: measured replies and tool runs, overlaps counted once, worker waits left out. */
  agent: number;
  /** The chat itself only: your seconds at it, and the seconds it waited for you. */
  you?: number;
  waiting?: number;
  /** What it spent on other devices, come with the chat by Transport: counted in this chat's figures only,
      never in this device's own totals. Absent when nothing came. */
  elsewhere?: { devices: string[]; spend: UsageSpend; models: UsageModelRow[]; agent: number; you?: number };
}
export interface ChatUsage {
  chat: string;
  device: UsageDevice;
  asOf: number;
  rows: ChatUsageRow[];
  /** Everything, this device's and what came from elsewhere; `elsewhere` is the part spent on other devices. */
  total: { spend: UsageSpend; agent: number; you: number; waiting: number; elsewhere?: { devices: string[]; spend: UsageSpend; agent: number; you: number } };
}
/** What the server asks the usage helper (op `chat`): the conversations it knows and the chat's waiting. */
export interface ChatUsageAsk {
  sid: string;
  members: { sid: string; role: string; name?: string; parent?: string }[];
  waiting: number;
}
