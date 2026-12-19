import { createEffect, createResource, onCleanup, onMount, Show, type JSX } from "solid-js";
import { namedModel } from "../../shared/fireworks";
import { DEFAULT_CAPS, defaultExplorer } from "../../shared/overseer-limits";
import type { FactBinding, EditorProps } from "../../shared/settings-kit";
import { OVERSEER } from "../../shared/settings/overseer";
import { getDelegateSettings, getOverseerAutonomy } from "../lib/api";
import { liveDelegateOptions } from "../lib/claude-catalog";
import { tildePath } from "../lib/format";
import { loadOverseerInfo, overseerForm } from "../lib/overseer-draft";
import { EXPLORER_NEEDS, NOTES_CONFLICT_MESSAGE, NOTES_TOO_LONG_MESSAGE, runningNowLine } from "../lib/overseer-form";
import { keyHint } from "../commands/keys";
import { pollReads } from "../lib/request-gate";
import { PAGE } from "../lib/settings-pages/overseer";
import {
  overseerAutonomyNow,
  overseerDelegateFailedNow,
  overseerDelegateLoadingNow,
  overseerDelegateOptionsFailedNow,
  overseerInfoNow,
  overseerOverride,
  retryOverseerOptions,
  setOverseerAutonomy,
  setOverseerDelegateFailed,
  setOverseerDelegateLoading,
  setOverseerDelegateOptions,
  setOverseerDelegateOptionsFailed,
  setOverseerOptionsRetry,
  setOverseerOverride,
} from "../lib/overseer-state";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { QuickActionsEditor } from "./overseer-quick-actions";
import { Banner, CopyButton } from "./ui";

