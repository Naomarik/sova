import { createEffect, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { GRANTABLE, LIMIT_KEYS, OFF_KEY, PROFILE_MINOR_MODES, REMOVABLE, powersText } from "../../shared/profiles";
import type { WorkerChoice } from "../../shared/protocol";
import type { EditorProps, FormBinding, PartBinding, PartSpec } from "../../shared/settings-kit";
import { TEAM_NUMBERS } from "../../shared/subagent-limits";
import { tildePath } from "../lib/format";
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/profiles";
import { profilesForm, profilesLive } from "../lib/profiles-draft";
import { aimApproveFor, aimHideFor, aimRestoreFor, profilesActionsFor, profilesScreenCwd, setProfilesScreenQuery } from "../lib/profiles-live";
import {
  alsoUsedBy,
  builtInLine,
  derivedDefaultOf,
  deleteRefusal,
  editableDraftOf,
  listGroups,
  nameIssue,
  plainStarts,
  sharersOf,
  yoursFromBuiltinLine,
  type DraftRow,
  type Helpers,
  type ListRow,
  type ProfilesDraft,
} from "../lib/profiles-settings";
import {
  DELEGATE_ROUTES,
  EMPTY_HELPERS,
  MEMBERS_LINE,
  SHARES_WORKERS,
  USES_CHATS_OWN,
  addonPart,
  alignPart,
  chatEffortIssue,
  chatModelPart,
  delegateFallbackPart,
  delegatePrimaryPart,
  firstMessagePart,
  grantPart,
  libraryPart,
  limitPart,
  mergedDraft,
  modePart,
  noteProfileName,
  namePart,
  overseerPart,
  setAllChoicesOf,
  setAllPart,
  setRowsAndLibrary,
  singletonPart,
  specFallbackPart,
  specOnPart,
  specPrimaryPart,
  reviewerFallbackPart,
  reviewerOnPart,
  reviewerPrimaryPart,
  teamFallbackPart,
  teamInstructionsPart,
  teamNumberPart,
  teamPausePart,
  teamPrimaryPart,
  teamRolePart,
  takesWorkers,
  teamsSeedOf,
  toolPart,
} from "../lib/profiles-parts";
import { slotIssue } from "../lib/delegate-form";
import {
  profilesActionErrorNow,
  profilesAdversarialReviewNow,
  profilesClaudeLastKnownNow,
  profilesCopiesNow,
  profilesDelegateSettingsNow,
  profilesFocusSpecNow,
  profilesLibraryNow,
  profilesListingNow,
  profilesModelsNow,
  profilesOpenRowsNow,
  profilesOptionsErrorNow,
  profilesOptionsLoadingNow,
  profilesOptionsNow,
  profilesApproveErrorNow,
  profilesHideErrorNow,
  profilesPartNow,
  profilesPickedNow,
  profilesRestoreNow,
  profilesTeamDefaultsNow,
  setProfilesPart,
} from "../lib/profiles-state";
import { claudeListIsLastKnown, LAST_KNOWN_LIST_LINE } from "../lib/claude-catalog";
import { adversarialReview as adversarialReviewSignal } from "../lib/align-review";
import { PageView, type FormWords } from "./form/page";
import { ButtonRow, ChangedMark, changedId, readLineId, rowBusy, NumberRow, SwitchRow, TextRow } from "./form/rows";
import { ModelRow } from "./form/model-row";
import { ChoiceSelectRow } from "./form/choice-select";
import { Banner, Chip, CopyButton } from "./ui";
import "./ProfilesSettings.css";

/** The words Profiles' form failures are said in (PRF-003, PRF-006). */
export const PROFILES_WORDS: FormWords = {
  readFailed: "Couldn't load profiles.",
  readUnchanged: "Your profiles are unchanged.",
  saveFailed: "Couldn't save profiles.",
  saveUnchanged: "Your profiles are unchanged.",
  savePartial: "Your other changes were saved.",
};

const FORMAT_URL = "https://github.com/Naomarik/sova/blob/master/docs/profiles.md";
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** A reason as a sentence: closed with a period unless it already ends in one (or "?"). */
const sentence = (text: string): string => (/[.?!]$/.test(text) ? text : `${text}.`);

/** The page's form (the one holding profiles.yours). */
const formIn = (forms: readonly FormBinding<any>[]): FormBinding<any> => forms.find((f) => (f.spec.settings as readonly string[]).includes("profiles.yours"))!;

/** The draft in the form's three fields: rows and library, default key. */
function draftOfForm(form: FormBinding<any>): ProfilesDraft {
  return mergedDraft(
    form.field("profiles.yours" as never).value(),
    form.field("profiles.helpers" as never).value(),
    form.field("profiles.default" as never).value() as string | null,
  );
}

const thisChatOf = (l: ReturnType<typeof profilesListingNow>): string | null => (l?.thisChat && l.thisChat !== OFF_KEY ? l.thisChat : null);

/** The draft as it was read (yours and the built-ins), for the list's unchanged-built-in and footprint checks. */
function savedDraftNow(): ProfilesDraft | null {
  const l = profilesListingNow();
  return l ? editableDraftOf(l.joined ?? [], l.defaultProfile?.key ?? OFF_KEY) : null;
}

function groupsOf(form: FormBinding<any>): ReturnType<typeof listGroups> {
  const l = profilesListingNow();
  return listGroups(draftOfForm(form), l?.joined ?? [], savedDraftNow(), thisChatOf(l), profilesCopiesNow());
}

const allRowsOf = (form: FormBinding<any>): ListRow[] => {
  const g = groupsOf(form);
  return [...g.yours, ...g.project, ...g.builtin];
};

/** The open profile: the one picked (or asked for), else this chat's, else the default, else the first. */
function currentRowOf(form: FormBinding<any>): ListRow | undefined {
  const all = allRowsOf(form);
  const rows = draftOfForm(form).rows;
  const picked = profilesPickedNow();
  const copies = profilesCopiesNow();
  const hit = picked ? (all.find((r) => r.key === picked) ?? all.find((r) => r.key === copies[picked]) ?? all.find((r) => r.wire?.replaces === picked)) : undefined;
  return hit ?? all.find((r) => r.thisChat) ?? all.find((r) => r.isDefault) ?? all[0];
}

/** The row's draft half, when it is one of yours in the draft. */
const draftRowOf = (form: FormBinding<any>, r: ListRow | undefined): DraftRow | undefined => {
  if (!r) return undefined;
  return draftOfForm(form).rows.find((x) => x.key === r.key);
};

const canEdit = (r: ListRow | undefined): boolean => !!r && (r.group === "yours" || r.group === "builtin");
const formReady = (f: FormBinding<any>): boolean => f.loaded() && !f.saving();
const readingBy = (f: FormBinding<any>): string | undefined => (!f.loaded() && f.loadError() === null ? readLineId("profiles") : undefined);

/** A raw view-only local button's off state (Kit 88/119): declared reason native disabled, saving aria-disabled. */
function localOff(form: FormBinding<any>, declared = false): { disabled?: boolean; "aria-disabled"?: "true" } {
  if (form.saving()) return { "aria-disabled": "true" };
  return declared ? { disabled: true } : {};
}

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
        <div data-item="profiles.yours#new">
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
        <div class="button-row">
          <button
            type="button"
            class="button button-sm"
            data-local="New Profile"
            data-item="profiles.yours#new"
            {...localOff(form(), !!listing()?.error)}
            aria-describedby={readingBy(form())}
            onClick={() => {
              if (form().saving()) return;
              profilesLive.newProfile();
            }}
          >
            New Profile
          </button>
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
    </Show>
  );
}

