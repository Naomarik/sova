import { createContext, createEffect, createMemo, createSignal, For, onCleanup, Show, useContext, type JSX } from "solid-js";
import type { AlignDocInfo, AlignQuestionInfo, AlignRowInfo, AlignTriage } from "../../shared/protocol";
import { stakesChip } from "../lib/align-triage";
import type { AlignVisualInfo } from "../../shared/protocol";
import { ALIGN_STATUS_CHIP, alignStatusOf, alignStyleMark, cardSections, isOpenDoc, openCount, openLabel, optionLetter, QUESTION_CHIP, questionStateOf, recommendedOption, visualFence, type AlignCardSection } from "../lib/align";
import { adversarialReview, planReviewRunning, REVIEW_ABOUT, reviewFoot, reviewLinesOf, reviewPhaseName } from "../lib/align-review";
import { hasLinks, questionLinks, waitsOn, type AlignWaitingQuestion } from "../lib/align-links";
import { placeHelpCard } from "../lib/help-popover";
import { Markdown } from "./Markdown";
import { Chip, Icon } from "./ui";
import "../design/align-viewer.css";

let seq = 0;

/**
 * Answering from the card (§chat.alignment/card), in a chat Sova holds: only ChatView provides it,
 * so watch views and worker transcripts stay read-only. Ticks, option picks and the button only
 * compose an ordinary message; the agent records it with its `align` tool.
 */
export interface AlignAnswer {
  /** Whether the align minor mode is on in a chat this user can write to. */
  on(): boolean;
  /** The newest revision of an alignment on the branch: only its card takes answers. */
  current(doc: string): AlignDocInfo | undefined;
  /** Whether the recommendation is staged for `q`. */
  picked(doc: string, q: string): boolean;
  toggle(doc: string, q: string, on: boolean): void;
  /** The option staged for `q` by index (the recommended one when its recommendation is), else undefined. */
  pickedOption(doc: string, q: string): number | undefined;
  /** Stages option `index` as `q`'s answer, or with null clears `q`'s pick. */
  pick(doc: string, q: string, index: number | null): void;
  /** Why ticking or picking can't stage anything here, else null. */
  tickBlocked(): string | null;
  /** Why "Go With Recommendations" can't send now, else null. */
  goBlocked(): string | null;
  goWithRecommendations(doc: string): void;
  /**
   * Adversarial review is on in this chat (§chat.alignment-review/card): its own flag, as its runtime
   * started with it (the hello's `alignReview`), so the foot offers Review Plan / Review Implementation
   * and the body shows its review lines only where a review op exists.
   */
  review?(): boolean;
  /** Why a review button can't send now (no reviewer for the chat's profile, or Go's own blocks), else null. */
  reviewBlocked?(): string | null;
  requestReview?(doc: string, phase: "plan" | "diff"): void;
  /** The card's triage at this version (§app.decisions/align-triage), when the server has one. */
  triage?(doc: string, rev: number): AlignTriage["docs"][string] | undefined;
}
export const AlignAnswerContext = createContext<AlignAnswer | null>(null);

/**
 * Whether the card shows adversarial review: the chat's own flag where a chat provides one, else
 * (a watch, a worker transcript, a server that doesn't say) the saved setting (§chat.alignment-review/flag).
 */
function useReviewOn(): () => boolean {
  const ctx = useContext(AlignAnswerContext);
  return () => (ctx?.review ? ctx.review() : adversarialReview());
}

/** A field's text with its inline code spans and bold runs, the two marks models put in these one-liners; no other markdown. */
export function Inline(props: { text: string }) {
  const parts = () => props.text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).filter((p) => p !== "");
  return (
    <For each={parts()}>
      {(p) => (p.startsWith("`") && p.endsWith("`") && p.length > 2 ? <code>{p.slice(1, -1)}</code> : p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong>{p.slice(2, -2)}</strong> : p)}
    </For>
  );
}

/**
 * An `align` call's row (§chat.alignment/card): the full card for the newest revision of its
 * document on the branch, one line for an earlier revision (open it to read that revision), and
 * one info row for an exemption. Nothing here writes: in a chat Sova holds with align on, the
 * newest card of an open alignment lets the user tick recommendations and go with all of them,
 * which only composes a message (AlignAnswerContext).
 */
