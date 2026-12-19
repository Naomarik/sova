import { For, Show, createEffect, createSignal, lazy, onCleanup, onMount, type JSX } from "solid-js";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { PLACES } from "../../shared/settings/stores";
import type { FormStatus, EditorProps, RowCopy, FieldBinding, FormBinding, PartBinding, RowBinding } from "../../shared/settings-kit";
import type { MergeQueueSettings, LandHowSetting } from "../../shared/merge-queue-settings";
import type { LandHow } from "../../shared/merge-queue";
import { MERGE_LAND_HOWS } from "../../shared/project-contract";
import { scanInEffectWords, SCAN_HINT, SCAN_LABEL, SCAN_LEVELS } from "../lib/merge-queue-scan";
import { HOW_HINT, HOW_LABEL, HOW_SHORT, inEffectWords, signInWords, suggestionWords } from "../lib/merge-queue-requests";
import {
  checksCaptionOf,
  checkParts,
  confirmKeyDown,
  factSourceTag,
  hasOriginOf,
  moreChecksLabel,
  shownChecks,
  sourceTagOf,
  type CheckRow,
  type ChecksValue,
  type ProjectIds,
} from "../lib/merge-queue-form";
import { projectLockNow, MERGE_QUEUE_FORM_OPTIONS } from "../lib/settings-forms/merge-queue";
import { changeLines, deleteBranchesHint, freshChatWords, modelWords, pendingSaveTitle, squashHint, threadFolderCaption, minutes } from "../lib/merge-queue-words";
import { offParts, OFF_SETUP_LINE, turnOffWords } from "../lib/merge-queue-words";
import { namesRowWords } from "../lib/merge-queue-scan";
import { notSetUp, short } from "../lib/merge-queue";
import { notSetUpWords, setupButtonLabel } from "../lib/setup-chat";
import { fileCount } from "../lib/folder-viewer";
import { folderGroup } from "../lib/folder-sources";
import { tildePath } from "../lib/format";
import { settingsProject, closeSettings } from "../lib/settings-nav";
import { projectTabHref } from "../lib/projects-route";
import { createHeld } from "../lib/settings-kit/held";
import { rowBusy, readingId, readLineId, ChangedMark, changedId } from "./form/rows";
import { CompositeChoice } from "./form/composite-choice";
import { ModelRow } from "./form/model-row";
import { ButtonRow, NumberRow, SwitchRow } from "./form/rows";
import { PageView, type FormWords, type MultiFormWords } from "./form/page";
import { Banner, CopyButton } from "./ui";
import { MergeQueueSelect, MergeQueueChoice } from "./MergeQueueControls";
import * as S from "../lib/merge-queue-state";
import { mergeQueueLive } from "../lib/merge-queue-live";
export { mergeQueueLive };
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/merge-queue";
import "./settings/MergeQueueSettings.css";

export { MERGE_QUEUE_FORM_OPTIONS };

const LazyFolderViewer = lazy(() => import("./FolderViewer").then((m) => ({ default: m.FolderViewer })));

const mergeQueueWords = (form: FormStatus): FormWords => ({
  readFailed: "Couldn't read this project's merge queue.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the queue settings.",
  saveUnchanged: `Nothing changed on ${S.viewNow()?.target ?? S.viewNow()?.settings?.landing.target ?? "the target"}.`,
});
export const MERGE_QUEUE_WORDS: MultiFormWords = Object.assign(mergeQueueWords, {
  readFailedPage: "Couldn't read this project's merge queue.",
});

const sentence = (t: string): string => (/[.?!]$/.test(t) ? t : `${t}.`);
const reading = (): boolean => typeof window !== "undefined" && typeof document !== "undefined";
const rd = (f: RowBinding<any>): string | undefined => readingId(f) || undefined;

/** A view-only button (not a declared action): raw until Kit 88's local button lands. */
function Btn(p: {
  mark?: string;
  children: JSX.Element;
  onClick(): void;
  ghost?: boolean;
  primary?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  describedBy?: string;
  expanded?: boolean;
  class?: string;
}): JSX.Element {
  const look = p.primary ? " button-primary" : p.destructive ? " button-destructive" : p.ghost ? " button-ghost" : "";
  return (
    <button
      type="button"
      class={`button button-sm${look}${p.class ? ` ${p.class}` : ""}`}
      data-item={p.mark}
      disabled={p.disabled}
      aria-describedby={p.describedBy}
      aria-expanded={p.expanded}
      onClick={p.onClick}
    >
      {p.children}
    </button>
  );
}

/** A row's source tag, derived from its declaration's store (never a typed where-word). */
const chipOf = (id: string, text?: string): JSX.Element => (
  <span class="chip mqs-tag mq-source-chip" data-item={`${id}#source`}>
    {text ?? sourceTagOf(id) ?? ""}
  </span>
);

/** A read-only fact row, under its parity mark; `fact` adds the bare fact mark (for its view/editor declaration). */
function FactRow(p: { outer?: string; mark?: string; label: string; fact?: string; chip?: JSX.Element; children?: JSX.Element }): JSX.Element {
  const inner = (
    <div class="field row-fact mq-fact-row" data-item={p.mark}>
      {p.fact ? <span data-item={p.fact} hidden /> : null}
      <span class="field-label">{p.label}</span> <span class="fact-value">{p.children}</span>
      {p.chip}
    </div>
  );
  return p.outer ? <div data-item={p.outer}>{inner}</div> : inner;
}

const fixedChip = (): JSX.Element => chipOf("merge-queue.fixed", factSourceTag(MERGE_QUEUE["merge-queue.fixed"]));

// ---- The project bar (frame) ----

