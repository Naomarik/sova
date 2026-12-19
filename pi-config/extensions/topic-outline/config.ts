/** Config loading for topic-outline: the agent dir's file, project override only when trusted. */

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { canonicalClaudeId, latestClaude } from "../claude-code/catalog.ts";
import type { OutlineConfig, SummarizerSpec } from "./types.ts";

export function defaultConfig(): OutlineConfig {
  return {
    summarizers: [
      { backend: "pi", model: "ollama-cloud/deepseek-v4.1-flash", timeoutMs: 60_000 },
      { backend: "claude-code", model: latestClaude("sonnet").id, timeoutMs: 45_000, maxBudgetUsd: 0.05 },
    ],
    trigger: { debounceMs: 3_000, minNewMessages: 2 },
    shareWithSessions: "now-only",
    shareLastHeading: true,
    limits: { maxTopics: 40, maxBullets: 3 },
  };
}

function readJson(path: string): Record<string, unknown> | undefined {
  try {
    if (!existsSync(path)) return undefined;
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeSummarizers(value: unknown): SummarizerSpec[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: SummarizerSpec[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Partial<SummarizerSpec>;
    if ((raw.backend !== "claude-code" && raw.backend !== "pi") || typeof raw.model !== "string" || !raw.model) continue;
    // An old Claude id reads as its catalog model (§app.claude-code-provider/legacy-ids).
    const spec: SummarizerSpec = { backend: raw.backend, model: raw.backend === "claude-code" ? canonicalClaudeId(raw.model) : raw.model };
    if (typeof raw.timeoutMs === "number" && raw.timeoutMs > 0) spec.timeoutMs = raw.timeoutMs;
    if (typeof raw.maxBudgetUsd === "number" && raw.maxBudgetUsd > 0) spec.maxBudgetUsd = raw.maxBudgetUsd;
    out.push(spec);
  }
  return out.length ? out : undefined;
}

function merge(raw: Record<string, unknown> | undefined, base: OutlineConfig): OutlineConfig {
  if (!raw) return base;
  const config: OutlineConfig = {
    ...base,
    trigger: { ...base.trigger },
    limits: { ...base.limits },
    summarizers: sanitizeSummarizers(raw.summarizers) ?? base.summarizers,
  };
  if (raw.shareWithSessions === "off" || raw.shareWithSessions === "now-only" || raw.shareWithSessions === "summary") {
    config.shareWithSessions = raw.shareWithSessions;
  }
  if (typeof raw.shareLastHeading === "boolean") config.shareLastHeading = raw.shareLastHeading;
  if (typeof raw.claudeBin === "string" && raw.claudeBin) config.claudeBin = raw.claudeBin;
  const trigger = raw.trigger as Partial<OutlineConfig["trigger"]> | undefined;
  if (trigger) {
    if (typeof trigger.debounceMs === "number" && trigger.debounceMs >= 0) config.trigger.debounceMs = trigger.debounceMs;
    if (typeof trigger.minNewMessages === "number" && trigger.minNewMessages >= 0) config.trigger.minNewMessages = trigger.minNewMessages;
  }
  const limits = raw.limits as Partial<OutlineConfig["limits"]> | undefined;
  if (limits) {
    if (typeof limits.maxTopics === "number" && limits.maxTopics > 0) config.limits.maxTopics = limits.maxTopics;
    if (typeof limits.maxBullets === "number" && limits.maxBullets > 0) config.limits.maxBullets = limits.maxBullets;
  }
  return config;
}

/** The agent dir pi runs with: PI_CODING_AGENT_DIR (a leading ~ expanded), else ~/.pi/agent. */
export function agentDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = env.PI_CODING_AGENT_DIR?.trim();
  if (!dir) return join(homedir(), ".pi/agent");
  if (dir === "~") return homedir();
  return dir.startsWith("~/") ? join(homedir(), dir.slice(2)) : dir;
}

/**
 * The agent dir's topic-outline.json always applies (~/.pi/agent on the live server; a hermetic
 * server's own dir, never the user's). Project-local .pi/topic-outline.json applies only when the
 * project is trusted.
 */
/** The file of one agent or project dir: `topic-outline.json`, the store Settings writes only `summarizers` to. */
export const topicOutlinePath = (dir: string): string => join(dir, "topic-outline.json");

export function loadConfig(cwd: string, projectTrusted: boolean, configDir?: string): OutlineConfig {
  const globalDir = configDir ?? agentDir();
  let config = merge(readJson(topicOutlinePath(globalDir)), defaultConfig());
  if (projectTrusted && cwd) {
    config = merge(readJson(topicOutlinePath(join(cwd, ".pi"))), config);
  }
  return config;
}
