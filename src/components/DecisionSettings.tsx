import { For, Show, type JSX } from "solid-js";
import type { DecisionKeyInfo } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FieldBinding, FormBinding } from "../../shared/settings-kit";
import { RECONCILE_DEFAULT } from "../../shared/decisions";
import {
  chainLine,
  jevChip,
  offeredSuggestions,
  probeLine,
  suggestionLabel,
  unansweredIssue,
  type DecisionDraft,
  type PlacedWarnings,
} from "../lib/decision-form";
import {
  DECISIONS_FORM_OPTIONS,
  decisionsForm,
  decisionsKeyForm,
  decisionsLive,
  decisionsPageActions,
  liveDecisionActions,
  liveDecisionSource,
} from "../lib/decisions-draft";
import { cancelKeyEdit, checkAgainOptions, createDecisionScreenWiring, createKeyAreaState, replaceKeyEdit, sourceOfForm, type DecisionSource } from "../lib/decisions-screen";
import { tildePath } from "../lib/format";
import { maskKey } from "../lib/provider-keys-row";
import { PAGE } from "../lib/settings-pages/decisions";
import { home } from "../lib/ui-state";
import { LIST_ROW_DRAWER } from "./form/list-row";
import { ModelWorkerRow as ModelRow } from "./form/model-worker";
import { PageView, type MultiFormWords } from "./form/page";
import { readingId, rowBusy, SwitchRow, TextRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { StoredIn as StoredInLine } from "./form/stored-in";
import { Banner, Chip } from "./ui";
import "./DecisionSettings.css";

/** The words Decisions' form banners are said in: the read and save failures in the screen's own words. */
export const DECISIONS_WORDS: MultiFormWords = {
  readFailed: "Couldn't load the decision settings.",
  readFailedPage: "Couldn't load the decision settings.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the decision settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

const stagedOf = (source: DecisionSource): FormBinding<any> => {
  const forms = source.forms();
  return (forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev")) as FormBinding<any> | undefined) ?? decisionsForm;
};

const keyFormOf = (source: DecisionSource): FormBinding<any> =>
  (source.forms().find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev-key")) as FormBinding<any> | undefined) ?? decisionsKeyForm;

/** The staged form's values as they stand (draft where edited, else saved), or null before it has read. */
function draftNow(source: DecisionSource): DecisionDraft | null {
  const f = stagedOf(source);
  const pick = <T,>(id: string): T | undefined => (f.field(id as never).value() ?? f.field(id as never).saved()) as T | undefined;
  const jev = pick<boolean>("decisions.jev");
  const attention = pick<boolean>("decisions.attention");
  const reconcile = pick<boolean>("decisions.reconcile");
  const labels = pick<boolean>("decisions.message-labels");
  const fallback = pick<DecisionDraft["fallback"]>("decisions.fallback");
  if (jev === undefined && attention === undefined && reconcile === undefined) return null;
  return {
    jev: { enabled: jev ?? true },
    fallback: fallback ?? null,
    features: {
      attention: attention ?? false,
      tags: false,
      reconcile: reconcile ?? RECONCILE_DEFAULT,
      ...(labels ? { messageLabels: true } : {}),
    },
  };
}

/** "Unavailable: …" while a feature switch is on and nobody can answer (DEC-036). */
function unanswered(source: DecisionSource): string | null {
  const i = source.info();
  const d = draftNow(source);
  return i && d ? unansweredIssue(d, i.key) : null;
}

/**
 * The last save's notes placed by section: the fallback's under its row (DEC-030), the features' under the switches
 * (DEC-037). Null before a save landed, and after an edit (the form's own `said()` is null then); notes that name
 * no section are the form's save notes and the page banner shows them (DEC-006).
 */
const placedNotes = (source: DecisionSource): PlacedWarnings | null => source.notes();

/** What happens to a key (DEC-017), under its row whether it is being typed or stored. */
const KEY_ABOUT = "Checked with Jev before it's stored, and kept on this machine only. Sova never shows it again.";

/** The three feature switches' hints (DEC-033…DEC-035), replaced by the Unavailable line while on and nobody can answer (DEC-036). */
const FEATURE_HINTS = {
  "decisions.attention":
    "After a turn, checks whether the reply waits on you (a decision, an approval or information) or says it is done without checking, notices a team gone quiet and whether a merge left work open, and marks the row. The Overseer and Needs you list them too.",
  "decisions.reconcile": "Compares decisions recorded in hand-off sessions and sends contradictions to whoever decides. Only the decision text is sent.",
  "decisions.message-labels":
    "Labels each message you type or dictate by what it asks for, and shows the time on each in the session's Time Spent tab. Only messages sent while this is on. The agent never sees a label.",
} as const;

// ---- Views: the read-only lines the page and the editors share ----

/**
 * The screen's views over one source: the live source on the page (DECISIONS_VIEWS below), or a named state's
 * stand-in (R1's render check draws the same factory over its snapshot).
 */
export function makeDecisionsViews(source: DecisionSource): Readonly<Record<string, () => JSX.Element>> {
  const JevAbout = () => (
    <p class="form-lead" data-item="decisions.jev#about">
      TypeSafe's classifier. Fast and cheap — about $0.0001 a check.
    </p>
  );

  const FallbackAbout = () => (
    <p class="form-lead" data-item="decisions.fallback#about">
      Answers when Jev is off or can't. Its provider bills it — a local model keeps every check on this machine.
    </p>
  );

  const FeaturesNotes = () => {
    const notes = () => placedNotes(source)?.features ?? [];
    return (
      <Show when={notes().length > 0 && !unanswered(source)}>
        <div class="form-stack">
          <For each={notes()}>{(w) => <Banner tone="warn" title={sentence(w)} />}</For>
        </div>
      </Show>
    );
  };

  const StoredIn = () => {
    const path = () => {
      const i = source.info();
      return i ? tildePath(i.file, home()) : "…";
    };
    const form = () => stagedOf(source);
    return (
      <StoredInLine screen="decisions" path={path()} after=". The key is stored separately, readable by you only." canCopy={form().loaded() && !form().saving()} />
    );
  };

  return {
    "jev-about": JevAbout,
    "fallback-about": FallbackAbout,
    "features-notes": FeaturesNotes,
    "stored-in": StoredIn,
  };
}

// ---- G3 editors: the key area and the fallback model's row ----

/**
 * The screen's bespoke editors over one live source: the editor of a form drawn over a named state's stand-in
 * resolves that stand-in through `sourceOfForm` (the form it was given), else reads the live source.
 */
export function makeDecisionsEditors(live: DecisionSource): Readonly<Record<string, (props: EditorProps<any>) => JSX.Element>> {
  /**
   * Use Jev and, under it in the same list, Jev's status line (DEC-010, DEC-011).
   */
  function JevEditor(props: EditorProps<"decisions.jev">) {
    const field = props.fields["decisions.jev"];
    const source = () => sourceOfForm(field.form, live);
    const chip = () => {
      const i = source().info();
      if (!i) return null;
      const enabled = field.value() ?? field.saved() ?? true;
      if (source().actions().saveKey.running() || keyFormOf(source()).saving()) return { word: "Checking", tone: undefined, fact: "Checking the key…" };
      return jevChip(enabled === true, i.key, i.chain.providers.find((p) => p.id === "jev"));
    };
    return (
      <div class="form-list">
        <SwitchRow field={field} />
        <div class="form-row form-row-short" data-item="decisions.jev-status#list">
          <div class="form-row-text" data-item="decisions.jev-status">
            <span class="form-row-label cluster">
              Jev <Show when={chip()}>{(c) => <Chip tone={c().tone}>{c().word}</Chip>}</Show>
            </span>
            <Show when={chip()}>{(c) => <span class="form-row-hint">{c().fact}</span>}</Show>
          </div>
        </div>
      </div>
    );
  }

  /** The three feature switches (DEC-033…DEC-035): while one is on and nobody can answer, its hint is the Unavailable line (DEC-036). */
  function FeaturesEditor(props: EditorProps<any>) {
    const fields = props.fields as {
      "decisions.attention": FieldBinding<boolean>;
      "decisions.reconcile": FieldBinding<boolean>;
      "decisions.message-labels": FieldBinding<boolean>;
    };
    const source = () => sourceOfForm(fields["decisions.attention"].form, live);
    const line = () => unanswered(source());
    const row = (id: keyof typeof FEATURE_HINTS, field: FieldBinding<boolean>) => {
      const on = () => (field.value() ?? field.saved()) === true;
      const replaced = () => on() && line() !== null;
      // The hint is a getter: the kit row reads it reactively as the switch or the chain changes.
      const copy = {
        get hint() {
          return replaced() ? line()! : FEATURE_HINTS[id];
        },
      };
      return (
        <div
          classList={{ "decisions-feature-unavailable": replaced() }}
          data-item={replaced() ? "decisions.chain#unavailable" : undefined}
        >
          <SwitchRow field={field} copy={copy} />
        </div>
      );
    };
    return (
      <div class="form-list">
        {row("decisions.attention", fields["decisions.attention"])}
        {row("decisions.reconcile", fields["decisions.reconcile"])}
        {row("decisions.message-labels", fields["decisions.message-labels"])}
      </div>
    );
  }

  /** The secret key area (DEC-012…DEC-021), outside the staged form: its field and buttons act at once. */
  function SecretKeyEditor(props: EditorProps<"decisions.jev-key">) {
    const field = props.fields["decisions.jev-key"];
    const source = () => sourceOfForm(field.form, live);
    const keyArea = createKeyAreaState(source());
    const editing = keyArea.editing;
    const setEditing = keyArea.setEditing;
    const key = (): DecisionKeyInfo | undefined => source().info()?.key;
    const env = () => key()?.source === "env";
    const present = () => key()?.present === true;
    const showBox = () => !env() && (!present() || editing());
    const saveAction = (): ActionBinding => source().actions().saveKey;
    const removeAction = (): ActionBinding => source().actions().removeKey;
    const keyForm = () => keyFormOf(source());
    const savingKey = () => saveAction().running() || keyForm().saving();
    const busy = () => savingKey() || removeAction().running();
    /** Test Decisions sits with the key's own buttons, whatever the key's state (DEC-022). */
    const TestButton = () => <ButtonRow action={source().actions().test} />;
    /** The key form's own failed save: the row says it under the box (`decisions.jev-key#failed`), once only. */
    const rowFailed = () => field.atOnce()?.state === "failed";
    /**
     * The refusal warning the screen draws itself (DEC-016): a named state's, or an action error the key row doesn't
     * already say. A form save that failed is said under the box by the row, never twice.
     */
    const refusal = (): string | null => {
      if (rowFailed()) return null;
      return saveAction().error()?.message ?? keyForm().error()?.message ?? null;
    };
    return (
      <div class="form-stack" role="group" aria-labelledby="decisions-key-name" data-item="decisions.jev-key" aria-busy={rowBusy(field)}>
        <span class="visually-hidden" id="decisions-key-name">Jev key</span>
        <Show when={env()}>
          <p class="form-lead" data-item="decisions.jev-key#from-env">
            The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here.
          </p>
        </Show>
        <Show when={showBox()}>
          <div data-item={rowFailed() ? "decisions.jev-key#refused" : undefined}>
            <div class="form-list" data-item="decisions.jev-key#enter">
              <TextRow
                field={field}
                copy={{ placeholder: "Paste a key", notes: { about: KEY_ABOUT } }}
              />
            </div>
          </div>
          <div class="form-actions">
            <ButtonRow action={saveAction()} />
            <Show when={present()}>
              <button
                type="button"
                class="button button-ghost"
                data-local="Cancel"
                data-item="decisions.jev-key#cancel"
                aria-describedby={readingId(field) || undefined}
                disabled={busy() || field.disabled() !== null}
                onClick={() => cancelKeyEdit(keyForm(), keyArea)}
              >
                Cancel
              </button>
            </Show>
            <TestButton />
          </div>
        </Show>
        <Show when={!showBox() && !env() && present()}>
          <div class="form-list">
            <div class="form-row">
              <div class="form-row-text">
                <span class="form-row-label">Jev key</span>
                <span class="form-row-hint" data-item="decisions.jev-key#about">
                  {KEY_ABOUT}
                </span>
              </div>
              <div class="form-row-control">
                <span class="form-row-value text-mono">{maskKey(key()?.last4)}</span>
              </div>
            </div>
          </div>
          <div class="form-actions">
            <Show when={removeAction().asking() === null}>
              <button
                type="button"
                class="button"
                data-local="Replace Key"
                data-item="decisions.jev-key#replace"
                aria-describedby={readingId(field) || undefined}
                disabled={busy() || field.disabled() !== null}
                onClick={() => replaceKeyEdit(keyForm(), keyArea)}
              >
                Replace Key
              </button>
            </Show>
            <ButtonRow action={removeAction()} look="destructive" />
            <Show when={removeAction().asking() === null}>
              <TestButton />
            </Show>
          </div>
        </Show>
        <Show when={env()}>
          <div class="form-actions">
            <TestButton />
          </div>
        </Show>
        <Show when={source().probe() || source().probeError()}>
          <p class={source().probe() ? "field-hint" : "field-error"} role="status" data-item="decisions.test#result">
            {source().probe() ? probeLine(source().probe()!) : sentence(source().probeError()!)}
          </p>
        </Show>
        <Show when={refusal()}>{(m) => <p class="field-error" role="alert" data-item="decisions.jev-key#refused">{m()}</p>}</Show>
      </div>
    );
  }

  /** The fallback model's choice, picker and its notes (DEC-024…DEC-031). */
  function FallbackEditor(props: EditorProps<"decisions.fallback">) {
    const field = props.fields["decisions.fallback"];
    const source = () => sourceOfForm(field.form, live);
    const choice = () => field.value() ?? null;
    const info = () => source().info();
    const options = () => source().options();
    const failed = () => source().optionsFailed();
    const notes = () => placedNotes(source())?.fallback ?? [];
    const refused = () => {
      const err = source().formError() ?? null;
      const v = choice();
      if (!err || !v || !err.message.startsWith("Fallback model:")) return null;
      const reason = err.message.replace(/^Fallback model:\s*/, "").replace(/\.$/, "");
      return `${sentence(reason)} Your saved fallback model is unchanged.`;
    };
    const suggestions = () => offeredSuggestions(info()?.suggestions ?? [], options(), failed());
    const chain = () => {
      const i = info();
      return i ? chainLine(i.settings, i.key, i.chain) : "";
    };
    return (
      <div class="form-list">
        {/* The choice, its pickers, and what is said about them: one row of the list. */}
        <div>
          <ModelRow
            field={field}
            copy={{ picker: "worker", hideLabel: true, none: { form: "select", none: { label: "None" }, some: { label: "A model" }, seed: { backend: "claude-code" } } }}
          />
          <Show when={choice() && failed()}>
            <div class="decisions-fallback-note" data-item="decisions.fallback#options-unchecked">
              <Banner
                tone="warn"
                title="Couldn't check which models are offered."
                body="Your saved choice stays, marked not verified."
                action={
                  <button type="button" class="button button-sm" data-local="Check Again" aria-describedby={readingId(field) || undefined} onClick={() => checkAgainOptions(source())}>
                    Check Again
                  </button>
                }
              />
            </div>
          </Show>
          <Show when={refused()}>{(text) => <p class="field-error decisions-fallback-note" role="alert" data-item="decisions.fallback#refused">{text()}</p>}</Show>
          <Show when={notes().length > 0}>
            <div class="decisions-fallback-note form-stack" data-item="decisions.fallback#notes">
              <For each={notes()}>{(w) => <Banner tone="warn" title={sentence(w)} />}</For>
            </div>
          </Show>
        </div>
        <Show when={suggestions().length > 0}>
          <div class="form-row form-row-wide" role="group" aria-label="Suggested models" data-item="decisions.fallback#suggested">
            <div class="form-row-text">
              <span class="form-row-label">Suggested:</span>
            </div>
            <div class="form-row-control">
              <For each={suggestions()}>
                {(s) => (
                  <button
                    type="button"
                    class="button button-sm"
                    data-local="Suggested"
                    aria-describedby={readingId(field) || undefined}
                    disabled={field.disabled() !== null || sameChoice(choice(), s)}
                    onClick={() => field.pick({ ...s })}
                  >
                    {suggestionLabel(s, info()?.backends ?? [])}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>
        <div class="form-row form-row-short" data-item="decisions.chain#line">
          <div class="form-row-text">
            <span class="form-row-label">Who answers</span>
            <span class="form-row-hint" data-item="decisions.chain">
              {chain()}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return {
    jev: JevEditor as (props: EditorProps<any>) => JSX.Element,
    features: FeaturesEditor as (props: EditorProps<any>) => JSX.Element,
    "secret-key": SecretKeyEditor as (props: EditorProps<any>) => JSX.Element,
    fallback: FallbackEditor as (props: EditorProps<any>) => JSX.Element,
  };
}

const sameChoice = (a: { backend: string; model: string; effort?: string } | null, b: { backend: string; model: string; effort?: string } | null): boolean =>
  !a || !b ? !a && !b : a.backend === b.backend && a.model === b.model && (a.effort ?? "") === (b.effort ?? "");

/** Decisions' own parts that save nothing, by the page's view names (the live page's views). */
export const DECISIONS_VIEWS = makeDecisionsViews(liveDecisionSource);

/** Decisions' bespoke editors, by the page's editor names (gate G3; the live page's editors). */
export const DECISIONS_EDITORS = makeDecisionsEditors(liveDecisionSource);

/**
 * The page's declared actions handed to PageView: Test Decisions (DEC-022, the page's button row) and Save Key /
 * Remove Key (drawn in the Secret key editor), so PageView's visit end clears their errors and open confirms (W1).
 */
export const DECISIONS_ACTIONS: Readonly<Record<string, ActionBinding>> = decisionsPageActions(liveDecisionActions);

/** The screen's form options, for R1's per-screen form options (kit-shapes-round2 item 31). */
export { DECISIONS_FORM_OPTIONS };

/** The row drawers PageView needs for the page's own rows (Kit item 138): Folders is a `list` row. */
export const DECISIONS_ROW_DRAWERS = { list: LIST_ROW_DRAWER };

/**
 * Settings → Decisions (§app.decisions): who answers the small yes/no and pick-one questions behind "needs you"
 * flags, reconciled decisions and message labels, and which of those run. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/decisions.ts) over its own staged form and key form (src/lib/decisions-draft.ts): the key
 * area and fallback model are its G3 editors over kit rows, and the read-only lines are its views.
 */
export function DecisionSettingsSection() {
  const wiring = createDecisionScreenWiring(decisionsLive);
  return (
    <PageView
      page={PAGE}
      forms={wiring.forms}
      words={DECISIONS_WORDS}
      views={DECISIONS_VIEWS}
      editors={DECISIONS_EDITORS}
      actions={DECISIONS_ACTIONS}
      rowDrawers={DECISIONS_ROW_DRAWERS}
    />
  );
}
