/**
 * The page's side of the top of the session list (lib/list-top, extension contract 25): asking the
 * extensions whose offers name `list-top`, remembering their last answers and the person's choices in this
 * browser, and the one object the pane draws from. Made once, by App.
 *
 * Unlike the row and list places' lane (row-place.ts), a slow extension is never muted: its last controls and
 * filter stay, marked as old after TOP_STALE_AFTER misses, and it is asked again ever more slowly. They go when the
 * extension list says it is stopped, off or removed, when the person hides it here, when it answers that it has
 * nothing to show, and after TOP_MALFORMED_MAX answers in a row that aren't one.
 *
 * With no extension naming `list-top` it costs nothing: no request, no timer, no row looked at.
 */
import { batch, createContext, createEffect, createMemo, createSignal, on, onCleanup, untrack, type Accessor } from "solid-js";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
import { offersPlace, screenPath } from "../../shared/extension-offers";
import { labelsLanded, onLabelsAsk, onLabelsLanded, readsPair, setTopLabelsAsk } from "./labels-ask";
import { effectivePersonFilter, listPlaceMuted, validateListAnswer, type ListDeclaration, type ListPlace } from "./list-place";
import { freeOption, pairsOf, resolveTop, TOP_ANSWER_MAX_BYTES, TOP_PLACES_MAX, validateListTopAnswer, type AnswerChoice, type ListTopAnswer, type TopAnswered, type TopExtension, type TopPlace } from "./list-top";
import { countTop, readTop, type TopCounts, type TopRead } from "./list-top-filter";
import { runExtCommand } from "./menu-place";
import { createSlotPolicy, readCappedJson, SLOT_TIMEOUT_MS, type SlotPolicy, type SlotStorage } from "./reply-slot";
import type { RowClock } from "./row-place";

/** Where the person's switch for the place is kept, per extension. */
export const LIST_TOP_OFF_KEY = "sova.list-top.off";
/** Where the last answers drawn are kept, and the person's choices. */
export const LIST_TOP_KEY = "sova:list-top";
export const LIST_TOP_CHOICE_KEY = "sova:list-top-choice";
/** The least time between two asks of one extension that a list change starts; the first wait after a miss too. */
export const TOP_ASK_MIN_MS = 10_000;
/** The longest wait between asks of one that doesn't answer. */
export const TOP_BACKOFF_MAX_MS = 5 * 60_000;
/** Misses in a row after which its controls are marked as old. */
export const TOP_STALE_AFTER = 3;
/** Answers in a row that aren't one, after which its controls and filter go. */
export const TOP_MALFORMED_MAX = 3;

export type { TopCounts, TopRead };

/** What the pane reads and does with the top of the list. */
export interface ListTop {
  /** What is drawn, at most two, in order. Empty: draw nothing. */
  places(): readonly TopPlace[];
  /** Extensions with something to draw that two others leave no room for. */
  waiting(): readonly { id: string; title: string }[];
  /** A filter is in force: an option that shows only some sessions, or a person chosen up here. */
  active(): boolean;
  /** The person menu stands up here: the foot has none, also while a `when` hides this one. */
  peopleAtTop(): boolean;
  /** Choose an option of a control that is drawn; false when it isn't, or the option can't be chosen. */
  choose(ext: string, control: string, option: string): boolean;
  /** Every tabs and menu control on its first option that shows all, and the person menu up here on Everyone. */
  showAll(): void;
  /** Run one of the extension's own commands, then ask for its answer again. `text` is what to tell the person. */
  run(ext: string, command: string): Promise<{ ok: boolean; text: string }>;
  /** The pool's rows through the filter. `archivedUnread`: archived rows the page hasn't read yet. Read in a memo. */
  read(pool: readonly SessionSummary[], o: { selected?: string | null; archivedUnread: number }): TopRead;
  /** Each option's number over the same pool. Read in a memo of its own: it doesn't move with a choice. */
  counts(pool: readonly SessionSummary[]): TopCounts;
}

/** Nothing at the top, ever: outside the provider, and the whole page while no extension names the place. */
export const NO_LIST_TOP: ListTop = {
  places: () => [],
  waiting: () => [],
  active: () => false,
  peopleAtTop: () => false,
  choose: () => false,
  showAll: () => {},
  run: async () => ({ ok: false, text: "" }),
  read: (pool) => ({ rows: pool, passes: () => true, hides: false, hidden: { open: 0, archived: 0 }, keptOpen: false }),
  counts: () => () => null,
};

