import { For, Show, createEffect, createSignal, lazy, onCleanup, onMount, type JSX } from "solid-js";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { CONTRACT_FILE } from "../../shared/project-contract";
import { PLACES } from "../../shared/settings/store-shapes";
import type { FormStatus, EditorProps, RowCopy, FieldBinding, FormBinding } from "../../shared/settings-kit";
import { suggestionWords } from "../lib/merge-queue-requests";
import { factSourceTag, hasOriginOf, sourceTagOf, type ProjectIds } from "../lib/merge-queue-form";
import { MERGE_QUEUE_FORM_OPTIONS } from "../lib/settings-forms/merge-queue";
import { changeLines, deleteBranchesHint, freshChatWords, offParts, OFF_SETUP_LINE, pendingSaveTitle, squashHint, threadFolderCaption, minutes } from "../lib/merge-queue-words";
import { namesRowWords } from "../lib/merge-queue-scan";
import { notSetUp, short } from "../lib/merge-queue";
import { notSetUpWords, setupButtonLabel } from "../lib/setup-chat";
import { fileCount } from "../lib/folder-viewer";
import { folderGroup } from "../lib/folder-sources";
import { tildePath } from "../lib/format";
import { settingsProject, closeSettings } from "../lib/settings-nav";
import { projectTabHref } from "../lib/projects-route";
import { readLineId, SwitchRow } from "./form/rows";
import { ButtonRow } from "./form/button-row";
import { createActionPart } from "../lib/settings-kit/action-part";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PageView, type FormWords, type MultiFormWords } from "./form/page";
import { Banner, CopyButton } from "./ui";
import { MergeQueueSelect } from "./MergeQueueControls";
import { chipOf, rd, reading, sentence } from "./MergeQueueBits";
import { MergeQueueChecksEditor, MergeQueueLandEditor, MergeQueueReviewModelEditor, MergeQueueScanEditor, MergeQueueThreadModelEditor } from "./MergeQueueFieldEditors";
import * as S from "../lib/merge-queue-state";
import { mergeQueueLive } from "../lib/merge-queue-live";
import { mergeQueueHeldOf } from "../lib/merge-queue-screen";
export { mergeQueueLive };
import { copyText, home } from "../lib/ui-state";
import { PAGE } from "../lib/settings-pages/merge-queue";
import "./settings/MergeQueueSettings.css";

export { MERGE_QUEUE_FORM_OPTIONS };

const LazyFolderViewer = lazy(() => import(/* user-action */ "./FolderViewer").then((m) => ({ default: m.FolderViewer })));
const lazyClickParts = () => import(/* user-action */ "./MergeQueueClickParts");
const LazyQueueNote = lazy(() => lazyClickParts().then((m) => ({ default: m.MergeQueueQueueNote })));
const LazyUnsavedConfirm = lazy(() => lazyClickParts().then((m) => ({ default: m.MergeQueueUnsavedConfirm })));

const READ_FAILED = "Couldn't read this project's merge queue.";
const mergeQueueWords = (form: FormStatus): FormWords => ({
  readFailed: READ_FAILED,
  readUnchanged: "Nothing was changed.",
  saveFailed: "Couldn't save the queue settings.",
  saveUnchanged: `Nothing changed on ${S.viewNow()?.target ?? S.viewNow()?.settings?.landing.target ?? "the target"}.`,
});
export const MERGE_QUEUE_WORDS: MultiFormWords = Object.assign(mergeQueueWords, { readFailedPage: READ_FAILED });


/**
 * A read-only fact row, under its parity mark; `fact` adds the bare fact mark (for its view/editor declaration). Its
 * source chip ends the row, after its button (`end`), and `below` is what that button opens. `short`: a fact in a list with switches, its value on their edge.
 */
function FactRow(p: { outer?: string; mark?: string; label: string; fact?: string; chip?: JSX.Element; end?: JSX.Element; hint?: JSX.Element; below?: JSX.Element; short?: boolean; children?: JSX.Element }): JSX.Element {
  const inner = (
    <div class={`form-row ${p.short ? "form-row-short" : "form-row-fact"}`} data-item={p.mark}>
      {p.fact ? <span data-item={p.fact} hidden /> : null}
      <div class="form-row-text">
        <span class="form-row-label">{p.label}</span>
        {p.short && p.hint ? <span class="form-row-hint">{p.hint}</span> : null}
      </div>
      <div class="form-row-control">
        <span class="form-row-value">{p.children}</span>
        {!p.short && p.hint ? <span class="form-row-hint">{p.hint}</span> : null}
        {p.short ? p.chip : null}
      </div>
      {!p.short && (p.chip || p.end) ? <div class="form-row-end">{p.end}{p.chip}</div> : null}
    </div>
  );
  return p.outer ? <div data-item={p.outer}>{inner}{p.below}</div> : inner;
}

