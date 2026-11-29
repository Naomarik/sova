import { createEffect, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js";
import type { ReleaseHistoryItem, ReleaseRecord, ReleaseStartOptions, ReleaseStep, ReleaseView } from "../../shared/release";
import type { ReleaseSetupReview } from "../../shared/project-runtime";
import { relativeTime } from "../lib/format";
import { createPoll, type Poll } from "../lib/poll";
import { mergeRunHref, pipelineHref, projectTabHref } from "../lib/projects-route";
import { kindLine, startPanel, turnedOffLine } from "../lib/release-options";
import {
  askerWord,
  cancelConfirmLine,
  NOTE_MAX,
  noteDraft,
  savedNoteLine,
  countdown,
  previousRelease,
  progressLine,
  publishBlocked,
  publishConfirmLine,
  publishLabel,
  RELEASE_CHIP,
  releaseChatHref,
  releaseChip,
  releaseName,
  shortSha,
  shownRecord,
  sinceLine,
  startedByWord,
  startWords,
  PHASE_WORD,
  STEP_CHIP,
  stepActions,
  visibleSteps,
  withdrawConfirmLine,
  type ChipWord,
} from "../lib/releases";
import { askDeployPlan, noteReleaseChanged, readReleases, releaseChanged, releaseFeed, releaseRefusal, runReleaseVerb } from "../lib/releases-client";
import { announce, toast } from "../lib/ui-state";
import { ActionMenu } from "./ActionMenu";
import { CancelHeldButton } from "./HeldAct";
import { ReleaseOptionsPanel } from "./ReleaseOptions";
import { OFF_RELEASE_LINE } from "../lib/queue-switch";
import { QueueSettingsButton } from "./settings/MergeQueueSummary";
import { createSetupPoll, SetupChatButton, SetupChatState, SetupNotSetUp, type SetupPoll } from "./SetupChat";
import { Banner, Chip, Icon } from "./ui";

/** A release's steps move by the minute; the checks by the second, on the Merge Queue tab. */
const POLL_MS = 5000;

/** The page's one read of a project's releases: the Releases tab, the Overview card and the Deploy card share it. */
export function createReleasesPoll(projectId: string, root: () => string): Poll<ReleaseView> {
  const poll = createPoll(() => readReleases(root()), POLL_MS, { cacheKey: `project:${projectId}:releases` });
  createEffect(on(releaseChanged, () => poll.refetch(), { defer: true }));
  // What the feed pushes for this project is the newest view: adopt it as is.
  createEffect(
    on(releaseFeed, (f) => {
      if (f && (f.project === projectId || f.project === root())) poll.set(f.view);
    }, { defer: true }),
  );
  return poll;
}

const chip = (c: ChipWord, title?: string) => (
  <Chip tone={c.tone} live={c.live} title={title}>
    {c.word}
  </Chip>
);

/** One action with its pending state; a refusal shows where it was pressed and is announced, unless `handled` takes it
    (an answer the caller acts on itself, such as Cancel's needs-confirm). */
function useAct() {
  const [busy, setBusy] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const run = async <R extends { ok: boolean; error?: { code?: string; message: string } }>(key: string, call: () => Promise<R>, done: string, handled?: (r: R) => boolean): Promise<boolean> => {
    if (busy()) return false;
    setBusy(key);
    setError(null);
    try {
      const res = await call();
      if (!res.ok && handled?.(res)) return false;
      const no = releaseRefusal(res);
      if (no) {
        setError(no);
        announce(no);
        return false;
      }
      toast(done);
      announce(done);
      noteReleaseChanged();
      return true;
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      setError(why);
      announce(why);
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}

/**
 * A project's Releases tab: Start Release (and its ▾ Release with Options), the release in progress with its steps, Publish
 * and Cancel Release; then every
 * numbered release from its tags, newest first, with its notes, channel badges, where it runs and Withdraw, and Change
 * Setup. A project whose releases aren't set up gets what a release does, with Set Up with a Chat.
 */
export function ReleasesTab(props: { projectId: string; root: string; name: string; archived: boolean; poll: Poll<ReleaseView>; /** The page's read of the project's Setup chat (one of its own when absent). */ setup?: SetupPoll }) {
  const view = () => props.poll.data();
  const setup = props.setup ?? createSetupPoll(props.projectId);
  return (
    <section class="card orgs-section rel-tab" aria-labelledby="rel-title">
      <Show
        when={view()}
        fallback={<p class="orgs-empty">{props.poll.error() ? `Couldn't read this project's releases. ${props.poll.error()}` : "Reading the releases."}</p>}
      >
        {(v) => <ReleasesBody projectId={props.projectId} name={props.name} archived={props.archived} view={v()} targets={v().deployTargets} setup={setup} />}
      </Show>
    </section>
  );
}

function ReleasesBody(props: { projectId: string; name: string; archived: boolean; view: ReleaseView; targets: string[]; setup: SetupPoll }) {
  const v = () => props.view;
  const head = useAct();
  const shown = () => shownRecord(v());
  // A release needs the merge queue on (al_1 q6): while it's off, the head says so in Start's place.
  const queueOff = () => !!v().queueOff && !v().open;
  const canStart = () => v().initialized && !v().problem && !v().open && !props.archived && !queueOff();
  // The Release Note: offered wherever a release could start later (it is for the next start, open release or not).
  const canNote = () => v().initialized && !v().problem && !props.archived;
  const [editing, setEditing] = createSignal(false);
  // The editor's draft lives here, so Start can save a changed one first (release.note, then release.start).
  const [draft, setDraft] = createSignal("");
  const toggleNote = () => {
    if (!editing()) setDraft(v().note?.text ?? "");
    setEditing(!editing());
  };
  const pending = () => (canNote() && editing() ? noteDraft(draft(), v().note?.text) : null);
  // Release with Options: the ▾ beside Start Release opens it, when the view carries the playbook's manifest.
  const panel = () => startPanel(v());
  const [withOptions, setWithOptions] = createSignal(false);
  const start = async (options?: ReleaseStartOptions) => {
    const d = pending();
    const ok = await head.run(
      "start",
      async () => {
        if (d?.changed) {
          const saved = await runReleaseVerb(v().project, "release.note", { text: d.text });
          if (!saved.ok) return saved;
        }
        return runReleaseVerb(v().project, "release.start", options ? { ...options } : {});
      },
      "Started a release. Its chat follows the release playbook.",
    );
    if (ok) {
      setEditing(false);
      setWithOptions(false);
    }
  };
  return (
    <div class="stack mq-body rel-body">
      <div class="spread mq-head">
        <div class="cluster">
          <h2 class="orgs-h2" id="rel-title">
            Releases
          </h2>
          <Show when={!v().initialized}>{chip({ word: "Not set up", tone: "warn" })}</Show>
        </div>
        <div class="cluster rel-head-act">
          {/* The release pipeline explained on one screen (§app.merge-queue/explainer, its Releases scope). */}
          <Show when={v().initialized}>
            <a class="button button-sm" href={pipelineHref(props.projectId, "releases")}>
              Release Overview
            </a>
          </Show>
          <Show when={canNote()}>
            <button type="button" class="button button-sm" aria-expanded={editing() ? "true" : "false"} aria-controls="rel-note-editor" onClick={toggleNote}>
              <Icon name="pencil" small />
              Release Note
            </button>
          </Show>
          <Show when={v().initialized && !props.archived && !queueOff()}>
            <SetupChatButton projectId={props.projectId} setUp from="releases" poll={props.setup} />
          </Show>
          <Show when={v().initialized && !v().problem && !props.archived && queueOff()}>
            <span class="text-caption text-muted rel-queue-off">{OFF_RELEASE_LINE}</span>
            <QueueSettingsButton projectId={props.projectId} />
          </Show>
          {/* While the options panel is open its own Start is the one primary; the head's split steps aside. */}
          <Show when={canStart() && !withOptions()}>
            <div class="button-split wt-queue-split rel-start-split">
              <button type="button" class="button button-sm button-primary" aria-disabled={head.busy() ? "true" : undefined} title={pending()?.changed ? "Saves your note first, then starts." : undefined} onClick={() => !head.busy() && void start()}>
                {head.busy() === "start" ? "Starting…" : startWords(pending())}
              </button>
              <Show when={panel()}>
                <ActionMenu label="More ways to start a release" title="More ways to start" icon="chevron-down" ghost={false} menuName="Start a release" panelClass="wt-land-menu" returnFocus>
                  {(menu) => (
                    <menu.Item
                      label="Release with Options…"
                      aria="Release with options"
                      description="Pick the kind, and turn off steps and checks for this release."
                      keepFocus
                      onRun={() => setWithOptions(true)}
                    />
                  )}
                </ActionMenu>
              </Show>
            </div>
          </Show>
        </div>
      </div>
      <Show when={canNote() && editing()}>
        <NoteEditor saved={v().note} draft={draft()} setDraft={setDraft} project={v().project} onClose={() => setEditing(false)} />
      </Show>
      <Show when={canStart() && withOptions() && panel()}>
        {(p) => (
          <ReleaseOptionsPanel
            panel={p()}
            savesNote={!!pending()?.changed}
            busy={head.busy() === "start"}
            error={head.error()}
            onStart={(o) => void start(o)}
            onClose={() => setWithOptions(false)}
          />
        )}
      </Show>
      <Show when={canNote() && !editing() && v().note}>
        {(n) => (
          <div class="rel-saved-note" role="group" aria-label="Release note for the next release">
            <p class="cluster text-caption">
              <span class="text-eyebrow">Release note</span>
              <span class="text-muted">saved {relativeTime(n().at)}</span>
            </p>
            <p class="rel-note-text">{n().text}</p>
            <p class="text-caption text-muted">{savedNoteLine(!!v().open)}</p>
          </div>
        )}
      </Show>
      <div class="mq-strip rel-strip" role="group" aria-label="Latest release">
        <div class="mq-cell">
          <p class="text-eyebrow">Latest release</p>
          <p class="mq-cell-value text-mono">{v().latest ?? "None yet"}</p>
        </div>
        <div class="mq-cell mq-cell-end">
          <p class="text-eyebrow">Since then</p>
          <p class="mq-cell-value">{sinceLine(v()) ?? (v().latest ? "—" : "Every landing so far")}</p>
          <p class="text-caption text-muted">
            On {v().target}
            {v().remote ? ", published to origin" : ", on this machine only"}
          </p>
        </div>
      </div>
      <Show when={head.error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      <Show when={v().problem}>
        {(p) => <Banner tone="error" title="This project's release settings don't read." body={`${p().trim().replace(/[.]$/, "")}. Fix it on ${v().target}, or land a branch that fixes it; no release starts until it reads.`} />}
      </Show>
      <Show when={v().initialized}>
        <SetupChatState projectId={props.projectId} poll={props.setup} proposalOnly />
      </Show>
      <Show when={!v().initialized}>
        <NotSetUp projectId={props.projectId} archived={props.archived} target={v().target} setup={props.setup} queueOff={!!v().queueOff} />
      </Show>
      <Show when={shown()}>{(r) => <InProgress projectId={props.projectId} view={v()} record={r()} targets={props.targets} />}</Show>
      <Show when={v().initialized && !shown() && !v().problem}>
        <p class="mq-empty text-caption">
          {props.archived
            ? `${props.name} is archived: no release starts.`
            : queueOff()
              ? `No release open. ${props.name}'s merge queue is off, so no release starts until you turn it on in Queue Settings.`
              : `No release open. Start Release opens a chat that follows ${props.name}'s release playbook; ${v().target} waits on it until you publish or cancel it.`}
        </p>
      </Show>
      <History projectId={props.projectId} view={v()} archived={props.archived} targets={props.targets} />
    </div>
  );
}

/**
 * The Release Note's editor: the operator's instructions for the next release chat (a version, pages to skip). Save keeps
 * it on the server until a Start Release sends it; Clear Note drops it; an empty note changes nothing about Start.
 */
function NoteEditor(props: { project: string; saved: { text: string; at: string } | null; draft: string; setDraft(text: string): void; onClose: () => void }) {
  const act = useAct();
  const draft = () => props.draft;
  const setDraft = (t: string) => props.setDraft(t);
  const d = () => noteDraft(draft(), props.saved?.text);
  const save = async (text: string, done: string) => {
    if (await act.run(text ? "save" : "clear", () => runReleaseVerb(props.project, "release.note", { text }), done)) props.onClose();
  };
  let area: HTMLTextAreaElement | undefined;
  queueMicrotask(() => area?.focus());
  return (
    <div class="deploy-confirm rel-note-editor" id="rel-note-editor" role="group" aria-label="Release note">
      <label class="field">
        <span class="field-label">Release note</span>
        <textarea
          ref={area}
          class="input textarea"
          rows={4}
          maxlength={NOTE_MAX}
          aria-describedby="rel-note-hint"
          placeholder="Release as 0.10.1. Skip the docs step."
          value={draft()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") props.onClose();
          }}
        />
      </label>
      <p class="field-hint" id="rel-note-hint">
        The next release chat reads it as your instructions. Start Release sends it, then clears it; with this open, Start saves it first.
      </p>
      <Show when={act.error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      <div class="deploy-actions">
        <button
          type="button"
          class="button button-sm button-primary"
          aria-disabled={act.busy() || !d().changed || !d().text ? "true" : undefined}
          title={!d().text ? "Write a note first." : !d().changed ? "No change to save." : undefined}
          onClick={() => d().changed && d().text && void save(d().text, "Saved the release note.")}
        >
          {act.busy() === "save" ? "Saving…" : "Save Note"}
        </button>
        <Show when={props.saved}>
          <button type="button" class="button button-sm button-destructive" aria-disabled={act.busy() ? "true" : undefined} onClick={() => void save("", "Cleared the release note.")}>
            {act.busy() === "clear" ? "Clearing…" : "Clear Note"}
          </button>
        </Show>
        <button type="button" class="button button-sm button-ghost" onClick={props.onClose}>
          Cancel
        </button>
        <span class="text-caption text-muted rel-note-count">
          {draft().length} of {NOTE_MAX}
        </span>
      </div>
    </div>
  );
}

/** Releases aren't set up: what a release does and what setting it up changes, with Set Up with a Chat (the project's
    Setup chat, which proposes releases with the merge queue and deploys), then that chat's state and its proposal. */
function NotSetUp(props: { projectId: string; archived: boolean; target: string; setup: SetupPoll; queueOff?: boolean }) {
  // The merge queue is off: a release needs it on first, so the Setup chat isn't offered here (al_1 q6).
  return (
    <Show when={!props.queueOff} fallback={<Banner tone="info" title="Releases aren't set up for this project" body={OFF_RELEASE_LINE} action={<QueueSettingsButton projectId={props.projectId} />} />}>
      <SetupNotSetUp projectId={props.projectId} surface="releases" target={props.target} archived={props.archived} poll={props.setup} />
    </Show>
  );
}

/** The release in progress (or one published whose after-publish steps still run): its steps, gates and actions. */
function InProgress(props: { projectId: string; view: ReleaseView; record: ReleaseRecord; targets: string[] }) {
  const r = () => props.record;
  const v = () => props.view;
  const act = useAct();
  const [confirm, setConfirm] = createSignal<"publish" | "cancel" | null>(null);
  const open = () => r().state === "preparing" || r().state === "checking" || r().state === "ready" || r().state === "publishing";
  const blocked = () => publishBlocked(v(), r());
  const name = () => releaseName(r());
  const publish = async () => {
    if (await act.run("publish", () => runReleaseVerb(v().project, "release.publish", { release: r().id, confirm: true }), `Publishing ${name()}.`)) setConfirm(null);
  };
  // Cancel Release: the server decides. The first press sends no confirm and cancels unless the release commit landed;
  // then it answers needs-confirm and the one confirm shows, naming the commit it reverts. No reason asked.
  const [revert, setRevert] = createSignal<string | null>(null);
  const cancel = async (confirmed: boolean) => {
    const ok = await act.run(
      "cancel",
      () => runReleaseVerb(v().project, "release.abandon", { release: r().id, ...(confirmed ? { confirm: true } : {}) }),
      `Cancelled ${name()}. Landings go ahead.`,
      (res) => {
        if (confirmed || res.error?.code !== "needs-confirm") return false;
        setRevert(res.release?.release?.commit ?? r().commit);
        setConfirm("cancel");
        return true;
      },
    );
    if (ok) setConfirm(null);
  };
  const offLine = () => turnedOffLine(r());
  const kindWords = () => kindLine(r());
  return (
    <div class="mq-card rel-card" role="group" aria-label="Release in progress" data-release={r().id} data-state={r().state}>
      <div class="spread">
        <div class="cluster">
          <h3 class="text-heading-s">{open() ? "Release in progress" : r().state === "withdrawn" ? "Withdrawn, finishing" : "Published, finishing"}</h3>
          {chip(releaseChip(r()))}
        </div>
        <div class="button-row mq-row-act">
          <Show when={r().thread}>
            {(t) => (
              <a class="button button-sm button-ghost" href={releaseChatHref(props.projectId, t())}>
                <Icon name="chat" small />
                Open Release Chat
              </a>
            )}
          </Show>
        </div>
      </div>
      <p class="mq-card-title text-mono">{name()}</p>
      <p class="mq-facts">
        <span>
          Started {relativeTime(r().startedAt)} by {startedByWord(r().startedBy)} · from <span class="text-mono">{shortSha(r().base)}</span>
          <Show when={r().commit && r().commit !== r().base}>
            {" "}
            · release commit <span class="text-mono">{shortSha(r().commit)}</span>
          </Show>
          <Show when={r().lastReportAt}>{(t) => <> · last report {relativeTime(t())}</>}</Show>
        </span>
      </p>
      <p class="text-caption mq-now">{progressLine(r())}</p>
      <Show when={r().note || r().asked || offLine() || kindWords()}>
        <div class="rel-start-context" role="group" aria-label="What this release started with">
          <Show when={offLine() || kindWords()}>
            <div class="rel-saved-note">
              <p class="text-eyebrow">Started with options</p>
              <Show when={kindWords()}>{(k) => <p>{k()}</p>}</Show>
              <Show when={offLine()}>{(o) => <p>{o()}</p>}</Show>
            </div>
          </Show>
          <Show when={r().note}>
            {(n) => (
              <div class="rel-saved-note">
                <p class="text-eyebrow">Your release note</p>
                <p class="rel-note-text">{n()}</p>
              </div>
            )}
          </Show>
          <Show when={r().asked}>
            {(a) => (
              <div class="rel-saved-note">
                <p class="text-eyebrow">Asked by {askerWord(a().by)}</p>
                <p class="rel-note-text">{a().why}</p>
                <p class="text-caption text-muted">Passed to the chat as background, not as your instructions.</p>
              </div>
            )}
          </Show>
        </div>
      </Show>
      <Show when={open()}>
        <p class="text-caption text-muted">Other landings wait in the queue until {name()} is published or cancelled.</p>
      </Show>
      <Show when={open() && v().quiet}>
        {(q) => (
          <Banner
            tone="warn"
            title={`No word from the release chat for ${q().minutes} min`}
            body={`${v().target} stays frozen on it meanwhile. Open the chat to see where it is, or cancel the release.`}
            action={
              <Show when={r().thread}>
                {(t) => (
                  <a class="button button-sm" href={releaseChatHref(props.projectId, t())}>
                    Open Chat
                  </a>
                )}
              </Show>
            }
          />
        )}
      </Show>
      <ol class="mq-steps rel-steps" aria-label={`Steps of ${name()}`}>
        <For each={visibleSteps(r())}>{(s) => <StepRow projectId={props.projectId} view={v()} record={r()} step={s} />}</For>
      </ol>
      <Show when={r().notes}>
        {(n) => (
          <details class="rel-notes">
            <summary>Release notes</summary>
            <pre class="rel-notes-text">{n()}</pre>
          </details>
        )}
      </Show>
      <Show when={r().artifacts.length}>
        <ul class="rel-artifacts" aria-label="Built files">
          <For each={r().artifacts}>
            {(a) => (
              <Show when={a}>
                {(x) => (
                  <li class="text-caption">
                    Built: <span class="text-mono">{x().path}</span>
                    {x().size !== undefined ? ` · ${formatBytes(x().size!)}` : ""}
                    {x().sha256 ? <> · sha256 <span class="text-mono">{x().sha256!.slice(0, 12)}</span></> : null}
                  </li>
                )}
              </Show>
            )}
          </For>
        </ul>
      </Show>
      <Show when={open() && r().power}>
        {(p) => <PowerHold projectId={props.projectId} name={name()} until={p().heldUntil} act={p().act} />}
      </Show>
      <Show when={act.error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      <Show when={open()}>
        <Show
          when={confirm()}
          fallback={
            <div class="deploy-actions rel-actions">
              <Show when={!blocked()} fallback={<p class="text-caption text-muted rel-why">{blocked()}</p>}>
                <button type="button" class="button button-sm button-primary" aria-disabled={act.busy() ? "true" : undefined} onClick={() => setConfirm("publish")}>
                  {publishLabel(r())}
                </button>
              </Show>
              <button type="button" class="button button-sm button-destructive rel-abandon" aria-disabled={act.busy() ? "true" : undefined} onClick={() => !act.busy() && void cancel(false)}>
                {act.busy() === "cancel" ? "Cancelling…" : "Cancel Release"}
              </button>
            </div>
          }
        >
          {(c) => (
            <div class="deploy-confirm" role="group" aria-label={c() === "publish" ? `Confirm publishing ${name()}` : `Confirm cancelling ${name()}`}>
              <Show when={c() === "publish"} fallback={<p class="orgs-line">{cancelConfirmLine(revert(), v().target)}</p>}>
                <p class="orgs-line">{publishConfirmLine(r(), v())}</p>
              </Show>
              <div class="deploy-actions">
                <Show
                  when={c() === "publish"}
                  fallback={
                    <button type="button" class="button button-sm button-destructive" aria-disabled={act.busy() ? "true" : undefined} onClick={() => !act.busy() && void cancel(true)}>
                      {act.busy() === "cancel" ? "Cancelling…" : "Cancel and Revert"}
                    </button>
                  }
                >
                  <button type="button" class="button button-sm button-primary" aria-disabled={act.busy() ? "true" : undefined} onClick={() => void publish()}>
                    {act.busy() === "publish" ? "Publishing…" : "Publish Now"}
                  </button>
                </Show>
                <button type="button" class="button button-sm button-ghost" onClick={() => setConfirm(null)}>
                  {c() === "cancel" ? "Keep Release" : "Cancel"}
                </button>
              </div>
            </div>
          )}
        </Show>
      </Show>
      <Show when={r().state === "published" && r().tag && r().commit}>
        <DeployHandOff projectId={props.projectId} version={r().tag!} commit={r().commit!} targets={props.targets} />
      </Show>
    </div>
  );
}

/** One step: its state, label, summary, Sova's own check when it disagrees, its detail, Continue / Retry Step. */
function StepRow(props: { projectId: string; view: ReleaseView; record: ReleaseRecord; step: ReleaseStep }) {
  const s = () => props.step;
  const act = useAct();
  const [open, setOpen] = createSignal(false);
  const can = () => stepActions(props.record, s());
  const run = (verb: "release.continue" | "release.retry", done: string) => void act.run(verb, () => runReleaseVerb(props.view.project, verb, { release: props.record.id, step: s().id }), done);
  const kind = () => PHASE_WORD[s().phase];
  return (
    <li class={`mq-step rel-step rel-step-${s().state}`} data-step={s().id} data-state={s().state}>
      <span class="mq-mark" title={STEP_CHIP[s().state].word}>
        <span class="mq-pos">{visibleSteps(props.record).indexOf(s()) + 1}</span>
      </span>
      <div class="mq-step-main">
        <p class="cluster mq-step-name">
          <span>{s().label}</span>
          {chip(STEP_CHIP[s().state])}
          <Show when={kind()}>{(k) => <span class="text-caption text-muted">{k()}</span>}</Show>
        </p>
        <Show when={s().summary}>{(t) => <p class="text-caption rel-summary">{t()}</p>}</Show>
        <Show when={s().fact && !s().fact!.ok}>
          <p class="text-caption mq-fail-line" role="status">
            Sova's own check disagrees: {s().fact!.why}
          </p>
        </Show>
        <Show when={s().facts?.artifact}>
          {(a) => (
            <p class="text-caption">
              Built: <span class="text-mono">{a().path}</span>
            </p>
          )}
        </Show>
        <Show when={s().facts?.url}>
          {(u) => (
            <p class="text-caption">
              <a href={u()} target="_blank" rel="noreferrer">
                {u()}
              </a>
            </p>
          )}
        </Show>
        <Show when={open() && s().detail}>
          <pre class="mq-log text-mono rel-detail" tabindex="0" aria-label={`Detail of ${s().label}`}>
            {s().detail}
          </pre>
        </Show>
        <Show when={act.error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
      </div>
      <div class="mq-step-end">
        <Show when={s().at}>{(t) => <span class="text-caption text-muted">{relativeTime(t())}</span>}</Show>
        <Show when={s().id === "checks" && s().run}>
          {(run) => (
            <a class="button button-sm button-ghost" href={mergeRunHref(props.projectId, run())}>
              View Checks
            </a>
          )}
        </Show>
        <Show when={s().detail}>
          <button type="button" class="button button-sm button-ghost" aria-expanded={open() ? "true" : "false"} aria-label={`${open() ? "Hide" : "Show"} the detail of ${s().label}`} onClick={() => setOpen(!open())}>
            Detail
          </button>
        </Show>
        <Show when={can().continue}>
          <button type="button" class="button button-sm button-primary" aria-label={`Continue after ${s().label}`} aria-disabled={act.busy() ? "true" : undefined} onClick={() => run("release.continue", `Continued after ${s().label}.`)}>
            Continue
          </button>
        </Show>
        <Show when={can().retry}>
          <button type="button" class="button button-sm" aria-label={`Retry ${s().label}`} aria-disabled={act.busy() ? "true" : undefined} onClick={() => run("release.retry", `Retrying ${s().label}.`)}>
            Retry Step
          </button>
        </Show>
      </div>
    </li>
  );
}

/** The release power's waiting period before it publishes: a live countdown and the same Cancel as Needs you. */
function PowerHold(props: { projectId: string; name: string; until: string; act: string }) {
  const [now, setNow] = createSignal(Date.now());
  const t = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => clearInterval(t));
  return (
    <Banner
      tone="warn"
      title={`The release power publishes ${props.name} when its waiting period ends.`}
      body={
        <span role="timer" aria-live="off">
          {countdown(props.until, now())}. Cancel stops it; you can still publish it yourself.
        </span>
      }
      action={<CancelHeldButton projectId={props.projectId} holdId={props.act} what={`Publishing ${props.name}`} onDone={noteReleaseChanged} />}
    />
  );
}

/** Plan Deploy of vX: one button per declared target, each opening the Deploy card's plan at the release's commit. */
function DeployHandOff(props: { projectId: string; version: string; commit: string; targets: string[] }) {
  return (
    <Show when={props.targets.length}>
      <div class="deploy-actions rel-handoff" role="group" aria-label={`Deploy ${props.version}`}>
        <For each={props.targets}>
          {(t) => (
            <button
              type="button"
              class="button button-sm"
              onClick={() => {
                askDeployPlan({ projectId: props.projectId, target: t, commit: props.commit, version: props.version });
                location.hash = projectTabHref(props.projectId, "deploy");
              }}
            >
              Plan Deploy of {props.version}
              {props.targets.length > 1 ? ` to ${t}` : ""}
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

/** Every numbered release, newest first: its notes, channel badges, where it runs, and Withdraw. */
function History(props: { projectId: string; view: ReleaseView; archived: boolean; targets: string[] }) {
  return (
    <div class="stack-2">
      <h3 class="text-heading-s">History</h3>
      <Show
        when={props.view.history.length > 0}
        fallback={<p class="text-caption text-muted">No numbered release yet. Each one shows here from its tag, with its notes.</p>}
      >
        <ul class="list mq-list rel-history">
          <For each={props.view.history}>{(h) => <HistoryRow projectId={props.projectId} view={props.view} item={h} newest={h.tag === props.view.latest} archived={props.archived} targets={props.targets} />}</For>
        </ul>
      </Show>
    </div>
  );
}

function HistoryRow(props: { projectId: string; view: ReleaseView; item: ReleaseHistoryItem; newest: boolean; archived: boolean; targets: string[] }) {
  const h = () => props.item;
  const act = useAct();
  const [asking, setAsking] = createSignal(false);
  const [why, setWhy] = createSignal("");
  const prev = () => previousRelease(props.view.history, h().tag);
  // Withdraw is offered on a release that isn't withdrawn, with no release open (the queue is frozen then).
  const canWithdraw = () => !h().withdrawn && !props.archived && !props.view.open;
  const withdraw = async () => {
    if (await act.run("withdraw", () => runReleaseVerb(props.view.project, "release.withdraw", { tag: h().tag, ...(h().record ? { release: h().record } : {}), why: why().trim(), confirm: true }), `Withdrew ${h().tag}.`)) {
      setAsking(false);
      setWhy("");
    }
  };
  return (
    <li class="list-row mq-row rel-row" data-tag={h().tag} data-state={h().withdrawn ? "withdrawn" : "published"}>
      <div class="list-main">
        <p class="list-title mq-branch text-mono cluster">
          <span>{h().tag}</span>
          <For each={h().channels}>{(c) => <Chip tone="accent">{c}</Chip>}</For>
          <Show when={h().withdrawn}>{chip(RELEASE_CHIP.withdrawn)}</Show>
        </p>
        <p class="mq-facts">
          <span class="text-mono text-muted">{shortSha(h().sha)}</span>
          <span>
            · <time title={h().date}>{relativeTime(h().date)}</time>
            <Show when={h().deployedTo.length}> · Runs on {h().deployedTo.join(", ")}</Show>
          </span>
        </p>
        <Show when={h().withdrawn}>
          {(w) => (
            <p class="list-meta">
              Withdrawn {relativeTime(w().at)}: {w().why}
            </p>
          )}
        </Show>
        <Show when={h().notes}>
          {(n) => (
            <details class="rel-notes">
              <summary>Notes</summary>
              <pre class="rel-notes-text">{n()}</pre>
            </details>
          )}
        </Show>
        <Show when={asking()}>
          <div class="deploy-confirm" role="group" aria-label={`Confirm withdrawing ${h().tag}`}>
            <p class="orgs-line">{withdrawConfirmLine(h(), prev(), props.view.remote)}</p>
            <label class="field">
              <span class="field-label">Why (added to its notes)</span>
              <input class="input" value={why()} onInput={(e) => setWhy(e.currentTarget.value)} />
            </label>
            <div class="deploy-actions">
              <button type="button" class="button button-sm button-destructive" aria-disabled={act.busy() || !why().trim() ? "true" : undefined} title={why().trim() ? undefined : "Say why first."} onClick={() => why().trim() && void withdraw()}>
                {act.busy() === "withdraw" ? "Withdrawing…" : `Withdraw ${h().tag}`}
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={() => setAsking(false)}>
                Cancel
              </button>
            </div>
          </div>
        </Show>
        <Show when={act.error()}>{(m) => <p class="list-meta mq-error" role="alert">{m()}</p>}</Show>
      </div>
      <div class="button-row mq-row-act">
        <Show when={props.newest && !h().withdrawn && !props.archived}>
          <DeployHandOff projectId={props.projectId} version={h().tag} commit={h().sha} targets={props.targets} />
        </Show>
        <Show when={canWithdraw() && !asking()}>
          <button type="button" class="button button-sm button-destructive" aria-label={`Withdraw ${h().tag}`} onClick={() => setAsking(true)}>
            Withdraw
          </button>
        </Show>
      </div>
    </li>
  );
}

const formatBytes = (n: number): string => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/**
 * What a Set Up Releases run proposes on its branch (its run report): the `release` settings Sova acts on
 * and the playbook's steps in their order, Sova's own checks and Publish between them, before you land it.
 */
export function ReleaseSetupSteps(props: { setup: ReleaseSetupReview }) {
  const s = () => props.setup;
  const PHASES = ["prepare", "check", "after", "withdraw"] as const;
  const HEAD: Record<(typeof PHASES)[number], string> = { prepare: "Before the checks", check: "After the checks, before Publish", after: "After Publish", withdraw: "After a Withdraw" };
  return (
    <div class="deploy-recipe rel-setup" role="group" aria-label="Release setup">
      <Show when={s().problem}>{(p) => <p class="orgs-line project-software-failed">The release setup on its branch doesn't read: {p()}</p>}</Show>
      <Show when={s().settings}>
        {(st) => (
          <p class="project-card-note">
            Tags <span class="text-mono">{st().tag}</span> ({st().scheme})
            {st().channels.length ? <> · moves <span class="text-mono">{st().channels.join(", ")}</span></> : " · no channel moves"}
            {st().commit ? " · makes a release commit" : " · tag-only"}
            {st().checks.length ? <> · gating checks {st().checks.join(", ")}</> : " · the landing checks only"}
            {` · quiet after ${st().quietMin} min`} · playbook <span class="text-mono">{st().playbook}</span>
          </p>
        )}
      </Show>
      <For each={PHASES.filter((ph) => s().steps.some((x) => x.phase === ph))}>
        {(ph) => (
          <>
            <p class="project-card-note">{HEAD[ph]}</p>
            <ol class="deploy-steps">
              <For each={s().steps.filter((x) => x.phase === ph)}>
                {(x) => (
                  <li class="deploy-step">
                    <span class="deploy-step-kind">
                      {x.label}
                      {x.held ? <Chip tone="warn">Held for you</Chip> : null}
                    </span>
                    <span class="text-mono text-muted">
                      {x.id}
                      {x.artifact ? " · reports a built file" : ""}
                    </span>
                  </li>
                )}
              </For>
            </ol>
          </>
        )}
      </For>
      <Show when={s().files.length}>
        <p class="project-card-note">
          Files: <span class="text-mono">{s().files.join(", ")}</span>
        </p>
      </Show>
    </div>
  );
}
