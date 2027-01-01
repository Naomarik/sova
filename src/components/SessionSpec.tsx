import { createEffect, createMemo, createSignal, createUniqueId, For, Index, Match, on, onCleanup, Show, Switch, type JSX } from "solid-js";
import type { SessionWorktreeInfo, WorkerInfo } from "../../shared/protocol";
import type { SessionSpecDetail, SessionSpecRow, SessionSpecView, SpecDraft, SpecDraftStatus, SpecJump, SpecNeed, SpecWork } from "../../shared/session-spec";
import { composerOf } from "../commands/composers";
import { getSessionSpec, getSessionSpecDetail } from "../lib/api";
import { endReviewChanged } from "../lib/end-review-change";
import { stampTime } from "../lib/format";
import { jumpToEnd, jumpToTarget } from "../lib/jump";
import { mergeChanged } from "../lib/merge-queue-change";
import { hostOf } from "../lib/mesh";
import { specPromiseHref } from "../lib/projects-route";
import { sessionFeedOpen } from "../lib/session-feed";
import {
  blockSentence, branchName, byLine, changeChip, count, draftFacts, draftState, type FilterKey, firstMoved, history, type HistoryLine, leadDraft, needLine, needPlace, needsAnswer, needReporter, needTitle, openWords,
  pageRows, placeOf, readLabel, rowName, rowTitle, rowWords, SPEC_ROWS, specPage, workChip, workersOf,
} from "../lib/session-spec";
import { type Block, headingTitle, prose, proseChanges, titleText, withoutHeading } from "../lib/spec-prose";
import { type EarlierView, earlierViews, landingOf, liveLine, newerWork, notAnswered, needBranch, optionalBlocks, resultsOf, resultWords, rowFacts, type WorkContext, workView } from "../lib/spec-work";
import { announce, copyText, toast } from "../lib/ui-state";
import { isDrawer } from "./SessionTimeline";
import { Comparison, Prose, readSpec, type SpecTab, Title } from "./SessionSpecParts";
import { SignOffs } from "./SessionSpecReview";
import { Earlier, Left, Live, Optional, RowReports, Sections, sectionId, Steps } from "./SessionSpecWork";
import { Chip, CopyButton, Icon } from "./ui";
import "../session-spec.css";

type SpecProps = {
  path: string; now: number; changed: number; rewound?: number; workers: WorkerInfo[];
  /** The chat's own turn is running. */
  busy: boolean;
  /** The chat's own worktree rows, for a block's chip and its landing. */
  worktrees: readonly SessionWorktreeInfo[];
  /** Closes the pane: a jump from the drawer band would otherwise land behind it. */
  onClose(): void;
};

export function SessionSpec(props: SpecProps) {
  return <Show when={props.path} keyed>{path => <SpecSession {...props} path={path} />}</Show>;
}

