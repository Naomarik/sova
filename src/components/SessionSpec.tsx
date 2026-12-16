import { createEffect, createMemo, createSignal, createUniqueId, For, Match, on, onCleanup, Show, Switch, type JSX } from "solid-js";
import type { WorkerInfo } from "../../shared/protocol";
import type { SessionSpecDetail, SessionSpecView, SpecActivity, SpecDraft, SpecDraftStatus } from "../../shared/session-spec";
import { ApiError, getSessionSpec, getSessionSpecDetail } from "../lib/api";
import { stampTime } from "../lib/format";
import { latestOnly } from "../lib/latest-only";
import { hostOf } from "../lib/mesh";
import { specPromiseHref } from "../lib/projects-route";
import { activityLabel, draftStage, markedWording, outcomeLabel, rowLabel, specLayout } from "../lib/session-spec";
import { announce, copyText } from "../lib/ui-state";
import { Banner, CopyButton, Icon } from "./ui";
import { SpecReview } from "./SpecReview";
import "../session-spec.css";

function readSpec<T extends SessionSpecView | SessionSpecDetail>(fetch: (signal: AbortSignal) => Promise<T>) {
  const [value, setValue] = createSignal<T>();
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const loader = latestOnly<T>({
    load(signal) {
      setBusy(true);
      return fetch(signal);
    },
    apply(answer) {
      setValue(() => answer);
      setError("");
      setBusy(false);
    },
    fail(error) {
      // A server error or a failed fetch can quote a path. Never display the raw response.
      setError(error instanceof ApiError ? `The server refused the read (HTTP ${error.status}).` : "The server didn't answer.");
      setBusy(false);
    },
  });
  onCleanup(loader.abort);
  const failure = () => (
    <Show when={error()}>
      <Banner tone="error" title="Couldn't read the saved record." body={`${error()}${value() ? " Showing the last read." : ""}`}
        action={<button type="button" class="button" disabled={busy()} onClick={loader.trigger}>Try Again</button>} />
    </Show>
  );
  return { value, busy, error, failure, refresh: loader.trigger };
}

type SpecProps = { path: string; now: number; changed: number; rewound?: number; workers: WorkerInfo[] };

export function SessionSpec(props: SpecProps) {
  return <Show when={props.path} keyed>{path => <SpecSession {...props} path={path} />}</Show>;
}

function SpecSession(props: SpecProps) {
  const remote = hostOf(props.path) !== null;
  const query = readSpec<SessionSpecView>(signal => remote
    ? Promise.resolve({ read: "not-read", why: "This session's files are on another device." })
    : getSessionSpec(props.path, signal));
  // A poll can replace every worker object without changing the saved work. Only react to
  // movement, including a worker finishing independently of its parent, and explicit rewinds.
  const movement = createMemo(() => JSON.stringify([props.changed, props.rewound,
    props.workers.map(w => [w.id, w.status, w.lastActivity, w.endedAt])]));
  createEffect(on(movement, query.refresh));
  const answer = createMemo(() => {
    const view = query.value();
    return view?.read === "ok" ? view : undefined;
  });
  const why = () => {
    const view = query.value();
    return view?.read === "not-read" ? view.why : undefined;
  };
  return (
    <div class="session-panel-scroll spec-scroll" tabindex="0">
      <section id="session-spec" class="session-spec" aria-labelledby="sp-spec-label" aria-busy={query.busy()}
        data-spec-session-read={query.value()?.read} data-spec-session-state={query.error() ? "error" : query.value()?.read ?? "pending"}>
        <div class="spread">
          <h3 id="sp-spec-label">Spec, this session</h3>
          <Show when={!remote}>
            <button type="button" class="button button-ghost spec-refresh" aria-label="Refresh Spec Use" aria-disabled={query.busy()}
              onClick={() => !query.busy() && query.refresh()}>
              <Icon name="refresh" small /> {query.busy() ? "Reading…" : "Refresh"}
            </button>
          </Show>
        </div>
        {query.failure()}
        <Switch>
          <Match when={why()}>{reason => <Empty why={reason()} />}</Match>
          <Match when={answer()}>{view => <>
            <Show when={view().review?.state === "idle" && view().review?.canStart === false ? undefined : view().review}>{review => <>
              <SpecReview initial={review()} path={props.path} now={props.now} />
              <h4>Session activity</h4>
            </>}</Show>
            <RecordView view={view()} path={props.path} now={props.now} />
          </>}</Match>
          <Match when={query.busy()}>
            <div class="spec-stack" aria-hidden="true">
              <span class="skeleton skeleton-line" />
              <For each={[90, 74, 85, 66]}>{width => (
                <div class="card card-body spec-stack">
                  <span class="skeleton skeleton-title" />
                  <span class="skeleton skeleton-line" style={{ width: `${width}%` }} />
                  <span class="skeleton skeleton-line" style={{ width: "50%" }} />
                </div>
              )}</For>
            </div>
          </Match>
        </Switch>
      </section>
    </div>
  );
}

