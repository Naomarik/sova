/**
 * The place between the search field and the session list, filled by extensions (src/lib/list-top.ts): tabs, menus,
 * buttons, status text and the person menu, all Sova's own markup over an answer already checked, then each extension's
 * drawn area (ListTopView), then Sova's own line about what the filter hides. Only mounted while an extension has
 * something there. The numbers and sentences are the pane's (src/lib/list-top-words.ts): an extension can't word them.
 */
import { createEffect, createSignal, createUniqueId, ErrorBoundary, Index, lazy, on, onCleanup, Show, Suspense } from "solid-js";
import type { ListTop as ListTopObject } from "../lib/list-top-door";
import type { TopCounts } from "../lib/list-top-filter";
import type { TopControl, TopPlace } from "../lib/list-top";
import { drawingFailed, listTopViewSupported, viewHeightCss } from "../lib/list-top-view";
import { ForKey } from "../lib/for-key";
import { createPopoverMenu } from "../lib/popover-menu";
import { refusedSentence, refusedWords, RUN_DONE_MS, RUN_WAIT_MS, staleWords, tabAfter, waitingWords } from "../lib/list-top-words";
import { announce } from "../lib/ui-state";
import { PersonMenu } from "./ListPlace";
import { Icon } from "./ui";
import "../list-top.css";

/** Its code comes only with the first drawing. */
const ListTopView = lazy(() => import("./ListTopView"));

/** What broke goes to whoever builds it; the page keeps everything round it. */
const caught = (what: string) => (err: unknown) => {
  console.error(`[extensions] ${what} at the top of the session list:`, err);
  return null;
};

type Choice = Extract<TopControl, { kind: "tabs" | "menu" }>;
type Action = Extract<TopControl, { kind: "button" }>;
type Line = Extract<TopControl, { kind: "status" }>;

interface ListTopProps {
  top: ListTopObject;
  counts: TopCounts;
  onPerson(id: string | null): void;
  /** Sova's line about what the filter hides, or null; `offer`: Show All would bring something back. */
  line: { text: string; offer: boolean } | null;
  onShowAll(): void;
  /** The element the tabs switch: the session list. */
  listId: string;
}

export function ListTop(props: ListTopProps) {
  let box!: HTMLDivElement;
  /** Drawn areas share a quarter of the window. */
  const areas = () => props.top.places().filter((p) => p.view).length;
  const showAll = () => {
    props.onShowAll();
    // The line goes with its button: focus stays in the place instead of falling to the page.
    queueMicrotask(() => {
      if (!box.contains(document.activeElement)) box.querySelector<HTMLElement>('[role="tab"][tabindex="0"], button, a')?.focus();
    });
  };
  return (
    <div ref={box} class="list-top">
      <div class="list-top-places">
        <ForKey each={props.top.places()} by={(p) => p.id}>
          {(p) => (
            <ErrorBoundary fallback={caught(`${p().title}'s controls`)}>
              <Place {...props} place={p()} areas={areas()} />
            </ErrorBoundary>
          )}
        </ForKey>
      </div>
      <Show when={props.line}>
        {(line) => (
          <p class="list-top-hidden">
            <span>{line().text}</span>
            <Show when={line().offer}>
              <button type="button" class="list-top-all" onClick={showAll}>
                Show All
              </button>
            </Show>
          </p>
        )}
      </Show>
    </div>
  );
}

/** A command's question before it runs, with the words of its yes, or what Sova has to say about the last run. */
type Note = { command: string; question: string; yes: string; answer(yes: boolean): void } | { text: string; tone: "muted" | "error" };

