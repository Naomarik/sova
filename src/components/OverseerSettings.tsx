import { onCleanup, onMount, Show, type JSX } from "solid-js";
import { DEFAULT_CAPS } from "../../shared/overseer-limits";
import type { EditorProps, FormBinding, OfferRead } from "../../shared/settings-kit";
import { OVERSEER } from "../../shared/settings/overseer";
import { liveDelegateOptions } from "../lib/claude-catalog";
import { tildePath } from "../lib/format";
import { overseerLive, overseerSource } from "../lib/overseer-draft";
import {
  CAP_SETTING,
  EXPLORER_NEEDS,
  NOTES_CONFLICT_MESSAGE,
  NOTES_TOO_LONG_MESSAGE,
  capsChangedFromDefault,
  perMessageSummary,
  runningNowLine,
} from "../lib/overseer-form";
import type { OverseerSource } from "../lib/overseer-screen";
import { keyHint } from "../commands/keys";
import { PAGE } from "../lib/settings-pages/overseer";
import { copyText, home } from "../lib/ui-state";
import { PageView, type FormWords } from "./form/page";
import { FOLD_DRAWER } from "./form/fold";
import { GROUP_DRAWER } from "./form/group";
import { MODEL_THINKING_DRAWER } from "./form/model-thinking";
import { MODEL_WORKER_ROW_DRAWER } from "./form/model-worker";
import { NUMBER_ROW_DRAWER } from "./form/number-row";
import { RESET_ITEM_DRAWER } from "./form/reset-button";
import { QuickActionsEditor } from "./overseer-quick-actions";
import { CopyButton } from "./ui";

/** The words Overseer's form banners are said in (OVR-003, OVR-007). */
export const OVERSEER_WORDS: FormWords = {
  readFailed: "Couldn't load the Overseer settings.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the Overseer settings.",
  saveUnchanged: "Your saved settings are unchanged.",
  savePartial: "Your other changes were saved.",
};

/** "Now: <running> of <limit> running." — the form's live line, of the typed limit or the saved one while it isn't a whole number (OVR-021). */
const runningNowText = (source: OverseerSource, forms?: readonly FormBinding<any>[]): string | null => {
  const a = source.autonomy();
  if (!a) return null;
  const form = forms?.find((f) => (f.spec.settings as readonly string[]).includes("overseer.running-at-once")) ?? source.form();
  const f = form.field("overseer.running-at-once");
  const saved = (f.saved() as number | undefined) ?? DEFAULT_CAPS.concurrentSessions;
  return runningNowLine(a.running, f.text(), saved);
};

/** How many of the eight per-message limits differ from their defaults now (a cleared field counts). */
const capsChangedNow = (source: OverseerSource): number => {
  const form = source.form();
  const caps = Object.fromEntries(
    Object.entries(CAP_SETTING)
      .filter(([, key]) => key !== "concurrentSessions")
      .map(([id]) => [CAP_SETTING[id as keyof typeof CAP_SETTING], form.field(id as never).text()]),
  );
  const defaults = source.info()?.defaults?.caps ?? DEFAULT_CAPS;
  return capsChangedFromDefault(caps, defaults);
};

/**
 * Overseer's own parts that save nothing, by the page's view names, over one source: the live source on the page,
 * or a named state's stand-in (R1's render check draws the same factory over its snapshot).
 */
