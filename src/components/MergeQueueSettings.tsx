import { For, Show, createEffect, createSignal, lazy, onCleanup, onMount, type JSX } from "solid-js";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { PLACES } from "../../shared/settings/stores";
import type { FormStatus, EditorProps, RowCopy, FieldBinding, FormBinding } from "../../shared/settings-kit";
import { suggestionWords } from "../lib/merge-queue-requests";
import { confirmKeyDown, factSourceTag, hasOriginOf, sourceTagOf, type ProjectIds } from "../lib/merge-queue-form";
import { MERGE_QUEUE_FORM_OPTIONS } from "../lib/settings-forms/merge-queue";
import { changeLines, deleteBranchesHint, freshChatWords, pendingSaveTitle, squashHint, threadFolderCaption, minutes } from "../lib/merge-queue-words";
import { offParts, OFF_SETUP_LINE, turnOffWords } from "../lib/merge-queue-words";
import { namesRowWords } from "../lib/merge-queue-scan";
import { notSetUp, short } from "../lib/merge-queue";
import { notSetUpWords, setupButtonLabel } from "../lib/setup-chat";
import { fileCount } from "../lib/folder-viewer";
import { folderGroup } from "../lib/folder-sources";
import { tildePath } from "../lib/format";
import { settingsProject, closeSettings } from "../lib/settings-nav";
import { projectTabHref } from "../lib/projects-route";
import { readLineId } from "./form/rows";
import { ButtonRow, SwitchRow } from "./form/rows";
import { PageView, type FormWords, type MultiFormWords } from "./form/page";
import { Banner, CopyButton } from "./ui";
import { MergeQueueSelect } from "./MergeQueueControls";
import * as S from "../lib/merge-queue-state";
import { mergeQueueLive } from "../lib/merge-queue-live";
import { mergeQueueHeldOf } from "../lib/merge-queue-screen";
export { mergeQueueLive };
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/merge-queue";
import "./settings/MergeQueueSettings.css";

export { MERGE_QUEUE_FORM_OPTIONS };

const LazyFolderViewer = lazy(() => import(/* user-action */ "./FolderViewer").then((m) => ({ default: m.FolderViewer })));
const LazyLandEditor = lazy(() => import("./MergeQueueFieldEditors").then((m) => ({ default: m.MergeQueueLandEditor }))) as unknown as (p: EditorProps<"merge-queue.land" | "merge-queue.land-here">) => JSX.Element;
const LazyScanEditor = lazy(() => import("./MergeQueueFieldEditors").then((m) => ({ default: m.MergeQueueScanEditor }))) as unknown as (p: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">) => JSX.Element;
const LazyChecksEditor = lazy(() => import("./MergeQueueFieldEditors").then((m) => ({ default: m.MergeQueueChecksEditor }))) as unknown as (p: EditorProps<"merge-queue.checks">) => JSX.Element;
const LazyReviewModelEditor = lazy(() => import("./MergeQueueFieldEditors").then((m) => ({ default: m.MergeQueueReviewModelEditor }))) as unknown as (p: EditorProps<"merge-queue.review-model">) => JSX.Element;
const LazyThreadModelEditor = lazy(() => import("./MergeQueueFieldEditors").then((m) => ({ default: m.MergeQueueThreadModelEditor }))) as unknown as (p: EditorProps<"merge-queue.thread-model">) => JSX.Element;

const mergeQueueWords = (form: FormStatus): FormWords => ({
  readFailed: "Couldn't read this project's merge queue.",
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the queue settings.",
  saveUnchanged: `Nothing changed on ${S.viewNow()?.target ?? S.viewNow()?.settings?.landing.target ?? "the target"}.`,
});
export const MERGE_QUEUE_WORDS: MultiFormWords = Object.assign(mergeQueueWords, {
  readFailedPage: "Couldn't read this project's merge queue.",
});

import { chipOf, rd, reading, sentence } from "./MergeQueueBits";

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
              <button type="button" data-local="keep-editing" class="button button-sm button-ghost" data-item="merge-queue.save-project#keep-editing" disabled={ctx.reading()} aria-describedby={desc()} onClick={() => mergeQueueLive.keepEditing()}>
                Keep Editing
              </button>
              <button type="button" data-local="discard-and-switch" class="button button-sm" data-item="merge-queue.save-project#discard-and-switch" disabled={ctx.reading()} aria-describedby={desc()} onClick={() => void mergeQueueLive.discardAndSwitch()}>
                Discard and Switch
              </button>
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
                  <button type="button" data-local="cancel-save-waiting" class="button button-sm button-ghost" data-item="merge-queue.save-project#cancel-waiting" disabled={ctx.reading() || S.pendingBusyNow()} aria-describedby={desc()} onClick={() => void mergeQueueLive.cancelPendingSave()}>
                    Cancel Save
                  </button>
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
                <button type="button" data-local="cancel-turn-off" class="button button-sm button-ghost" data-item="merge-queue.on#cancel-off" disabled={ctx.reading() || S.switchBusyNow()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => mergeQueueLive.cancelSwitchOff()}>
                  Cancel
                </button>
                <button type="button" data-local="turn-off-queue" class="button button-sm button-destructive" data-item="merge-queue.on#turn-off" disabled={ctx.reading() || S.switchBusyNow()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => void mergeQueueLive.confirmSwitchOff()}>
                  {S.switchBusyNow() ? "Turning Off…" : w().confirm}
                </button>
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
          (kit()) ? <button type="button" data-local="open-review-folder" class="button button-sm" data-item="merge-queue.review-kit#open-folder" disabled={rdNow() !== undefined} aria-describedby={rdNow()} aria-expanded={folderOpen()} onClick={() => mergeQueueLive.toggleFolder("review")}>
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </button> : null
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
          (playbooks().length > 0) ? <button type="button" data-local="open-thread-folder" class="button button-sm button-ghost" data-item="merge-queue.thread-playbooks#open-folder" aria-expanded={folderOpen()} disabled={ctx.reading()} aria-describedby={ctx.reading() ? readLine : undefined} onClick={() => mergeQueueLive.toggleFolder("thread")}>
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </button> : null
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
  if (mergeQueueHeldOf(form).confirming()) return true;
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
  land: (props: EditorProps<"merge-queue.land" | "merge-queue.land-here">) => <LazyLandEditor {...props} />,
  scan: (props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">) => <LazyScanEditor {...props} />,
  checks: (props: EditorProps<"merge-queue.checks">) => <LazyChecksEditor {...props} />,
  "review-model": (props: EditorProps<"merge-queue.review-model">) => <LazyReviewModelEditor {...props} />,
  "thread-model": (props: EditorProps<"merge-queue.thread-model">) => <LazyThreadModelEditor {...props} />,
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
