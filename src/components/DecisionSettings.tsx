import { createEffect, createSignal, For, onMount, Show, type JSX } from "solid-js";
import type { DecisionKeyInfo, DecisionProbeResult } from "../../shared/protocol";
import type { ActionBinding, EditorProps, FormBinding, SaveFailure } from "../../shared/settings-kit";
import { RECONCILE_DEFAULT } from "../../shared/decisions";
import {
  chainLine,
  jevChip,
  keyInputIssue,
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
  decisionInfo,
  decisionOverride,
  decisionOptions,
  decisionOptionsFailed,
  decisionProbe,
  decisionProbeError,
  decisionWarnings,
  DECISIONS_FORM_OPTIONS,
  decisionsForm,
  decisionsKeyForm,
  readDecisionInfo,
  readDecisionOptions,
  removeKeyAction,
  saveKeyAction,
  setDecisionOverride,
  snapshotDecision,
  testDecisionAction,
} from "../lib/decisions-draft";
import { DECISION_SNAPSHOTS } from "../lib/decisions-states";
import { createAction } from "../lib/settings-kit/actions";
import { plainCells } from "../lib/settings-kit/cells";
import { tildePath } from "../lib/format";
import { PAGE } from "../lib/settings-pages/decisions";
import { announce, copyText, home } from "../lib/ui-state";
import { ModelRow } from "./form/model-row";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow, readingId, TextRow } from "./form/rows";
import { Banner, Chip, CopyButton } from "./ui";

/** The words Decisions' form banners are said in: the read and save failures in the screen's own words. */
export const DECISIONS_WORDS: FormWords = {
  readFailed: "Couldn't load the decision settings.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the decision settings.",
  saveUnchanged: "Your saved settings are unchanged.",
};