function Place(props: ListTopProps & { place: TopPlace; areas: number }) {
  const [note, setNoteSignal] = createSignal<Note | null>(null);
  const [running, setRunning] = createSignal<string | null>(null);
  let alive = true;
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  let goneTimer: ReturnType<typeof setTimeout> | undefined;
  const asking = () => {
    const n = note();
    return n && "question" in n ? n : null;
  };
  const said = () => {
    const n = note();
    return n && "text" in n ? n : null;
  };
  /** A question that goes without its yes is a no. */
  const setNote = (n: Note | null) => {
    const open = asking();
    clearTimeout(goneTimer);
    setNoteSignal(n);
    if (open && open !== n) open.answer(false);
  };
  onCleanup(() => {
    alive = false;
    clearTimeout(waitTimer);
    clearTimeout(goneTimer);
    asking()?.answer(false);
  });
  const say = (text: string, tone: "muted" | "error") => {
    setNote({ text, tone });
    announce(text);
  };
  const choose = (control: string, option: { id: string; label: string }) => {
    if (props.top.choose(props.place.id, control, option.id)) setNote(null);
    else say(refusedSentence(option.label), "muted");
  };
  const buttons = () => props.place.lines.flat().filter((c): c is Action => c.kind === "button" && !!c.run);
  /** The question a command asks first: the pressed button's own, else the one any of its buttons asks, drawn or not, so a
      drawing can't go round it. */
  const questionOf = (command: string, from?: Action) => from?.confirm ?? props.place.confirms[command];
  /** One of the extension's commands, its button's or its drawing's: one at a time, its question first, and its end said here. */
  const run = async (command: string, from?: Action): Promise<{ ok: boolean; reason?: "busy" | "declined" }> => {
    const waiting = () => say(waitingWords(props.place.title), "muted");
    if (running()) {
      waiting();
      return { ok: false, reason: "busy" };
    }
    const button = from ?? buttons().find((b) => b.run === command);
    const question = questionOf(command, from);
    if (question && !(await new Promise<boolean>((answer) => setNote({ command, question, yes: button?.label ?? "Run", answer })))) return { ok: false, reason: "declined" };
    if (!alive || running()) return { ok: false, reason: alive ? "busy" : "declined" };
    setNote(null);
    setRunning(button?.key ?? command);
    waitTimer = setTimeout(waiting, RUN_WAIT_MS);
    const end = await props.top.run(props.place.id, command);
    clearTimeout(waitTimer);
    if (alive) {
      setRunning(null);
      say(end.text, end.ok ? "muted" : "error");
      // A good end needs nothing from you, so it goes by itself; what went wrong stays until you have read it.
      if (end.ok) goneTimer = setTimeout(() => setNote(null), RUN_DONE_MS);
    }
    return { ok: end.ok };
  };
  // A new answer may have taken the command its question is about, or changed what it asks.
  createEffect(
    on(
      () => props.place.lines,
      () => {
        const a = asking();
        if (a && props.place.confirms[a.command] !== a.question && !buttons().some((b) => b.run === a.command && b.confirm === a.question)) setNote(null);
      },
      { defer: true },
    ),
  );

  return (
    <section class="list-top-place" aria-label={props.place.title} title={`From ${props.place.title}`}>
      <Index each={props.place.lines}>
        {(line) => (
          <div class="list-top-line">
            <ForKey each={line()} by={(c) => c.key}>
              {(c) => (
                <>
                  <Show when={c().kind === "tabs" && (c() as Choice)}>
                    {(t) => <Tabs control={t()} listId={props.listId} count={(o) => props.counts(props.place.id, t().id, o)} onChoose={(o) => choose(t().id, o)} />}
                  </Show>
                  <Show when={c().kind === "menu" && (c() as Choice)}>
                    {(m) => <Menu control={m()} count={(o) => props.counts(props.place.id, m().id, o)} onChoose={(o) => choose(m().id, o)} />}
                  </Show>
                  <Show when={c().kind === "people" && (c() as Extract<TopControl, { kind: "people" }>)}>
                    {(p) => <PersonMenu declaration={p().declaration} value={p().person} onChange={props.onPerson} />}
                  </Show>
                  <Show when={c().kind === "button" && (c() as Action)}>
                    {(b) => <ActionButton control={b()} busy={running() === b().key} onPress={() => void run(b().run!, b())} />}
                  </Show>
                  <Show when={c().kind === "status" && (c() as Line)}>{(s) => <Status control={s()} />}</Show>
                </>
              )}
            </ForKey>
          </div>
        )}
      </Index>
      <Show when={asking()}>
        {(q) => (
          <Confirm
            question={q().question}
            yes={q().yes}
            onYes={() => {
              const { answer } = q();
              setNoteSignal(null);
              answer(true);
            }}
            onNo={() => setNote(null)}
          />
        )}
      </Show>
      <Show when={said()}>
        {(n) => (
          <p class="list-top-note" classList={{ "list-top-note-error": n().tone === "error" }}>
            <span>{n().text}</span>
            <Show when={!running()}>
              <button type="button" class="button button-icon button-ghost" aria-label="Dismiss" title="Dismiss" onClick={() => setNote(null)}>
                <Icon name="close" small />
              </button>
            </Show>
          </p>
        )}
      </Show>
      <Show when={props.place.stale}>
        <p class="list-top-note">{staleWords(props.place.title)}</p>
      </Show>
      <Show when={listTopViewSupported() && props.place.view}>
        {(v) => (
          // Its own boundary: an area whose code can't be loaded, or that breaks, leaves the controls and their filter usable.
          <ErrorBoundary
            fallback={(err) => {
              caught(`${props.place.title}'s drawing`)(err);
              return <p class="list-top-note">{drawingFailed(props.place.title)}</p>;
            }}
          >
            <Suspense fallback={<div style={{ height: viewHeightCss(v().height, props.areas) }} />}>
              <ListTopView place={props.place} areas={props.areas} choose={(control, option) => props.top.choose(props.place.id, control, option)} run={(command) => run(command)} />
            </Suspense>
          </ErrorBoundary>
        )}
      </Show>
    </section>
  );
}