function ProjectBar(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const projects = () => S.projectsNow();
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const current = () => S.currentProjectNow();
  const target = () => view()?.target ?? settings()?.landing.target ?? "";
  const off = () => view()?.off === true;
  const ask = () => S.askSwitchNow();
  const switchName = () => (projects() ?? []).find((p) => p.id === ask())?.name ?? "the other project";
  const currentName = () => (projects() ?? []).find((p) => p.id === S.pickedNow())?.name ?? current()?.name ?? "this project";
  const setUp = () => {
    const v = view();
    return !!v && v.served && !v.off && !notSetUp(v);
  };
  const blocked = () => {
    const b = settings()?.editBlocked;
    return b ? sentence(b) : null;
  };
  const pending = () => settings()?.pendingSave ?? null;
  const readLine = readLineId("merge-queue");
  const desc = () => (ctx.reading() ? readLine : undefined);
  const pendingBody = (p: NonNullable<ReturnType<typeof pending>>): string => {
    const s = settings();
    const lines = s ? changeLines(p.changes, s).join("; ") : "";
    return `${lines}.${p.failed ? ` ${p.failed.replace(/[.]$/, "")}.` : ""}`;
  };
  return ((S.startedNow()) ? <div class="mqs-head">
        {(((projects() ?? []).length > 0) ? <div class="mqs-project" data-item="frame:merge-queue#scope">
            <MergeQueueSelect
              label="Project"
              source={{ value: () => current()?.id ?? "", change: (next) => void mergeQueueLive.pickProject(next) }}
              options={(projects() ?? []).map((p) => ({ value: p.id, label: p.name }))}
              disabled={ctx.reading() || S.busyNow()}
              describedBy={desc()}
            />
          </div> : null)}
        {((ask()) ? <div class="mqs-confirm" role="group" aria-label="Unsaved changes" data-item="merge-queue.save-project#unsaved-switch">
            <p class="text-body">Your changes to {currentName()}'s queue settings aren't saved.</p>
            <p class="text-caption">Save them first, or discard them and switch to {switchName()}.</p>
            <div class="button-row">
              <Btn mark="merge-queue.save-project#keep-editing" ghost disabled={ctx.reading()} describedBy={desc()} onClick={() => mergeQueueLive.keepEditing()}>
                Keep Editing
              </Btn>
              <Btn mark="merge-queue.save-project#discard-and-switch" disabled={ctx.reading()} describedBy={desc()} onClick={() => void mergeQueueLive.discardAndSwitch()}>
                Discard and Switch
              </Btn>
            </div>
          </div> : null)}
        {((S.projectsLoadingNow()) ? <p class="text-caption text-muted" data-item="frame:merge-queue#loading">
            Reading the projects.
          </p> : null)}
        {((S.projectsErrorNow()) ? <p class="text-caption text-muted" role="alert" data-item="frame:merge-queue#load-error">
              Couldn't read the projects. {(S.projectsErrorNow())!}
            </p> : null)}
        {((S.startedNow() && !S.projectsErrorNow() && projects() !== null && (projects() ?? []).length === 0) ? <p class="text-caption text-muted" data-item="frame:merge-queue#empty">
            No projects yet. Add one on the Projects page and its queue shows here.
          </p> : null)}
        {((current() && S.queueLoadingNow()) ? <p class="text-caption text-muted" data-item="frame:merge-queue#loading">
            Reading the merge queue.
          </p> : null)}
        {((current() && S.queueErrorNow() !== null && ctx.forms.every((f) => f.loaded())) ? <p class="text-caption text-muted" role="alert" data-item="frame:merge-queue#load-error">
            Couldn't read this project's merge queue. {S.queueErrorNow()}{" "}
            <a href={projectTabHref(current()!.id, "merge-queue")} onClick={() => closeSettings()}>
              Open Its Merge Queue
            </a>
          </p> : null)}
        {((view()) ? <div class="spread mqs-from-row">
            <div data-item="merge-queue.source#from">
              <p class="text-caption text-muted mqs-from" data-item="merge-queue.source">
                From {target()} at <span class="text-mono">{short(settings()?.at ?? "")}</span>{" "}
                <span class="chip mqs-tag">{sourceTagOf("merge-queue.source") ?? "Project file"}</span>
              </p>
            </div>
            {((!off()) ? <span class="setup-chat-act" data-item="merge-queue.setup-chat#opening">
                <span data-item={S.setupErrorNow() ? "merge-queue.setup-chat#error" : undefined}>
                  <ButtonRow action={mergeQueueLive.setupAction} label={S.setupRunningNow() ? "Opening…" : setupButtonLabel(setUp())} />
                </span>
                {((S.setupOpenedNow()) ? <span class="visually-hidden" role="status" data-item="merge-queue.setup-chat#opened">
                      {(S.setupOpenedNow())!}
                    </span> : null)}
              </span> : <span class="text-caption text-muted" data-item="merge-queue.on#off-note">{OFF_SETUP_LINE}</span>)}
          </div> : null)}
        {((settings()?.projectFileDiffers) ? <p class="mqs-note" role="note" data-item="merge-queue.source#differs">
            The project folder's <span class="text-mono">.sova/project.json</span> differs from {target()}'s. These are {target()}'s values, which the queue uses.
          </p> : null)}
        {((blocked()) ? <p class="mqs-note mqs-blocked" data-item="merge-queue.save-project#blocked">
              {(blocked())!}
            </p> : null)}
        {((pending()) ? <div data-item={(pending())!.failed ? "merge-queue.save-project#waiting-failed" : "merge-queue.save-project#waiting"} role={(pending())!.failed ? "alert" : undefined}>
              <Banner
                tone={(pending())!.failed ? "warn" : "info"}
                title={pendingSaveTitle((pending())! as never, !!(pending())!.failed)}
                body={pendingBody((pending())! as never)}
                action={
                  <Btn mark="merge-queue.save-project#cancel-waiting" ghost disabled={ctx.reading() || S.pendingBusyNow()} describedBy={desc()} onClick={() => void mergeQueueLive.cancelPendingSave()}>
                    Cancel Save
                  </Btn>
                }
              />
            </div> : null)}
        {((S.pendingErrorNow()) ? <p class="field-error" role="alert">
              {(S.pendingErrorNow())!}
            </p> : null)}
        {((S.lastSaveNow()?.text === CANCELLED_WAITING) ? <p class="text-caption" role="status" data-item="merge-queue.save-project#cancel-waiting">
            {CANCELLED_WAITING}
          </p> : null)}
      </div> : null);
}

