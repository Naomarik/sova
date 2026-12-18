/**
 * The settings proof's engine (al_1 a3): for one declared setting and its binding, save values the way
 * its screen saves them, then make each place that must follow it act, and compare what the place did
 * with what was promised, exactly. Pure test machinery: no product module imports it, and nothing here
 * opens a socket or starts a program (the proof runs in the unit tier).
 *
 * The rule, per setting:
 *  1. Coverage, per follower: every follower the declaration names (shared/settings/declare.ts
 *     `followers`) has a proof whose `seam` names one of the modules it says act on it (`by`) that no other
 *     follower in the same context lists (its own call site, never an intermediate they share), or waits
 *     as pending by name; a follower naming no module, a context the declaration doesn't name, or a proof no follower of its context
 *     names, is red. A context two followers share is proven once per follower, not once.
 *  2. The values tried tell themselves apart: for every place, at least two of them must be expected to
 *     come out differently, or a place that ignores the setting would pass. With the save cycle (rule 4: each value, then
 *     the first again), every place, a next-pass one too, so meets a pair of consecutive saves expected to differ.
 *  3. Missing means the default: with the key gone from its store, every place acts as for `default`.
 *  4. Each value, saved through the screen's own route and read back from storage, makes every place act
 *     as `expect(value)` says. Consecutive values differ, so a place that keeps the earlier one fails.
 *  5. Takes effect when it says: through a handle taken before the save (an `opened` session, chat or
 *     run), a place whose moment names a new thing ("new chats only") still acts on the earlier value,
 *     and any other place already acts on the new one (a value cached at start fails).
 *  6. A malformed value (generated from the kind and rule, plus a binding's own) is refused in the
 *     route's words, and every place still acts on the last good one.
 *
 * Mutants (`Mutant`) break the link between the save and the place in the ways history shows; the
 * engine's own test (settings-proof/self-test.test.ts) proves each one turns a binding's proof red.
 */
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Action, Context, Decl, Follower, Moment, Setting } from "../../shared/settings/declare";
import { isAction, isSetting } from "../../shared/settings/declare";
import { check, type Rule } from "../../shared/form-rules";
import { STORES } from "../../shared/settings/stores";
import { readKey, removeKey, restoreFile, snapshotFile, writeKey, type StoreFiles } from "./store-io.test.helper";

/** What the proof hands a binding: the scratch agent dir and the app, reached in-process. */
export interface ProofEnv {
  agentDir: string;
  /** A request to the real app as the operator's page sends it (no socket: `app.fetch`). */
  request(path: string, init?: RequestInit): Promise<Response>;
  files: StoreFiles;
}

/**
 * One place's proof: drive the real place through its in-process seam with its outer port faked, and
 * say what it did. `expect` is the promise as a small pure mapping from the saved value to that outcome.
 */
/**
 * What an `opened.take` answers when nothing of the place outlives a save under the value stored now (a merge queue step
 * started while the agents' limit was off holds nothing a save could reach): that save takes no handle there. A path whose
 * take answers it before every save is red: nothing would prove what a thing made before a save does.
 */
export const NOTHING_OPEN: unique symbol = Symbol("nothing open under the value stored now");

export interface PlaceProof<T, O = unknown> {
  /** Where it is proven: "file → function", as the seam list names it. */
  seam: string;
  observe(env: ProofEnv): Promise<O>;
  expect(value: T): O;
  /**
   * A handle on the thing as it was before a save (a chat already open, a session already made, a
   * long-lived runtime), and what that handle does after the save: proven to keep the earlier value where
   * the moment names a new thing, and to follow the new one everywhere else (a value cached at start
   * fails). Required: a place with no thing that outlives a save says so, `{none: why}` (each listed in
   * settings-proof/none.json, reviewed); one whose thing does outlive it but isn't driven yet waits as
   * `{pending: why}`, counted in settings-proof/pending.json as "<id> × <context> × opened".
   */
  opened: { take(env: ProofEnv): Promise<unknown>; observe(handle: unknown, env: ProofEnv): Promise<O> } | { none: string } | { pending: string };
  /**
   * A place that follows saves only (a save's change event, as the share listener rebinds on one), never its store edited
   * by hand, where that is its promise (`why`): the missing step removes the key by hand, so the place is made again
   * as Sova's start makes it (`run`) just before it is looked at with nothing stored. Run there only: every save after
   * it must still reach the place with no restart, so a place that ignores saves stays red.
   */
  restart?: { why: string; run(env: ProofEnv): Promise<void> };
  /**
   * A place that follows from the next pass of something that runs by itself (the pool agent's, on its own timer: the
   * `next-pass` moment; a merge queue step, the `next-step` one): one such pass, driven here (`run`), and what it is (`name`). After each save the place is looked
   * at before the step, still acting on the earlier value, then after it, on the new one; so a place that already follows
   * at once, or never, is red. Required on, and only on, a path of a `next-pass` or `next-step` follower.
   */
  step?: { name: string; run(env: ProofEnv): Promise<void> };
}

/**
 * How one setting is proven. `places` keys must be exactly the declaration's followers' contexts. A place
 * reached by more than one production path (a new chat made cold or taken from warm-up, a project's
 * coding session started by the Overseer or by a playbook run) lists one proof per path.
 */
export interface SettingBinding<T = any> {
  /** Save `value` the way the screen saves it (its route, its body). */
  save(value: T, env: ProofEnv): Promise<Response>;
  /** Values to try beyond (or instead of, for text, lists, models and editors) the generated edges. */
  values?: readonly T[];
  /** Values the route must refuse, each with the refusal's words. */
  malformed?: readonly { body: unknown; error: string | RegExp; send(body: unknown, env: ProofEnv): Promise<Response> }[];
  /**
   * Values of the declaration's own (a choice) that the save refuses in this proof's world, by a rule of the setting's
   * (`why`): How it lands refuses a request strategy the project's origin can't serve, and one origin never serves both.
   * They aren't tried as values; each is saved through `save`, refused in its words, and every place stays as it was.
   */
  refusedHere?: readonly { value: unknown; error: string | RegExp; why: string }[];
  /** The proof needs these other values in place first (a switch a box depends on). */
  prepare?(env: ProofEnv): Promise<void>;
  /**
   * The owner reads its store without this key as no store at all (a required key, as outreach.json's sender: the
   * file is then ignored and every save refused until it is fixed or removed), why in `noFile`. "Missing means the
   * default" is then proven with the store's file gone, and `prepare` runs again after it.
   */
  missing?: { noFile: string };
  places: Partial<Record<Context, PlaceEntry<T>>>;
  /**
   * Its confirmation, required exactly when the declaration says it asks first (`confirm`, as Merge Queue's switch
   * before turning off): proven through the screen's own step, or pending, counted as "<id> × confirm".
   */
  confirm?: ConfirmProof | Pending;
  /**
   * The buttons that sit as parts of this setting and do something (shared/settings/action-parts.test.helper.ts
   * ACTION_PARTS, "<id>#<part>"), each by its part name: required for every one of this setting's, and only those.
   * Each is proven by what this binding already proves, or waits as pending, counted as "<id>#<part>".
   */
  parts?: Readonly<Record<string, PartProof | Pending>>;
}