function SpecSession(props: SpecProps) {
  const remote = hostOf(props.path) !== null;
  let pane!: HTMLDivElement;
  /** A refresh can move a row to another place in the order. The one holding the focus keeps it, where it was on screen;
      a control the refresh took away hands it to the page. */
  const keepPlace = (update: () => void) => {
    const held = document.activeElement;
    const within = held instanceof HTMLElement && held !== pane && pane.contains(held);
    const top = within ? held.getBoundingClientRect().top : 0;
    update();
    if (!within) return;
    if (!held.isConnected) return pane.focus({ preventScroll: true });
    if (document.activeElement !== held) held.focus({ preventScroll: true });
    pane.scrollTop += held.getBoundingClientRect().top - top;
  };
  const query = readSpec<SessionSpecView>(signal => remote
    ? Promise.resolve({ read: "not-read", why: "This session's files are on another device." })
    : getSessionSpec(props.path, signal), keepPlace);
  // A poll can replace every worker object without changing the saved work. Only react to movement: the chat's, a worker
  // finishing independently of its parent, an explicit rewind, and the merge queue's (a landing writes nothing to the
  // chat; the queue files it before it says so), a done mark, a worktree going away, End review switched in this window.
  const movement = createMemo(() => JSON.stringify([props.changed, props.rewound, mergeChanged(), endReviewChanged(),
    props.workers.map(w => [w.id, w.status, w.lastActivity, w.endedAt]),
    props.worktrees.map(t => [t.path, t.exists, t.status, t.readiness?.mark?.commit])]));
  createEffect(on(movement, query.refresh));
  // Whatever the queue said while the session feed was down is only on disk.
  createEffect(on(sessionFeedOpen, open => open && query.refresh(), { defer: true }));
  /** Pressed Refresh: only that, and the first read, says Reading. A read nobody asked for changes nothing on screen. */
  const [asked, setAsked] = createSignal(true);
  createEffect(() => { if (!query.busy()) setAsked(false); });
  const answer = createMemo(() => {
    const view = query.value();
    return view?.read === "ok" ? view : undefined;
  });
  const why = () => {
    const view = query.value();
    return view?.read === "not-read" ? view.why : undefined;
  };
  return (
    <div class="session-panel-scroll spec-scroll" tabindex="0" ref={pane}>
      <section id="session-spec" class="session-spec" aria-labelledby="sp-spec-label" aria-busy={query.busy()}
        data-spec-session-read={query.value()?.read} data-spec-session-state={query.error() ? "error" : query.value()?.read ?? "pending"}>
        <div class="spread">
          <h3 id="sp-spec-label">Spec, this session</h3>
          <Show when={!remote}>
            <button type="button" class="button button-ghost spec-refresh" aria-label="Refresh Spec Use" aria-disabled={asked() && query.busy()}
              onClick={() => { if (asked() && query.busy()) return; setAsked(true); query.refresh(); }}>
              <Icon name="refresh" small /> {asked() && query.busy() ? "Reading…" : "Refresh"}
            </button>
          </Show>
        </div>
        {query.failure()}
        <Switch>
          <Match when={why()}>{reason => <Empty icon="info" title="Not read." body={reason()} />}</Match>
          <Match when={answer()}>{view => <RecordView view={view()} path={props.path} now={props.now} busy={props.busy} workers={props.workers} worktrees={props.worktrees} onClose={props.onClose} onReread={query.refresh} />}</Match>
          <Match when={query.busy()}>
            <div class="stack" aria-hidden="true">
              <For each={[90, 74]}>{width => (
                <div class="card card-body stack-2">
                  <span class="skeleton skeleton-line" style={{ width: "40%" }} />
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

function Empty(props: { icon: "info" | "mode-spec"; title: string; body: string }) {
  return <div class="empty">
    <Icon name={props.icon} class="empty-mark" />
    <h4 class="empty-title">{props.title}</h4>
    <p class="empty-body">{props.body}</p>
  </div>;
}

const USED = "Promises this session or its workers read or change will show here.";
/** Nothing recorded, by whether spec is on. A chat whose record doesn't say claims neither. */
const NOTHING = {
  on: ["Spec is on. No promises used yet.", USED],
  off: ["Spec is off in this chat.", "Turn it on in the mode menu to have promises written and checked. Promises the chat reads are still listed here."],
  unknown: ["No promises used yet.", USED],
} as const;

type View = Extract<SessionSpecView, { read: "ok" }>;
function RecordView(props: { view: View } & Pick<SpecProps, "path" | "now" | "busy" | "workers" | "worktrees" | "onClose"> & { onReread(): void }) {
  const page = createMemo(() => specPage(props.view.groups));
  const unverified = createMemo(() => (props.view.warnings ?? []).filter(w => w.kind === "mixed" || w.kind === "unconfirmed"));
  const failures = createMemo(() => (props.view.warnings ?? []).filter(w => w.kind === "lookup-failed" || w.kind === "edit-failed"));
  const actors = createMemo(() => {
    const workers = new Set(unverified().map(w => w.actor));
    const chat = workers.delete("Chat");
    return chat ? (workers.size ? `Chat and ${count(workers.size, "worker")}` : "Chat") : count(workers.size, "worker");
  });
  // What the reader opened, chose and paged to, by the wire's opaque keys: a refresh keeps it all.
  const [expanded, setExpanded] = createSignal(new Map<string, boolean>());
  const open = (key: string, initial = false) => expanded().get(key) ?? initial;
  const setOpen = (key: string, value: boolean) => setExpanded(current => new Map(current).set(key, value));
  const [chosen, setChosen] = createSignal(new Map<string, FilterKey>());
  const [limits, setLimits] = createSignal(new Map<string, number>());
  const [views, setViews] = createSignal(new Map<string, WordView>());
  // By the list the rows stand in: a block's own, or one piece of work's.
  const listed = (list: string) => pageRows(page().lists.get(list)?.rows ?? [], chosen().get(list) ?? "all", limits().get(list) ?? SPEC_ROWS);
  const choose = (list: string, filter: FilterKey) => setChosen(current => new Map(current).set(list, filter));
  const showTo = (list: string, rows: number) => setLimits(current => new Map(current).set(list, rows));
  /** Reading in a list keeps its section open, whichever one opens by itself later. */
  const keepOpen = (list: string | undefined) => { if (list) setOpen(sectionId(list, "promises"), true); };

  const toggles = new Map<string, HTMLButtonElement>();
  const focusRow = (key: string) => queueMicrotask(() => {
    const toggle = toggles.get(key);
    toggle?.focus({ preventScroll: true });
    toggle?.scrollIntoView({ block: "start" });
  });
  /** Opens whatever holds the row (its fold, a filter that hides it, a later page), then the row. */
  function goTo(key: string) {
    const target = page().rows.get(key);
    if (!target) return;
    const list = target.list;
    const at = list ? page().lists.get(list)?.rows.findIndex(r => r.key === key) ?? -1 : -1;
    if (list && at >= 0) {
      setOpen(`block:${target.group.key}`, true);
      keepOpen(list);
      if (!listed(list).shown.some(r => r.key === key)) {
        choose(list, "all");
        showTo(list, Math.max(limits().get(list) ?? SPEC_ROWS, Math.ceil((at + 1) / SPEC_ROWS) * SPEC_ROWS));
      }
    } else {
      setOpen("reads", true);
      if (page().matches.includes(key)) setOpen("matches", true);
    }
    setOpen(key, true);
    focusRow(key);
  }
  const show = (jump: SpecJump) => {
    const missing = () => toast("That message isn't in the transcript on screen.");
    // A jump that waits for older rows still closes the drawer: the thread is where it lands.
    if (jumpToTarget(jump, props.path, missing) === "missing") return;
    if (isDrawer()) props.onClose();
  };
  /** Nothing in the chat was recorded as the place to answer: its end, with the cursor in the message box. */
  const answerInChat = () => {
    const { path } = props;
    if (isDrawer()) props.onClose();
    jumpToEnd(path);
    // Closing the drawer hands the focus back to what opened it first.
    queueMicrotask(() => composerOf(path)?.take());
  };
  const tab: SpecTab = { path: props.path, now: () => props.now, version: () => props.view, workers: () => props.workers, open, setOpen, show, reread: () => props.onReread() };

  const context = (group: View["groups"][number]): WorkContext =>
    ({ group, endReview: props.view.endReview, landing: landingOf(group, props.worktrees), newer: newerWork(group, props.worktrees) });
  const optional = createMemo(() => optionalBlocks(props.view, page()));
  /** A promise's title by its id, as this chat's rows have it. */
  const titles = createMemo(() => new Map([...page().rows.values()].flatMap(({ row }) => (row.title ? [[row.id, row.title] as const] : []))));
  const titleOf = (id: string) => titles().get(id);
  const several = () => page().blocks.size > 1;
  const branchOf = (at: { group?: string; work?: string }) => (several() ? needBranch(at, page()) : undefined);
  /** Said once, and only where some work has an agreed list. */
  const live = createMemo(() => [...page().blocks.values()].some(b => b.listed.length) ? liveLine(props.busy, props.workers.filter(w => w.working).length) : "");

  /** A folded part of the page, its head the button. */
  function Fold(p: { id: string; initial: boolean; head: JSX.Element; caption?: string; children: JSX.Element }) {
    const id = createUniqueId();
    const shown = () => open(p.id, p.initial);
    return <>
      <button class="spec-fold" type="button" aria-expanded={shown()} aria-controls={id} onClick={() => setOpen(p.id, !shown())}>
        <Icon name="chevron-right" small class="spec-chevron" />
        <span class="spec-fold-name">{p.head}</span>
        <Show when={p.caption}><span class="text-caption text-muted">{p.caption}</span></Show>
      </button>
      <div id={id} class="spec-fold-body" hidden={!shown()}><Show when={shown()}>{p.children}</Show></div>
    </>;
  }

  function Need(p: { need: SpecNeed; first: boolean }) {
    const verb = () => (needsAnswer(p.need) ? "Answer in Chat" : "Show in Chat");
    const line = () => needLine(p.need);
    return <li class="spec-need" data-need={p.need.kind} data-promise-id={p.need.id}>
      <div class="spec-need-main">
        <Show when={branchOf(p.need)}>{branch => <p class="text-mono spec-need-branch">{branch()}</p>}</Show>
        <h5 class="spec-need-title"><Title text={needTitle(p.need)} /></h5>
        <p class="text-caption spec-need-line">{line()}<Show when={needPlace(p.need)}>{place => <> · <span class="text-mono spec-need-place">{place()}</span></>}</Show></p>
        <Show when={needReporter(p.need)}>{who => <p class="text-caption">Reported by {who()}</p>}</Show>
      </div>
      <Show when={p.need.jump || needsAnswer(p.need)}>
        <button type="button" class={`button button-sm${p.first ? " button-primary" : ""}`} aria-label={`${verb()}: ${titleText(needTitle(p.need))}`}
          onClick={() => (needsAnswer(p.need) ? answerInChat() : p.need.jump && show(p.need.jump))}>
          {verb()}<Icon name="arrow-right" small />
        </button>
      </Show>
    </li>;
  }

  function Row(p: { rowKey: string; where?: boolean }) {
    const key = p.rowKey;
    // The answer a row is drawn from can go before the row does: it keeps its last facts for that moment.
    const mine = createMemo<ReturnType<ReturnType<typeof page>["rows"]["get"]>>(before => page().rows.get(key) ?? before);
    const row = (): SessionSpecRow => mine()!.row;
    const lead = createMemo(() => leadDraft(row()));
    const works = () => mine()!.group.works ?? [];
    const facts = createMemo(() => rowFacts(row(), titleOf));
    const second = createMemo(() => openWords(lead()?.open));
    const state = createMemo(() => (lead() ? draftState(lead()!) : undefined));
    const id = createUniqueId();
    let toggle!: HTMLButtonElement;
    onCleanup(() => { if (toggles.get(key) === toggle) toggles.delete(key); });
    return (
      <article class="spec-row" classList={{ "spec-read": !lead() }} data-promise={row().id} data-state={state()?.key ?? row().read} data-change={lead() && changeChip(lead()!)?.key}>
        <div class="spec-top">
          <div class="spec-main">
            <div class="spec-first">
              <button type="button" ref={el => { toggle = el; toggles.set(key, el); }} class="spec-toggle" aria-expanded={open(key)} aria-controls={id}
                aria-label={rowName(row(), facts().map(f => f.text))} onClick={() => { keepOpen(mine()!.list); setOpen(key, !open(key)); }}><Title text={rowTitle(row())} /></button>
              <Show when={state()} fallback={<span class="spec-state" data-tone="muted">{row().read && readLabel[row().read!]}</span>}>{s => (
                <Show when={s().label || second() || s().note}>
                  <span class="spec-states">
                    <Show when={s().label}><span class="spec-state" data-tone={s().tone}><i class="chip-dot" />{s().label}</span></Show>
                    <Show when={second()}>{o => <span class="spec-state spec-open-fact" data-fact="open" data-tone={o().asks ? "warn" : "open"}><i class="chip-dot" />{o().label}</span>}</Show>
                  </span>
                </Show>
              )}</Show>
            </div>
            <div class="spec-id">
              <Show when={lead()}>{d => <ChangeMark draft={d()} />}</Show>
              <code>{row().id}</code>
              <CopyButton label={`Copy ${row().id}`} text={() => row().id} iconOnly onCopy={async text => {
                const ok = await copyText(text, "Copied ID");
                announce(ok ? "Copied ID" : "Couldn't copy ID");
                return ok;
              }} />
            </div>
            <Show when={state()?.note || workersOf(row()).length || p.where || facts().length}>
              <p class="spec-facts text-caption">
                <Show when={state()?.note}>{note => <span data-note>{note()}</span>}</Show>
                <Show when={workersOf(row()).length}><span>{byLine(workersOf(row()))}</span></Show>
                <Show when={p.where}><span class="text-mono">{branchName(mine()!.group)}</span></Show>
                <For each={facts()}>{f => <span data-fact={f.key}>{f.text}</span>}</For>
              </p>
            </Show>
          </div>
          <Icon name="chevron-right" small class="spec-chevron" />
        </div>
        <For each={page().elsewhere(key)}>{other => (
          <button type="button" class="spec-other" onClick={() => goTo(other.row.key)}>
            <span>Also in <code>{branchName(other.group)}</code> · {rowWords(other.row)}</span><Icon name="arrow-right" small />
          </button>
        )}</For>
        <div id={id} class="spec-detail" hidden={!open(key)}>
          <Show when={open(key)}>
            <Evidence path={props.path} row={row()} version={props.view} now={props.now} tab={tab} titleOf={titleOf}
              work={draft => works().find(w => w.draft === draft && w.agreed.state !== "none")}
              view={draft => views().get(`${key}:${draft}`)} onView={(draft, view) => setViews(current => new Map(current).set(`${key}:${draft}`, view))} />
            <Show when={row().projectId}>{project => (
              <a class="button button-sm button-ghost spec-link" href={specPromiseHref(project(), row().id)}>Current Promise<Icon name="arrow-right" small /></a>
            )}</Show>
          </Show>
        </div>
      </article>
    );
  }

  /** One list of promises: its filters, its rows, and the next of them. */
  function Rows(p: { list: string }) {
    const list = createMemo(() => listed(p.list));
    const keys = createMemo(() => list().shown.map(r => r.key));
    const filters = createMemo(() => list().filters.map(f => f.key), [], { equals: (a, b) => a.join() === b.join() });
    // The chosen filter's last row went: All is what shows, and it stays chosen.
    createEffect(() => {
      if ((chosen().get(p.list) ?? "all") === list().filter) return;
      choose(p.list, "all");
      announce("Showing all promises.");
    });
    const more = () => {
      const from = list().shown.length;
      keepOpen(p.list);
      showTo(p.list, from + SPEC_ROWS);
      const next = list().shown[from];
      if (next) queueMicrotask(() => toggles.get(next.key)?.focus());
    };
    return <>
      <Show when={filters().length}>
        <div class="spec-filters" role="group" aria-label="Filter promises">
          <For each={filters()}>{key => {
            const f = () => list().filters.find(x => x.key === key);
            return <button type="button" class="spec-filter" data-filter={key} aria-pressed={list().filter === key} onClick={() => { keepOpen(p.list); choose(p.list, key); }}>
              <Show when={list().filter === key}><Icon name="check" small /></Show>{f()?.label}<span class="text-num">{f()?.count}</span>
            </button>;
          }}</For>
        </div>
      </Show>
      <For each={keys()}>{key => <Row rowKey={key} />}</For>
      <Show when={list().next > 0}>
        <div class="spec-more"><button type="button" class="button" onClick={more}>Show {list().next} More</button></div>
      </Show>
    </>;
  }

  type Block = NonNullable<ReturnType<ReturnType<typeof page>["blocks"]["get"]>>;
  const viewOf = (b: Block, piece: Block["listed"][number]) => workView(piece.work, piece.rows, context(b.group));
  /** One draft's work with an agreed list, under the block's head: its steps, what was left open, its sections. */
  function Piece(p: { block: Block; list: string; named: boolean }) {
    const piece = createMemo<Block["listed"][number]>(before => p.block.listed.find(x => x.list === p.list) ?? before!);
    const view = createMemo(() => viewOf(p.block, piece()));
    const earlier = createMemo(() => earlierViews(piece().work, p.block.group));
    const before = createMemo(() => earlier().map(e => e.work.key), [], { equals: (a, b) => a.join() === b.join() });
    return <div class="spec-piece" data-draft-work={piece().work.draft} data-source={piece().work.source}>
      <Show when={p.named}>
        <p class="spec-piece-name"><code>{piece().work.draft}</code></p>
        <p class="spec-say">{view().sentence}</p>
      </Show>
      <For each={before()}>{key => {
        const one = createMemo<EarlierView>(last => earlier().find(e => e.work.key === key) ?? last!);
        return <Earlier id={`earlier:${p.list}:${key}`} view={one()} tab={tab} titleOf={titleOf} />;
      }}</For>
      <Show when={!piece().work.lost}><Steps id={`steps:${p.list}`} view={view()} tab={tab} /></Show>
      <Show when={view().left}>{left => <Left left={left()} tab={tab} />}</Show>
      <Show when={view().reviewOff}><p class="spec-review-off text-caption">End review is off in Settings, so no review is needed.</p></Show>
      <Show when={!view().sections.some(x => x.key === "check") && view().note}>{line => <p class="spec-review-off text-caption" data-mark-note>{line()}</p>}</Show>
      <Sections tab={tab} work={piece().work} view={view()} list={p.list} rows={piece().rows} titleOf={titleOf} promises={() => <Rows list={p.list} />} />
    </div>;
  }
  /** A card of differences whose list was never saved: its differences, and nothing said of the list. */
  function Unlisted(p: { block: Block; work: string }) {
    const work = createMemo<SpecWork>(before => p.block.unlisted.find(w => w.key === p.work) ?? before!);
    const view = createMemo(() => {
      const whole = workView(work(), p.block.rest, context(p.block.group));
      return { ...whole, sections: whole.sections.filter(s => s.key === "differences") };
    });
    return <div class="spec-piece" data-draft-work={work().draft}>
      <Show when={notAnswered(work())}>{left => <Left left={left()} tab={tab} />}</Show>
      <Sections tab={tab} work={work()} view={view()} list={`${p.block.group.key}:${p.work}`} rows={p.block.rest} titleOf={titleOf} promises={() => null} />
    </div>;
  }

  function Work(p: { block: string }) {
    const block = createMemo<ReturnType<ReturnType<typeof page>["blocks"]["get"]>>(before => page().blocks.get(p.block) ?? before);
    const chip = createMemo(() => workChip(block()!.group, props.worktrees));
    const id = createUniqueId();
    const folds = several;
    const shown = () => !folds() || open(`block:${p.block}`, true);
    const pieces = createMemo(() => block()!.listed.map(x => x.list), [], { equals: (a, b) => a.join() === b.join() });
    const loose = createMemo(() => block()!.unlisted.map(w => w.key), [], { equals: (a, b) => a.join() === b.join() });
    // One list speaks for the block; several speak for themselves, under the block's counts.
    const say = () => (block()!.listed.length === 1 ? viewOf(block()!, block()!.listed[0]!).sentence : blockSentence(block()!.rows, block()!.group.works, block()!.group.landingUnread));
    const Head = () => <>
      <Icon name={placeOf(block()!.group).icon} small />
      <span class="spec-branch">{branchName(block()!.group)}</span>
      <Show when={chip()}>{c => <span class="spec-chip" data-work={c().key}><Chip tone={c().tone === "neutral" ? undefined : c().tone as "info"} live={c().live}>{c().label}</Chip></span>}</Show>
    </>;
    return <section class="card spec-work" data-worktree={block()!.group.worktree} data-branch={block()!.group.branch} data-listed={pieces().length ? "" : undefined} aria-labelledby={`${id}-name`}>
      <h4 class="spec-work-head" id={`${id}-name`}>
        <Show when={folds()} fallback={<span class="spec-work-name"><Head /></span>}>
          <button type="button" class="spec-work-name" aria-expanded={shown()} aria-controls={id} onClick={() => setOpen(`block:${p.block}`, !shown())}>
            <Icon name="chevron-right" small class="spec-chevron" /><Head />
          </button>
        </Show>
      </h4>
      <p class="spec-say">{say()}</p>
      <Show when={!several() && live()}>{text => <Live text={text()} />}</Show>
      <div id={id} class="spec-rows" hidden={!shown()}>
        <Show when={shown()}>
          <For each={pieces()}>{list => <Piece block={block()!} list={list} named={pieces().length > 1} />}</For>
          <For each={loose()}>{work => <Unlisted block={block()!} work={work} />}</For>
          <Rows list={p.block} />
        </Show>
      </div>
    </section>;
  }

  const many = () => props.view.groups.length > 1;
  const Matches = () => <Fold id="matches" initial={page().rows.size === page().matches.length} head={`Search matches ${page().matches.length}`}>
    <For each={page().matches}>{key => <Row rowKey={key} where={many()} />}</For>
  </Fold>;
  return <div class="stack">
    <Show when={props.view.needs.length}>
      <section class="spec-needs" aria-labelledby="sp-spec-needs">
        <h4 class="spec-eyebrow" id="sp-spec-needs"><i class="chip-dot" />Needs you</h4>
        <ul><Index each={props.view.needs}>{(need, i) => <Need need={need()} first={i === 0} />}</Index></ul>
      </section>
    </Show>
    <Index each={optional()}>{block => <Optional block={block()} branch={branchOf(block())} tab={tab} />}</Index>
    <Show when={several() && live()}>{text => <Live text={text()} />}</Show>
    <Show when={props.view.spec === "off" && (page().rows.size || page().blocks.size)}><p class="spec-off">Spec is off in this chat. What it read or changed earlier is below.</p></Show>
    <For each={page().projects.map(p => p.key)}>{key => {
      const project = () => page().projects.find(p => p.key === key);
      return <section class="stack" data-project={project()?.name}>
        <Show when={page().projects.length > 1}>
          <h4 class="spec-project"><Icon name="folder" small /><span>{project()?.name}</span><span class="text-caption text-muted">{count(project()?.blocks.length ?? 0, "branch", "branches")}</span></h4>
        </Show>
        <For each={project()?.blocks}>{block => <Work block={block} />}</For>
      </section>;
    }}</For>
    <Show when={page().reads.length} fallback={<Show when={page().matches.length}><section class="card" data-reads><Matches /></section></Show>}>
      <section class="card" data-reads>
        <Fold id="reads" initial={![...page().blocks.values()].some(b => b.rows.length)} head="Read, not changed" caption={count(page().reads.length, "promise")}>
          <For each={page().reads}>{key => <Row rowKey={key} where={many()} />}</For>
          <Show when={page().matches.length}><Matches /></Show>
        </Fold>
      </section>
    </Show>
    {/* Off is a fact whatever else is missing. "Nothing used yet" isn't, once something couldn't be read. */}
    <Show when={!page().rows.size && !page().blocks.size && (props.view.spec === "off" || (!props.view.gaps.length && !props.view.warnings?.length))}>
      <Empty icon="mode-spec" title={NOTHING[props.view.spec][0]} body={NOTHING[props.view.spec][1]} />
    </Show>
    <Show when={props.view.gaps.length}>
      <div class="banner spec-gaps" role="status">
        <Icon name="alert-triangle" class="banner-icon" />
        <div class="banner-main">
          <p class="banner-title">Some activity is missing.</p>
          <div class="banner-body"><For each={props.view.gaps}>{gap => <p>{gap}</p>}</For></div>
        </div>
      </div>
    </Show>
    <Show when={failures().length}>
      <div class="spec-notes text-caption" role="group" aria-label="Failed attempts">
        <For each={failures()}>{w => <p>{w.actor}: {count(w.count, w.kind === "edit-failed" ? "draft edit" : "lookup")} failed.</p>}</For>
      </div>
    </Show>
    <Show when={unverified().length}>
      <section class="card" data-unverified>
        <Fold id="unverified" initial={false} head="Unverified lookups" caption={actors()}>
          <div class="spec-notes text-caption spec-fold-text">
            <p>These lookups don't count as reads.</p>
            <For each={unverified()}>{w => <p>
              {w.actor}: {count(w.count, "lookup")} · {w.kind === "mixed" ? "Several commands shared a result." : "The saved result doesn't show which passages arrived."}
            </p>}</For>
          </div>
        </Fold>
      </section>
    </Show>
    <footer class="spec-foot text-caption text-muted"><Icon name="info" small />This session and its linked workers.</footer>
  </div>;
}

function ChangeMark(props: { draft: SpecDraftStatus }) {
  return <Show when={changeChip(props.draft)}>{c => (
    <span class={`chip${c().tone ? ` chip-solid chip-${c().tone}` : ""}`} data-kind={c().key}><i class="chip-dot" />{c().label}</span>
  )}</Show>;
}

type WordView = "changes" | "before" | "after" | "first";
const VIEWS: Record<WordView, string> = { changes: "Changes", before: "Before", after: "After", first: "" };
/** With an agreed list: what changed since the draft began is one of three. */
const LISTED: Record<WordView, string> = { first: "Since First Written", changes: "Since the Draft Began", after: "As It Is Now", before: "" };
type Views = { view(draft: string): WordView | undefined; onView(draft: string, view: WordView): void };

function Evidence(props: { path: string; row: SessionSpecRow; version: SessionSpecView; now: number; tab: SpecTab; titleOf(id: string): string | undefined; work(draft: string): SpecWork | undefined } & Views) {
  const query = readSpec(signal => getSessionSpecDetail(props.path, props.row.key, signal));
  createEffect(on(() => props.version, query.refresh));
  const detail = createMemo(() => {
    const value = query.value();
    return value?.read === "ok" ? value : undefined;
  });
  const why = () => {
    const value = query.value();
    return value?.read === "not-read" ? value.why : "";
  };
  // By name, not by object: a reread keeps each draft's part of the page, and the focus in it.
  const names = createMemo(() => detail()?.drafts.map(d => d.draft ?? "") ?? [], [], { equals: (a, b) => a.join("\n") === b.join("\n") });
  const lines = createMemo(() => (detail() ? history(detail()!, props.row) : []));
  return <div class="stack" aria-busy={query.busy()}>
    {query.failure()}
    <Show when={query.busy() && !query.value()}><p role="status">Reading history…</p></Show>
    <Show when={why()}><p>Not read. {why()}</p></Show>
    <Show when={detail()}>
      <For each={names()}>{name => {
        const draft = createMemo<SpecDraft | undefined>(before => detail()?.drafts.find(d => (d.draft ?? "") === name) ?? before);
        return <Draft draft={draft()!} named={names().length > 1} row={props.row} view={props.view(name)} onView={view => props.onView(name, view)} listed={!!props.work(name)} tab={props.tab} titleOf={props.titleOf}
          reports={<Show when={props.work(name)}>{work => <RowReports tab={props.tab} id={props.row.id} work={work()} draft={props.row.drafts.find(d => d.draft === name) ?? draft()!} />}</Show>} />;
      }}</For>
      <Show when={detail()!.reviews?.length}>
        <section class="stack-2" data-signed-off>
          <h5 class="spec-eyebrow">Signed Off</h5>
          <SignOffs reviews={detail()!.reviews!} differences={detail()!.differences ?? []} tab={props.tab} />
        </section>
      </Show>
      <section class="stack-2">
        <h5 class="spec-eyebrow">History</h5>
        <ol class="spec-history">
          <Index each={lines()} fallback={<li>History unavailable.</li>}>{line => <Line line={line()} row={props.row} now={props.now} tables={!!props.work(line().event.draft ?? "")} />}</Index>
        </ol>
      </section>
    </Show>
  </div>;
}

function Line(props: { line: HistoryLine; row: SessionSpecRow; now: number; tables: boolean }) {
  const event = () => props.line.event;
  return <li data-event={event().kind} data-mark={props.line.mark}>
    <span class="spec-marker" aria-hidden="true">
      <Show when={props.line.mark === "check"}><Icon name="check" small /></Show>
    </span>
    <div class="spec-event">
      <div class="spec-event-title">{props.line.label}
        <Show when={event().at} fallback={<span class="text-caption text-muted">Time not recorded</span>}>
          {at => <time datetime={at()} title={at()}>{stampTime(at(), props.now)}</time>}
        </Show>
      </div>
      <p class="text-caption text-muted">{event().actor}<Show when={event().draft}> · <code>{event().draft}</code></Show></p>
      <Show when={props.line.reason}><p>{props.line.reason}</p></Show>
      <Show when={props.line.wording} fallback={props.line.missing && <p>Wording unavailable.</p>}>
        {wording => <Prose blocks={prose(withoutHeading(wording(), props.row.id, [props.row.title]), props.tables)} />}
      </Show>
    </div>
  </li>;
}

function Draft(props: { draft: SpecDraft; named: boolean; row: SessionSpecRow; view?: WordView; onView(view: WordView): void; listed: boolean; tab: SpecTab; titleOf(id: string): string | undefined; reports: JSX.Element }) {
  const change = () => props.draft.change;
  const facts = createMemo(() => draftFacts(props.draft, !props.named));
  /** New and Removed have one side: there is nothing to switch between. */
  const sided = () => !!props.draft.before && !!props.draft.after && change() !== "added" && change() !== "removed";
  /** Its first wording, when one was saved and it has words: what it can be compared with beside the draft's start. */
  const first = () => (props.listed && !lost() && props.draft.firstWords) || undefined;
  /** With an agreed list: changed, and its words now are gone with the draft. The old ones alone never stand in for them. */
  const lost = () => props.listed && !props.draft.after && change() !== "removed" && (change() !== "reverted" || (props.draft.first === "reworded" && !props.draft.before));
  /** With an agreed list: its words now, with nothing on record to compare them with. */
  const alone = () => props.listed && !!props.draft.after && !props.draft.before && change() !== "added" && !back();
  /** Put back since it was first written: only what the first wording had is there to show. */
  const back = () => change() === "reverted";
  const offered = (): WordView[] => [...(first() ? ["first" as const] : []), ...(alone() ? ["after" as const] : !sided() || back() ? [] : props.listed ? ["changes", "after"] as const : ["changes", "before", "after"] as const)];
  /** What was reworded since it was first written opens on that. */
  const view = (): WordView => {
    if (back()) return "first";
    const chosen = props.view ?? (firstMoved(props.draft) ? "first" : "changes");
    return offered().includes(chosen) ? chosen : alone() ? "after" : "changes";
  };
  const body = (text: string | undefined) => {
    const titles = [props.draft.before, props.draft.after, props.draft.firstWords].map(headingTitle).filter(Boolean);
    return text && withoutHeading(text, props.row.id, [...titles, props.row.title]);
  };
  const blocks = createMemo((): Block[] => {
    const before = change() === "added" ? undefined : body(props.draft.before), after = change() === "removed" ? undefined : body(props.draft.after);
    if (lost()) return [];
    if (back()) return proseChanges(body(first()) ?? "", after ?? before ?? "", props.listed);
    if (view() === "first") return proseChanges(body(first()) ?? "", after ?? "", props.listed);
    if (view() === "before") return prose(before ?? "", props.listed);
    if (view() === "after") return prose(after ?? "", props.listed);
    if (before && after) return proseChanges(before, after, props.listed);
    // One side alone: a new promise reads as itself, a removed one is struck through.
    return change() === "removed" && before ? proseChanges(before, "", props.listed) : prose(after ?? before ?? "", props.listed);
  });
  /** Two wordings side by side, with an agreed list: what stayed the same folds. */
  const compared = () => props.listed && (view() === "first" || (view() === "changes" && sided()));
  const note = () => (lost() ? "Wording unavailable." : view() === "first" ? "" : change() === "added" ? "New promise. No earlier wording." : change() === "removed" ? "Promise removed." : !blocks().length ? "Wording unavailable." : "");
  return <section class="spec-draft stack" data-draft={props.draft.draft ?? ""}>
    <div class="stack-2">
      <Show when={props.named}>
        <p class="spec-draft-name"><code>{props.draft.draft ?? "Current promise"}</code><ChangeMark draft={props.draft} /></p>
      </Show>
      <Show when={facts().length}><p class="spec-facts text-caption"><For each={facts()}>{fact => <span>{fact}</span>}</For></p></Show>
    </div>
    <Show when={props.draft.draft && change() && (!back() || first() || lost())}>
      <div class="stack-2">
        <div class="spec-word-head">
          <h5 class="spec-eyebrow">Wording</h5>
          <Show when={offered().length}>
            <div class="spec-views" role="group" aria-label="Wording view">
              <For each={offered()}>{name => (
                <button type="button" aria-pressed={view() === name} onClick={() => props.onView(sided() || view() !== name ? name : "changes")}>{(props.listed ? LISTED : VIEWS)[name]}</button>
              )}</For>
            </div>
          </Show>
        </div>
        <Show when={blocks().length}><div class="spec-words" data-view={view()}>
          <Show when={compared()} fallback={<Prose blocks={blocks()} />}><Comparison blocks={blocks()} id={`unchanged:${props.row.key}:${props.draft.draft ?? ""}:${view()}`} tab={props.tab} /></Show>
        </div></Show>
        <Show when={note()}><p class="text-caption text-muted">{note()}</p></Show>
      </div>
    </Show>
    <Show when={resultsOf(props.draft).length}><ul class="spec-results"><For each={resultsOf(props.draft)}>{r => <li class="text-caption">{resultWords(r, props.titleOf)}<Show when={r.part}>: {r.part}</Show></li>}</For></ul></Show>
    {props.reports}
    <Show when={props.draft.reason}><div class="stack-2"><h5 class="spec-eyebrow">Why</h5><p>{props.draft.reason}</p></div></Show>
  </section>;
}