const CANCELLED_WAITING = "Cancelled the waiting save. Nothing changed.";

// ---- Project setup ----

function ProjectSetup(): JSX.Element {
  const view = () => S.viewNow();
  const bare = () => {
    const v = view();
    return !!v && !v.off && (!!v.invalid || notSetUp(v));
  };
  const words = () => notSetUpWords("settings", view()?.target ?? "main");
  const suggestion = () => suggestionWords(S.settingsNow()?.how ?? { effective: "local" });
  return ((bare()) ? <div class="stack-2 mqs-setup">
        {((view()?.invalid) ? <p class="mqs-note" data-item="merge-queue.setup#unavailable">
            <span data-item="merge-queue.setup" hidden />
            This project's <span class="text-mono">.sova/project.json</span> can't be read, so its queue settings are unavailable.
          </p> : null)}
        {((!view()?.invalid) ? <div class="mqs-setup-empty" data-item="merge-queue.setup#not-set-up">
            <span data-item="merge-queue.setup" hidden />
            <p class="list-title">{words().title}</p>
            <p class="text-caption">{words().body}</p>
          </div> : null)}
        {((suggestion()) ? <p class="text-caption text-muted" data-item="merge-queue.setup#suggestion">
              <span data-item="merge-queue.setup" hidden />
              {(suggestion())!}
            </p> : null)}
      </div> : null);
}

// ---- The queue switch's confirm, status and off note ----

function QueueNote(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const ask = () => S.askingNow();
  const readLine = readLineId("merge-queue");
  return (
    <>
      <Show when={ask()}>
        {(n) => {
          const w = () => turnOffWords(n());
          return (
            <div
              class="mqs-confirm"
              role="group"
              aria-label="Confirm turning off the merge queue"
              data-item="merge-queue.on#confirm"
              onKeyDown={(e: KeyboardEvent) => confirmKeyDown(e, () => mergeQueueLive.cancelSwitchOff())}
            >
              <p class="text-body">{w().title}</p>
              <p class="text-caption">{w().line}</p>
              <Show when={w().requests}>{(r) => <p class="text-caption">{r()}</p>}</Show>
              <Show when={w().branches.length}>
                <ul class="mqs-confirm-list">
                  <For each={w().branches}>{(b) => <li class="text-mono">{b}</li>}</For>
                </ul>
              </Show>
              <div class="button-row">
                <Btn
                  mark="merge-queue.on#cancel-off"
                  ghost
                  disabled={ctx.reading() || S.switchBusyNow()}
                  describedBy={ctx.reading() ? readLine : undefined}
                  onClick={() => mergeQueueLive.cancelSwitchOff()}
                >
                  Cancel
                </Btn>
                <Btn
                  mark="merge-queue.on#turn-off"
                  destructive
                  disabled={ctx.reading() || S.switchBusyNow()}
                  describedBy={ctx.reading() ? readLine : undefined}
                  onClick={() => void mergeQueueLive.confirmSwitchOff()}
                >
                  {S.switchBusyNow() ? "Turning Off…" : w().confirm}
                </Btn>
              </div>
            </div>
          );
        }}
      </Show>
      {((S.switchOutcomeNow()) ? <p class="text-caption" role="status" data-item="merge-queue.on#outcome">
            {(S.switchOutcomeNow())!}
          </p> : null)}
      {((S.switchRefusedNow()) ? <p class="field-error" role="alert" data-item="merge-queue.on#refused">
            {(S.switchRefusedNow())!}
          </p> : null)}
      {((S.viewNow()?.off === true) ? <><p class="mqs-note mqs-off-line" data-item="merge-queue.on#off-note">
          {offParts(S.viewNow()?.target ?? "master").title} {offParts(S.viewNow()?.target ?? "master").body}
        </p>
        <p class="mqs-note" data-item="merge-queue.on#off-note">
          {OFF_SETUP_LINE}
        </p></> : null)}
    </>
  );
}

// ---- The Landing and Scan editors (effective choice, Clear Override, the Keep it pending flow) ----

