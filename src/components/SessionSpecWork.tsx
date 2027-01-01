import { createMemo, createUniqueId, For, Index, type JSX, Match, Show, Switch } from "solid-js";
import type { WorkerInfo } from "../../shared/protocol";
import type { SessionSpecRow, SpecAgreedBlock, SpecDraftStatus, SpecReport, SpecTeamLine, SpecWork } from "../../shared/session-spec";
import { shortDate, stampTime } from "../lib/format";
import { memberStatus } from "../lib/insights";
import { asWritten } from "../lib/spec-prose";
import {
  agreedParts, type EarlierView, goneParts, lineParts, liveNamed, moreReportsLine, notKeptLine, type OptionalBlock, reportOn, saidLine, type Section, type SectionKey, type Step, stepSaid, type StepsView, teamLine, unreadLine, type WorkView,
} from "../lib/spec-work";
import { Doc, Part, Prose, type SpecTab } from "./SessionSpecParts";
import { Check, Differences } from "./SessionSpecReview";
import { Chip, Icon } from "./ui";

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

/** What a work that landed still has to answer: a quiet line. */
export const Left = (props: { left: NonNullable<WorkView["left"]>; tab: SpecTab }) => <div class="spec-left text-caption">
  <p>{props.left.text}</p>
  <Show when={props.left.jump}>{jump => (
    <button type="button" class="button button-sm button-ghost" onClick={() => props.tab.show(jump())}>{props.left.button}<Icon name="arrow-right" small /></button>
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

/** An earlier work of this folder and name: one line, and in it its steps, its differences and its agreed list, to read. */
export const Earlier = (props: { id: string; view: EarlierView; tab: SpecTab; titleOf(id: string): string | undefined }) => <Steps id={props.id} view={props.view} tab={props.tab} earlier={props.view.work.key}>
  <Show when={props.view.differences && props.view.work.differing}>{differing => <div class="spec-earlier-list">
    <h5 class="spec-eyebrow">Differences<span class="spec-earlier-meta"> · {props.view.differences!.meta}</span></h5>
    <Differences tab={props.tab} work={props.view.work.key} differing={differing()} titleOf={props.titleOf} />
  </div>}</Show>
  <div class="spec-earlier-list">
    <h5 class="spec-eyebrow">What you agreed</h5>
    <Agreed tab={props.tab} work={props.view.work} />
  </div>
</Steps>;

/* ---- The sections ---- */

interface WorkProps { tab: SpecTab; work: SpecWork; view: WorkView; list: string; rows: readonly SessionSpecRow[]; titleOf(id: string): string | undefined; promises: () => JSX.Element }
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
      {/* Beside the button, not in it: what a button holds is only its name. */}
      <Show when={section().bar}>{bar => <div class="spec-bar" role="progressbar" aria-label={`Review progress: ${bar().done} of ${bar().of} reviewed`} aria-valuemin={0} aria-valuemax={bar().of} aria-valuenow={bar().done}
        aria-valuetext={`${bar().done} of ${bar().of} reviewed`}><div class="meter-track"><span class="meter-fill" style={{ width: `${bar().of ? (100 * bar().done) / bar().of : 0}%` }} /></div></div>}</Show>
      <div id={id} class="spec-section-body" data-rows={key === "promises" ? "" : undefined} hidden={!shown()}>
        <Show when={shown()}>
          <Switch>
            <Match when={key === "differences" && props.work.differing}>{differing => <Differences tab={props.tab} work={props.work.key} differing={differing()} titleOf={props.titleOf} onOpen={() => props.tab.setOpen(sectionId(props.list, "differences"), true)} />}</Match>
            <Match when={key === "agreed"}><Agreed {...props} /></Match>
            <Match when={key === "promises"}>
              <Show when={props.work.firstUnread ?? (props.work.firstWording.state === "unreadable" ? props.work.firstWording : undefined)}>{u => <p class="spec-unread spec-section-note">The first wording can't be read: {u().why}</p>}</Show>
              <Show when={props.work.promisesUnread}>{u => <p class="spec-unread spec-section-note">{unreadLine(u())}</p>}</Show>
              {props.promises()}
              <Show when={props.work.promisesNotKept}>{n => <p class="spec-note spec-section-note" data-not-kept>{notKeptLine(n())}</p>}</Show>
            </Match>
            <Match when={key === "team"}><Team {...props} /></Match>
            <Match when={key === "check"}><Check tab={props.tab} work={props.work} view={props.view} /></Match>
          </Switch>
        </Show>
      </div>
    </section>;
  }}</For>;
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

type Person = SpecTeamLine & { key: string; file?: SpecReport };
function Team(props: WorkProps) {
  /** Everyone who reported or recorded a result, with the report to read when there is one. */
  const people = createMemo(() => (props.work.team ?? []).map((t, i): Person => ({ ...t, key: t.report ?? `${i}:${t.name}`, file: props.work.reports.find(r => r.key === t.report) })));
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
    <For each={people().map(t => t.key)}>{key => {
      const line = createMemo<Person>(before => people().find(t => t.key === key) ?? before!), report = () => line().file;
      const live = () => liveChip(props.tab.workers(), line().name);
      return <div class="spec-team-item" data-report={line().name}>
        <Read id={`report:${props.work.key}:${key}`} label="Read Report" name={line().name} can={!!report() && !report()!.empty && !report()!.unreadable} head={<>
          <span class="spec-team-name">{line().name}</span>
          <Show when={live()}>{s => <Chip tone={s().tone} live={s().live}>{s().text}</Chip>}</Show>
          <Show when={teamLine(line())}>{text => <p class="text-caption">{text()}</p>}</Show>
          <Show when={report()?.unreadable} fallback={<Show when={report()?.empty}><p class="text-caption">Nothing reported yet.</p></Show>}>{u => <p class="text-caption">{unreadLine(u())}</p>}</Show>
        </>}>
          <Part tab={props.tab} work={props.work.key} part="report" report={report()?.key}>{answer => <Doc text={answer().text} />}</Part>
        </Read>
      </div>;
    }}</For>
    {unread(props.work.reportsUnread)}
    <Show when={props.work.reportsMore}>{n => <p class="spec-note">{moreReportsLine(n())}</p>}</Show>
    <Show when={went()?.reports}><p class="spec-note">What each worker reported went with the draft.</p></Show>
  </div>;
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
