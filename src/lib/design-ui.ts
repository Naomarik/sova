/** Pure derivations behind the Design card and the Gallery: no DOM, no Solid, so they are unit-tested. */
import { designModelOrder, designSectionOf, type DesignSection } from "../../shared/design-models";
import { designEffortOf, designEffortReason, designHasEfforts, designRowEffort, DESIGN_DEFAULT_EFFORT, designPlan, type DesignLeftOut, type DesignChatView, type DesignCombine, type DesignCoordinatorView, type DesignModelChoice, type DesignPlan, type DesignRecord, type DesignRun, type DesignSetup, type DesignStatus, type DesignWaiting } from "../../shared/design";
import { waitingSentence, type ProviderWait } from "../../shared/provider-limits";
import { fireworksModelName, namedModel } from "../../shared/fireworks";
import { providerName } from "./cost-history";
import { claudeModelName } from "./format";

export type DesignRunView = DesignRun;
export type DesignCoordinatorInfo = DesignCoordinatorView;

/** A model's name on the Lookbook's cards, as everywhere in Sova: a Claude model by its catalog name ("Opus 5.5"), any
    other by the name the card holds (its id). */
export const designModelName = (m: { ref: string; name: string }): string => claudeModelName(m.ref) ?? fireworksModelName(m.ref) ?? m.name;

export const coordinatorOf = (view: DesignChatView | null): DesignCoordinatorInfo | null => view?.coordinator ?? null;

/** One provider's section of the picker, as its closed row tells it. */
export interface DesignSectionState extends DesignSection {
  /** Its models' refs, best first. */
  refs: string[];
  count: number;
  on: number;
  /** "glm-5.3, glm-5.2, glm-5.3-highspeed, +4", or "None designing". */
  summary: string;
}

/** The picker's order: per provider, favorites, then the ranked list, then the rest newest first. */
export const orderedModels = (models: readonly DesignModelChoice[]): DesignModelChoice[] => designModelOrder(models);

/** The designing models of a section on one line: the first 3 by name, then how many more. */
export function sectionSummary(designing: readonly string[]): string {
  if (designing.length === 0) return "None designing";
  const shown = designing.slice(0, 3);
  return designing.length > 3 ? `${shown.join(", ")}, +${designing.length - 3}` : shown.join(", ");
}

/** An effort level as its menu and the summaries word it: "low" Low, "xhigh" Extra High. */
export function effortLabel(level: string): string {
  if (level === "xhigh") return "Extra High";
  return level ? level[0]!.toUpperCase() + level.slice(1) : level;
}

/** What a designer's effort reads as on the card when it isn't picked yet. */
export const NO_EFFORT = "no effort";

/** The effort a designing row names in a provider's summary, or null for none to name: on an older card (no
    `pickEffort`) the default (low) and a model with none to pick go unnamed; on a newer one every picked level is
    named, and one not picked yet says so. */
const namedEffort = (m: DesignModelChoice, card: Pick<DesignSetup, "pickEffort">): string | null => {
  if (!designHasEfforts(m)) return null;
  const level = designRowEffort(card, m);
  if (level === undefined) return NO_EFFORT;
  if (!level) return null;
  return card.pickEffort || level !== DESIGN_DEFAULT_EFFORT ? effortLabel(level) : null;
};

/** The sections a setup's models fall into, in the picker's order; `hidden` sections (the user's) are left out.
    A section's summary names each designing model, with its effort ("Opus 5.5 · High"; an older card leaves Low out). */
export function designSections(models: readonly DesignModelChoice[], hidden: readonly string[] = [], card: Pick<DesignSetup, "pickEffort"> = {}): DesignSectionState[] {
  const out = new Map<string, DesignSectionState & { designing: string[] }>();
  for (const m of orderedModels(models)) {
    const sec = designSectionOf(m.ref);
    if (hidden.includes(sec.id)) continue;
    const held = out.get(sec.id) ?? { ...sec, refs: [], count: 0, on: 0, summary: "", designing: [] };
    held.refs.push(m.ref);
    held.count++;
    if (m.design) {
      held.on++;
      const effort = namedEffort(m, card);
      held.designing.push(effort ? `${designModelName(m)} · ${effort}` : designModelName(m));
    }
    out.set(sec.id, held);
  }
  return [...out.values()].map(({ designing, ...s }) => ({ ...s, summary: sectionSummary(designing) }));
}