export function AlignRow(props: { row: AlignRowInfo; newest: boolean }) {
  return (
    <Show
      when={props.row.doc}
      fallback={
        <div class="info-row" role="note">
          <span class="info-row-text">No alignment needed: {props.row.exempt?.why}</span>
        </div>
      }
    >
      {(doc) => (
        <Show when={props.newest} fallback={<AlignRevision doc={doc()} line={props.row.line} />}>
          <Show when={isOpenDoc(doc())} fallback={<AlignClosed doc={doc()} />}>
            <AlignDocCard doc={doc()} line={props.row.line} />
          </Show>
        </Show>
      )}
    </Show>
  );
}

/** An earlier revision: one line built from the call's changes; opening it shows that revision. */
function AlignRevision(props: { doc: AlignDocInfo; line: string }) {
  return (
    <details class="disclosure align-rev" ref={(el) => el.setAttribute("data-align-doc", props.doc.id)}>
      <summary class="disclosure-summary align-rev-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="text-mono align-rev-id">{props.doc.id}</span>
        <span class="text-mono text-num">v{props.doc.rev}</span>
        <span class="align-rev-text">
          {props.doc.title}
          <Show when={props.line}> · {props.line}</Show>
        </span>
      </summary>
      <div class="disclosure-body">
        <AlignDocBody doc={props.doc} />
      </div>
    </details>
  );
}

/**
 * The newest copy of a dropped or done alignment: one line (twist, id, version, title, then the
 * drop reason or the summary, cut to fit) with its status chip at the end; opening it shows the
 * alignment read-only, as the card's body reads. Folded again on every redraw.
 */
function AlignClosed(props: { doc: AlignDocInfo }) {
  const chip = () => ALIGN_STATUS_CHIP[alignStatusOf(props.doc)];
  const detail = () => (props.doc.phase === "dropped" ? `Dropped: ${props.doc.droppedWhy ?? ""}`.trim() : props.doc.summary);
  return (
    <details class="disclosure align-rev align-closed" data-phase={props.doc.phase} ref={(el) => el.setAttribute("data-align-doc", props.doc.id)}>
      <summary class="disclosure-summary align-rev-summary">
        <Icon name="chevron-right" small class="icon-twist" />
        <span class="text-mono align-rev-id">{props.doc.id}</span>
        <span class="text-mono text-num">v{props.doc.rev}</span>
        <span class="align-rev-text" title={`${props.doc.title} · ${detail()}`}>
          {props.doc.title}
          <Show when={detail()}> · {detail()}</Show>
        </span>
        <span class="align-closed-end">
          <Chip tone={chip().tone}>{chip().label}</Chip>
        </span>
      </summary>
      <div class="disclosure-body">
        <AlignDocBody doc={props.doc} />
      </div>
    </details>
  );
}