/** The page's list top, handed down from App to the pane. */
export const ListTopContext = createContext<ListTop>(NO_LIST_TOP);

const storage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The person's switch for the whole page. Nothing here is ever muted. */
export const listTopPolicy = createSlotPolicy(storage(), LIST_TOP_OFF_KEY);
const [policyVersion, setPolicyVersion] = createSignal(0);
listTopPolicy.subscribe(() => setPolicyVersion((v) => v + 1));
/** The person hid one extension's controls here, reactive. */
export const listTopOff = (id: string): boolean => (policyVersion(), listTopPolicy.isOff(id));

/** The extensions that may have the place, in manifest order: running, or only too slow for their health check. */
export function listTopExtensions(list: readonly ExtensionInfo[] | undefined): TopExtension[] {
  const out: TopExtension[] = [];
  for (const e of list ?? [])
    if ((e.status === "ok" || e.slow) && offersPlace(e.offers, "list-top")) out.push({ id: e.id, title: e.title, commands: (e.offers?.commands ?? []).map((c) => c.name), page: e.page !== false, ...(e.changed ? { changed: true as const } : {}) });
  return out;
}
const sameExtensions = (a: readonly TopExtension[], b: readonly TopExtension[]): boolean => a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

// ---- asking ------------------------------------------------------------------------------------

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** An answer that arrived and isn't one: a strike, where anything else is only slow. */
class Malformed extends Error {}

/** GET /ext/<id>/api/screens/list-top, through the proxy (which strips Sova's token). No query: per list. */
async function askTop(fetch: Fetch, id: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`/ext/${encodeURIComponent(id)}${screenPath("list-top")}`, { signal, headers: { accept: "application/json" }, credentials: "same-origin" });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  try {
    return await readCappedJson(res, TOP_ANSWER_MAX_BYTES);
  } catch (err) {
    if (signal.aborted) throw err;
    if (err instanceof SyntaxError || (err instanceof Error && err.message === "too large")) throw new Malformed(err.message);
    throw err;
  }
}

/** What the page holds of one extension. */
interface Held {
  ext: TopExtension;
  answer: ListTopAnswer | null;
  /** The answer as it came, to keep for the next load and to tell a new one by. */
  raw: string | null;
  /** The first ask of this page is over, whatever came of it. */
  heard: boolean;
  misses: number;
  strikes: number;
  lastAsk: number;
  out: AbortController | null;
  timer: unknown;
  /** The list changed since its last ask was sent. */
  dirty: boolean;
}

const PAGE_CLOCK: RowClock = { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>) };
const backoff = (fails: number): number => Math.min(TOP_BACKOFF_MAX_MS, TOP_ASK_MIN_MS * 2 ** (fails - 1));

/**
 * The asking, for every extension given: at once the first time, after a list change at most every TOP_ASK_MIN_MS, every
 * `refresh` seconds for one that is drawn, and after a miss ever more slowly. Only while `visible`. `changed` hears that what
 * an extension answered, or whether it is old, is another.
 */