/** A designer with its effort, as the closed Models row names it: "Opus 5.5 High", "Opus 5.5 (no effort)" while it
    isn't picked, a model with no effort to pick by name alone. */
export function designerWithEffort(m: DesignModelChoice, card: Pick<DesignSetup, "pickEffort">): string {
  const level = designHasEfforts(m) ? designRowEffort(card, m) : null;
  return level === undefined ? `${designModelName(m)} (${NO_EFFORT})` : level ? `${designModelName(m)} ${effortLabel(level)}` : designModelName(m);
}

/** The closed Models row: the designers by name, each with its effort ("Opus 5.5 High · glm-5.3 Low"; a model with no
    effort to pick by name alone), the Creative Director, and the count. */
export function modelsSummary(setup: Pick<DesignSetup, "models" | "pickEffort">): { designers: string; designerList: string[]; coordinator: string; count: string } {
  const designers = orderedModels(setup.models)
    .filter((m) => m.design)
    .map((m) => designerWithEffort(m, setup));
  const coordinator = setup.models.find((m) => m.coordinator);
  return {
    designers: designers.join(" · ") || "None designing",
    // One entry per designer with its effort, so a line breaks only between them, never inside a name.
    designerList: designers,
    coordinator: `Creative Director: ${coordinator ? designModelName(coordinator) : "none"}`,
    count: plural(designers.length, "model"),
  };
}

/** One model row's effort: the level it runs at now. */
export function setEffort(setup: DesignSetup, ref: string, effort: string): DesignSetup {
  return { ...setup, models: setup.models.map((m) => (m.ref === ref ? { ...m, effort } : m)) };
}