/** The words Overseer's form banners are said in (OVR-003, OVR-007). */
export const OVERSEER_WORDS: FormWords = {
  readFailed: "Couldn't load the Overseer settings.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the Overseer settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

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

/** "Now: <running> of <limit> running." — the form's live line, of the typed limit or the saved one while it isn't a whole number (OVR-021). */
const runningNowText = (): string | null => {
  const a = overseerAutonomyNow();
  if (!a) return null;
  const f = overseerForm.field("overseer.running-at-once");
  const saved = (f.saved() as number | undefined) ?? DEFAULT_CAPS.concurrentSessions;
  return runningNowLine(a.running, f.text(), saved);
};

/** Overseer's read-only facts, by declaration id. */
export const OVERSEER_FACTS: Readonly<Record<string, FactBinding>> = {
  "overseer.running-now": { decl: OVERSEER["overseer.running-now"], text: runningNowText, loading: () => false, error: () => null },
};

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
const NotesWarnings = () => {
  const issue = () => {
    const o = overseerOverride();
    if (o && Object.hasOwn(o, "notesIssue")) return o.notesIssue ?? null;
    const err = overseerForm.error()?.message;
    return err === NOTES_CONFLICT_MESSAGE ? "clash" : err === NOTES_TOO_LONG_MESSAGE ? "over-limit" : null;
  };
  return (
    <>
      <Show when={issue() === "clash"}>
        <p class="field-error" role="alert" data-item="overseer.notes#clash">
          {NOTES_CONFLICT_MESSAGE}
        </p>
      </Show>
      <Show when={issue() === "over-limit"}>
        <p class="field-error" role="alert" data-item="overseer.notes#over-limit">
          {NOTES_TOO_LONG_MESSAGE}.
        </p>
      </Show>
    </>
  );
};

const ExplorerAbout = () => (
  <p class="field-hint settings-delegate-desc" data-item="overseer.explorer#about">
    When you keep working on an idea, the Overseer can launch an agent to plan it with you. It reads, never edits a repository, and reports back to the Overseer.
  </p>
);

/** While the backends load, or when they couldn't: the explorer's saved choice names what it keeps (OVR-050). */
const ExplorerLoading = () => {
  const state = () => {
    const o = overseerOverride();
    if (o && Object.hasOwn(o, "explorerLoading")) return o.explorerLoading ?? null;
    if (overseerDelegateFailedNow()) return "failed";
    if (overseerDelegateLoadingNow()) return "loading";
    return null;
  };
  const saved = () => {
    const o = overseerOverride();
    if (o?.explorerSaved) return o.explorerSaved;
    const v = overseerForm.field("overseer.explorer").value() ?? defaultExplorer();
    return { backend: v.backend, model: v.model, effort: v.effort };
  };
  return (
    <Show when={state()}>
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
const ExplorerUnchecked = () => {
  const show = () => {
    const o = overseerOverride();
    if (o && Object.hasOwn(o, "explorerUnchecked")) return o.explorerUnchecked === true;
    return overseerDelegateOptionsFailedNow();
  };
  return (
    <Show when={show()}>
      <div data-item="overseer.explorer#options-unchecked">
        <Banner
          tone="warn"
          title="Couldn't check which models are offered."
          body="Your saved choice stays, marked not verified."
          action={
            <button type="button" class="button button-sm" onClick={() => retryOverseerOptions()}>
              Check Again
            </button>
          }
        />
      </div>
    </Show>
  );
};

/** "The idea explorer needs a model and an effort." holds Save; today's screen draws it under the explorer row (OVR-051). */
const ExplorerNeeds = () => {
  const show = () => {
    const o = overseerOverride();
    if (o && Object.hasOwn(o, "explorerNeeds")) return o.explorerNeeds === true;
    return (overseerForm.problem() ?? "").includes(EXPLORER_NEEDS);
  };
  return (
    <Show when={show()}>
      <p class="field-error" role="alert" data-item="overseer.explorer#needs-model">
        {EXPLORER_NEEDS}
      </p>
    </Show>
  );
};

/** "Stored in <path>." with Copy Path beside it, once the form has read (OVR-010). */
const StoredIn = () => {
  const path = () => {
    const file = overseerInfoNow()?.file;
    return file ? tildePath(file, home()) : "…";
  };
  return (
    <div class="settings-delegate-file overseer-stored-in" data-item="frame:overseer#stored-in">
      <span>
        Stored in <code>{path()}</code>.
      </span>
      <Show when={overseerForm.loaded() && !overseerForm.saving()}>
        <CopyButton label="Copy Path" text={() => path()} onCopy={(t) => copyText(t, "Copied the path.")} />
      </Show>
    </div>
  );
};

/** Overseer's own parts that save nothing, by the page's view names. */
export const OVERSEER_VIEWS: Readonly<Record<string, () => JSX.Element>> = {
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
  // The idea explorer's worker row: Delegate's backends and the live model offer.
  const [backends] = createResource(getDelegateSettings);
  const [workerOptions, { refetch: refetchWorkerOptions }] = liveDelegateOptions();
  createEffect(() => {
    setOverseerDelegateLoading(backends.state !== "ready" && backends.state !== "errored");
    setOverseerDelegateFailed(backends.error != null);
  });
  createEffect(() => {
    setOverseerDelegateOptionsFailed(workerOptions.error != null);
  });

  onMount(() => {
    setOverseerOverride(null);
    void overseerForm.load();
    void loadOverseerInfo();
    setOverseerOptionsRetry(() => void refetchWorkerOptions());
    // Running at once's live line: read on open and every 15 s while the tab is open; no line while it can't be read.
    const readAutonomy = () => void getOverseerAutonomy().then(setOverseerAutonomy, () => setOverseerAutonomy(null));
    readAutonomy();
    const poll = pollReads();
    const timer = setInterval(
      () =>
        void poll.run(() => getOverseerAutonomy()).then(
          (a) => {
            if (a) setOverseerAutonomy(a);
          },
          () => setOverseerAutonomy(null),
        ),
      15_000,
    );
    onCleanup(() => {
      poll.stop();
      clearInterval(timer);
      setOverseerOptionsRetry(null);
      setOverseerOverride(null);
    });
  });
  return (
    <PageView page={PAGE} forms={[overseerForm]} words={OVERSEER_WORDS} views={OVERSEER_VIEWS} editors={OVERSEER_EDITORS} facts={OVERSEER_FACTS} />
  );
}
