/**
 * A Settings row's three fixed words: where its value is kept, how a change is saved, and — only where the
 * timing is proven — when it takes effect. Pure and DOM-free.
 *
 * Where: `whereKept(store, syncing)` and `PLACES` only. The place word is PLACES' own; whether a store is
 * synced right now comes from the live sync switch the caller passes in, never typed here.
 *
 * How it saves: each declaration's `save` kind, one fixed word each. Merge Queue's own-confirm word is
 * proposed ("Applies after you confirm") for the lead's OK.
 *
 * When: the user's decision q12 (settings-methodology-decision §2 "Timing words", §4): print a when-line
 * only where the timing is proven, in the four classes the proof can establish (follows at next use; new
 * ones only; from the next pass; after a restart or reload). No shippable DOM-free source says which
 * places have their timing proven today:
 *   - shared/settings holds the declared `when` and MOMENTS' fixed words, never proof state;
 *   - the proof's class sets (keeps-earlier, stepped) live only in server/settings-proof/engine.test.helper.ts,
 *     a test helper the UI must not import;
 *   - server/settings-proof/pending.json is test bookkeeping under server/, not shippable product data, and
 *     absence from it still doesn't prove a handle is driven (general.agent-cpu's after-restart proof reads
 *     the saved value at start, not that a running server keeps the old one until a restart).
 * So `whenLine(decl)` answers null for every declaration today, and the rule test proves it. What a source
 * would need: a shared/settings (or generated, committed shared) table of proven timings — for each
 * declaration and place, whether its timing handle is driven (new things keep the earlier value; a pass or
 * step is driven; a restart or reload is delayed and observed) — kept in step with its proofs by a test.
 * The class wording and the two-times line are built here behind that one function, ready for the source.
 */
import { placesOf, isSetting, isAction } from "../../../shared/settings/decl-runtime";
import type { Decl, Follower, Moment, SaveKind } from "../../../shared/settings/declare";
import { PLACES, whereKept, type Place, type StoreId, type SyncCategory } from "../../../shared/settings/store-shapes";
import type { IconName } from "../icon-names";

/** Where a setting is kept: PLACES' fixed word, the place, and whether it is synced right now (from `whereKept`). */
export interface WhereWord {
  readonly word: string;
  readonly place: Place;
  readonly synced: boolean;
}

/** One store's where-kept tag: the fixed word from PLACES, synced from the live status passed in. */
export function whereWord(store: StoreId, syncing: (category: SyncCategory) => boolean): WhereWord {
  const kept = whereKept(store, syncing);
  return { word: kept.label, place: kept.place, synced: kept.synced };
}

/** The store a declaration is kept in: a setting's, an action's if it has one, a fact's unless it is a probe. */
export const storeOfDecl = (d: Decl): StoreId | undefined => (isSetting(d) ? d.store : isAction(d) ? d.store : d.source === "probe" ? undefined : d.source);

/** A declaration's where-kept tag; undefined for a fact the server probes (nothing is kept). */
export const whereOf = (d: Decl, syncing: (category: SyncCategory) => boolean): WhereWord | undefined => {
  // A probe fact that declares its where (item 21): what it asks runs on that place, never synced.
  if (!isSetting(d) && !isAction(d) && d.source === "probe" && d.where !== undefined) return { word: PLACES[d.where], place: d.where, synced: false };
  const store = storeOfDecl(d);
  return store ? whereWord(store, syncing) : undefined;
};

/** How a change is saved, one fixed word per save kind. `own-confirm` (Merge Queue's project file) is proposed. */
export const SAVE_WORDS = {
  staged: "Applies when you save",
  immediate: "Saves immediately",
  "own-confirm": "Applies after you confirm",
  action: "Acts immediately",
  "read-only": "Read-only",
} as const satisfies Record<SaveKind, string>;

export type SaveWord = (typeof SAVE_WORDS)[SaveKind];

/** A declaration's save word, from its own `save` kind. */
export const saveWord = (d: Decl): SaveWord => SAVE_WORDS[d.save];

