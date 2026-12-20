import { createComputed, createEffect, createSignal, For, onCleanup, onMount, Show, type Component, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { OFF_KEY, powersText } from "../../shared/profiles";
import type { EditorProps, FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { tildePath } from "../lib/format";
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/profiles";
import { profilesForm, profilesLive } from "../lib/profiles-draft";
import { aimApproveFor, aimHideFor, aimRestoreFor, profilesActionsFor, profilesScreenCwd, setProfilesScreenQuery } from "../lib/profiles-live";
import {
  alsoUsedBy,
  builtInLine,
  defaultPickOf,
  editableDraftOf,
  listGroups,
  nameIssue,
  sharersOf,
  yoursFromBuiltinLine,
  type Helpers,
  type ListRow,
  type ProfilesDraft,
} from "../lib/profiles-settings";
import { allRowsOf, canEdit, currentRowOf, draftOfForm, draftRowOf, editorKeyOf, formIn, groupsOf, localOff, readingBy, savedDraftNow } from "../lib/profiles-view";
import { loadProfilesEditHelpers, loadProfilesMore, loadStartsBody, loadWorkerDetails, profilesEditHelpersNow, profilesMoreNow, startsBodyNow, workerDetailsNow } from "../lib/profiles-lazy";
import type { WorkerDetailsProps } from "../lib/profiles-worker-details";
import type { EditPartKey } from "../lib/profiles-edits";
import { EditButton } from "../lib/profiles-edit-button";
import { DELEGATE_ROUTES, EMPTY_HELPERS, MEMBERS_LINE, USES_CHATS_OWN, alignPart, chatEffortIssue, chatModelPart, namePart, setAllChoicesOf, setAllPart, teamsSeedOf } from "../lib/profiles-parts";
import {
  profilesActionErrorNow,
  profilesAdversarialReviewNow,
  profilesClaudeLastKnownNow,
  profilesCopiesNow,
  profilesFocusSpecNow,
  profilesLibraryNow,
  profilesListingNow,
  profilesOpenRowsNow,
  profilesOptionsErrorNow,
  profilesOptionsLoadingNow,
  profilesOptionsNow,
  profilesApproveErrorNow,
  profilesMoreOpenNow,
  profilesPartNow,
  profilesPickedNow,
  profilesRestoreNow,
  profilesTeamDefaultsNow,
  setProfilesMoreOpen,
  setProfilesFocusSpec,
  setProfilesOpenRows,
  setProfilesPart,
  setProfilesPicked,
} from "../lib/profiles-state";
import { claudeListIsLastKnown, LAST_KNOWN_LIST_LINE } from "../lib/claude-catalog";
import { adversarialReview as adversarialReviewSignal } from "../lib/align-review";
import { clearProfilesRequest, clearSettingsSection, profilesRequest, settingsSection, settingsSectionAsk } from "../lib/settings-nav";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow } from "./form/button-row";
import { followField } from "./form/follow-field";
import { ChangedMark, changedId, rowBusy, TextRow } from "./form/rows";
import { ModelRefRow } from "./form/model-ref";
import { ChoiceSelectRow } from "./form/choice-select";
import { PartPickButton } from "./form/part-pick";
import { clearEditEffects } from "../lib/settings-kit/composite-edit";
import { Banner, Chip, CopyButton } from "./ui";
import "./ProfilesSettings.css";

/** The words Profiles' form failures are said in (PRF-003, PRF-006). */
export const PROFILES_WORDS: FormWords = {
  readFailed: "Couldn't load profiles.",
  readUnchanged: "Your profiles are unchanged.",
  saveFailed: "Couldn't save profiles.",
  saveUnchanged: "Your profiles are unchanged.",
};

const FORMAT_URL = "https://github.com/Naomarik/sova/blob/master/docs/profiles.md";
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** A reason as a sentence: closed with a period unless it already ends in one (or "?"). */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

// ---- The profile list ----------------------------------------------------------------------------------------------

function ListItem(props: { r: ListRow; form: FormBinding<any>; current: string | undefined }) {
  const r = () => props.r;
  return (
    <li>
      <button
        type="button"
        class="profiles-pick"
        data-local="Pick profile"
        classList={{ "is-picked": props.current === r().key }}
        aria-current={props.current === r().key ? "true" : undefined}
        data-item="profiles.list#row"
        {...localOff(props.form)}
        aria-describedby={readingBy(props.form)}
        onClick={() => {
          if (props.form.saving()) return;
          profilesLive.pick(r().key);
        }}
      >
        <span class="profiles-pick-name">
          <span class="profiles-pick-title" data-item="profiles.list#row">
            {r().name}
          </span>
          <span class="profiles-chips" data-item="profiles.list#chips">
            <Show when={r().editedBuiltin}>
              <Chip>Yours</Chip>
            </Show>
            <Show when={r().isDefault}>
              <Chip tone="accent">Default</Chip>
            </Show>
            <Show when={r().thisChat}>
              <Chip tone="info">This chat</Chip>
            </Show>
            <Show when={r().needsApproval}>
              <Chip tone="warn">Needs approval</Chip>
            </Show>
            <Show when={r().hidden}>
              <Chip>Hidden</Chip>
            </Show>
          </span>
        </span>
        <span class="profiles-pick-meta" data-item="profiles.list#footprint">
          {r().footprint}
        </span>
      </button>
    </li>
  );
}

function ProfileList(ctx: { forms: readonly FormBinding<any>[] }) {
  const form = () => formIn(ctx.forms);
  const listing = () => profilesListingNow();
  const groups = () => groupsOf(form());
  const draft = () => draftOfForm(form());
  const restore = () => profilesRestoreNow();
  const restoreAction = () => profilesActionsFor(form()).restore;
  const restoreError = () => restore().error ?? restoreAction().error()?.message ?? null;
  const current = () => currentRowOf(form());
  const problemsOf = (source: string) => (listing()?.problems ?? []).filter((x) => x.source === source);
  const path = (p: string) => tildePath(p, home());
  const replaced = () => {
    const r = profilesLibraryNow()?.replaced;
    return r && r.file !== restore().restoredFile ? r : undefined;
  };
  const projectTitle = () => (listing()?.project.state === "ok" ? `This project (${listing()!.project.name})` : "This project");
  const projectEmpty = () => {
    const p = listing()?.project;
    if (!p) return null;
    return p.state === "ok" ? `None yet. A profile here is a file in ${path(p.dir ?? "")}.` : p.state === "none" ? "Open a session to see its project's profiles." : (p.message ?? "This session's folder has no project profiles.");
  };
  const Problem = (pp: { x: { file: string; error: string } }) => (
    <li class="profiles-row profiles-row-problem" data-item="profiles.list#unreadable-file">
      <div class="profiles-row-main">
        <span class="profiles-row-name">
          {pp.x.file.split("/").pop()} <span class="chip chip-error">Can't be read</span>
        </span>
        <span class="profile-muted text-mono profiles-row-file">{path(pp.x.file)}</span>
        <span class="profiles-row-error">{pp.x.error}</span>
      </div>
    </li>
  );
  return (
    <Show when={form().loaded()}>
    <div class="profiles-layout" data-item="profiles.list#layout">
      <span class="visually-hidden" data-item="profiles.list#open-profile">
        {current()?.name ?? ""}
      </span>
      <div class="profiles-list-pane" data-item="profiles.list">
        <div>
        <Show when={restoreError()}>
          {(e) => (
            <div data-item="profiles.restore-library#error">
              <Banner tone="error" title="Couldn't restore your previous library." body={`${sentence(e())} Your library is unchanged.`} />
            </div>
          )}
        </Show>
        <Show when={replaced()}>
          {(r) => {
            const notice = () => {
              const at = new Date(r().at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
              const c = r().changes;
              const onlyAdded = !!c && c.added.length > 0 && c.changed.length === 0 && c.removed.length === 0;
              const title = onlyAdded ? `${r().by}'s copy added ${c!.added.join(", ")} at ${at}.` : `Replaced by ${r().by}'s copy at ${at}.`;
              const parts = c ? [c.added.length ? `added ${c.added.join(", ")}` : "", c.changed.length ? `changed ${c.changed.join(", ")}` : "", c.removed.length ? `removed ${c.removed.join(", ")}` : ""].filter(Boolean) : [];
              const what = parts.length && !onlyAdded ? `${parts.join("; ").replace(/^./, (s) => s.toUpperCase())}. ` : "";
              return { title, body: `${what}Your previous library is kept on this device.` };
            };
            aimRestoreFor(form(), r().file);
            return (
              <div data-item="profiles.restore-library#notice">
                <Banner
                  tone="info"
                  title={notice().title}
                  body={notice().body}
                  action={
                    <span data-item="profiles.restore-library">
                      <Show when={restore().restoring}>
                        <span class="field-hint" role="status">
                          Restoring…
                        </span>
                      </Show>
                      <ButtonRow action={restoreAction()} title={form().dirty() ? "Save or discard your Profiles changes first" : undefined} />
                    </span>
                  }
                />
              </div>
            );
          }}
        </Show>
        <div data-item={groups().yours.some((r) => r.unsaved) ? "profiles.yours#new" : undefined}>
        <div class="button-row">
          <EditButton form={form()} part="new" openKey={current()?.key} disabled={listing()?.error ? "" : null} focusName />
        </div>
        <Show when={listing()?.defaultProfile?.note}>{(n) => <p class="profile-muted" data-item="profiles.default#note">{n()}</p>}</Show>
        <section data-item="profiles.list#yours">
          <h4 class="text-eyebrow profiles-group-head">Yours</h4>
          <Show when={listing()?.error}>
            {(e) => (
              <div data-item="profiles.yours#unreadable">
                <Banner tone="error" title="Your profiles couldn't be read." body={e()} />
              </div>
            )}
          </Show>
          <Show
            when={groups().yours.length || problemsOf("user").length}
            fallback={<Show when={!listing()?.error}><p class="profile-muted">None yet.</p></Show>}
          >
            <ul class="profiles-picks" aria-label="Yours">
              <For each={groups().yours}>{(r) => <ListItem r={r} form={form()} current={current()?.key} />}</For>
              <For each={problemsOf("user")}>{(x) => <Problem x={x} />}</For>
            </ul>
          </Show>
        </section>
        <section data-item="profiles.list#project">
          <h4 class="text-eyebrow profiles-group-head">{projectTitle()}</h4>
          <Show when={groups().project.length || problemsOf("project").length} fallback={<p class="profile-muted">{projectEmpty()}</p>}>
            <ul class="profiles-picks" aria-label={projectTitle()}>
              <For each={groups().project}>{(r) => <ListItem r={r} form={form()} current={current()?.key} />}</For>
              <For each={problemsOf("project")}>{(x) => <Problem x={x} />}</For>
            </ul>
          </Show>
        </section>
        <Show when={groups().builtin.length || problemsOf("sova").length}>
          <section data-item="profiles.list#built-in">
            <h4 class="text-eyebrow profiles-group-head">Built in</h4>
            <ul class="profiles-picks" aria-label="Built in">
              <For each={groups().builtin}>{(r) => <ListItem r={r} form={form()} current={current()?.key} />}</For>
              <For each={problemsOf("sova")}>{(x) => <Problem x={x} />}</For>
            </ul>
          </section>
        </Show>
        </div>
        </div>
      </div>
    </div>
    </Show>
  );
}

// ---- The editor head ------------------------------------------------------------------------------------------------

function DefaultField(props: { field: PartBinding<string> | ReturnType<FormBinding<any>["field"]>; row: ListRow | undefined; form: FormBinding<any> }) {
  return followField(props, (p) => {
    const f = () => p.field;
    return (
      <fieldset class="field profiles-default" data-item="profiles.default" aria-busy={rowBusy(f() as never)}>
        <legend class="visually-hidden">Make Default</legend>
        <Show when={f().dirty()}>
          {" "}
          <ChangedMark fid="setting-profiles.default" />
        </Show>
        <span data-item="profiles.default#choose" aria-describedby={f().dirty() ? changedId("setting-profiles.default") : undefined}>
          <Show
            when={p.row?.isDefault}
            fallback={
              <PartPickButton
                field={p.field as never}
                part="make-default"
                value={(p.row ? defaultPickOf(p.row) : "") as never}
                label="Make Default"
              />
            }
          >
            <Chip tone="accent">Default</Chip>
          </Show>
        </span>
      </fieldset>
    );
  });
}

function ProfileEditor(props: EditorProps<"profiles.yours" | "profiles.default">) {
  const form = () => props.fields["profiles.yours"].form as unknown as FormBinding<any>;
  const field = () => props.fields["profiles.yours"];
  const defaultField = () => props.fields["profiles.default"];
  const row = () => currentRowOf(form());
  const draft = () => draftOfForm(form());
  const draftRow = () => draftRowOf(form(), row());
  const inDraft = () => !!draftRow();
  const yours = () => row()?.group === "yours" && !!draftRow();
  const builtIn = () => row()?.group === "builtin";
  const project = () => row()?.group === "project";
  const readOnly = () => !canEdit(row()) || project();
  const listing = () => profilesListingNow();
  const w = () => row()?.wire;
  const copyOf = () => {
    const b = Object.entries(profilesCopiesNow()).find(([, k]) => k === row()?.key)?.[0] ?? w()?.replaces;
    if (b) return (listing()?.joined ?? []).find((x) => x.key === b)?.name ?? row()?.name;
    // An edited built-in not saved yet still carries the built-in's own row: its name stands in for the built-in's.
    return w()?.group === "builtin" && row()?.editedBuiltin ? w()?.name : undefined;
  };
  const approveAction = () => profilesActionsFor(form()).approve;
  const actionError = () => profilesActionErrorNow();
  const shared = () => alsoUsedBy(yours() ? sharersOf(draft(), row()!.key, w() ? (listing()?.joined ?? []) : []) : (w()?.alsoUsedBy ?? []));
  // Aim the at-once actions at the open profile (their press reads the target set here).
  createEffect(() => {
    const r = row();
    if (!r) return;
    aimHideFor(form(), r.key, !r.hidden, r.name);
    if (r.wire?.session && project()) aimApproveFor(form(), profilesScreenCwd(), { id: r.wire.session.id, grant: r.wire.session.grant, overseerMayStart: r.wire.session.overseerMayStart }, r.name);
  });
  const setPart = (p: "models" | "start") => setProfilesPart(p);
  const setMore = (open: boolean) => {
    setProfilesMoreOpen(open);
    if (open && !profilesMoreNow()) void loadProfilesMore();
  };
  const tab = (k: "models" | "start", label: string, other: "models" | "start") => (
    <button
      type="button"
      role="tab"
      id={`profile-editor-tab-${k}`}
      class={profilesPartNow() === k ? "tab tab-active" : "tab"}
      data-local="Part tab"
      aria-selected={profilesPartNow() === k ? "true" : "false"}
      aria-controls="profile-editor-part"
      {...localOff(form())}
      aria-describedby={readingBy(form())}
      tabIndex={profilesPartNow() === k ? 0 : -1}
      onClick={() => {
        if (form().saving()) return;
        setPart(k);
      }}
      onKeyDown={(e) => {
        if (form().saving()) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          setPart(other);
          queueMicrotask(() => {
            if (typeof document !== "undefined") document.getElementById(`profile-editor-tab-${other}`)?.focus();
          });
        }
      }}
    >
      {label}
    </button>
  );
  return (
    <>
    <Show when={!form().loaded() && form().loadError() === null}>
      <div class="profiles-editor profiles-editor-loading" data-item="profiles.yours" aria-busy="true">
        <span class="visually-hidden field-label">Your profiles</span>
      </div>
    </Show>
    <Show when={form().loaded()}>
    <Show when={editorKeyOf(form()) || undefined} keyed>
      {(k) => (
    <div class="profiles-editor" data-item="profiles.yours" aria-busy={rowBusy(field() as never)}>
      <span class="visually-hidden field-label">Your profiles</span>
      <Show when={actionError()}>
        {(e) => (
          <div data-item="profiles.list#action-refused">
            <Banner tone="error" title={e()} />
          </div>
        )}
      </Show>
      <Show when={row()}>
        {(r) => (
          <div>
            <h4 class="visually-hidden" id="profile-editor-title">
              {r().name}
            </h4>
            <div class="profiles-editor-head">
              <Show
                when={yours()}
                fallback={
                  <p class="profiles-editor-name-readonly" id="profile-name-label">
                    {r().name}
                  </p>
                }
              >
                <div class="profiles-editor-name-field">
                  <TextRow field={props.part("profiles.yours" as never, namePart(k) as never) as never} copy={{ hideLabel: true }} />
                  <Show when={nameIssue(draft(), k)}>
                    {(issue) => (
                      <span class="field-error" data-item="profiles.yours#problems">
                        {issue()}
                      </span>
                    )}
                  </Show>
                </div>
              </Show>
              <DefaultField field={defaultField() as never} row={r()} form={form()} />
              <Show when={r().thisChat}>
                <div data-item="profiles.this-chat">
                  <Chip tone="info">This chat</Chip>
                  <p class="profile-muted">This chat's helpers run on this profile.</p>
                </div>
              </Show>
            </div>
            <Show when={builtIn()}>
              <p class="profile-muted" data-item="profiles.list#built-in-note">
                {builtInLine(w()?.providers ?? [])}
              </p>
              <span class="visually-hidden" data-item="profiles.yours#edit-built-in">
                A built-in profile edits in place: its first change makes a copy of yours in its place.
              </span>
            </Show>
            <Show when={inDraft() && r().editedBuiltin && copyOf()}>
              {(b) => (
                <p class="profile-muted" data-item="profiles.yours#your-version">
                  {yoursFromBuiltinLine(b())}
                </p>
              )}
            </Show>
            <Show when={project()}>
              <div data-item="profiles.approve#banner">
                <Banner
                  tone="warn"
                  title="This profile is a file in the project, so an agent or you change it there."
                  body={r().needsApproval && w()?.session ? `It asks to ${powersText(w()!.session!)}.` : undefined}
                  action={
                    <Show when={r().needsApproval && profilesScreenCwd()}>
                      <span data-item="profiles.approve">
                        <ButtonRow action={approveAction()} />
                        {/* The ButtonRow draws a failed action's own error; this line draws only the named-state override. */}
                        <Show when={profilesApproveErrorNow()}>
                          {(msg) => (
                            <span class="field-error" role="alert">
                              {msg()}
                            </span>
                          )}
                        </Show>
                      </span>
                    </Show>
                  }
                />
              </div>
            </Show>
            <div class="button-row profiles-editor-actions">
              <details
                class="profiles-more"
                open={profilesMoreOpenNow()}
                onToggle={(e) => {
                  const open = !!e.currentTarget.open;
                  if (open !== profilesMoreOpenNow()) setMore(open);
                }}
              >
                <summary
                  class="button button-sm button-ghost"
                  onClick={(e) => {
                    e.preventDefault();
                    setMore(!profilesMoreOpenNow());
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setMore(!profilesMoreOpenNow());
                    }
                  }}
                >
                  More
                </summary>
                <Show when={profilesMoreOpenNow()}>
                  <Show when={profilesMoreNow()}>{(M) => <Dynamic component={M() as unknown as Component<{ form: FormBinding<any> }>} form={form()} />}</Show>
                </Show>
              </details>
            </div>
            <div class="tabs profiles-parts" role="tablist" aria-label="Parts" data-item="profiles.yours#part-keys">
              {tab("models", "Models", "start")}
              {tab("start", "When a Chat Starts", "models")}
            </div>
            <Show when={shared()}>
              {(s) => <p class="field-hint profiles-shared">{s()}. An edit here changes it for each.</p>}
            </Show>
          </div>
        )}
      </Show>
    </div>
      )}
    </Show>
    </Show>
    </>
  );
}