/**
 * How a button on a setting's part is proven by its setting's binding:
 * - `save`: the button sends the setting's own save: every save the proof makes sends `route` ("PUT /api/…", its path
 *   without the query), checked as it runs, so every value proven went through the button's route; but for a value a
 *   `value` part of the binding saves (Clear Override's, through its own route).
 * - `value`: the button saves one value the binding tries (Clear Override: the value meaning "inherited"), through its
 *   own `route`, checked as that value is saved, so the places' outcome for `value` is the button's, proven with the rest.
 */
export type PartProof = { by: "save"; route: Route; note: string } | { by: "value"; value: unknown; route: Route; note: string };
/** A route as a proof records it: its method and its path without the query. */
export type Route = `${"GET" | "POST" | "PUT" | "PATCH" | "DELETE"} /${string}`;
/**
 * How a button that is a step of an action (shared/settings/action-parts.test.helper.ts PARTS_OF_ACTIONS: Resume Move,
 * Cancel Download, a Remove's own confirm press) is proven by its action's binding:
 * - `confirm`: it is the press the action's question ends in, so the binding's confirmation, accepted, proves it (a
 *   confirmation that waits leaves it waiting too: make it pending);
 * - `press`: it sends the action's own press route, checked as every press the proof makes runs;
 * - `effect`: it does a step of its own on its own route: made fresh (`proof.arrange`), the place shows exactly
 *   `proof.before`, then `proof.after` once the step is pressed (`press`), at one of the action's places (`context`, its
 *   seam naming a module of that place's own, as a place's proof does);
 * - `refusal`: it is a route the action refuses in its words, one of the binding's `refusals` (by `what`), proven there.
 */
export type StepProof =
  | { by: "confirm"; note: string }
  | { by: "press"; route: Route; note: string }
  | { by: "effect"; context: Context; press(env: ProofEnv): Promise<Response>; proof: EffectProof; note: string }
  | { by: "refusal"; what: string; note: string };

/** One context's proofs: one path, several (one per follower or start path), pending, or a mix. */
export type PlaceEntry<T> = PlaceProof<T, any> | Pending | ProvenIn | readonly (PlaceProof<T, any> | Pending | ProvenIn)[];
/**
 * One follower proven by a test file of its own (`in`), which calls proveOnePlace for exactly this setting, context and
 * module: a proof that must run in a tier of its own (real chats with pi-config's extensions and a stand-in provider on
 * a loopback port: the integration tier). settings-proof/bindings.test.ts checks the file holds that call.
 */
export interface ProvenIn {
  provenIn: string;
  by: string;
}
const entriesOf = <T>(p: PlaceEntry<T> | undefined): readonly (PlaceProof<T, any> | Pending | ProvenIn)[] => (p === undefined ? [] : Array.isArray(p) ? p : [p as PlaceProof<T, any> | Pending | ProvenIn]);
const isPendingEntry = (p: unknown): p is Pending => !!p && typeof p === "object" && "pending" in p;
const isProvenIn = (p: unknown): p is ProvenIn => !!p && typeof p === "object" && "provenIn" in p;
const pathsOf = <T>(p: PlaceEntry<T> | undefined): readonly PlaceProof<T, any>[] => entriesOf(p).filter((e): e is PlaceProof<T, any> => !isPendingEntry(e) && !isProvenIn(e));
const provenInOf = (p: PlaceEntry<unknown> | undefined): readonly ProvenIn[] => entriesOf(p).filter(isProvenIn);
/** The followers a binding has proven in a test file of their own: setting id, context, module and file. */
export const provenElsewhere = (id: string, b: SettingBinding | ActionBinding): { id: string; context: string; by: string; file: string }[] =>
  Object.entries(b.places).flatMap(([c, p]) => provenInOf(p as PlaceEntry<unknown>).map((q) => ({ id, context: c, by: q.by, file: q.provenIn })));
const pendsOf = (p: PlaceEntry<unknown> | undefined): readonly Pending[] => entriesOf(p).filter(isPendingEntry);
/**
 * The followers of a binding still waiting for their proof, counted by settings-proof/pending.json: a whole
 * context as "<id> × <context>", one follower of it as "<id> × <context> × <module>".
 */
export const pendingPlaces = (id: string, b: SettingBinding | ActionBinding): string[] =>
  Object.entries(b.places).flatMap(([c, p]) => [
    ...pendsOf(p).map((q) => (q.by ? `${id} × ${c} × ${q.by}` : `${id} × ${c}`)),
    ...pathsOf(p as PlaceEntry<unknown>).filter((q) => "opened" in q && "pending" in q.opened).map(() => `${id} × ${c} × opened`),
  ]).concat(b.confirm && isPendingEntry(b.confirm) ? [`${id} × confirm`] : [], partsOf(b).filter(([, p]) => isPendingEntry(p)).map(([part]) => `${id}#${part}`));
/** A binding's parts (a setting's buttons, or an action's steps), as [part, its proof]. */
export const partsOf = (b: SettingBinding | ActionBinding): [string, PartProof | StepProof | Pending][] => Object.entries(b.parts ?? {});
/** The places of a binding with nothing that outlives a save, as "<id> × <context>: <why>" (listed in settings-proof/none.json). */
export const nonePlaces = (id: string, b: SettingBinding | ActionBinding): string[] =>
  Object.entries(b.places).flatMap(([c, p]) => pathsOf(p as PlaceEntry<unknown>).flatMap((q) => ("opened" in q && "none" in q.opened ? [`${id} × ${c}: ${q.opened.none}`] : [])));

