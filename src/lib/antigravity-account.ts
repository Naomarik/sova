import { ANTIGRAVITY_MIN_VERSION, type AntigravityInfo, type AntigravityStatus, type AntigravityUsageBucket } from "../../shared/antigravity";
import type { UsageWindow } from "../../shared/protocol";
import type { Tone } from "../components/ui";
import { meterReset } from "./insights";
import { relativeTime } from "./format";

/**
 * Settings → Accounts → Antigravity's words (§app/antigravity-provider): what agy answered about itself, as a chip,
 * a line and a facts line. Pure, so the copy is tested without a browser.
 */

export const ANTIGRAVITY_INTRO = "Sova asks Google's Antigravity program (agy) whether you're signed in. It never reads the sign-in itself.";

/** The tab's mark and the section's chip. */
export function antigravityChip(status: AntigravityStatus | null | undefined): { text: string; tone: Tone | undefined } {
  switch (status?.state) {
    case "signed-in":
      return { text: "Signed in", tone: "success" };
    case "not-signed-in":
      return { text: "Not signed in", tone: undefined };
    case "not-installed":
      return { text: "Not installed", tone: undefined };
    case "too-old":
      return { text: "Update Antigravity", tone: "warn" };
    case "error":
      return { text: "Couldn't check", tone: "error" };
    case "off":
      return { text: "Off", tone: undefined };
    default:
      return { text: "Not checked yet", tone: undefined };
  }
}

/** The one line that says what to do, or null when nothing needs doing. Commands are marked with backticks. */
export function antigravityLine(status: AntigravityStatus | null | undefined): string | null {
  switch (status?.state) {
    case "not-installed":
      return "Sova didn't find the agy program on this computer. Install Antigravity, then Check Again.";
    case "too-old":
      return `agy ${status.version ?? "here"} is older than ${ANTIGRAVITY_MIN_VERSION}, the oldest Sova runs. Run \`agy update\` in your terminal, then Check Again.`;
    case "not-signed-in":
      return "Run `agy` in your terminal and sign in, then Check Again.";
    case "error":
      return `${(status.reason ?? "agy didn't answer").replace(/[.\s]+$/, "")}. Check Again asks agy once more.`;
    case undefined:
      return "Check Again asks agy whether you're signed in.";
    default:
      return null;
  }
}

/** The facts under a signed-in line: "agy 1.5.21 · Google AI Pro · 6 models in the picker". */
export function antigravityFacts(status: AntigravityStatus | null | undefined, models: number): string[] {
  if (status?.state !== "signed-in") return [];
  const out: string[] = [];
  if (status.version) out.push(`agy ${status.version}`);
  if (status.plan) out.push(status.plan);
  out.push(`${models} ${models === 1 ? "model" : "models"} in the picker`);
  return out;
}

/** "Checked 5m ago", or null when agy was never asked. */
export function checkedText(status: AntigravityStatus | null | undefined, now = Date.now()): string | null {
  return status?.checkedAt ? `Checked ${relativeTime(status.checkedAt, now)}` : null;
}

/** A usage window's label: agy's `5h` is "5-hour", `weekly` "Weekly", anything else agy's own name for it. */
export function bucketLabel(b: AntigravityUsageBucket): string {
  if (b.window === "5h") return "5-hour";
  if (b.window === "weekly") return "Weekly";
  return b.name || b.window || b.id;
}

/** Used share in whole percent (agy reports the share left). */
export const usedPct = (b: AntigravityUsageBucket): number => Math.round((1 - b.remaining) * 100);

/** The meter's reset line, as the Usage page words it ("Resets in 2h 17m · 2h 43m of 5h"); null with no reset. */
export function bucketReset(b: AntigravityUsageBucket, now = Date.now()): string | null {
  const label = b.window === "weekly" ? "7d" : b.window;
  const w: UsageWindow = { label, pct: usedPct(b), ...(b.resetsAt ? { resetsAt: b.resetsAt } : {}) };
  const r = meterReset(w, now, "New reading at the next check.");
  return r ? `${r.lead}${r.time ?? ""}${r.rest ?? ""}` : null;
}

/** The usage section's foot: "Updated 5m ago · next check in 15m", or null before a first reading. */
export function usageMeta(info: AntigravityInfo, now = Date.now()): string | null {
  const u = info.usage;
  if (!u?.fetchedAt) return null;
  const next = u.nextFetchAt && u.nextFetchAt > now ? ` · next check in ${Math.max(1, Math.round((u.nextFetchAt - now) / 60_000))}m` : "";
  return `Updated ${relativeTime(u.fetchedAt, now)}${next}`;
}

/** A failed usage read, said once under the meters (the last reading stays). */
export function usageError(info: AntigravityInfo): string | null {
  const e = info.usage?.error;
  return e ? `Couldn't read usage: ${e.replace(/[.\s]+$/, "")}.` : null;
}

/** How soon the tab reads again while the server says a check it didn't start is running. */
export const CHECK_REREAD_MS = 2_000;

/**
 * Check Again's button. `busy`: this tab's own check is waiting for its reply, which ends it. The server's `checking`
 * (a check the switch or another tab started) shows too, but is never kept: the tab reads again until it ends, so
 * the button can't stay on "Checking…" after the check is over.
 */
export function checkButton(info: AntigravityInfo | undefined, busy: boolean): { label: "Check Again" | "Checking…"; checking: boolean; rereadInMs: number | null } {
  const server = info?.checking === true;
  const checking = busy || server;
  return { label: checking ? "Checking…" : "Check Again", checking, rereadInMs: server && !busy ? CHECK_REREAD_MS : null };
}
