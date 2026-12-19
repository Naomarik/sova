import { settingsPath } from "../../shared/settings-screen-names";
import type { FireworksCheckStatus, FireworksModelState } from "../../shared/protocol";
import { clockTime } from "./format";
import { agoWords, NEW_FOR_MS } from "./model-check";

/**
 * What Settings says about Fireworks' models (§app.fireworks-provider/settings-group, /failures): the check's
 * line, the counts, and the two lists under the switches. Pure, so each state's words are tested without a page.
 */

/** After a key is saved the check may not have begun yet: how long the page still reads that as checking. */
export const CHECK_START_MS = 15_000;

const count = (models: readonly FireworksModelState[], state: FireworksModelState["state"]) => models.filter((m) => m.state === state).length;

/** "10 available, 11 not available with this key, 1 couldn't be checked"; the last two only when there are some. */
export function countsWords(models: readonly FireworksModelState[]): string {
  const refused = count(models, "refused");
  const unsure = models.filter((m) => m.state === "unknown" || m.kept).length;
  return [`${count(models, "usable")} available`, refused ? `${refused} not available with this key` : "", unsure ? `${unsure} couldn't be checked` : ""].filter(Boolean).join(", ");
}

/** This key was checked and can use nothing. Never while a model is left without an answer: then nobody knows. */
export const usesNone = (s: FireworksCheckStatus | undefined): boolean =>
  !!s?.hasKey && s.checkedAt !== undefined && !s.models.some((m) => m.state === "usable" || m.state === "unknown");

/** Whether the key tab warns that the key can use no Fireworks models (§app.fireworks-provider/failures): not once
    Fireworks refused the key itself, since the warning says it accepts it. */
export const warnsNoModels = (s: FireworksCheckStatus | undefined): boolean => usesNone(s) && !s?.keyRefused;

/** A key in use that no check has said anything about yet: its first one is about to start, or checks can't run. */
export const awaitingFirstCheck = (s: FireworksCheckStatus | undefined): boolean =>
  !!s && s.enabled && s.hasKey && !s.commandKey && s.checkedAt === undefined && s.last === undefined;

const sentence = (text: string) => text.replace(/[.\s]+$/, "");

/** What stands in place of that line while the key in use is a command (`!…`), which is never checked. */
export const COMMAND_KEY_LINE = "A command key isn't checked, so no Fireworks models are offered with it.";

/**
 * The line about the last check, the same on both screens (§app.fireworks-provider/check-line). Until the key's
 * first check succeeds it starts "Not checked yet". `checking`: this page asked for a check that hasn't answered,
 * or just saved a key whose first one is due.
 */
export function fireworksLine(s: FireworksCheckStatus | undefined, now: number, checking = false): string {
  if (!s) return "Not checked yet.";
  if (!s.hasKey) return "No key yet.";
  if (s.commandKey) return COMMAND_KEY_LINE;
  if (checking || s.checking) return s.checkedAt === undefined ? "Not checked yet. Checking which models this key can use…" : "Checking…";
  const found = usesNone(s) ? "This key can use no models" : countsWords(s.models);
  if (!s.enabled)
    return s.checkedAt === undefined
      ? "Not checked yet. Model checks are off on this server, so no Fireworks models are offered."
      : `Model checks are off on this server. Last checked ${agoWords(s.checkedAt, now)} · ${found}`;
  const failed = s.last && !s.last.ok ? s.last : undefined;
  if (failed) {
    const why = `failed ${agoWords(failed.at, now)}: ${sentence(failed.error ?? "unknown error")}.${failed.retryAt ? ` Retrying at ${clockTime(failed.retryAt)}.` : ""}`;
    return s.checkedAt === undefined
      ? `Not checked yet. The check ${why} No Fireworks models are offered until one succeeds.`
      : `Last check ${why} Still using the list from ${agoWords(s.checkedAt, now)}.`;
  }
  if (s.checkedAt === undefined) return "Not checked yet. No Fireworks models are offered until the first check.";
  return `Checked ${agoWords(s.checkedAt, now)} · ${found}`;
}

/** Why Check Now can't be pressed, or null when it can. */
export function checkNowBlocked(s: FireworksCheckStatus | undefined): string | null {
  if (!s) return "Fireworks' last check hasn't loaded";
  if (s.commandKey) return "A command key isn't checked";
  if (!s.enabled) return "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)";
  return s.hasKey ? null : `Add a Fireworks key in ${settingsPath("accounts")} first`;
}

/** A model the last check got no answer for, as its row says it; undefined when the check did answer. */
export const keptNote = (m: FireworksModelState): string | undefined => (m.kept ? "Couldn't be checked last time, so it stays as it was." : undefined);

/** What a row without switches says under its name: Fireworks' reason, or why there was no answer. */
export function reasonText(m: FireworksModelState): string {
  const why = m.reason?.trim();
  if (m.state === "unknown") return `${why ? `${sentence(why)}. ` : ""}Not offered until Fireworks answers.`;
  return [why || "Fireworks gave no reason.", keptNote(m)].filter(Boolean).join(" ");
}

/** The refs marked New: listed by a check less than a week ago. */
export const newFireworksRefs = (s: FireworksCheckStatus | undefined, now: number): Set<string> =>
  new Set((s?.models ?? []).filter((m) => m.state === "usable" && m.firstSeenAt !== undefined && now - m.firstSeenAt < NEW_FOR_MS).map((m) => m.ref));

/** The rows without switches, in the order listed: the refused ones, then those with no answer yet. */
export const refusedModels = (s: FireworksCheckStatus | undefined) => (s?.models ?? []).filter((m) => m.state === "refused");
export const unansweredModels = (s: FireworksCheckStatus | undefined) => (s?.models ?? []).filter((m) => m.state === "unknown");
