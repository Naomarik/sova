import type { AutoTitleResponse } from "../../shared/protocol";
import type { FormBinding, OfferRead, Transport } from "../../shared/settings-kit";
import { SUMMARIES } from "../../shared/settings/summaries";
import { shortenCountLine, shortenDoneLine } from "./auto-title";
import { ensureModelPolicy } from "./model-policy";
import { joinFooter } from "./settings-draft";
import { SESSION_TITLES_FORM, SUMMARY_LINE_FORM } from "./settings-forms/summaries";
import { createAction } from "./settings-kit/actions";
import type { Cells } from "./settings-kit/cells";
import { createFact, type FactHandle } from "./settings-kit/facts";
import { createForm, type ScreenFormOptions } from "./settings-kit/form";
import { route } from "./settings-kit/http";
import { pageTransport, solidCells } from "./settings-kit/solid";
import {
  setSummariesInfo,
  setSummariesOverride,
  setTitlesInfo,
  snapshotSummaries,
  summariesInfoNow,
  summariesLiveState,
  summariesModelList,
  type SummariesLiveState,
  type SummariesModelList,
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

/** What the live factory takes from outside: the transport, cells, state port, model list and the app's reads and footer. */
export interface SummariesLiveDeps {
  transport: Transport;
  cells: Cells;
  /** Where the readings beside the forms land (default: this screen's live state, src/lib/summaries-state.ts). */
  state?: SummariesLiveState;
  /**
   * The one model-list read the picker rows and the couldn't-check banners follow (default: the page's shared live
   * list, src/lib/summaries-state.ts summariesModelList). The page hands the shared delegate-options resource in; the
   * tests hand a stand-in so a failed list and Check Again/its retry go red.
   */
  modelList?: SummariesModelList;
  /** The model policy read when the tab opens (default: ensureModelPolicy). */
  readPolicy?: () => Promise<unknown>;
  /** Called with each of the screen's forms (default: joinFooter, the footer's save-all and close-hold). */
  join?: (form: FormBinding<any>) => void;
  /** Called when the tab opens (default: nothing; the page clears a named state's override). */
  reset?: () => void;
}

/** The live Summaries screen: its two forms, the action, the fact, the offer read and the reads beside its forms. */
export interface SummariesLive {
  summariesForm: FormBinding<any>;
  titlesForm: FormBinding<any>;
  /** The screen's live offer read (Kit item 107): whether the shared model list's read failed, and Check Again's retry. */
  offer: OfferRead;
  /** Shorten Long Titles (SUM-028, SUM-030): a one-shot outside the saved form, acting at once. */
  shortenAction: ReturnType<typeof createAction>;
  /** The Long titles fact (SUM-029): the dry-run count, and after a press the "Shortened …" line before it. */
  longTitlesFact: FactHandle;
  /** Run the Shorten press: count while it runs ("Shortening <n> titles…"), then reload the count (SUM-028). */
  pressShorten(): Promise<void>;
  /** What the tab reads when it opens: both forms, Delegate's model list, the model policy, the long-titles count. */
  open(): Promise<void>;
}

/**
 * The live Summaries screen in one DOM-free factory: the same two forms, action, fact, offer read, state writes and
 * reads on open the page shows, over injected transport, cells, state, model list and outside calls. The page calls
 * it with the app's transport, Solid cells, the shared model-list resource and its state port; the tests call it
 * with a fake server, a fresh state and a stand-in model list, so breaking any live read, action or state write makes
 * a test go red (desk 2 V4, the Notifications N3 pattern).
 */
export function createSummariesLive(deps: SummariesLiveDeps): SummariesLive {
  const state = deps.state ?? summariesLiveState;
  const { transport, cells } = deps;
  const modelList = deps.modelList ?? summariesModelList;
  /** The mount the live state belongs to: opening the tab again starts a new one, so a late answer writes nothing. */
  let generation = 0;
  let opening = false;
  let retryingSides = false;
  let policyFailed = false;
  let countFailed = false;

  let forms: readonly FormBinding<any>[] = [];
  const readPolicy = deps.readPolicy ?? (() => ensureModelPolicy());
  const readPolicyOnce = async (): Promise<void> => {
    try {
      await readPolicy();
      policyFailed = false;
    } catch {
      policyFailed = true;
    }
  };

  /** Try Again: redoes every read the screen did on open that failed (its own form's load is the caller's). */
  const retryFailedSides = async (): Promise<void> => {
    if (opening || retryingSides) return;
    if (summariesForm.saving() || titlesForm.saving()) return;
    retryingSides = true;
    try {
      const jobs: Promise<unknown>[] = [];
      if (modelList.failed()) jobs.push(Promise.resolve().then(() => modelList.retry()));
      if (policyFailed) jobs.push(readPolicyOnce());
      if (countFailed) jobs.push(longTitlesFact.reload());
      await Promise.all(jobs);
    } finally {
      retryingSides = false;
    }
  };

  /** A form's read, plus Try Again's redo of the screen's failed side reads (open handles its own). */
  const screenRead =
    <T>(read: (t: Transport) => Promise<T>) =>
    async (t: Transport): Promise<T> => {
      try {
        return await read(t);
      } finally {
        await retryFailedSides();
      }
    };

  const summariesForm = createForm({ ...SUMMARY_LINE_FORM, read: screenRead(SUMMARY_LINE_FORM.read) }, transport, cells, SUMMARIES_FORM_OPTIONS(SUMMARY_LINE_FORM, () => forms));
  const titlesForm = createForm({ ...SESSION_TITLES_FORM, read: screenRead(SESSION_TITLES_FORM.read) }, transport, cells, SUMMARIES_FORM_OPTIONS(SESSION_TITLES_FORM, () => forms));
  forms = [summariesForm, titlesForm];
  const join = deps.join ?? joinFooter;
  join(summariesForm);
  join(titlesForm);

  // The one model-list read the picker rows and the couldn't-check banners follow (the component's shared
  // liveDelegateOptions resource): its failure state and Check Again's re-read of that same list.
  const offer: OfferRead = {
    failed: () =>
      snapshotSummaries(
        "optionsError",
        modelList.failed() &&
          summariesForm.loaded() &&
          summariesForm.loadError() === null &&
          titlesForm.loaded() &&
          titlesForm.loadError() === null,
      ),
    retry: () => modelList.retry(),
  };

  // The long-titles count: its construction read is this visit's read on the first open (the screen's module loads
  // when its tab first opens); later opens reload it. Tracked so Try Again redoes a count that couldn't be read.
  let firstFactRead: Promise<unknown> | null = null;
  let factCalls = 0;
  const longTitlesFact: FactHandle = createFact(
    SUMMARIES["summaries.long-titles"],
    async (t) => {
      const call = ++factCalls;
      const run = (async (): Promise<string | null> => {
        try {
          const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: { dryRun: true } });
          // A dry run that can't answer leaves the count unknown: the button waits, and no line is claimed.
          if (!a.ok) {
            countFailed = true;
            return null;
          }
          countFailed = false;
          state.setLongCount(a.body.results.length);
          const count = shortenCountLine(a.body.results.length);
          const done = state.shortenDone();
          return done ? `${done} ${count}` : count;
        } catch (err) {
          countFailed = true;
          throw err;
        }
      })();
      if (call === 1) firstFactRead = run.then(() => undefined, () => undefined);
      return run;
    },
    transport,
    cells,
    { failed: "Couldn't count the long titles." },
  );

  /**
   * Shorten Long Titles (SUM-028, SUM-030): a one-shot outside the saved form, acting at once. A press renames this
   * host's long automatic, Overseer and older titles with the saved models; while it runs the button says
   * "Shortening <n> titles…", its result sets the done line, and the count is read again (today's refetch, on a
   * refusal too). Its failure lives on the action (ButtonRow's own error hidden, the view's warning banner says it),
   * cleared when the visit ends; the count's re-read never clears it.
   */
  const shortenAction = createAction(
    SUMMARIES["summaries.shorten-titles"],
    async (t) => {
      const g = generation;
      state.setShortenDone(null);
      state.setShortening(state.longCount() ?? 0);
      try {
        const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: {} });
        if (g === generation && a.ok) state.setShortenDone(shortenDoneLine(a.body.results));
        if (g === generation) await longTitlesFact.reload();
        if (!a.ok) return { status: a.outcome, message: a.message, partial: false, ...(a.status ? { http: a.status } : {}) };
        return { status: "saved", notes: [] };
      } finally {
        if (g === generation) state.setShortening(0);
      }
    },
    transport,
    cells,
    {
      disabled: () => {
        const n = state.longCount();
        if (n === null) return "The long titles aren't counted yet.";
        if (n === 0) return "No title is longer than 36 characters.";
        return null;
      },
    },
  );

  /** Run the Shorten press: count while it runs ("Shortening <n> titles…"), then reload the count (SUM-028). */
  const pressShorten = async (): Promise<void> => {
    if (shortenAction.running()) return;
    if ((state.longCount() ?? 0) === 0) return;
    await shortenAction.press(() => Promise.resolve(true));
  };

  let opened = false;
  /**
   * What the tab reads when it opens, and the temporary state it clears there: when Settings is left or closed and
   * reopened, nothing of the last visit's press, count, done line, failure or offer may still show (desk 3). The
   * model list is the component's shared resource (read afresh on mount, one read for the whole page); the action's
   * error and the forms' save errors are cleared by PageView's visit end (Kit item 92).
   */
  const open = async (): Promise<void> => {
    generation++;
    deps.reset?.();
    const reopen = opened;
    opened = true;
    opening = true;
    // A revisit clears the last visit's readings and re-reads the count; the first open uses the count read the
    // screen's module already started when its chunk loaded (never a second dry run).
    if (reopen) {
      setSummariesInfo(null);
      setTitlesInfo(null);
      state.setLongCount(null);
      state.setShortening(0);
      state.setShortenDone(null);
    }
    const factRead = reopen ? longTitlesFact.reload() : (firstFactRead ?? Promise.resolve());
    try {
      await Promise.all([summariesForm.load(), titlesForm.load(), readPolicyOnce(), factRead]);
    } finally {
      opening = false;
    }
  };

  return { summariesForm, titlesForm, offer, shortenAction, longTitlesFact, pressShorten, open };
}

/** The live screen the page draws: the app's transport, Solid cells, the live state, reads and footer. */
const live = createSummariesLive({
  transport: pageTransport,
  cells: solidCells,
  state: summariesLiveState,
  modelList: summariesModelList,
  readPolicy: () => ensureModelPolicy(),
  join: joinFooter,
  reset: () => setSummariesOverride(null),
});

export const summariesForm = live.summariesForm;
export const titlesForm = live.titlesForm;
export const summariesOffer = live.offer;
export const shortenAction = live.shortenAction;
export const longTitlesFact = live.longTitlesFact;
export const pressShorten = live.pressShorten;
/** What the screen reads when its tab opens. */
export const openSummaries = live.open;