function OverrideEditor(kind: "land" | "scan", props: EditorProps<"merge-queue.land" | "merge-queue.land-here"> | EditorProps<"merge-queue.scan" | "merge-queue.scan-here">): JSX.Element {
  const land = kind === "land";
  const ids = land ? { project: "merge-queue.land", computer: "merge-queue.land-here" } : { project: "merge-queue.scan", computer: "merge-queue.scan-here" };
  const fields = props.fields as Record<string, FieldBinding<any>>;
  const projectField = fields[ids.project]!;
  const thisField = fields[ids.computer]!;
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const how = (): LandHowSetting => settings()?.how ?? { effective: "local", from: "default" };
  const scan = () => settings()?.landing.scan ?? { effective: "names-and-secrets", from: "default" };
  const effective = (): string => (land ? how().effective : scan().effective);
  const from = (): string => (land ? how().from : scan().from);
  const picked = () => (land ? S.landPickedNow() : S.scanPickedNow());
  const where = () => (land ? S.landWhereNow() : S.scanWhereNow());
  const error = () => (land ? S.landErrorNow() : S.scanErrorNow());
  const status = () => (land ? S.landStatusNow() : S.scanStatusNow());
  const target = () => view()?.target ?? "";
  const labels: Record<string, string> = land ? HOW_LABEL : SCAN_LABEL;
  const hints: Record<string, string> = land ? HOW_HINT : SCAN_HINT;
  const choices: readonly string[] = land ? MERGE_LAND_HOWS : SCAN_LEVELS;
  const selected = (): string => picked() ?? effective();
  const suggestion = () => (land ? suggestionWords(how()) : null);
  const signIn = () => (land ? signInWords({ effective: selected() as LandHow, signIn: S.landPickedNow() ? undefined : how().signIn }) : null);
  const inEffect = () => (land ? inEffectWords(how()) : scanInEffectWords(scan()));
  const legend = land ? "How it lands" : "Scan for private names and secrets";
  const rdNow = () => rd(projectField);
  const disabled = () => projectField.disabled() !== null || thisField.disabled() !== null || S.busyNow();
  const failed = () => {
    const a = thisField.atOnce();
    return a?.state === "failed" ? a.failure.message : null;
  };
  const statusText = () => error() ?? status() ?? S.lastSaveNow()?.text ?? null;
  return ((view() !== null) ? <div class={`mq-landhow${land ? "" : " mq-scan"}`} role="group" aria-labelledby={`mq-${kind}-label`}>
        <div class="spread mq-landhow-head">
          <span class="field-hint">{inEffect()}</span>
          {((from() === "computer" && !disabled()) ? <Btn
              mark={`${ids.computer}#clear`}
              ghost
              disabled={rdNow() !== undefined || S.busyNow()}
              describedBy={rdNow()}
              onClick={() => void (land ? mergeQueueLive.clearLandOverride() : mergeQueueLive.clearScanOverride())}
            >
              Clear Override
            </Btn> : null)}
          {((from() === "computer" && disabled()) ? <span class="chip mqs-tag" data-item={`${ids.computer}#clear`}>
              Clear Override
            </span> : null)}
        </div>
        <CompositeChoice
          field={projectField}
          legend={legend}
          options={choices.map((value) => ({
            key: value,
            label: labels[value]!,
            hint: hints[value]!,
            is: (v: string | undefined) => v === selected(),
            opensSetup: () => (land ? mergeQueueLive.pickLand(value as LandHow) : mergeQueueLive.pickScan(value as never)),
          }))}
        />
        {((suggestion()) ? <p class="text-caption text-muted mq-landhow-suggest" data-item="merge-queue.land#suggested">
              {(suggestion())!}
            </p> : null)}
        {((signIn()) ? <p class="text-caption mq-landhow-warn" role="note" data-item="merge-queue.land#sign-in">
              {(signIn())!}
            </p> : null)}
        {((picked()) ? <div class="mqs-confirm mq-landhow-save" role="group" aria-labelledby={`mq-keep-${kind}-name`} data-item={ids.computer}>
            <span id={`mq-keep-${kind}-name`} class="visually-hidden">
              This computer only
            </span>
            <p class="field-label">Keep it</p>
            <MergeQueueChoice
              cards
              label="Keep it"
              class="mq-landhow-where"
              source={{ value: where, change: (w) => (land ? mergeQueueLive.setLandWhere(w === "project" ? "project" : "computer") : mergeQueueLive.setScanWhere(w === "project" ? "project" : "computer")) }}
              options={[
                {
                  value: "computer",
                  label: "This computer only",
                  hint: `${land ? "Applies at once" : "Applies from the next run"} and wins over the project file. Nothing is committed.`,
                  mark: `${ids.computer}#this-computer`,
                },
                { value: "project", label: "Project file", hint: `Shared with everyone who runs Sova on this repo. Saved as one commit on ${target()}.`, mark: `${ids.project}#project-file` },
              ]}
              disabled={disabled() || rdNow() !== undefined}
            />
            {((where() === "project" ? projectLockNow() : null) ? <p class="text-caption mq-landhow-warn" role="note">
                  {(where() === "project" ? projectLockNow() : null)!}
                </p> : null)}
            <div class="button-row">
              {((where() === "computer") ? <Btn
                  mark={`${ids.computer}#save`}
                  primary
                  disabled={disabled() || rdNow() !== undefined}
                  describedBy={rdNow()}
                  onClick={() => void (land ? mergeQueueLive.saveLandComputer() : mergeQueueLive.saveScanComputer())}
                >
                  Save on This Computer
                </Btn> : 
                  <Btn
                    mark={`${ids.project}#save`}
                    primary
                    disabled={disabled() || rdNow() !== undefined || projectLockNow() !== null}
                    describedBy={rdNow()}
                    onClick={() => void (land ? mergeQueueLive.saveLandProject() : mergeQueueLive.saveScanProject())}
                  >
                    Save to Project File
                  </Btn>
                )}
              <Btn
                mark={`${ids.computer}#cancel`}
                ghost
                disabled={disabled() || rdNow() !== undefined}
                describedBy={rdNow()}
                onClick={() => (land ? mergeQueueLive.cancelLand() : mergeQueueLive.cancelScan())}
              >
                Cancel
              </Btn>
            </div>
          </div> : null)}
        {((failed()) ? <span class="field-error mq-error" role="alert" data-item={`${ids.computer}#failed`}>
              {sentence((failed())!)}
            </span> : null)}
        {((statusText()) ? <p class="text-caption mq-error" role={error() ? "alert" : "status"} data-item={`${ids.computer}#status`}>
              {(statusText())!}
            </p> : null)}
      </div> : 
        <>
          <fieldset class="field row-choice" data-item={ids.project} aria-busy={rowBusy(projectField)}>
            <legend class="field-label">{legend}</legend>
          </fieldset>
          <Show when={failed()}>
            {(message) => (
              <span class="field-error mq-error" role="alert" data-item={`${ids.computer}#failed`}>
                {sentence(message())}
              </span>
            )}
          </Show>
        </>
      );
}

// ---- The Checks editor (the composite over its parts) ----