export function AlignDocCard(props: { doc: AlignDocInfo; line?: string }) {
  const titleId = `align-doc-${++seq}`;
  const hintId = `${titleId}-hint`;
  const ctx = useContext(AlignAnswerContext);
  /** This card is its alignment's newest revision, in a chat that takes answers. */
  const newest = () => !!ctx?.on() && ctx.current(props.doc.id)?.rev === props.doc.rev;
  /** Answerable: newest, open, with a question open. */
  const answer = () => (newest() && isOpenDoc(props.doc) && openCount(props.doc) > 0 ? ctx : null);
  const reviewOn = useReviewOn();
  /** With adversarial review on in this chat: what the foot offers for review (a button, or the phase's verdict line). */
  const review = () => (newest() && reviewOn() ? reviewFoot(props.doc) : null);
  const reviewButton = () => {
    const r = review();
    return r?.kind === "button" ? r : null;
  };
  const reviewVerdict = () => {
    const r = review();
    return r?.kind === "line" ? r.text : null;
  };
  const reviewBlocked = () => ctx?.reviewBlocked?.() ?? null;
  const goBlocked = () => answer()?.goBlocked() ?? null;
  /** The plan review is running on this alignment's newest revision (or with no context to tell):
      the review may still change anything, so the card holds to its header and one status line. */
  const planHeld = () => {
    if (!reviewOn() || !planReviewRunning(props.doc)) return false;
    const cur = ctx?.current(props.doc.id);
    return !cur || cur.rev === props.doc.rev;
  };
  // "Aligning" is every open document's default: only a later status earns a chip.
  const status = () => {
    const s = alignStatusOf(props.doc);
    return s === "aligning" ? undefined : ALIGN_STATUS_CHIP[s];
  };
  return (
    <article class="card align-doc" ref={(el) => el.setAttribute("data-align-doc", props.doc.id)} aria-labelledby={titleId}>
      <header class="align-doc-head">
        <p class="align-doc-eyebrow">
          <span class="text-mono">{props.doc.id}</span> · Alignment · <span class="text-num">v{props.doc.rev}</span>
        </p>
        <div class="align-doc-titlerow">
          <h3 class="align-doc-title" id={titleId}>
            {props.doc.title}
          </h3>
          <Show when={status()}>{(st) => <Chip tone={st().tone}>{st().label}</Chip>}</Show>
        </div>
        <p class="align-doc-meta">
          <span class="text-num">{openLabel(props.doc)}</span>
          <Show when={props.line}>
            <span class="align-doc-change"> · {props.line}</span>
          </Show>
          <Show when={alignStyleMark(props.doc)}>{(mark) => <span class="align-doc-style"> · {mark()}</span>}</Show>
        </p>
      </header>
      <Show
        when={!planHeld()}
        fallback={
          <p class="align-review-running" role="status">
            <span class="live-dot" aria-hidden="true" />
            <span>
              Plan review in progress — the alignment may change; it shows once the review finishes.
              <Show when={props.doc.review?.plan?.model}>
                {(m) => <span class="align-review-model"> · {m()}</span>}
              </Show>
            </span>
          </p>
        }
      >
        <AlignDocBody doc={props.doc} answer={answer()} />
        <Show when={answer() || review()}>
          <div class="card-foot align-doc-foot">
            <Show when={answer()}>
              {(a) => (
                <>
                  <button
                    type="button"
                    class="button button-sm"
                    aria-disabled={goBlocked() ? "true" : undefined}
                    aria-describedby={hintId}
                    title={goBlocked() ?? undefined}
                    onClick={() => !goBlocked() && a().goWithRecommendations(props.doc.id)}
                  >
                    Go With Recommendations
                  </button>
                  <span class="align-doc-foot-hint" id={hintId}>
                    {goBlocked() ?? "Or pick some answers and type the rest below."}
                  </span>
                </>
              )}
            </Show>
            {/* Adversarial review (§chat.alignment-review/card): its phase's button while that phase
                is missing or skipped, else its verdict line; a click only sends a message. */}
            <Show when={reviewButton()}>
              {(b) => (
                <button
                  type="button"
                  class="button button-sm align-review-button"
                  aria-disabled={reviewBlocked() ? "true" : undefined}
                  title={reviewBlocked() ?? undefined}
                  onClick={() => !reviewBlocked() && ctx?.requestReview?.(props.doc.id, b().phase)}
                >
                  {b().label}
                </button>
              )}
            </Show>
            <Show when={reviewVerdict()}>{(text) => <span class="align-doc-foot-hint align-review-verdict">{text()}</span>}</Show>
            <Show when={reviewButton() && !answer() && reviewBlocked()}>
              <span class="align-doc-foot-hint">{reviewBlocked()}</span>
            </Show>
            {/* What a review is, on its own line under the button. */}
            <Show when={reviewButton()}>
              <span class="align-doc-foot-hint align-review-about">{REVIEW_ABOUT}</span>
            </Show>
          </div>
        </Show>
      </Show>
    </article>
  );
}

/**
 * One card body's links (§chat.alignment/card): at most one link chip's popover open, the approach
 * step it lights while open, and the questions a waits-on chip jumps to.
 */
interface AlignLinks {
  /** The open chip's key, else null. */
  open(): string | null;
  /** Opens the chip `key` (lighting step `lights`, if any), or with null closes the open one. */
  setOpen(key: string | null, lights?: string): void;
  /** The approach step lit by the open chip, else null. */
  lit(): string | null;
  /** Records question `id`'s row, the jump target. */
  question(id: string, el: HTMLElement): void;
  /** Closes the open chip, scrolls question `id` into view, focuses it and highlights it briefly. */
  goTo(id: string): void;
}
const AlignLinksContext = createContext<AlignLinks | null>(null);