// ---- When a Chat Starts (lazy after its tab click: profiles-lazy.ts) ------------------------------------------------

function StartsView(ctx: { forms: readonly FormBinding<any>[] }) {
  createEffect(() => {
    if (profilesPartNow() === "start" && !startsBodyNow()) void loadStartsBody();
  });
  const key = () => editorKeyOf(formIn(ctx.forms));
  return (
    <Show when={profilesPartNow() === "start"}>
      <div id="profile-editor-part" role="tabpanel" aria-labelledby="profile-editor-tab-start">
        <Show when={startsBodyNow()}>
          {(Body) => (
            <Show when={key() || undefined} keyed>
              {(_k) => <Dynamic component={Body() as unknown as Component<{ forms: readonly FormBinding<any>[] }>} forms={ctx.forms} />}
            </Show>
          )}
        </Show>
      </div>
    </Show>
  );
}

// ---- Models ---------------------------------------------------------------------------------------------------------

/** A model group row's fold button: its label opens or folds the row, keeping today's mark and disabled state. */
function RowToggle(props: { label: string; open: boolean; form: FormBinding<any>; onToggle(): void }) {
  return (
    <button
      type="button"
      class="button button-sm button-ghost profile-model-label"
      data-local="Role Row"
      aria-expanded={props.open}
      {...localOff(props.form)}
      aria-describedby={readingBy(props.form)}
      onClick={() => {
        if (props.form.saving()) return;
        props.onToggle();
      }}
    >
      <span class="profile-model-label-text">{props.label}</span>
    </button>
  );
}