const checkSpecCache = new WeakMap<object, Map<string, ReturnType<typeof checkParts>>>();
function partsFor(field: object, row: CheckRow): ReturnType<typeof checkParts> {
  let map = checkSpecCache.get(field);
  if (!map) checkSpecCache.set(field, (map = new Map()));
  let hit = map.get(row.id);
  if (!hit) map.set(row.id, (hit = checkParts(row)));
  return hit;
}

function ChecksEditor(props: EditorProps<"merge-queue.checks">): JSX.Element {
  const field = props.fields["merge-queue.checks"];
  const value = () => field.value() as ChecksValue | undefined;
  const rows = (): readonly CheckRow[] => (Array.isArray(value()) ? (value() as readonly CheckRow[]) : []);
  const showAll = () => S.showAllChecksNow();
  const visible = () => shownChecks(value() ?? null, showAll());
  const more = () => moreChecksLabel(value() ?? null, showAll());
  const rdNow = () => rd(field);
  const badCheck = (): CheckRow | null => rows().find((row) => props.part("merge-queue.checks", partsFor(field, row).minutes).problem() !== null) ?? null;
  return ((S.viewNow() !== null) ? <fieldset class="field row-group mq-checks" data-item="merge-queue.checks" aria-busy={rowBusy(field)} aria-describedby={rdNow()}>
        <legend class="field-label">
          Checks
          <Show when={field.dirty()}>
            {" "}
            <ChangedMark fid="setting-merge-queue.checks" />
          </Show>
        </legend>
        <p class="text-caption text-muted" data-item="merge-queue.checks#caption">
          {checksCaptionOf(value() ?? null)}
        </p>
        <For each={visible()}>
          {(row) => {
            const parts = partsFor(field, row);
            const minutesPart = () => props.part("merge-queue.checks", parts.minutes);
            const rerunPart = () => props.part("merge-queue.checks", parts.rerun);
            const whenPart = () => props.part("merge-queue.checks", parts.when);
            const whenId = () => `setting-${whenPart().decl.id}`;
            const why = () => (whenPart().form.loaded() ? whenPart().disabled() : null);
            const described = () =>
              [rd(whenPart()), whenPart().problem() && `${whenId()}-error`, why() && `${whenId()}-why`, whenPart().dirty() && changedId(whenId())].filter(Boolean).join(" ") || undefined;
            return (
              <div class="mq-check-row" data-check={row.id}>
                <div class="mq-check-line">
                  <NumberRow field={minutesPart() as PartBinding<number>} copy={{ unit: "min" } as RowCopy<number>} />
                  <SwitchRow field={rerunPart()} />
                </div>
                {((badCheck()?.id === row.id) ? <div data-item="merge-queue.checks#time-limit-problem" hidden /> : null)}
                <fieldset class="field row-choice mq-when" data-item={whenPart().decl.id} aria-busy={rowBusy(whenPart())} aria-describedby={described()}>
                  <legend class="field-label">
                    {whenPart().decl.label}
                    <Show when={whenPart().dirty()}>
                      {" "}
                      <ChangedMark fid={whenId()} />
                    </Show>
                  </legend>
                  <MergeQueueChoice
                    label={whenPart().decl.label}
                    cards
                    source={{ value: () => (whenPart().value() as string | undefined) ?? "always", change: (v) => whenPart().pick(v) }}
                    options={[
                      { value: "always", label: "Every time", mark: "merge-queue.checks#every-time" },
                      { value: "picked", label: "Only when picked", mark: "merge-queue.checks#only-when-picked" },
                    ]}
                    disabled={whenPart().disabled() !== null}
                  />
                  {((whenPart().problem()) ? <span class="field-error" id={`${whenId()}-error`} data-item={`${whenPart().decl.id}#problems`}>
                        {(whenPart().problem())!}
                      </span> : null)}
                  {((why()) ? <span class="field-hint row-why" id={`${whenId()}-why`}>
                        {(why())!}
                      </span> : null)}
                  {((whenPart().atOnce()?.state === "failed") ? <span class="field-error" role="alert" data-item={`${whenPart().decl.id}#failed`}>
                      {(whenPart().atOnce() as { failure: { message: string } }).failure.message}
                    </span> : null)}
                </fieldset>
              </div>
            );
          }}
        </For>
        {((more()) ? <Btn mark="merge-queue.checks#show-more" ghost class="mqs-more" disabled={rdNow() !== undefined} describedBy={rdNow()} expanded={showAll()} onClick={() => mergeQueueLive.toggleShowAll()}>
              {(more())!}
            </Btn> : null)}
      </fieldset> : 
        <fieldset class="field row-group" data-item="merge-queue.checks" aria-busy={rowBusy(field)}>
          <legend class="field-label">Checks</legend>
        </fieldset>
      );
}

/** The checks composite's part specs, shared with R1's named states so a part is bound once. */
export const mergeQueueCheckParts = partsFor;

// ---- The model rows (Review and Merge thread) ----

