import { For, onMount, Show, type JSX } from "solid-js";
import { forBackgroundJobs } from "../../shared/antigravity";
import type { DelegateOptions, SummarizerSettings } from "../../shared/protocol";
import type { EditorProps, FactBinding, FormBinding, PartSpec } from "../../shared/settings-kit";
import { shorteningLabel } from "../lib/auto-title";
import { tildePath } from "../lib/format";
import { ensureModelPolicy, modelPolicy } from "../lib/model-policy";
import { loadDelegateOptions, longTitlesFact, pressShorten, shortenAction, summariesForm, titlesForm } from "../lib/summaries-draft";
import { delegateOptionsNow, longCountNow, optionsErrorNow, optionsLoadingNow, policyNow, setSummariesOverride, shortenErrorNow, shorteningNow, summariesInfoNow, titlesInfoNow } from "../lib/summaries-state";
import { PAGE } from "../lib/settings-pages/summaries";
import { summarizerIssue } from "../lib/summarizer-form";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords, type PageWords } from "./form/page";
import { readLineId, rowBusy, SwitchRow } from "./form/rows";
import { Banner, CopyButton } from "./ui";
import { sentence } from "./WorkerSlotRow";

/** The words each form's failures are said in (SUM-005, SUM-013, SUM-018, SUM-027). */
export const SUMMARIES_WORDS: PageWords = (form): FormWords =>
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
      };

/** The summary line's Fallback switch: a part of the composite, on adds a row starting on the primary's backend. */
const FALLBACK_SWITCH: PartSpec<SummarizerSettings, boolean> = {
  key: "fallback-on",
  label: "Fallback",
  kind: "switch",
  read: (whole) => whole?.fallback != null,
  toValue: (whole, on) => {
    const primary = whole?.primary ?? { backend: "pi" as const, model: "" };
    return { primary, fallback: on ? { backend: primary.backend, model: "" } : null };
  },
};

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
    <p class="settings-intro" data-item="frame:summaries#intro">
      A small model writes the line under each session's title as the session goes. Pick it, and a fallback for when it
      can't run. A change applies to sessions started afterwards, here and in pi in the terminal.
    </p>
    <p class="settings-intro" data-item="frame:summaries#intro">
      This model also writes the merge queue's branch summaries.
    </p>
  </>
);

const TitlesIntro = () => (
  <p class="settings-intro" data-item="frame:summaries#intro">
    A small model can name each session from what it became. The pencil on a section's heading names its unnamed sessions
    now; the switch below names new ones as they settle.
  </p>
);

/** SUM-032 is a property of the pickers (the global policy switch), not extra copy: the mark sits beside the rows. */
const TitlesPolicy = () => <span data-item="summaries.titles-primary#policy" hidden />;

/**
 * A summary line row's problem line (SUM-012), from summarizer-form.ts's own rules. The rows' Backend and Model
 * pickers wait on Kit item 61 (a worker picker without Effort that takes these option words); the words stay here,
 * computed from the same helpers the picker will read.
 */
function SummaryIssues(props: {
  draft: SummarizerSettings;
  options: DelegateOptions | undefined;
  policy: ReturnType<typeof modelPolicy>;
}) {
  const primary = () => summarizerIssue(props.options, props.policy, props.draft.primary, null);
  const fallback = () => (props.draft.fallback ? summarizerIssue(props.options, props.policy, props.draft.fallback, props.draft.primary) : null);
  return (
    <>
      <Show when={primary()}>
        {(i) => (
          <p class={`settings-delegate-issue settings-delegate-issue-${i().tone}`} role="group" aria-label="Primary" data-item="summaries.line-models#row-problems">
            {i().text}
          </p>
        )}
      </Show>
      <Show when={fallback()}>
        {(i) => (
          <p class={`settings-delegate-issue settings-delegate-issue-${i().tone}`} role="group" aria-label="Fallback" data-item="summaries.line-models#row-problems">
            {i().text}
          </p>
        )}
      </Show>
    </>
  );
}

/**
 * Summary line's G3 editor (SUM-003, SUM-006…SUM-012, SUM-014): the two-model chain in topic-outline.json, over the
 * composite's field binding. Backend and Model only (no Effort): the topic-outline extension's summarizers take no
 * effort. Nothing here holds a copy of a value: every change goes through the field's pick, or the fallback switch's
 * part binding.
 */
