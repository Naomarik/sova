// What a review found and how it went: the differences with every round, the end check, and each promise's sign-offs.
import { type Accessor, createMemo, createUniqueId, For, Index, type JSX, Match, Show, Switch } from "solid-js";
import type { SpecDifferenceEntry, SpecDifferenceList, SpecDifferenceText, SpecDifferenceWhole, SpecSignOff, SpecWork } from "../../shared/session-spec";
import { optionLetter } from "../lib/align";
import { stampTime } from "../lib/format";
import { asWritten } from "../lib/spec-prose";
import { type CheckLine, checkLines, differenceState, roundsOf, signOffWords, unreadLine, type WorkView } from "../lib/spec-work";
import { Doc, Part, Prose, type SpecTab, Title } from "./SessionSpecParts";
import { Icon } from "./ui";

const Stamp = (props: { at: string; tab: SpecTab }) => <time datetime={props.at} title={props.at}>{stampTime(props.at, props.tab.now())}</time>;
const LABELS = [["agreed", "Agreed"], ["built", "Built"], ["why", "Why"], ["cost", "Cost"]] as const;

/** One difference in words: what was agreed and built, the question as the card has it, and each round. */
function DifferenceWords(props: { words: SpecDifferenceText; tab: SpecTab }) {
  const rounds = createMemo(() => roundsOf(props.words, at => stampTime(at, props.tab.now())));
  return <div class="spec-difference-words">
    <dl class="spec-said">
      <For each={LABELS}>{([key, label]) => <Show when={props.words[key]}>{text => <><dt>{label}</dt><dd><Prose blocks={asWritten(text())} /></dd></>}</Show>}</For>
    </dl>
    <Show when={props.words.question}>{q => <>
      <Prose blocks={asWritten(q().ask)} />
      <Show when={q().context}>{context => <div class="spec-difference-context"><Prose blocks={asWritten(context())} /></div>}</Show>
      <Show when={q().options.length}>
        <ol class="spec-options">
          <Index each={q().options}>{(o, i) => <li><span class="text-mono text-muted" aria-hidden="true">{optionLetter(i)}</span>
            <div><p class="spec-option">{o().label}</p><Show when={o().tradeoff}><p class="text-caption">{o().tradeoff}</p></Show></div></li>}</Index>
        </ol>
      </Show>
    </>}</Show>
    <Index each={rounds()}>{round => <div class="spec-round" data-round={round().n}>
      <Show when={rounds().length > 1}><h6 class="spec-eyebrow">Round {round().n}</h6></Show>
      <Index each={round().lines}>{line => <p class="text-caption">{line()}</p>}</Index>
    </div>}</Index>
  </div>;
}

