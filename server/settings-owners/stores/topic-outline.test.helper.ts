// What the owner reads from the file is the chain it runs, each kept summarizer with its own timeoutMs and
// maxBudgetUsd (item 76): kept here under the key it lives at.
import { defaultConfig } from "../../../pi-config/extensions/topic-outline/config.ts";
import { readSummarizerSettings, viaFile } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

const withLimits = (choice: unknown, e: any): unknown => ({
  ...(choice as object),
  ...(typeof e?.timeoutMs === "number" && e.timeoutMs > 0 ? { timeoutMs: e.timeoutMs } : {}),
  ...(typeof e?.maxBudgetUsd === "number" && e.maxBudgetUsd > 0 ? { maxBudgetUsd: e.maxBudgetUsd } : {}),
});

/** The chain the owner reads: the extension's defaults (defaultConfig's own limits) or the kept entries with theirs. */
export function lineModelsOf(doc: unknown): unknown {
  const info = viaFile(readSummarizerSettings)(doc);
  if (info.usingDefaults) {
    const d = defaultConfig().summarizers;
    return { primary: withLimits(info.settings.primary, d[0]), fallback: info.settings.fallback ? withLimits(info.settings.fallback, d[1]) : null };
  }
  const raw = Array.isArray((doc as { summarizers?: unknown })?.summarizers) ? ((doc as { summarizers: any[] }).summarizers) : [];
  const kept = raw.filter((e) => e && typeof e === "object" && (e.backend === "claude-code" || e.backend === "pi") && typeof e.model === "string" && e.model).slice(0, 2);
  return { primary: withLimits(info.settings.primary, kept[0]), fallback: info.settings.fallback ? withLimits(info.settings.fallback, kept[1]) : null };
}

export const STORE_OWNER: StoreOwner = { read: (doc) => ({ summarizers: lineModelsOf(doc) }), base: {} };