function ModelEditor(which: "review" | "thread", props: EditorProps<"merge-queue.review-model"> | EditorProps<"merge-queue.thread-model">): JSX.Element {
  const id = `merge-queue.${which}-model`;
  const field = (props.fields as Record<string, FieldBinding<any>>)[id]!;
  const chooseMark = which === "review" ? "merge-queue.review-model#choose" : "merge-queue.thread-model#choose";
  const model = () => {
    const s = S.settingsNow();
    return s ? (which === "review" ? s.review.model : s.thread.model) : null;
  };
  const words = () => (model() ? modelWords(model()!) : { value: "Same as new chats" });
  const rdNow = () => rd(field);
  const failed = () => {
    const a = field.atOnce();
    if (a?.state === "failed") return a.failure.message;
    const me = S.modelErrorNow();
    return me && me.which === which ? me.message : null;
  };
  const value = () => field.value() as { model: string; thinking?: string } | null | undefined;
  const hasPick = () => value() !== null || !!model()?.picked;
  const choosing = () => S.modelChoosingNow() === which;
  createEffect(() => {
    if (choosing() && field.atOnce()?.state === "saved") S.setModelChoosing(null);
  });
  return (
    <fieldset class="field row-model mq-model-row" data-item={id} aria-busy={rowBusy(field)}>
      <legend class="visually-hidden">{field.decl.label}</legend>
      <div class="item-head" data-item="merge-queue.review-model#shown">
        <span class="field-label">{field.decl.label}</span>{" "}
        <span class="fact-value">
          {words().value}
          {((words().today) ? <span class="text-muted"> ({(words().today)!} today)</span> : null)}
        </span>
        {((words().why) ? <span class="field-hint"> {(words().why)!}</span> : null)}
        {chipOf(id)}
      </div>
      <div class="button-row">
        <Btn mark={chooseMark} ghost disabled={rdNow() !== undefined || field.disabled() !== null} describedBy={rdNow()} expanded={choosing()} onClick={() => mergeQueueLive.toggleModelPicker(which)}>
          Change
        </Btn>
        {((hasPick() && !field.disabled()) ? <Btn mark="merge-queue.review-model#use-new-chat-model" ghost disabled={rdNow() !== undefined} describedBy={rdNow()} onClick={() => void mergeQueueLive.useNewChatModel(which)}>
            Use New-Chat Model
          </Btn> : null)}
      </div>
      {((choosing() && S.viewNow() !== null) ? <div class="mq-model-picker" data-item={chooseMark}>
          <ModelRow
            field={field as never}
            copy={{ picker: "pick", hint: which === "review" ? "Applies from the next review; one running keeps its model." : "Applies from the next fresh merge thread." } as unknown as RowCopy<unknown>}
          />
        </div> : null)}
      {((failed()) ? <p class="field-error" role="alert" data-item="merge-queue.review-model#save-error">
            Couldn't save it: {sentence((failed())!)}
          </p> : null)}
    </fieldset>
  );
}

// ---- The read-only fact views and the rows drawn in editors ----

function LandingRows(props: EditorProps<"merge-queue.squash" | "merge-queue.push" | "merge-queue.delete-branches">): JSX.Element {
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const target = () => view()?.target ?? settings()?.landing.target ?? "the target";
  const local = () => (settings()?.how?.effective ?? "local") === "local";
  const hasOrigin = () => hasOriginOf(view());
  const squash = props.fields["merge-queue.squash"];
  const push = props.fields["merge-queue.push"] as unknown as FieldBinding<boolean>;
  const del = props.fields["merge-queue.delete-branches"];
  return (
    <>
      <FactRow mark="merge-queue.target" label="Lands into" chip={chipOf("merge-queue.target")}>
        <span class="text-mono">{view()?.target ?? "…"}</span>
      </FactRow>
      {((local()) ? <><div class="mq-tag-row">
          <SwitchRow field={squash} copy={{ get hint() { return squashHint(squash.value() === true, target()); } } as RowCopy<boolean>} />
          {chipOf("merge-queue.squash")}
        </div>
        <div class="mq-tag-row">
          <SwitchRow
            field={({ ...push, disabled: () => push.disabled() ?? (!hasOrigin() ? "" : null) }) as FieldBinding<boolean>}
            copy={{ get hint() { return hasOrigin() ? undefined : "This project has no origin, so nothing is pushed."; } } as RowCopy<boolean>}
          />
          {chipOf("merge-queue.push")}
        </div></> : null)}
      <div class="mq-tag-row">
        <SwitchRow field={del} copy={{ get hint() { return deleteBranchesHint(del.value() === true); } } as RowCopy<boolean>} />
        {chipOf("merge-queue.delete-branches")}
      </div>
    </>
  );
}

function NamesRow(): JSX.Element {
  const settings = () => S.settingsNow();
  return (
    <FactRow
      outer="merge-queue.names#row"
      mark="merge-queue.names"
      label="Private names"
      chip={chipOf("merge-queue.names", PLACES.computer)}
    >
      {namesRowWords(settings()?.landing.names ?? { setUp: false, count: 0 }, settings()?.landing.scan.effective ?? "names-and-secrets")}
    </FactRow>
  );
}

function ChecksRows(props: EditorProps<"merge-queue.reuse">): JSX.Element {
  const mode = S.settingsNow()?.checks.mode ?? "test-command";
  const maxMin = S.settingsNow()?.fixed.checkMaxMin ?? 30;
  const reuse = props.fields["merge-queue.reuse"];
  return (
    <>
      {((mode !== "none" && mode !== "unset") ? <div class="mq-tag-row">
          <SwitchRow
            field={reuse}
            copy={{ get hint() { return reuse.value() === false ? "Every check runs in full." : "A test file that already passed on exactly this code isn't run again; a few are re-checked at each landing. Reruns and releases always run in full."; } } as RowCopy<boolean>}
          />
          {chipOf("merge-queue.reuse")}
        </div> : null)}
      <FactRow mark="merge-queue.fixed#longest-check" fact="merge-queue.fixed" label="Longest a check runs" chip={fixedChip()}>
        {maxMin} min
      </FactRow>
    </>
  );
}