const fixedChip = (): JSX.Element => chipOf("merge-queue.fixed", factSourceTag(MERGE_QUEUE["merge-queue.fixed"]));

// ---- The project bar (frame) ----

type UnsavedConfirmComponent = (p: { reading: () => boolean; ask: () => string | null; switchName: () => string; currentName: () => string; desc: () => string | undefined; ctxReading: boolean }) => JSX.Element;

function ProjectBar(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }, Unsaved: UnsavedConfirmComponent): JSX.Element {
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
  const cancelSave = createActionPart(
    MERGE_QUEUE["merge-queue.save-project"],
    "cancel-waiting",
    async () => {
      await mergeQueueLive.cancelPendingSave();
      return { status: "saved", notes: [] };
    },
    pageTransport,
    solidCells,
    { disabled: () => (ctx.reading() ? "Not read yet." : S.pendingBusyNow() ? "Cancelling…" : null) },
  );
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
        {((ask()) ? <Unsaved reading={ctx.reading} ask={ask} switchName={switchName} currentName={currentName} desc={desc} ctxReading={ctx.reading()} /> : null)}
        {((S.projectsLoadingNow()) ? <p class="text-caption text-muted" data-item="frame:merge-queue#loading">
            Reading the projects.
          </p> : null)}
        {((S.projectsErrorNow()) ? <p class="text-caption text-muted" role="alert" data-item="frame:merge-queue#load-error">
              Couldn't read the projects.
            </p> : null)}
        {((S.startedNow() && !S.projectsErrorNow() && projects() !== null && (projects() ?? []).length === 0) ? <p class="text-caption text-muted" data-item="frame:merge-queue#empty">
            No projects yet. Add one on the Projects page and its queue shows here.
          </p> : null)}
        {/* While the page's own line says it isn't read yet, this one would say it again. */}
        {((current() && S.queueLoadingNow() && !ctx.reading()) ? <p class="text-caption text-muted" data-item="frame:merge-queue#loading">
            Reading the merge queue.
          </p> : null)}
        {((view()) ? <div class="spread mqs-from-row">
            <div data-item="merge-queue.source#from">
              <p class="text-caption text-muted mqs-from" data-item="merge-queue.source">
                From {target()} at <span class="text-mono">{short(settings()?.at ?? "")}</span>{" "}
                <span class="chip">{sourceTagOf("merge-queue.source") ?? "Project file"}</span>
              </p>
            </div>
            {((!off()) ? <span class="setup-chat-act" data-item="merge-queue.setup-chat#opening">
                <span data-item={S.setupErrorNow() ? "merge-queue.setup-chat#error" : undefined}>
                  <ButtonRow action={mergeQueueLive.setupAction} label={S.setupRunningNow() ? "Opening…" : setupButtonLabel(setUp())} size="sm" />
                </span>
                {((S.setupOpenedNow()) ? <span class="visually-hidden" role="status" data-item="merge-queue.setup-chat#opened">
                      {(S.setupOpenedNow())!}
                    </span> : null)}
              </span> : <span class="mqs-note mqs-off-line" data-item="merge-queue.on#off-note">{offParts(target() || "master").title} {offParts(target() || "master").body} <span class="text-caption text-muted">{OFF_SETUP_LINE}</span></span>)}
          </div> : null)}
        {((settings()?.projectFileDiffers) ? <p class="mqs-note" role="note" data-item="merge-queue.source#differs">
            The project folder's <span class="text-mono">{CONTRACT_FILE}</span> differs from {target()}'s. These are {target()}'s values, which the queue uses.
          </p> : null)}
        {((blocked()) ? <p class="mqs-note mq-warn" data-item="merge-queue.save-project#blocked">
              {(blocked())!}
            </p> : null)}
        {((pending()) ? <div data-item={(pending())!.failed ? "merge-queue.save-project#waiting-failed" : "merge-queue.save-project#waiting"} role={(pending())!.failed ? "alert" : undefined}>
              <Banner
                tone={(pending())!.failed ? "warn" : "info"}
                title={pendingSaveTitle((pending())! as never, !!(pending())!.failed)}
                body={pendingBody((pending())! as never)}
                action={<ButtonRow action={cancelSave} size="sm" look="quiet" />}
              />
            </div> : null)}
        {((S.pendingErrorNow()) ? <p class="field-error" role="alert">
              {(S.pendingErrorNow())!}
            </p> : null)}
        {((S.lastSaveNow()?.text === CANCELLED_WAITING) ? <p class="text-caption" role="status" data-item="merge-queue.save-project#cancelled-waiting">
            {CANCELLED_WAITING}
          </p> : null)}
      </div> : null);
}