/**
 * A declaration not yet bound, or one place of it: why. A shrinking list (settings-proof/bindings.ts).
 * In a place, `by` names the one follower that waits (one of the modules its `by` lists); without it, every
 * follower in that context waits.
 */
export interface Pending {
  pending: string;
  by?: string;
}
export type Bound = SettingBinding | ActionBinding | Pending;

/**
 * A button's proof at one place it acts on (al_1 a3, buttons): something for the press to act on, made fresh for
 * each press (`arrange`), and what the place shows of it before the press and after it, exactly.
 */
export interface EffectProof<O = unknown> {
  seam: string;
  arrange(env: ProofEnv): Promise<unknown>;
  observe(handle: unknown, env: ProofEnv): Promise<O>;
  before: O;
  after: O;
}
/**
 * How a button is proven. `press` presses it the way its screen does (its route, its body). Each place of the
 * declaration's `effects` shows the press's effect (`places`, covered per effect as a setting's places are); each
 * of `refusals` is refused in its own words and changes nothing there.
 */
export interface ActionBinding {
  press(env: ProofEnv): Promise<Response>;
  prepare?(env: ProofEnv): Promise<void>;
  places: Partial<Record<Context, EffectProof | Pending | ProvenIn | readonly (EffectProof | Pending | ProvenIn)[]>>;
  refusals?: readonly { what: string; send(env: ProofEnv): Promise<Response>; error: string | RegExp }[];
  /**
   * Its confirmation, required exactly when the declaration says it asks first (`confirm`): proven where the screen
   * asks (a step of src/lib its page uses), or pending, counted as "<id> × confirm" in settings-proof/pending.json.
   */
  confirm?: ConfirmProof | Pending;
  /**
   * The buttons that are steps of this action and do something (shared/settings/action-parts.test.helper.ts
   * PARTS_OF_ACTIONS, "<id>#<part>"), each by its part name: required for every one of this action's, and only those.
   * Each is proven (StepProof) or waits as pending, counted as "<id>#<part>".
   */
  parts?: Readonly<Record<string, StepProof | Pending>>;
}
/**
 * A button's confirmation, driven through the screen's own step with the answer given: what it asked (null: it
 * asked nothing) and whether the press went on to its route. Declined, nothing is sent and every place still shows
 * `before`; accepted, the press is sent. The question is the declaration's words, its placeholders filled; or, for a
 * declaration whose question a function builds (`confirmBy`), exactly the words that function built for the case
 * (`built`), each case of `cases` driven on its own (a key another action has, a key the browser keeps), and the seam
 * names the function's module.
 */
export type ConfirmProof = { seam: string } & ({ step: ConfirmStep } | { cases: readonly { what: string; step: ConfirmStep }[] });
export type ConfirmStep = (answer: boolean, env: ProofEnv) => Promise<{ asked: string | null; sent: boolean; built?: string | null }>;
/** The declared question as a pattern: each `<…>` or `{…}` placeholder stands for whatever fills it. */
export const confirmPattern = (words: string): RegExp =>
  new RegExp(`^${words.split(/(<[^>]*>|\{[^}]*\})/).map((part, i) => (i % 2 ? ".+?" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("")}$`, "s");
/** The words a declaration (a button, or a setting before a change that undoes work) says it asks first in, if any. */
export const confirmOf = (decl: Decl): string | undefined => (isAction(decl) || isSetting(decl) ? (decl as { confirm?: string }).confirm : undefined);
export const isActionBinding = (b: Bound | undefined): b is ActionBinding => !!b && "press" in b;
export const isPending = (b: Bound | undefined): b is Pending => !!b && "pending" in b;

/**
 * A way the link between a save and a place breaks, applied after each completed save and before the
 * places act. Each rewrites the setting's stored value the way such a bug would leave what a place reads.
 */
export type MutantKind = "disconnected" | "constant" | "wrong-polarity" | "wrong-scope" | "cached-at-start";
export interface Mutant {
  kind: MutantKind;
  /** For wrong-scope: another declaration in the same store, which takes the value instead. */
  sibling?: Setting<any>;
}

/**
 * Whether a binding's parts are exactly the buttons that do something on its setting's parts, or as its action's steps
 * (`actionParts`, "<id>#<part>"): one such button not listed, or one listed that isn't such a button. What each proves
 * is checked as the proof runs (proveSetting, proveAction).
 */
export function partsFailures(id: string, b: SettingBinding | ActionBinding, actionParts: readonly string[]): string[] {
  const want = actionParts.filter((p) => p.startsWith(`${id}#`)).map((p) => p.slice(id.length + 1));
  const has = partsOf(b).map(([part]) => part);
  return [
    ...want.filter((w) => !has.includes(w)).map((w) => `${id}#${w}: a button of today's Settings that does something, and its binding doesn't prove it (parts)`),
    ...has.filter((h) => !want.includes(h)).map((h) => `${id}#${h}: in its binding's parts, and no button of today's Settings that does something`),
  ];
}

/** The values a declaration's kind and rule call for. */
export function edgesOf(decl: Setting<any>): unknown[] {
  // A switch whose default isn't on or off ("absent: follows something else") is saved on or off; its default is the
  // "missing" step's.
  if (decl.kind === "switch") return typeof decl.default === "boolean" ? [!decl.default, decl.default] : [true, false];
  if (decl.kind === "choice") return [...(decl.choices ?? [])];
  if (decl.kind === "number") {
    const r = decl.rule as Rule | undefined;
    // Values are as stored: a box typed in MB is kept in bytes (`scale`).
    const scale = decl.scale ?? 1;
    if (r?.kind === "whole") return [r.min * scale, r.max * scale];
  }
  return [];
}

/**
 * Values the route must refuse, made from the declaration: for a whole-number box one under its least,
 * one over its most and one that isn't whole (refused in its rule's own words, which the form shows too);
 * a switch's non-boolean; a choice that isn't one. Sent through the binding's own `save`.
 */