/** How long a jumped-to question stays highlighted. */
const FLASH_MS = 1600;

function createAlignLinks(): AlignLinks {
  const [open, setOpenKey] = createSignal<string | null>(null);
  const [lit, setLit] = createSignal<string | null>(null);
  const questions = new Map<string, HTMLElement>();
  let flash: ReturnType<typeof setTimeout> | undefined;
  let flashed: HTMLElement | undefined;
  const unflash = () => {
    if (flash !== undefined) clearTimeout(flash);
    flashed?.removeAttribute("data-flash");
    flash = flashed = undefined;
  };
  onCleanup(unflash);
  return {
    open,
    lit,
    setOpen(key, lights) {
      setOpenKey(key);
      setLit(key === null ? null : (lights ?? null));
    },
    question(id, el) {
      questions.set(id, el);
    },
    goTo(id) {
      setOpenKey(null);
      setLit(null);
      const el = questions.get(id);
      if (!el?.isConnected) return;
      unflash();
      // A folded section around it (an earlier revision opened in place, folded again) opens first.
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
      el.setAttribute("data-flash", "");
      flashed = el;
      flash = setTimeout(unflash, FLASH_MS);
    },
  };
}

/**
 * A link on the card: a small mono pill button that opens a small popover anchored to it — the
 * item's label and its full text, and whatever `children` add. One open per card; a second click,
 * a press outside, Escape or focus leaving close it, and Escape hands focus back to the chip. The
 * popover is a `popover="manual"` dialog in the top layer, placed inside the window (placeHelpCard).
 */
function LinkChip(props: {
  /** Unique in the card: which chip is open. */
  key: string;
  /** The chip's text: "f1", "waits on q2". */
  text: string;
  /** The popover's heading and the chip's accessible name: "Finding f1". */
  label: string;
  /** The item's full text. */
  body: string;
  tone?: "warn";
  /** The approach step to light while open. */
  lights?: string;
  children?: JSX.Element;
}) {
  const links = useContext(AlignLinksContext);
  const id = `align-link-${++seq}`;
  let button!: HTMLButtonElement;
  let card!: HTMLDivElement;
  const isOpen = () => links?.open() === props.key;
  const close = (refocus: boolean) => {
    if (!isOpen()) return;
    links?.setOpen(null);
    if (refocus) button.focus();
  };
  const place = () => {
    const at = placeHelpCard(button.getBoundingClientRect(), card.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
    card.style.setProperty("--align-link-top", `${at.top}px`);
    card.style.setProperty("--align-link-left", `${at.left}px`);
  };
  createEffect(() => {
    if (!isOpen()) {
      if (card?.isConnected && card.matches(":popover-open")) card.hidePopover();
      return;
    }
    if (!card.matches(":popover-open")) card.showPopover();
    place();
    card.focus({ preventScroll: true });
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (t && (card.contains(t) || button.contains(t))) return;
      close(false);
    };
    addEventListener("pointerdown", onPointerDown, true);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    onCleanup(() => {
      removeEventListener("pointerdown", onPointerDown, true);
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    });
  });
  onCleanup(() => {
    if (isOpen()) links?.setOpen(null);
    if (card?.isConnected && card.matches(":popover-open")) card.hidePopover();
  });
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !isOpen()) return;
    e.preventDefault();
    e.stopPropagation();
    close(true);
  };
  return (
    <span class="align-link-anchor">
      <button
        ref={button}
        type="button"
        class={props.tone === "warn" ? "align-link align-link-warn" : "align-link"}
        aria-label={props.label}
        aria-haspopup="dialog"
        aria-expanded={isOpen() ? "true" : "false"}
        aria-controls={id}
        onClick={() => (isOpen() ? close(true) : links?.setOpen(props.key, props.lights))}
        onKeyDown={onEscape}
      >
        {props.text}
      </button>
      <div
        ref={card}
        id={id}
        class="popover align-link-pop"
        popover="manual"
        role="dialog"
        aria-labelledby={`${id}-label`}
        tabindex="-1"
        onKeyDown={onEscape}
        onFocusOut={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && !card.contains(next) && !button.contains(next)) close(false);
        }}
      >
        <p class="align-link-pop-label" id={`${id}-label`}>
          {props.label}
        </p>
        <p class="align-link-pop-text">
          <Inline text={props.body} />
        </p>
        {props.children}
      </div>
    </span>
  );
}

