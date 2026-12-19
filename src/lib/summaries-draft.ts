import type { AutoTitleResponse, DelegateOptions } from "../../shared/protocol";
import type { FormBinding, Transport } from "../../shared/settings-kit";
import { SUMMARIES } from "../../shared/settings/summaries";
import { getDelegateOptions } from "./api";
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
import { setSummariesOverride, summariesInfoNow, summariesLiveState, type SummariesLiveState } from "./summaries-state";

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

/** What the live factory takes from outside: the transport, cells, state port and the app's reads and footer. */
export interface SummariesLiveDeps {
  transport: Transport;
  cells: Cells;
  /** Where the readings beside the forms land (default: this screen's live state, src/lib/summaries-state.ts). */
  state?: SummariesLiveState;
  /** Delegate's offer for the summary line's model lists (default: GET /api/settings/delegate/options). */
  readDelegateOptions?: () => Promise<DelegateOptions>;
  /** The model policy read when the tab opens (default: ensureModelPolicy). */
  readPolicy?: () => Promise<unknown>;
  /** Called with each of the screen's forms (default: joinFooter, the footer's save-all and close-hold). */
  join?: (form: FormBinding<any>) => void;
  /** Called when the tab opens (default: nothing; the page clears a named state's override). */
  reset?: () => void;
}

/** The live Summaries screen: its two forms, the action, the fact and the reads beside its forms. */
export interface SummariesLive {
  summariesForm: FormBinding<any>;
  titlesForm: FormBinding<any>;
  /** Delegate's offer for the summary line's model lists (Check Again reads it afresh). */
  loadDelegateOptions(): Promise<void>;
  /** Shorten Long Titles (SUM-028, SUM-030): a one-shot outside the saved form, acting at once. */
  shortenAction: ReturnType<typeof createAction>;
  /** The Long titles fact (SUM-029): the dry-run count, and after a press the "Shortened …" line before it. */
  longTitlesFact: FactHandle;
  /** Run the Shorten press: count while it runs ("Shortening <n> titles…"), then reload the count (SUM-028). */
  pressShorten(): Promise<void>;
  /** What the tab reads when it opens: both forms, Delegate's offer, the model policy. */
  open(): Promise<void>;
}

/**
 * The live Summaries screen in one DOM-free factory: the same two forms, action, fact, state writes and reads on
 * open the page shows, over injected transport, cells, state and outside calls. The page calls it with the app's
 * transport, Solid cells and its state port; the tests call it with a fake server and a fresh state, so breaking
 * any live read, action or state write makes a test go red (desk 2 V4, the Notifications N3 pattern).
 */
export function createSummariesLive(deps: SummariesLiveDeps): SummariesLive {
  const state = deps.state ?? summariesLiveState;
  const { transport, cells } = deps;
  /** The mount the live state belongs to: opening the tab again starts a new one, so a late answer writes nothing. */
  let generation = 0;

  let forms: readonly FormBinding<any>[] = [];
  const summariesForm = createForm(SUMMARY_LINE_FORM, transport, cells, SUMMARIES_FORM_OPTIONS(SUMMARY_LINE_FORM, () => forms));
  const titlesForm = createForm(SESSION_TITLES_FORM, transport, cells, SUMMARIES_FORM_OPTIONS(SESSION_TITLES_FORM, () => forms));
  forms = [summariesForm, titlesForm];
  const join = deps.join ?? joinFooter;
  join(summariesForm);
  join(titlesForm);

  /** Delegate's offer for the summary line's model lists (Check Again reads it afresh). */
  const loadDelegateOptions = async (): Promise<void> => {
    const read = deps.readDelegateOptions ?? getDelegateOptions;
    state.setOptionsLoading(true);
    state.setOptionsError(false);
    try {
      state.setDelegateOptions(await read());
    } catch {
      state.setOptionsError(true);
    } finally {
      state.setOptionsLoading(false);
    }
  };

  /** The Long titles fact (SUM-029): the dry-run count, and after a press the "Shortened …" line before it. */
  const longTitlesFact: FactHandle = createFact(
    SUMMARIES["summaries.long-titles"],
    async (t) => {
      const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: { dryRun: true } });
      // A dry run that can't answer leaves the count unknown: the button waits, and no line is claimed.
      if (!a.ok) return null;
      state.setLongCount(a.body.results.length);
      const count = shortenCountLine(a.body.results.length);
      const done = state.shortenDone();
      return done ? `${done} ${count}` : count;
    },
    transport,
    cells,
    { failed: "Couldn't count the long titles." },
  );

  /**
   * Shorten Long Titles (SUM-028, SUM-030): a one-shot outside the saved form, acting at once. A press renames this
   * host's long automatic, Overseer and older titles with the saved models; its result sets the done line and
   * re-reads the count. Its failure is the screen's own error state, cleared when the tab opens again.
   */
  const shortenAction = createAction(
    SUMMARIES["summaries.shorten-titles"],
    async (t) => {
      const g = generation;
      state.setShortenError(null);
      const a = await route<AutoTitleResponse>(t, "/api/sessions/shorten-titles", { method: "POST", body: {} });
      if (!a.ok) {
        if (g === generation) state.setShortenError(a.message);
        return { status: a.outcome, message: a.message, partial: false, ...(a.status ? { http: a.status } : {}) };
      }
      if (g === generation) {
        state.setShortenDone(shortenDoneLine(a.body.results));
        await longTitlesFact.reload();
      }
      return { status: "saved", notes: [] };
    },
    transport,
    cells,
  );

  /** Run the Shorten press: count while it runs ("Shortening <n> titles…"), then reload the count (SUM-028). */
  const pressShorten = async (): Promise<void> => {
    if (shortenAction.running()) return;
    const n = state.longCount() ?? 0;
    if (n === 0) return;
    const g = generation;
    state.setShortening(n);
    try {
      await shortenAction.press(() => Promise.resolve(true));
    } finally {
      if (g === generation) state.setShortening(0);
    }
  };

  /**
   * What the tab reads when it opens, and the temporary state it clears there: when Settings is left or closed and
   * reopened, nothing of the last visit's press, count, done line, failure or offer may still show (desk 3).
   */
  const open = async (): Promise<void> => {
    generation++;
    deps.reset?.();
    state.setOptionsLoading(true);
    state.setOptionsError(false);
    state.setDelegateOptions(undefined);
    state.setLongCount(null);
    state.setShortening(0);
    state.setShortenDone(null);
    state.setShortenError(null);
    const policy = deps.readPolicy ?? (() => ensureModelPolicy());
    await Promise.all([
      summariesForm.load(),
      titlesForm.load(),
      loadDelegateOptions(),
      longTitlesFact.reload(),
      Promise.resolve()
        .then(() => policy())
        .catch(() => undefined),
    ]);
  };

  return { summariesForm, titlesForm, loadDelegateOptions, shortenAction, longTitlesFact, pressShorten, open };
}

/** The live screen the page draws: the app's transport, Solid cells, the live state, reads and footer. */
const live = createSummariesLive({
  transport: pageTransport,
  cells: solidCells,
  state: summariesLiveState,
  readDelegateOptions: getDelegateOptions,
  readPolicy: () => ensureModelPolicy(),
  join: joinFooter,
  reset: () => setSummariesOverride(null),
});

export const summariesForm = live.summariesForm;
export const titlesForm = live.titlesForm;
export const loadDelegateOptions = live.loadDelegateOptions;
export const shortenAction = live.shortenAction;
export const longTitlesFact = live.longTitlesFact;
export const pressShorten = live.pressShorten;
/** What the screen reads when its tab opens. */
export const openSummaries = live.open;