/**
 * The icon before each save word (design J): a bolt where a change takes effect at once (saved, or acted), a pencil
 * where it waits for Save Changes, a check where it waits for its own confirm, a lock where nothing can change.
 * Decoration only: the word says it.
 */
export const SAVE_ICONS = {
  staged: "pencil",
  immediate: "bolt",
  "own-confirm": "check",
  action: "bolt",
  "read-only": "lock",
} as const satisfies Record<SaveKind, IconName>;

const KIND_OF_WORD = new Map(Object.entries(SAVE_WORDS).map(([k, w]) => [w, k as SaveKind]));
/** The icon before a save word. */
export const saveIcon = (w: SaveWord): IconName => SAVE_ICONS[KIND_OF_WORD.get(w)!];

/**
 * The four timing classes q12 lets a when-line print, in the order a two-times line names them. The words
 * are the user's, capitalized as a line.
 */
export const WHEN_CLASSES = {
  "next-use": "Follows at next use",
  "new-only": "New ones only",
  pass: "From the next pass",
  "restart-reload": "After a restart or reload",
} as const;

export type WhenClass = keyof typeof WHEN_CLASSES;

/**
 * Each declared moment's class: the three behaviours the proof tells apart (keeps the earlier value on
 * something already made; waits for a driven pass or step; follows at once) plus after-restart/next-reload,
 * which q12 names as its own class. The keeps-earlier moments of new chats, sessions, workers, processes,
 * proposals and merge-queue steps are q12's "new ones only": things made after the save.
 */
const CLASS_OF: Readonly<Record<Moment, WhenClass>> = {
  "at-once": "next-use",
  "next-turn": "next-use",
  "next-message": "next-use",
  "next-request": "next-use",
  "next-check": "next-use",
  "next-sweep": "next-use",
  "next-send": "next-use",
  "next-notification": "next-use",
  "next-upload": "next-use",
  "next-approval": "next-use",
  "next-page-read": "next-use",
  "next-new-chat": "new-only",
  "first-message": "new-only",
  "next-session": "new-only",
  "next-worker": "new-only",
  "next-process": "new-only",
  "next-proposal": "new-only",
  "next-merge-thread": "new-only",
  "next-landing": "new-only",
  "next-review": "new-only",
  "next-cleanup": "new-only",
  "once-merged": "new-only",
  "next-pass": "pass",
  "next-step": "pass",
  "after-restart": "restart-reload",
  "next-reload": "restart-reload",
};

/** Whether one place's declared timing is proven (the UI's lookup; see the file comment). */
export type TimingProven = (decl: Decl, place: Follower) => boolean;

/**
 * The UI's lookup today: no shippable DOM-free source marks any place's timing proven, so the when-line is
 * null everywhere (q12: otherwise the row prints no when-line).
 */
const nothingProven: TimingProven = () => false;

/**
 * The one when-line function. Returns null when the declaration has no places to follow it (a fact), when
 * any of its places' timing is not proven, or when no source proves timing (today: every declaration).
 * Otherwise names the class of every place that follows it; where two places follow at different times,
 * the line names both, in the class order above.
 *
 * The UI calls `whenLine(decl)`. The optional `proven` lookup exists only so the rule tests can exercise the
 * wording against a stand-in; never pass a guess from the page.
 */
export function whenLine(decl: Decl, proven: TimingProven = nothingProven): string | null {
  const places = placesOf(decl);
  if (places.length === 0) return null;
  if (!places.every((place) => proven(decl, place))) return null;
  const named = (Object.keys(WHEN_CLASSES) as WhenClass[]).filter((cls) => places.some((place) => CLASS_OF[place.when] === cls));
  if (named.length === 0) return null;
  return named
    .map((cls, i) => {
      const words = WHEN_CLASSES[cls];
      return i === 0 ? words : words[0]!.toLowerCase() + words.slice(1);
    })
    .join("; ");
}
