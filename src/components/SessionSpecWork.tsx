import { type Accessor, createEffect, createMemo, createSignal, createUniqueId, For, Index, type JSX, Match, on, onCleanup, Show, Switch } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { WorkerInfo } from "../../shared/protocol";
import type { SessionSpecRow, SessionSpecView, SpecAgreedBlock, SpecDraftStatus, SpecJump, SpecPart, SpecPartName, SpecReport, SpecWork } from "../../shared/session-spec";
import { ApiError, getSessionSpecPart } from "../lib/api";
import { optionLetter } from "../lib/align";
import { shortDate, stampTime } from "../lib/format";
import { memberStatus } from "../lib/insights";
import { latestOnly } from "../lib/latest-only";
import { type Block, asWritten, comparisonParts, type Part, type Run, type Table, tableNames, tableParts, titleRuns } from "../lib/spec-prose";
import {
  agreedParts, changeLines, differenceState, type EarlierView, goneParts, lineParts, liveNamed, notKeptLine, type OptionalBlock, reportLine, reportOn, saidLine, type Section, type SectionKey, type Step, stepSaid,
  type StepsView, unreadLine, type WorkView, writtenAgain,
} from "../lib/spec-work";
import { Banner, Chip, Icon } from "./ui";

/** `around` runs the update an answer makes, so its caller can keep what the reader was on. */
export function readSpec<T extends { read: string }>(fetch: (signal: AbortSignal) => Promise<T>, around: (update: () => void) => void = update => update()) {
  const [value, setValue] = createSignal<T>();
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const loader = latestOnly<T>({
    load(signal) {
      setBusy(true);
      return fetch(signal);
    },
    apply(answer) {
      around(() => setValue(() => answer));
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

const Runs = (props: { runs: Run[] }) => <For each={props.runs}>{(run, i) => {
  // The word that went and the one that came stay two words, for a reader and in a copy.
  const apart = run.mark === "ins" && props.runs[i() - 1]?.mark === "del" && !props.runs[i() - 1]!.text.endsWith("\n") ? " " : "";
  const face = () => (run.code ? <code>{run.text}</code> : run.strong ? <strong>{run.text}</strong> : run.text);
  const shown = () => (run.struck ? <s>{face()}</s> : face());
  return run.mark === "del" ? <del>{shown()}</del> : run.mark === "ins" ? <>{apart}<ins>{shown()}</ins></> : shown();
}}</For>;

/** A promise's title, or a line that names one, with its inline code drawn as code. */
export const Title = (props: { text: string }) => <Runs runs={titleRuns(props.text)} />;

/** What a comparison lends its tables: whether some rows are open, by the table and the rows' own words. */
interface Folds { open(table: Table, rows: string): boolean; toggle(table: Table, rows: string): void }
const Unchanged = (props: { n: number; what: string; shown: boolean; controls: string; onClick(): void }) => (
  <button type="button" class="spec-unchanged" aria-expanded={props.shown} aria-controls={props.controls} onClick={() => props.onClick()}>
    <Icon name="chevron-right" small class="spec-chevron" />{props.n} unchanged {props.what}
  </button>
);

/** A table, or its rows as labels and texts where it is too wide (session-spec.css): each cell carries its column's name for that. */
function WordTable(props: { table: Table; folds?: Folds }) {
  // Room by what the cells hold, and for the longest word, so a short column is never squeezed to letters by a long one.
  const widths = () => {
    const room = props.table.head.map((h, c) => {
      const texts = [h, ...props.table.rows.map(r => r.cells[c] ?? [])].map(cell => cell.map(r => r.text).join(" "));
      const word = Math.max(0, ...texts.flatMap(t => t.split(/\s+/)).map(w => w.length));
      return Math.max(8, Math.min(24, word) + 7, Math.min(40, Math.max(...texts.map(t => t.length))));
    });
    const all = room.reduce((a, b) => a + b, 0);
    return room.map(n => `${(n / all) * 100}%`);
  };
  type Rows = Part<Table["rows"][number]>;
  const parts = createMemo((): Rows[] => (props.folds ? tableParts(props.table) : [{ key: "all", items: props.table.rows, folds: false }]));
  const keys = createMemo(() => parts().map(p => p.key), [], { equals: (a, b) => a.join("\n") === b.join("\n") });
  const Row = (row: { of: Table["rows"][number] }) => <tr data-mark={row.of.mark === "same" ? undefined : row.of.mark}>
    <Index each={row.of.cells}>{(cell, c) => <td data-empty={cell().length ? undefined : ""}><span class="spec-cell-label"><Runs runs={props.table.head[c]!} /></span><div><Runs runs={cell()} /></div></td>}</Index>
  </tr>;
  return <table class="spec-table" data-columns={Math.min(5, props.table.head.length)} data-rows={props.table.rows.length ? undefined : "none"} data-folds={parts().some(p => p.folds) ? "" : undefined}>
    <colgroup><For each={widths()}>{width => <col style={{ width }} />}</For></colgroup>
    <thead><tr><For each={props.table.head}>{cell => <th scope="col"><Runs runs={cell} /></th>}</For></tr></thead>
    <For each={keys()}>{key => {
      const part = createMemo<Rows>(before => parts().find(p => p.key === key) ?? before!);
      const id = createUniqueId(), shown = () => !part().folds || props.folds!.open(props.table, key);
      return <tbody id={id}>
        <Show when={part().folds}><tr class="spec-fold-row"><td colSpan={props.table.head.length}>
          <Unchanged n={part().items.length} what="rows" shown={shown()} controls={id} onClick={() => props.folds!.toggle(props.table, key)} />
        </td></tr></Show>
        <Show when={shown()}><Index each={part().items}>{row => <Row of={row()} />}</Index></Show>
      </tbody>;
    }}</For>
  </table>;
}

/** By place, not by object: a reread keeps a table's part of the page, and the focus in it. */
export function Prose(props: { blocks: Block[]; folds?: Folds }) {
  return <div class="spec-prose"><Index each={props.blocks}>{block => <Show when={block().table} fallback={
    <Dynamic component={block().kind === "pre" ? "pre" : "p"} data-kind={block().kind} data-number={block().number} style={block().depth ? { "margin-inline-start": `calc(var(--space-4) * ${block().depth})` } : undefined}>
      <Runs runs={block().runs} />
    </Dynamic>
  }>{table => <WordTable table={table()} folds={props.folds} />}</Show>}</Index></div>;
}

/** Two wordings compared: long unchanged stretches fold to one line each, which opens them, and so do a table's rows. In a
    stretch that was opened everything shows. */
export function Comparison(props: { blocks: Block[]; id: string; tab: Pick<SpecTab, "open" | "setOpen"> }) {
  const parts = createMemo(() => comparisonParts(props.blocks));
  const keys = createMemo(() => parts().map(p => p.key), [], { equals: (a, b) => a.join("\n") === b.join("\n") });
  const names = createMemo(() => tableNames(props.blocks));
  const rowsId = (table: Table, rows: string) => `${props.id}:${names().get(table)}:${rows}`;
  const folds: Folds = { open: (table, rows) => props.tab.open(rowsId(table, rows)), toggle: (table, rows) => props.tab.setOpen(rowsId(table, rows), !folds.open(table, rows)) };
  return <div class="spec-compared"><For each={keys()}>{key => {
    const part = createMemo<Part<Block>>(before => parts().find(p => p.key === key) ?? before!);
    const id = createUniqueId(), name = `${props.id}:${key}`, shown = () => props.tab.open(name);
    return <Show when={part().folds} fallback={<Prose blocks={part().items} folds={folds} />}>
      <Unchanged n={part().items.length} what="paragraphs" shown={shown()} controls={id} onClick={() => props.tab.setOpen(name, !shown())} />
      <div id={id} hidden={!shown()}><Show when={shown()}><Prose blocks={part().items} /></Show></div>
    </Show>;
  }}</For></div>;
}

/** What the page lends a block of work: what the reader opened, the chat's own places, and when to read again. */
export interface SpecTab {
  path: string;
  now: Accessor<number>;
  /** A new object at each read of the page: an open part is read again with it. */
  version: Accessor<SessionSpecView>;
  workers: Accessor<readonly WorkerInfo[]>;
  open(key: string, initial?: boolean): boolean;
  setOpen(key: string, value: boolean): void;
  show(jump: SpecJump): void;
}

type Answer = Extract<SpecPart, { read: "ok" }>;
type Ok<P extends SpecPartName> = Answer extends infer A ? (A extends { part: infer Q } ? (P extends Q ? A : never) : never) : never;
/** One part's words, fetched when it is opened and again with each read of the page. */
function Part<P extends SpecPartName>(props: { tab: SpecTab; work: string; part: P; report?: string; children(answer: Accessor<Ok<P>>): JSX.Element }) {
  const query = readSpec<SpecPart>(signal => getSessionSpecPart(props.tab.path, { part: props.part, work: props.work, report: props.report }, signal));
  createEffect(on(props.tab.version, query.refresh));
  const answer = createMemo<Ok<P> | undefined>(() => {
    const value = query.value();
    return value?.read === "ok" && value.part === props.part ? value as Ok<P> : undefined;
  });
  const unread = () => {
    const value = query.value();
    return value?.read === "not-read" ? value : undefined;
  };
  return <div class="spec-part" data-part={props.part} aria-busy={query.busy()}>
    {query.failure()}
    <Show when={query.busy() && !query.value()}><p class="text-caption text-muted" role="status">Reading…</p></Show>
    <Show when={unread()}>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Show>
    <Show when={answer()}>{props.children(() => answer()!)}</Show>
  </div>;
}

const Doc = (props: { text: string }) => <div class="spec-words spec-doc"><Prose blocks={asWritten(props.text)} /></div>;

/* ---- Above the blocks ---- */

/** Differences from what was agreed: plain, and never something that needs the reader. */
export function Optional(props: { block: OptionalBlock; branch?: string; tab: SpecTab }) {
  const id = createUniqueId();
  return <section class="card spec-optional" aria-labelledby={id} data-optional={props.block.key}>
    <div class="spec-need-main">
      <Show when={props.branch}><p class="text-mono spec-need-branch">{props.branch}</p></Show>
      <h4 class="spec-need-title" id={id}>{props.block.title}<span class="spec-optional-word"> · optional</span></h4>
      <Show when={props.block.answered}><p class="text-caption spec-optional-count">{props.block.answered}</p></Show>
      <p class="text-caption">{props.block.body}</p>
    </div>
    <Show when={props.block.button && props.block.jump}>{jump => (
      <button type="button" class="button button-sm" onClick={() => props.tab.show(jump())}>{props.block.button}<Icon name="arrow-right" small /></button>
    )}</Show>
  </section>;
}

export const Live = (props: { text: string }) => <p class="spec-live text-caption"><span class="live-dot" aria-hidden="true" />{props.text}</p>;

/** What a draft that landed still has to answer, or what its mark says is left: a quiet line. */
export const Left = (props: { left: NonNullable<WorkView["left"]>; tab: SpecTab }) => <div class="spec-left text-caption">
  <p>{props.left.text}</p>
  <Show when={props.left.jump}>{jump => (
    <button type="button" class="button button-sm button-ghost" onClick={() => props.tab.show(jump())}>Review in Chat<Icon name="arrow-right" small /></button>
  )}</Show>
</div>;

/* ---- The steps ---- */

const stepLine = (s: Step, between = " · ") => [s.name, s.fact].filter(Boolean).join(between);
/** The steps as they are drawn: the optional ones on their own, in front of Landed or after it. */
const stepGroups = ({ steps, optional, optionalFirst }: StepsView): { steps: Step[]; optional?: true }[] => {
  const cut = optionalFirst ? steps.length - 1 : steps.length;
  return [{ steps: steps.slice(0, cut) }, { steps: optional, optional: true as const }, { steps: steps.slice(cut) }].filter(g => g.steps.length);
};
/** `earlier`: the line is that of an earlier work, by its key. `children` stand under its steps once it is opened. */
export function Steps(props: { id: string; view: StepsView; tab: SpecTab; earlier?: string; children?: JSX.Element }) {
  const id = createUniqueId();
  const shown = () => props.tab.open(props.id);
  const groups = createMemo(() => stepGroups(props.view)), now = () => props.view.now, beside = () => props.view.beside;
  return <div class="spec-steps" data-earlier={props.earlier}>
    <button type="button" class="spec-steps-head" aria-expanded={shown()} aria-controls={id} onClick={() => props.tab.setOpen(props.id, !shown())}
      aria-label={[`${props.earlier ? "Earlier work" : "Steps"}: ${stepLine(now(), ", ")}`, beside() && `Optional: ${stepLine(beside()!, ", ")}`].filter(Boolean).join(", ")}>
      <span class="spec-dot-groups" aria-hidden="true"><For each={groups()}>{g => (
        <span class="spec-dots" data-optional={g.optional && ""}><For each={g.steps}>{s => <i data-dot={s.key} data-step-state={s.state} data-now={s.key === now().key ? "" : undefined} />}</For></span>
      )}</For></span>
      <span class="spec-steps-line" title={[props.earlier && "Earlier work", stepLine(now()), beside() && stepLine(beside()!, ": ")].filter(Boolean).join(" · ")}>
        <span class="spec-steps-now"><Show when={props.earlier}>Earlier work · </Show><b>{now().name}</b><Show when={now().fact}> · {now().fact}</Show></span>
        <Show when={beside()}>{s => <span class="spec-steps-beside"><i>·</i> {stepLine(s(), ": ")}</span>}</Show>
      </span>
      <Icon name="chevron-right" small class="spec-chevron" />
    </button>
    <div id={id} hidden={!shown()}>
      <Show when={shown()}>
        <div class="spec-step-groups"><For each={groups()}>{g => <div data-optional={g.optional && ""}>
          <Show when={g.optional}><h5 class="spec-eyebrow">Optional</h5></Show>
          <ol class="spec-step-list">
            <For each={g.steps}>{s => <li data-step={s.key} data-step-state={s.state}>
              <span class="spec-dots" data-optional={g.optional && ""} aria-hidden="true"><i data-step-state={s.state} /></span>
              <span class="spec-step-name">{s.name}<span class="visually-hidden">, {stepSaid[s.state]}</span></span>
              <span class="spec-step-fact">{s.fact}</span>
              <Show when={s.at}>{at => <time datetime={new Date(at()).toISOString()}>{stampTime(at(), props.tab.now())}</time>}</Show>
            </li>}</For>
          </ol>
        </div>}</For></div>
        {props.children}
      </Show>
    </div>
  </div>;
}

/** An earlier work of this folder and name: one line, and in it its steps and its agreed list, to read. */
export const Earlier = (props: { id: string; view: EarlierView; tab: SpecTab }) => <Steps id={props.id} view={props.view} tab={props.tab} earlier={props.view.work.key}>
  <div class="spec-earlier-list">
    <h5 class="spec-eyebrow">What you agreed</h5>
    <Agreed tab={props.tab} work={props.view.work} />
  </div>
</Steps>;

/* ---- The sections ---- */

interface WorkProps { tab: SpecTab; work: SpecWork; view: WorkView; list: string; rows: readonly SessionSpecRow[]; landed: boolean; promises: () => JSX.Element }
export const sectionId = (list: string, key: SectionKey) => `section:${list}:${key}`;

export function Sections(props: WorkProps) {
  const keys = createMemo(() => props.view.sections.map(s => s.key), [], { equals: (a, b) => a.join() === b.join() });
  return <For each={keys()}>{key => {
    const section = createMemo<Section>(before => props.view.sections.find(s => s.key === key) ?? before!);
    const id = createUniqueId();
    const shown = () => !section().bare && props.tab.open(sectionId(props.list, key), props.view.opens === key);
    const Head = () => <>
      <span class="spec-fold-name">{section().name}</span>
      <span class="spec-section-meta text-caption">{section().meta}<Show when={section().at}>{at => <> <time datetime={at()}>{stampTime(at(), props.tab.now())}</time></>}</Show></span>
    </>;
    return <section class="spec-section" data-section={key} aria-labelledby={`${id}-head`}>
      <h5 class="spec-section-title">
        <Show when={!section().bare} fallback={<span class="spec-fold" id={`${id}-head`}><Head /></span>}>
          <button type="button" class="spec-fold" id={`${id}-head`} aria-expanded={shown()} aria-controls={id} onClick={() => props.tab.setOpen(sectionId(props.list, key), !shown())}>
            <Icon name="chevron-right" small class="spec-chevron" /><Head />
          </button>
        </Show>
      </h5>
      <div id={id} class="spec-section-body" data-rows={key === "promises" ? "" : undefined} hidden={!shown()}>
        <Show when={shown()}>
          <Switch>
            <Match when={key === "differences"}><Differences {...props} /></Match>
            <Match when={key === "agreed"}><Agreed {...props} /></Match>
            <Match when={key === "promises"}>
              <Show when={props.work.firstUnread ?? (props.work.firstWording.state === "unreadable" ? props.work.firstWording : undefined)}>{u => <p class="spec-unread spec-section-note">The first wording can't be read: {u().why}</p>}</Show>
              <Show when={props.work.promisesUnread}>{u => <p class="spec-unread spec-section-note">{unreadLine(u())}</p>}</Show>
              {props.promises()}
              <Show when={props.work.promisesNotKept}>{n => <p class="spec-note spec-section-note" data-not-kept>{notKeptLine(n())}</p>}</Show>
            </Match>
            <Match when={key === "team"}><Team {...props} /></Match>
            <Match when={key === "check"}><Check {...props} /></Match>
          </Switch>
        </Show>
      </div>
    </section>;
  }}</For>;
}

function Differences(props: WorkProps) {
  const titleOf = (id: string | undefined) => props.rows.find(r => r.id === id)?.title ?? id;
  return <Show when={props.work.differences} fallback={<div class="spec-reply">
    <p class="spec-note">Any differences are only in the chat's reply. The tab can't list them or say which are answered.</p>
    <Show when={props.work.reply}>{reply => (
      <button type="button" class="button button-sm button-ghost" onClick={() => props.tab.show(reply())}>Open the Reply<Icon name="arrow-right" small /></button>
    )}</Show>
  </div>}>{card => (
    <Part tab={props.tab} work={props.work.key} part="differences">{answer => <>
      <ul class="spec-differences">
        <For each={card().questions.map(q => q.q)}>{name => {
          const q = createMemo<ReturnType<typeof card>["questions"][number]>(before => props.work.differences?.questions.find(x => x.q === name) ?? before!);
          const words = () => answer().questions.find(x => x.q === name);
          const state = () => differenceState(q(), card(), props.landed, words());
          const id = createUniqueId();
          const key = `difference:${props.work.key}:${name}`;
          // A few are read at a glance; more than that are a list to pick from.
          const shown = () => props.tab.open(key, card().questions.length <= 3);
          return <li class="spec-difference" data-question={name} data-difference={state().key}>
            <button type="button" class="spec-difference-head" aria-expanded={shown()} aria-controls={id}
              onClick={() => { props.tab.setOpen(sectionId(props.list, "differences"), true); props.tab.setOpen(key, !shown()); }}>
              <span class="spec-difference-first">
                <span class="spec-difference-topic"><span class="text-mono text-muted">{name}</span> <Title text={words()?.topic ?? ""} /></span>
                <span class="spec-difference-state text-caption">{state().text}<Show when={state().adds}>{adds => <span class="text-muted"> {adds()}</span>}</Show></span>
              </span>
              <Icon name="chevron-right" small class="spec-chevron" />
              <Show when={titleOf(q().id)}>{title => <span class="spec-difference-promise text-caption"><Title text={title()} /></span>}</Show>
            </button>
            <div id={id} hidden={!shown()}>
              <Show when={shown() && words()}>{w => <div class="spec-difference-words">
                <For each={changeLines(q(), w(), at => stampTime(at, props.tab.now()))}>{line => <p class="text-caption spec-difference-change">{line}</p>}</For>
                <Prose blocks={asWritten(w().ask)} />
                <Show when={w().context}>{context => <div class="spec-difference-context"><Prose blocks={asWritten(context())} /></div>}</Show>
                <Show when={w().options.length}>
                  <ol class="spec-options">
                    <Index each={w().options}>{(o, i) => <li><span class="text-mono text-muted" aria-hidden="true">{optionLetter(i)}</span>
                      <div><p class="spec-option">{o().label}</p><Show when={o().tradeoff}><p class="text-caption">{o().tradeoff}</p></Show></div></li>}</Index>
                  </ol>
                </Show>
              </div>}</Show>
            </div>
          </li>;
        }}</For>
      </ul>
      <p class="spec-note">Read them here. Answers go on the card in the chat.</p>
    </>}</Part>
  )}</Show>;
}

function Agreed(props: { tab: SpecTab; work: Pick<SpecWork, "key" | "agreed" | "keptAt"> }) {
  const agreed = () => props.work.agreed;
  const unread = () => { const a = agreed(); return a.state === "unreadable" ? a : undefined; };
  const cut = () => { const a = agreed(); return a.state === "ok" && a.cut; };
  return <>
    <Show when={unread()} fallback={
      <Part tab={props.tab} work={props.work.key} part="agreed">{answer => <>
        <Show when={!answer().blocks.some(b => b.kind === "line")}><p class="spec-note">This list has no numbered lines. It is shown as written.</p></Show>
        <Index each={agreedParts(answer().blocks)}>{part => <div class="spec-agreed-part">
          <Show when={part().head}><h6 class="spec-eyebrow">{part().head}</h6></Show>
          <Index each={part().blocks}>{b => <AgreedBlock block={b()} tab={props.tab} />}</Index>
        </div>}</Index>
      </>}</Part>
    }>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Show>
    <div class="spec-note">
      <Show when={props.work.keptAt}>{at => <p>Kept with this chat on {shortDate(Date.parse(at()), props.tab.now())}.</p>}</Show>
      <Show when={cut()}><p>The kept copy stops at 64 KB.</p></Show>
      <p>This tab is never part of a shared link.</p>
    </div>
  </>;
}

function AgreedBlock(props: { block: SpecAgreedBlock; tab: SpecTab }) {
  const line = () => (props.block.kind === "line" ? props.block : undefined);
  const beside = () => (props.block.kind === "left" || props.block.kind === "needs" ? props.block : undefined);
  const text = () => (props.block.kind === "text" || props.block.kind === "added" ? props.block : undefined);
  return <>
    <Show when={line()}>{l => (
      <div class="spec-agreed-line" data-line={l().id} data-replaced={l().replaced ? "" : undefined}>
        <span class="text-mono spec-agreed-id">{l().id}</span>
        <div class="spec-agreed-words">
          <Show when={saidLine(l())}><p class="text-caption text-muted">{saidLine(l())}</p></Show>
          <Prose blocks={asWritten(lineParts(l().text).words, { headings: false, unclosed: false })} />
        </div>
        <Show when={l().jump}>{jump => (
          <button type="button" class="button button-sm button-ghost spec-agreed-jump" aria-label={`Show Reply: ${l().id}`} onClick={() => props.tab.show(jump())}>Show Reply<Icon name="arrow-right" small /></button>
        )}</Show>
      </div>
    )}</Show>
    <Show when={beside()}>{b => (
      <div class="spec-agreed-beside" data-beside={b().kind}>
        <h6 class="spec-eyebrow">{b().kind === "left" ? "Left to us" : "Needs you"}</h6>
        <Prose blocks={asWritten(b().body, { unclosed: false })} />
      </div>
    )}</Show>
    <Show when={text()}>{b => <div class="spec-agreed-text" data-beside={b().kind}><Prose blocks={asWritten(b().text, { unclosed: false })} /></div>}</Show>
  </>;
}

function liveChip(workers: readonly WorkerInfo[], name: string) {
  const worker = liveNamed(workers, name);
  return worker && memberStatus({ worker } as Parameters<typeof memberStatus>[0], true);
}

function Team(props: WorkProps) {
  const division = () => props.work.division;
  // Said once the draft is gone. While it is there, the head alone says what wasn't kept.
  const went = () => (props.work.source === "kept" ? goneParts(props.work) : undefined);
  const unread = (u: SpecReport["unreadable"]) => <Show when={u}>{x => <p class="spec-unread">{unreadLine(x())}</p>}</Show>;
  /** A file's button and its text under it. */
  function Read(p: { id: string; label: string; name?: string; head?: JSX.Element; can: boolean; children: JSX.Element }) {
    const id = createUniqueId(), shown = () => props.tab.open(p.id);
    return <>
      <div class="spec-team-row">
        <div class="spec-team-who">{p.head}</div>
        <Show when={p.can}>
          <button type="button" class="button button-sm button-ghost" aria-label={p.name ? `${p.label}: ${p.name}` : undefined} aria-expanded={shown()} aria-controls={id} onClick={() => props.tab.setOpen(p.id, !shown())}>
            {p.label}<Icon name="chevron-right" small class="spec-chevron" />
          </button>
        </Show>
      </div>
      <div id={id} hidden={!shown()}><Show when={shown() && p.can}>{p.children}</Show></div>
    </>;
  }
  return <div class="spec-team">
    <Show when={division().state !== "none" || went()?.division}>
      <div class="spec-team-item" data-division={division().state}>
        <Switch>
          <Match when={went()?.division}><p class="spec-note">Who had which promise went with the draft.</p></Match>
          <Match when={division().state === "unreadable" && (division() as SpecReport["unreadable"])}>{u => <><span class="spec-team-name">Divided</span>{unread(u())}</>}</Match>
          <Match when={division().state === "present"}>
            <Read id={`division:${props.work.key}`} label="Read Division" can head={<span class="spec-team-name">Divided</span>}>
              <Part tab={props.tab} work={props.work.key} part="division">{answer => <Doc text={answer().text} />}</Part>
            </Read>
          </Match>
        </Switch>
      </div>
    </Show>
    <For each={props.work.reports.map(r => r.key)}>{key => {
      const report = createMemo<SpecReport>(before => props.work.reports.find(r => r.key === key) ?? before!);
      const live = () => liveChip(props.tab.workers(), report().name);
      return <div class="spec-team-item" data-report={report().name}>
        <Read id={`report:${props.work.key}:${key}`} label="Read Report" name={report().name} can={!report().empty && !report().unreadable} head={<>
          <span class="spec-team-name">{report().name}</span>
          <Show when={live()}>{s => <Chip tone={s().tone} live={s().live}>{s().text}</Chip>}</Show>
          <Show when={reportLine(report(), props.rows)}>{line => <p class="text-caption">{line()}</p>}</Show>
        </>}>
          <Part tab={props.tab} work={props.work.key} part="report" report={key}>{answer => <Doc text={answer().text} />}</Part>
        </Read>
      </div>;
    }}</For>
    {unread(props.work.reportsUnread)}
    <Show when={went()?.reports}><p class="spec-note">What each worker reported went with the draft.</p></Show>
  </div>;
}

function Check(props: WorkProps) {
  const check = () => props.work.check;
  return <>
    <Show when={writtenAgain(props.work.differences)}>{line => <p class="spec-note spec-check-again">{line()}</p>}</Show>
    <Switch>
      <Match when={check().state === "present"}><Part tab={props.tab} work={props.work.key} part="check">{answer => <Doc text={answer().text} />}</Part></Match>
      <Match when={check().state === "empty"}><p class="spec-note">The check's report is empty.</p></Match>
      <Match when={props.work.source === "kept" && goneParts(props.work).check}><p class="spec-note">The check's report went with the draft.<Show when={props.work.differences}> Its differences are under Differences.</Show></p></Match>
      <Match when={check().state === "unreadable" && (check() as SpecReport["unreadable"])}>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Match>
      <Match when={props.work.owed && !goneParts(props.work).check}><p class="spec-note">No end check on record yet.</p></Match>
    </Switch>
    <Show when={props.view.notChecked}>{line => <p class="spec-note">Not checked: {line()}</p>}</Show>
  </>;
}

/* ---- An opened row ---- */

/** What the reports and the division say on one promise, as written. */
export function RowReports(props: { tab: SpecTab; id: string; draft: SpecDraftStatus; work: SpecWork }) {
  return <>
    <For each={props.draft.reports?.map(r => r.report) ?? []}>{key => (
      <div class="stack-2" data-row-report>
        <h5 class="spec-eyebrow">{props.draft.reports?.find(r => r.report === key)?.name}</h5>
        <Part tab={props.tab} work={props.work.key} part="report" report={key}>{answer => <Doc text={reportOn(answer().text, props.id) ?? answer().text} />}</Part>
      </div>
    )}</For>
    <Show when={props.draft.who}>{who => <div class="stack-2" data-row-division><h5 class="spec-eyebrow">Divided</h5><Prose blocks={asWritten(who())} /></div>}</Show>
  </>;
}
