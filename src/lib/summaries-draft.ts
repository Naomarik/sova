import type { AutoTitleResponse } from "../../shared/protocol";
import { SUMMARIES } from "../../shared/settings/summaries";
import type { FormBinding } from "../../shared/settings-kit";
import { getDelegateOptions } from "./api";
import { shortenCountLine, shortenDoneLine } from "./auto-title";
import { joinFooter } from "./settings-draft";
import { SESSION_TITLES_FORM, SUMMARY_LINE_FORM } from "./settings-forms/summaries";
import { createAction } from "./settings-kit/actions";
import { createFact, type FactHandle } from "./settings-kit/facts";
import { createForm, type ScreenFormOptions } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { pageTransport, solidCells } from "./settings-kit/solid";
import {
  longCountNow,
  setDelegateOptions,
  setLongCount,
  setOptionsError,
  setOptionsLoading,
  setShortenDone,
  setShortening,
  shortenDoneNow,
  summariesInfoNow,
} from "./summaries-state";

/**
 * Settings → Summaries' two forms (§app.settings-dialog/summaries), made by the Settings kit from its FormSpecs
 * (src/lib/settings-forms/summaries.ts): the summary line's two-model chain and Session titles' switch, times and
 * model rows. Both save with the footer (staged), so each joins the footer and the close-hold once, here.
 */
export const SUMMARIES_FORM_OPTIONS: ScreenFormOptions = (spec) => {
  if (spec.label !== "Summaries") return {};
  // An unreadable topic-outline file is never saved over: every control waits and the footer can't save it (SUM-006).
  return { locked: (): string | null => (summariesInfoNow()?.unreadable ? "Summaries can't be saved: its file can't be read." : null) };
};

let forms: readonly FormBinding<any>[] = [];
export const summariesForm = createForm(SUMMARY_LINE_FORM, pageTransport, solidCells, SUMMARIES_FORM_OPTIONS(SUMMARY_LINE_FORM, () => forms));
export const titlesForm = createForm(SESSION_TITLES_FORM, pageTransport, solidCells, SUMMARIES_FORM_OPTIONS(SESSION_TITLES_FORM, () => forms));
forms = [summariesForm, titlesForm];
joinFooter(summariesForm);
joinFooter(titlesForm);

/** Delegate's offer for the summary line's model lists (Check Again reads it afresh). */
export async function loadDelegateOptions(): Promise<void> {
  setOptionsLoading(true);
  setOptionsError(false);
  try {
    setDelegateOptions(await getDelegateOptions());
  } catch {
    setOptionsError(true);
  } finally {
    setOptionsLoading(false);
  }
}

/**
 * Shorten Long Titles (SUM-028, SUM-030): a one-shot outside the saved form, acting at once. A dry run counts this
 * host's long automatic, Overseer and older titles; a press renames them with the saved models.
 */
export const shortenAction = createAction(
  SUMMARIES["summaries.shorten-titles"],
  async (t) => {
    const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: {} });
    if (!a.ok) return { status: a.outcome, message: a.message, partial: false, ...(a.status ? { http: a.status } : {}) };
    setShortenDone(shortenDoneLine(a.body.results));
    await longTitlesFact.reload();
    return { status: "saved", notes: [] };
  },
  pageTransport,
  solidCells,
);

/** The Long titles fact (SUM-029): the dry-run count, and after a press the "Shortened …" line before it. */
export const longTitlesFact: FactHandle = createFact(
  SUMMARIES["summaries.long-titles"],
  async (t) => {
    const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: { dryRun: true } });
    // A dry run that can't answer leaves the count unknown: the button waits, and no line is claimed.
    if (!a.ok) return null;
    setLongCount(a.body.results.length);
    const count = shortenCountLine(a.body.results.length);
    const done = shortenDoneNow();
    return done ? `${done} ${count}` : count;
  },
  pageTransport,
  solidCells,
  { failed: "Couldn't count the long titles." },
);

/** Run the Shorten press: count while it runs ("Shortening <n> titles…"), then reload the count (SUM-028). */
export async function pressShorten(): Promise<void> {
  if (shortenAction.running()) return;
  const n = longCountNow() ?? 0;
  if (n === 0) return;
  setShortening(n);
  try {
    await shortenAction.press(() => Promise.resolve(true));
  } finally {
    setShortening(0);
  }
}