/** Every difference of a work, one entry each: those the chat fixed before the user was asked last. */
export function Differences(props: { tab: SpecTab; work: string; differing: SpecDifferenceList; titleOf(id: string): string | undefined; onOpen?(): void }) {
  return <Part tab={props.tab} work={props.work} part="differing" beside={() => props.differing}>{(answer, differing) => {
    const early = (d: SpecDifferenceEntry) => d.state === "settled-before";
    const keys = (which: boolean) => createMemo(() => differing().list.filter(d => early(d) === which).map(d => d.key), [], { equals: (a, b) => a.join() === b.join() });
    const main = keys(false), fixed = keys(true);
    // A few are read at a glance; more than that are a list to pick from.
    const few = () => differing().list.length <= 3;
    const Entry = (p: { name: string }) => {
      const entry = createMemo<SpecDifferenceEntry>(before => differing().list.find(d => d.key === p.name) ?? before!);
      const words = () => answer().differences.find(d => d.key === p.name);
      const place = () => (entry().id ? props.titleOf(entry().id!) ?? entry().id : entry().line);
      const id = createUniqueId(), key = `difference:${props.work}:${p.name}`, shown = () => props.tab.open(key, few());
      return <li class="spec-difference" data-difference={entry().key} data-difference-state={entry().state} data-question={entry().q}>
        <button type="button" class="spec-difference-head" aria-expanded={shown()} aria-controls={id} onClick={() => { props.onOpen?.(); props.tab.setOpen(key, !shown()); }}>
          <span class="spec-difference-first">
            {/* With no question on a card it has no topic: what was built names it, cut to its line. */}
            <span class="spec-difference-topic" data-cut={words()?.topic ? undefined : ""}><Show when={entry().q}>{q => <><span class="text-mono text-muted">{q()}</span> </>}</Show><Title text={words()?.topic ?? words()?.built ?? ""} /></span>
            <span class="spec-difference-state text-caption">{differenceState(entry(), words())}</span>
          </span>
          <Icon name="chevron-right" small class="spec-chevron" />
          <Show when={place()}>{title => <span class="spec-difference-promise text-caption"><Title text={title()} /></span>}</Show>
        </button>
        <div id={id} hidden={!shown()}><Show when={shown() && words()}>{w => <DifferenceWords words={w()} tab={props.tab} />}</Show></div>
      </li>;
    };
    return <>
      <ul class="spec-differences"><For each={main()}>{name => <Entry name={name} />}</For></ul>
      <Show when={fixed().length}>
        <h6 class="spec-eyebrow spec-fixed-first">{fixed().length} fixed before you were asked</h6>
        <ul class="spec-differences"><For each={fixed()}>{name => <Entry name={name} />}</For></ul>
      </Show>
      <Show when={differing().cards.length} fallback={<div class="spec-reply">
        <p class="spec-note">Read them here. Answer in the chat.</p>
        <Show when={differing().jump}>{reply => <button type="button" class="button button-sm button-ghost" onClick={() => props.tab.show(reply())}>Open the Reply<Icon name="arrow-right" small /></button>}</Show>
      </div>}><p class="spec-note">Read them here. Answers go on the card in the chat.</p></Show>
    </>;
  }}</Part>;
}

/** Who reviewed it, newest first, with what each found. A difference several of them name is told whole in the newest. */
export function SignOffs(props: { reviews: readonly SpecSignOff[]; differences: readonly SpecDifferenceWhole[]; tab: SpecTab }) {
  const told = createMemo(() => { const at = new Map<string, string>(); for (const r of props.reviews) for (const key of r.found) if (!at.has(key)) at.set(key, r.key); return at; });
  return <ol class="spec-sign-offs"><For each={props.reviews.map(r => r.key)}>{key => {
    const review = createMemo<SpecSignOff>(before => props.reviews.find(r => r.key === key) ?? before!);
    const words = () => signOffWords(review());
    return <li data-sign-off={key} data-verdict={review().verdict}>
      <div class="spec-event-title">{words().verdict}
        <Show when={review().at} fallback={<span class="text-caption text-muted">Time not recorded</span>}>{at => <Stamp at={at()} tab={props.tab} />}</Show>
      </div>
      <p class="text-caption text-muted">{[words().who, words().wording].filter(Boolean).join(" · ")}</p>
      <Show when={words().notCounted}>{line => <p class="text-caption spec-not-counted">{line()}</p>}</Show>
      <Show when={words().why}>{why => <Prose blocks={asWritten(why())} />}</Show>
      <Show when={words().tried.length}><ul class="spec-tried"><Index each={words().tried}>{line => <li class="text-caption">{line()}</li>}</Index></ul></Show>
      <For each={review().found}>{name => <Show when={props.differences.find(d => d.key === name)}>{d => (
        <div class="spec-found" data-difference={name} data-difference-state={d().choice ? "choice" : d().state}>
          <p class="spec-found-head"><Show when={d().topic}>{topic => <Title text={topic()} />}</Show><Show when={!d().choice}><span class="spec-difference-state text-caption">{differenceState(d(), d())}</span></Show></p>
          <Show when={told().get(name) === key}><DifferenceWords words={d()} tab={props.tab} /></Show>
        </div>
      )}</Show>}</For>
    </li>;
  }}</For></ol>;
}