const Count = (props: { n: number | null }) => (
  <Show when={props.n !== null}>
    <span class="list-top-count text-num">{props.n}</span>
  </Show>
);

/** One choice as a strip: arrows, Home and End move and choose, and Tab leaves it. */
function Tabs(props: { control: Choice; listId: string; count(option: string): number | null; onChoose(o: Choice["options"][number]): void }) {
  let strip!: HTMLDivElement;
  const tabs = () => [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
  // The chosen tab stays in sight in a strip wider than the pane, without moving anything around it.
  const reveal = () => {
    const el = tabs()[props.control.options.findIndex((o) => o.id === props.control.chosen)];
    if (!el) return;
    const a = strip.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (b.left < a.left) strip.scrollLeft += b.left - a.left;
    else if (b.right > a.right) strip.scrollLeft += b.right - a.right;
  };
  createEffect(on(() => `${props.control.chosen}\n${props.control.options.length}`, () => queueMicrotask(() => strip.isConnected && reveal())));
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const at = tabs().indexOf(document.activeElement as HTMLElement);
    const to = at < 0 ? null : tabAfter(e.key, at, props.control.options.map((o) => !o.refused));
    if (to === null) return;
    e.preventDefault();
    props.onChoose(props.control.options[to]!);
    tabs()[to]?.focus({ preventScroll: true });
  };
  return (
    <div ref={strip} class="tabs list-top-tabs" role="tablist" aria-label={props.control.label} onKeyDown={onKeyDown}>
      <ForKey each={props.control.options} by={(o) => o.id}>
        {(o) => {
          const on = () => props.control.chosen === o().id;
          return (
            <button
              type="button"
              role="tab"
              class="list-top-tab"
              aria-selected={on() ? "true" : "false"}
              aria-controls={props.listId}
              aria-disabled={o().refused ? "true" : undefined}
              title={o().refused ? refusedWords : undefined}
              tabindex={on() ? 0 : -1}
              onClick={() => !on() && props.onChoose(o())}
            >
              <span class="list-top-text">{o().label}</span> <Count n={o().refused ? null : props.count(o().id)} />
            </button>
          );
        }}
      </ForKey>
    </div>
  );
}