export function malformedOf(decl: Setting<any>): { raw: unknown; words?: string }[] {
  if (decl.kind === "switch") return [{ raw: "yes" }];
  if (decl.kind === "choice") return [{ raw: "not-a-choice" }];
  const r = decl.rule as Rule | undefined;
  if (decl.kind === "number" && r?.kind === "whole") {
    const scale = decl.scale ?? 1;
    const words = (check(r, "x") as { message: string }).message;
    return [{ raw: (r.min - 1) * scale, words }, { raw: (r.max + 1) * scale, words }, { raw: scale > 1 ? r.min * scale + 1 : r.min + 0.5, words }];
  }
  return [];
}

/** Every value to try, in an order where each differs from the one before. */
export function valuesOf(decl: Setting<any>, binding: SettingBinding): unknown[] {
  const out: unknown[] = [];
  for (const v of [...edgesOf(decl), ...(binding.values ?? [])]) if (!out.some((o) => isDeepStrictEqual(o, v)) && !binding.refusedHere?.some((r) => isDeepStrictEqual(r.value, v))) out.push(v);
  return out;
}

const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 160 ? `${s.slice(0, 157)}...` : s;
};

/** The followers a declaration must be proven in (a button's: its effects). */
export const followersOf = (decl: Decl): readonly Follower[] => (isSetting(decl) ? decl.followers : isAction(decl) ? decl.effects : []);
/** The contexts a declaration must be proven in, once each. */
export const contextsOf = (decl: Decl): Context[] => [...new Set(followersOf(decl).map((f) => f.context))];

/** Does a proof's seam ("server/x.ts fn over server/y.ts") name this module? Whole words only. */
const names = (seam: string, module: string): boolean => seam.split(/\s+/).includes(module);
/**
 * The modules a proof of `f` may name: those of its `by` that no other follower of the same declaration and
 * context lists. A module two start paths share (an intermediate both call) proves neither: the bug may be
 * in which value a caller hands it.
 */
export const ownModules = (f: Follower, all: readonly Follower[]): string[] =>
  (f.by ?? []).filter((m) => !all.some((o) => o !== f && o.context === f.context && o.by?.includes(m)));
const waitsFor = (f: Follower, q: Pending): boolean => !q.by || !!f.by?.includes(q.by);
const who = (f: Follower): string => (f.by?.length ? ` (${f.by.join(", ")})` : "");

/**
 * Coverage (rule 1), per follower: each is proven by a path whose seam names one of its modules, or waits as
 * pending; no context beyond the declaration's, no path and no pending that serves none of its context's
 * followers. Returns the failures.
 */
export function coverageOf(decl: Decl, binding: { places: SettingBinding["places"] | ActionBinding["places"] }): string[] {
  const fails: string[] = [];
  const id = decl.id;
  const followers = followersOf(decl);
  const ctxs = contextsOf(decl);
  const servedBy = (f: Follower, seam: string): boolean => ownModules(f, followers).some((m) => names(seam, m));
  const places = binding.places as Partial<Record<Context, PlaceEntry<unknown>>>;
  for (const f of followers) {
    const e = places[f.context];
    // Without its modules a follower would be served by any proof in its context, its neighbour's too.
    if (!f.by?.length) {
      fails.push(`${id}: ${f.context}${f.note ? ` (${f.note})` : ""} names no module that acts on it (by), so no proof can be told to be its own`);
      continue;
    }
    if (!ownModules(f, followers).length) {
      fails.push(`${id}: ${f.context}${who(f)} names only modules another follower there names too, so no proof can be told to be its own (put its call site first)`);
      continue;
    }
    if (!pathsOf(e).some((p) => servedBy(f, p.seam)) && !pendsOf(e).some((q) => waitsFor(f, q)) && !provenInOf(e).some((q) => ownModules(f, followers).includes(q.by))) fails.push(`${id}: ${f.context}${who(f)} must follow it, and nothing proves it does (a proof must name ${ownModules(f, followers).join(" or ")})`);
  }
  for (const [c, e] of Object.entries(places)) {
    if (!ctxs.includes(c as Context)) {
      fails.push(`${id}: proven in ${c}, which its declaration doesn't name`);
      continue;
    }
    const here = followers.filter((f) => f.context === c);
    for (const p of pathsOf(e)) if (!here.some((f) => servedBy(f, p.seam))) fails.push(`${id} × ${c}: proven at ${p.seam}, which names no module that follows it there${here.map(who).join("")}`);
    // A place that follows at a pass of its own is looked at either side of one: only a proof that drives the pass can
    // tell "at its next pass" from "at once" or "never"; and a place promised at once is never given a pass to catch up.
    for (const p of pathsOf(e)) {
      const served = here.filter((f) => servedBy(f, p.seam));
      if (!served.length || !("seam" in p)) continue;
      const stepped = served.find((f) => STEPPED.has(f.when));
      const passes = !!stepped;
      const step = (p as PlaceProof<unknown>).step;
      if (passes && !step) fails.push(`${id} × ${c} (${p.seam}): follows it from its next ${stepped?.when === "next-step" ? "step" : "pass"}, and its proof drives no ${stepped?.when === "next-step" ? "step" : "pass"} (step), so a place that follows at once, or never, would pass`);
      if (!passes && step) fails.push(`${id} × ${c} (${p.seam}): its proof drives ${step.name} (step), and no follower it proves waits for one, so a place promised at once would pass while it lags`);
    }
    for (const q of pendsOf(e)) if (!here.some((f) => waitsFor(f, q))) fails.push(`${id} × ${c}: pending for ${q.by}, which no follower there names`);
    for (const q of provenInOf(e)) if (!here.some((f) => ownModules(f, followers).includes(q.by))) fails.push(`${id} × ${c}: proven in ${q.provenIn} for ${q.by}, which no follower there names as its own`);
  }
  return fails;
}

/**
 * Moments that name a new thing (a new chat, a chat's first message, session, worker, run, process start, proposal, a restart): what existed before the
 * save keeps the earlier value. At every other moment a thing that already exists follows the change
 * from its next use (its next turn, message, check, upload).
 */
const KEEPS_EARLIER: ReadonlySet<Moment> = new Set<Moment>(["next-new-chat", "first-message", "next-session", "next-worker", "next-process", "next-merge-thread", "next-landing", "next-review", "next-cleanup", "after-restart", "next-reload", "once-merged", "next-proposal"]);
const later = (f: Follower): boolean => KEEPS_EARLIER.has(f.when);
/** Moments that wait for a step of something that runs by itself (the pool agent's pass, the merge queue's next step): proven either side of one (PlaceProof.step). */
const STEPPED: ReadonlySet<Moment> = new Set<Moment>(["next-pass", "next-step"]);