export function createTopLane(opts: { fetch: Fetch; clock: RowClock; visible: () => boolean; drawn: (id: string) => boolean; changed: () => void; warn?: (text: string) => void }) {
  const { clock } = opts;
  const held = new Map<string, Held>();
  let stopped = false;

  const stopTimer = (h: Held) => {
    if (h.timer !== undefined) clock.clearTimeout(h.timer);
    h.timer = undefined;
  };
  /** When its next ask is due, or null: nothing to wait for. */
  const dueAt = (h: Held): number | null => {
    const fails = h.misses + h.strikes;
    if (fails) return h.lastAsk + backoff(fails);
    const refresh = h.answer?.refresh && opts.drawn(h.ext.id) ? h.lastAsk + h.answer.refresh * 1000 : null;
    const list = h.dirty ? h.lastAsk + TOP_ASK_MIN_MS : null;
    return refresh === null ? list : list === null ? refresh : Math.min(refresh, list);
  };
  const plan = (h: Held) => {
    stopTimer(h);
    if (stopped || h.out || !opts.visible()) return;
    const at = h.heard ? dueAt(h) : clock.now();
    if (at === null) return;
    const wait = at - clock.now();
    if (wait <= 0) ask(h);
    else h.timer = clock.setTimeout(() => ((h.timer = undefined), ask(h)), wait);
  };
  const ask = (h: Held) => {
    if (stopped || held.get(h.ext.id) !== h) return;
    stopTimer(h);
    h.out?.abort();
    const ac = (h.out = new AbortController());
    h.lastAsk = clock.now();
    h.dirty = false;
    const timer = clock.setTimeout(() => ac.abort(), SLOT_TIMEOUT_MS);
    const aborted = new Promise<never>((_, fail) => ac.signal.addEventListener("abort", () => fail(new Error("aborted")), { once: true }));
    const over = (land: () => void) => {
      clock.clearTimeout(timer);
      // A newer ask took its place, or the extension left: dropped, uncounted.
      if (stopped || h.out !== ac) return;
      h.out = null;
      h.heard = true;
      land();
      opts.changed();
      plan(h);
    };
    const strike = () => {
      if (++h.strikes >= TOP_MALFORMED_MAX) h.answer = h.raw = null;
    };
    Promise.race([askTop(opts.fetch, h.ext.id, ac.signal), aborted]).then(
      (raw) =>
        over(() => {
          const v = validateListTopAnswer(raw, h.ext);
          const text = JSON.stringify(raw);
          if ((v.problems.length || v.malformed) && text !== h.raw) opts.warn?.(`${h.ext.id}: ${v.malformed ? "its answer for the top of the session list isn't one" : "left out at the top of the session list"}${v.problems.length ? `: ${v.problems.join("; ")}` : ""}`);
          h.misses = 0;
          if (v.malformed) return strike();
          h.strikes = 0;
          if (text === h.raw) return;
          h.raw = text;
          h.answer = v.answer.controls.length ? v.answer : null;
        }),
      (err) =>
        over(() => {
          if (!(err instanceof Malformed)) return void h.misses++;
          h.misses = 0;
          opts.warn?.(`${h.ext.id}: its answer for the top of the session list isn't one: ${err.message}`);
          strike();
        }),
    );
  };

  return {
    held: held as ReadonlyMap<string, Held>,
    /** The extensions to ask, in order; `kept` is last time's raw answer for one new here. */
    set(list: readonly TopExtension[], kept: (id: string) => string | undefined): void {
      const before = new Map(held);
      held.clear();
      for (const ext of list) {
        let h = before.get(ext.id);
        before.delete(ext.id);
        if (!h) h = { ext, answer: null, raw: null, heard: false, misses: 0, strikes: 0, lastAsk: -Infinity, out: null, timer: undefined, dirty: false };
        const raw = h.raw ?? kept(ext.id);
        // Checked again by what the extension is now: its commands, its page.
        if (raw !== undefined && (h.raw === null ? !h.heard : JSON.stringify(h.ext) !== JSON.stringify(ext))) {
          const v = readKept(raw, ext);
          h.answer = v;
          h.raw = v ? raw : null;
        }
        h.ext = ext;
        held.set(ext.id, h);
      }
      for (const h of before.values()) {
        stopTimer(h);
        h.out?.abort();
        h.out = null;
      }
      opts.changed();
    },
    /** Ask whoever is due: after the list came or changed (`list`), the page came back, or what is drawn changed. */
    plan(list = false): void {
      for (const h of held.values()) {
        if (list) h.dirty = true;
        plan(h);
      }
    },
    now(id: string): void {
      const h = held.get(id);
      if (h) ask(h);
    },
    stop(): void {
      stopped = true;
      for (const h of held.values()) {
        stopTimer(h);
        h.out?.abort();
      }
    },
  };
}

/** A kept answer, checked as a fresh one is; null when nothing of it may be drawn. */
function readKept(raw: string, ext: TopExtension): ListTopAnswer | null {
  try {
    const v = validateListTopAnswer(JSON.parse(raw), ext);
    return !v.malformed && v.answer.controls.length ? v.answer : null;
  } catch {
    return null;
  }
}

// ---- what is kept in this browser --------------------------------------------------------------

