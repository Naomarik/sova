import type { SessionTitleSettings, SessionTitleSettingsInfo, SummarizerChoice, SummarizerSettings, SummarizerSettingsInfo, WorkerChoice } from "../../../shared/protocol";
import type { FormRead, FormSpec, PartSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { SUMMARIES } from "../../../shared/settings/summaries";
import { sameChoice } from "../delegate-form";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route } from "../settings-kit/http";
import { setSummariesInfo, setTitlesInfo, summariesInfoNow } from "../summaries-state";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(SUMMARIES);

/** Settings → Summaries' two routes: the summary line's shared topic-outline store file and Sova's title file. */
export const SUMMARIZER_ROUTE = "/api/settings/summarizer";
export const SESSION_TITLES_ROUTE = "/api/settings/session-titles";

type LineIds = "summaries.line-models";
type TitleIds = Exclude<SettingIdsOf<"summaries">, "summaries.line-models">;

const sameSummarizerChoice = (a: SummarizerChoice | null, b: SummarizerChoice | null): boolean =>
  a === b || (!!a && !!b && a.backend === b.backend && a.model === b.model);

/** The summary line's Fallback switch: a part of the composite, on adds a row starting on the primary's backend. */
export const FALLBACK_SWITCH: PartSpec<SummarizerSettings, boolean> = {
  key: "fallback-on",
  label: "Fallback",
  kind: "switch",
  read: (whole) => whole?.fallback != null,
  toValue: (whole, on) => {
    const primary = whole?.primary ?? { backend: "pi" as const, model: "" };
    return { primary, fallback: on ? { backend: primary.backend, model: "" } : null };
  },
};

const cleanChoice = (c: SummarizerChoice | null): SummarizerChoice | null => (c ? { backend: c.backend, model: c.model } : null);

/**
 * The summary line's form: the two-model chain in the topic-outline store's shared file, shared with pi in the terminal (SUM-002,
 * SUM-010, SUM-011). Save rebases each slot separately on the fresh read: `next` is the form's rebased draft, and the
 * read just before the fresh one is the base the edits were made from — a slot the person left alone follows the
 * fresh file (a terminal change keeps its pick), the edited slot is written, and every other key of the file stays.
 */
export const SUMMARY_LINE_FORM: FormSpec<LineIds> & { readonly screen: "summaries" } = {
  screen: "summaries",
  label: "Summaries",
  save: "staged",
  settings: ["summaries.line-models"],
  read,
  write,
  check,
};

/** The reads this form made, per transport: the one before the latest is the base its draft was edited from. */
const priorRead = new WeakMap<Transport, SummarizerSettings>();
const latestRead = new WeakMap<Transport, SummarizerSettings>();

async function read(t: Transport): Promise<FormRead<LineIds>> {
  const info = await readRoute<SummarizerSettingsInfo>(t, SUMMARIZER_ROUTE);
  setSummariesInfo(info);
  const previous = latestRead.get(t);
  if (previous) priorRead.set(t, previous);
  latestRead.set(t, info.settings);
  return { values: { "summaries.line-models": info.settings } };
}

/** One sentence when the chain can't be saved, in today's words (SUM-010, SUM-011). */
function check(next: Values<LineIds>): string | null {
  // An unreadable file is never saved over: today's draft problem while it is unreadable (shown when the form is dirty).
  if (summariesInfoNow()?.unreadable) return "Summaries can't be saved: its file can't be read.";
  const { primary, fallback } = next["summaries.line-models"];
  if (!primary.model) return "Summaries needs a primary model.";
  if (fallback && !fallback.model) return "Summaries needs a fallback model.";
  if (fallback && sameSummarizerChoice(primary, fallback)) return "Summaries has a fallback that's the same model as its primary.";
  return null;
}

async function write(t: Transport, next: Values<LineIds>, fresh: FormRead<LineIds>): Promise<WriteAnswer<LineIds>> {
  const base = priorRead.get(t) ?? fresh.values["summaries.line-models"];
  const was = fresh.values["summaries.line-models"];
  const edited = next["summaries.line-models"];
  // Per slot: an untouched slot takes the fresh read (the terminal may have changed it meanwhile).
  const primary = sameSummarizerChoice(edited.primary, base.primary) ? was.primary : edited.primary;
  const fallback = sameSummarizerChoice(edited.fallback, base.fallback) ? was.fallback : edited.fallback;
  const chain: SummarizerSettings = { primary: cleanChoice(primary)!, fallback: cleanChoice(fallback) };
  // Nothing left to write once the untouched slot follows the fresh file: answer with what the file holds.
  if (sameSummarizerChoice(chain.primary, was.primary) && sameSummarizerChoice(chain.fallback, was.fallback)) {
    return { ok: true, read: { values: { "summaries.line-models": was } } };
  }
  const a = await route<SummarizerSettingsInfo>(t, SUMMARIZER_ROUTE, { method: "PUT", body: chain });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  setSummariesInfo(a.body);
  return { ok: true, read: { values: { "summaries.line-models": a.body.settings } } };
}