function Empty(props: { why?: string }) {
  return <div class="empty">
    <Icon name={props.why ? "info" : "file"} class="empty-mark" />
    <h4 class="empty-title">{props.why ? "Not read." : "No promises used yet."}</h4>
    <p class="empty-body">{props.why ?? "Promises this session or its workers read or change will show here."}</p>
  </div>;
}

function RecordView(props: { view: Extract<SessionSpecView, { read: "ok" }>; path: string; now: number }) {
  const layout = createMemo(() => specLayout(props.view.groups));
  const unverified = createMemo(() => (props.view.warnings ?? []).filter(w => w.kind === "mixed" || w.kind === "unconfirmed"));
  const failures = createMemo(() => (props.view.warnings ?? []).filter(w => w.kind === "lookup-failed" || w.kind === "edit-failed"));
  const actors = createMemo(() => {
    const workers = new Set(unverified().map(w => w.actor));
    const chat = workers.delete("Chat");
    const count = `${workers.size} worker${workers.size === 1 ? "" : "s"}`;
    return chat ? (workers.size ? `Chat and ${count}` : "Chat") : count;
  });
  // Key disclosures by opaque identities, never by index, title, branch label or bare promise id.
  const [expanded, setExpanded] = createSignal(new Map<string, boolean>());
  const open = (key: string, initial = false) => expanded().get(key) ?? initial;
  const setOpen = (key: string, value: boolean) => setExpanded(current => new Map(current).set(key, value));
  const toggles = new Map<string, HTMLButtonElement>();
  function jump(tree: string, key: string) {
    const group = layout().trees.get(tree)!.group;
    setOpen(`project:${group.projectKey}`, true);
    setOpen(`tree:${tree}`, true);
    if (layout().trees.get(tree)!.matches.includes(key)) setOpen(`search:${tree}`, true);
    setOpen(key, true);
    queueMicrotask(() => {
      const toggle = toggles.get(key);
      toggle?.focus({ preventScroll: true });
      toggle?.scrollIntoView({ block: "start" });
    });
  }
  function Group(p: { id: string; icon: "branch" | "folder" | "search" | "info"; label: string; caption?: string; initial?: boolean; children: JSX.Element }) {
    const id = createUniqueId();
    const shown = () => open(p.id, p.initial ?? true);
    return <>
      <button class="spec-group" type="button" aria-expanded={shown()} aria-controls={id} onClick={() => setOpen(p.id, !shown())}>
        <Icon name={p.icon} />
        <span class="spec-group-label">
          <span class="spec-group-name">{p.label}</span>
          <Show when={p.caption}><span class="text-caption text-muted">{p.caption}</span></Show>
        </span>
        <Icon name="chevron-right" class="spec-chevron" />
      </button>
      <div class="spec-stack" id={id} hidden={!shown()}><Show when={shown()}>{p.children}</Show></div>
    </>;
  }
  function Entry(p: { tree: string; rowKey: string }) {
    const key = p.rowKey;
    const row = () => layout().rows.get(key)!;
    const group = () => layout().trees.get(p.tree)!.group;
    const id = createUniqueId();
    const main = () => row().drafts.length > 0;
    let toggle!: HTMLButtonElement;
    onCleanup(() => { if (toggles.get(key) === toggle) toggles.delete(key); });
    return (
      <article class={main() ? "card spec-entry" : "spec-entry spec-read"} data-promise={row().id}>
        <div class="spec-top">
          <div class="spec-main">
            <button type="button" ref={el => { toggle = el; toggles.set(key, el); }} class="spec-toggle" aria-expanded={open(key)} aria-controls={id}
              aria-label={[row().title, row().id, rowLabel(row())].filter(Boolean).join(", ")}
              onClick={() => {
                setOpen(key, !open(key));
                if (open(key)) {
                  const pane = toggle.closest(".spec-scroll")!;
                  if (toggle.getBoundingClientRect().top > pane.getBoundingClientRect().bottom - 260) toggle.scrollIntoView({ block: "start" });
                }
              }}>
              <For each={row().drafts}>{d => <Stage draft={d} named={row().drafts.length > 1} />}</For>
              <span class="spec-name">{row().title || "Title unavailable"}</span>
            </button>
            <div class="spec-id">
              <Show when={!main()}><span class="chip"><i class="chip-dot" />{rowLabel(row())}</span></Show>
              <code>{row().id}</code>
              <CopyButton label={`Copy ${row().id}`} text={() => row().id} iconOnly onCopy={async text => {
                const ok = await copyText(text, "Copied ID");
                announce(ok ? "Copied ID" : "Couldn't copy ID");
                return ok;
              }} />
            </div>
          </div>
          <Icon name="chevron-right" class="spec-chevron" />
        </div>
        <For each={layout().others(group(), row().id)}>{other => {
          const tree = () => layout().trees.get(other.tree)!.group;
          return <button type="button" class="spec-other" aria-label={`Open ${row().id} in ${tree().worktree}`} onClick={() => jump(other.tree, other.row.key)}>
            <Icon name="branch" small /><span>Also in <code>{tree().worktree}</code> · {rowLabel(other.row)}</span><Icon name="arrow-right" small />
          </button>;
        }}</For>
        <div id={id} class="spec-detail" hidden={!open(key)}>
          <Show when={open(key)}>
            <Evidence path={props.path} rowKey={key} version={props.view} now={props.now} />
            <Show when={row().projectId}>{project => (
              <a class="button button-ghost" href={specPromiseHref(project(), row().id)}>Current Promise<Icon name="arrow-right" small /></a>
            )}</Show>
          </Show>
        </div>
      </article>
    );
  }
  function Tree(p: { tree: string }) {
    const data = () => layout().trees.get(p.tree)!;
    const list = (keys: string[]) => <div class="card"><For each={keys}>{key => <Entry tree={p.tree} rowKey={key} />}</For></div>;
    return <div class="spec-stack">
      <For each={data().work}>{key => <Entry tree={p.tree} rowKey={key} />}</For>
      <Show when={data().reads.length}>{list(data().reads)}</Show>
      <Show when={data().matches.length}>
        <section><Group id={`search:${p.tree}`} icon="search" initial={layout().onlyMatches} label={`Search matches ${data().matches.length}`}>{list(data().matches)}</Group></section>
      </Show>
    </div>;
  }
  return <div class="stack">
    <Show when={props.view.gaps.length}>
      <Banner tone="warn" title="Some activity is missing." body={<For each={props.view.gaps}>{gap => <p>{gap}</p>}</For>} />
    </Show>
    <Show when={failures().length}>
      <div class="text-caption" role="group" aria-label="Failed attempts">
        <For each={failures()}>{w => <p>
          {w.actor}: {w.count} {w.kind === "edit-failed" ? "draft edit" : "lookup"}{w.count === 1 ? "" : "s"} failed.
        </p>}</For>
      </div>
    </Show>
    <Show when={unverified().length}>
      <section>
        <Group id="unverified" icon="info" initial={false} label="Unverified lookups" caption={actors()}>
          <div class="text-caption">
            <p>These lookups don’t count as reads.</p>
            <For each={unverified()}>{w => <p>
              {w.actor}: {w.count} lookup{w.count === 1 ? "" : "s"} · {w.kind === "mixed"
                ? "Several commands shared a result."
                : "The saved result doesn’t show which passages arrived."}
            </p>}</For>
          </div>
        </Group>
      </section>
    </Show>
    <Show when={layout().rows.size} fallback={!props.view.gaps.length && !props.view.warnings?.length && <Empty />}>
      <p class="spec-summary" role="status">{layout().summary}</p>
      <Show when={layout().trees.size > 1} fallback={<Tree tree={Array.from(layout().trees.keys())[0]!} />}>
        <For each={Array.from(layout().projects.keys())}>{project => {
          const data = () => layout().projects.get(project)!;
          return <section data-project={data().name}>
            <Group icon="folder" label={data().name} id={`project:${project}`} caption={`${data().trees.length} worktree${data().trees.length === 1 ? "" : "s"} · ${data().count} ${data().count === 1 ? "entry" : "entries"}`}>
              <For each={data().trees}>{key => {
                const tree = () => layout().trees.get(key)!;
                return <section data-worktree={tree().group.worktree}>
                  <Group icon="branch" label={tree().group.worktree} id={`tree:${key}`} caption={`${tree().group.rows.length} promise${tree().group.rows.length === 1 ? "" : "s"}`}>
                    <Tree tree={key} />
                  </Group>
                </section>;
              }}</For>
            </Group>
          </section>;
        }}</For>
      </Show>
    </Show>
    <footer class="spec-foot text-caption text-muted"><Icon name="info" small />This session and its linked workers.</footer>
  </div>;
}