/**
 * Prove one setting. Returns the failures, each a sentence naming the setting, the place and the value;
 * none means proven. Never throws for a failure of the setting itself (a thrown place is a failure too).
 */
export async function proveSetting(decl: Setting<any>, binding: SettingBinding, env: ProofEnv, mutant?: Mutant): Promise<string[]> {
  const fails: string[] = [];
  const id = decl.id;
  const ctxs = contextsOf(decl);
  fails.push(...coverageOf(decl, binding));
  if (fails.length) return fails;

  const values = valuesOf(decl, binding);
  if (values.length < 2) return [`${id}: fewer than 2 values to try (give the binding its values)`];
  for (const [part, p] of partsOf(binding))
    if (!isPendingEntry(p) && p.by === "value" && !values.some((v) => isDeepStrictEqual(v, p.value))) fails.push(`${id}#${part}: proven by ${show(p.value)}, a value its binding never tries`);
  for (const c of ctxs)
    for (const p of pathsOf(binding.places[c])) {
    const outs = values.map((v) => p.expect(v));
    if (outs.every((o) => isDeepStrictEqual(o, outs[0]))) fails.push(`${id} × ${c} (${p.seam}): every value tried is expected to come out the same (${show(outs[0])}), so a place that ignores it would pass`);
    }
  if (fails.length) return fails;

  // `before`: the value saved before this one, which a place with a step still acts on until the step runs.
  const act = async (c: Context, value: unknown, what: string, restarted = false, before?: { value: unknown }): Promise<void> => {
    for (const p of pathsOf(binding.places[c])) await actOn(c, p, value, what, restarted, before);
  };
  const actOn = async (c: Context, p: PlaceProof<unknown, unknown>, value: unknown, what: string, restarted = false, before?: { value: unknown }): Promise<void> => {
    let got: unknown;
    if (restarted && p.restart)
      try {
        await p.restart.run(env);
      } catch (e) {
        fails.push(`${id} × ${c} (${p.seam}) ${what}: its restart threw: ${(e as Error).message}`);
        return;
      }
    if (p.step) {
      if (before) {
        let early: unknown;
        try {
          early = await p.observe(env);
        } catch (e) {
          early = `threw: ${(e as Error).message}`;
        }
        const wantEarly = p.expect(before.value);
        if (!isDeepStrictEqual(early, wantEarly)) fails.push(`${id} × ${c} (${p.seam}) ${what}, before ${p.step.name}: expected ${show(wantEarly)}, got ${show(early)}`);
      }
      try {
        await p.step.run(env);
      } catch (e) {
        fails.push(`${id} × ${c} (${p.seam}) ${what}: ${p.step.name} threw: ${(e as Error).message}`);
        return;
      }
      what = `${what}, after ${p.step.name}`;
    }
    try {
      got = await p.observe(env);
    } catch (e) {
      fails.push(`${id} × ${c} (${p.seam}) ${what}: the place threw: ${(e as Error).message}`);
      return;
    }
    const want = p.expect(value);
    if (!isDeepStrictEqual(got, want)) fails.push(`${id} × ${c} (${p.seam}) ${what}: expected ${show(want)}, got ${show(got)}`);
  };

  // Each setting is proven from a store that holds nothing else, so another setting's last value never
  // decides this one's outcome; what it needs set first is its binding's `prepare`.
  removeKey(env.files, decl.store, "");
  await binding.prepare?.(env);
  // Missing means the default: the key gone, or the whole store where the owner reads it as none without the key.
  removeKey(env.files, decl.store, binding.missing ? "" : decl.key);
  if (binding.missing && snapshotFile(env.files, decl.store) !== null) fails.push(`${id}: its store's file is still there after its removal, so the default isn't proven with it missing`);
  for (const c of ctxs) await act(c, decl.default, "with nothing stored", true);
  if (binding.missing) await binding.prepare?.(env);

  let prev: unknown = decl.default;
  // The opened paths offered a handle before some save, and those that took one (NOTHING_OPEN takes none).
  const offered = new Set<PlaceProof<unknown, unknown>>();
  const took = new Set<PlaceProof<unknown, unknown>>();
  const followers = isSetting(decl) ? decl.followers : [];
  for (const v of [...values, values[0]]) {
    // Handles on things that exist before the save: a later moment keeps the earlier value on them; an
    // at-once or next-turn place must show the new value through them too (a value cached at start fails).
    const handles: { c: Context; p: PlaceProof<unknown, unknown>; h: unknown; keeps: boolean; cached?: unknown }[] = [];
    for (const f of followers)
      // Each follower's handles on its own paths only (a seam naming one of its own modules, as coverage reads it):
      // two followers of one place at different moments each judge their own path.
      for (const p of pathsOf(binding.places[f.context]).filter((q) => ownModules(f, followers).some((m) => names(q.seam, m)))) {
        const o = p.opened;
        if ("none" in o || "pending" in o) continue;
        offered.add(p);
        const h = await o.take(env);
        if (h === NOTHING_OPEN) continue;
        took.add(p);
        // The cached-at-start mutant: the thing keeps what it did when it was made, whatever is saved later.
        const cached = mutant?.kind === "cached-at-start" ? await o.observe(h, env) : undefined;
        handles.push({ c: f.context, p, h, keeps: later(f), ...(mutant?.kind === "cached-at-start" ? { cached } : {}) });
      }
    const before = snapshotFile(env.files, decl.store);
    const sent: string[] = [];
    const res = await binding.save(v, { ...env, request: (path, init) => (sent.push(`${(init?.method ?? "GET").toUpperCase()} ${path.split("?")[0]}`), env.request(path, init)) });
    // A value another part saves (Clear Override's) goes through that button's own route, not the save's.
    const anotherButtons = partsOf(binding).some(([, p]) => !isPendingEntry(p) && p.by === "value" && isDeepStrictEqual(p.value, v));
    for (const [part, p] of partsOf(binding)) if (!isPendingEntry(p) && p.by === "save" && !anotherButtons && !sent.includes(p.route)) fails.push(`${id}#${part}: proven as its save, and saving ${show(v)} sent ${sent.length ? sent.join(", ") : "nothing"}, not ${p.route}`);
    for (const [part, p] of partsOf(binding))
      if (!isPendingEntry(p) && p.by === "value" && isDeepStrictEqual(p.value, v) && !sent.includes(p.route)) fails.push(`${id}#${part}: proven by saving ${show(v)}, and that save sent ${sent.length ? sent.join(", ") : "nothing"}, not its own ${p.route}`);
    if (!res.ok) {
      fails.push(`${id}: saving ${show(v)} was refused (${res.status}: ${await res.text().catch(() => "")})`);
      continue;
    }
    if (mutant && mutant.kind !== "cached-at-start") applyMutant(mutant, decl, env, { before, value: v, other: prev });
    for (const c of ctxs) await act(c, v, `after saving ${show(v)}`, false, { value: prev });
    for (const { c, p, h, keeps, ...m } of handles) {
      const o = p.opened as Exclude<PlaceProof<unknown>["opened"], { none: string } | { pending: string }>;
      const got = "cached" in m ? m.cached : await o.observe(h, env).catch((e: Error) => `threw: ${e.message}`);
      const want = p.expect(keeps ? prev : v);
      if (!isDeepStrictEqual(got, want)) fails.push(`${id} × ${c} (${p.seam}): one made before saving ${show(v)} should ${keeps ? "keep" : "follow it to"} ${show(want)}, got ${show(got)}`);
    }
    prev = v;
  }

  for (const p of offered) if (!took.has(p)) fails.push(`${id} (${p.seam}): its opened handle found nothing open before every save, so nothing proves what a thing made before a save does`);

  // A setting kept in the browser is saved by the page's own call with what its control offers: nothing between them
  // refuses, so the generated values aren't sent (a binding's own `malformed` still is).
  for (const m of STORES[decl.store].place === "browser" ? [] : malformedOf(decl)) {
    const res = await binding.save(m.raw, env);
    const text = await res.text().catch(() => "");
    if (res.ok) fails.push(`${id}: ${show(m.raw)} was accepted; it must be refused`);
    else if (m.words && !text.includes(m.words)) fails.push(`${id}: ${show(m.raw)} was refused in other words than its rule's (${m.words}): ${text}`);
    for (const c of ctxs) await act(c, prev, `after refusing ${show(m.raw)}`);
  }
  for (const m of binding.malformed ?? []) {
    const res = await m.send(m.body, env);
    const text = await res.text().catch(() => "");
    if (res.ok) fails.push(`${id}: ${show(m.body)} was accepted; it must be refused`);
    else if (typeof m.error === "string" ? !text.includes(m.error) : !m.error.test(text)) fails.push(`${id}: ${show(m.body)} was refused in other words: ${text}`);
    for (const c of ctxs) await act(c, prev, `after refusing ${show(m.body)}`);
  }
  for (const r of binding.refusedHere ?? []) {
    const res = await binding.save(r.value, env);
    const text = await res.text().catch(() => "");
    if (res.ok) fails.push(`${id}: ${show(r.value)} was accepted here; it is listed as refused (${r.why})`);
    else if (typeof r.error === "string" ? !text.includes(r.error) : !r.error.test(text)) fails.push(`${id}: ${show(r.value)} was refused in other words: ${text}`);
    for (const c of ctxs) await act(c, prev, `after refusing ${show(r.value)}`);
  }
  // Its confirmation, last: an accepted one saves.
  const asks = confirmBound(decl, binding.confirm);
  if (asks) fails.push(asks);
  else if (binding.confirm && !isPendingEntry(binding.confirm))
    fails.push(
      ...(await confirmAsked(
        decl,
        binding.confirm,
        env,
        async () => {
          for (const c of ctxs) await act(c, prev, "after a declined confirmation");
        },
        // Each case starts from the last good value: an earlier case, accepted, saved its own.
        async () => void (await binding.save(prev, env)),
      )),
    );
  return fails;
}

