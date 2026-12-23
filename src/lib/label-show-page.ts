/**
 * The page's lane for the labels Sova shows (§app.extensions/shown-labels; the rules are src/lib/label-show.ts). App
 * makes it once and hands it down through LabelShowContext: every list of session rows (the sessions pane, the
 * Agents board, a project's sessions) reads `rowItems`, the open session's header `headItems`.
 *
 * It asks on the list place's lane (createPlaceAnswers in src/lib/row-place.ts): one request per extension whose
 * offers name `labels` (GET /ext/<id>/api/screens/labels), when the page has its list, when that set of extensions
 * changes, and after the list changes no sooner than every ROW_ASK_MIN_MS; the 2 s timeout, the size cap, the
 * auto-mute after 3 bad answers and the per-browser off switch (Hide Labels on Sessions, LABEL_SHOW_OFF_KEY) are the
 * slot policy's. The labels it names are read through lib/labels-ask, after the owner's and the list top's pairs.
 *
 * What was shown is kept per browser (LABELS_SHOWN_KEY), so a reload draws the lines with the first list: an
 * extension that hasn't answered yet since the page loaded keeps what it said last time; its answer, "nothing"
 * included, its switch and its mute end that. With no extension naming the place: no request, no timer, nothing kept,
 * and every reader answers empty.
 */