const CANCELLED_WAITING = "Cancelled the waiting save. Nothing changed.";
const NO_FORMS: readonly FormBinding<any>[] = [];

// ---- Project setup ----

/** A project whose queue cannot be set up here: invalid file or not set up; its screen shows only frame and setup. */
const bareOf = (v: ReturnType<typeof S.viewNow>): boolean => !!v && !v.off && (!!v.invalid || notSetUp(v));

function ProjectSetup(): JSX.Element {
  const view = () => S.viewNow();
  const bare = () => bareOf(view());
  const words = () => notSetUpWords("settings", view()?.target ?? "main");
  const suggestion = () => suggestionWords(S.settingsNow()?.how ?? { effective: "local" });
  return ((bare()) ? <div class="stack-2 mqs-setup">
        {((view()?.invalid) ? <p class="mqs-note" data-item="merge-queue.setup#unavailable">
            <span data-item="merge-queue.setup" hidden />
            This project's <span class="text-mono">{CONTRACT_FILE}</span> can't be read, so its queue settings are unavailable.{" "}
            <span data-item="frame:merge-queue#load-error">
              <a href={projectTabHref(S.currentProjectNow()?.id ?? "", "merge-queue")} onClick={() => closeSettings()}>
                Open Its Merge Queue
              </a>
            </span>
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
    <div class="form-list">
      <FactRow short mark="merge-queue.target" label="Lands into" chip={chipOf("merge-queue.target")}>
        <span class="text-mono">{view()?.target ?? "…"}</span>
      </FactRow>
      {((local()) ? <>
          <SwitchRow field={squash} tag={chipOf("merge-queue.squash")} copy={{ get hint() { return squashHint(squash.value() === true, target()); } } as RowCopy<boolean>} />
          <SwitchRow
            field={({ ...push, disabled: () => push.disabled() ?? (!hasOrigin() ? "" : null) }) as FieldBinding<boolean>}
            tag={chipOf("merge-queue.push")}
            copy={{ get hint() { return view() === null || hasOrigin() ? undefined : "This project has no origin, so nothing is pushed."; } } as RowCopy<boolean>}
          />
        </> : null)}
      <SwitchRow field={del} tag={chipOf("merge-queue.delete-branches")} copy={{ get hint() { return deleteBranchesHint(del.value() === true); } } as RowCopy<boolean>} />
    </div>
  );
}

function NamesRow(): JSX.Element {
  const settings = () => S.settingsNow();
  return (
    <div class="form-list">
      <FactRow
        outer="merge-queue.names#row"
        mark="merge-queue.names"
        label="Private names"
        chip={chipOf("merge-queue.names", PLACES.computer)}
      >
        {namesRowWords(settings()?.landing.names ?? { setUp: false, count: 0 }, settings()?.landing.scan.effective ?? "names-and-secrets")}
      </FactRow>
    </div>
  );
}

function ChecksRows(props: EditorProps<"merge-queue.reuse">): JSX.Element {
  const mode = S.settingsNow()?.checks.mode ?? "test-command";
  const maxMin = S.settingsNow()?.fixed.checkMaxMin ?? 30;
  const reuse = props.fields["merge-queue.reuse"];
  return (
    <div class="form-list">
      {((mode !== "none" && mode !== "unset") ? <SwitchRow
            field={reuse}
            tag={chipOf("merge-queue.reuse")}
            copy={{ get hint() { return reuse.value() === false ? "Every check runs in full." : "A test file that already passed on exactly this code isn't run again; a few are re-checked at each landing. Reruns and releases always run in full."; } } as RowCopy<boolean>}
          /> : null)}
      <FactRow short mark="merge-queue.fixed#longest-check" fact="merge-queue.fixed" label="Longest a check runs" chip={fixedChip()}>
        {maxMin} min
      </FactRow>
    </div>
  );
}

function BeforeChecks(): JSX.Element {
  const settings = () => S.settingsNow();
  const steps = () => settings()?.setup.steps ?? [];
  const install = () => settings()?.install;
  const regenerate = () => settings()?.regenerate;
  const retrySec = () => settings()?.fixed.setupRetrySec ?? 60;
  return (
    <div class="form-list">
      <FactRow
        outer="merge-queue.before-checks#setup"
        mark="merge-queue.before-checks"
        label="Setup"
        chip={chipOf("merge-queue.before-checks")}
      >
        {steps().length ? `${steps().length} step${steps().length === 1 ? "" : "s"}: ${steps().map((x) => x.label ?? x.id).join(", ")}` : "None"}
      </FactRow>
      <FactRow outer="merge-queue.before-checks#install" label="Install" chip={chipOf("merge-queue.before-checks")}>
        {install() ? `When ${install()!.inputs.length ? install()!.inputs.join(", ") : "its inputs"} change${install()!.inputs.length === 1 ? "s" : ""} · ${minutes(install()!.timeoutSec)}` : "None"}
      </FactRow>
      <FactRow
        outer="merge-queue.before-checks#regenerated"
        label="Regenerated files"
        chip={chipOf("merge-queue.before-checks")}
        hint={regenerate() ? "A conflict only in these files settles itself: the target's side is taken and this command rebuilds them." : undefined}
      >
          {((regenerate()) ? <>
                <span class="text-mono">{(regenerate())!.paths.join(", ")}</span> · <span class="text-mono">{(regenerate())!.run}</span> · {minutes((regenerate())!.timeoutSec)}
              </> : "None")}
      </FactRow>
      <FactRow mark="merge-queue.fixed#setup-retry" label="A failed setup" chip={fixedChip()}>
        Tried again once after {retrySec()} s
      </FactRow>
    </div>
  );
}

function ReviewRows(props: EditorProps<"merge-queue.review" | "merge-queue.review-model">): JSX.Element {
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
    <div class="form-list">
      <SwitchRow
          tag={chipOf("merge-queue.review")}
          field={({ ...review, disabled: () => review.disabled() ?? (!review.value() && !canTurnOn() ? "Turning it on needs the review folder on the target: .sova/playbook-config/review." : null) }) as FieldBinding<boolean>}
        />
      <FactRow
        outer="merge-queue.review-kit#row"
        mark="merge-queue.review-kit"
        label="Instructions"
        below={((folderOpen() && folder()) ? <div data-item="merge-queue.review-kit#open-folder">
            {((reading()) ? <LazyFolderViewer
                id="mqs-review-folder"
                title="Review instructions"
                subtitle="Read only. To change them, edit them in a branch; it lands through the queue."
                groups={[folderGroup({ id: "review", label: settings()?.review.folder?.label ?? "Review instructions", source: folder()!! })]}
                onClose={() => mergeQueueLive.toggleFolder("review")}
              /> : <p class="text-caption">Review instructions</p>)}
          </div> : null)}
        end={
          (kit()) ? <button type="button" data-local="open-review-folder" class="button button-sm" data-item="merge-queue.review-kit#open-folder" disabled={rdNow() !== undefined} aria-describedby={rdNow()} aria-expanded={folderOpen()} onClick={() => mergeQueueLive.toggleFolder("review")}>
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </button> : null
        }
      >
        {((kit()) ? <>
              <span class="text-mono">{(kit())!}</span> · {fileCount(files())}
            </> : "None")}
      </FactRow>
      <MergeQueueReviewModelEditor {...(props as unknown as EditorProps<"merge-queue.review-model">)} />
      <FactRow mark="merge-queue.fixed#review-time-limit" label="Time limit" chip={fixedChip()}>
        {time()}
      </FactRow>
    </div>
  );
}

function ThreadRows(props: EditorProps<"merge-queue.thread-model">): JSX.Element {
  const settings = () => S.settingsNow();
  const rdNow = () => rd(props.fields["merge-queue.thread-model"]);
  const playbooks = () => settings()?.thread.playbooks ?? [];
  const caption = () => {
    const s = settings();
    return s ? threadFolderCaption({ thread: s.thread, landing: s.landing }) : null;
  };
  const folderOpen = () => S.folderNow() === "thread";
  const fresh = () => freshChatWords(settings()?.fixed ?? { threadMaxContext: 0.5 });
  return (
    <div class="form-list">
      <MergeQueueThreadModelEditor {...props} />
      <FactRow
        outer="merge-queue.thread-playbooks#row"
        mark="merge-queue.thread-playbooks"
        label="Instructions"
        hint={caption() ?? undefined}
        below={((folderOpen()) ? <div data-item="merge-queue.thread-playbooks#open-folder">
          {((reading()) ? <LazyFolderViewer
              id="mqs-thread-folder"
              title="Merge thread instructions"
              subtitle="Sova's method first, then this project's own; the project's wins where they differ."
              groups={playbooks().map((p, i) => folderGroup({ id: `thread-${i}`, label: p.label, source: p.source }))}
              onClose={() => mergeQueueLive.toggleFolder("thread")}
            /> : <p class="text-caption">Merge thread instructions</p>)}
        </div> : null)}
        end={
          (playbooks().length > 0) ? <button type="button" data-local="open-thread-folder" class="button button-sm" data-item="merge-queue.thread-playbooks#open-folder" aria-expanded={folderOpen()} disabled={rdNow() !== undefined} aria-describedby={rdNow()} onClick={() => mergeQueueLive.toggleFolder("thread")}>
              {folderOpen() ? "Close Folder" : "Open Folder"}
            </button> : null
        }
      >
        {playbooks().length ? playbooks().map((p) => p.label).join(", then ") : "None"}
      </FactRow>
      <FactRow mark="merge-queue.fixed#fresh-chat" label="Fresh chat" chip={fixedChip()}>
        {fresh()}
      </FactRow>
    </div>
  );
}

function WhereView(ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }): JSX.Element {
  const settings = () => S.settingsNow();
  const copy = () => settings()?.fixed.mergeCopy ?? "";
  const path = () => (copy() ? tildePath(copy(), home()) : "…");
  const shape = () => settings()?.shape;
  return (
    <div class="form-list">
      <FactRow
        mark="merge-queue.where#merge-copy"
        fact="merge-queue.where"
        label="Merge copy"
        end={copy() && !ctx.reading() ? <CopyButton label="Copy Path" text={path} onCopy={(t) => copyText(t, "Copied the path.")} /> : null}
        chip={chipOf("merge-queue.where", factSourceTag(MERGE_QUEUE["merge-queue.where"]))}
      >
        <span class="text-mono">{path()}</span>
      </FactRow>
      {((shape()?.submodules) ? <FactRow mark="merge-queue.where#submodules" label="Submodules" chip={<span class="chip">Project file</span>}>
          Has submodules: each run checks them out from their own remotes.
        </FactRow> : null)}
      {((shape()?.lfs) ? <FactRow mark="merge-queue.where#lfs" label="Git LFS" chip={<span class="chip">Project file</span>}>
          Uses Git LFS: each run fetches its files.
          <Show when={shape()?.lfsMissing}>
            {" "}
            <span data-item="merge-queue.where#lfs-missing">git-lfs isn’t installed on this computer: landings fail until it is.</span>
          </Show>
        </FactRow> : null)}
    </div>
  );
}