/** One choice as a menu, for many options or a second condition: the trigger says what is chosen. */
function Menu(props: { control: Choice; count(option: string): number | null; onChoose(o: Choice["options"][number]): void }) {
  let trigger!: HTMLButtonElement;
  let menu!: HTMLDivElement;
  const id = createUniqueId();
  const current = () => props.control.options.find((o) => o.id === props.control.chosen);
  const m = createPopoverMenu({
    trigger: () => trigger,
    menu: () => menu,
    startAt: () => props.control.options.findIndex((o) => o.id === props.control.chosen),
  });
  return (
    <div class="list-top-menu">
      <button
        ref={trigger}
        type="button"
        class="list-top-trigger"
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={m.open() ? "true" : "false"}
        aria-label={`${props.control.label}: ${current()?.label ?? ""}`}
        onClick={() => (m.open() ? m.closeMenu() : m.openMenu())}
      >
        <span class="list-top-text">{current()?.label}</span>
        <Icon name="chevron-down" small />
      </button>
      <div ref={menu} id={id} class="model-menu action-menu person-menu-panel" popover="auto" onKeyDown={m.onKeyDown} onToggle={m.onToggle}>
        <div class="model-menu-list" role="menu" aria-label={props.control.label}>
          <ForKey each={props.control.options} by={(o) => o.id}>
            {(o) => (
              <div
                class="popover-item"
                classList={{ "popover-item-detail": !!o().refused }}
                role="menuitemradio"
                aria-checked={props.control.chosen === o().id ? "true" : "false"}
                aria-disabled={o().refused ? "true" : undefined}
                tabindex={-1}
                onClick={() => !o().refused && m.choose(() => props.onChoose(o()))}
              >
                <Icon name="check" small class="popover-item-check" />
                <span class="popover-item-text">
                  <span class="popover-item-label list-top-text">{o().label}</span>
                  <Show when={o().refused}>
                    <span class="popover-item-desc">{refusedWords}</span>
                  </Show>
                </span>
                <span class="popover-item-end">
                  <Count n={o().refused ? null : props.count(o().id)} />
                </span>
              </div>
            )}
          </ForKey>
        </div>
      </div>
    </div>
  );
}

function ActionButton(props: { control: Action; busy: boolean; onPress(): void }) {
  const body = () => (
    <>
      <Show when={props.control.icon}>{(i) => <Icon name={i()} small />}</Show>
      <span class="list-top-text">{props.control.label}</span>
    </>
  );
  return (
    <Show
      when={props.control.href}
      fallback={
        <button type="button" class="button button-sm list-top-button" aria-busy={props.busy ? "true" : undefined} onClick={() => props.onPress()}>
          {body()}
        </button>
      }
    >
      {(href) => (
        <a class="button button-sm list-top-button" href={href()}>
          {body()}
        </a>
      )}
    </Show>
  );
}

/** A dot in the tone and the words, never the tone alone. */
function Status(props: { control: Line }) {
  const body = () => (
    <>
      <i class="chip-dot" aria-hidden="true" />
      <span class="list-top-text">{props.control.text}</span>
    </>
  );
  const cls = () => `list-top-status list-top-status-${props.control.tone}`;
  return (
    <Show when={props.control.href} fallback={<p class={cls()} title={props.control.text}>{body()}</p>}>
      {(href) => (
        <a class={cls()} href={href()} title={props.control.text}>
          {body()}
        </a>
      )}
    </Show>
  );
}

/** A command's question, under the controls, with its button's own label as the yes. */
function Confirm(props: { question: string; yes: string; onYes(): void; onNo(): void }) {
  const before = document.activeElement as HTMLElement | null;
  const back = () => queueMicrotask(() => before?.isConnected && before.focus());
  const no = () => {
    props.onNo();
    back();
  };
  return (
    <div
      class="list-top-ask"
      role="group"
      aria-label={props.question}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        no();
      }}
    >
      <p>{props.question}</p>
      <button
        ref={(el) => queueMicrotask(() => el.focus())}
        type="button"
        class="button button-sm"
        onClick={() => {
          props.onYes();
          back();
        }}
      >
        <span class="list-top-text">{props.yes}</span>
      </button>
      <button type="button" class="button button-sm button-ghost" onClick={no}>
        Cancel
      </button>
    </div>
  );
}
