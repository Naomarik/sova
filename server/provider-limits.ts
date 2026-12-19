import { agentRoot } from "./state-root";
// The provider-limits extension's own file and gate (node builtins only): the shape, the strict
// parse, the atomic write, the defaults a missing file stands for, and the queue files. See agents/extensions/provider-limits/overview.md.
import {
  DEFAULT_PROVIDER_LIMITS,
  MAX_LIMIT,
  MIN_LIMIT,
  parseProviderLimits,
  providerLimitsInForce,
  providerLimitsPath,
  readProviderLimits,
  queueSnapshot,
  readLowered,
  waitingBySession,
  writeProviderLimits,
} from "../pi-config/extensions/provider-limits/gate.ts";
import { providerWord } from "../shared/fireworks";
import { LIMIT_RULE, type ProviderLimitsInfo, type ProviderWaiting } from "../shared/provider-limits";
import { problemOf } from "../shared/form-rules";

// Settings → Models' "At once" field (§app.provider-limits/setting) and the web's waiting state
// (§app.provider-limits/waiting-shown). The file (~/.pi/agent/provider-limits.json) is read by every
// process's gate at each request, so a save applies to the next request anywhere on the device.

export function providerLimitsInfo(agentDir = agentRoot(), now = Date.now()): ProviderLimitsInfo {
  // One read of the file: the read point's answer carries both the limits in force and, for a malformed file, its why.
  const point = providerLimitsInForce(agentDir)["models.request-limits"];
  const limits = { ...point.value };
  const malformed = point.why === "default" && point.from !== undefined;
  const lowered: ProviderLimitsInfo["lowered"] = {};
  for (const [provider, limit] of Object.entries(limits)) {
    const l = readLowered(agentDir, provider, now);
    if (l && l.limit < limit) lowered[provider] = { limit: l.limit, until: l.until };
  }
  return {
    limits,
    defaults: { ...DEFAULT_PROVIDER_LIMITS },
    stored: point.why === "stored" || malformed,
    ...(malformed ? { error: point.from } : {}),
    lowered,
    min: MIN_LIMIT,
    max: MAX_LIMIT,
    file: providerLimitsPath(agentDir),
  };
}

export type ProviderLimitsSaveOutcome = { status: 200; body: ProviderLimitsInfo } | { status: 400 | 409; body: { error: string } };

/** Replace the whole file (PUT `{limits}`). A stored file that can't be read is never overwritten (409). */
export function saveProviderLimits(body: unknown, agentDir = agentRoot()): ProviderLimitsSaveOutcome {
  const stored = readProviderLimits(agentDir);
  if (stored.state === "malformed")
    return { status: 409, body: { error: `${stored.file} can't be read (${stored.errors.join("; ")}), so it wasn't overwritten; fix or delete it first` } };
  const limits = body && typeof body === "object" && !Array.isArray(body) ? (body as { limits?: unknown }).limits : undefined;
  // Each limit in the form's own words (shared/provider-limits.ts), before the file's parse.
  const bad = Object.entries(limits && typeof limits === "object" ? limits : {}).map(([p, v]) => problemOf(LIMIT_RULE, typeof v === "number" ? v : null, `${providerWord(p)}'s At once`)).find((m) => m);
  if (bad) return { status: 400, body: { error: bad } };
  const parsed = parseProviderLimits({ version: 1, limits });
  if (!parsed.ok) return { status: 400, body: { error: parsed.errors.join("; ") } };
  try {
    writeProviderLimits(agentDir, parsed.value);
  } catch (err) {
    return { status: 400, body: { error: err instanceof Error ? err.message : String(err) } };
  }
  return { status: 200, body: providerLimitsInfo(agentDir) };
}

let cache: { at: number; dir: string; value: ProviderWaiting } | null = null;
const CACHE_MS = 750;

/** Who waits now, by session id, from the queue files (read-only; cached briefly, since every open tab polls it;
    `fresh` reads them whatever the cache holds). */
export function providerWaiting(agentDir = agentRoot(), now = Date.now(), fresh = false): ProviderWaiting {
  if (!fresh && cache && cache.dir === agentDir && Math.abs(now - cache.at) < CACHE_MS) return cache.value;
  const value: ProviderWaiting = { sessions: Object.fromEntries(waitingBySession(queueSnapshot(agentDir, now))) };
  cache = { at: now, dir: agentDir, value };
  return value;
}