/** A question's links, under its ask and context: "based on f1 f3 · shapes a1 a4"; nothing when it has none. */
function AlignQuestionLinksRow(props: { q: AlignQuestionInfo; doc: Pick<AlignDocInfo, "findings" | "approach"> }) {
  const links = createMemo(() => questionLinks(props.doc, props.q));
  return (
    <Show when={hasLinks(links())}>
      <div class="align-q-links" role="group" aria-label={`${props.q.id} links`}>
        <Show when={links().basedOn.length > 0}>
          <span class="align-q-links-group">
            <span class="align-q-links-label">based on</span>
            <For each={links().basedOn}>{(f) => <LinkChip key={`${props.q.id}:${f.id}`} text={f.id} label={`Finding ${f.id}`} body={f.text} />}</For>
          </span>
        </Show>
        <Show when={links().basedOn.length > 0 && links().shapes.length > 0}>
          <span class="align-q-links-sep" aria-hidden="true">
            ·
          </span>
        </Show>
        <Show when={links().shapes.length > 0}>
          <span class="align-q-links-group">
            <span class="align-q-links-label">shapes</span>
            <For each={links().shapes}>
              {(a) => <LinkChip key={`${props.q.id}:${a.id}`} text={a.id} label={`Approach step ${a.id}`} body={a.text} lights={a.id} />}
            </For>
          </span>
        </Show>
      </div>
    </Show>
  );
}

/** A step's "waits on qN" chip: the open question's ask, and a button that jumps to it. */
function WaitsOnChip(props: { step: string; q: AlignWaitingQuestion }) {
  const links = useContext(AlignLinksContext);
  return (
    <LinkChip key={`${props.step}<${props.q.id}`} text={`waits on ${props.q.id}`} label={`Waits on ${props.q.id}: ${props.q.topic}`} body={props.q.ask} tone="warn">
      <div class="align-link-pop-foot">
        <button type="button" class="button button-sm" onClick={() => links?.goTo(props.q.id)}>
          Go To {props.q.id}
        </button>
      </div>
    </LinkChip>
  );
}

function AlignDocBody(props: { doc: AlignDocInfo; answer?: AlignAnswer | null }) {
  const sections = () => cardSections(props.doc);
  const links = createAlignLinks();
  const waits = createMemo(() => waitsOn(props.doc));
  return (
    <AlignLinksContext.Provider value={links}>
      <p class="align-doc-summary"><Inline text={props.doc.summary} /></p>
      <Show when={props.doc.visual}>{(v) => <AlignVisual visual={v()} />}</Show>
      <Show when={props.doc.phase === "dropped" && props.doc.droppedWhy}>
        <p class="align-doc-dropped">Dropped: <Inline text={props.doc.droppedWhy ?? ""} /></p>
      </Show>
      <AlignReviewLines doc={props.doc} />
      {/* The reading order is `cardSections`' own: the approach open between the summary and the
          questions, then the folded sections below the questions. */}
      <For each={sections().filter((s) => s.kind === "approach")}>{(s) => <AlignApproach section={s} waits={waits()} />}</For>
      {/* Technical notes, closed, right under the approach (§chat.alignment/card). */}
      <For each={sections().filter((s) => s.kind === "technical")}>{(s) => <AlignSection section={s} />}</For>
      <Show when={props.doc.questions.length > 0}>
        <ol class="align-questions" aria-label="Questions">
          <For each={props.doc.questions}>{(q) => <AlignQuestion q={q} doc={props.doc.id} answer={props.answer} links={props.doc} />}</For>
        </ol>
      </Show>
      <For each={sections().filter((s) => s.kind !== "approach" && s.kind !== "technical")}>{(s) => <AlignSection section={s} />}</For>
    </AlignLinksContext.Provider>
  );
}

/**
 * A visual on the card (§chat.alignment/visuals): drawn as the chat draws a `vis` fence in a reply —
 * the same figure, Source toggle and Copy — and, when its source doesn't parse, that source as a
 * code block with the chat's own one line saying so.
 */
