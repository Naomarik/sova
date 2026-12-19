import { dirname } from "node:path";
import { backgroundJobRefusal } from "../shared/antigravity";
import { agentRoot } from "./state-root";
import { canonicalClaudeId } from "../pi-config/extensions/claude-code/catalog.ts";
import {
  topicOutlinePath,
  defaultLineModels,
  lineModelsInForce,
  readOutlineSummarizers,
  saveSummarizerChain,
  summarizerChain,
  topicOutlinePath,
} from "../pi-config/extensions/topic-outline/config.ts";
import type { SummarizerBackend, SummarizerChoice, SummarizerSettings, SummarizerSettingsInfo } from "../shared/protocol";

/**
 * Settings → Summaries: which model writes the sidebar's summary line. The file is the
 * topic-outline extension's (`~/.pi/agent/topic-outline.json`), read by the TUI and every Sova
 * runtime once per session, at session_start — so a save reaches sessions started afterwards, and
 * the file's other keys (trigger, limits, claudeBin, share*, and each kept summarizer's timeoutMs
 * / maxBudgetUsd) belong to the user and are written back exactly as they were.
 *
 * The file, its parse and its read point are the extension's own
 * (pi-config/extensions/topic-outline/config.ts: lineModelsInForce answers summaries.line-models,
 * built on the extension's sanitizeSummarizers and defaults). This module is the Sova screen's
 * adapter over that owner: the row's GET and PUT, the summary line's chain entries for the merge
 * queue, and the strict body check of a PUT. No file is opened here.
 */
export const topicOutlineFile = () => topicOutlinePath(agentRoot());

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const BACKENDS: readonly SummarizerBackend[] = ["claude-code", "pi"];

/** The screen's GET shape from the read point's value: each model's backend and model only (its timeoutMs and maxBudgetUsd are the value's own members, not the model picker's fields). */
const choicesOf = (v: { primary: { backend: SummarizerChoice["backend"]; model: string }; fallback: { backend: SummarizerChoice["backend"]; model: string } | null }): SummarizerSettings => ({
  primary: { backend: v.primary.backend, model: v.primary.model },
  fallback: v.fallback ? { backend: v.fallback.backend, model: v.fallback.model } : null,
});

/** GET: what the extension would run, read through the owner's read point; a file it would ignore reads as the defaults, as it does there. */
export function readSummarizerSettings(file = topicOutlineFile()): SummarizerSettingsInfo {
  const dir = dirname(file);
  const point = lineModelsInForce(dir)["summaries.line-models"];
  const outline = readOutlineSummarizers(dir);
  const info: SummarizerSettingsInfo = {
    settings: choicesOf(point.value),
    defaults: choicesOf(defaultLineModels()),
    usingDefaults: point.why === "default",
    beyond: Math.max(0, outline.chain.length - 2),
    file,
  };
  if (outline.state === "unreadable") info.unreadable = outline.reason;
  return info;
}

/**
 * The chain as it runs (primary, then fallback), each with the per-entry timeoutMs / maxBudgetUsd the file keeps for
 * it: the merge queue's branch summaries (server/merge-queue/branch-summaries.ts) ask the same models.
 */
export function summarizerChainEntries(file = topicOutlineFile()): { choice: SummarizerChoice; timeoutMs?: number; maxBudgetUsd?: number }[] {
  return summarizerChain(dirname(file))
    .slice(0, 2)
    .map((e) => ({
      choice: { backend: e.backend, model: e.model },
      ...(e.timeoutMs !== undefined ? { timeoutMs: e.timeoutMs } : {}),
      ...(e.maxBudgetUsd !== undefined ? { maxBudgetUsd: e.maxBudgetUsd } : {}),
    }));
}

/**
 * The PUT body, strictly: `{ primary: {backend, model}, fallback: {backend, model} | null }` and
 * nothing else. Model shapes are the ones each backend can run: a pi ref is "provider/model"
 * (the extension's pi summarizer refuses anything else), a Claude Code model is a bare alias or id
 * handed to `claude --model`, so no "/", no leading "-". Whether the model is offered is not
 * checked here: the screen shows that, and the chain skips a model that can't run.
 */
export function parseSummarizerSettings(raw: unknown): SummarizerSettings | { error: string } {
  const shape = "Expected { primary: { backend, model }, fallback: { backend, model } | null }";
  if (!isRecord(raw)) return { error: shape };
  const extra = Object.keys(raw).filter((k) => k !== "primary" && k !== "fallback");
  if (extra.length) return { error: `Unknown field ${extra.map((k) => JSON.stringify(k)).join(", ")}. ${shape}` };
  const primary = parseChoice(raw.primary, "primary");
  if ("error" in primary) return primary;
  const primaryRefused = backgroundJobRefusal(primary, "Primary");
  if (primaryRefused) return { error: primaryRefused };
  if (!("fallback" in raw)) return { error: `fallback is required (null for none). ${shape}` };
  if (raw.fallback === null) return { primary, fallback: null };
  const fallback = parseChoice(raw.fallback, "fallback");
  if ("error" in fallback) return fallback;
  const fallbackRefused = backgroundJobRefusal(fallback, "Fallback");
  if (fallbackRefused) return { error: fallbackRefused };
  if (fallback.backend === primary.backend && fallback.model === primary.model)
    return { error: "The fallback is the same as the primary. Choose another model, or no fallback." };
  return { primary, fallback };
}

function parseChoice(raw: unknown, slot: string): SummarizerChoice | { error: string } {
  if (!isRecord(raw)) return { error: `${slot} must be { backend, model }` };
  const extra = Object.keys(raw).filter((k) => k !== "backend" && k !== "model");
  if (extra.length) return { error: `${slot} has unknown field ${extra.map((k) => JSON.stringify(k)).join(", ")}; only backend and model can be set here` };
  const { backend, model } = raw;
  if (!BACKENDS.includes(backend as SummarizerBackend)) return { error: `${slot}.backend must be "claude-code" or "pi"` };
  if (typeof model !== "string" || model === "") return { error: `${slot}.model must be a non-empty string` };
  if (model.length > 200 || /[\s\u0000-\u001f\u007f]/.test(model)) return { error: `${slot}.model can't contain whitespace or control characters` };
  if (backend === "pi") {
    const slash = model.indexOf("/");
    if (slash <= 0 || slash === model.length - 1) return { error: `${slot}.model must be a pi "provider/model" ref` };
  } else if (model.includes("/") || model.startsWith("-")) {
    return { error: `${slot}.model must be a Claude Code model alias or id (no "/", no leading "-")` };
  }
  // An old Claude id reads as its catalog model, and a save writes that (§app.claude-code-provider/legacy-ids).
  return { backend: backend as SummarizerBackend, model: backend === "claude-code" ? canonicalClaudeId(model) : model };
}

/**
 * PUT: replace the chain with primary (+ fallback) and nothing else of the file, through the owner's writer (which
 * re-reads first and preserves other keys and kept entries' fields); an unreadable file is refused with 409, never
 * overwritten.
 */
export function writeSummarizerSettings(raw: unknown, file = topicOutlineFile()): SummarizerSettingsInfo | { error: string; status: 400 | 409 } {
  const parsed = parseSummarizerSettings(raw);
  if ("error" in parsed) return { error: parsed.error, status: 400 };
  const refused = saveSummarizerChain(parsed, dirname(file));
  if (refused !== null) return { error: `${refused}. Fix or remove it, then save again.`, status: 409 };
  return readSummarizerSettings(file);
}