function Stage(props: { draft: SpecDraftStatus; named: boolean }) {
  const stage = createMemo(() => draftStage(props.draft));
  return <span class="spec-stage">
    <span class={`chip chip-solid chip-${stage().tone}`}><i class="chip-dot" />{stage().label}</span>
    <Show when={props.named}><code>{props.draft.draft ?? "Current promise"}</code></Show>
    <span class="spec-progress">
      <span class="spec-steps" aria-hidden="true" classList={{ landed: props.draft.landing === "landed" }}>
        <i classList={{ reached: !!props.draft.draft && props.draft.change !== "reverted" }} />
        <i classList={{ reached: props.draft.checked }} />
        <i classList={{ reached: props.draft.landing === "landed" }} />
      </span>
      {stage().short}
    </span>
  </span>;
}

function Evidence(props: { path: string; rowKey: string; version: SessionSpecView; now: number }) {
  const query = readSpec(signal => getSessionSpecDetail(props.path, props.rowKey, signal));
  createEffect(on(() => props.version, query.refresh));
  return <div aria-busy={query.busy()}>
    {query.failure()}
    <Show when={query.busy() && !query.value()}><p role="status">Reading history…</p></Show>
    <Show when={query.value()}>{detail => {
      const data = () => {
        const result = detail();
        return result.read === "ok" ? result : null;
      };
      const why = () => {
        const result = detail();
        return result.read === "not-read" ? result.why : "";
      };
      return <Show when={data()} fallback={<p>Not read. {why()}</p>}>
        <h4>Stages</h4>
        <ol class="spec-history">
          <For each={data()?.events} fallback={<li>History unavailable.</li>}>{event => <EventLine event={event} now={props.now} />}</For>
        </ol>
        <For each={data()?.drafts}>{draft => <Draft draft={draft} />}</For>
      </Show>;
    }}</Show>
  </div>;
}