export function SummaryLineEditor(props: EditorProps<"summaries.line-models">): JSX.Element {
  const field = props.fields["summaries.line-models"];
  const form = field.form as unknown as FormBinding<"summaries.line-models">;
  const info = () => summariesInfoNow();
  const options = () => {
    const o = delegateOptionsNow();
    return o ? forBackgroundJobs(o) : undefined;
  };
  const policy = () => policyNow(modelPolicy());
  const draft = () => field.value();
  const builtIn = () => info()?.usingDefaults === true && !field.dirty();
  const path = summaryPath;
  return (
    <fieldset class="field settings-delegate-profile" data-item="summaries.line-models" aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">Summary line</legend>
      <Show when={builtIn()}>
        <span class="field-hint" data-item="summaries.line-models#built-in">
          These are the built-in models.
        </span>
      </Show>
      <Show when={info()?.unreadable}>
        {(reason) => (
          <div data-item="summaries.line-models#unreadable">
            <Banner
              tone="error"
              title="The summary settings file can't be read."
              body={`${sentence(reason())} Sessions use the built-in models until it's fixed, and saving here is off so the file isn't overwritten.`}
            />
            <p class="field-hint">Summaries can't be saved: its file can't be read.</p>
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
        <p class="settings-intro" role="status" data-item="summaries.line-models#checking">
          Checking which models each backend offers…
        </p>
      </Show>
      <Show when={optionsErrorNow()}>
        <div data-item="summaries.line-models#options-unchecked">
          <Banner
            tone="warn"
            title="Couldn't check which models are offered."
            body="Your saved choices stay, marked not verified."
            action={
              <button type="button" class="button button-sm" disabled={field.disabled() !== null} onClick={() => void loadDelegateOptions()}>
                Check Again
              </button>
            }
          />
        </div>
      </Show>
      <Show when={draft()}>
        {(d) => (
          <>
            {/* PENDING KIT item 61: the Backend + Model rows (worker picker without Effort, taking our option words). */}
            <SummaryIssues draft={d()} options={options()} policy={policy()} />
            <SwitchRow field={form.part("summaries.line-models", FALLBACK_SWITCH)} />
            <Show when={d().fallback === null}>
              <p class="field-hint">No fallback: when the primary can't run, the line isn't updated until it can.</p>
            </Show>
            <p class="settings-delegate-file" data-item="frame:summaries#stored-in">
              Stored in <code>{path()}</code>, shared with pi in the terminal. Its other settings stay as they are.{" "}
              <Show when={field.form.loaded() && !field.form.saving()}>
                <CopyButton label="Copy Path" text={path} onCopy={(t) => copyText(t, "Copied the path.")} />
              </Show>
            </p>
          </>
        )}
      </Show>
    </fieldset>
  );
}

/** Builds the screen's views over one pair of forms: the page's real ones, or a named state's test forms. */
export function screenOver(forms: readonly FormBinding<any>[]) {
  const titles = () => forms.find((f) => f.label === "Session titles") ?? titlesForm;
  const titlesLoaded = () => {
    const f = titles();
    return f.loaded() && f.loadError() === null;
  };
  const views: Readonly<Record<string, () => JSX.Element>> = {
    "summary-intro": SummaryIntro,
    "titles-intro": TitlesIntro,
    "titles-policy": TitlesPolicy,
    "shorten-titles": () => {
      const running = () => shorteningNow() > 0 || shortenAction.running();
      const count = () => longCountNow();
      const error = () => snapshotError();
      return (
        <Show when={titlesLoaded()}>
          <div class="field">
            <div>
              <button
                type="button"
                class="button button-sm"
                data-item="summaries.shorten-titles"
                disabled={running() || !count()}
                aria-busy={running() ? "true" : undefined}
                aria-describedby="session-titles-shorten-hint"
                onClick={() => void pressShorten()}
              >
                {running() ? shorteningLabel(shorteningNow() || count() || 0) : "Shorten Long Titles"}
              </button>
            </div>
            <Show when={error()}>
              {(e) => (
                <div data-item="summaries.shorten-titles#failed">
                  <Banner tone="error" title="Couldn't shorten the titles." body={sentence(e())} />
                </div>
              )}
            </Show>
            <span id="session-titles-shorten-hint" hidden>
              Long titles on this host
            </span>
          </div>
        </Show>
      );
    },
    "stored-in": () => (
      <Show when={titlesInfoNow() !== null}>
        <p class="settings-delegate-file" data-item="frame:summaries#stored-in">
          Stored in <code>{titlesPath()}</code>. Each host names its own sessions with its own settings.{" "}
          <Show when={titles().loaded() && !titles().saving()}>
            <CopyButton label="Copy Path" text={titlesPath} onCopy={(t) => copyText(t, "Copied the path.")} />
          </Show>
        </p>
      </Show>
    ),
  };
  return { views };
}

/** The Shorten failure: a named state's, else the action's own error. */
function snapshotError(): string | null {
  return shortenErrorNow() ?? shortenAction.error()?.message ?? null;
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
 * Settings → Summaries (§app.settings-dialog/summaries): the models that write the summary line under each session's
 * title (topic-outline.json, shared with pi in the terminal) and the ones that name sessions (session-titles-settings.json,
 * one per host), with the sweep that names them. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/summaries.ts) over its two staged forms (summaries-draft.ts): the Summary line editor is the
 * screen's G3 editor over `summaries.line-models`, the Session titles rows are kit rows, and Shorten Long Titles and
 * the Long titles count are the screen's views over the declared action and fact.
 */
export function SummariesSettings() {
  onMount(() => {
    setSummariesOverride(null);
    void summariesForm.load();
    void titlesForm.load();
    void loadDelegateOptions();
    void ensureModelPolicy().catch(() => undefined);
  });
  return <PageView page={PAGE} forms={[summariesForm, titlesForm]} words={SUMMARIES_WORDS} views={SUMMARIES_VIEWS} editors={SUMMARIES_EDITORS} facts={SUMMARIES_FACTS} />;
}

export { SUMMARIES_FORM_OPTIONS } from "../lib/summaries-draft";
export { SUMMARIES_STATES } from "./SummariesSettings.states";
