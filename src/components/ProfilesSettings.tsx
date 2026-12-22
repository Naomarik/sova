import { createComputed, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show, untrack, type Component, type JSX } from "solid-js";
import { Dynamic } from "solid-js/web";
import { OFF_KEY, powersText } from "../../shared/profiles";
import type { EditorProps, FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { claudeModelName, tildePath } from "../lib/format";
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/profiles";
import { profilesForm, profilesLive } from "../lib/profiles-draft";
import { aimApproveFor, aimHideFor, aimRestoreFor, profilesActionsFor, profilesScreenCwd, setProfilesScreenQuery } from "../lib/profiles-live";
import {
  alsoUsedBy,
  CLAUDE_PROVIDER,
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
import { DELEGATE_ROUTES, EMPTY_HELPERS, MEMBERS_LINE, USES_CHATS_OWN, alignPart, alignValueOf, chatEffortIssue, chatModelPart, namePart, setAllChoicesOf, setAllPart, teamsSeedOf, type AlignKey, type DelegateRouteKey } from "../lib/profiles-parts";
import { fallbackStage, type FallbackTarget } from "../lib/profiles-fallback";
import { waitingRows, workerWords, type RoleBox, type RoleWorker } from "../lib/profiles-role-rows";
import { teamInstructionsPart, teamNumberPart, teamRolePart } from "../lib/profiles-worker-parts";
import { refLabel } from "../lib/model-names";
import {
  profilesActionErrorNow,
  profilesAdversarialReviewNow,
  profilesClaudeLastKnownNow,
  profilesCopiesNow,
  profilesDelegateSettingsNow,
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
import { claudeListIsLastKnown, LAST_KNOWN_LIST_LINE, refetchDelegateOptions } from "../lib/claude-catalog";
import { adversarialReview as adversarialReviewSignal } from "../lib/align-review";
import { clearProfilesRequest, clearSettingsSection, profilesRequest, settingsSection, settingsSectionAsk } from "../lib/settings-nav";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow } from "./form/button-row";
import { followField } from "./form/follow-field";
import { ChangedMark, changedId, rowBusy, TextRow } from "./form/rows";
import { ModelRefRow } from "./form/model-ref";
import { ChoiceSelectRow } from "./form/choice-select";
import { PartPickButton } from "./form/part-pick";
import { OpenRow, type OpenRowProps } from "./form/open-row";
import { CompositeEditButton } from "./form/composite-edit";
import { same } from "../lib/settings-kit/form";
import { clearEditEffects } from "../lib/settings-kit/composite-edit";
import { registerConfirmEscape } from "../lib/settings-kit/confirm-escape";
import { Banner, Chip, CopyButton, Icon } from "./ui";
import "./form/stored-in.css";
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
    <li class="profiles-problem" data-item="profiles.list#unreadable-file">
      <span class="profiles-pick-name">
        <span class="profiles-pick-title">{pp.x.file.split("/").pop()}</span>{" "}
        <span class="profiles-chips">
          <Chip tone="error">Can't be read</Chip>
        </span>
      </span>
      <span class="field-hint text-mono">{path(pp.x.file)}</span>
      <span class="field-error">{pp.x.error}</span>
    </li>
  );
  return (
    <Show when={form().loaded()}>
    <div class="profiles-layout" data-item="profiles.list#layout">
      <span class="visually-hidden" data-item="profiles.list#open-profile">
        {current()?.name ?? ""}
      </span>
      <div class="profiles-list-pane" data-item="profiles.list">
        <div class="form-stack">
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
        <div class="profiles-list-groups" data-item={groups().yours.some((r) => r.unsaved) ? "profiles.yours#new" : undefined}>
        <div class="form-actions">
          <EditButton form={form()} part="new" openKey={current()?.key} disabled={listing()?.error ? "" : null} focusName ownLine />
        </div>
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
            fallback={<Show when={!listing()?.error}><p class="field-hint profiles-none">None yet.</p></Show>}
          >
            <ul class="profiles-picks" aria-label="Yours">
              <For each={groups().yours}>{(r) => <ListItem r={r} form={form()} current={current()?.key} />}</For>
              <For each={problemsOf("user")}>{(x) => <Problem x={x} />}</For>
            </ul>
          </Show>
        </section>
        <section data-item="profiles.list#project">
          <h4 class="text-eyebrow profiles-group-head">{projectTitle()}</h4>
          <Show when={groups().project.length || problemsOf("project").length} fallback={<p class="field-hint profiles-none">{projectEmpty()}</p>}>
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
        <Show when={listing()?.defaultProfile?.note}>{(n) => <p class="field-hint profiles-none" data-item="profiles.default#note">{n()}</p>}</Show>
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
                ownLine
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

/** What can be done with the open profile: a menu under its button, closed by Escape, a press outside it, or another profile. */
function MoreButton(props: { form: FormBinding<any>; openKey: string }) {
  let root: HTMLDetailsElement | undefined;
  let summary: HTMLElement | undefined;
  const setMore = (open: boolean) => {
    setProfilesMoreOpen(open);
    if (open && !profilesMoreNow()) void loadProfilesMore();
  };
  createEffect((was: string | undefined) => {
    if (was !== undefined && was !== props.openKey) untrack(() => setMore(false));
    return props.openKey;
  });
  createEffect(() => {
    if (!profilesMoreOpenNow() || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
    onCleanup(
      registerConfirmEscape({
        cancel: () => setMore(false),
        opener: summary ?? null,
      }),
    );
    const outside = (e: Event) => {
      if (root && !root.contains(e.target as Node)) setMore(false);
    };
    window.addEventListener("pointerdown", outside, true);
    onCleanup(() => window.removeEventListener("pointerdown", outside, true));
  });
  return (
    <details
      class="profiles-more"
      ref={root}
      open={profilesMoreOpenNow()}
      onToggle={(e) => {
        const open = !!e.currentTarget.open;
        if (open !== profilesMoreOpenNow()) setMore(open);
      }}
    >
      <summary
        ref={summary}
        class="button"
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
        <Icon name="chevron-down" small />
      </summary>
      <Show when={profilesMoreOpenNow()}>
        <Show when={profilesMoreNow()}>{(M) => <Dynamic component={M() as unknown as Component<{ form: FormBinding<any> }>} form={props.form} />}</Show>
      </Show>
    </details>
  );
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
  // Aim the at-once actions at the open profile (their press reads the target set here).
  createEffect(() => {
    const r = row();
    if (!r) return;
    aimHideFor(form(), r.key, !r.hidden, r.name);
    if (r.wire?.session && project()) aimApproveFor(form(), profilesScreenCwd(), { id: r.wire.session.id, grant: r.wire.session.grant, overseerMayStart: r.wire.session.overseerMayStart }, r.name);
  });
  const setPart = (p: "models" | "start") => setProfilesPart(p);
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
          <div class="profiles-head">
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
                <div class="profiles-this-chat" data-item="profiles.this-chat">
                  <Chip tone="info">This chat</Chip>
                  <p class="field-hint">This chat's helpers run on this profile.</p>
                </div>
              </Show>
              <MoreButton form={form()} openKey={r().key} />
            </div>
            <Show when={builtIn()}>
              <p class="field-hint" data-item="profiles.list#built-in-note">
                {builtInLine(w()?.providers ?? [])}
              </p>
              <span class="visually-hidden" data-item="profiles.yours#edit-built-in">
                A built-in profile edits in place: its first change makes a copy of yours in its place.
              </span>
            </Show>
            <Show when={inDraft() && r().editedBuiltin && copyOf()}>
              {(b) => (
                <p class="field-hint" data-item="profiles.yours#your-version">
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
            <div class="tabs profiles-parts" role="tablist" aria-label="Parts" data-item="profiles.yours#part-keys">
              {tab("models", "Models", "start")}
              {tab("start", "When a Chat Starts", "models")}
            </div>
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

/** A worker as its folded row says it: the model, then its backend and effort, and what is wrong with the pick. */
function WorkerLines(props: { choice: RoleWorker; primary?: RoleWorker }) {
  const words = createMemo(() =>
    workerWords(props.choice, props.primary ?? null, profilesDelegateSettingsNow(), profilesOptionsNow(), profilesOptionsErrorNow()),
  );
  return (
    <span class="role-worker" classList={{ "role-worker-fallback": !!props.primary }}>
      <Show when={!props.primary}>
        <span class="role-model" classList={{ "text-mono": !!words().backend && !words().title }} title={words().title}>
          {words().model}
        </span>
      </Show>
      {/* Parts run together with a dot between two on one line, none where the line wraps (ProfilesSettings.css). */}
      <span class="role-parts">
        <Show when={props.primary}>
          <span class="role-part">
            <span class="role-slot">Fallback </span>
            <span class="role-model" classList={{ "text-mono": !!words().backend && !words().title }} title={words().title}>
              {words().model}
            </span>
          </span>
        </Show>
        <Show when={words().backend}>
          {(backend) => (
            <span class="role-part role-facts">
              <span class="visually-hidden">, </span>
              {[backend(), words().effort].filter(Boolean).join(" · ")}
            </span>
          )}
        </Show>
        <Show when={words().note}>
          {(note) => (
            <span class={`role-part role-note settings-delegate-issue-${note().tone}`}>
              <span class="visually-hidden">, </span>
              {note().text}
            </span>
          )}
        </Show>
      </span>
    </span>
  );
}

/** A role's folded value: its worker, its fallback under it, or why it has none. */
function RoleValue(props: { workers: { primary: RoleWorker; fallback: RoleWorker | null } | null | undefined; none: string }) {
  return (
    <Show when={props.workers} fallback={<span class="role-none">{props.none}</span>}>
      {(role) => (
        <>
          <WorkerLines choice={role().primary} />
          <Show when={role().fallback}>
            {(fallback) => (
              <>
                <span class="visually-hidden">. </span>
                <WorkerLines choice={fallback()} primary={role().primary} />
              </>
            )}
          </Show>
        </>
      )}
    </Show>
  );
}

/** One role: the shared row that opens, in this form's reading and saving states. */
function RoleRow(props: Omit<OpenRowProps, "busy" | "describedBy"> & { form: FormBinding<any> }) {
  return <OpenRow {...props} id={`profiles-row-${props.id}`} busy={props.form.saving()} describedBy={readingBy(props.form)} />;
}

/** A setting's value where the profile can't be edited here (a project's): its label and its words. */
function ReadOnlyRow(props: { label: string; words: string }) {
  return (
    <div class="form-row">
      <div class="form-row-text">
        <span class="form-row-label">{props.label}</span>
      </div>
      <div class="form-row-control form-row-value">{props.words}</div>
    </div>
  );
}

/** The open-row worker details, loaded after the row toggle (profiles-lazy.ts); the toggle stays mounted. */
function LazyRowDetails(props: WorkerDetailsProps) {
  createEffect(() => {
    if (!workerDetailsNow()) void loadWorkerDetails();
  });
  return <Show when={workerDetailsNow()}>{(D) => <Dynamic component={D() as unknown as Component<WorkerDetailsProps>} {...props} />}</Show>;
}

/** This chat's two rows, in today's words. */
const CHAT_WORDS = {
  keepOwn: "Keeps the chat's own model",
  claudeCode: " · Claude Code",
  effortDefault: "Its default",
  chooseEffort: "Choose",
  modelLabel: "This chat model",
  effortLabel: "This chat effort",
};
/** A chat model as This chat's select names it: a Claude Code one by its name. */
function chatModelWords(ref: string | undefined): string {
  if (!ref) return CHAT_WORDS.keepOwn;
  const id = ref.startsWith(`${CLAUDE_PROVIDER}/`) ? ref.slice(CLAUDE_PROVIDER.length + 1) : null;
  return id === null ? refLabel(ref) : `${claudeModelName(id) ?? id}${CHAT_WORDS.claudeCode}`;
}
const TEAM_ROLES = [
  ["coordinator", "Coordinator"],
  ["monitor", "Monitor"],
] as const;
const ALIGN_ROWS = {
  eagerness: { label: "Eagerness", choices: { host: { label: "Use host default" }, eager: { label: "Eager" }, careful: { label: "Careful" } } },
  style: { label: "Writing style", choices: { host: { label: "Use host default" }, pm: { label: "Project manager" }, simplified: { label: "Simplified" }, default: { label: "Technical" } } },
  visuals: { label: "Visuals", choices: { host: { label: "Use host default" }, on: { label: "On" }, off: { label: "Off" } } },
} as const satisfies Record<AlignKey, { label: string; choices: Record<string, { label: string }> }>;

function ModelsEditor(props: EditorProps<"profiles.helpers">) {
  const field = () => props.fields["profiles.helpers"];
  const form = () => field().form as unknown as FormBinding<any>;
  const row = () => currentRowOf(form());
  const r = () => row();
  const draft = () => draftOfForm(form());
  const draftRow = () => draftRowOf(form(), r());
  const yours = () => r()?.group === "yours" && !!draftRow();
  const lib = () => draftRow()?.lib ?? null;
  /** The helper half: the draft's, or (a project's profile, which has no draft) the file's own. */
  const h = (): Helpers | null => (lib() ? (draft().library[lib()!] ?? null) : r()?.group === "project" ? (r()!.wire?.library ?? null) : null);
  const readOnly = () => !canEdit(r()) || r()?.group === "project";
  const open = () => new Set(profilesOpenRowsNow());
  const isOpen = (k: string) => open().has(k);
  // Through the live source: temporary state resets on switching profile, leaving the screen and closing Settings.
  const setOpen = (_k: string, _v: boolean) => profilesLive.toggleRow(_k);
  const part = <P,>(spec: (lib: string) => PartSpec<any, P>): PartBinding<P> => props.part("profiles.helpers" as never, spec(lib() ?? "") as never) as unknown as PartBinding<P>;
  const project = () => (r()?.group === "project" ? r()!.wire : undefined);
  const noHelpers = () => r()?.wire?.linkMissing ?? EMPTY_HELPERS;
  // "Configure Spec" opens the Spec writer's row and brings it into view (PRF-061).
  createEffect(() => {
    if (!profilesFocusSpecNow() || !h()) return;
    const el = typeof document !== "undefined" ? document.getElementById("profiles-row-spec") : null;
    if (!el) return;
    // Its group at the panel's top, so the row's editor, still loading, has the room below.
    (document.getElementById("profiles-group-review") ?? el).scrollIntoView({ block: "start" });
    el.querySelector("button")?.focus();
  });
  // Choose Models and Use Default Model each take the pressed button away: focus goes on to what stands in its place,
  // never to the top of the page. A change made elsewhere (another profile picked, a discard) leaves focus alone.
  createEffect((was: { key: string | undefined; chosen: boolean } | undefined) => {
    const now = { key: editorKeyOf(form()), chosen: !!h()?.teams };
    if (was && was.key === now.key && was.chosen !== now.chosen && typeof document !== "undefined")
      queueMicrotask(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        document.querySelector<HTMLElement>(now.chosen ? "#profiles-row-coordinator button" : '[data-item="profiles.helpers#choose-models"]')?.focus();
      });
    return now;
  });
  const listing = () => profilesListingNow();
  const options = () => profilesOptionsNow();
  /** The couldn't-check banner is the editor's own, once, over every row; a row says it only when its own read failed. */
  const unchecked = () => (profilesOptionsErrorNow() ? undefined : (props.copy as { unchecked?: { title: string; body: string; retry: string } } | undefined)?.unchecked);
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
  /** Add or Remove Fallback, on the open row's own line: one button whose label flips, so focus stays on it. */
  const fallbackAction = (fallback: () => unknown, target: FallbackTarget) => {
    const variant = () => (fallback() ? "remove" : "add");
    return (
      <Show when={!readOnly()}>
        <CompositeEditButton
          field={form().field("profiles.helpers" as never) as never}
          part="fallback"
          variant={variant()}
          stage={(whole) => ({ "profiles.helpers": fallbackStage(whole["profiles.helpers"], lib()!, target, variant()) })}
        />
      </Show>
    );
  };
  const savedHelpers = createMemo((): Helpers | null => (lib() ? (savedDraftNow()?.library[lib()!] ?? null) : null));
  /** Whether a role differs from what is saved; a profile not saved yet marks none of its rows. */
  const changed = (read: (h: Helpers) => unknown): boolean => {
    const was = savedHelpers();
    const now = h();
    return !!was && !!now && !same(read(was), read(now));
  };
  const details = () => ({ form: form(), lib: lib()!, unchecked: unchecked() });
  /** A project's rows hold nothing more than their line says, but for the team roles. */
  const toggle = (key: string, more = true) => (more ? () => setOpen(key, !isOpen(key)) : undefined);
  const delegateRow = (key: DelegateRouteKey, label: string) => {
    const route = () => h()?.delegate[key] as { primary: RoleWorker; fallback: RoleWorker | null } | undefined;
    return (
      <RoleRow
        id={key}
        label={label}
        form={form()}
        summary={<RoleValue workers={route()} none="Not set" />}
        open={isOpen(key)}
        onToggle={toggle(key, !readOnly())}
        changed={changed((x) => x.delegate[key])}
        action={fallbackAction(() => route()?.fallback, { kind: "delegate", route: key })}
      >
        <LazyRowDetails kind="delegate" route={key} label={label} {...details()} />
      </RoleRow>
    );
  };
  const teamRow = (role: "coordinator" | "monitor", label: string) => {
    const saved = () => h()?.teams?.[role] as { primary: RoleWorker; fallback: RoleWorker | null } | undefined;
    return (
      <RoleRow
        id={role}
        label={label}
        form={form()}
        summary={<RoleValue workers={saved()} none={USES_CHATS_OWN} />}
        open={isOpen(role)}
        onToggle={saved() ? toggle(role) : undefined}
        changed={changed((x) => (role === "coordinator" ? [x.teams?.coordinator, x.teams?.handover] : x.teams?.monitor))}
        action={fallbackAction(() => saved()?.fallback, { kind: "team", role })}
      >
        <LazyRowDetails kind="team" teamRole={role} label={label} {...details()} readOnlyTeams={readOnly() ? (h()?.teams ?? undefined) : undefined} />
      </RoleRow>
    );
  };
  const reviewRow = (id: "spec" | "reviewer", label: string, off: string) => {
    const saved = () => (id === "spec" ? h()?.specWriter : h()?.reviewer) as { primary: RoleWorker; fallback: RoleWorker | null } | null | undefined;
    return (
      <RoleRow
        id={id}
        label={label}
        form={form()}
        summary={<RoleValue workers={saved()} none={off} />}
        open={isOpen(id)}
        onToggle={toggle(id, !readOnly())}
        changed={changed((x) => (id === "spec" ? x.specWriter : x.reviewer))}
        action={<Show when={saved()} fallback={<span class="role-none">{off}</span>}>{fallbackAction(() => saved()?.fallback, { kind: "review", id })}</Show>}
      >
        <LazyRowDetails kind="review" id={id} {...details()} />
      </RoleRow>
    );
  };
  const alignRow = (which: AlignKey) => {
    const words = ALIGN_ROWS[which];
    return (
      <Show
        when={!project()}
        fallback={<ReadOnlyRow label={words.label} words={(words.choices as Record<string, { label: string }>)[alignValueOf(h()?.alignment, which)]?.label ?? ""} />}
      >
        <ChoiceSelectRow field={part((l) => alignPart(l, which)) as never} copy={{ as: "select", choices: words.choices } as never} />
      </Show>
    );
  };
  return (
    <Show when={profilesPartNow() === "models" && form().loaded()}>
    <div id="profile-editor-part" role="tabpanel" aria-labelledby="profile-editor-tab-models">
    <Show when={editorKeyOf(form()) || undefined} keyed>
      {(_k) => (
    <div class="form-stack profile-models" data-item="profiles.helpers" aria-busy={rowBusy(field() as never)}>
      <span class="visually-hidden field-label">Models</span>
      <div class="profile-models-lead">
        <p class="field-hint" data-item="profiles.helpers#intro">
          A chat can switch to these any time.
        </p>
        <Show when={shared()}>
          {(s) => (
            <p class="field-hint" data-item="profiles.helpers#shared">
              {s()}. An edit here changes it for each.
            </p>
          )}
        </Show>
        <Show when={h()}>
          <nav class="profile-jump" aria-label="Jump to" data-item="profiles.helpers#jump-to">
            <span class="field-hint" aria-hidden="true">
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
                    el?.focus({ preventScroll: true });
                  }}
                >
                  {label}
                </button>
              )}
            </For>
          </nav>
        </Show>
      </div>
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
      <Show when={!readOnly()}>
        <div class="form-list">
          <ChoiceSelectRow field={setAllBinding() as never} copy={setAllCopy() as never} />
        </div>
      </Show>
      <Show when={draftRow() || project()}>
        <div class="form-group" data-item="profiles.yours">
          <h4 class="form-legend">This chat</h4>
          <Show
            when={draftRow()}
            fallback={
              <div class="form-list">
                <ReadOnlyRow label={CHAT_WORDS.modelLabel} words={chatModelWords(project()?.session?.model)} />
                <ReadOnlyRow label={CHAT_WORDS.effortLabel} words={project()?.session?.thinking ?? CHAT_WORDS.effortDefault} />
              </div>
            }
          >
            <div class="form-list">
              <ModelRefRow
                field={props.part("profiles.yours" as never, chatModelPart(draftRow()!.key) as never) as never}
                copy={{ picker: "ref", hideLabel: true, words: CHAT_WORDS } as never}
              />
            </div>
            <Show when={chatEffortIssue(draftRow())}>
              {(issue) => (
                <span class="field-error" data-item="profiles.yours#problems">
                  {issue()}
                </span>
              )}
            </Show>
          </Show>
        </div>
      </Show>
      <Show
        when={h()}
        fallback={
          <div class="form-group profile-no-helpers" data-item="profiles.helpers#no-helpers">
            <p class="form-empty">{noHelpers()}</p>
            <span class="visually-hidden" data-item="profiles.helpers#shared-delete">
              Deleting the last profile that links a shared Models part removes it; deleting one of several leaves it available.
            </span>
            <div class="form-actions">
              <Show when={yours() && !readOnly() && (listing()?.template || profilesLibraryNow()?.template)}>
                <EditButton form={form()} part="choose-helpers" openKey={draftRow()?.key} ownLine />
              </Show>
              <Show when={allRowsOf(form()).find((x) => x.isDefault && x.key !== r()?.key)}>
                {(d) => (
                  <button
                    type="button"
                    class="button"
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
            <div class="form-group" data-item="profiles.helpers#delegate">
              <h4 class="form-legend" id="profiles-group-delegate" tabIndex={-1}>
                Delegate
              </h4>
              <p class="field-hint">Without a fallback, the agent asks you which model to use when a route's primary can't run.</p>
              <div class="form-list">
                <For each={DELEGATE_ROUTES}>{([k, label]) => delegateRow(k, label)}</For>
              </div>
            </div>
            <div class="form-group" data-item="profiles.helpers#teams">
              <h4 class="form-legend" id="profiles-group-teams" tabIndex={-1}>
                Teams
              </h4>
              <p class="field-hint">{MEMBERS_LINE}</p>
              <div class="profile-teams" data-item={x().teams ? undefined : "profiles.helpers#team-no-model"}>
                <div class="form-list">
                  <For each={TEAM_ROLES}>{([role, label]) => teamRow(role, label)}</For>
                </div>
                <Show when={!x().teams && !readOnly()}>
                  <div class="form-actions">
                    <EditButton form={form()} part="choose-models" openKey={draftRow()?.key} disabled={teamsSeedOf(x().teams, profilesTeamDefaultsNow()?.defaults) ? null : ""} ownLine />
                  </div>
                </Show>
              </div>
            </div>
            <div class="form-group">
              <h4 class="form-legend" id="profiles-group-review" tabIndex={-1} data-item="profiles.helpers#review">
                Review
              </h4>
              <div class="form-list">
                {reviewRow("spec", "Spec writer", "Off · the session writes it")}
                <Show when={profilesAdversarialReviewNow(adversarialReviewSignal())}>{reviewRow("reviewer", "Reviewer", "Off · no review")}</Show>
              </div>
            </div>
            <div class="form-group">
              <h4 class="form-legend" id="profiles-group-alignment" tabIndex={-1} data-item="profiles.helpers#alignment">
                Alignment
              </h4>
              <p class="field-hint" data-item="profiles.helpers#alignment-note">
                An eagerness or style change reaches this profile's open chats at their next message; Visuals, sessions started after saving.
              </p>
              <div class="form-list">
                {alignRow("eagerness")}
                {alignRow("style")}
                {alignRow("visuals")}
              </div>
            </div>
          </>
        )}
      </Show>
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
    <div class="profiles-foot" data-item="frame:profiles#stored-in">
      <p class="stored-in">
        <span>
          Stored in <code>{yours()}</code>
        </span>{" "}
        <CopyButton label="Copy Path" text={() => yours()} onCopy={(t) => copyText(t, "Path copied.")} />
      </p>
      <p class="stored-in">
        and{" "}
        <span>
          <code>{helpers()}</code>.
        </span>{" "}
        <CopyButton label="Copy Path" text={() => helpers()} onCopy={(t) => copyText(t, "Path copied.")} />{" "}
        <a href={FORMAT_URL} target="_blank" rel="noopener">
          File Format
        </a>
      </p>
    </div>
    </Show>
  );
}

/** What the screen's live offer read is for Kit 107's "couldn't check" banner: failed, and Check Again's retry. */
export const PROFILES_OFFER = {
  failed: () => profilesOptionsErrorNow(),
  /** The screen's list and the one its open rows read, so one press clears both. */
  retry: () => {
    void profilesLive.loadOptions();
    refetchDelegateOptions();
  },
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
  // A row that comes to hold something Save waits for opens itself, once, when it starts to; so does a role's
  // Instructions fold. Another profile, and another visit, start over.
  let waited: { key: string | undefined; rows: ReadonlySet<string> } = { key: undefined, rows: new Set() };
  createEffect(() => {
    if (!opened() || !profilesForm.loaded()) return;
    const lib = draftRowOf(profilesForm, currentRowOf(profilesForm))?.lib;
    const helpers = lib ? draftOfForm(profilesForm).library[lib] : undefined;
    const key = editorKeyOf(profilesForm);
    const refused = (role: "coordinator" | "monitor", box: RoleBox): boolean => {
      const spec = box === "role" ? teamRolePart(lib!, role) : box === "instructions" ? teamInstructionsPart(lib!, role) : teamNumberPart(lib!, box);
      return profilesForm.part("profiles.helpers" as never, spec as never).problem() !== null;
    };
    const now = helpers ? waitingRows(helpers, refused) : { rows: [], instructions: [] };
    const rows = [...now.rows, ...now.instructions.map((role) => `fold-${role}`)];
    const fresh = rows.filter((k) => waited.key !== key || !waited.rows.has(k));
    waited = { key, rows: new Set(rows) };
    if (fresh.length > 0) untrack(() => setProfilesOpenRows([...new Set([...profilesOpenRowsNow(), ...fresh])]));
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
