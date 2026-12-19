import { createEffect, createSignal, For, onMount, Show, type JSX } from "solid-js";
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
  clearDecisionProbe,
  clearDecisionWarnings,
  DECISIONS_FORM_OPTIONS,
  decisionsForm,
  decisionsKeyForm,
  liveDecisionSource,
  readDecisionInfo,
  readDecisionOptions,
  testDecisionAction,
} from "../lib/decisions-draft";
import { sourceOfForm, type DecisionSource } from "../lib/decisions-screen";
import { tildePath } from "../lib/format";
import { PAGE } from "../lib/settings-pages/decisions";
import { announce, copyText, home } from "../lib/ui-state";
import { ModelRow } from "./form/model-row";
import { PageView, type FormWords } from "./form/page";
import { readingId, rowBusy, SwitchRow, TextRow } from "./form/rows";
import { Banner, Chip, CopyButton } from "./ui";
import "./DecisionSettings.css";

/** The words Decisions' form banners are said in: the read and save failures in the screen's own words. */
export const DECISIONS_WORDS: FormWords = {
  readFailed: "Couldn't load the decision settings.",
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
    <p class="field-hint settings-delegate-desc" data-item="decisions.jev#about">
      TypeSafe's classifier. Fast and cheap — about $0.0001 a check.
    </p>
  );

  const JevStatus = () => {
    const chip = () => {
      const i = source.info();
      if (!i) return null;
      const form = stagedOf(source);
      const enabled = form.field("decisions.jev").value() ?? form.field("decisions.jev").saved() ?? true;
      const busy = source.actions().saveKey.running() || keyFormOf(source).saving() ? "save" : null;
      if (busy === "save") return { word: "Checking", tone: undefined, fact: "Checking the key…" };
      return jevChip(enabled === true, i.key, i.chain.providers.find((p) => p.id === "jev"));
    };
    return (
      <ul class="decisions-providers" data-item="decisions.jev-status#list">
        <li class="decisions-provider" data-item="decisions.jev-status">
          <Show when={chip()} fallback={<span class="decisions-provider-name">Jev</span>}>
            {(c) => (
              <>
                <Chip tone={c().tone}>{c().word}</Chip>
                <span class="decisions-provider-name">Jev</span>
                <span class="decisions-provider-fact" title={c().fact}>
                  {c().fact}
                </span>
              </>
            )}
          </Show>
        </li>
      </ul>
    );
  };

  const TestResult = () => (
    <Show when={source.probe() || source.probeError()}>
      <p
        class="settings-delegate-issue"
        classList={{
          "settings-delegate-issue-warn": !!source.probe()?.fellBackFrom,
          "settings-delegate-issue-muted": !!source.probe() && !source.probe()?.fellBackFrom,
          "settings-delegate-issue-error": !source.probe(),
        }}
        role="status"
        data-item="decisions.test#result"
      >
        {source.probe() ? probeLine(source.probe()!) : sentence(source.probeError()!)}
      </p>
    </Show>
  );

  const Chain = () => {
    const line = () => {
      const i = source.info();
      return i ? chainLine(i.settings, i.key, i.chain) : "";
    };
    return (
      <div data-item="decisions.chain#line">
        <p class="field-hint settings-delegate-desc" data-item="decisions.chain">
          {line()}
        </p>
      </div>
    );
  };

  const FeaturesNotes = () => {
    const notes = () => placedNotes(source)?.features ?? [];
    return (
      <Show when={notes().length > 0 && !unanswered(source)}>
        <div class="settings-delegate-actions" role="status">
          <For each={notes()}>{(w) => <p class="settings-delegate-issue settings-delegate-issue-warn">{sentence(w)}</p>}</For>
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
      <p class="decisions-backfill" data-item="frame:decisions#stored-in">
        <span>Stored in <code>{path()}</code>. The key is stored separately, readable by you only.</span>
        <Show when={form().loaded() && !form().saving()}>
          <CopyButton label="Copy Path" text={path} onCopy={(t) => copyText(t, "Copied the path.")} />
        </Show>
      </p>
    );
  };

  return {
    "jev-about": JevAbout,
    "jev-status": JevStatus,
    "test-result": TestResult,
    chain: Chain,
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
      <div class="stack-2">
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
    const [editing, setEditing] = createSignal(source().keyEditing() === true);
    const firstConfirm = source().keyConfirm();
    const [confirm, setConfirm] = createSignal<{ question: string; resolve: (yes: boolean) => void } | null>(
      firstConfirm ? { question: firstConfirm, resolve: () => {} } : null,
    );
    const key = (): DecisionKeyInfo | undefined => source().info()?.key;
    const env = () => key()?.source === "env";
    const present = () => key()?.present === true;
    const showBox = () => !env() && (!present() || editing());
    const saveAction = (): ActionBinding => source().actions().saveKey;
    const removeAction = (): ActionBinding => source().actions().removeKey;
    const keyForm = () => keyFormOf(source());
    const savingKey = () => saveAction().running() || keyForm().saving();
    const removingKey = () => removeAction().running();
    const busy = () => savingKey() || removingKey();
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
    const removeError = () => removeAction().error()?.message ?? null;
    const ask = (question: string) =>
      new Promise<boolean>((resolve) => {
        const prev = confirm();
        if (prev) prev.resolve(false);
        setConfirm({ question, resolve });
      });
    const pressRemove = () => {
      void removeAction()
        .press(ask)
        .then((out) => {
          if (out.status === "saved") setConfirm(null);
        });
    };
    const reply = (yes: boolean) => {
      const c = confirm();
      if (!c) return;
      if (!yes) setConfirm(null);
      c.resolve(yes);
    };
    const saveTheKey = () => {
      if (savingKey() || saveAction().disabled() !== null) return;
      void saveAction().press(() => Promise.resolve(true));
    };
    return (
      <div class="stack-2" role="group" aria-labelledby="decisions-key-name" data-item="decisions.jev-key" aria-busy={rowBusy(field)}>
        <span class="visually-hidden" id="decisions-key-name">Jev key</span>
        <Show when={env()}>
          <p class="field-hint" data-item="decisions.jev-key#from-env">
            The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here.
          </p>
        </Show>
        <Show when={showBox()}>
          <div class="decisions-key" data-item={rowFailed() ? "decisions.jev-key#refused" : undefined}>
            <div data-item="decisions.jev-key#enter">
              <TextRow field={field} copy={{ placeholder: "Paste a key" }} />
            </div>
            <Show when={present()}>
              <button
                type="button"
                class="button button-ghost"
                data-item="decisions.jev-key#cancel"
                aria-describedby={readingId(field) || undefined}
                disabled={busy() || field.disabled() !== null}
                onClick={() => {
                  keyForm().discard();
                  setEditing(false);
                }}
              >
                Cancel
              </button>
            </Show>
            <button
              type="button"
              class="button"
              data-item="decisions.save-key"
              aria-describedby={readingId(field) || undefined}
              disabled={savingKey() || field.disabled() !== null || saveAction().disabled() !== null}
              onClick={saveTheKey}
            >
              {savingKey() ? "Checking…" : "Save Key"}
            </button>
          </div>
          <p class="field-hint" data-item="decisions.jev-key#about">
            Checked with Jev before it's stored, and kept on this machine only. Sova never shows it again.
          </p>
        </Show>
        <Show when={!showBox() && !env() && present() && !confirm()}>
          <div class="settings-delegate-actions">
            <button
              type="button"
              class="button"
              data-item="decisions.jev-key#replace"
              aria-describedby={readingId(field) || undefined}
              disabled={busy() || field.disabled() !== null}
              onClick={() => {
                keyForm().discard();
                setEditing(true);
              }}
            >
              Replace Key
            </button>
            <button
              type="button"
              class="button button-destructive"
              data-item="decisions.remove-key"
              aria-describedby={readingId(field) || undefined}
              disabled={busy() || field.disabled() !== null}
              onClick={pressRemove}
            >
              Remove Key
            </button>
          </div>
        </Show>
        <Show when={confirm()}>
          {(c) => (
            <div class="confirm" role="group" aria-label="Remove Key?" data-item="decisions.remove-key#confirm">
              <p>{c().question}</p>
              <div class="confirm-actions">
                <button type="button" class="button button-ghost" aria-describedby={readingId(field) || undefined} disabled={removingKey()} onClick={() => reply(false)}>
                  Cancel
                </button>
                <button type="button" class="button button-destructive" aria-describedby={readingId(field) || undefined} disabled={removingKey()} onClick={() => reply(true)}>
                  {removingKey() ? "Removing…" : "Remove Key"}
                </button>
              </div>
              <Show when={removeError()}>
                {(e) => (
                  <p class="field-error" role="alert">
                    {e()}
                  </p>
                )}
              </Show>
            </div>
          )}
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
    return (
      <div class="stack-2">
        <p class="field-hint settings-delegate-desc" data-item="decisions.fallback#about">
          Answers when Jev is off or can't. Its provider bills it — a local model keeps every check on this machine.
        </p>
        {/* WAITING ON KIT: the None / A model choice cards over this model field (Kit's model row states). */}
        <div class="choices" role="group" aria-label="Fallback model">
          <div class="choice" data-item="decisions.fallback#none">
            <span class="choice-text">
              <span class="choice-title">None</span>
            </span>
          </div>
          <div class="choice" data-item="decisions.fallback#model">
            <span class="choice-text">
              <span class="choice-title">A model</span>
            </span>
            <ModelRow field={field} copy={{ picker: "worker" }} />
          </div>
        </div>
        <Show when={choice() && failed()}>
          <div data-item="decisions.fallback#options-unchecked">
            <Banner
              tone="warn"
              title="Couldn't check which models are offered."
              body="Your saved choice stays, marked not verified."
              action={
                <button type="button" class="button button-sm" aria-describedby={readingId(field) || undefined} onClick={() => void readDecisionOptions()}>
                  Check Again
                </button>
              }
            />
          </div>
        </Show>
        <Show when={refused()}>{(text) => <p class="settings-delegate-issue settings-delegate-issue-error" role="alert" data-item="decisions.fallback#refused">{text()}</p>}</Show>
        <Show when={notes().length > 0}>
          <div data-item="decisions.fallback#notes">
            <For each={notes()}>{(w) => <p class="settings-delegate-issue settings-delegate-issue-warn">{sentence(w)}</p>}</For>
          </div>
        </Show>
        <Show when={suggestions().length > 0}>
          <div class="settings-delegate-actions" role="group" aria-label="Suggested models" data-item="decisions.fallback#suggested">
            <span class="field-hint">Suggested:</span>
            <For each={suggestions()}>
              {(s) => (
                <button
                  type="button"
                  class="button button-sm button-ghost"
                  aria-describedby={readingId(field) || undefined}
                  disabled={field.disabled() !== null || sameChoice(choice(), s)}
                  onClick={() => field.pick({ ...s })}
                >
                  {suggestionLabel(s, info()?.backends ?? [])}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    );
  }

  return {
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

/** The declared action the page places as a button row: Test Decisions (DEC-022). */
export const DECISIONS_ACTIONS: Readonly<Record<string, ActionBinding>> = { "decisions.test": testDecisionAction };

/** The screen's form options, for R1's per-screen form options (kit-shapes-round2 item 31). */
export { DECISIONS_FORM_OPTIONS };

/**
 * Settings → Decisions (§app.decisions): who answers the small yes/no and pick-one questions behind "needs you"
 * flags, reconciled decisions and message labels, and which of those run. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/decisions.ts) over its own staged form and key form (src/lib/decisions-draft.ts): the key
 * area and fallback model are its G3 editors over kit rows, and the read-only lines are its views.
 */
export function DecisionSettingsSection() {
  onMount(() => {
    clearDecisionWarnings();
    void decisionsForm.load();
    void decisionsKeyForm.load();
    clearDecisionProbe();
    void readDecisionInfo();
    void readDecisionOptions();
  });
  // Whatever the staged form last read or saved is what the status lines beside it say.
  createEffect(() => {
    for (const id of ["decisions.jev", "decisions.fallback", "decisions.attention", "decisions.reconcile", "decisions.message-labels", "decisions.never-send-tui", "decisions.exclusions"] as const)
      decisionsForm.field(id).saved();
    void readDecisionInfo();
  });
  // After the key form's own save lands (Enter in the box or Save Key): the server's key state is what the lines
  // beside it say, and a stored key is announced (DEC-015).
  createEffect(() => {
    const state = decisionsKeyForm.field("decisions.jev-key").atOnce()?.state;
    void decisionsKeyForm.saving();
    void readDecisionInfo();
    if (state === "saved") announce("Jev key saved.");
  });
  return (
    <PageView
      page={PAGE}
      forms={[decisionsForm, decisionsKeyForm]}
      words={DECISIONS_WORDS}
      views={DECISIONS_VIEWS}
      editors={DECISIONS_EDITORS}
      actions={DECISIONS_ACTIONS}
    />
  );
}