/** A confirmation is bound exactly when declared: the failure, or null. */
function confirmBound(decl: Decl, c: ConfirmProof | Pending | undefined): string | null {
  const words = confirmOf(decl);
  if (!words) return c ? `${decl.id}: a confirmation is bound, and its declaration says it asks nothing first` : null;
  return c ? null : `${decl.id}: asks first ("${words}"), and nothing proves it does (bind its confirm, or make it {pending})`;
}
/** Declined and accepted: asked in the declared words, sent only when accepted; `stillBefore` checks the places after a declined one. */
async function confirmAsked(decl: Decl, c: ConfirmProof, env: ProofEnv, stillBefore: () => Promise<void>, beforeCase?: () => Promise<void>): Promise<string[]> {
  const id = decl.id;
  const words = confirmOf(decl)!;
  const asks = confirmPattern(words);
  const by = (decl as { confirmBy?: { module: string; name: string } }).confirmBy;
  const fails: string[] = [];
  if (by && !names(c.seam, by.module)) fails.push(`${id} (${c.seam}): its question is built by ${by.module} ${by.name}, and the confirmation's seam doesn't name that module`);
  const cases = "cases" in c ? c.cases : [{ what: "", step: c.step }];
  if (!cases.length) fails.push(`${id} (${c.seam}): a confirmation with no case`);
  for (const k of cases) {
    const at = `${id} (${c.seam}${k.what ? `, ${k.what}` : ""})`;
    if ("cases" in c) await beforeCase?.();
    for (const answer of [false, true]) {
      let out: Awaited<ReturnType<ConfirmStep>>;
      try {
        out = await k.step(answer, env);
      } catch (e) {
        fails.push(`${at}: the confirmation threw: ${(e as Error).message}`);
        continue;
      }
      if (out.asked === null) fails.push(`${at}: the change asked nothing first; it must ask "${words}"`);
      else if (by) {
        // Exactly the words the declared function built for this case: the screen shows them, so nothing else will do.
        if (typeof out.built !== "string") fails.push(`${at}: ${by.module} ${by.name} built no question for this case, and it asked ${show(out.asked)}`);
        else if (out.asked !== out.built) fails.push(`${at}: asked ${show(out.asked)}, not the words ${by.name} built (${show(out.built)})`);
      } else if (!asks.test(out.asked)) fails.push(`${at}: asked ${show(out.asked)}, not "${words}"`);
      if (out.sent !== answer) fails.push(`${at} ${answer ? "accepted" : "declined"}: the ${isAction(decl) ? "press" : "save"} was ${out.sent ? "sent" : "not sent"}`);
      if (!answer) await stillBefore();
    }
  }
  return fails;
}