type Choices = Record<string, Record<string, string>>;
interface Kept {
  ext: TopExtension;
  raw: string;
  people?: ListDeclaration;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
type Store = SlotStorage & { removeItem?(key: string): void };

function readJson(store: Store | null, key: string): unknown {
  try {
    return JSON.parse(store?.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
/** Keep `v`, or nothing at all when it is empty (`null`). */
function writeJson(store: Store | null, key: string, v: unknown): void {
  try {
    if (v === null) {
      if (store?.getItem(key) != null) store.removeItem?.(key);
    } else store?.setItem(key, JSON.stringify(v));
  } catch {
    // storage full or denied: this page still has it
  }
}

/** Last time's answers, in their order. Whatever was written there is checked again before anything is drawn. */
export function readKeptAnswers(store: Store | null): Kept[] {
  const v = readJson(store, LIST_TOP_KEY);
  if (!Array.isArray(v)) return [];
  const out: Kept[] = [];
  for (const k of v.slice(0, TOP_PLACES_MAX)) {
    if (!isObj(k) || typeof k.id !== "string" || typeof k.title !== "string" || typeof k.raw !== "string" || out.some((o) => o.ext.id === k.id)) continue;
    const kept: Kept = { ext: { id: k.id, title: k.title, commands: Array.isArray(k.commands) ? k.commands.filter((c): c is string => typeof c === "string") : [], page: k.page === true }, raw: k.raw };
    const people = k.people === undefined ? null : validateListAnswer(k.people, kept.ext).answer;
    if (people) kept.people = people;
    out.push(kept);
  }
  return out;
}

function readChoices(store: Store | null): Choices {
  const v = readJson(store, LIST_TOP_CHOICE_KEY);
  const out: Choices = {};
  if (isObj(v))
    for (const [ext, by] of Object.entries(v)) {
      if (!isObj(by)) continue;
      out[ext] = {};
      for (const [control, option] of Object.entries(by)) if (typeof option === "string") out[ext][control] = option;
    }
  return out;
}

// ---- the page ------------------------------------------------------------------------------------

export function createListTop(opts: {
  sessions: Accessor<readonly SessionSummary[] | undefined>;
  extensions: Accessor<readonly ExtensionInfo[] | undefined>;
  listPlace: ListPlace;
  fetch?: Fetch;
  clock?: RowClock;
  policy?: SlotPolicy;
  store?: Store | null;
  /** Whether the page is looked at (default: the document's own word). */
  visible?: Accessor<boolean>;
  /** The released list place stopped asking this extension (default: its own). */
  listMuted?: (id: string) => boolean;
}): ListTop {
  const fetch: Fetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const policy = opts.policy ?? listTopPolicy;
  const store: Store | null = opts.store === undefined ? storage() : opts.store;
  const listMuted = opts.listMuted ?? listPlaceMuted;

  const [offVersion, setOffVersion] = createSignal(0);
  onCleanup(policy.subscribe(() => setOffVersion((v) => v + 1)));
  const known = createMemo(() => opts.extensions() !== undefined);
  /** The lane holds this page's extensions; until then last time's answers are what is drawn. */
  const [ready, setReady] = createSignal(false);
  const extensions = createMemo(
    () => {
      offVersion();
      return listTopExtensions(opts.extensions()).filter((e) => !policy.isOff(e.id));
    },
    [],
    { equals: sameExtensions },
  );

  const kept = readKeptAnswers(store).filter((k) => !policy.isOff(k.ext.id));
  const [choices, setChoicesSignal] = createSignal<Choices>(readChoices(store));
  /** Change choices here, and in what is kept: another window may have kept its own for other controls since. */
  const changeChoices = (change: (c: Choices) => Choices) => {
    setChoicesSignal(change(untrack(choices)));
    const next = change(readChoices(store));
    writeJson(store, LIST_TOP_CHOICE_KEY, Object.keys(next).length ? next : null);
  };

  // What the lane holds, read again whenever it says so.
  const [version, setVersion] = createSignal(0);
  const visible = opts.visible ?? pageVisible(() => extensions().length > 0);
  const lane = createTopLane({
    fetch,
    clock: opts.clock ?? PAGE_CLOCK,
    visible: () => untrack(visible) && untrack(opts.sessions) !== undefined,
    drawn: (id) => untrack(answered).some((a) => a.ext.id === id),
    changed: () => setVersion((v) => v + 1),
    warn: (text) => console.warn(`[extensions] ${text}`),
  });
  onCleanup(() => lane.stop());

  /** Who has the place, in order: the first two with something to draw. One not heard of yet, this page's first ask
      still out, keeps its room, so a later one doesn't come and go. */
  const shared = createMemo(
    () => {
      version();
      const list = ready() ? [...lane.held.values()] : kept.map((k) => ({ ext: k.ext, answer: readKept(k.raw, k.ext), raw: k.raw, heard: true, misses: 0 }));
      const hasList = opts.sessions() !== undefined;
      const drawn: (TopAnswered & { raw: string })[] = [];
      const waiting: TopExtension[] = [];
      let room = TOP_PLACES_MAX;
      for (const h of list) {
        if (!h.answer) {
          if (!h.heard && hasList && room) room--;
        } else if (room) {
          room--;
          drawn.push({ ext: h.ext, answer: h.answer, stale: h.misses >= TOP_STALE_AFTER, raw: h.raw ?? "" });
        } else waiting.push(h.ext);
      }
      return { drawn, waiting };
    },
    undefined,
    { equals: (a, b) => sameDrawn(a?.drawn, b.drawn) && JSON.stringify(a?.waiting) === JSON.stringify(b.waiting) },
  );
  const answered = () => shared().drawn;

  // The people of the person menu up here: the declaration in use, last time's until the list place has heard, and the last
  // one while its extension is only too slow for that place.
  let lastPeople: ListDeclaration | null = null;
  const declaration = createMemo((): ListDeclaration | null => {
    const has = (id: string) => answered().some((a) => a.ext.id === id && a.answer.controls.some((c) => c.kind === "people"));
    const d = opts.listPlace.declaration();
    if (d) return (lastPeople = d);
    if (opts.listPlace.expected()) return (lastPeople = kept.find((k) => k.people && has(k.ext.id))?.people ?? null);
    return lastPeople && listMuted(lastPeople.extension) && has(lastPeople.extension) ? lastPeople : null;
  });
  const person = () => {
    const d = declaration();
    return d ? effectivePersonFilter(opts.listPlace.chosenPerson(), d) : null;
  };

  // The labels the options read (lib/labels-ask): of those that have the place, then, while there is room, of one that had it on
  // this page and is still installed and not hidden, so its program starting again costs no new list read.
  const [asks, setAsks] = createSignal(0);
  onCleanup(onLabelsAsk(() => setAsks((v) => v + 1)));
  const [landings, setLandings] = createSignal(0);
  onCleanup(onLabelsLanded(() => setLandings((v) => v + 1)));
  const before = new Map<string, string[]>();
  createEffect(
    on([version, answered, ready, declaration, opts.extensions, offVersion], () => {
      // Not every one heard yet, and one without last time's answer: the pairs read last time stand until it is known.
      if (!ready() || [...lane.held.values()].some((h) => !h.heard && !h.answer)) return;
      const d = declaration();
      for (const a of answered()) {
        const own = d?.extension === a.ext.id && a.answer.controls.some((c) => c.kind === "people") ? [`${d.ownerExt}:${d.ownerKey}`] : [];
        before.set(a.ext.id, [...own, ...pairsOf([a])]);
      }
      const installed = new Set((opts.extensions() ?? []).map((e) => e.id));
      for (const id of [...before.keys()]) if (!installed.has(id) || policy.isOff(id)) before.delete(id);
      const drawn = answered().map((a) => a.ext.id);
      setTopLabelsAsk([...new Set([...drawn, ...[...before.keys()].filter((id) => !drawn.includes(id))].flatMap((id) => before.get(id) ?? []))]);
    }),
  );

  const resolved = createMemo(() => {
    asks();
    const list = answered();
    return list.length ? resolveTop(list, { choices: choices(), reads: readsPair, declaration: declaration(), person: person() }) : null;
  });
  const peopleAtTop = createMemo(() => resolved()?.peopleAtTop ?? false);

  // Which extensions, and whether the list is there: asked at once. The list changing: at most every TOP_ASK_MIN_MS.
  createEffect(
    on([known, extensions], () => {
      if (!known()) return;
      // Last time's answer stands in at the page's load only: one that comes back later answers for itself.
      const load = !untrack(ready);
      batch(() => {
        lane.set(extensions(), (id) => (load ? kept.find((k) => k.ext.id === id)?.raw : undefined));
        setReady(true);
      });
      lane.plan();
      // A choice lasts as long as its extension is installed.
      const installed = new Set((opts.extensions() ?? []).map((e) => e.id));
      if (Object.keys(untrack(choices)).some((id) => !installed.has(id))) changeChoices((c) => Object.fromEntries(Object.entries(c).filter(([id]) => installed.has(id))));
    }),
  );
  createEffect(on([opts.sessions, visible], () => lane.plan(true), { defer: true }));
  createEffect(on(answered, () => lane.plan(), { defer: true }));

  // Kept for the next load: what is drawn, once this page knows its extensions.
  createEffect(
    on([ready, answered, declaration], () => {
      if (!ready()) return;
      const d = declaration();
      const keep = answered().map((a) => ({
        id: a.ext.id,
        title: a.ext.title,
        commands: a.ext.commands,
        page: a.ext.page,
        raw: a.raw,
        ...(d?.extension === a.ext.id && a.answer.controls.some((c) => c.kind === "people") ? { people: { people: d.people, ownerKey: d.ownerKey, ownerExt: d.ownerExt, ...(d.self === undefined ? {} : { self: d.self }) } } : {}),
      }));
      writeJson(store, LIST_TOP_KEY, keep.length ? keep : null);
    }),
  );

  // The person menu's controls went (not a `when`, nor for want of room): back to Everyone, so every session shows again.
  const peopleHeld = createMemo(() => answered().some((a) => a.ext.id === declaration()?.extension && a.answer.controls.some((c) => c.kind === "people")));
  createEffect(
    on(peopleHeld, (now, was) => {
      if (was && !now) opts.listPlace.choosePerson(null);
    }),
  );

  const choiceOf = (ext: string, control: string): AnswerChoice | undefined =>
    answered()
      .find((a) => a.ext.id === ext)
      ?.answer.controls.find((c): c is AnswerChoice => (c.kind === "tabs" || c.kind === "menu") && c.id === control);

  return {
    places: () => resolved()?.places ?? [],
    waiting: () => shared().waiting.map(({ id, title }) => ({ id, title })),
    active: () => (resolved()?.conditions.length ?? 0) > 0,
    peopleAtTop,
    choose: (ext, control, option) =>
      untrack(() => {
        const drawn = resolved()?.places.find((p) => p.id === ext)?.choices;
        const o = choiceOf(ext, control)?.options.find((x) => x.id === option);
        if (!drawn || !Object.hasOwn(drawn, control) || !o || (o.show && !readsPair(`${o.show.ext}:${o.show.key}`))) return false;
        changeChoices((c) => ({ ...c, [ext]: { ...c[ext], [control]: option } }));
        return true;
      }),
    showAll: () =>
      untrack(() => {
        changeChoices((was) => {
          const next = { ...was };
          for (const { ext, answer } of answered()) for (const c of answer.controls) if (c.kind === "tabs" || c.kind === "menu") next[ext.id] = { ...next[ext.id], [c.id]: freeOption(c).id };
          return next;
        });
        if (peopleAtTop()) opts.listPlace.choosePerson(null);
      }),
    run: async (ext, command) => {
      const at = untrack(answered).find((a) => a.ext.id === ext)?.ext;
      if (!at?.commands.includes(command)) return { ok: false, text: "That isn't one of its actions." };
      const r = await runExtCommand(at, command, {}, { fetch });
      lane.now(ext);
      return { ok: r.ok, text: r.late ? `${at.title} hasn't answered yet.` : r.text };
    },
    read: (pool, o) => {
      landings();
      const conditions = resolved()?.conditions ?? [];
      return readTop({ conditions, all: conditions.length ? (opts.sessions() ?? []) : [], pool, selected: o.selected, archivedUnread: o.archivedUnread, landed: labelsLanded });
    },
    counts: (pool) => {
      const answers = answered();
      if (!answers.length || opts.sessions() === undefined) return () => null;
      landings();
      return countTop({ answers, all: opts.sessions() ?? [], pool, landed: labelsLanded });
    },
  };
}

const sameDrawn = (a: readonly (TopAnswered & { raw: string })[] | undefined, b: readonly (TopAnswered & { raw: string })[]): boolean =>
  !!a && a.length === b.length && a.every((x, i) => x.raw === b[i]!.raw && x.stale === b[i]!.stale && JSON.stringify(x.ext) === JSON.stringify(b[i]!.ext));

/** Whether the page is looked at; it listens only once something wants to know. */
function pageVisible(wanted: Accessor<boolean>): Accessor<boolean> {
  if (typeof document === "undefined") return () => true;
  const [seen, setSeen] = createSignal(!document.hidden);
  createEffect(() => {
    if (!wanted()) return;
    const hear = () => setSeen(!document.hidden);
    hear();
    document.addEventListener("visibilitychange", hear);
    onCleanup(() => document.removeEventListener("visibilitychange", hear));
  });
  return seen;
}