// ---- Proposed changes (drawn when something is staged, waiting or failed; loaded on demand) ----

const LazyProposed = lazy(() => import(/* user-action */ "./MergeQueueProposed").then((m) => ({ default: m.Proposed })));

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

type ViewCtx = { forms: readonly FormBinding<any>[]; reading: () => boolean };
type NoteComponent = (p: ViewCtx) => JSX.Element;

/** The queue-note view: the confirm, outcome and refusal draw only while one is showing (after the switch is pressed). */
export function makeQueueNote(Note: NoteComponent) {
  return (ctx: ViewCtx): JSX.Element | null => {
    const active = () => S.askingNow() !== null || S.switchOutcomeNow() !== null || S.switchRefusedNow() !== null;
    return (
      <Show when={active()}>
        <Note {...ctx} />
      </Show>
    );
  };
}
export function makeProjectBar(Unsaved: UnsavedConfirmComponent) {
  return (ctx: ViewCtx): JSX.Element => ProjectBar(ctx, Unsaved);
}

export const MERGE_QUEUE_VIEWS: Readonly<Record<string, (ctx: { forms: readonly FormBinding<any>[]; reading: () => boolean }) => JSX.Element | null>> = {
  "project-bar": (ctx) => ProjectBar(ctx, (p) => <LazyUnsavedConfirm {...p} />),
  "project-setup": () => ProjectSetup(),
  "queue-note": makeQueueNote((p) => <LazyQueueNote {...p} />),
  "names-row": () => NamesRow(),
  "before-checks": () => BeforeChecks(),
  where: (ctx) => WhereView(ctx),
  proposed: (ctx) => ProposedView(ctx),
};

