import { createEffect, createSignal, createUniqueId, For, type JSX, on, Show } from "solid-js";
import { ApiError, getSetupChat, mergeSetupProposal, openSetupChat } from "../lib/api";
import { relativeTime } from "../lib/format";
import { refusal, trySetupBranch } from "../lib/merge-queue-client";
import { queueRow } from "../lib/merge-queue";
import { createPoll, type Poll } from "../lib/poll";
import { createProjectQueue, type ProjectQueue } from "../lib/project-queue";
import { mergeRunHref, pipelineHref, projectSessionHref } from "../lib/projects-route";
import { requestListRefresh } from "../lib/list-refresh";
import { changedFiles, changesHead, chatLine, durationWords, landState, OFF_SETUP_LAND_LINE, notSetUpWords, setupButtonLabel, standsInQueue, trialChip, trialLine, trialStale, type SetupChatView, type SetupProposal, type SetupStatus, type SetupSurface } from "../lib/setup-chat";
import { announce, toast } from "../lib/ui-state";
import { DeployRecipeSteps } from "./ProjectDeployPanel";
import { ReleaseSetupSteps } from "./ReleaseSetupSteps";
import type { MergeSetupReview } from "../../shared/project-runtime";
import { Banner, Chip, Icon } from "./ui";
import { DryRunWhat } from "./DryRun";
import { QueueChip } from "./WorktreesModal";
import { ReviewChangesButton } from "./ReviewChanges";

/** The chat's state moves by the minute; a dry run's checks by the second while one runs. */
const POLL_MS = 5000;

export type SetupPoll = Poll<Awaited<ReturnType<typeof getSetupChat>>>;

/** One read of a project's Setup chat, shared by every surface of its page through the page cache. */
export function createSetupPoll(projectId: string): SetupPoll {
  const poll = createPoll(() => getSetupChat(projectId), POLL_MS, { cacheKey: `project:${projectId}:setup` });
  // A Land, Merge Branch, dry run or Start Fresh anywhere on the page: every read of that project's setup follows at once
  // (the banner, the tabs, a Needs-you row), with the answer the action returned when it has one.
  createEffect(
    on(setupChanged, (c) => {
      if (!c || c.project !== projectId) return;
      if (c.status) poll.set(c.status);
      else poll.refetch();
    }, { defer: true }),
  );
  return poll;
}

const [setupChanged, setSetupChanged] = createSignal<{ project: string; status?: SetupStatus; n: number } | null>(null);
let changes = 0;
/** Tell every Setup read of `project` that it changed, with its new status when the action returned it. */
export const noteSetupChanged = (project: string, status?: SetupStatus) => setSetupChanged({ project, ...(status ? { status } : {}), n: ++changes });

const errText = (err: unknown) => (err instanceof ApiError || err instanceof Error ? err.message : String(err));

/**
 * Set Up with a Chat / Change Setup: opens the project's one standing Setup chat (started the first time) and goes to
 * it. A refusal is said beside the button.
 */
export function SetupChatButton(props: { projectId: string; setUp: boolean; from: SetupSurface; poll?: SetupPoll; primary?: boolean; class?: string; onOpen?(): void }) {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const why = () => (props.poll?.data()?.can.open === false ? (props.poll.data()!.can.why ?? "The setup chat can't open now.") : undefined);
  const open = async () => {
    if (busy() || why()) return;
    setBusy(true);
    setError(null);
    try {
      const out = await openSetupChat(props.projectId, { from: props.from });
      announce(out.reopened ? "Opened the setup chat." : "Started the setup chat.");
      props.poll?.refetch();
      props.onOpen?.();
      location.hash = projectSessionHref(props.projectId, out.path);
    } catch (err) {
      const m = errText(err);
      setError(m);
      announce(m);
    } finally {
      setBusy(false);
    }
  };
  return (
    <span class="setup-chat-act">
      <button
        type="button"
        class={`button button-sm${props.primary ? " button-primary" : ""}${props.class ? ` ${props.class}` : ""}`}
        aria-disabled={busy() || why() ? "true" : undefined}
        title={why()}
        onClick={() => void open()}
      >
        <Icon name="chat" small />
        {busy() ? "Opening…" : setupButtonLabel(props.setUp)}
      </button>
      <Show when={error()}>{(m) => <span class="field-error" role="status">{m()}</span>}</Show>
    </span>
  );
}

