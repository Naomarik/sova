import { onCleanup, onMount, Show, type JSX } from "solid-js";
import { namedModel } from "../../shared/fireworks";
import { DEFAULT_CAPS, defaultExplorer } from "../../shared/overseer-limits";
import type { FactBinding, EditorProps } from "../../shared/settings-kit";
import { OVERSEER } from "../../shared/settings/overseer";
import { liveDelegateOptions } from "../lib/claude-catalog";
import { tildePath } from "../lib/format";
import { overseerLive, overseerSource } from "../lib/overseer-draft";
import { EXPLORER_NEEDS, NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE, runningNowLine } from "../lib/overseer-form";
import type { OverseerSource } from "../lib/overseer-screen";
import { keyHint } from "../commands/keys";
import { PAGE } from "../lib/settings-pages/overseer";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { QuickActionsEditor } from "./overseer-quick-actions";
import { Banner, CopyButton } from "./ui";
import "./OverseerSettings.css";

/** The words Overseer's form banners are said in (OVR-003, OVR-007). */
export const OVERSEER_WORDS: FormWords = {
  readFailed: "Couldn't load the Overseer settings.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the Overseer settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/** "Now: <running> of <limit> running." — the form's live line, of the typed limit or the saved one while it isn't a whole number (OVR-021). */
const runningNowText = (source: OverseerSource): string | null => {
  const a = source.autonomy();
  if (!a) return null;
  const f = source.form().field("overseer.running-at-once");
  const saved = (f.saved() as number | undefined) ?? DEFAULT_CAPS.concurrentSessions;
  return runningNowLine(a.running, f.text(), saved);
};

/**
 * Overseer's own parts that save nothing, by the page's view names, over one source: the live source on the page,
 * or a named state's stand-in (R1's render check draws the same factory over its snapshot).
 */
export function makeOverseerViews(source: OverseerSource): Readonly<Record<string, () => JSX.Element>> {
  /** The lead line: today's two sentences, the key clause only while a key is bound (OVR-001). */
  const Intro = () => {
    const key = () => keyHint("overseer.open");
    return (
      <p class="settings-intro" data-item="frame:overseer#intro">
        The Overseer watches every session and acts on them for you. Open it with the eye beside the session search{key() ? `, or ${key()}` : ""}.
      </p>
    );
  };

  const LimitsAbout = () => (
    <p class="field-hint settings-delegate-desc" data-item="overseer.running-at-once#about">
      Before acting, the Overseer checks these. When one is reached it stops and asks you instead. "Per message" counts restart each time you message it.
    </p>
  );

  const PairHeading = () => (
    <h4 class="overseer-subhead" data-item="overseer.pair-notes#heading">
      Between paired chats
    </h4>
  );

  const QuickAbout = () => (
    <p class="field-hint settings-delegate-desc" data-item="overseer.quick-actions#about">
      The Quick Actions button in the Overseer's composer foot lists these. Picking one sends its prompt.
    </p>
  );

  /** The two notes refusals under the box (OVR-008, OVR-046): a clash when the Overseer rewrote the notes, and the merged text over 8,000. */
  const NotesWarnings = () => (
    <>
      <Show when={source.notesIssue() === "clash"}>
        <p class="field-error" role="alert" data-item="overseer.notes#clash">
          {NOTES_CONFLICT_MESSAGE}
        </p>
      </Show>
      <Show when={source.notesIssue() === "over-limit"}>
        <p class="field-error" role="alert" data-item="overseer.notes#over-limit">
          {NOTES_TOO_LONG_MESSAGE}.
        </p>
      </Show>
    </>
  );

  const ExplorerAbout = () => (
    <p class="field-hint settings-delegate-desc" data-item="overseer.explorer#about">
      When you keep working on an idea, the Overseer can launch an agent to plan it with you. It reads, never edits a repository, and reports back to the Overseer.
    </p>
  );

  /** While the backends load, or when they couldn't: the explorer's saved choice names what it keeps (OVR-050). */
  const ExplorerLoading = () => {
    const saved = () => {
      const v = source.form().field("overseer.explorer").value() ?? defaultExplorer();
      return { backend: v.backend, model: v.model, effort: v.effort };
    };
    return (
      <Show when={source.explorerLoading()}>
        {(s) => (
          <p class="field-hint" data-item="overseer.explorer#loading">
            {s() === "loading" ? (
              "Loading the backends…"
            ) : (
              <>
                Couldn't load the backends. Saved: <code>{saved().backend}</code> · <code>{namedModel(saved().model)}</code> · {saved().effort}.
              </>
            )}
          </p>
        )}
      </Show>
    );
  };

  /** "Couldn't check which models are offered." with Check Again (OVR-049). */
  const ExplorerUnchecked = () => (
    <Show when={source.explorerUnchecked()}>
      <div data-item="overseer.explorer#options-unchecked">
        <Banner
          tone="warn"
          title="Couldn't check which models are offered."
          body="Your saved choice stays, marked not verified."
          action={
            <button type="button" class="button button-sm overseer-check-again" onClick={() => source.retryOptions()}>
              Check Again
            </button>
          }
        />
      </div>
    </Show>
  );

  /** "The idea explorer needs a model and an effort." holds Save; today's screen draws it under the explorer row (OVR-051). */
  const ExplorerNeeds = () => (
    <Show when={source.explorerNeeds()}>
      <p class="field-error" role="alert" data-item="overseer.explorer#needs-model">
        {EXPLORER_NEEDS}
      </p>
    </Show>
  );

  /** "Stored in <path>." with Copy Path beside it, once the form has read (OVR-010). */
  const StoredIn = () => {
    const path = () => {
      const file = source.info()?.file;
      return file ? tildePath(file, home()) : "…";
    };
    const form = () => source.form();
    return (
      <div class="settings-delegate-file overseer-stored-in" data-item="frame:overseer#stored-in">
        <span>
          Stored in <code>{path()}</code>.
        </span>
        <Show when={form().loaded() && !form().saving()}>
          <CopyButton label="Copy Path" text={() => path()} onCopy={(t) => copyText(t, "Copied the path.")} />
        </Show>
      </div>
    );
  };

  return {
    intro: Intro,
    "limits-about": LimitsAbout,
    "pair-heading": PairHeading,
    "quick-about": QuickAbout,
    "notes-warnings": NotesWarnings,
    "explorer-about": ExplorerAbout,
    "explorer-loading": ExplorerLoading,
    "explorer-unchecked": ExplorerUnchecked,
    "explorer-needs": ExplorerNeeds,
    "stored-in": StoredIn,
  };
}

/** Overseer's read-only facts, by declaration id, over one source. */
export function makeOverseerFacts(source: OverseerSource): Readonly<Record<string, FactBinding>> {
  return {
    "overseer.running-now": {
      decl: OVERSEER["overseer.running-now"],
      text: () => runningNowText(source),
      loading: () => false,
      error: () => null,
    },
  };
}

/** Overseer's own parts that save nothing, by the page's view names (the live page's views). */
export const OVERSEER_VIEWS: Readonly<Record<string, () => JSX.Element>> = makeOverseerViews(overseerSource);

/** Overseer's read-only facts, by declaration id. */
export const OVERSEER_FACTS: Readonly<Record<string, FactBinding>> = makeOverseerFacts(overseerSource);

/** Overseer's bespoke editors, by the page's editor names (gate G3). */
export const OVERSEER_EDITORS: Readonly<Record<string, (props: EditorProps<any>) => JSX.Element>> = {
  "quick-actions": QuickActionsEditor as (props: EditorProps<any>) => JSX.Element,
};

/**
 * Settings → Overseer (§app.settings-dialog/overseer): how forward the Overseer is, the model and thinking it runs
 * on, its limits, quick actions, standing notes and the advanced idea explorer, extra instructions and resume switch.
 * Drawn by the Settings kit from its page (src/lib/settings-pages/overseer.ts) over its one staged form
 * (src/lib/overseer-draft.ts); the quick actions are its G3 editor, the read-only lines its views. Read afresh each
 * time the screen opens: a clean form starts from what's saved, a form holding edits rebases on the read.
 */
export function OverseerSettingsSection() {
  // The idea explorer's worker row: the live model offer; its error drives Check Again's banner and refetch.
  const [workerOptions, { refetch: refetchWorkerOptions }] = liveDelegateOptions();
  overseerLive.setOptionsSource({
    failed: () => workerOptions.error != null,
    refetch: () => void refetchWorkerOptions(),
  });
  onMount(() => void overseerLive.open());
  onCleanup(() => {
    overseerLive.close();
    overseerLive.setOptionsSource(null);
  });
  return (
    <PageView
      page={PAGE}
      forms={[overseerLive.form]}
      words={OVERSEER_WORDS}
      views={OVERSEER_VIEWS}
      editors={OVERSEER_EDITORS}
      facts={OVERSEER_FACTS}
    />
  );
}