function EventLine(props: { event: SpecActivity; now: number }) {
  const event = props.event;
  const confirmed = ["read", "change", "review", "intent"].includes(event.kind);
  return <li data-event={event.kind}>
    <span class="spec-marker" classList={{ confirmed }} aria-hidden="true">{confirmed && <Icon name="check" small />}</span>
    <div>
      <div class="spec-event-title">{activityLabel(event)}
        <Show when={event.at} fallback={<span class="text-caption text-muted">Time not recorded</span>}>
          {at => <time datetime={at()} title={at()}>{stampTime(at(), props.now)}</time>}
        </Show>
      </div>
      <p class="text-caption">{event.actor}{event.draft && <> · <code>{event.draft}</code></>}</p>
      <Show when={event.reason}><p class="spec-prose">{event.reason}</p></Show>
      <Show when={event.wording} fallback={(event.kind === "read" || event.kind === "partial") && <p>Wording unavailable.</p>}>
        <p class="spec-prose">{event.wording}</p>
      </Show>
    </div>
  </li>;
}

function Draft(props: { draft: SpecDraft }) {
  const draft = props.draft;
  const stage = draftStage(draft);
  const [mode, setMode] = createSignal("Changes");
  const words = markedWording(draft.before, draft.after);
  return <section class="spec-draft stack-2" data-draft={draft.draft ?? ""}>
    <h4>{draft.draft ? <>Draft · <code>{draft.draft}</code></> : "Current promise"}</h4>
    <p>{stage.label} · {draft.draft && <>{stage.state} · </>}{stage.review} · {stage.landing}</p>
    <Show when={draft.outcome}>{outcome => <p>{outcomeLabel[outcome()]}</p>}</Show>
    <Show when={draft.reason}><p class="spec-prose"><strong>Why</strong> · {draft.reason}</p></Show>
    <Show when={draft.draft && draft.change !== "reverted"}>
      <div class="spread spec-word-head">
        <h4>Wording</h4>
        <div class="spec-views" role="group" aria-label="Wording view">
          <For each={["Changes", "Before", "After"]}>{view => (
            <button type="button" class="button button-ghost" aria-pressed={mode() === view} onClick={() => setMode(view)}>{view}</button>
          )}</For>
        </div>
      </div>
      <div class="spec-diff">
        <For each={(["Before", "After"] as const)}>{side => {
          const old = side === "Before";
          const absent = old ? draft.change === "added" : draft.change === "removed";
          const changed = () => mode() === "Changes" && words[side].some(part => part.mark);
          return <Show when={mode() === "Changes" || mode() === side}>
            <div data-side={side}>
              <h5>{side} · {old ? "when this draft began" : "this version"}</h5>
              <div class="spec-words">
                <Show when={changed()}><span aria-hidden="true">{old ? "−" : "+"}</span></Show>
                <p class="spec-prose"><For each={words[side]} fallback={absent ? (old ? "New promise. No earlier wording." : "Promise removed.") : "Wording unavailable."}>
                  {part => <Show when={changed() && part.mark} fallback={part.text}>{old ? <del>{part.text}</del> : <ins>{part.text}</ins>}</Show>}
                </For></p>
              </div>
            </div>
          </Show>;
        }}</For>
      </div>
    </Show>
  </section>;
}