/**
 * A surface whose part isn't set up: what the part does and what setting up changes, Set Up with a Chat, then the
 * chat's own state and its proposal once it has one.
 */
export function SetupNotSetUp(props: { projectId: string; surface: SetupSurface; target?: string; archived?: boolean; poll: SetupPoll; extra?: JSX.Element; onOpen?(): void }) {
  const words = () => notSetUpWords(props.surface, props.target ?? "main");
  const chat = () => props.poll.data()?.chat ?? null;
  return (
    <div class="stack-2 setup-unset" data-surface={props.surface}>
      <Banner
        tone="info"
        title={words().title}
        body={words().body}
        action={
          <Show when={!props.archived}>
            <SetupChatButton projectId={props.projectId} setUp={false} from={props.surface} poll={props.poll} primary={!chat()?.proposal} onOpen={props.onOpen} />
          </Show>
        }
      />
      {props.extra}
      <SetupChatState projectId={props.projectId} poll={props.poll} />
    </div>
  );
}

/**
 * The chat's line (state, when it started, Open Setup Chat) and its proposal card when it proposes one. Nothing when
 * there's no chat. `proposalOnly`: a set-up part's place shows the proposal alone, the chat's line staying on the
 * Merge Queue tab.
 */
export function SetupChatState(props: { projectId: string; poll: SetupPoll; fresh?: boolean; proposalOnly?: boolean }) {
  const chat = () => props.poll.data()?.chat ?? null;
  return (
    <Show when={chat()}>
      {(c) => (
        <>
          <Show when={!props.proposalOnly}>
            <SetupChatLine projectId={props.projectId} chat={c()} poll={props.poll} fresh={props.fresh} />
          </Show>
          <Show when={c().proposal}>{(p) => <SetupProposalCard projectId={props.projectId} chat={c()} proposal={p()} onDone={() => props.poll.refetch()} />}</Show>
        </>
      )}
    </Show>
  );
}

/** The Setup chat's card line: its state, when it started, Open Chat, and (on a set-up project) Start Fresh. */
/** The server's own refusal while the chat's turn runs: Start Fresh waits for it. */
const WORKING_WHY = "The Setup chat is working: wait for its turn to end (or stop it), then Start Fresh.";