/**
 * A button's confirmation: bound exactly when declared, and where proven, asked in the declared words, nothing sent
 * when declined (every place still shows its `before`), the press sent when accepted.
 */
async function proveConfirm(decl: Decl, binding: ActionBinding, env: ProofEnv): Promise<string[]> {
  const bound = confirmBound(decl, binding.confirm);
  if (bound) return [bound];
  const c = binding.confirm;
  if (!c || isPendingEntry(c)) return [];
  const fails: string[] = [];
  // Something for each place to show before a declined press, made first (again for each case: an earlier one,
  // accepted, pressed); it must still show `before` after it.
  const handles: { c: string; p: EffectProof; h: unknown }[] = [];
  const arrange = async () => {
    handles.length = 0;
    for (const [ctx, entry] of Object.entries(binding.places))
      for (const p of pathsOf(entry as PlaceEntry<unknown>) as unknown as EffectProof[]) handles.push({ c: ctx, p, h: await p.arrange(env) });
  };
  await arrange();
  fails.push(
    ...(await confirmAsked(
      decl,
      c,
      env,
      async () => {
        for (const { c: ctx, p, h } of handles) {
          const got = await p.observe(h, env).catch((e: Error) => `threw: ${e.message}`);
          if (!isDeepStrictEqual(got, p.before)) fails.push(`${decl.id} × ${ctx} (${p.seam}) after a declined confirmation: expected ${show(p.before)}, got ${show(got)}`);
        }
      },
      arrange,
    )),
  );
  return fails;
}

/**
 * The reviewed reasons a place may be restarted before it is looked at with nothing stored (PlaceProof.restart), each
 * "<id> × <context> (<module>): <why>" (settings-proof/restart.json). A binding's restart names its module as its seam's
 * first word; one proven in a test file of its own, the module that file proves (proveOnePlace refuses one not listed).
 * settings-proof/bindings.test.ts checks the list both ways.
 */
const REVIEWED_RESTARTS: readonly string[] = JSON.parse(readFileSync(new URL("./restart.json", import.meta.url), "utf8")).restart;
/** The reviewed places with nothing that outlives a save (settings-proof/none.json): proveOnePlace refuses one not listed. */
const REVIEWED_NONE: readonly string[] = JSON.parse(readFileSync(new URL("./none.json", import.meta.url), "utf8")).none;
export const restartEntry = (id: string, context: string, by: string, why: string): string => `${id} × ${context} (${by}): ${why}`;
/** The restarts a binding's places use, as restart.json lists them. */
export const restartPlaces = (id: string, b: SettingBinding | ActionBinding): string[] =>
  Object.entries(b.places).flatMap(([c, p]) => pathsOf(p as PlaceEntry<unknown>).flatMap((q) => (q.restart ? [restartEntry(id, c, q.seam.split(/\s+/)[0]!, q.restart.why)] : [])));

/**
 * Prove one follower of a setting in a test file of its own (see ProvenIn): the declaration narrowed to the follower in
 * `context` whose modules include `by`, with `proof` its place; the rest of the binding (save, values, prepare) as bound.
 */
export function proveOnePlace(decl: Setting<any>, context: Context, by: string, binding: SettingBinding, proof: PlaceProof<any, any>, env: ProofEnv): Promise<string[]> {
  if (proof.restart && !REVIEWED_RESTARTS.includes(restartEntry(decl.id, context, by, proof.restart.why)))
    return Promise.resolve([`${restartEntry(decl.id, context, by, proof.restart.why)}: a restart not reviewed: list it in settings-proof/restart.json, word for word`]);
  // A {none} here is reviewed as a binding's is (settings-proof/none.json, "<id> × <context>: <why>"), word for word.
  const none = proof.opened && "none" in proof.opened ? `${decl.id} × ${context}: ${proof.opened.none}` : null;
  if (none && !REVIEWED_NONE.includes(none)) return Promise.resolve([`${none}: a {none} not reviewed: list it in settings-proof/none.json, word for word, or drive its handle`]);
  const followers = decl.followers.filter((f) => f.context === context && f.by?.includes(by));
  if (followers.length !== 1) return Promise.resolve([`${decl.id} × ${context}: no one follower there names ${by}`]);
  const one = { ...decl, followers } as unknown as Setting<any>;
  const { confirm: _c, ...rest } = binding;
  return proveSetting(one, { ...rest, places: { [context]: proof } }, env);
}

/**
 * Prove one effect of a button in a test file of its own (see ProvenIn; its press starts a program, as Add Login's runs
 * `claude auth login`): the declaration narrowed to the effect in `context` whose modules include `by`, with `proof` its
 * place; the press, prepare and refusals as bound. Its confirmation and steps are proven with the rest of the binding.
 */
export function proveOneEffect(decl: Action, context: Context, by: string, binding: ActionBinding, proof: EffectProof<any>, env: ProofEnv): Promise<string[]> {
  const effects = decl.effects.filter((f) => f.context === context && f.by?.includes(by));
  if (effects.length !== 1) return Promise.resolve([`${decl.id} × ${context}: no one effect there names ${by}`]);
  const { confirm: _q, confirmBy: _b, ...one } = { ...decl, effects } as unknown as Action & { confirm?: string; confirmBy?: unknown };
  const { confirm: _c, parts: _p, ...rest } = binding;
  return proveAction(one as unknown as Action, { ...rest, places: { [context]: proof } }, env);
}

/** Rewrite what the place will read the way the mutant's bug would. */
function applyMutant(m: Mutant, decl: Setting<any>, env: ProofEnv, at: { before: string | null; value: unknown; other: unknown }): void {
  const raw = readKey(env.files, decl.store, decl.key);
  if (m.kind === "disconnected") restoreFile(env.files, decl.store, at.before);
  else if (m.kind === "constant") writeKey(env.files, decl.store, decl.key, decl.default);
  else if (m.kind === "wrong-polarity") writeKey(env.files, decl.store, decl.key, raw.found && typeof raw.value === "boolean" ? !raw.value : at.other);
  else if (m.kind === "wrong-scope") {
    if (!m.sibling) throw new Error("wrong-scope needs a sibling setting");
    restoreFile(env.files, decl.store, at.before);
    writeKey(env.files, m.sibling.store, m.sibling.key, raw.found ? raw.value : at.value);
  }
}