export const MERGE_QUEUE_EDITORS = {
  "landing-rows": (props: EditorProps<"merge-queue.squash" | "merge-queue.push" | "merge-queue.delete-branches">) => LandingRows(props),
  "checks-rows": (props: EditorProps<"merge-queue.reuse">) => ChecksRows(props),
  "review-rows": (props: EditorProps<"merge-queue.review" | "merge-queue.review-model">) => ReviewRows(props),
  "thread-rows": (props: EditorProps<"merge-queue.thread-model">) => ThreadRows(props),
  // The switch with its source chip after its label, as every row here has: the section's title is the page's own.
  queue: (props: EditorProps<"merge-queue.on">) => <div class="form-list"><SwitchRow field={props.fields["merge-queue.on"]} tag={chipOf("merge-queue.on")} /></div>,
  land: (props: EditorProps<"merge-queue.land" | "merge-queue.land-here">) => MergeQueueLandEditor(props),
  scan: (props: EditorProps<"merge-queue.scan" | "merge-queue.scan-here">) => MergeQueueScanEditor(props),
  checks: (props: EditorProps<"merge-queue.checks">) => MergeQueueChecksEditor(props),
};

/** Settings → Merge Queue (§app.settings-dialog/merge-queue): the project bar, the queue switch, landing, scan,
 * checks, the read-only facts, the two model rows and the project-file save with its own confirm, drawn by the
 * Settings kit from PAGE over three forms (the queue switch and this computer save at once; the project file saves
 * by its own confirm, held in the close-hold). */