import { batch, createContext, createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js";
import type { ExtensionInfo, SessionLabels, SessionSummary } from "../../shared/protocol";
import { offersPlace, screenPath } from "../../shared/extension-offers";
import { onExtensionReloaded } from "./extension-reloads";
import { createSlotPolicy, readCappedJson, type SlotPolicy, type SlotStorage } from "./reply-slot";
import { createPlaceAnswers, sameRowExtensions, type RowClock, type RowExtension, type RowSource } from "./row-place";
import { parentLookup } from "./list-place";
import { onLabelsAsk, readsPair, setShownLabelsAsk } from "./labels-ask";
import {
  headItems,
  LABEL_SHOW_ANSWER_MAX_BYTES,
  restoreShown,
  rowItems,
  sameShown,
  shownPairs,
  validateShowAnswer,
  type LabelItem,
  type ShownLabel,
} from "./label-show";

/** Where the user's switch for shown labels is kept: apart from the other places'. */
export const LABEL_SHOW_OFF_KEY = "sova.label-show.off";
/** Where the labels shown last time are kept, per browser (absent unless an extension showed one here). */
export const LABELS_SHOWN_KEY = "sova:labels-shown";

/** A browser's storage as the lane keeps what was shown. */
type ShownStorage = SlotStorage & { removeItem(key: string): void };

const storage = (): ShownStorage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** The shown labels' switch and mute record for the whole page. */
export const labelShowPolicy = createSlotPolicy(storage(), LABEL_SHOW_OFF_KEY);
onExtensionReloaded(labelShowPolicy.fresh);
const [policyVersion, setPolicyVersion] = createSignal(0);
labelShowPolicy.subscribe(() => setPolicyVersion((v) => v + 1));
/** The user's switch for one extension's shown labels (Hide Labels on Sessions), reactive. */
export const labelShowOff = (id: string): boolean => (policyVersion(), labelShowPolicy.isOff(id));
/** Sova muted its shown labels until the page reloads, reactive. */
export const labelShowMuted = (id: string): boolean => (policyVersion(), labelShowPolicy.isMuted(id));

/** The running extensions whose offers name the labels place, in manifest order. */
export function labelShowExtensions(list: readonly ExtensionInfo[] | undefined): RowExtension[] {
  const out: RowExtension[] = [];
  for (const e of list ?? []) if (e.status === "ok" && offersPlace(e.offers, "labels")) out.push({ id: e.id, title: e.title });
  return out;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** GET /ext/<id>/api/screens/labels, through the proxy (which strips Sova's token). No query: per page. */
async function askLabels(fetch: Fetch, id: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(`/ext/${encodeURIComponent(id)}${screenPath("labels")}`, { signal, headers: { accept: "application/json" }, credentials: "same-origin" });
  if (res.status === 204) return null;
  return readCappedJson(res, LABEL_SHOW_ANSWER_MAX_BYTES);
}

/** What the page reads of the shown labels. */
export interface LabelShow {
  /** The labels shown now, extensions in their listed order. */
  shown(): readonly ShownLabel[];
  /** A session row's values (at most 4), or empty: the row draws no line. */
  rowItems(s: SessionSummary): LabelItem[];
  /** The open session's header values (at most 6), or empty: no line. */
  headItems(s: SessionSummary): LabelItem[];
  /** A row's values for a session known only by its id (a project's recorded coding session the list draws without
      its summary): read from the page's own row of it, any computer's, read with the pairs like every other; when the
      page holds none, from `labels`, what the record itself carries (GET /api/projects/:pid/overseer, read with the
      same pairs), under the same rules, caps and order. Empty when neither has one. */
  rowItemsFor(sessionId: string, labels?: SessionLabels): LabelItem[];
}

/** Nothing shown, ever: outside the provider, and the whole page while no extension names `labels`. */
export const NO_LABEL_SHOW: LabelShow = { shown: () => [], rowItems: () => [], headItems: () => [], rowItemsFor: () => [] };

/** The page's shown labels, handed down from App to every list of session rows and the session header. */
export const LabelShowContext = createContext<LabelShow>(NO_LABEL_SHOW);

const readKept = (s: ShownStorage | null): ShownLabel[] => {
  try {
    const v = s?.getItem(LABELS_SHOWN_KEY);
    return v ? restoreShown(JSON.parse(v)) : [];
  } catch {
    return [];
  }
};
const keepShown = (s: ShownStorage | null, shown: readonly ShownLabel[]) => {
  try {
    if (!shown.length) s?.removeItem(LABELS_SHOWN_KEY);
    else s?.setItem(LABELS_SHOWN_KEY, JSON.stringify(shown));
  } catch {
    // storage full or denied: this page still shows them
  }
};

/** The page's lane over its list, with the page's extension list (and, for tests, fetch, policy, clock, storage and
    where the pairs go). */
export function createLabelShow(opts: {
  sessions: Accessor<readonly SessionSummary[] | undefined>;
  extensions: Accessor<readonly ExtensionInfo[] | undefined>;
  fetch?: Fetch;
  policy?: SlotPolicy;
  clock?: RowClock;
  storage?: ShownStorage | null;
  /** Every row the page holds, peers' included, for a helper chat's parent (default: `sessions`). */
  rows?: Accessor<readonly SessionSummary[] | undefined>;
  /** Where the pairs of the shown labels go (lib/labels-ask; a test's own). */
  readLabels?: (pairs: readonly string[]) => void;
  /** Whether the page reads a pair (lib/labels-ask; a test's own). */
  reads?: (pair: string) => boolean;
}): LabelShow {
  const fetch: Fetch = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const policy = opts.policy ?? labelShowPolicy;
  const store = opts.storage === undefined ? storage() : opts.storage;
  const readLabels = opts.readLabels ?? setShownLabelsAsk;
  const sources = createMemo(() => labelShowExtensions(opts.extensions()), [], { equals: sameRowExtensions });

  /** What each extension said last time, until it answers on this page. */
  let kept = readKept(store);
  /** What each extension answered on this page, by id (off and muted ones left out by the lane). */
  let answered: ReadonlyArray<readonly [RowExtension, ShownLabel[]]> = [];
  let heard = new Set<string>();
  const [shown, setShown] = createSignal<readonly ShownLabel[]>(kept, { equals: sameShown });

  /** The labels in force: each current extension in order, its answer, else what it said last time while it is
      neither off nor muted. Before the extension list is known, last time's stand as they are. */
  const compose = (): readonly ShownLabel[] => {
    if (opts.extensions() === undefined) return kept.filter((l) => !policy.isOff(l.extension) && !policy.isMuted(l.extension));
    const out: ShownLabel[] = [];
    for (const ext of sources()) {
      if (policy.isOff(ext.id) || policy.isMuted(ext.id)) continue;
      const got = answered.find(([e]) => e.id === ext.id);
      if (got) out.push(...got[1]);
      else if (!heard.has(ext.id)) out.push(...kept.filter((l) => l.extension === ext.id).map((l) => ({ ...l, extensionTitle: ext.title })));
    }
    return out;
  };
  const settle = () => {
    const next = compose();
    batch(() => setShown(next));
    // Remembered only once the extension list is known: before that nothing has been said.
    if (opts.extensions() !== undefined) {
      kept = [...next];
      keepShown(store, next);
    }
    readLabels(shownPairs(next));
  };

  let lane: ReturnType<typeof createPlaceAnswers<ShownLabel[]>> | null = null;
  const close = () => {
    lane?.stop();
    lane = null;
    answered = [];
    heard = new Set();
    // No extension names `labels` in a loaded extension list: known, and last time's go. No list yet: nothing is known.
    if (opts.extensions() !== undefined && !sources().length) settle();
  };
  const ask = (soon: boolean) => {
    const list = sources();
    if (!list.length || !opts.sessions()) return close();
    lane ??= createPlaceAnswers(policy, validateShowAnswer, (answers) => {
      answered = answers;
      for (const [e] of answers) heard.add(e.id);
      settle();
    }, { clock: opts.clock });
    lane.ask(list.map((ext): RowSource => ({ ext, ask: (signal) => askLabels(fetch, ext.id, signal) })), soon);
  };

  const hasList = createMemo(() => !!opts.sessions());
  const extensionsKnown = createMemo(() => opts.extensions() !== undefined);
  // The extension list arriving or changing redraws from what is known at once (an extension gone, or switched off,
  // takes its labels with it), then asks.
  createEffect(on([hasList, sources, extensionsKnown], () => {
    if (extensionsKnown()) settle();
    ask(false);
  }));
  createEffect(on(opts.sessions, () => sources().length > 0 && ask(true), { defer: true }));
  // A switch or a mute redraws at once; a switch turned back on asks soon.
  const offPolicy = policy.subscribe(() => {
    settle();
    if (lane) ask(true);
  });
  onCleanup(() => {
    offPolicy();
    lane?.stop();
    lane = null;
  });

  // Which pairs the page reads moves with the other places' (the 16): redraw when it does.
  const [asks, setAsks] = createSignal(0);
  onCleanup(onLabelsAsk(() => setAsks((v) => v + 1)));
  const reads = (pair: string) => (asks(), (opts.reads ?? readsPair)(pair));
  // A helper chat shows the labels of the chat that started it: the lookup is built only while something is shown.
  const parentOf = createMemo(() => (shown().length ? parentLookup((opts.rows ?? opts.sessions)() ?? []) : undefined));
  // A session by its id, among every computer's rows: the map is built only while something is shown.
  const byId = createMemo(() => {
    if (!shown().length) return undefined;
    const m = new Map<string, SessionSummary>();
    for (const r of (opts.rows ?? opts.sessions)() ?? []) if (!m.has(r.id)) m.set(r.id, r);
    return m;
  });

  return {
    shown,
    rowItems: (s) => (shown().length ? rowItems(shown(), s, { parentOf: parentOf(), reads }) : []),
    headItems: (s) => (shown().length ? headItems(shown(), s, { parentOf: parentOf(), reads }) : []),
    rowItemsFor: (id, labels) => {
      if (!shown().length) return [];
      const s = byId()?.get(id) ?? (labels ? ({ id, path: "", labels } as unknown as SessionSummary) : undefined);
      return s ? rowItems(shown(), s, { parentOf: parentOf(), reads }) : [];
    },
  };
}
