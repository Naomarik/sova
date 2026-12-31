// What the Spec tab's parts are drawn with: a read with its failure, prose, tables, a comparison, and one part of a piece
// of work, fetched when it is opened.
import { type Accessor, createEffect, createMemo, createSignal, createUniqueId, For, Index, type JSX, on, onCleanup, Show, untrack } from "solid-js";
import { Dynamic } from "solid-js/web";
import type { WorkerInfo } from "../../shared/protocol";
import type { SessionSpecView, SpecJump, SpecPart, SpecPartName } from "../../shared/session-spec";
import { ApiError, getSessionSpecPart } from "../lib/api";
import { latestOnly } from "../lib/latest-only";
import { asWritten, type Block, comparisonParts, type Part as Stretch, type Run, type Table, tableNames, tableParts, titleRuns } from "../lib/spec-prose";
import { unreadLine } from "../lib/spec-work";
import { Banner, Icon } from "./ui";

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
  type Rows = Stretch<Table["rows"][number]>;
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
    const part = createMemo<Stretch<Block>>(before => parts().find(p => p.key === key) ?? before!);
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
  /** Reads the page again: a part came from another moment than the page did. */
  reread(): void;
}

type Answer = Extract<SpecPart, { read: "ok" }>;
type Ok<P extends SpecPartName> = Answer extends infer A ? (A extends { part: infer Q } ? (P extends Q ? A : never) : never) : never;
/** How often in a row the page is read again for a part from another moment, before it says that it can't be told. */
const REREADS = 5;
/** One part's words, fetched when it is opened and again with each read of the page. `beside`: what the page has of the
    same record, drawn together with the words. The two are only ever shown from one moment: while the record moves
    between their reads the last pair stays, and the page is read again. */
export function Part<P extends SpecPartName, B = undefined>(props: { tab: SpecTab; work: string; part: P; report?: string; subject?: string; beside?: () => B; children(answer: Accessor<Ok<P>>, beside: Accessor<B>): JSX.Element }) {
  const query = readSpec<SpecPart>(signal => getSessionSpecPart(props.tab.path, { part: props.part, work: props.work, report: props.report, subject: props.subject }, signal));
  createEffect(on(props.tab.version, query.refresh));
  const answer = createMemo<Ok<P> | undefined>(() => {
    const value = query.value();
    return value?.read === "ok" && value.part === props.part ? value as Ok<P> : undefined;
  });
  const apart = (a: Ok<P>) => { const v = props.tab.version(), mine = (a as Answer).revision; return !!props.beside && v.read === "ok" && !!v.revision && !!mine && v.revision !== mine; };
  const pair = createMemo<{ answer: Ok<P>; beside: B } | undefined>(before => { const a = answer(); return !a ? undefined : apart(a) ? before : { answer: a, beside: props.beside?.() as B }; });
  const [lost, setLost] = createSignal(false);
  let rereads = 0;
  // Asked once per answer, never by the page's own read: the part is read again with that anyway.
  createEffect(on(query.value, () => untrack(() => {
    const a = answer();
    if (!a || !apart(a)) { rereads = 0; setLost(false); }
    else if (rereads++ < REREADS) props.tab.reread();
    else setLost(true);
  })));
  const unread = () => {
    const value = query.value();
    return value?.read === "not-read" ? value : undefined;
  };
  return <div class="spec-part" data-part={props.part} aria-busy={query.busy()}>
    {query.failure()}
    <Show when={lost()}><Banner tone="error" title="Couldn't read the saved record." body="It changed each time it was read." action={<button type="button" class="button" onClick={() => { rereads = 0; props.tab.reread(); }}>Try Again</button>} /></Show>
    <Show when={!pair() && !unread() && !query.error() && !lost()}><p class="text-caption text-muted" role="status">Reading…</p></Show>
    <Show when={unread()}>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Show>
    <Show when={pair()}>{props.children(() => pair()!.answer, () => pair()!.beside)}</Show>
  </div>;
}

export const Doc = (props: { text: string }) => <div class="spec-words spec-doc"><Prose blocks={asWritten(props.text)} /></div>;