function SetupChatLine(props: { projectId: string; chat: SetupChatView; poll: SetupPoll; fresh?: boolean }) {
  const line = () => chatLine(props.chat);
  const working = () => props.chat.state === "working";
  const freshWhy = createUniqueId();
  const [confirm, setConfirm] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const fresh = async () => {
    if (busy()) return;
    setBusy(true);
    setError(null);
    try {
      const out = await openSetupChat(props.projectId, { fresh: true });
      noteSetupChanged(props.projectId);
      const done = "Started a fresh setup chat.";
      toast(done);
      announce(done);
      setConfirm(false);
      props.poll.refetch();
      location.hash = projectSessionHref(props.projectId, out.path);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="mq-thread-card stack-2 setup-chat-card" data-state={props.chat.state} aria-label="Setup chat">
      <div class="spread">
        <div class="cluster">
          <p class="list-title">{props.chat.title}</p>
          <Show when={line()}>{(l) => <QueueChip row={{ label: l().word, tone: l().tone, live: l().live }} />}</Show>
        </div>
        <div class="button-row">
          <Show when={props.chat.path}>
            {(p) => (
              <a class="button button-sm button-ghost" href={projectSessionHref(props.projectId, p())}>
                <Icon name="chat" small />
                Open Setup Chat
              </a>
            )}
          </Show>
          {/* Its proposal beside the setup in force, live while it writes (§app.merge-queue/explainer). */}
          <Show when={props.chat.proposal || working()}>
            <a class="button button-sm button-ghost" href={pipelineHref(props.projectId, "queue", "proposal")}>
              Open Queue Overview
            </a>
          </Show>
          <Show when={props.fresh}>
            <button
              type="button"
              class="button button-sm button-ghost"
              aria-disabled={busy() || confirm() || working() ? "true" : undefined}
              aria-describedby={working() ? freshWhy : undefined}
              title={working() ? WORKING_WHY : undefined}
              onClick={() => !busy() && !confirm() && !working() && setConfirm(true)}
            >
              Start Fresh…
            </button>
          </Show>
        </div>
      </div>
      <p class="list-meta text-muted">Started {relativeTime(props.chat.startedAt)}. It reads the project and asks what it can't tell; nothing it proposes changes {props.chat.proposal?.target ?? "anything"} until you land it.</p>
      <Show when={props.fresh && working()}>
        <p class="text-caption text-muted" id={freshWhy}>
          {WORKING_WHY}
        </p>
      </Show>
      <Show when={confirm() && !working()}>
        <div class="mq-confirm" role="group" aria-label="Start a fresh setup chat">
          <p class="field-hint">
            {props.chat.proposal
              ? `This chat is archived and a new one starts now; what it learned goes with it. Its proposal on ${props.chat.proposal.branch} stays open, and the new chat carries on in that branch.`
              : "This chat is archived and a new one starts now, on a new branch; what it learned goes with it."}
          </p>
          <span class="button-row">
            <button type="button" class="button button-sm button-ghost" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button type="button" class="button button-sm button-destructive" aria-disabled={busy() ? "true" : undefined} onClick={() => void fresh()}>
              Start Fresh
            </button>
          </span>
        </div>
      </Show>
      <Show when={error()}>{(m) => <p class="text-caption mq-error" role="alert">{m()}</p>}</Show>
    </div>
  );
}

/**
 * The Setup chat's proposal, read from its branch (never the chat's words): the services, the merge checks, the
 * release settings and steps, the deploy recipe, each proposed check's dry-run result, then Land (a served project:
 * it runs the dry run of the branch's head first when none passed) or Merge Branch, and Read Report.
 */
export function SetupProposalCard(props: { projectId: string; chat: SetupChatView; proposal: SetupProposal; onDone(): void }) {
  const p = () => props.proposal;
  const t = () => p().trial;
  return (
    <div class="mq-card setup-proposal stack-2" role="group" aria-label="Setup proposal" data-branch={p().branch}>
      <div class="spread">
        <div class="cluster">
          <h3 class="text-heading-s">Proposed setup</h3>
          <span class="mq-branch text-mono">{p().branch}</span>
          <span class="text-mono text-muted">{p().commit.slice(0, 7)}</span>
        </div>
      </div>
      <p class="orgs-line">
        {p().off
          ? `The setup chat proposes this on its branch. ${OFF_SETUP_LAND_LINE}`
          : `The setup chat proposes this on its branch. Read it, then ${p().served ? "land it" : "merge it"}: nothing changes on ${p().target} until you do.`}
      </p>
      <Show when={p().problem}>{(m) => <p class="orgs-line project-software-failed">The setup on its branch doesn't read: {m()}</p>}</Show>
      <Section title="Services">
        <Show when={p().services.length} fallback={<p class="project-card-note">None declared: the checks run with nothing started beside them.</p>}>
          <ul class="deploy-steps">
            <For each={p().services}>
              {(s) => (
                <li class="deploy-step">
                  <span class="deploy-step-kind">{s.name}</span> <span class="text-muted">{s.start === "up" ? "starts with the copy" : "starts when a check needs it"}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Section>
      <Section title="Merge checks">
        <Show when={p().merge} fallback={<p class="project-card-note">No merge queue in this proposal.</p>}>
          {(m) => (
            <Show
              when={Array.isArray(m().checks) && (m().checks as unknown[]).length ? (m().checks as Exclude<MergeSetupReview["checks"], "none" | null>) : null}
              fallback={<p class="project-card-note">No automated tests declared: each branch lands once it merges cleanly, said as "No checks declared".</p>}
            >
              {(checks) => (
                <ul class="deploy-steps setup-checks">
                  <For each={checks()}>
                    {(c) => (
                      <CheckRow
                        projectId={props.projectId}
                        name={c.label}
                        id={c.id}
                        command={c.run.join(" ")}
                        limit={c.timeoutSec ? Math.round(c.timeoutSec / 60) : undefined}
                        optional={c.optional}
                        requires={c.requires}
                        proposal={p()}
                        kind="merge"
                      />
                    )}
                  </For>
                </ul>
              )}
            </Show>
          )}
        </Show>
      </Section>
      <Section title="Releases">
        <Show when={p().release} fallback={<p class="project-card-note">No release setup in this proposal.</p>}>
          {(r) => (
            <>
              <ReleaseSetupSteps setup={r()} />
              <Show when={t()?.checks.some((c) => c.kind === "release")}>
                <p class="project-card-note">Release checks, proved by the dry run on the branch</p>
                <ul class="deploy-steps setup-checks">
                  <For each={t()!.checks.filter((c) => c.kind === "release")}>{(c) => <CheckRow projectId={props.projectId} name={c.name} command={c.command} proposal={p()} kind="release" />}</For>
                </ul>
              </Show>
              <p class="project-card-note">Tag, push, publish and after-publish steps are drawn only; the dry run never runs them.</p>
            </>
          )}
        </Show>
      </Section>
      <Section title="Deploy">
        <Show when={p().deploy} fallback={<p class="project-card-note">No deploy recipe in this proposal.</p>}>{(d) => <DeployRecipeSteps recipe={d()} />}</Show>
      </Section>
      <Section title="What it brings in">
        {(() => {
          // `files` is always sent; an older host (or a stub) without it reads as none rather than taking the card down.
          const f = () => changedFiles(p().files ?? []);
          return (
            <>
              <p class="project-card-note">
                {changesHead(f().count)} against {p().target}
                {f().other.length ? `; ${f().other.length} outside the setup, which ${p().served ? "Land" : "Merge Branch"} brings in too.` : "."}
              </p>
              <Show when={f().count}>
                <ul class="setup-files" aria-label={`Files ${p().branch} changes`}>
                  <For each={f().setup}>{(path) => <li class="text-mono">{path}</li>}</For>
                  <For each={f().other}>
                    {(path) => (
                      <li class="text-mono setup-file-other">
                        {path} <Chip tone="warn">Outside the setup</Chip>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </>
          );
        })()}
      </Section>
      <p class="text-caption setup-trial-line" role="status">
        <Show when={trialLine(p())} fallback={<span class="text-muted">No dry run yet. A dry run runs the new or changed checks on the branch in the merge copy; it saves and merges nothing.</span>}>
          {(l) => (
            <>
              <span>{l()}</span>
              <span class="text-muted">
                {" "}
                · {relativeTime(t()!.at)}
                {trialStale(p()) ? ", an older commit than the branch's head" : ""}
              </span>
            </>
          )}
        </Show>
      </p>
      <DryRunWhat target={p().target} />
      <div class="deploy-actions">
        <SetupLandButton projectId={props.projectId} proposal={p()} onDone={props.onDone} />
        <ReviewChangesButton
          branch={p().branch}
          scope={() => ({ kind: "queue", project: props.projectId, branch: p().branch })}
          title="The branch as it is now against the branch it lands on. Nothing is changed."
        />
        <Show when={props.chat.path}>
          {(path) => (
            <>
              <a class="button button-sm button-ghost" href={projectSessionHref(props.projectId, path())}>
                Read Report
              </a>
              <a class="button button-sm button-ghost" href={projectSessionHref(props.projectId, path())}>
                Open Setup Chat
              </a>
            </>
          )}
        </Show>
      </div>
    </div>
  );
}

/** A dry-run chip's tone as the Chip takes it: neutral is no tone. */
const toneOf = (t: "success" | "error" | "accent" | "neutral") => (t === "neutral" ? undefined : t);

function Section(props: { title: string; children: JSX.Element }) {
  return (
    <div class="setup-section stack-2">
      <h4 class="text-eyebrow">{props.title}</h4>
      {props.children}
    </div>
  );
}

/** One proposed check with its command and its dry-run result: "{label} · {time}", its chip, View Log. */
function CheckRow(props: { projectId: string; name: string; id?: string; command?: string; limit?: number; optional?: boolean; requires?: string[]; proposal: SetupProposal; kind: "merge" | "release" }) {
  const res = () => props.proposal.trial?.checks.find((c) => c.kind === props.kind && (c.name === props.name || (!!props.id && c.name === props.id)));
  return (
    <li class="deploy-step setup-check" data-check={props.name}>
      <span class="setup-check-head">
        <span class="deploy-step-kind">
          {props.name}
          <Show when={durationWords(res()?.durationMs)}>{(d) => <span class="text-mono"> · {d()}</span>}</Show>
        </span>
        <Show when={props.limit || props.optional || props.requires?.length}>
          <span class="text-caption text-muted">
            {[props.limit ? `${props.limit} min limit` : "", props.optional ? "optional" : "", props.requires?.length ? `starts ${props.requires.join(", ")} first` : ""].filter(Boolean).join(" · ")}
          </span>
        </Show>
        <span class="setup-check-result">
          <Show when={res()} fallback={<Chip>Not tried</Chip>}>
            {(r) => {
              const chip = () => trialChip(r());
              return (
                <>
                  <Chip tone={toneOf(chip().tone)} live={chip().live}>
                    {chip().word}
                  </Chip>
                  <Show when={r().run}>
                    {(run) => (
                      <a class="button button-sm button-ghost" href={mergeRunHref(props.projectId, run())} aria-label={`View the log of ${props.name}`}>
                        View Log
                      </a>
                    )}
                  </Show>
                </>
              );
            }}
          </Show>
        </span>
      </span>
      <Show when={props.command ?? res()?.command}>{(c) => <code class="deploy-cmd">{c()}</code>}</Show>
    </li>
  );
}

/**
 * Land (a project the queue serves: the branch joins the queue at the commit the card read, and its dry run runs first
 * when none of that commit passed, with Run Dry Run beside it) or Merge Branch (one it doesn't serve), once a dry run of
 * that exact commit passed. Until then Run Dry Run (or Run Dry Run Again) stands in Merge Branch's place, with why.
 */
export function SetupLandButton(props: { projectId: string; proposal: SetupProposal; onDone(): void; queue?: ProjectQueue }) {
  const p = () => props.proposal;
  const st = () => landState(p());
  // A row that reads the queue for its chip hands its read over: one read per row.
  const queue = props.queue ?? createProjectQueue(() => props.projectId);
  const whyId = createUniqueId();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const queued = () => standsInQueue(queue.info(p().branch));
  const label = () => {
    const a = st().action;
    if (busy()) return a === "land" ? "Landing…" : a === "merge" ? "Merging…" : "Starting…";
    return a === "land" ? "Land" : a === "merge" ? "Merge Branch" : st().again ? "Run Dry Run Again" : "Run Dry Run";
  };
  /** No dry run of the head passed yet: Land runs one first, and Run Dry Run sits beside it. */
  const headPassed = () => !!p().trial && p().trial!.commit === p().commit && p().trial!.state === "passed";
  const go = async (only?: "trial") => {
    if (busy() || (!only && !st().can)) return;
    const action = only ?? st().action;
    setBusy(true);
    setError(null);
    try {
      let done: string;
      if (action === "trial") {
        const root = queue.root();
        if (!root) throw new Error("The project's queue isn't read yet. Try again in a moment.");
        const no = refusal(await trySetupBranch(root, p().branch, p().commit));
        if (no) throw new Error(no);
        done = `Started a dry run of ${p().commit.slice(0, 7)}.`;
        noteSetupChanged(props.projectId);
      } else {
        if (!p().hash) throw new Error("The proposal has nothing valid to merge. Read its report.");
        const out = await mergeSetupProposal(props.projectId, p().hash!, p().commit);
        noteSetupChanged(props.projectId, out.setup);
        done = out.queued ? `Queued ${p().branch} to land on ${p().target}.` : `Merged the setup into ${p().target}.`;
      }
      toast(done);
      announce(done);
      props.onDone();
    } catch (err) {
      const m = errText(err);
      setError(m);
      announce(m);
      // A refusal can mean the branch moved ("…newer commit than the one shown: look again."): read it afresh.
      props.onDone();
    } finally {
      setBusy(false);
      requestListRefresh();
    }
  };
  return (
    <span class="playbook-review-act">
      <Show
        when={queued()}
        fallback={
          <button
            type="button"
            class={`button button-sm${st().action === "trial" || st().action === "wait" ? "" : " button-primary"}`}
            aria-label={st().action === "land" ? `Land ${p().branch}` : st().action === "merge" ? `Merge Branch ${p().branch}` : `${label()} of ${p().branch}`}
            aria-disabled={busy() || !st().can ? "true" : undefined}
            aria-describedby={st().why ? whyId : undefined}
            title={st().action === "land" ? `Queues ${p().branch}: checked on ${p().target} first, then ${p().target} moves to it.` : st().action === "trial" ? "Runs the branch's new or changed checks in the merge copy. Nothing is saved or merged." : undefined}
            onClick={() => void go()}
          >
            {label()}
          </button>
        }
      >
        {(q) => {
          const qr = () => queueRow({ status: "active", exists: true, readiness: undefined, branch: p().branch, queue: q(), ...(p().served ? { mergeServed: true as const } : {}) });
          return (
            <span class="cluster playbook-review-queue">
              <QueueChip row={qr()} />
              <Show when={qr().detail}>{(d) => <span class="text-caption text-mono">{d()}</span>}</Show>
            </span>
          );
        }}
      </Show>
      {/* A served project's Land runs the dry run first; Run Dry Run beside it runs it alone (§app.project-setup/proposal). */}
      <Show when={!queued() && st().action === "land" && st().can && !headPassed()}>
        <button type="button" class="button button-sm" aria-label={`Run Dry Run of ${p().branch}`} title="Runs the branch's new or changed checks in the merge copy. Nothing is saved or merged." aria-disabled={busy() ? "true" : undefined} onClick={() => void go("trial")}>
          {p().trial && p().trial!.commit === p().commit ? "Run Dry Run Again" : "Run Dry Run"}
        </button>
      </Show>
      <Show when={!queued() && st().why}>
        {(w) => (
          <span class="text-caption text-muted" id={whyId}>
            {w()}
          </span>
        )}
      </Show>
      <Show when={error()}>{(e) => <span class="field-error" role="status">{e()}</span>}</Show>
    </span>
  );
}

/**
 * The project page's banner while the Setup chat proposes a setup: what it proposes and on which branch, then the
 * proposal card's own button (Land, which runs the dry run first; or Run Dry Run with its reason until a dry run of the
 * head passed, then Merge Branch)
 * and Read Report. Read from the Setup read, never the runtime view.
 */
export function SetupProposalBanner(props: { projectId: string; poll: SetupPoll }) {
  const chat = () => props.poll.data()?.chat ?? null;
  return (
    <Show when={chat()?.proposal ? { chat: chat()!, proposal: chat()!.proposal! } : null}>
      {(x) => (
        <div class="project-archive-confirm setup-banner">
          <Banner
            tone="warn"
            icon="branch"
            title={`Project setup proposes the project's setup on ${x().proposal.branch}.`}
            body={x().proposal.off ? OFF_SETUP_LAND_LINE : landState(x().proposal).action === "trial" || landState(x().proposal).action === "wait" || !(x().proposal.trial?.commit === x().proposal.commit && x().proposal.trial?.state === "passed") ? `Read it before it reaches ${x().proposal.target}.` : x().proposal.served ? `Read it, then land it: it's checked on ${x().proposal.target} first.` : `Read it, then merge it into ${x().proposal.target}.`}
            action={
              <span class="playbook-banner-actions">
                <Show when={x().chat.path}>
                  {(path) => (
                    <a class="button button-sm" href={projectSessionHref(props.projectId, path())}>
                      Read Report
                    </a>
                  )}
                </Show>
                <SetupLandButton projectId={props.projectId} proposal={x().proposal} onDone={() => props.poll.refetch()} />
              </span>
            }
          />
        </div>
      )}
    </Show>
  );
}