// ---- The editor head ------------------------------------------------------------------------------------------------

function DefaultField(props: { field: PartBinding<string> | ReturnType<FormBinding<any>["field"]>; row: ListRow | undefined; form: FormBinding<any> }) {
  const f = () => props.field;
  const saving = () => f().form.saving();
  return (
    <fieldset class="field profiles-default" data-item="profiles.default" aria-busy={rowBusy(f() as never)}>
      <legend class="visually-hidden">Make Default</legend>
      <Show when={f().dirty()}>
        {" "}
        <ChangedMark fid="setting-profiles.default" />
      </Show>
      <span data-item="profiles.default#choose" aria-describedby={f().dirty() ? changedId("setting-profiles.default") : undefined}>
        <Show
          when={props.row?.isDefault}
          fallback={
            <button
              type="button"
              class="button button-sm"
              data-local="Make Default"
              {...localOff(props.form)}
              aria-describedby={[f().dirty() ? changedId("setting-profiles.default") : "", readingBy(props.form) ?? ""].filter(Boolean).join(" ") || undefined}
              onClick={() => {
                if (saving() || !props.row || !props.form.loaded()) return;
                profilesLive.makeDefault(props.row!.key);
              }}
            >
              Make Default
            </button>
          }
        >
          <Chip tone="accent">Default</Chip>
        </Show>
      </span>
    </fieldset>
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
  const refusedDelete = () => (row() ? deleteRefusal(draft(), row()!.key, derivedDefaultOf(listing())) : null);
  const hideAction = () => {
    const a = profilesActionsFor(form()).hide;
    const r = row();
    return r?.hidden ? { ...a, decl: { ...a.decl, label: "Show In Picker" } } : a;
  };
  const approveAction = () => profilesActionsFor(form()).approve;
  const actionError = () => profilesActionErrorNow();
  const shared = () => alsoUsedBy(yours() ? sharersOf(draft(), row()!.key, w() ? (listing()?.joined ?? []) : []) : (w()?.alsoUsedBy ?? []));
  const key = () => row()?.key ?? "";
  // Aim the at-once actions at the open profile (their press reads the target set here).
  createEffect(() => {
    const r = row();
    if (!r) return;
    aimHideFor(form(), r.key, !r.hidden, r.name);
    if (r.wire?.session && project()) aimApproveFor(form(), profilesScreenCwd(), { id: r.wire.session.id, grant: r.wire.session.grant, overseerMayStart: r.wire.session.overseerMayStart }, r.name);
  });
  const setPart = (p: "models" | "start") => {
    setProfilesPart(p);
    if (p === "start") {
      const el = typeof document !== "undefined" ? document.getElementById("settings-profiles-starts-title") : null;
      el?.scrollIntoView({ block: "start" });
      el?.focus();
    } else {
      const el = typeof document !== "undefined" ? document.getElementById("settings-profiles-models-title") : null;
      el?.scrollIntoView({ block: "start" });
      el?.focus();
    }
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
      <div class="profiles-loading-probe">
        <TextRow field={props.part("profiles.yours" as never, namePart("") as never) as never} />
      </div>
    </Show>
    <Show when={form().loaded()}>
    <div class="profiles-editor" data-item="profiles.yours" aria-busy={rowBusy(field() as never)}>
      <span class="visually-hidden field-label">Your profiles</span>
      <span class="visually-hidden" data-item="profiles.list">
        {row()?.name ?? ""}
      </span>
      <Show when={actionError()}>
        {(e) => (
          <div data-item="profiles.list#action-refused">
            <Banner tone="error" title={e()} />
          </div>
        )}
      </Show>
      <Show when={row()}>
        {(r) => (
          <div data-item="profiles.yours#duplicate">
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
                  <TextRow field={props.part("profiles.yours" as never, namePart(key()) as never) as never} />
                  <Show when={nameIssue(draft(), key())}>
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
                    <Show when={r().needsApproval && listing() !== null}>
                      <span data-item="profiles.approve">
                        <ButtonRow action={approveAction()} />
                        <Show when={approveAction().error()?.message ?? profilesApproveErrorNow()}>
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
              <details class="profiles-more">
                <summary class="button button-sm button-ghost">More</summary>
                <div class="profiles-more-menu">
                  <Show when={yours()}>
                    <button type="button" class="button button-sm button-ghost" data-local="Duplicate" data-item="profiles.yours#duplicate" {...localOff(form())} onClick={() => { if (form().saving()) return; profilesLive.duplicate(r().key); }}>
                      Duplicate
                    </button>
                  </Show>
                  <Show when={!r().unsaved}>
                    <span data-item="profiles.hide">
                      <ButtonRow action={hideAction()} />
                      <Show when={hideAction().error()?.message ?? profilesHideErrorNow()}>
                        {(msg) => (
                          <span class="field-error" role="alert">
                            {msg()}
                          </span>
                        )}
                      </Show>
                    </span>
                  </Show>
                  <Show when={yours() && r().editedBuiltin}>
                    <button type="button" class="button button-sm button-ghost" data-local="Reset to Defaults" data-item="profiles.yours#reset" {...localOff(form())} onClick={() => { if (form().saving()) return; profilesLive.resetToBuiltin(r().key); }}>
                      Reset to Defaults
                    </button>
                  </Show>
                  <Show when={yours() && !r().editedBuiltin}>
                    <span data-item="profiles.yours#delete">
                      <button
                        type="button"
                        class="button button-sm button-destructive"
                        data-local="Delete Profile"
                        {...localOff(form(), !!refusedDelete())}
                        title={refusedDelete() ?? undefined}
                        onClick={() => {
                          if (form().saving() || refusedDelete()) return;
                          profilesLive.remove(r().key);
                        }}
                      >
                        Delete
                      </button>
                      <Show when={refusedDelete()}>
                        {(why) => <span class="profile-muted">{why()}</span>}
                      </Show>
                    </span>
                  </Show>
                </div>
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
    </Show>
    </>
  );
}

// ---- When a Chat Starts ---------------------------------------------------------------------------------------------

function StartsView(ctx: { forms: readonly FormBinding<any>[] }) {
  const form = () => formIn(ctx.forms);
  const row = () => currentRowOf(form());
  const r = () => row();
  const key = () => r()?.key ?? "";
  const d = () => draftRowOf(form(), r());
  const starts = () => d()?.starts ?? plainStarts();
  const readOnly = () => !canEdit(r()) || r()?.group === "project";
  const projectReadOnly = () => r()?.group === "project";
  // Bind the open profile's parts (the form's own bindings; every row is a kit row over a part).
  const part = <P,>(spec: (key: string) => PartSpec<any, P>): PartBinding<P> => form().part("profiles.yours" as never, spec(key()) as never) as unknown as PartBinding<P>;
  noteProfileName(key(), d()?.name ?? "");
  return (
    <Show when={form().loaded()}>
    <div class="profiles-starts" data-item="profiles.yours" aria-busy={rowBusy(form().field("profiles.yours" as never) as never)}>
      <span class="visually-hidden field-label">Your profiles</span>
      <p class="profile-muted" data-item="profiles.yours#starts-intro">
        Mode and add-ons are where a chat begins; you can still change them in its mode menu. Tools and powers lock at the first message.
      </p>
      <Show when={projectReadOnly()}>
        <p class="field-hint" data-item="profiles.list#project-read-only">
          Every control here is read-only on a project's profile.
        </p>
      </Show>
      <Show when={r() && d()}>
        <fieldset class="profiles-starts-group" disabled={readOnly()}>
          <ChoiceSelectRow
            field={part((k) => modePart(k)) as never}
            copy={{ as: "select", choices: { "": { label: "This computer's default" }, normal: { label: "Normal" }, delegate: { label: "Delegate" } } } as never}
          />
        </fieldset>
        <fieldset class="profiles-starts-group" disabled={readOnly()}>
          <legend class="field-label">Add-ons</legend>
          <div class="profiles-starts-checks">
            <For each={PROFILE_MINOR_MODES}>{(m) => <SwitchRow field={part((k) => addonPart(k, m))} copy={{ form: "checkbox" }} />}</For>
          </div>
          <Show
            when={starts().minorModes !== undefined}
            fallback={<p class="field-hint">Not set: a chat starts with this computer's default add-ons.</p>}
          >
            <div data-item="profiles.yours#default-add-ons">
              <Show when={!readOnly()}>
                <button
                  type="button"
                  class="button button-sm button-ghost"
                  data-local="Use Default Add-Ons"
                  {...localOff(form())}
                  aria-describedby={readingBy(form())}
                  onClick={() => {
                    if (form().saving()) return;
                    const rows = draftOfForm(form()).rows.map((x) => (x.key === key() && x.starts ? { ...x, starts: withoutMinorModes(x.starts) } : x));
                    setRowsAndLibrary(form(), rows, draftOfForm(form()).library);
                    // Write the whole row back through the form's own part: starts.minorModes is deleted.
                  }}
                >
                  Use Default Add-Ons
                </button>
              </Show>
            </div>
          </Show>
        </fieldset>
        <fieldset class="profiles-starts-group" disabled={readOnly()}>
          <legend class="field-label">Tools</legend>
          <div class="profiles-starts-checks">
            <For each={REMOVABLE}>
              {(cap) => (
                <fieldset disabled={cap === "workers" && takesWorkers(starts().remove)}>
                  <SwitchRow
                    field={part((k) => toolPart(k, cap))}
                    copy={cap === "workers" && takesWorkers(starts().remove) ? { hint: SHARES_WORKERS } : undefined}
                  />
                </fieldset>
              )}
            </For>
          </div>
          <Show when={takesWorkers(starts().remove)}>
            <p class="field-hint">{SHARES_WORKERS}</p>
          </Show>
        </fieldset>
        <fieldset class="profiles-starts-group" disabled={readOnly()}>
          <legend class="field-label">Session powers</legend>
          <div class="profiles-starts-checks">
            <For each={GRANTABLE}>{(g) => <SwitchRow field={part((k) => grantPart(k, g))} />}</For>
          </div>
          <Show when={starts().grant.length > 0}>
            <div class="settings-team-numbers profiles-limits">
              <For each={LIMIT_KEYS}>{(k) => <NumberRow field={part((kk) => limitPart(kk, k))} />}</For>
            </div>
          </Show>
        </fieldset>
        <SwitchRow field={part((k) => singletonPart(k))} copy={{ hint: "Only one chat on this profile runs at once." }} />
        <TextRow field={part((k) => firstMessagePart(k))} copy={{ hint: "Sent as the chat's first message when it starts on this profile." }} />
        <SwitchRow field={part((k) => overseerPart(k))} />
      </Show>
    </div>
    </Show>
  );
}

function withoutMinorModes(s: NonNullable<DraftRow["starts"]>): NonNullable<DraftRow["starts"]> {
  const next = clone(s);
  delete next.minorModes;
  return next;
}

// ---- Models ---------------------------------------------------------------------------------------------------------

function WorkerRow(props: { field: PartBinding<WorkerChoice | null>; form: FormBinding<any>; label?: string; fallback?: boolean; removing?: () => void; other?: WorkerChoice | null }) {
  const info = () => profilesDelegateSettingsNow();
  const choice = () => props.field.value() ?? null;
  const issue = () =>
    info() && choice()
      ? slotIssue(info()!, profilesOptionsNow(), choice() as never, (props.other ?? null) as never, props.fallback ? "fallback" : "primary", "Delegate", true, "asks")
      : null;
  return (
    <div class="profile-worker-row" data-item={props.field.decl.id}>
      <Show when={props.label}>
        <span class="profile-worker-slot" data-item={props.label === "Primary" || props.label === "Fallback" ? "profiles.helpers#row-labels" : undefined}>
          {props.label}
        </span>
      </Show>
      <ModelRow field={props.field as never} copy={{ picker: "worker" }} />
      <Show when={issue()}>
        {(i) => (
          <p class={`settings-delegate-issue settings-delegate-issue-${i().tone}`} data-item="profiles.helpers#row-problems">
            {i().text}
          </p>
        )}
      </Show>
      <Show when={props.fallback && props.removing}>
        <button
          type="button"
          class="button button-sm button-ghost"
          data-local="Remove Row Fallback"
          data-item="profiles.helpers#fallback"
          {...localOff(props.form)}
          aria-describedby={readingBy(props.form)}
          onClick={() => {
            if (props.form.saving()) return;
            props.removing!();
          }}
        >
          Remove Fallback
        </button>
      </Show>
    </div>
  );
}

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
  const withLib = (spec: (l: string) => unknown) => (lib() ? form().part("profiles.helpers" as never, spec(lib()!) as never) : null);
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
  const rows = () => profilesDelegateSettingsNow();
  const models = () => profilesModelsNow();
  const shared = () => {
    const l = lib();
    if (!l) return null;
    return alsoUsedBy(draft().rows.filter((x) => x.key !== r()?.key && x.lib === l).map((x) => x.name));
  };
  const fallbackAction = (primary: () => WorkerChoice, fallback: WorkerChoice | null, set: (c: { primary: WorkerChoice; fallback: WorkerChoice | null }) => void, label = "Delegate") => (
    <Show when={!readOnly()}>
      <button
        type="button"
        class="button button-sm button-ghost"
        data-local="Toggle Fallback"
        data-item="profiles.helpers#fallback"
        {...localOff(form())}
        aria-describedby={readingBy(form())}
        onClick={() => {
          if (form().saving()) return;
          set({
            primary: primary(),
            fallback: fallback ? null : { backend: primary().backend, model: "", effort: "" },
          });
        }}
      >
        {fallback ? "Remove Fallback" : "Add Fallback"}
      </button>
    </Show>
  );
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
            if (o) profilesLive.setAll(r()?.key ?? "", { backend: o.backend, model: o.model });
          };
        if (prop === "disabled") return () => (target.disabled() as string | null) ?? (profilesOptionsNow() ? null : "");
        const val = Reflect.get(target, prop, target);
        return typeof val === "function" ? val.bind(target) : val;
      },
    });
  };
  const delegateRow = (key: (typeof DELEGATE_ROUTES)[number][0], label: string) => {
    const route = () => h()?.delegate[key] as { primary: WorkerChoice; fallback: WorkerChoice | null } | undefined;
    return (
      <Show when={route()}>
        {(rt) => (
          <div class="profile-model-row" classList={{ "is-open": isOpen(key) }}>
            <RowToggle label={label} open={isOpen(key)} form={form()} onToggle={() => setOpen(key, !isOpen(key))} />
            <Show when={!rt().primary.model}>
              <span class="profile-model-muted">Not set</span>
            </Show>
            <Show when={isOpen(key)}>
              <div class="profile-model-more">
                <WorkerRow field={part((l) => delegatePrimaryPart(l, key)) as never} form={form()} label={rt().fallback ? "Primary" : label} />
                <Show when={rt().fallback}>
                  <WorkerRow field={part((l) => delegateFallbackPart(l, key)) as never} form={form()} label="Fallback" fallback other={rt().primary} removing={() => {}} />
                </Show>
                {fallbackAction(() => rt().primary, rt().fallback, (c) => {
                  const spec = delegatePrimaryPart(lib()!, key);
                  form().part("profiles.helpers" as never, spec as never).pick(c.primary as never);
                  const fs = delegateFallbackPart(lib()!, key);
                  form().part("profiles.helpers" as never, fs as never).pick((c.fallback ?? null) as never);
                })}
              </div>
            </Show>
          </div>
        )}
      </Show>
    );
  };
  const reviewRow = (r: {
    id: string;
    label: string;
    on: boolean;
    off: string;
    offLine: string;
    onLine: string;
    worker: string;
    onPart: (l: string) => PartSpec<any, unknown>;
    primaryPart: (l: string) => PartSpec<any, unknown>;
    fallbackPart: (l: string) => PartSpec<any, unknown>;
  }) => {
    const fallback = () => (r.id === "spec" ? h()?.specWriter?.fallback : h()?.reviewer?.fallback);
    return (
      <div class="profile-model-row" classList={{ "is-open": isOpen(r.id) }} id={`profiles-row-${r.id}`}>
        <RowToggle label={r.label} open={isOpen(r.id)} form={form()} onToggle={() => setOpen(r.id, !isOpen(r.id))} />
        <span class="profile-model-muted">{r.on ? "On" : r.off}</span>
        <Show when={isOpen(r.id)}>
          <div class="profile-model-more">
            <SwitchRow field={part((l) => r.onPart(l)) as never} />
            <Show when={r.on} fallback={<p class="field-hint">{r.offLine}</p>}>
              <p class="field-hint settings-delegate-desc">{r.onLine}</p>
              <WorkerRow field={part((l) => r.primaryPart(l)) as never} form={form()} label={r.worker} />
              <Show when={fallback()}>
                <WorkerRow field={part((l) => r.fallbackPart(l)) as never} form={form()} label="Fallback" fallback removing={() => {}} />
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    );
  };
  return (
    <Show when={form().loaded()}>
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
            <ModelRow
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
                  <button
                    type="button"
                    class="button button-sm"
                    data-local="Choose Helpers"
                    {...localOff(form())}
                    aria-describedby={readingBy(form())}
                    onClick={() => {
                      if (form().saving()) return;
                      profilesLive.chooseHelpers(draftRow()!.key);
                    }}
                  >
                    Choose Helpers
                  </button>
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
                        <button
                          type="button"
                          class="button button-sm"
                          data-local="Choose Models"
                          {...localOff(form(), !teamsSeedOf(x().teams, profilesTeamDefaultsNow()?.defaults))}
                          aria-describedby={readingBy(form())}
                          onClick={() => {
                            if (form().saving() || !teamsSeedOf(x().teams, profilesTeamDefaultsNow()?.defaults)) return;
                            profilesLive.chooseModels(draftRow()!.key);
                          }}
                        >
                          Choose Models
                        </button>
                      </Show>
                    </div>
                  </div>
                }
              >
                <For each={["coordinator", "monitor"] as const}>
                  {(role) => {
                    const t = () => x().teams!;
                    const name = role === "coordinator" ? "Coordinator" : "Monitor";
                    return (
                      <div class="profile-model-row" classList={{ "is-open": isOpen(role) }} id={`profiles-row-${role}`}>
                        <RowToggle label={name} open={isOpen(role)} form={form()} onToggle={() => setOpen(role, !isOpen(role))} />
                        <Show when={isOpen(role)}>
                          <div class="profile-model-more">
                            <WorkerRow field={part((l) => teamPrimaryPart(l, role)) as never} form={form()} label={name} />
                            <Show when={t()[role].fallback}>
                              <WorkerRow field={part((l) => teamFallbackPart(l, role)) as never} form={form()} label="Fallback" fallback removing={() => {}} />
                            </Show>
                            <Show when={role === "monitor"}>
                              <div class="subagent-editor-sub">
                                <div class="settings-team-numbers">
                                  <NumberRow field={part((l) => teamNumberPart(l, "contextPct")) as never} copy={{ hint: TEAM_NUMBERS.contextPct.hint }} />
                                  <NumberRow field={part((l) => teamNumberPart(l, "everyMinutes")) as never} copy={{ hint: TEAM_NUMBERS.everyMinutes.hint }} />
                                </div>
                                <SwitchRow field={part((l) => teamPausePart(l)) as never} />
                                <Show when={t().monitor.usage.enabled}>
                                  <div class="settings-team-numbers">
                                    <NumberRow field={part((l) => teamNumberPart(l, "pausePct")) as never} copy={{ hint: TEAM_NUMBERS.pausePct.hint }} />
                                    <NumberRow field={part((l) => teamNumberPart(l, "resumeMarginMinutes")) as never} copy={{ hint: TEAM_NUMBERS.resumeMarginMinutes.hint }} />
                                  </div>
                                </Show>
                              </div>
                            </Show>
                            <Show when={role === "coordinator"}>
                              <div class="subagent-editor-sub">
                                <span class="subagent-editor-route-name">Handover</span>
                                <div class="settings-team-numbers">
                                  <NumberRow field={part((l) => teamNumberPart(l, "retireTimeoutMinutes")) as never} copy={{ hint: TEAM_NUMBERS.retireTimeoutMinutes.hint }} />
                                </div>
                              </div>
                            </Show>
                            <details class="overseer-fold subagent-editor-instructions" open={profilesOpenRowsNow().includes(`fold-${role}`)}>
                              <summary class="overseer-fold-summary">
                                <span class="overseer-fold-label">Instructions</span>
                                <span class="overseer-fold-meta">
                                  {t()[role].role || "No role name"} · {t()[role].instructions.trim() ? "extra instructions set" : "no extra instructions"}
                                </span>
                              </summary>
                              <div class="overseer-fold-body">
                                <TextRow field={part((l) => teamRolePart(l, role)) as never} />
                                <TextRow field={part((l) => teamInstructionsPart(l, role)) as never} copy={{ hint: `Added to the ${role}'s standing instructions in every new team.` }} />
                              </div>
                            </details>
                            <Show when={!readOnly()}>
                              <div class="button-row">
                                <button
                                  type="button"
                                  class="button button-sm button-ghost"
                                  data-local="Use Default Model"
                                  data-item="profiles.helpers#use-default-model"
                                  {...localOff(form())}
                                  aria-describedby={readingBy(form())}
                                  onClick={() => {
                                    if (form().saving()) return;
                                    profilesLive.useDefaultModel(draftRow()!.key);
                                  }}
                                >
                                  Use Default Model
                                </button>
                              </div>
                            </Show>
                          </div>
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
              {reviewRow({ id: "spec", label: "Spec writer", on: !!x().specWriter, off: "Off · the session writes it", offLine: "The session writes the spec itself.", onLine: "Without a fallback, the session writes the spec itself when the writer can't run.", worker: "Spec writer", onPart: specOnPart, primaryPart: specPrimaryPart, fallbackPart: specFallbackPart })}
              <Show when={profilesAdversarialReviewNow(adversarialReviewSignal())}>
                {reviewRow({ id: "reviewer", label: "Reviewer", on: !!x().reviewer, off: "Off · no review", offLine: "No review.", onLine: "Without a fallback, the review is recorded incomplete when the reviewer can't run.", worker: "Reviewer", onPart: reviewerOnPart, primaryPart: reviewerPrimaryPart, fallbackPart: reviewerFallbackPart })}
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
  setProfilesScreenQuery(props.cwd ?? null, props.chatPath ?? null);
  onMount(() => {
    // The listing is read first so a way-in naming a profile by id or helper library resolves it in the list.
    void (async () => {
      await profilesForm.load();
      await profilesLive.open();
    })();
  });
  onCleanup(() => profilesLive.close());
  return (
    <div class="profiles-screen">
      <PageView page={PAGE} forms={[profilesForm]} words={PROFILES_WORDS} views={PROFILES_VIEWS as never} editors={PROFILES_EDITORS as never} actions={PROFILES_ACTIONS as never} offer={PROFILES_OFFER} />
    </div>
  );
}