/** A button and what it opens under it. */
export function Opens(props: { id: string; tab: SpecTab; label: JSX.Element; name?: string; plain?: boolean; children: JSX.Element }) {
  const id = createUniqueId(), shown = () => props.tab.open(props.id);
  return <>
    <button type="button" class={props.plain ? "spec-check-open" : "button button-sm button-ghost"} aria-label={props.name} aria-expanded={shown()} aria-controls={id} onClick={() => props.tab.setOpen(props.id, !shown())}>
      {props.label}<Icon name="chevron-right" small class="spec-chevron" />
    </button>
    <div id={id} class="spec-opened" hidden={!shown()}><Show when={shown()}>{props.children}</Show></div>
  </>;
}

/** The end check: how far the review has got, who has what, and what each agreed line and the journey came to. */
export function Check(props: { tab: SpecTab; work: SpecWork; view: WorkView }) {
  const review = () => props.work.review, key = () => props.work.key;
  const lines = createMemo(() => (review() ? checkLines(review()!) : []));
  const names = createMemo(() => lines().map(l => l.key), [], { equals: (a, b) => a.join() === b.join() });
  const report = () => (review()?.state === "older" ? review()!.report : undefined);
  const gone = () => props.work.source === "kept" && (!review() || report()?.state === "not-kept");
  const Line = (p: { line: Accessor<CheckLine> }) => {
    const { part, of, subject } = p.line();
    const mark = { "data-group": part === "group" && of, "data-agreed-line": part === "line" && of, "data-links": part === "links" && "", "data-journey": part === "journey" && "", "data-results": part === "results" && "" };
    const facts = Object.fromEntries(Object.entries(mark).filter(([, v]) => v !== false));
    return <li {...facts}>
      <Show when={subject} fallback={p.line().text}>
        <Opens plain id={`subject:${key()}:${p.line().key}`} tab={props.tab} label={<span>{p.line().text}</span>}>
          <Part tab={props.tab} work={key()} part="review" subject={p.line().subject}>{answer => <SignOffs reviews={answer().reviews} differences={answer().differences} tab={props.tab} />}</Part>
        </Opens>
      </Show>
    </li>;
  };
  return <div class="spec-check">
    <Switch>
      <Match when={gone()}><p class="spec-note">The check's report went with the draft.</p></Match>
      <Match when={review()?.state === "older"}>
        <p class="spec-note">The end check from before reviews were recorded. No result was recorded for each promise.</p>
        <Switch>
          <Match when={report()?.state === "present"}><Part tab={props.tab} work={key()} part="check">{answer => <Show when={answer().text.trim()} fallback={<p class="spec-note">The check's report is empty.</p>}><Doc text={answer().text} /></Show>}</Part></Match>
          <Match when={report()?.state === "unreadable" && (report() as { why: string; tooLong?: true })}>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Match>
        </Switch>
      </Match>
      <Match when={review()?.state === "unreadable" && review()!.unread}>{u => <p class="spec-unread">{unreadLine(u())}</p>}</Match>
      <Match when={lines().length}><ul class="spec-check-lines"><For each={names()}>{name => {
        const line = createMemo<CheckLine>(before => lines().find(l => l.key === name) ?? before!);
        return <Line line={line} />;
      }}</For></ul></Match>
      <Match when={review()}><p class="spec-note">No review on record yet.</p></Match>
    </Switch>
    <Show when={review()?.summary}>
      <Opens id={`summary:${key()}`} tab={props.tab} label="Read Summary"><Part tab={props.tab} work={key()} part="summary">{answer => <Doc text={answer().text} />}</Part></Opens>
    </Show>
    <Show when={props.view.note}>{line => <p class="spec-note">{line()}</p>}</Show>
  </div>;
}