export function MergeQueueSettingsSection(props: { project?: string | null }) {
  const [opened, setOpened] = createSignal(false);
  let seenProject: string | null = null;
  onMount(() => {
    seenProject = props.project ?? settingsProject();
    void mergeQueueLive.open(seenProject);
    setOpened(true);
  });
  onCleanup(() => {
    setOpened(false);
    mergeQueueLive.leave();
  });
  const live = mergeQueueLive;
  const forms = () => {
    const f = live.forms();
    return [f.switchForm, f.computerForm, f.projectForm] as const;
  };
  const bare = () => bareOf(S.viewNow());
  // No project yet (or the projects read failed): only the project bar, with no forms left unread behind it.
  const onlyFrame = () => S.startedNow() && !S.currentProjectNow();
  const frameOnlyPage = { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "frame") };
  // Until the queue is read there is nothing to show under a heading: every row would name a value that isn't known.
  const page = () =>
    onlyFrame() || S.viewNow() === null
      ? frameOnlyPage
      : bare()
        ? { ...PAGE, sections: PAGE.sections.filter((s) => s.id === "frame" || s.id === "setup") }
        : PAGE;
  const hasProposed = () => !onlyFrame() && proposedQuick(forms() as unknown as FormBinding<any>[]);
  createEffect(() => {
    const p = props.project ?? null;
    if (!opened() || !p || p === seenProject) return;
    seenProject = p;
    if (p === S.pickedNow()) return;
    void live.pickProject(p);
  });
  return (
    <div class={`mq-page${hasProposed() ? " mq-has-proposed" : ""}${bare() ? " mq-bare" : ""}`}>
      <Show keyed when={onlyFrame() ? "frame-only" : live.forms()}>
        {(v) =>
          typeof v === "string" ? (
            <PageView page={frameOnlyPage} forms={NO_FORMS} words={MERGE_QUEUE_WORDS} views={MERGE_QUEUE_VIEWS} editors={MERGE_QUEUE_EDITORS} />
          ) : (
            <PageView page={page()} forms={[v.switchForm, v.computerForm, v.projectForm] as const} words={MERGE_QUEUE_WORDS} views={MERGE_QUEUE_VIEWS} editors={MERGE_QUEUE_EDITORS} />
          )
        }
      </Show>
    </div>
  );
}
