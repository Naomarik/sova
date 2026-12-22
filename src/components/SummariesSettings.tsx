import { onCleanup, onMount, Show, type JSX } from "solid-js";
import { forBackgroundJobs } from "../../shared/antigravity";
import type { DelegateOptions, SummarizerChoice, SummarizerSettings } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FactBinding, FormBinding, FormStatus, ModelWords, RowCopy } from "../../shared/settings-kit";
import { shorteningLabel } from "../lib/auto-title";
import { liveDelegateOptions } from "../lib/claude-catalog";
import { tildePath } from "../lib/format";
import { modelPolicy } from "../lib/model-policy";
import { longTitlesFact, openSummaries, shortenAction, summariesForm, summariesOffer, titlesForm } from "../lib/summaries-draft";
import {
  delegateOptionsNow,
  longCountNow,
  optionsLoadingNow,
  policyNow,
  setSummariesModelList,
  shortenActionNow,
  shorteningNow,
  summariesInfoNow,
  titlesInfoNow,
} from "../lib/summaries-state";
import { PAGE, SUMMARIES_WORKER_WORDS } from "../lib/settings-pages/summaries";
import { FALLBACK_SWITCH, SUMMARY_FALLBACK_PART, SUMMARY_PRIMARY_PART } from "../lib/settings-forms/summaries";
import { summarizerIssue } from "../lib/summarizer-form";
import { home } from "../lib/ui-state";
import { PageView, type FormWords, type MultiFormWords, type OfferRead } from "./form/page";
import { rowBusy, SwitchRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { ModelWorkerBackgroundRow as ModelWorkerRow, MODEL_WORKER_BACKGROUND_DRAWER as MODEL_WORKER_ROW_DRAWER } from "./form/model-worker-background";
import { RESET_ITEM_DRAWER } from "./form/reset-button";
import { StoredIn } from "./form/stored-in";
import { Banner } from "./ui";
import { sentence } from "../lib/sentence";
import "./SummariesSettings.css";

/** The screen's live offer read (Kit item 107): the shared model list's failure and the read again Check Again runs. */
export const SUMMARIES_OFFER: OfferRead = summariesOffer;

/** The words each form's failures are said in (SUM-005, SUM-013, SUM-018, SUM-027), and the page's one failed-read title (SUM-005). */
export const SUMMARIES_WORDS: MultiFormWords = Object.assign(
  (form: FormStatus): FormWords =>
    form.label === "Summaries"
      ? {
          readFailed: "Couldn't load the summary settings.",
          readUnchanged: "Nothing was changed.",
          saveFailed: "Couldn't save the summary model.",
          saveUnchanged: "Your saved choice is unchanged.",
        }
      : {
          readFailed: "Couldn't load the session title settings.",
          readUnchanged: "Nothing was changed.",
          saveFailed: "Couldn't save the session title settings.",
          saveUnchanged: "Your saved choice is unchanged.",
        },
  // Two forms on one page: one failed-read banner, titled in the Summary line's today's words (Kit item 85).
  { readFailedPage: "Couldn't load the summary settings." },
);

/** The summary line's file path, as today's tilde path (SUM-014). */
const summaryPath = (): string => {
  const file = summariesInfoNow()?.file;
  return file ? tildePath(file, home()) : "…";
};

/** The title file path, as today's tilde path (SUM-031). */
const titlesPath = (): string => {
  const file = titlesInfoNow()?.file;
  return file ? tildePath(file, home()) : "…";
};

/** The two section intros (SUM-001, SUM-015) and the policy marker: static, no form state. */
const SummaryIntro = () => (
  <>
    <p class="form-lead" data-item="frame:summaries#intro">
      A small model writes the line under each session's title as the session goes. Pick it, and a fallback for when it
      can't run. A change applies to sessions started afterwards, here and in pi in the terminal.
    </p>
    <p class="form-lead" data-item="frame:summaries#intro">
      This model also writes the merge queue's branch summaries.
    </p>
  </>
);

const TitlesIntro = () => (
  <p class="form-lead" data-item="frame:summaries#intro">
    A small model can name each session from what it became. The pencil on a section's heading names its unnamed sessions
    now; the switch below names new ones as they settle.
  </p>
);

/** SUM-032 is a property of the pickers (the global policy switch), not extra copy: the mark sits beside the rows. */
const TitlesPolicy = () => <span data-item="summaries.titles-primary#policy" hidden />;

/** The summary line's worker picker words: today's background words (Kit item 61) with master's fixed backend order
 * ["claude-code", "pi"] (Kit 165; master SummarizerSettings.tsx:31,212, parity SUM-010 "(Claude Code, pi)"). */
const SUMMARY_LINE_WORDS: ModelWords = { ...SUMMARIES_WORKER_WORDS, backends: ["claude-code", "pi"] };

/** The summary line's worker picker copy (Kit item 61): Backend + Model only, today's words, master's backend order. */
const SUMMARY_LINE_ROW_COPY: RowCopy<SummarizerChoice> = {
  picker: "worker",
  effort: false,
  offer: "background",
  words: SUMMARY_LINE_WORDS,
};

/** The fallback row: its legend "Fallback" repeats the Fallback switch's own label, so it is read aloud only and
 * "Fallback" is drawn once visibly (Kit 164; master Summary line's fallback SlotRow has no visible label). */
const SUMMARY_LINE_FALLBACK_ROW_COPY: RowCopy<SummarizerChoice> = { ...SUMMARY_LINE_ROW_COPY, hideLabel: true };

/** What a missing fallback means (SUM-011), under the switch while it is off. */
const SUMMARY_NO_FALLBACK = "No fallback: when the primary can't run, the line isn't updated until it can.";

/** One row's problem line (SUM-012), from summarizer-form.ts's own rules. */
function SummaryIssue(props: { slot: "Primary" | "Fallback"; issue: { tone: string; text: string } | null }) {
  return (
    <Show when={props.issue}>
      {(i) => (
        <p class={`summary-line-note settings-delegate-issue settings-delegate-issue-${i().tone}`} role="group" aria-label={props.slot} data-item="summaries.line-models#row-problems">
          {i().text}
        </p>
      )}
    </Show>
  );
}

/**
 * Summary line's G3 editor (SUM-003, SUM-006…SUM-012, SUM-014): the two-model chain in topic-outline.json, over the
 * composite's field binding. Backend and Model only (no Effort) on the kit's worker picker with the background offer
 * (Kit item 61, SUM-010); every change goes through the part's pick, or the fallback switch's part binding.
 */
export function SummaryLineEditor(props: EditorProps<"summaries.line-models">): JSX.Element {
  const field = props.fields["summaries.line-models"];
  const form = field.form as unknown as FormBinding<"summaries.line-models">;
  const primaryPart = props.part("summaries.line-models", SUMMARY_PRIMARY_PART);
  const fallbackPart = props.part("summaries.line-models", SUMMARY_FALLBACK_PART);
  const info = () => summariesInfoNow();
  const options = () => {
    const o = delegateOptionsNow();
    return o ? forBackgroundJobs(o) : undefined;
  };
  const policy = () => policyNow(modelPolicy());
  const draft = () => field.value();
  const builtIn = () => info()?.usingDefaults === true && !field.dirty();
  const path = () => summaryPath();
  const issue = (choice: SummarizerChoice | null | undefined, primary: SummarizerChoice | null) =>
    choice ? summarizerIssue(options(), policy(), choice, primary) : null;
  return (
    <fieldset class="editor" data-item="summaries.line-models" aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">Summary line</legend>
      <div class="form-stack">
        <Show when={info()?.unreadable}>
          {(reason) => (
            <div data-item="summaries.line-models#unreadable">
              <Banner
                tone="error"
                title="The summary settings file can't be read."
                body={`${sentence(reason())} Sessions use the built-in models until it's fixed, and saving here is off so the file isn't overwritten.`}
              />
            </div>
          )}
        </Show>
        <Show when={(info()?.beyond ?? 0) > 0}>
          <div data-item="summaries.line-models#beyond">
            <Banner
              tone="info"
              title={`Your file lists ${info()!.beyond} more ${info()!.beyond === 1 ? "model" : "models"} after these 2.`}
              body="They still run in order. A change here keeps only the 2 shown."
            />
          </div>
        </Show>
        <Show when={optionsLoadingNow()}>
          <p class="form-lead" role="status" data-item="summaries.line-models#checking">
            Checking which models each backend offers…
          </p>
        </Show>
        <Show when={draft()}>
          {(d) => (
            <>
              <div class="form-list">
                <div>
                  <ModelWorkerRow field={primaryPart} copy={SUMMARY_LINE_ROW_COPY} optionsFailed={props.offer?.failed() === true} retryOptions={props.offer?.retry} />
                  <SummaryIssue slot="Primary" issue={issue(d().primary, null)} />
                  <Show when={builtIn()}>
                    <p class="summary-line-note field-hint" data-item="summaries.line-models#built-in">
                      These are the built-in models.
                    </p>
                  </Show>
                </div>
                <div>
                  <SwitchRow field={form.part("summaries.line-models", FALLBACK_SWITCH)} copy={d().fallback ? undefined : { hint: SUMMARY_NO_FALLBACK }} />
                  <Show when={d().fallback}>
                    {(fallback) => (
                      <>
                        <ModelWorkerRow field={fallbackPart} copy={SUMMARY_LINE_FALLBACK_ROW_COPY} optionsFailed={props.offer?.failed() === true} retryOptions={props.offer?.retry} />
                        <SummaryIssue slot="Fallback" issue={issue(fallback(), d().primary)} />
                      </>
                    )}
                  </Show>
                </div>
              </div>
              <StoredIn
                screen="summaries"
                path={path()}
                after=", shared with pi in the terminal. Its other settings stay as they are."
                canCopy={field.form.loaded() && !field.form.saving()}
              />
            </>
          )}
        </Show>
      </div>
    </fieldset>
  );
}

/**
 * The Shorten button's binding as ButtonRow draws it: the view's own warning banner says a failed press's reason
 * (SUM-030, once), so ButtonRow's own error line is left out while press, running and disabled stay the real action's;
 * the real action is what PageView ends the visit with (endVisit clears its error).
 */
function shortenButtonBinding(action: ActionBinding): ActionBinding {
  return {
    decl: action.decl,
    press: (ask) => action.press(ask),
    running: () => action.running(),
    error: () => null,
    disabled: () => action.disabled(),
    asking: () => action.asking(),
    typed: () => action.typed(),
    input: (raw) => action.input(raw),
  };
}

/** Builds the screen's views over one pair of forms: the page's real ones, a factory's, or a named state's test forms
 * (`liveAction` the action the Long titles row draws when no named state overrides it, `fact` its count). */
export function screenOver(forms: readonly FormBinding<any>[], liveAction?: ActionBinding, fact: FactBinding = longTitlesFact) {
  const titles = () => forms.find((f) => f.label === "Session titles") ?? titlesForm;
  const titlesLoaded = () => {
    const f = titles();
    return f.loaded() && f.loadError() === null;
  };
  const views: Readonly<Record<string, () => JSX.Element>> = {
    "summary-intro": SummaryIntro,
    "titles-intro": TitlesIntro,
    "titles-policy": TitlesPolicy,
    "long-titles": () => {
      const action = () => shortenActionNow(liveAction ?? shortenAction);
      const running = () => shorteningNow() > 0 || action().running();
      const count = () => (fact.loading() ? "Reading…" : fact.text());
      const failure = () => action().error();
      return (
        <Show when={titlesLoaded()}>
          <div class="form-list" data-item="summaries.shorten-titles#block">
            <div class="form-row form-row-short" data-row="summaries.long-titles" data-item="summaries.long-titles" aria-busy={fact.loading() ? "true" : undefined}>
              <div class="form-row-text">
                <span class="form-row-label">{fact.decl.label}</span>
                {/* The count (and what the last press did) first, then what the button does (S1). */}
                <Show when={fact.error()} fallback={<Show when={count()}>{(line) => <span class="form-row-hint">{line()}</span>}</Show>}>
                  {(e) => (
                    <span class="field-error" role="alert">
                      {e()}
                    </span>
                  )}
                </Show>
                <span class="form-row-hint" data-item="summaries.long-titles#hint">
                  Renames automatic, Overseer and older titles with the saved models. Titles you typed are never changed.
                </span>
              </div>
              <div class="form-row-control">
                <ButtonRow
                  action={shortenButtonBinding(action())}
                  size="sm"
                  label={running() ? shorteningLabel(shorteningNow() || longCountNow() || 0) : "Shorten Long Titles"}
                />
              </div>
            </div>
          </div>
          <Show when={failure()}>
            {(e) => (
              <div data-item="summaries.shorten-titles#failed">
                <Banner tone="error" title="Couldn't shorten the titles." body={sentence(e().message)} />
              </div>
            )}
          </Show>
        </Show>
      );
    },
    "stored-in": () => (
      <Show when={titlesInfoNow() !== null}>
        <StoredIn
          screen="summaries"
          path={titlesPath()}
          after=". Each host names its own sessions with its own settings."
          canCopy={titles().loaded() && !titles().saving()}
        />
      </Show>
    ),
  };
  return { views };
}

const SCREEN = screenOver([summariesForm, titlesForm]);

/** Summaries' own parts that save nothing, by the page's view names. */
export const SUMMARIES_VIEWS = SCREEN.views;

/** Summaries' bespoke editors, by the page's editor names (gate G3). */
export const SUMMARIES_EDITORS = {
  "summary-line": (props: EditorProps<"summaries.line-models">) => SummaryLineEditor(props),
};

/** Summaries' read-only facts, by declaration id. */
export const SUMMARIES_FACTS: Readonly<Record<string, FactBinding>> = { "summaries.long-titles": longTitlesFact };

/**
 * The page's template values for the titles fallback's switch seed (Kit 163): the seed's `{backend}` is the primary
 * model row's backend in the draft now (master fallbackFor(primary, on)), so turning Fallback on starts it on the
 * primary's backend instead of the first Delegate backend.
 */
export const SUMMARIES_VALUES = {
  "summaries.titles-fallback": (_value: unknown): Readonly<Record<string, string>> => ({
    backend: (titlesForm.field("summaries.titles-primary") as unknown as { value(): { backend?: string } | undefined }).value()?.backend ?? "pi",
  }),
};

/** The page's declared actions handed to PageView, so its visit end clears the Shorten action's error (Kit 92/endVisit). */
export const SUMMARIES_ACTIONS: Readonly<Record<string, ActionBinding>> = { "summaries.shorten-titles": shortenAction };

/** The page's row drawers, in this screen's own chunk (Kit items 68/138/147/151/158/168): the slim worker model row for
 * the title rows and both Reset to Defaults buttons. */
export const SUMMARIES_ROW_DRAWERS = { modelWorker: MODEL_WORKER_ROW_DRAWER, reset: RESET_ITEM_DRAWER };

/**
 * Settings → Summaries (§app.settings-dialog/summaries): the models that write the summary line under each session's
 * title (topic-outline.json, shared with pi in the terminal) and the ones that name sessions (session-titles-settings.json,
 * one per host), with the sweep that names them. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/summaries.ts) over its two staged forms (summaries-draft.ts): the Summary line editor is the
 * screen's G3 editor over `summaries.line-models`, the Session titles rows are kit rows, and Long titles is
 * the screen's one row over the declared fact and action.
 */
export function SummariesSettings() {
  const [options, { refetch }] = liveDelegateOptions();
  setSummariesModelList({
    options: () => (options.error !== undefined ? undefined : options()),
    loading: () => options.loading,
    failed: () => options.error !== undefined,
    retry: () => void refetch(),
  });
  onCleanup(() => setSummariesModelList(null));
  onMount(() => void openSummaries());
  return (
    <PageView
      page={PAGE}
      forms={[summariesForm, titlesForm]}
      words={SUMMARIES_WORDS}
      views={SUMMARIES_VIEWS}
      editors={SUMMARIES_EDITORS}
      facts={SUMMARIES_FACTS}
      actions={SUMMARIES_ACTIONS}
      rowDrawers={SUMMARIES_ROW_DRAWERS}
      values={SUMMARIES_VALUES}
      offer={SUMMARIES_OFFER}
    />
  );
}

export { SUMMARIES_FORM_OPTIONS } from "../lib/summaries-draft";