function BeforeChecks(): JSX.Element {
  const settings = () => S.settingsNow();
  const steps = () => settings()?.setup.steps ?? [];
  const install = () => settings()?.install;
  const regenerate = () => settings()?.regenerate;
  const retrySec = () => settings()?.fixed.setupRetrySec ?? 60;
  return (
    <>
      <FactRow
        outer="merge-queue.before-checks#setup"
        mark="merge-queue.before-checks"
        label="Setup"
        chip={chipOf("merge-queue.before-checks")}
      >
        {steps().length ? `${steps().length} step${steps().length === 1 ? "" : "s"}: ${steps().map((x) => x.label ?? x.id).join(", ")}` : "None"}
      </FactRow>
      <FactRow outer="merge-queue.before-checks#install" label="Install">
        {install() ? `When ${install()!.inputs.length ? install()!.inputs.join(", ") : "its inputs"} change${install()!.inputs.length === 1 ? "s" : ""} · ${minutes(install()!.timeoutSec)}` : "None"}
      </FactRow>
      <div data-item="merge-queue.before-checks#regenerated">
        <FactRow label="Regenerated files">
          {((regenerate()) ? <>
                <span class="text-mono">{(regenerate())!.paths.join(", ")}</span> · <span class="text-mono">{(regenerate())!.run}</span> · {minutes((regenerate())!.timeoutSec)}
              </> : "None")}
        </FactRow>
        {((regenerate()) ? <p class="field-hint">A conflict only in these files settles itself: the target's side is taken and this command rebuilds them.</p> : null)}
      </div>
      <FactRow mark="merge-queue.fixed#setup-retry" label="A failed setup" chip={fixedChip()}>
        Tried again once after {retrySec()} s
      </FactRow>
    </>
  );
}

function ReviewRows(props: EditorProps<"merge-queue.review">): JSX.Element {
  const view = () => S.viewNow();
  const settings = () => S.settingsNow();
  const review = props.fields["merge-queue.review"];
  const rdNow = () => rd(review);
  const kit = () => settings()?.review.kit;
  const files = () => settings()?.review.files.length ?? 0;
  const canTurnOn = () => settings()?.review.canTurnOn ?? true;
  const folderOpen = () => S.folderNow() === "review" && !!kit();
  const folder = () => {
    const s = settings();
    if (!s?.review.kit) return null;
    return s.review.folder?.source ?? { kind: "project" as const, project: S.currentProjectNow()?.id ?? "", ref: s.at, dir: s.review.kit };
  };
  const time = () => {
    const f = settings()?.fixed;
    const n = f?.reviewTries ?? 2;
    return `${f?.reviewTimeoutMin ?? 20} min, tried ${n === 2 ? "twice" : `${n} times`}, then the queue pauses`;
  };
  return (
    <>
      <div class="mq-tag-row">
        <SwitchRow
          field={({ ...review, disabled: () => review.disabled() ?? (!review.value() && !canTurnOn() ? "Turning it on needs the review folder on the target: .sova/playbook-config/review." : null) }) as FieldBinding<boolean>}
        />
        {chipOf("merge-queue.review")}
      </div>
      <FactRow
        outer="merge-queue.review-kit#row"
        mark="merge-queue.review-kit"
        label="Instructions"
        chip={
          (kit()) ? <Btn mark="merge-queue.review-kit#open-folder" disabled={rdNow() !== undefined} describedBy={rdNow()} expanded={folderOpen()} onClick={() => mergeQueueLive.toggleFolder("review")}>
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </Btn> : null
        }
      >
        {((kit()) ? <>
              <span class="text-mono">{(kit())!}</span> · {fileCount(files())}
            </> : "None")}
      </FactRow>
      {((folderOpen() && folder()) ? <div data-item="merge-queue.review-kit#open-folder">
            {((reading()) ? <LazyFolderViewer
                id="mqs-review-folder"
                title="Review instructions"
                subtitle="Read only. To change them, edit them in a branch; it lands through the queue."
                groups={[folderGroup({ id: "review", label: settings()?.review.folder?.label ?? "Review instructions", source: folder()!! })]}
                onClose={() => mergeQueueLive.toggleFolder("review")}
              /> : <p class="text-caption">Review instructions</p>)}
          </div> : null)}
      <FactRow mark="merge-queue.fixed#review-time-limit" label="Time limit" chip={fixedChip()}>
        {time()}
      </FactRow>
    </>
  );
}

function ThreadRows(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const settings = () => S.settingsNow();
  const readLine = readLineId("merge-queue");
  const playbooks = () => settings()?.thread.playbooks ?? [];
  const caption = () => {
    const s = settings();
    return s ? threadFolderCaption({ thread: s.thread, landing: s.landing }) : null;
  };
  const folderOpen = () => S.folderNow() === "thread";
  const fresh = () => freshChatWords(settings()?.fixed ?? { threadMaxContext: 0.5 });
  return (
    <>
      <FactRow
        outer="merge-queue.thread-playbooks#row"
        mark="merge-queue.thread-playbooks"
        label="Instructions"
        chip={
          (playbooks().length > 0) ? <Btn
              mark="merge-queue.thread-playbooks#open-folder"
              expanded={folderOpen()}
              disabled={ctx.reading()}
              describedBy={ctx.reading() ? readLine : undefined}
              onClick={() => mergeQueueLive.toggleFolder("thread")}
            >
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </Btn> : null
        }
      >
        <span class="text-muted">{playbooks().length ? playbooks().map((p) => p.label).join(", then ") : "None"}</span>
      </FactRow>
      {((caption()) ? <p class="field-hint">{(caption())!}</p> : null)}
      {((folderOpen()) ? <div data-item="merge-queue.thread-playbooks#open-folder">
          {((reading()) ? <LazyFolderViewer
              id="mqs-thread-folder"
              title="Merge thread instructions"
              subtitle="Sova's method first, then this project's own; the project's wins where they differ."
              groups={playbooks().map((p, i) => folderGroup({ id: `thread-${i}`, label: p.label, source: p.source }))}
              onClose={() => mergeQueueLive.toggleFolder("thread")}
            /> : <p class="text-caption">Merge thread instructions</p>)}
        </div> : null)}
      <FactRow mark="merge-queue.fixed#fresh-chat" label="Fresh chat" chip={fixedChip()}>
        {fresh()}
      </FactRow>
    </>
  );
}

function WhereView(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const settings = () => S.settingsNow();
  const copy = () => settings()?.fixed.mergeCopy ?? "";
  const path = () => (copy() ? tildePath(copy(), home()) : "…");
  const shape = () => settings()?.shape;
  return (
    <>
      <FactRow
        mark="merge-queue.where#merge-copy"
        fact="merge-queue.where"
        label="Merge copy"
        chip={
          <>
            {((copy() && !ctx.reading()) ? <CopyButton label="Copy Path" text={path} onCopy={(t) => copyText(t, "Copied the path.")} /> : null)}
            <span class="chip mqs-tag" data-item="merge-queue.where#source">
              {factSourceTag(MERGE_QUEUE["merge-queue.where"])}
            </span>
          </>
        }
      >
        <span class="text-mono">{path()}</span>
      </FactRow>
      {((shape()?.submodules) ? <FactRow mark="merge-queue.where#submodules" label="Submodules" chip={<span class="chip mqs-tag">{sourceTagOf("merge-queue.where") ?? "Project file"}</span>}>
          Has submodules: each run checks them out from their own remotes.
        </FactRow> : null)}
      {((shape()?.lfs) ? <FactRow mark="merge-queue.where#lfs" label="Git LFS" chip={<span class="chip mqs-tag">Project file</span>}>
          Uses Git LFS: each run fetches its files.
          <Show when={shape()?.lfsMissing}>
            {" "}
            <span data-item="merge-queue.where#lfs-missing">git-lfs isn’t installed on this computer: landings fail until it is.</span>
          </Show>
        </FactRow> : null)}
    </>
  );
}

// ---- Proposed changes (drawn when something is staged, waiting or failed; loaded on demand) ----

const LazyProposed = lazy(() => import("./MergeQueueProposed").then((m) => ({ default: m.Proposed })));

/** Whether the proposed-changes panel has something to say (its own lazy chunk loads only then). */
function proposedQuick(forms: readonly FormBinding<any>[]): boolean {
  const form = forms.find((f) => (f.spec.settings as readonly string[]).includes("merge-queue.land"));
  if (!form) return false;
  if (form.dirty() || form.problem() !== null || form.error() !== null) return true;
  if (createHeld(form).confirming()) return true;
  if (S.lastSaveNow() !== null && (form.said() !== null || Object.hasOwn(S.mergeQueueOverride() ?? {}, "lastSave"))) return true;
  return S.saveErrorNow() !== null;
}

function ProposedView(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const ready = () => reading() && S.viewNow() !== null && proposedQuick(ctx.forms);
  return <Show when={ready()}>{<LazyProposed forms={ctx.forms} reading={ctx.reading} />}</Show>;
}

export const MERGE_QUEUE_VIEWS: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => JSX.Element | null>> = {
  "project-bar": (ctx) => ProjectBar(ctx),
  "project-setup": () => ProjectSetup(),
  "queue-note": (ctx) => QueueNote(ctx),
  "names-row": () => NamesRow(),
  "before-checks": () => BeforeChecks(),
  "thread-rows": (ctx) => ThreadRows(ctx),
  where: (ctx) => WhereView(ctx),
  proposed: (ctx) => ProposedView(ctx),
};

export const MERGE_QUEUE_EDITORS = {
  "landing-rows": (props: EditorProps<"merge-queue.squash" | "merge-queue.push" | "merge-queue.delete-branches">) => LandingRows(props),
  "checks-rows": (props: EditorProps<"merge-queue.reuse">) => ChecksRows(props),
  "review-rows": (props: EditorProps<"merge-queue.review">) => ReviewRows(props),
  land: (props: EditorProps<"merge-queue.land" | "merge-queue.land-here">) => OverrideEditor("land", props),
  scan: (props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">) => OverrideEditor("scan", props),
  checks: (props: EditorProps<"merge-queue.checks">) => ChecksEditor(props),
  "review-model": (props: EditorProps<"merge-queue.review-model">) => ModelEditor("review", props as never),
  "thread-model": (props: EditorProps<"merge-queue.thread-model">) => ModelEditor("thread", props as never),
};

/** Settings → Merge Queue (§app.settings-dialog/merge-queue): the project bar, the queue switch, landing, scan,
 * checks, the read-only facts, the two model rows and the project-file save with its own confirm, drawn by the
 * Settings kit from PAGE over three forms (the queue switch and this computer save at once; the project file saves
 * by its own confirm, held in the close-hold). */
export function MergeQueueSettingsSection(props: { project?: string | null }) {
  const [opened, setOpened] = createSignal(false);
  onMount(() => {
    void mergeQueueLive.open(props.project ?? settingsProject());
    setOpened(true);
  });
  onCleanup(() => setOpened(false));
  const live = mergeQueueLive;
  const forms = () => {
    const f = live.forms();
    return [f.switchForm, f.computerForm, f.projectForm] as const;
  };
  const bare = () => {
    const v = S.viewNow();
    return !!v && !v.off && (!!v.invalid || notSetUp(v));
  };
  const page = () => (bare() ? { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "frame" || s.id === "setup") } : PAGE);
  const hasProposed = () => proposedQuick(forms() as unknown as FormBinding<any>[]);
  createEffect(() => {
    const p = props.project ?? null;
    if (!opened() || !p || p === S.pickedNow()) return;
    void live.pickProject(p);
  });
  return (
    <div class={`mq-page${hasProposed() ? " mq-has-proposed" : ""}${bare() ? " mq-bare" : ""}`}>
      <Show keyed when={live.forms()}>
        {(f) => (
          <PageView page={page()} forms={[f.switchForm, f.computerForm, f.projectForm] as const} words={MERGE_QUEUE_WORDS} views={MERGE_QUEUE_VIEWS} editors={MERGE_QUEUE_EDITORS} />
        )}
      </Show>
    </div>
  );
}