/**
 * Prove one button: every place it acts on shows exactly `before`, then exactly `after` once it is pressed through
 * its screen's route; each refusal is refused in its words and leaves the place as it was. The two must differ, or a
 * press that does nothing would pass. `pressInstead` (the self-test's mutant) replaces the press.
 */
export async function proveAction(decl: Decl, binding: ActionBinding, env: ProofEnv, pressInstead?: (env: ProofEnv) => Promise<Response>): Promise<string[]> {
  const id = decl.id;
  const fails = [...coverageOf(decl, binding), ...stepsBound(decl, binding)];
  if (fails.length) return fails;
  await binding.prepare?.(env);
  // Every route the action's own press sends, as the screen presses it (through its confirmation too).
  const sent: string[] = [];
  const recording: ProofEnv = { ...env, request: (path, init) => (sent.push(`${(init?.method ?? "GET").toUpperCase()} ${path.split("?")[0]}`), env.request(path, init)) };
  const press = (_e: ProofEnv) => (pressInstead ?? binding.press)(recording);
  const c = binding.confirm;
  const rec = (st: ConfirmStep): ConfirmStep => (answer) => st(answer, recording);
  const recorded: ConfirmProof | Pending | undefined = c && !isPendingEntry(c) ? ("cases" in c ? { seam: c.seam, cases: c.cases.map((k) => ({ what: k.what, step: rec(k.step) })) } : { seam: c.seam, step: rec(c.step) }) : c;
  fails.push(...(await proveConfirm(decl, { ...binding, confirm: recorded }, env)));
  for (const [c, entry] of Object.entries(binding.places)) {
    for (const p of pathsOf(entry as PlaceEntry<unknown>) as unknown as EffectProof[]) {
      if (isDeepStrictEqual(p.before, p.after)) {
        fails.push(`${id} × ${c} (${p.seam}): before and after are the same (${show(p.before)}), so a press that does nothing would pass`);
        continue;
      }
      const look = async (h: unknown, what: string, want: unknown) => {
        let got: unknown;
        try {
          got = await p.observe(h, env);
        } catch (e) {
          got = `threw: ${(e as Error).message}`;
        }
        if (!isDeepStrictEqual(got, want)) fails.push(`${id} × ${c} (${p.seam}) ${what}: expected ${show(want)}, got ${show(got)}`);
      };
      const h = await p.arrange(env);
      await look(h, "before the press", p.before);
      const res = await press(env);
      if (!res.ok) fails.push(`${id}: the press was refused (${res.status}: ${await res.text().catch(() => "")})`);
      await look(h, "after the press", p.after);
      for (const r of binding.refusals ?? []) {
        const h2 = await p.arrange(env);
        const out = await r.send(env);
        const text = await out.text().catch(() => "");
        if (out.ok) fails.push(`${id}: ${r.what} was accepted; it must be refused`);
        else if (typeof r.error === "string" ? !text.includes(r.error) : !r.error.test(text)) fails.push(`${id}: ${r.what} was refused in other words: ${text}`);
        await look(h2, `after refusing ${r.what}`, p.before);
      }
    }
  }
  // Its steps, last: one sending the press's route, and one with an effect of its own, pressed on a thing made fresh.
  for (const [part, s] of partsOf(binding)) {
    if (isPendingEntry(s)) continue;
    if (s.by === "press" && !sent.includes(s.route)) fails.push(`${id}#${part}: proven as its press, and pressing sent ${sent.length ? [...new Set(sent)].join(", ") : "nothing"}, not ${s.route}`);
    if (s.by !== "effect") continue;
    const p = s.proof;
    const look = async (h: unknown, what: string, want: unknown) => {
      const got = await p.observe(h, env).catch((e: Error) => `threw: ${e.message}`);
      if (!isDeepStrictEqual(got, want)) fails.push(`${id}#${part} × ${s.context} (${p.seam}) ${what}: expected ${show(want)}, got ${show(got)}`);
    };
    const h = await p.arrange(env);
    await look(h, "before the step", p.before);
    const res = await s.press(env);
    if (!res.ok) fails.push(`${id}#${part}: the step was refused (${res.status}: ${await res.text().catch(() => "")})`);
    await look(h, "after the step", p.after);
  }
  return fails;
}

/**
 * What an action's steps (`parts`) can be checked for before anything runs: proven by a confirmation that is bound
 * and proven, by a refusal the binding has and runs (a place proven), by an effect at a place of the action's own (its
 * seam naming a module of that place's own) whose before and after differ, or a press the proof makes.
 */
function stepsBound(decl: Decl, binding: ActionBinding): string[] {
  const id = decl.id;
  const fails: string[] = [];
  const followers = followersOf(decl);
  const proven = Object.values(binding.places).some((e) => pathsOf(e as PlaceEntry<unknown>).length > 0);
  for (const [part, s] of partsOf(binding)) {
    if (isPendingEntry(s)) continue;
    if (s.by === "confirm" && (!binding.confirm || isPendingEntry(binding.confirm))) fails.push(`${id}#${part}: proven as its confirmation's accepted press, and its confirmation ${binding.confirm ? "waits" : "isn't bound"} (make the part pending too)`);
    if (s.by === "refusal" && !binding.refusals?.some((r) => r.what === s.what)) fails.push(`${id}#${part}: proven by the refusal "${s.what}", which its binding doesn't have`);
    if ((s.by === "refusal" || s.by === "press") && !proven) fails.push(`${id}#${part}: proven by its ${s.by === "press" ? "press" : "refusal"}, which runs only at a proven place, and every place waits`);
    if (s.by !== "effect") continue;
    const here = followers.filter((f) => f.context === s.context);
    if (!here.length) fails.push(`${id}#${part}: proven in ${s.context}, which its declaration doesn't name`);
    else if (!here.some((f) => ownModules(f, followers).some((m) => names(s.proof.seam, m)))) fails.push(`${id}#${part} × ${s.context}: proven at ${s.proof.seam}, which names no module that acts there${here.map(who).join("")}`);
    if (isDeepStrictEqual(s.proof.before, s.proof.after)) fails.push(`${id}#${part} × ${s.context} (${s.proof.seam}): before and after are the same (${show(s.proof.before)}), so a step that does nothing would pass`);
  }
  return fails;
}