const titleValues = (s: SessionTitleSettings): Values<TitleIds> => ({
  "summaries.titles-on": s.enabled,
  "summaries.titles-interval": s.intervalMinutes,
  "summaries.titles-quiet": s.quietMinutes,
  "summaries.titles-primary": s.primary,
  "summaries.titles-fallback": s.fallback,
});

const cleanWorker = (c: WorkerChoice): WorkerChoice => ({ backend: c.backend, model: c.model, effort: c.effort });
const cleanFallback = (c: WorkerChoice | null): WorkerChoice | null => (c ? cleanWorker(c) : null);

async function readTitles(t: Transport): Promise<FormRead<TitleIds>> {
  const info = await readRoute<SessionTitleSettingsInfo>(t, SESSION_TITLES_ROUTE);
  setTitlesInfo(info);
  return { values: titleValues(info.settings) };
}

/**
 * Sova's own title file (one per host) replaced whole (SUM-016): the switch, the two minute fields and both model
 * rows. The server's strict PUT takes the whole shape; a refusal is in its own words.
 */
async function writeTitles(t: Transport, next: Values<TitleIds>): Promise<WriteAnswer<TitleIds>> {
  const body: SessionTitleSettings = {
    version: 1,
    enabled: next["summaries.titles-on"],
    intervalMinutes: next["summaries.titles-interval"],
    quietMinutes: next["summaries.titles-quiet"],
    primary: cleanWorker(next["summaries.titles-primary"]),
    fallback: cleanFallback(next["summaries.titles-fallback"]),
  };
  const a = await route<SessionTitleSettingsInfo>(t, SESSION_TITLES_ROUTE, { method: "PUT", body });
  if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  setTitlesInfo(a.body);
  return { ok: true, read: { values: titleValues(a.body.settings) } };
}

/** Today's cross-field sentences for Session titles (SUM-026), one at a time, as the footer says them. */
function checkTitles(next: Values<TitleIds>): string | null {
  const primary = next["summaries.titles-primary"];
  const fallback = next["summaries.titles-fallback"];
  if (!primary.model) return "Choose a primary model.";
  if (!primary.effort) return "Choose an effort for the primary model.";
  if (fallback && !fallback.model) return "Choose a fallback model, or no fallback.";
  if (fallback && !fallback.effort) return "Choose an effort for the fallback model.";
  if (fallback && sameChoice(primary, fallback)) return "The fallback is the same as the primary. Choose another model, or no fallback.";
  return null;
}

/** Session titles' one staged form, typed by its settings. */
export const SESSION_TITLES_FORM: FormSpec<TitleIds> & { readonly screen: "summaries" } = {
  screen: "summaries",
  label: "Session titles",
  save: "staged",
  settings: ["summaries.titles-on", "summaries.titles-interval", "summaries.titles-quiet", "summaries.titles-primary", "summaries.titles-fallback"],
  read: readTitles,
  write: writeTitles,
  check: checkTitles,
};

/** Settings → Summaries' forms (shared/settings-kit/field.ts `ScreenForm`): Summary line and Session titles. */
export const FORMS: readonly ScreenForm<"summaries">[] = [SUMMARY_LINE_FORM, SESSION_TITLES_FORM];

/** The summary line's primary model row (SUM-010): a model part of the composite, picked whole through ModelRow. */
export const SUMMARY_PRIMARY_PART: PartSpec<SummarizerSettings, SummarizerChoice> = {
  key: "primary",
  label: "Primary",
  kind: "model",
  read: (whole) => whole?.primary,
  toValue: (whole, primary) => ({ ...(whole ?? { fallback: null }), primary }),
};

/** The summary line's fallback model row (SUM-010, SUM-011): drawn while the fallback is set. */
export const SUMMARY_FALLBACK_PART: PartSpec<SummarizerSettings, SummarizerChoice> = {
  key: "fallback",
  label: "Fallback",
  kind: "model",
  read: (whole) => whole?.fallback ?? undefined,
  toValue: (whole, fallback) => ({ ...(whole ?? { primary: { backend: "pi", model: "" } }), fallback }),
};