/** The open-row worker details, loaded after the row toggle (profiles-lazy.ts); the toggle stays mounted. */
function LazyRowDetails(props: WorkerDetailsProps) {
  createEffect(() => {
    if (!workerDetailsNow()) void loadWorkerDetails();
  });
  return <Show when={workerDetailsNow()}>{(D) => <Dynamic component={D() as unknown as Component<WorkerDetailsProps>} {...props} />}</Show>;
}

function ModelsEditor(props: EditorProps<"profiles.helpers">) {
  const field = () => props.fields["profiles.helpers"];
  const form = () => field().form as unknown as FormBinding<any>;
  const row = () => currentRowOf(form());
  const r = () => row();
  const draft = () => draftOfForm(form());
  const draftRow = () => draftRowOf(form(), r());
  const yours = () => r()?.group === "yours" && !!draftRow();
  const lib = () => draftRow()?.lib ?? null;
  const h = (): Helpers | null => (lib() ? (draft().library[lib()!] ?? null) : null);
  const readOnly = () => !canEdit(r()) || r()?.group === "project";
  const open = () => new Set(profilesOpenRowsNow());
  const isOpen = (k: string) => open().has(k);
  // Through the live source: temporary state resets on switching profile, leaving the screen and closing Settings.
  const setOpen = (_k: string, _v: boolean) => profilesLive.toggleRow(_k);
  const part = <P,>(spec: (lib: string) => PartSpec<any, P>): PartBinding<P> => props.part("profiles.helpers" as never, spec(lib() ?? "") as never) as unknown as PartBinding<P>;
  const noHelpers = () => r()?.wire?.linkMissing ?? EMPTY_HELPERS;
  // "Configure Spec" opens the Spec writer's row and brings it into view (PRF-061).
  createEffect(() => {
    if (!profilesFocusSpecNow() || !h()) return;
    const el = typeof document !== "undefined" ? document.getElementById("profiles-row-spec") : null;
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.querySelector("button")?.focus();
  });
  const listing = () => profilesListingNow();
  const options = () => profilesOptionsNow();
  const unchecked = () => (props.copy as { unchecked?: { title: string; body: string; retry: string } } | undefined)?.unchecked;
  const shared = () => {
    const l = lib();
    if (!l) return null;
    return alsoUsedBy(draft().rows.filter((x) => x.key !== r()?.key && x.lib === l).map((x) => x.name));
  };
  const setAllList = () => setAllChoicesOf(profilesOptionsNow());
  const setAllCopy = () => {
    const list = setAllList();
    return { as: "select", choices: { "": { label: "Pick a model" }, ...Object.fromEntries(list.map((c, i) => [String(i), { label: c.label }])) } };
  };
  const setAllBinding = (): PartBinding<string> => {
    const list = setAllList();
    const picks = Object.fromEntries(list.map((c, i) => [String(i), { backend: c.backend, model: c.model }]));
    const choices = ["", ...list.map((_, i) => String(i))];
    const sig = list.map((c) => c.value).join("|");
    const real = form().part("profiles.helpers" as never, setAllPart(lib() ?? "", sig, choices, picks) as never) as unknown as PartBinding<string>;
    return new Proxy(real, {
      get(target, prop) {
        if (prop === "pick")
          return (v: string) => {
            const o = list[Number(v)];
            if (!o) return;
            const apply = (m: typeof import("../lib/profiles-edit-helpers")) => m.setAllProfile(form(), r()?.key ?? "", { backend: o.backend, model: o.model });
            const mod = profilesEditHelpersNow();
            if (mod) apply(mod);
            else void loadProfilesEditHelpers().then(apply);
          };
        if (prop === "disabled") return () => (target.disabled() as string | null) ?? (profilesOptionsNow() ? null : "");
        const val = Reflect.get(target, prop, target);
        return typeof val === "function" ? val.bind(target) : val;
      },
    });
  };
  const delegateRow = (key: (typeof DELEGATE_ROUTES)[number][0], label: string) => {
    const route = () => h()?.delegate[key] as { primary: { model: string }; fallback: unknown } | undefined;
    return (
      <Show when={route()}>
        {(rt) => (
          <div class="profile-model-row" classList={{ "is-open": isOpen(key) }}>
            <RowToggle label={label} open={isOpen(key)} form={form()} onToggle={() => setOpen(key, !isOpen(key))} />
            <Show when={!rt().primary.model}>
              <span class="profile-model-muted">Not set</span>
            </Show>
            <Show when={isOpen(key)}>
              <LazyRowDetails kind="delegate" form={form()} lib={lib()!} route={key} label={label} readOnly={readOnly()} unchecked={unchecked()} />
            </Show>
          </div>
        )}
      </Show>
    );
  };
  const reviewRow = (r: { id: "spec" | "reviewer"; label: string; on: boolean; off: string }) => (
    <div class="profile-model-row" classList={{ "is-open": isOpen(r.id) }} id={`profiles-row-${r.id}`}>
      <RowToggle label={r.label} open={isOpen(r.id)} form={form()} onToggle={() => setOpen(r.id, !isOpen(r.id))} />
      <span class="profile-model-muted">{r.on ? "On" : r.off}</span>
      <Show when={isOpen(r.id)}>
        <LazyRowDetails kind="review" form={form()} lib={lib()!} id={r.id} readOnly={readOnly()} unchecked={unchecked()} />
      </Show>
    </div>
  );
  return (
    <Show when={profilesPartNow() === "models" && form().loaded()}>
    <div id="profile-editor-part" role="tabpanel" aria-labelledby="profile-editor-tab-models">
    <Show when={editorKeyOf(form()) || undefined} keyed>
      {(_k) => (
    <div class="subagent-editor profile-models" data-item="profiles.helpers" aria-busy={rowBusy(field() as never)}>
      <span class="visually-hidden field-label">Models</span>
      <p class="profile-muted" data-item="profiles.helpers#intro">
        A chat can switch to these any time.
      </p>
      <Show when={shared()}>
        {(s) => (
          <p class="field-hint profiles-shared" data-item="profiles.helpers#shared">
            {s()}. An edit here changes it for each.
          </p>
        )}
      </Show>
      <Show when={h()}>
        <nav class="profile-jump" aria-label="Jump to" data-item="profiles.helpers#jump-to">
          <span class="profile-jump-label" aria-hidden="true">
            Jump to
          </span>
          <For each={[["delegate", "Delegate"], ["teams", "Teams"], ["review", "Review"], ["alignment", "Alignment"]] as const}>
            {([k, label]) => (
              <button
                type="button"
                class="button button-sm button-ghost"
                data-local="Jump To"
                {...localOff(form())}
                aria-describedby={readingBy(form())}
                onClick={() => {
                  if (form().saving()) return;
                  const el = typeof document !== "undefined" ? document.getElementById(`profiles-group-${k}`) : null;
                  el?.scrollIntoView({ block: "start" });
                  el?.focus();
                }}
              >
                {label}
              </button>
            )}
          </For>
        </nav>
      </Show>
      <Show when={!readOnly()}>
        <div class="profile-set-all">
          <ChoiceSelectRow field={setAllBinding() as never} copy={setAllCopy() as never} />
        </div>
      </Show>
      <Show when={profilesClaudeLastKnownNow(claudeListIsLastKnown())}>
        <p class="field-hint" data-item="profiles.helpers#claude-catalog">
          {LAST_KNOWN_LIST_LINE}
        </p>
      </Show>
      <Show when={profilesOptionsLoadingNow() && !options()}>
        <p class="settings-intro" role="status" data-item="frame:profiles#loading">
          Checking which models each backend offers…
        </p>
      </Show>
      <Show when={profilesOpenRowsNow().length > 0}>
        <span class="visually-hidden" data-item="profiles.helpers#row-opens">
          A row that comes to hold something Save waits for opens itself once.
        </span>
      </Show>
      <Show when={profilesFocusSpecNow()}>
        <span class="visually-hidden" data-item="profiles.helpers#configure-spec">
          Configure Spec opens the Spec writer's row, in view.
        </span>
      </Show>
      <div class="profile-model-rows">
        <Show when={draftRow()}>
          <div class="profile-model-row" data-item="profiles.yours">
            <ModelRefRow
              field={props.part("profiles.yours" as never, chatModelPart(draftRow()!.key) as never) as never}
              copy={
                {
                  picker: "ref",
                  words: {
                    keepOwn: "Keeps the chat's own model",
                    claudeCode: " · Claude Code",
                    effortDefault: "Its default",
                    chooseEffort: "Choose",
                    modelLabel: "This chat model",
                    effortLabel: "This chat effort",
                  },
                } as never
              }
            />
            <Show when={chatEffortIssue(draftRow())}>
              {(issue) => (
                <span class="field-error" data-item="profiles.yours#problems">
                  {issue()}
                </span>
              )}
            </Show>
          </div>
        </Show>
        <Show
          when={h()}
          fallback={
            <div class="profile-model-group" data-item="profiles.helpers#no-helpers">
              <p class="field-hint">{noHelpers()}</p>
              <span class="visually-hidden" data-item="profiles.helpers#shared-delete">
                Deleting the last profile that links a shared Models part removes it; deleting one of several leaves it available.
              </span>
              <div class="button-row">
                <Show when={yours() && !readOnly() && (listing()?.template || profilesLibraryNow()?.template)}>
                  <EditButton form={form()} part="choose-helpers" openKey={draftRow()?.key} both />
                </Show>
                <Show when={allRowsOf(form()).find((x) => x.isDefault && x.key !== r()?.key)}>
                  {(d) => (
                    <button
                      type="button"
                      class="button button-sm button-ghost"
                      data-local="Open Default"
                      {...localOff(form())}
                      aria-describedby={readingBy(form())}
                      onClick={() => {
                        if (form().saving()) return;
                        profilesLive.pick(d().key);
                      }}
                    >
                      Open {d().name}
                    </button>
                  )}
                </Show>
              </div>
            </div>
          }
        >
          {(x) => (
            <>
              <div data-item="profiles.helpers#delegate">
                <h4 class="profile-model-group-head" id="profiles-group-delegate" tabIndex={-1}>
                  Delegate
                </h4>
                <p class="field-hint profile-model-lede">Without a fallback, the agent asks you which model to use when a route's primary can't run.</p>
                <For each={DELEGATE_ROUTES}>{([k, label]) => delegateRow(k, label)}</For>
              </div>
              <div data-item="profiles.helpers#teams">
              <h4 class="profile-model-group-head" id="profiles-group-teams" tabIndex={-1}>
                Teams
              </h4>
              <Show
                when={x().teams}
                fallback={
                  <div data-item="profiles.helpers#team-no-model">
                    <p class="field-hint">{USES_CHATS_OWN}</p>
                    <div class="button-row">
                      <Show when={!readOnly()}>
                        <EditButton form={form()} part="choose-models" openKey={draftRow()?.key} disabled={teamsSeedOf(x().teams, profilesTeamDefaultsNow()?.defaults) ? null : ""} both={false} />
                      </Show>
                    </div>
                  </div>
                }
              >
                <For each={["coordinator", "monitor"] as const}>
                  {(role) => {
                    const name = role === "coordinator" ? "Coordinator" : "Monitor";
                    return (
                      <div class="profile-model-row" classList={{ "is-open": isOpen(role) }} id={`profiles-row-${role}`}>
                        <RowToggle label={name} open={isOpen(role)} form={form()} onToggle={() => setOpen(role, !isOpen(role))} />
                        <Show when={isOpen(role)}>
                          <LazyRowDetails kind="team" form={form()} lib={lib()!} teamRole={role} label={name} readOnly={readOnly()} unchecked={unchecked()} />
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </Show>
              <p class="field-hint profile-model-lede">{MEMBERS_LINE}</p>
              </div>
              <h4 class="profile-model-group-head" id="profiles-group-review" tabIndex={-1} data-item="profiles.helpers#review">
                Review
              </h4>
              {reviewRow({ id: "spec", label: "Spec writer", on: !!x().specWriter, off: "Off · the session writes it" })}
              <Show when={profilesAdversarialReviewNow(adversarialReviewSignal())}>
                {reviewRow({ id: "reviewer", label: "Reviewer", on: !!x().reviewer, off: "Off · no review" })}
              </Show>
              <h4 class="profile-model-group-head" id="profiles-group-alignment" tabIndex={-1} data-item="profiles.helpers#alignment">
                Alignment
              </h4>
              <ChoiceSelectRow
                field={part((l) => alignPart(l, "eagerness")) as never}
                copy={{ as: "select", choices: { host: { label: "Use host default" }, eager: { label: "Eager" }, careful: { label: "Careful" } } } as never}
              />
              <ChoiceSelectRow
                field={part((l) => alignPart(l, "style")) as never}
                copy={{ as: "select", choices: { host: { label: "Use host default" }, pm: { label: "Project manager" }, simplified: { label: "Simplified" }, default: { label: "Technical" } } } as never}
              />
              <ChoiceSelectRow
                field={part((l) => alignPart(l, "visuals")) as never}
                copy={{ as: "select", choices: { host: { label: "Use host default" }, on: { label: "On" }, off: { label: "Off" } } } as never}
              />
              <p class="field-hint" data-item="profiles.helpers#alignment-note">
                An eagerness or style change reaches this profile's open chats at their next message; Visuals, sessions started after saving.
              </p>
            </>
          )}
        </Show>
      </div>
    </div>
      )}
    </Show>
    </div>
    </Show>
  );
}

/** Settings → Profiles' editors by the page's names. */
export const PROFILES_EDITORS: Readonly<Record<string, (p: EditorProps<any>) => JSX.Element>> = {
  "profile-editor": ProfileEditor as never,
  models: ModelsEditor as never,
};

// ---- Stored in ------------------------------------------------------------------------------------------------------

function StoredIn(ctx: { forms: readonly FormBinding<any>[] }) {
  const form = () => formIn(ctx.forms);
  const listing = () => profilesListingNow();
  const library = () => profilesLibraryNow();
  const path = (p: string) => tildePath(p, home());
  const yours = () => path(listing()?.yoursFile ?? "~/.pi/agent/sova/session-profiles.json");
  const helpers = () => path(library()?.file ?? listing()?.library?.file ?? "~/.pi/agent/subagent-profiles.json");
  return (
    <Show when={form().loaded() && listing()}>
    <p class="field-hint profiles-foot" data-item="frame:profiles#stored-in">
      Stored in <code>{yours()}</code>{" "}
      <CopyButton label="Copy Path" text={() => yours()} onCopy={(t) => copyText(t, "Path copied.")} /> and <code>{helpers()}</code>{" "}
      <CopyButton label="Copy Path" text={() => helpers()} onCopy={(t) => copyText(t, "Path copied.")} />.{" "}
      <a href={FORMAT_URL} target="_blank" rel="noopener">
        File Format
      </a>
    </p>
    </Show>
  );
}

/** What the screen's live offer read is for Kit 107's "couldn't check" banner: failed, and Check Again's retry. */
export const PROFILES_OFFER = {
  failed: () => profilesOptionsErrorNow(),
  retry: () => void profilesLive.loadOptions(),
};

/** The screen's own parts that save nothing, by the page's view names. */
export const PROFILES_VIEWS: Readonly<Record<string, (ctx?: any) => JSX.Element>> = {
  "profile-list": (ctx: { forms: readonly FormBinding<any>[] }) => <ProfileList forms={ctx.forms} />,
  starts: (ctx: { forms: readonly FormBinding<any>[] }) => <StartsView forms={ctx.forms} />,
  "stored-in": (ctx: { forms: readonly FormBinding<any>[] }) => <StoredIn forms={ctx.forms} />,
};

/** The screen's declared actions, bound to the page's transport (hide, approve; restore lives in the list's view). */
export const PROFILES_ACTIONS = profilesActionsFor(profilesForm);

/**
 * Settings → Profiles (§app.settings-dialog/profiles, §app.settings-dialog/profile-editor): the profile list, the
 * editor head, Models and When a Chat Starts, drawn by the Settings kit from its page over its one staged form
 * ("Profiles") and this screen's views and editors. Read when the tab opens; the visit's temporary state (open
 * profile, part, open rows, errors) resets on leaving and closing.
 */
export function ProfilesSettingsSection(props: { cwd: string | null; chatPath?: string | null }) {
  const mountAsk = settingsSection();
  const mountRequest = profilesRequest();
  setProfilesScreenQuery(props.cwd ?? null, props.chatPath ?? null);
  createEffect(() => setProfilesScreenQuery(props.cwd ?? null, props.chatPath ?? null));
  const [opened, setOpened] = createSignal(false);
  /** Apply a section ask for Profiles: Starts selects Starts; other sections live in Models; spec opens the Spec writer row. */
  const applySectionAsk = (ask: { id: string }): void => {
    if (ask.id === "starts") {
      setProfilesPart("start");
      return;
    }
    setProfilesPart("models");
    if (ask.id === "spec") {
      setProfilesOpenRows(["spec"]);
      setProfilesFocusSpec(true);
    }
  };
  // The frame clears a section ask as soon as it finds the section element; a pure computation runs before that effect,
  // so an ask arriving while the screen is open still selects its part (master's profilesRequest effect).
  createComputed(() => {
    const ask = settingsSectionAsk();
    if (!opened() || !ask || ask.tab !== "profiles") return;
    applySectionAsk(ask);
    if (ask.id === "spec") clearSettingsSection(ask);
  });
  // A later way-in ask (a mode menu, a hash to the Spec address) picks its profile and part while the screen is open.
  createEffect(() => {
    const ask = profilesRequest();
    if (!opened() || !ask || !profilesForm.loaded() || profilesListingNow() === null) return;
    if (ask.profile && ask.profile !== OFF_KEY && ask.profile !== "off") {
      const wire = profilesListingNow()?.joined ?? [];
      const asked = ask.profile;
      const hit = wire.find((w) => w.key === asked || w.id === asked) ?? (asked.startsWith("library:") ? wire.find((w) => w.libraryId === asked.slice("library:".length)) : undefined);
      setProfilesPicked(hit?.key ?? asked);
    }
    if (ask.part) setProfilesPart(ask.part);
    if (settingsSection() === "spec") {
      clearSettingsSection();
      setProfilesPart("models");
      setProfilesOpenRows(["spec"]);
      setProfilesFocusSpec(true);
    }
    clearProfilesRequest();
  });
  // Try Again on a failed read: PageView reads the failed form again; when that read lands, redo every side read too.
  let failedRead = false;
  createEffect(() => {
    const err = profilesForm.loadError();
    if (err !== null) {
      failedRead = true;
      return;
    }
    if (profilesForm.loaded() && failedRead) {
      failedRead = false;
      void profilesLive.reload();
    }
  });
  onMount(() => {
    // The listing is read first so a way-in naming a profile by id or helper library resolves it in the list.
    void (async () => {
      await profilesForm.load();
      await profilesLive.open();
      // The frame's scroller may clear the section ask as soon as the section element draws, before the read lands:
      // re-apply the ask this visit opened with (master kept it until the editor was there).
      if (mountAsk === "starts") setProfilesPart("start");
      else if (mountAsk === "spec" || (mountRequest && settingsSectionAsk()?.id === "spec")) {
        setProfilesPart("models");
        setProfilesOpenRows(["spec"]);
        setProfilesFocusSpec(true);
      }
      setOpened(true);
    })();
  });
  onCleanup(() => {
    profilesLive.close();
    clearEditEffects();
  });
  return (
    <div class="profiles-screen">
      <PageView page={PAGE} forms={[profilesForm]} words={PROFILES_WORDS} views={PROFILES_VIEWS as never} editors={PROFILES_EDITORS as never} actions={PROFILES_ACTIONS as never} offer={PROFILES_OFFER} />
    </div>
  );
}