/** A reason as one sentence. */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** The page's context as views get it (kit-shapes-round2 item 22); optional until it lands, so the page works both ways. */
type ViewContext = { forms?: readonly FormBinding<any>[]; reading?: () => boolean };
const stagedOf = (ctx?: ViewContext): FormBinding<any> => {
  const forms = ctx?.forms ?? snapshotDecision("forms", undefined as readonly FormBinding<any>[] | undefined) ?? [];
  return (forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev")) as FormBinding<any> | undefined) ?? decisionsForm;
};

/** The staged form's values as they stand (draft where edited, else saved), or null before it has read. */
function draftNow(ctx?: ViewContext): DecisionDraft | null {
  const f = stagedOf(ctx);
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
function unanswered(ctx?: ViewContext): string | null {
  const i = snapshotDecision("info", decisionInfo());
  const d = draftNow(ctx);
  return i && d ? unansweredIssue(d, i.key) : null;
}

/**
 * The last save's notes placed by section: the fallback's under its row (DEC-030), the features' under the switches
 * (DEC-037). Null before a save landed, and after an edit (the form's own `said()` is null then); notes that name
 * no section are the form's save notes and the page banner shows them (DEC-006).
 */
const placedNotes = (): PlacedWarnings | null => snapshotDecision("notes", decisionsForm.said() !== null ? decisionWarnings() : null) ?? null;

// ---- Views: the read-only lines the page and the editors share ----

const JevAbout = () => (
  <p class="field-hint settings-delegate-desc" data-item="decisions.jev#about">
    TypeSafe's classifier. Fast and cheap — about $0.0001 a check.
  </p>
);

const JevStatus = (ctx?: ViewContext) => {
  const chip = () => {
    const i = snapshotDecision("info", decisionInfo());
    if (!i) return null;
    const form = stagedOf(ctx);
    const enabled = form.field("decisions.jev").value() ?? form.field("decisions.jev").saved() ?? true;
    const busy = snapshotDecision("keyBusy", saveKeyAction.running() || decisionsKeyForm.saving() ? "save" : null);
    if (busy === "save") return { word: "Checking", tone: undefined, fact: "Checking the key…" };
    return jevChip(enabled === true, i.key, i.chain.providers.find((p) => p.id === "jev"));
  };
  return (
    <ul class="decisions-providers">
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

const TestAction = () => {
  const action = () => snapshotDecision("testAction", testDecisionAction) ?? testDecisionAction;
  return <ButtonRow action={action()} />;
};

const TestResult = () => {
  const probe = () => snapshotDecision("probe", decisionProbe());
  const error = () => snapshotDecision("probeError", decisionProbeError());
  return (
    <Show when={probe() || error()}>
      <p
        class="settings-delegate-issue"
        classList={{
          "settings-delegate-issue-warn": !!probe()?.fellBackFrom,
          "settings-delegate-issue-muted": !!probe() && !probe()?.fellBackFrom,
          "settings-delegate-issue-error": !probe(),
        }}
        role="status"
        data-item="decisions.test#result"
      >
        {probe() ? probeLine(probe()!) : sentence(error()!)}
      </p>
    </Show>
  );
};

const Chain = () => {
  const line = () => {
    const i = snapshotDecision("info", decisionInfo());
    return i ? chainLine(i.settings, i.key, i.chain) : "";
  };
  return (
    <p class="field-hint settings-delegate-desc" data-item="decisions.chain">
      {line()}
    </p>
  );
};

const FeaturesUnavailable = (ctx?: ViewContext) => (
  <Show when={unanswered(ctx)}>
    {(line) => (
      <p class="settings-delegate-issue settings-delegate-issue-warn" role="status" data-item="decisions.chain#unavailable">
        {line()}
      </p>
    )}
  </Show>
);

const FeaturesNotes = (ctx?: ViewContext) => {
  const notes = () => placedNotes()?.features ?? [];
  return (
    <Show when={notes().length > 0 && !unanswered(ctx)}>
      <div class="settings-delegate-actions" role="status">
        <For each={notes()}>{(w) => <p class="settings-delegate-issue settings-delegate-issue-warn">{sentence(w)}</p>}</For>
      </div>
    </Show>
  );
};

const StoredIn = (ctx?: ViewContext) => {
  const path = () => {
    const i = snapshotDecision("info", decisionInfo());
    return i ? tildePath(i.file, home()) : "…";
  };
  const form = () => stagedOf(ctx);
  const el = (
    <p class="decisions-backfill" data-item="frame:decisions#stored-in">
      Stored in <code>{path()}</code>. The key is stored separately, readable by you only.
      <Show when={form().loaded() && !form().saving()}>
        <CopyButton label="Copy Path" text={path} onCopy={(t) => copyText(t, "Copied the path.")} />
      </Show>
    </p>
  );
  // Stored in is the page's last view: a named state's snapshot (R1) ends with this render, so later renders
  // of the page draw the live values again.
  if (decisionOverride() !== null) setDecisionOverride(null);
  return el;
};

// ---- G3 editors: the key area and the fallback model's row ----

/** The secret key area (DEC-012…DEC-021), outside the staged form: its field and buttons act at once. */
function SecretKeyEditor(props: EditorProps<"decisions.jev-key">) {
  const field = props.fields["decisions.jev-key"];
  const [editing, setEditing] = createSignal(snapshotDecision("keyEditing", false) === true);
  const firstConfirm = snapshotDecision("keyConfirm", null);
  const [confirm, setConfirm] = createSignal<{ question: string; resolve: (yes: boolean) => void } | null>(
    firstConfirm ? { question: firstConfirm, resolve: () => {} } : null,
  );
  const key = (): DecisionKeyInfo | undefined => snapshotDecision("info", decisionInfo())?.key;
  const env = () => key()?.source === "env";
  const present = () => key()?.present === true;
  const showBox = () => !env() && (!present() || editing());
  const saveAction = (): ActionBinding => snapshotDecision("saveKeyAction", saveKeyAction) ?? saveKeyAction;
  const removeAction = (): ActionBinding => snapshotDecision("removeKeyAction", removeKeyAction) ?? removeKeyAction;
  const savingKey = () => saveAction().running() || decisionsKeyForm.saving();
  const removingKey = () => removeAction().running();
  const busy = () => savingKey() || removingKey();
  const typedIssue = () => {
    const text = field.text();
    return text.trim() ? keyInputIssue(text) : null;
  };
  /** The key form's own failed save: the row says it under the box (`decisions.jev-key#failed`), once only. */
  const rowFailed = () => field.atOnce()?.state === "failed";
  /**
   * The refusal warning the screen draws itself (DEC-016): a named state's, or an action error the key row doesn't
   * already say. A form save that failed is said under the box by the row, never twice.
   */
  const refusal = (): string | null => {
    const snap = snapshotDecision("keyRefusal", null);
    if (snap) return snap;
    if (rowFailed()) return null;
    return saveAction().error()?.message ?? decisionsKeyForm.error()?.message ?? null;
  };
  const removeError = () => snapshotDecision("keyRemoveError", removeAction().error()?.message ?? null) ?? null;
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
    <div class="stack-2">
      <Show when={env()}>
        <p class="field-hint" data-item="decisions.jev-key#from-env">
          The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here.
        </p>
      </Show>
      <Show when={showBox()}>
        <div class="decisions-key" data-item={rowFailed() ? "decisions.jev-key#refused" : undefined}>
          <div data-item="decisions.jev-key#enter">
            <TextRow field={field} copy={{ placeholder: "Paste a key" }} />
            <Show when={typedIssue()}>{(issue) => <span class="field-error">{issue()}</span>}</Show>
          </div>
          <Show when={present()}>
            <button
              type="button"
              class="button button-ghost"
              data-item="decisions.jev-key#cancel"
              aria-describedby={readingId(field) || undefined}
              disabled={busy() || field.disabled() !== null}
              onClick={() => {
                decisionsKeyForm.discard();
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
              decisionsKeyForm.discard();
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
  const choice = () => field.value() ?? null;
  const info = () => snapshotDecision("info", decisionInfo());
  const options = () => snapshotDecision("options", decisionOptions());
  const failed = () => snapshotDecision("optionsFailed", decisionOptionsFailed());
  const notes = () => placedNotes()?.fallback ?? [];
  const refused = () => {
    const err = snapshotDecision("formError", decisionsForm.error()) ?? null;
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

const sameChoice = (a: { backend: string; model: string; effort?: string } | null, b: { backend: string; model: string; effort?: string } | null): boolean =>
  !a || !b ? !a && !b : a.backend === b.backend && a.model === b.model && (a.effort ?? "") === (b.effort ?? "");

/** Decisions' own parts that save nothing, by the page's view names. */
export const DECISIONS_VIEWS: Readonly<Record<string, (ctx?: ViewContext) => JSX.Element>> = {
  "jev-about": JevAbout,
  "jev-status": JevStatus,
  "test-action": TestAction,
  "test-result": TestResult,
  chain: Chain,
  "features-unavailable": FeaturesUnavailable,
  "features-notes": FeaturesNotes,
  "stored-in": StoredIn,
};

/** Decisions' bespoke editors, by the page's editor names (gate G3). */
export const DECISIONS_EDITORS: Readonly<Record<string, (props: EditorProps<any>) => JSX.Element>> = {
  "secret-key": SecretKeyEditor as (props: EditorProps<any>) => JSX.Element,
  fallback: FallbackEditor as (props: EditorProps<any>) => JSX.Element,
};

/** The screen's form options, for R1's per-screen form options (kit-shapes-round2 item 31). */
export { DECISIONS_FORM_OPTIONS };

/** A button binding in a snapshot state: the live action's answers, with error or disabled overridden. */
function snapshotAction(base: ActionBinding, over: { error?: { message: string; partial: boolean }; disabled?: () => string | null }): ActionBinding {
  return {
    decl: base.decl,
    press: (ask) => base.press(ask),
    running: () => base.running(),
    error: () => (over.error !== undefined ? over.error : base.error()),
    disabled: () => (over.disabled !== undefined ? over.disabled() : base.disabled()),
  };
}

/** An action binding that is running now and says its busy words (createAction's `busy` look): R1's busy state. */
function runningAction(base: ActionBinding, busy: string): ActionBinding {
  const a = createAction(base.decl, () => new Promise<never>(() => {}), async () => {
    throw new Error("r1 snapshot: nothing is sent");
  }, plainCells, { busy });
  void a.press(() => Promise.resolve(true));
  return a;
}

type DecisionsBindings = { actions?: Readonly<Record<string, ActionBinding>> };
type DecisionsState = {
  shows: readonly string[];
  enter(ctx: { forms: readonly FormBinding<any>[] }): DecisionsBindings | Promise<DecisionsBindings>;
  announce?: string;
};

/** The screen's named states (rule R1's per-state render): one snapshot per state a parity item shows in. */
export const DECISIONS_STATES: Readonly<Record<string, DecisionsState>> = Object.fromEntries(
  Object.entries(DECISION_SNAPSHOTS).map(([name, state]) => [
    name,
    {
      shows: state.shows,
      ...(state.announce ? { announce: state.announce } : {}),
      enter(ctx: { forms: readonly FormBinding<any>[] }) {
        const snap = { ...state.snapshot, forms: ctx.forms };
        // The actions this state has running: the only buttons it may draw busy (R1's named states, item 42).
        const running: Record<string, ActionBinding> = {};
        if (snap.testBusy) snap.testAction = running["decisions.test"] = runningAction(testDecisionAction, "Asking…");
        if (snap.keyBusy === "save") snap.saveKeyAction = running["decisions.save-key"] = runningAction(saveKeyAction, "Checking…");
        if (snap.keyBusy === "remove") snap.removeKeyAction = running["decisions.remove-key"] = runningAction(removeKeyAction, "Removing…");
        const keyRefusal = snap.keyRefusal;
        if (keyRefusal) snap.saveKeyAction = snapshotAction(saveKeyAction, { error: { message: keyRefusal, partial: false }, disabled: () => keyRefusal });
        const keyRemoveError = snap.keyRemoveError;
        if (keyRemoveError) snap.removeKeyAction = snapshotAction(removeKeyAction, { error: { message: keyRemoveError, partial: false }, disabled: () => keyRemoveError });
        setDecisionOverride(snap);
        state.edit?.(ctx.forms);
        const bindings: DecisionsBindings = Object.keys(running).length ? { actions: running } : {};
        if (!state.save && !state.announce) return bindings;
        return (async (): Promise<DecisionsBindings> => {
          if (state.announce) {
            announce(state.announce);
            // The live region's polite announcement lands a microtask after announce().
            await new Promise((r) => setTimeout(r, 0));
          }
          if (!state.save) return bindings;
          // The saved-with-notes banner (DEC-006): a staged save whose write answers with the server's notes.
          const form = ctx.forms.find((f) => (f.spec.settings as readonly string[]).includes("decisions.jev"));
          if (!form) return bindings;
          const values = Object.fromEntries((form.spec.settings as readonly string[]).map((id) => [id, form.field(id as never).saved()]));
          (form.spec as { write: unknown }).write = async () => ({ ok: true, read: { values, tags: false }, notes: state.save });
          (form.field("decisions.attention" as never) as unknown as { pick(v: unknown): void }).pick(true);
          await form.save();
          return bindings;
        })();
      },
    },
  ]),
);

/**
 * Settings → Decisions (§app.decisions): who answers the small yes/no and pick-one questions behind "needs you"
 * flags, reconciled decisions and message labels, and which of those run. Drawn by the Settings kit from its page
 * (src/lib/settings-pages/decisions.ts) over its own staged form and key form (src/lib/decisions-draft.ts): the key
 * area and fallback model are its G3 editors over kit rows, and the read-only lines are its views.
 */
export function DecisionSettingsSection() {
  onMount(() => {
    setDecisionOverride(null);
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
  return <PageView page={PAGE} forms={[decisionsForm, decisionsKeyForm]} words={DECISIONS_WORDS} views={DECISIONS_VIEWS} editors={DECISIONS_EDITORS} />;
}