export function makeOverseerViews(source: OverseerSource): Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => JSX.Element>> {
  /** The lead line: today's two sentences, the key clause only while a key is bound (OVR-001); PageView draws the mark. */
  const Intro = () => {
    const key = () => keyHint("overseer.open");
    return <>The Overseer watches every session and acts on them for you. Open it with the eye beside the session search{key() ? `, or ${key()}` : ""}.</>;
  };

  const LimitsAbout = () => (
    <p class="field-hint settings-delegate-desc" data-item="overseer.running-at-once#about">
      Before acting, the Overseer checks these. When one is reached it stops and asks you instead. "Per message" counts restart each time you message it.
    </p>
  );

  /** Running at once's live line, drawn in the number row's after slot (OVR-021): no line while unreadable. */
  const RunningNow = (ctx: { forms: readonly FormBinding<any>[] }) => {
    const line = runningNowText(source, ctx.forms);
    return line === null ? null : <span data-item="overseer.running-now">{line}</span>;
  };

  /** The Per-message limits fold's live summary (OVR-022): "All at default" or "<n> changed from default". */
  const PerMessageSummary = () => {
    const text = perMessageSummary(capsChangedNow(source));
    return (
      <span data-item="overseer.sessions-created#fold" title={`Per-message limits — ${text}`}>
        {text}
      </span>
    );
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

  /**
   * The two notes refusals under the box (OVR-008, OVR-046): a clash when the Overseer rewrote the notes, and the
   * merged text over 8,000. On a real clash refusal the page's save-failed banner already carries the same sentence
   * (Kit page.tsx SaveLines), so the inline copy is drawn only when that banner does not carry it (one occurrence of
   * the sentence on a 409, as master; the mark stays for the named state it is checked in).
   */
  const NotesWarnings = () => (
    <>
      <Show when={source.notesIssue() === "clash" && source.form().error()?.message !== NOTES_CONFLICT_MESSAGE}>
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
    "running-now": RunningNow,
    "per-message-summary": PerMessageSummary,
    "pair-heading": PairHeading,
    "quick-about": QuickAbout,
    "notes-warnings": NotesWarnings,
    "explorer-about": ExplorerAbout,
    "explorer-needs": ExplorerNeeds,
    "stored-in": StoredIn,
  };
}

/** Overseer's own parts that save nothing, by the page's view names (the live page's views). */
export const OVERSEER_VIEWS: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => JSX.Element>> = makeOverseerViews(overseerSource);

/** Overseer's bespoke editors, by the page's editor names (gate G3). */
export const OVERSEER_EDITORS: Readonly<Record<string, (props: EditorProps<any>) => JSX.Element>> = {
  "quick-actions": QuickActionsEditor as (props: EditorProps<any>) => JSX.Element,
};

/**
 * Overseer's row drawers (Kit items 138/158/68/69/70/71/75b): the rows the shared page doesn't draw itself, imported
 * in the screen's own module so their code stays in this screen's chunk. Named in the R1 config too.
 */
export const OVERSEER_ROW_DRAWERS = {
  modelThinking: MODEL_THINKING_DRAWER,
  modelWorker: MODEL_WORKER_ROW_DRAWER,
  number: NUMBER_ROW_DRAWER,
  fold: FOLD_DRAWER,
  group: GROUP_DRAWER,
  reset: RESET_ITEM_DRAWER,
};

/**
 * The page's offer read over the worker row's shared options read (Kit 107/73): the couldn't-check banner and Check
 * Again follow the same live read the row lists from, once the form is read without a load error. The page and the
 * DOM test both build it here, so neither keeps a copy of the rule.
 */
export function makeOverseerOffer(source: Pick<OverseerSource, "form">, live: ReturnType<typeof liveDelegateOptions>): OfferRead {
  const [workerOptions, { refetch }] = live;
  return {
    failed: () => source.form().loaded() && source.form().loadError() === null && workerOptions.error !== undefined,
    retry: () => void refetch(),
  };
}

/**
 * Settings → Overseer (§app.settings-dialog/overseer): how forward the Overseer is, the model and thinking it runs
 * on, its limits, quick actions, standing notes and the advanced idea explorer, extra instructions and resume switch.
 * Drawn by the Settings kit from its page (src/lib/settings-pages/overseer.ts) over its one staged form
 * (src/lib/overseer-draft.ts); the quick actions are its G3 editor, the read-only lines its views. Read afresh each
 * time the screen opens: a clean form starts from what's saved, a form holding edits rebases on the read.
 */
export function OverseerSettingsSection() {
  // The worker row's live options read is shared with the page's offer read (src/lib/claude-catalog.ts): one GET.
  const offer = makeOverseerOffer(overseerSource, liveDelegateOptions());
  onMount(() => void overseerLive.open());
  onCleanup(() => overseerLive.close());
  // A blocking problem inside Advanced (the explorer needs a model and an effort) opens the folded section, as today
  // (OVR-006); the kit's folds open by themselves for a field's own problem (a limit box, extra instructions).
  const openFolds = () => (overseerSource.explorerNeeds() ? ["advanced"] : []);
  return (
    <PageView
      page={PAGE}
      forms={[overseerLive.form]}
      words={OVERSEER_WORDS}
      views={OVERSEER_VIEWS}
      editors={OVERSEER_EDITORS}
      rowDrawers={OVERSEER_ROW_DRAWERS}
      offer={offer}
      openFolds={openFolds()}
    />
  );
}