function AlignVisual(props: { visual: AlignVisualInfo }) {
  return (
    <div class="align-visual">
      <Markdown text={visualFence(props.visual)} />
    </div>
  );
}

/** The review record, one line per recorded phase and each open blocker with its check (§chat.alignment-review/card). Only with the feature on. */
function AlignReviewLines(props: { doc: AlignDocInfo }) {
  const reviewOn = useReviewOn();
  const lines = () => (reviewOn() ? reviewLinesOf(props.doc) : []);
  return (
    <Show when={lines().length > 0}>
      <ul class="align-review" aria-label="Review">
        <For each={lines()}>
          {(l) => (
            <li class="align-review-line">
              <Chip tone={l.tone}>{reviewPhaseName(l.phase)}</Chip>
              <span class="align-review-text">
                {l.text}
                <Show when={l.model}>
                  <span class="align-review-model"> · {l.model}</span>
                </Show>
              </span>
              <Show when={l.open.length > 0}>
                <ul class="align-review-blockers">
                  <For each={l.open}>
                    {(b) => (
                      <li>
                        <span class="text-mono align-item-id">{b.id}</span> <Inline text={b.title} />
                        <span class="align-review-check">
                          Check: <code>{b.check}</code>
                        </span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** A field's text as plain words, for a truncated line's hover title. */
const plain = (text: string) => text.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/`([^`\n]+)`/g, "$1");

/**
 * Picking one answer to a lettered question: an alignment card's open question
 * (§chat.alignment/card) and the question data card (§chat.transcript-cards/data-cards) both pick
 * through it, so the two answer the same way. A pick is an option by index; the tick takes the
 * recommendation, and picking the option it names is the same answer.
 */
export interface QuestionPicker {
  /** Why picking can't happen here (the hover title, and the controls disabled), else null. */
  blocked(): string | null;
  /** The option picked, by index, else undefined. */
  picked(): number | undefined;
  /** Picks option `index`, or with null clears the pick. */
  pick(index: number | null): void;
  /** Whether the recommendation is taken. */
  ticked(): boolean;
  tick(on: boolean): void;
}

/**
 * A question's lettered options and its recommendation line: read-only rows, or, with a picker,
 * rows to pick (the whole row the target, a visually hidden radio) and the recommendation as a
 * checkbox's label. The alignment card's questions and the question data card draw with it.
 */
export function QuestionChoices(props: {
  id: string;
  options?: { label: string; tradeoff?: string }[];
  recommendation?: AlignQuestionInfo["recommendation"];
  picker: QuestionPicker | null;
}) {
  const radioName = `align-q-${++seq}`;
  const rec = () => (props.recommendation ? recommendedOption({ options: props.options as AlignQuestionInfo["options"], recommendation: props.recommendation }) : undefined);
  const recLine = (r: AlignQuestionInfo["recommendation"]) => (
    <>
      <span class="align-q-line">
        <span class="align-q-kicker">Recommended</span>
        <Show when={rec() !== undefined} fallback={<strong><Inline text={r.choice} /></strong>}>
          <span class="text-mono align-q-letter">{optionLetter(rec()!)}</span> — <strong><Inline text={props.options![rec()!]!.label} /></strong>
        </Show>
      </span>
      <span class="align-q-desc"><Inline text={r.why} /></span>
    </>
  );
  return (
    <>
      <Show when={props.options?.length}>
        <ol class="align-q-options" aria-label="Options">
          <For each={props.options}>
            {(o, i) => {
              const text = () => (
                <span>
                  <strong class="align-q-line"><Inline text={o.label} /></strong>
                  <span class="align-q-desc"><Inline text={o.tradeoff ?? ""} /></span>
                </span>
              );
              return (
                <li>
                  {/* On an answerable card an open question's option is a radio's label: the whole
                      row is the target, picked it takes the selection tint and accent edge, and a click on the picked one
                      clears it. */}
                  <Show
                    when={props.picker}
                    fallback={
                      <>
                        <span class="text-mono align-q-letter">{optionLetter(i())}</span>
                        {text()}
                      </>
                    }
                  >
                    {(a) => {
                      const on = () => a().picked() === i();
                      return (
                        <label class="align-q-pick" title={a().blocked() ?? undefined}>
                          <input
                            type="radio"
                            class="visually-hidden"
                            name={radioName}
                            checked={on()}
                            disabled={!!a().blocked()}
                            aria-label={`Answer ${props.id} with ${optionLetter(i())}: ${plain(o.label)}`}
                            onClick={(e) => {
                              a().pick(on() ? null : i());
                              e.currentTarget.checked = on();
                            }}
                          />
                          <span class="text-mono align-q-letter" aria-hidden="true">{optionLetter(i())}</span>
                          {text()}
                        </label>
                      );
                    }}
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>
      </Show>
      {/* An open question on an answerable card: the recommendation is the checkbox's label, so
          the whole line is the target and what it takes is what it says. */}
      <Show when={props.recommendation}>
        {(r) => (
          <Show when={props.picker} fallback={<p class="align-q-rec">{recLine(r())}</p>}>
            {(a) => (
              <label class="toggle align-q-rec align-q-take" title={a().blocked() ?? undefined}>
                <input type="checkbox" checked={a().ticked()} disabled={!!a().blocked()} onChange={(e) => a().tick(e.currentTarget.checked)} />
                <span class="toggle-box" />
                <span>
                  <span class="visually-hidden">Take the recommendation for {props.id}. </span>
                  {recLine(r())}
                </span>
              </label>
            )}
          </Show>
        )}
      </Show>
    </>
  );
}

function AlignQuestion(props: { q: AlignQuestionInfo; doc: string; answer?: AlignAnswer | null; links: Pick<AlignDocInfo, "findings" | "approach"> }) {
  const linkState = useContext(AlignLinksContext);
  const state = () => questionStateOf(props.q);
  const chip = () => QUESTION_CHIP[state()];
  const take = () => (state() === "open" ? props.answer : null);
  /** The alignment's answer context, as this question's picker. */
  const picker = createMemo((): QuestionPicker | null => {
    const a = take();
    if (!a) return null;
    return {
      blocked: () => a.tickBlocked(),
      picked: () => a.pickedOption(props.doc, props.q.id),
      pick: (index) => a.pick(props.doc, props.q.id, index),
      ticked: () => a.picked(props.doc, props.q.id),
      tick: (on) => a.toggle(props.doc, props.q.id, on),
    };
  });
  const stakes = () => {
    if (state() !== "open" || !props.answer?.triage) return null;
    const rev = props.answer.current(props.doc)?.rev;
    const t = rev === undefined ? undefined : props.answer.triage(props.doc, rev);
    const st = t?.stakes[props.q.id];
    return t && st ? stakesChip(st, t) : null;
  };
  const by = (d: NonNullable<AlignQuestionInfo["decision"]>) => (d.by === "user" ? "you" : "accepted recommendation");
  // The outcome: under an opened fold in full, and in its folded summary as one truncated line.
  const outcome = () => {
    const d = props.q.decision;
    if (d) return { label: "Decided:", text: d.text, by: by(d) };
    const x = props.q.dropped;
    return x ? { label: "Dropped:", text: x.why, by: undefined } : undefined;
  };
  const outcomeLine = () => (
    <Show when={outcome()}>
      {(o) => (
        <>
          <span class="align-q-label">{o().label}</span> <Inline text={o().text} />
          <Show when={o().by}>
            <span class="align-q-by"> · {o().by}</span>
          </Show>
        </>
      )}
    </Show>
  );
  const head = (fold: boolean) => (
    <>
      <Show when={fold}>
        <Icon name="chevron-right" small class="icon-twist" />
      </Show>
      <span class="text-mono align-q-id">{props.q.id}</span>
      <strong class="align-q-topic" title={fold ? props.q.topic : undefined}>
        {props.q.topic}
      </strong>
      <Show when={!fold}>
        <Chip tone={chip().tone}>{chip().label}</Chip>
      </Show>
      {/* The question's stakes, guessed per card version (§app.decisions/align-triage): open questions only. */}
      <Show when={!fold && stakes()}>
        {(c) => (
          <span class={`chip align-q-stakes ${c().tone}`} title={c().title}>
            <i class="chip-dot" />
            {c().text}
          </span>
        )}
      </Show>
      <Show when={fold && outcome()}>
        {(o) => (
          <span class="align-q-outcome" title={`${o().label} ${plain(o().text)}${o().by ? ` · ${o().by}` : ""}`}>
            {outcomeLine()}
          </span>
        )}
      </Show>
      {/* A folded row's chip closes the line, at its right end. */}
      <Show when={fold}>
        <span class="align-q-end">
          <Chip tone={chip().tone}>{chip().label}</Chip>
        </span>
      </Show>
    </>
  );
  const body = () => (
    <>
      <p class="align-q-ask"><Inline text={props.q.ask} /></p>
      <Show when={props.q.context}>
        <p class="align-q-context"><Inline text={props.q.context ?? ""} /></p>
      </Show>
      <AlignQuestionLinksRow q={props.q} doc={props.links} />
      <Show when={props.q.visual}>{(v) => <AlignVisual visual={v()} />}</Show>
      <QuestionChoices id={props.q.id} options={props.q.options} recommendation={props.q.recommendation} picker={picker()} />
    </>
  );
  // An open question is what the user answers, so it stays whole; a settled one folds to one line
  // (its head and outcome, truncated) and opens to the ask, options and recommendation it was
  // settled from, then its outcome in full.
  return (
    <li class="align-q" data-state={state()} ref={(el) => linkState?.question(props.q.id, el)}>
      <Show
        when={state() !== "open"}
        fallback={
          <>
            <p class="align-q-head">{head(false)}</p>
            {body()}
          </>
        }
      >
        <details class="align-q-fold">
          <summary class="align-q-head align-q-summary">{head(true)}</summary>
          <div class="align-q-body">
            {body()}
            <p class="align-q-decision">{outcomeLine()}</p>
          </div>
        </details>
      </Show>
    </li>
  );
}

/** The approach: the plan the user reads first, between the summary and the questions, open when
    the card renders and still a disclosure. Steps number by their stable ids only (a1, a2…), each
    in a narrow column of its own with no list marker, so wrapped text aligns. */
function AlignApproach(props: { section: AlignCardSection; waits: Record<string, AlignWaitingQuestion[]> }) {
  const links = useContext(AlignLinksContext);
  return (
    <Show when={props.section.items.length > 0}>
      <details class="disclosure align-section align-approach" open>
        <summary class="disclosure-summary align-approach-summary">
          <Icon name="chevron-right" small class="icon-twist" />
          <span class="align-approach-label">{props.section.label}</span> · <span class="text-num">{props.section.items.length}</span>
        </summary>
        <div class="disclosure-body">
          <ul class="align-list align-approach-list">
            <For each={props.section.items}>
              {(item) => (
                <li data-lit={links?.lit() === item.id ? "" : undefined}>
                  <span class="text-mono align-item-id">{item.id}</span>
                  <span class="align-approach-text">
                    <Inline text={item.body} />
                    {/* The open questions whose answer shapes this step, at the end of its text. */}
                    <Show when={props.waits[item.id]}>
                      {(qs) => (
                        <span class="align-waits">
                          <For each={qs()}>{(q) => <WaitsOnChip step={item.id} q={q} />}</For>
                        </span>
                      )}
                    </Show>
                  </span>
                </li>
              )}
            </For>
          </ul>
        </div>
      </details>
    </Show>
  );
}

function AlignSection(props: { section: AlignCardSection }) {
  // Technical notes read like the approach they sit under: the id in its own column, the text in one.
  const columns = () => props.section.kind === "technical";
  const list = () => (
    <For each={props.section.items}>
      {(item) => (
        <li>
          <Show when={columns()} fallback={<><span class="text-mono align-item-id">{item.id}</span> <Inline text={item.body} /></>}>
            <span class="text-mono align-item-id">{item.id}</span>
            <span class="align-approach-text"><Inline text={item.body} /></span>
          </Show>
        </li>
      )}
    </For>
  );
  return (
    <Show when={props.section.items.length > 0}>
      <details class={columns() ? "disclosure align-section align-technical" : "disclosure align-section"}>
        <summary class="disclosure-summary">
          <Icon name="chevron-right" small class="icon-twist" />
          {props.section.label} · <span class="text-num">{props.section.items.length}</span>
        </summary>
        <div class="disclosure-body">
          <ul class={columns() ? "align-list align-approach-list" : "align-list"}>{list()}</ul>
        </div>
      </details>
    </Show>
  );
}