/** The levels, lowest first, that sort the set-all menu; a level a model names that isn't here goes last. */
const EFFORT_ORDER = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** The set-all effort menu: each level some designer takes, lowest first, with the designers that don't take it, and
    the level every designer that takes efforts shares now (null: they differ, or one isn't picked). Designers with no
    effort to pick don't count. */
export function effortForAll(setup: Pick<DesignSetup, "models" | "pickEffort">): { levels: { level: string; missing: string[] }[]; shared: string | null; designers: number } {
  const rows = orderedModels(setup.models).filter((m) => m.design && designHasEfforts(m));
  const all = new Set(rows.flatMap((m) => m.efforts ?? []));
  const rank = (l: string) => (EFFORT_ORDER.includes(l) ? EFFORT_ORDER.indexOf(l) : EFFORT_ORDER.length);
  const levels = [...all].sort((a, b) => rank(a) - rank(b)).map((level) => ({ level, missing: rows.filter((m) => !(m.efforts ?? []).includes(level)).map(designModelName) }));
  const now = new Set(rows.map((m) => designRowEffort(setup, m)));
  const only = now.size === 1 ? [...now][0] : null;
  return { levels, shared: typeof only === "string" ? only : null, designers: rows.length };
}

/** Set-all: every designer that takes this level runs at it; one that doesn't keeps what it had. */
export function setEffortAll(setup: DesignSetup, level: string): DesignSetup {
  return { ...setup, models: setup.models.map((m) => (m.design && (m.efforts ?? []).includes(level) ? { ...m, effort: level } : m)) };
}

/** The set-all row's note: who it leaves as they are ("Opus 5.5 doesn't take it."), or "". */
export function effortAllMissing(names: readonly string[]): string {
  if (!names.length) return "";
  return names.length === 1 ? `${names[0]} doesn't take it.` : names.length === 2 ? `${names[0]} and ${names[1]} don't take it.` : `${names[0]} and ${names.length - 1} more don't take it.`;
}

const andList = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;

/** The sentence naming one provider left off the card and why; the models the chat asked for from it, when any. */
export function leftOutSentence(l: DesignLeftOut): string {
  const asked = l.models?.length ? andList(l.models.map(namedModel)) : "";
  const which = asked ? `, so ${asked} ${l.models!.length === 1 ? "isn't" : "aren't"} listed.` : ", so it isn't listed.";
  switch (l.why) {
    case "not-running":
      return `${l.name} isn't running${which}`;
    case "signed-out":
      return `${l.name}'s sign-in has expired${which}`;
    case "bad-key":
      return `${l.name} refused its key${which}`;
    case "no-key":
      return `${l.name} has no key${which}`;
    case "not-downloaded":
      return asked ? `${asked} ${l.models!.length === 1 ? "isn't" : "aren't"} downloaded in ${l.name}, so ${l.models!.length === 1 ? "it isn't" : "they aren't"} listed.` : `${l.name}'s models that aren't downloaded aren't listed.`;
  }
}

/** The models the chat asked for that sit in a provider the user hid. */
export const hiddenAskedLine = (asked: readonly string[]): string => `${andList(asked.map(namedModel))} ${asked.length === 1 ? "is" : "are"} in a provider you hid.`;

/** The quiet line under the providers: what was left off and why, then the hidden count ("2 hidden"), which a Show
    beside it brings back. Empty parts are absent. */
export function leftOutLine(run: Pick<DesignRun, "leftOut" | "hiddenSections" | "hiddenAsked">): { text: string; hidden: string } {
  const parts = (run.leftOut ?? []).map(leftOutSentence);
  if (run.hiddenAsked?.length) parts.push(hiddenAskedLine(run.hiddenAsked));
  const n = run.hiddenSections?.length ?? 0;
  return { text: parts.join(" "), hidden: n ? `${n} hidden` : "" };
}

/** The models a search finds: every word of it in the name or the provider/id, in the picker's order. */
export function searchModels(models: readonly DesignModelChoice[], query: string): DesignModelChoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return orderedModels(models).filter((m) => {
    const hay = `${designModelName(m)} ${m.name} ${m.ref} ${designSectionOf(m.ref).name}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Moves the Coordinator mark to a model: exactly one holds it, whether or not that one designs. */
export function moveCoordinator(setup: DesignSetup, ref: string): DesignSetup {
  return { ...setup, models: setup.models.map((m) => ({ ...m, coordinator: m.ref === ref })) };
}

export function toggleModel(setup: DesignSetup, ref: string, on: boolean): DesignSetup {
  return { ...setup, models: setup.models.map((m) => (m.ref === ref ? { ...m, design: on } : m)) };
}

/** A section's All: Design on or off for every model in that section, and only those. */
export function toggleGroup(setup: DesignSetup, sectionId: string, on: boolean): DesignSetup {
  return { ...setup, models: setup.models.map((m) => (designSectionOf(m.ref).id === sectionId ? { ...m, design: on } : m)) };
}

export function toggleDirection(setup: DesignSetup, name: string, on: boolean): DesignSetup {
  return { ...setup, directions: setup.directions.map((d) => (d.name === name ? { ...d, on } : d)) };
}

export function toggleLayout(setup: DesignSetup, name: string, on: boolean): DesignSetup {
  return { ...setup, layouts: (setup.layouts ?? []).map((d) => (d.name === name ? { ...d, on } : d)) };
}

export const setCombine = (setup: DesignSetup, combine: DesignCombine): DesignSetup => ({ ...setup, combine });

export type DesignSetupCount = DesignPlan & { designs: number };

/** The plan's figures, for the count line, the limits and Start. */
export function setupCount(setup: DesignSetup): DesignSetupCount {
  const plan = designPlan(setup);
  return { ...plan, designs: plan.items.length };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "6 designs · 3 pairs · 2 models", "18 designs · 3 styles × 3 layouts · 2 models", or with no layout
    "6 designs · 3 styles · 2 models". */
export function setupSummary(c: DesignSetupCount): string {
  const how = !c.layouts ? plural(c.styles, "style") : c.combine === "every" ? `${plural(c.styles, "style")} × ${plural(c.layouts, "layout")}` : plural(c.pairs, "pair");
  return `${plural(c.designs, "design")} · ${how} · ${plural(c.models, "model")}`;
}

/** A row's ticked names on one line, or what it reads with none. */
export const tickedLine = (list: readonly { name: string; on: boolean }[], none: string): string => list.filter((d) => d.on).map((d) => d.name).join(", ") || none;

/** The pairs a Pair Up run deals, per model, in order; with no model ticked, as one model would deal them. */
function pairsByModel(setup: DesignSetup): { model: string; pairs: string[] }[] {
  const designing = setup.models.some((m) => m.design);
  const plan = designPlan(designing ? setup : { ...setup, models: [{ ref: "", name: "", design: true, coordinator: false, vision: true, route: "tool" }] });
  const out: { model: string; pairs: string[] }[] = [];
  for (const i of plan.items) {
    let held = out.find((x) => x.model === i.model);
    if (!held) out.push((held = { model: i.model, pairs: [] }));
    held.pairs.push(`${i.style} + ${i.layout}`);
  }
  return out;
}

/** The combine row's line, and its full text for the title: what the plan will make of styles and layouts. */
export function pairsLine(setup: DesignSetup): { text: string; full: string } {
  const styles = setup.directions.filter((d) => d.on).length;
  const layouts = (setup.layouts ?? []).filter((d) => d.on).length;
  if (!layouts) {
    const text = "No layout ticked: each designer arranges its own page.";
    return { text, full: text };
  }
  if (!styles) {
    const text = "Tick a style to pair with these layouts.";
    return { text, full: text };
  }
  if (setup.combine === "every") {
    const text = `Every style in every layout: ${plural(styles * layouts, "design")} for each model.`;
    return { text, full: text };
  }
  const per = pairsByModel(setup);
  const seen = new Set<string>();
  const unique = per.flatMap((m) => m.pairs).filter((p) => !seen.has(p) && !!seen.add(p));
  const names = new Map(setup.models.map((m) => [m.ref, designModelName(m)]));
  const full = per.length > 1 ? per.map((m) => `${names.get(m.model) ?? m.model}: ${m.pairs.join(" · ")}`).join("\n") : unique.join(" · ");
  return { text: unique.join(" · "), full };
}

/** Whether Shuffle can deal anything different: Pair Up, with 2 or more of both styles and layouts. */
export function canShuffle(setup: DesignSetup): boolean {
  if (setup.combine === "every") return false;
  return setup.directions.filter((d) => d.on).length > 1 && (setup.layouts ?? []).filter((d) => d.on).length > 1;
}

/** Shuffle: a new seed whose pairs differ from the ones shown, when any other dealing exists. */
export function shufflePairs(setup: DesignSetup, random: () => number = Math.random): DesignSetup {
  const now = pairsLine(setup).full;
  for (let i = 0; i < 32; i++) {
    const pairSeed = 1 + Math.floor(random() * 0xfffffffe);
    const next = { ...setup, pairSeed };
    if (pairsLine(next).full !== now) return next;
  }
  return setup;
}

/** Why Start Creative Director can't be pressed yet, or null. No size is refused: a large launch asks once, at Start on the brief. */
export function setupBlocked(setup: DesignSetup): string | null {
  const c = setupCount(setup);
  if (!setup.brief.trim()) return "Say what to design first.";
  if (c.models === 0) return "Pick at least 1 model to design.";
  if (c.styles === 0) return "Pick at least 1 style.";
  if (!setup.models.some((m) => m.coordinator)) return "Pick a model to be the Creative Director.";
  return designEffortReason(setup)?.sentence ?? null;
}

/** The card's title: the first line of the brief, short enough for a head. */
export function briefTitle(brief: string): string {
  const line = brief.split("\n", 1)[0]?.trim() ?? "";
  return line.length > 64 ? `${line.slice(0, 63).trimEnd()}…` : line || "New design";
}

/** A run's card title names its state: "Lookbook · Brief" until a design exists, then "Lookbook · 6 designs". */
export function lookbookTitle(designs: number): string {
  return `Lookbook · ${designs > 0 ? plural(designs, "design") : "Brief"}`;
}

export const STATUS_WORD: Record<DesignStatus, string> = { queued: "Queued", writing: "Writing", fixing: "Fixing", ready: "Ready", failed: "Failed", stopped: "Stopped" };

/** Removed while still waiting for its first session: it never started, so it reads as waiting, never as stopped. */
export const designNeverStarted = (d: DesignRecord): boolean => d.status === "stopped" && !!d.stopped?.waiting;

/** Its session is at work on it, or about to be: the page isn't finished, or a finished one is being changed. */
const designAtWork = (d: DesignRecord): boolean => !d.removed && (d.status === "queued" || d.status === "writing" || d.status === "fixing" || (d.status === "ready" && d.workerState === "working"));

/** Whether it could be waiting for its provider: at work, in a session of its own. */
export const designMayWait = (d: DesignRecord): boolean => designAtWork(d) && !!d.sessionId && !d.sessionEnded;

/** A session's wait on its provider's At once limit now, by session id (lib/provider-waiting `providerWait`). */
export type SessionWaits = (sessionId: string | undefined) => ProviderWait | undefined;

/** The design's wait on its provider, at any point in its turn. The waiting feed lags by a poll, so a design that has
    finished, failed, stopped or been set aside shows none whatever the feed still says. */
export const designWait = (d: DesignRecord, waits: SessionWaits): ProviderWait | undefined => (designMayWait(d) ? waits(d.sessionId) : undefined);

/** Whether a wait makes it read Queued, on its chip and in the counts alike. A finished design being changed keeps
    Working and counts as ready: only its waiting line says it waits. */
export const designReadsQueued = (d: DesignRecord, wait: ProviderWait | undefined): boolean => !!wait && d.status !== "ready";

/** "Waiting for Ollama Cloud · 10 of 10 in use", or "" with no wait: the app's one waiting sentence, the provider by name. */
export const designWaitLine = (wait: ProviderWait | undefined): string => (wait ? waitingSentence({ ...wait, provider: providerName(wait.provider) }) : "");

/** What a tile says over its picture before its model's first reply, or "" once that has begun. */
export function designQueuedLine(d: DesignRecord, wait?: ProviderWait): string {
  if (d.status !== "queued") return "";
  return designWaitLine(wait) || "Waiting for its model to answer";
}

/** Messages wait for this session, or one couldn't be delivered (what the tiles and the bottom bar say of them). */
export const hasQueued = (x: { waiting?: readonly DesignWaiting[] }): boolean => !!x.waiting?.some((w) => w.state === "queued");
export const undeliveredOf = (x: { waiting?: readonly DesignWaiting[] }): DesignWaiting | undefined => x.waiting?.find((w) => w.state === "undelivered");

/** The line for a message that came back, where its box isn't on screen: why, and where the words are. */
export const undeliveredLine = (w: DesignWaiting, chat: string): string =>
  `${(w.error || "That message couldn't be delivered.").replace(/[.\s]*$/, ".")}${w.by === "user" ? ` Open ${chat} and your message is back in the box.` : ""}`;

/** " · 7 min", how long its session has been at the think under way, by the minute clock's `now`; "" in its first minute,
    where its start isn't known, and once a page is on the tile. */
function thinkingMinutes(d: DesignRecord, now: number): string {
  if (d.live || d.versions.length) return "";
  const min = Math.floor((now - Date.parse(d.thinkingSince ?? "")) / 60_000);
  return min >= 1 ? ` · ${min} min` : "";
}

/** The word on a design's chip: what its session is doing now, which can be more than its page's status. Queued is a
    design waiting for its provider (designReadsQueued), or one with a message waiting for it.
    `now`: say how long it has been thinking too ("Thinking · 7 min"). */
export function designStatusWord(d: DesignRecord, wait?: ProviderWait, now?: number): string {
  if (designReadsQueued(d, wait) || hasQueued(d)) return "Queued";
  if (d.status === "writing" && d.readingSkill && !d.live) return "Reading";
  if (d.status === "writing" && d.thinking) return `Thinking${now === undefined ? "" : thinkingMinutes(d, now)}`;
  if (d.status === "ready" && d.workerState === "working") return "Working";
  if (d.status === "queued") return "Starting";
  if (designNeverStarted(d)) return "Not started";
  return STATUS_WORD[d.status];
}

/** Whether that word stands for work going on (the chip's live dot): never while it reads Queued for its provider. */
export const designIsBusy = (d: DesignRecord, wait?: ProviderWait): boolean => !designReadsQueued(d, wait) && (d.status === "writing" || d.status === "fixing" || (d.status === "ready" && d.workerState === "working"));

/** "The page was cut off. Fixing it, try 1 of 2.", for a design being repaired; else "". */
export function designFixLine(d: DesignRecord): string {
  if (d.status !== "fixing") return "";
  const why = d.fix?.reason ?? "";
  const tries = d.fix ? `try ${d.fix.attempt} of ${d.fix.of}` : "";
  return [why, tries ? `Fixing it, ${tries}.` : "Fixing it."].filter(Boolean).join(" ");
}

/** "That didn't change the page: …", for a design whose last request ended with no new version; else "". */
export function designUnchangedLine(d: DesignRecord): string {
  if (d.status !== "ready" || !d.unchanged) return "";
  const why = d.unchanged.reason.trim().replace(/\.$/, "");
  return why ? `That didn't change the page: ${why}.` : "That didn't change the page.";
}

/** What a card says under its title about work in hand: a repair, or a request that changed nothing. */
export const designNoteLine = (d: DesignRecord): string => designFixLine(d) || designUnchangedLine(d);

/** "$0.19"; a figure under a cent reads "under $0.01". */
const dollars = (usd: number): string => (usd < 0.005 ? "under $0.01" : `$${usd.toFixed(2)}`);

/** The designs in the grid: a removed one is set aside, in the folded Removed section, and counts nowhere on the card. */
export const designsShown = (designs: readonly DesignRecord[]): DesignRecord[] => designs.filter((d) => !d.removed);
export const designsRemoved = (designs: readonly DesignRecord[]): DesignRecord[] => designs.filter((d) => !!d.removed);

/** "2 ready · 1 writing · 3 queued", omitting what there are none of; stopped and failed counted last. Removed designs
    aren't counted. Each design counts once: queued is one waiting for its provider, whatever its page's status, and
    starting one whose first reply hasn't begun. */
export function statusCounts(designs: readonly DesignRecord[], waitOf: (d: DesignRecord) => ProviderWait | undefined = () => undefined): string {
  const order = ["ready", "writing", "fixing", "starting", "queued", "not started", "stopped", "failed"] as const;
  const counts = new Map<(typeof order)[number], number>();
  for (const d of designsShown(designs)) {
    const as = designNeverStarted(d) ? "not started" : designReadsQueued(d, waitOf(d)) ? "queued" : d.status === "queued" ? "starting" : d.status;
    counts.set(as, (counts.get(as) ?? 0) + 1);
  }
  return order.filter((w) => counts.has(w)).map((w) => `${counts.get(w)} ${w}`).join(" · ") || "0 designs";
}

/** A launched run's size, worded as Setup's count line: "6 designs · 3 pairs · 2 models". Designs made from others
    count as designs; only the run's own styles and layouts count as styles and layouts. */
export function batchLine(all: readonly DesignRecord[], combine?: DesignCombine): string {
  const designs = designsShown(all);
  const own = designs.filter((d) => d.parents.length === 0);
  const styles = new Set(own.map((d) => d.direction)).size;
  const layouts = new Set(own.flatMap((d) => (d.layout ? [d.layout] : []))).size;
  const models = new Set(designs.map((d) => d.model)).size;
  const how = !layouts ? plural(styles, "style") : combine === "every" ? `${plural(styles, "style")} × ${plural(layouts, "layout")}` : plural(Math.max(styles, layouts), "pair");
  return `${plural(designs.length, "design")} · ${how} · ${plural(models, "model")}`;
}

function shortCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

/** The effort a design's session runs at, as its tile names it ("High"), or null when there is none to name. A design
    keeps the level it started with; absent is an older one's Low, but only for a model its run's card lists with a Low
    (a model with no effort to pick never had one). */
export function designEffortWord(d: DesignRecord, view: Pick<DesignChatView, "runs"> | null | undefined): string | null {
  if (typeof d.effort === "string") return d.effort && d.effort !== "off" ? effortLabel(d.effort) : null;
  if (d.effort === null) return null;
  const row = view?.runs.find((r) => r.id === d.runId)?.setup.models.find((m) => m.ref === d.model);
  return row && (row.efforts ?? []).includes(DESIGN_DEFAULT_EFFORT) ? effortLabel(DESIGN_DEFAULT_EFFORT) : null;
}

/** The line under a card's title: model and its effort, tokens so far, what it has cost. */
export function designMeta(d: DesignRecord, liveChars?: number, effort?: string | null): string {
  const tokens = d.usage?.output || (liveChars ? Math.round(liveChars / 3.6) : 0);
  const parts = [claudeModelName(d.model) ?? fireworksModelName(d.model) ?? (d.modelName || d.model)];
  if (effort) parts.push(effort);
  if (tokens) parts.push(`${shortCount(tokens)} tokens`);
  // While a page is written its cost is an estimate; a model with no price shows none, never $0.
  if (d.live?.estimateUsd) parts.push(d.live.estimateUsd < 0.005 ? "under $0.01" : `about ${dollars(d.live.estimateUsd)}`);
  else if (d.usage?.cost) parts.push(dollars(d.usage.cost));
  return parts.join(" · ");
}

/** A page is being written for it: a first page, a Refine's next version, or a repair. */
export const designIsWriting = (d: DesignRecord): boolean => !!d.live || d.status === "writing" || d.status === "fixing";
/** It opens once it has a page, or one is being written to watch full size. */
export const designCanOpen = (d: DesignRecord): boolean => d.versions.length > 0 || designIsWriting(d);
/** The open view shows the page being written while it follows the newest version, not one picked by hand. */
export const designOpenFollowsLive = (d: DesignRecord, picked: number | null): boolean => designIsWriting(d) && picked === null;
/**
 * The page being written stays on show after its writing ends until the finished one has drawn. When
 * no new version came of it (a Refine that changed nothing, or one that failed), the hold ends at once:
 * the version on show is still the right one.
 */
export const designHoldEnds = (d: DesignRecord, latestAtStart: number): boolean => !designIsWriting(d) && designLatest(d) === latestAtStart;
/** Stop: a design that is waiting or still writing, and isn't set aside; also a finished one whose session is at work
    on a message (it reads Working), as the server's stop allows. Stopping that keeps its last finished version. */
export const designCanStop = (d: DesignRecord): boolean =>
  !d.removed && (d.status === "queued" || d.status === "writing" || d.status === "fixing" || (!!d.sessionId && !d.sessionEnded && d.workerState === "working"));
/** Start Again (or Retry): a design that ended with no page, or was stopped before its first. */
export const designCanStartAgain = (d: DesignRecord): boolean => !d.removed && (d.status === "failed" || d.status === "stopped");
export const designLatest = (d: DesignRecord): number => d.versions.at(-1)?.n ?? 0;

/** Who a design was made from: "from A and C". */
export function parentsLine(parents: readonly string[]): string {
  if (parents.length === 0) return "";
  if (parents.length === 1) return `from ${parents[0]}`;
  return `from ${parents.slice(0, -1).join(", ")} and ${parents.at(-1)}`;
}
