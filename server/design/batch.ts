// The batch runner and the one way a message reaches a design session. Each label gets its own hidden
// session on its model, started by the server through the worker registry, all of them at once: the
// only thing a design waits for is its provider's At once limit, which each session's own requests claim
// (provider-limits, loaded by specFor), and that wait never counts as silence. Nothing here reports to
// the main chat: designs finishing send it nothing, one by one or as a batch.
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import type { WorkerHost, WorkerSpec, WorkerStart, WorkerState } from "../../shared/chat-runtime";
import type { HEntry } from "../../shared/harness";
import { DESIGN_ASK_ABOVE, DESIGN_FIX_TRIES, designerSkills, designPlan, type DesignActor, type DesignHistoryItem, type DesignNote, type DesignRecord, type DesignRun, type DesignSetup, type DesignStill, type DesignVersion, type DesignWaiting } from "../../shared/design";
import { DESIGN_PAGE_END, DESIGN_PAGE_START, designSessionPrompt } from "../../pi-config/extensions/mode/design-guide.ts";
import { claudeCodeProviderLoad, sessionDirName } from "../../pi-config/extensions/subagents/worker-load.ts";
import { SESSIONS_DIR } from "../paths";
import { readBranch } from "../harness/pi/reader";
import { agentRoot } from "../state-root";
import { applySlice, clearLivePage, drawDraftLive, livePage } from "./live";
import { noteDesignEvent, noteUndelivered } from "./coordinator";
import { pageProblem } from "./lint";
import { assetNamesIn, assetNamesProblem } from "./assets";
import { picturesForMessage, picturesOfImages, rebuildsPage, uniquePictures, type DesignPicture } from "./pictures";
import { textDescribes } from "./describe";
import { versionViews } from "./views";
import { launchEffortField, replyCost, resolveDesignModel } from "./setup";
import { listModels, modelOutputLimit } from "../models";
import { readModelPolicy } from "../model-policy";
import { providerWaiting } from "../provider-limits";
import { retiredModelRefs } from "../harness/pi/model-sync";
import { dropHistory, historyVersion, recordHistory } from "./history";
import { pageInReply } from "./stream-decode";
import { designerSkillsBlock } from "./skills";
import { SCREENSHOTS_HEADING, WORDS_ONLY_NOTE } from "../../shared/design-assets";
import { changeDesign, changeDesigns, designOf, designRoot, designSessions, nextLabel, pendingPage, readDesigns, readPage, runOf, setPendingPage, setRunPhase, viewOf, writePage, writeStill, type HeldMessage } from "./store";
import { enqueue, giveBackAll, giveBackHeld, hasWaiting, knownSend, laneIdle, laneUnsure, noteHandOver, pumpLane, sendDropped, sendTaken, stillWaiting, takeBack, type HandedOver, type Lane } from "./waiting";

export interface DesignParent {
  sessionId: string;
  path: string;
}

/** What the runner needs of the worker registry (server/chat-host.ts installs the real one). */
export interface DesignHost {
  workers(parent: DesignParent): WorkerHost;
  /** A worker chat's parent and id, when this server knows it. */
  owner(chatId: string): { parent: DesignParent; workerId: string } | undefined;
  /** Click through a just-kept version's views in a browser, in the background (server/design/views.ts). */
  checkViews?(parent: DesignParent, label: string, version: number): void;
}

let host: DesignHost | null = null;
/** The worker host of a chat, for the design module's other hidden sessions. */
export const designWorkers = (parent: DesignParent): WorkerHost => workers(parent);
export const installDesignHost = (h: DesignHost | null): void => void (host = h);
const workers = (parent: DesignParent): WorkerHost => {
  if (!host) throw new Error("Design sessions need Sova's chat runtime.");
  return host.workers(parent);
};

/** A picture kept for a run before pictures were kept by name: its bytes, and an outline for a model that can't read
    images. Read only, from a run launched by an older Sova. */
interface LegacyReference {
  name: string;
  mime: string;
  data: string;
  outline: string;
}

export const workerIdOf = (label: string): string => `design-${label}`;
const labelOf = (workerId: string): string | null => /^design-([A-Z]{1,4})$/.exec(workerId)?.[1] ?? null;

const WORKER_MARK = fileURLToPath(new URL("../../pi-config/extensions/subagents/worker-mark.ts", import.meta.url));
/** The provider request limits. In the session's own list: a limit set after its process started, and a provider
    the session itself registers (Claude Code), are gated from its next turn. */
const PROVIDER_LIMITS = fileURLToPath(new URL("../../pi-config/extensions/provider-limits/index.ts", import.meta.url));

/** A launch that needs the person's confirmation first, in words they can act on. */
export class DesignLimitError extends Error {
  constructor(
    message: string,
    readonly designs: number,
  ) {
    super(message);
  }
}

/** One launch, however it is made up: above 12 designs it needs confirming, and a confirmation counts only for the
    number of designs it named (`confirmed`). No size is refused. */
export function assertLaunchAllowed(designs: number, confirmed: number | undefined): void {
  if (designs > DESIGN_ASK_ABOVE && confirmed !== designs) throw new DesignLimitError(`${designs} designs is more than ${DESIGN_ASK_ABOVE}, so this launch needs your confirmation first.`, designs);
}

/** How many designs a setup's plan makes: what the question above 12 counts. */
export const designCount = (setup: DesignSetup): number => designPlan(setup).items.length;

// ---- starting -----------------------------------------------------------------------------------

/** What a design's first message carries, which picks its task: the page to rebuild as pictures (a Rebuild screenshot or
    a found screen attached), an outline of it in words, pictures none of which is a page to rebuild (a logo, a feel
    screenshot, a page image), or nothing. */
export type DesignReferenceKind = "none" | "screenshot" | "description" | "pictures";

export function specFor(parent: DesignParent, d: Pick<DesignRecord, "label" | "direction" | "layout" | "model" | "route" | "vision" | "effort">, cwd: string, reference: DesignReferenceKind): WorkerSpec {
  // The mark first: the limits ask it whether this session is a worker's, whose requests are background work.
  const loaded = claudeCodeProviderLoad(d.model, [WORKER_MARK, PROVIDER_LIMITS], undefined);
  return {
    kind: "design",
    parent: { sessionId: parent.sessionId, path: parent.path, workerId: workerIdOf(d.label) },
    cwd,
    model: d.model,
    // Low: a page is written, not reasoned about; at higher levels a model spends its minutes and money on thinking.
    // A design the Creative Director added runs at the level the user named, or on a model not ticked at Setup at the
    // model's own default (null).
    thinking: d.effort === undefined ? "low" : d.effort,
    // No file tools and no shell: a design session has only the design tools the server gives it.
    builtins: [],
    extensions: loaded.extensions,
    flags: loaded.flags ?? {},
    appendSystemPrompt: designSessionPrompt({ label: d.label, direction: d.direction, ...(d.layout ? { layout: d.layout } : {}), reference, delivery: d.route }),
    env: {},
    agentDir: null,
    lowered: true,
  };
}

/** A design's skill folders, from its run: on its own record, so a design revived after a restart keeps them. */
const skillRootsOf = (run: Pick<DesignRun, "skills" | "brief">): Pick<DesignRecord, "skills"> => {
  // The brief's choice among the run's skills: what the Creative Director left out, its designers never read.
  const mine = designerSkills(run);
  return mine.length ? { skills: mine.map((k) => ({ name: k.name, dir: k.dir })) } : {};
};

/** A design's first message: its text, the pictures attached, the task its system prompt gets, and which pictures went
    as pictures and which as words. */
export interface DesignFirstMessage {
  text: string;
  images: NonNullable<WorkerStart["images"]>;
  reference: DesignReferenceKind;
  sent: string[];
  words: string[];
}

/** The task a message's pictures call for. A picture-reading designer gets the rebuild task only when the page to rebuild
    is among the pictures attached; one with only page images or feel pictures gets the pictures task. A designer with
    words only rebuilds from an outline when a found screen has one, as before. */
export function referenceKind(pictures: readonly DesignPicture[], sent: readonly string[], vision: boolean): DesignReferenceKind {
  const attached = pictures.filter((p) => sent.includes(p.name));
  if (vision && rebuildsPage(attached)) return "screenshot";
  if (pictures.some((p) => p.role === "screen" && p.outline?.trim())) return "description";
  return vision && attached.length ? "pictures" : "none";
}

/**
 * A design's first message. `pictures` is its whole set, in order: a designer that reads pictures gets each one that fits
 * the message's size, numbered in a legend; one that reads none gets the legend in words. `described`: the text already
 * lists the images' words (the launched brief's PAGE IMAGES and REFERENCE SCREENSHOTS), so the legend needn't repeat them.
 */
export function firstMessage(d: DesignRecord, brief: string, pictures: readonly DesignPicture[], parents: { label: string; html: string }[], instructions: string | null, run?: Pick<DesignRun, "skills">, fromBrief = false, sid = ""): DesignFirstMessage {
  const parts: string[] = [];
  // A design added from the brief gets the brief its run launched with, then what the Creative Director asked of it.
  if (instructions && fromBrief) parts.push(brief, `The Creative Director's instructions for your design:\n${instructions}`);
  else if (instructions) parts.push(instructions);
  else parts.push(brief);
  // Sova writes the skills list itself, from the design's own record; a description comes from its run when it still has it.
  const skills = (d.skills ?? []).map((k) => ({ name: k.name, description: run?.skills?.find((r) => r.dir === k.dir)?.description ?? "" }));
  if (skills.length) parts.push(designerSkillsBlock(skills));
  // A designer that reads no pictures, given some: the brief may speak of pictures, so its own note overrides that.
  if (!d.vision && (pictures.length || (instructions ?? brief).includes(SCREENSHOTS_HEADING))) parts.push(WORDS_ONLY_NOTE);
  for (const p of parents) parts.push(`Design ${p.label}, a page to draw from:\n\n${p.html}`);
  // The launched brief gives the words of the images it started with; any other picture's line carries its own.
  const described = !instructions || fromBrief;
  const out = picturesForMessage(sid, pictures, parts.join("\n\n"), { vision: d.vision, words: described ? (name) => !textDescribes(brief, name) : true });
  if (out.legend) parts.push(out.legend);
  return { text: parts.join("\n\n"), images: out.images, reference: referenceKind(pictures, out.sent, d.vision), sent: out.sent, words: out.words };
}

const refFile = (sessionId: string, runId: string): string => join(designRoot(), encodeURIComponent(sessionId), "refs", `${encodeURIComponent(runId)}.json`);
/** A run's picture set, kept by name and role at Start; the bytes are read each time a message is sent. */
function savePictures(sessionId: string, runId: string, pictures: readonly DesignPicture[]): void {
  if (!pictures.length) return;
  const f = refFile(sessionId, runId);
  mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 });
  writeFileSync(f, JSON.stringify(pictures), { mode: 0o600 });
}
/** A run's picture set. One an older Sova kept holds the pictures' bytes, each the page to rebuild. */
export function runPictures(sessionId: string, runId: string): DesignPicture[] {
  try {
    const list = JSON.parse(readFileSync(refFile(sessionId, runId), "utf8")) as (DesignPicture | LegacyReference)[];
    return list.map((x) => ("role" in x ? x : { name: x.name, role: "screen" as const, data: x.data, mime: x.mime, ...(x.outline ? { outline: x.outline } : {}) }));
  } catch {
    return [];
  }
}

/** A Rebuild or Feel click on the run's brief, for an image sent later. */
const screenUseOf = (sid: string, runId: string) => (name: string) => runOf(sid, runId)?.brief?.screenUse?.[name]?.use;

/** Every picture a design has: its own set (one added after Start has its own), else its run's; then each one sent to it
    since, by name. What a fresh session of it gets again. */
export function designPictures(sid: string, label: string): DesignPicture[] {
  const d = designOf(sid, label);
  if (!d) return [];
  const i = readDesigns(sid).internal?.[label];
  const base = i?.pictures ?? runPictures(sid, d.runId);
  return uniquePictures([...base, ...picturesOfImages(sid, i?.added ?? [], screenUseOf(sid, d.runId))]);
}

/** Whether a run's own batch has been started. Its labels can't say: a design made from others joins them too. */
export const designRunLaunched = (run: Pick<DesignRun, "phase">): boolean => run.phase !== "setup" && run.phase !== "researching" && run.phase !== "brief";

/** A run's designs: one queued record per item of its setup's plan, within what the Setup card holds. */
export function launchDesigns(parent: DesignParent, runId: string, input: { brief?: string; pictures?: DesignPicture[] }): string[] {
  const run = runOf(parent.sessionId, runId);
  if (!run) throw new Error("No such design run.");
  if (designRunLaunched(run)) return run.labels;
  const plan = designPlan(run.setup).items;
  if (!plan.length) throw new Error("Pick at least one model and one style first.");
  assertLaunchAllowed(plan.length, run.confirmedDesigns);
  const models = new Map(run.setup.models.map((m) => [m.ref, m]));
  const brief = input.brief?.trim() || run.setup.brief;
  savePictures(parent.sessionId, runId, input.pictures ?? []);
  const now = new Date().toISOString();
  const labels = changeDesigns(parent.sessionId, (s) => {
    const made: string[] = [];
    for (const item of plan) {
      const model = models.get(item.model)!;
      const label = nextLabel(s);
      made.push(label);
      // At the effort its Setup row names: absent is low, null the model's own (one that offers no level).
      s.designs.push({ label, runId, direction: item.style, ...(item.layout ? { layout: item.layout } : {}), model: model.ref, modelName: model.name, ...launchEffortField(model), parents: [], status: "queued", route: model.route, versions: [], workerState: "stopped", vision: model.vision, ...skillRootsOf(run), createdAt: now, updatedAt: now });
      (s.internal ??= {})[label] = { attempt: 0, brief, by: "first", parentPath: parent.path };
    }
    const r = s.runs.find((x) => x.id === runId)!;
    r.labels = made;
    r.phase = "generating";
    r.updatedAt = now;
    return made;
  });
  pump(parent);
  return labels;
}

/** What a new design may run on: the models this server lists, under the user's model rules. Tests stand in for it. */
let modelSource: () => Promise<{ listed: Awaited<ReturnType<typeof listModels>>; policy: ReturnType<typeof readModelPolicy>; retired: ReadonlySet<string> }> = async () => ({ listed: await listModels(), policy: readModelPolicy(), retired: retiredModelRefs() });
export const setDesignModelSourceForTest = (fn: typeof modelSource | null): void => void (modelSource = fn ?? (async () => ({ listed: await listModels(), policy: readModelPolicy(), retired: retiredModelRefs() })));

/** A new design the Creative Director adds after Start: made from others (the server, not the coordinator, puts the
    parents' pages in its first message), or with no parents from the brief its run launched with. On any model the user
    may use for workers, ticked at Setup or not; at the effort named, else as resolveDesignModel says. */
export async function newDesign(parent: DesignParent, input: { parents: string[]; instructions: string; model: string; effort?: string; direction?: string; layout?: string; runId?: string; toolCallId?: string; images?: string[] }): Promise<string> {
  const sid = parent.sessionId;
  const view = viewOf(sid);
  const runId = input.runId ?? view.runs.at(-1)?.id;
  const run = runId ? runOf(sid, runId) : undefined;
  if (!run) throw new Error("This chat has no design run to add to.");
  if (!designRunLaunched(run)) throw new Error("This run hasn't launched yet: launch it first, then add designs.");
  const src = await modelSource();
  const model = resolveDesignModel(src.listed, src.policy, src.retired, run.setup, input.model, input.effort);
  if (typeof model === "string") throw new Error(model);
  for (const p of input.parents) if (!readPage(sid, p)) throw new Error(`Design ${p} has no finished page to draw from.`);
  const now = new Date().toISOString();
  const fromBrief = !input.parents.length;
  const pictures = newDesignPictures(sid, run, input.parents, input.images ?? []);
  // The images named for it are given to it as design_send's are: a design made from it inherits them, never the rest of
  // its own set (a design from the brief would otherwise hand its children the whole Start set).
  const named = [...new Set(input.images ?? [])].filter((n) => pictures.some((p) => p.name === n));
  const label = changeDesigns(sid, (s) => {
    const made = nextLabel(s);
    // From the brief: the text its run's own designs launched with, Sova's additions and all.
    const launched = fromBrief ? run.labels.map((l) => s.internal?.[l]).find((i) => i && !i.instructions)?.brief : undefined;
    s.designs.push({ label: made, runId: run.id, direction: input.direction ?? "Mixed", ...(input.layout ? { layout: input.layout } : {}), model: model.ref, modelName: model.name, ...(model.effort !== undefined ? { effort: model.effort } : {}), parents: input.parents, status: "queued", route: model.route, versions: [], workerState: "stopped", vision: model.vision, ...skillRootsOf(run), createdAt: now, updatedAt: now });
    (s.internal ??= {})[made] = { attempt: 0, brief: launched ?? run.brief?.prompt ?? run.setup.brief, by: "coordinator", instructions: input.instructions, parentPath: parent.path, ...(fromBrief ? { fromBrief: true as const } : {}), pictures, ...(named.length ? { added: named } : {}) };
    s.runs.find((r) => r.id === run.id)!.labels.push(made);
    const r = s.runs.find((x) => x.id === run.id)!;
    if (r.phase === "done") r.phase = "generating";
    return made;
  });
  // The pictures its first message will carry, as they fit beside the text it is given.
  const d = designOf(sid, label)!;
  const first = firstMessage(d, readDesigns(sid).internal?.[label]?.brief ?? "", pictures, input.parents.map((p) => ({ label: p, html: readPage(sid, p) ?? "" })), input.instructions, run, fromBrief, sid);
  const id = recordHistory(sid, { kind: "new", by: "coordinator", runId: run.id, label, parents: input.parents, text: input.instructions, model: model.ref, direction: input.direction ?? "Mixed", ...(input.layout ? { layout: input.layout } : {}), ...pictureFields(first), ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}) });
  setHistoryId(sid, label, id);
  pump(parent);
  return label;
}

/** A history item's pictures: those attached, and those the size limit sent as words. None for a designer that reads none. */
const pictureFields = (m: { sent: readonly string[]; words: readonly string[] }): Pick<DesignHistoryItem, "pictures" | "picturesInWords"> => ({
  ...(m.sent.length ? { pictures: [...m.sent] } : {}),
  ...(m.words.length ? { picturesInWords: [...m.words] } : {}),
});

/**
 * The pictures of a design added after Start. From the brief: the pictures its run started with. From parents: the
 * screen being rebuilt (its Rebuild screenshots and found screen), the images the parents' pages use, and each picture
 * sent to a parent since it started. Then the ones the Creative Director names, in that order, each once.
 */
function newDesignPictures(sid: string, run: DesignRun, parents: readonly string[], named: readonly string[]): DesignPicture[] {
  const started = runPictures(sid, run.id);
  const use = screenUseOf(sid, run.id);
  const base = !parents.length
    ? started
    : [
        ...started.filter((p) => p.role === "rebuild" || p.role === "screen"),
        ...picturesOfImages(sid, [...new Set(parents.flatMap((p) => assetNamesIn(readPage(sid, p) ?? "")))], use),
        // Each image a parent was given by name: named when it was made, or sent to it since.
        ...parents.flatMap((p) => picturesOfImages(sid, readDesigns(sid).internal?.[p]?.added ?? [], use)),
      ];
  return uniquePictures([...base, ...picturesOfImages(sid, named, use)]);
}

/** The history item the page now being written answers. */
function setHistoryId(sid: string, label: string, id: string): void {
  if (!id) return;
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) i.historyId = id;
  });
}

/** A removed design is never at work: it was stopped before it was set aside, and nothing starts it while it is. */
const atWork = (d: DesignRecord): boolean => !d.removed && (d.status === "writing" || d.status === "fixing" || d.status === "queued");
/** Designs whose session is being started: no session id until the start answers, and a pump meanwhile must not start
    them again. In memory: after a restart, reattachDesigns takes up the starts it cut short. */
const starting = new Set<string>();
const startKey = (sid: string, label: string): string => `${sid}\0${label}`;

/** Start every queued design that has no session yet. `restarted`: the server came back, so a start may already be
    recorded for one of them. */
export function pump(parent: DesignParent, restarted = false): void {
  const sid = parent.sessionId;
  for (const d of viewOf(sid).designs) {
    // Only a queued design waiting for its first session: never a stopped or a removed one.
    if (d.status !== "queued" || d.removed || d.sessionId || starting.has(startKey(sid, d.label))) continue;
    void startSession(parent, d.label, undefined, restarted).then(() => laneIdle(laneOf(parent, d.label)));
  }
}

/** Start a design's session. `resume`: under the last attempt's key, so the registry hands back the session a restart
    cut off mid-start instead of opening a second one. `seed`: a message starts it, so a start that fails throws: the
    message is what wasn't delivered, and the design stands as it was. */
async function startSession(parent: DesignParent, label: string, seed?: DesignFirstMessage, resume = false): Promise<void> {
  const sid = parent.sessionId;
  const d = designOf(sid, label);
  const key = startKey(sid, label);
  if (!d || starting.has(key)) {
    if (seed) throw new Error(`Design ${label} is already being started.`);
    return;
  }
  const st = changeDesigns(sid, (s) => {
    const i = (s.internal ??= {})[label] ?? { attempt: 0, brief: "", by: "first" as const, parentPath: parent.path };
    if (!resume || !i.attempt) i.attempt++;
    s.internal[label] = i;
    return { attempt: i.attempt, brief: i.brief, instructions: i.instructions, fromBrief: !!i.fromBrief };
  });
  // Marked before the first await: every pump from here until the start answers sees it.
  starting.add(key);
  try {
    const cwd = viewCwd(sid);
    const parents = d.parents.map((p) => ({ label: p, html: readPage(sid, p) ?? "" }));
    // Its pictures are read now, by name: the task its prompt gets follows what is attached.
    const first = seed ?? firstMessage(d, st.brief, designPictures(sid, label), parents, st.instructions ?? null, runOf(sid, d.runId), st.fromBrief, sid);
    const ref = await workers(parent).start({
      key: `design:${sid}:${label}:${st.attempt}`,
      spec: specFor(parent, d, cwd, first.reference),
      session: { new: { dir: join(SESSIONS_DIR, sessionDirName(cwd)) } },
      task: first.text,
      ...(first.images?.length ? { images: first.images } : {}),
    });
    starting.delete(key);
    // Deleted, stopped or removed while it started: its session goes too, and the card stays as the stop left it.
    if (!designOf(sid, label)) return void workers(parent).stop(ref.chatId, "design deleted").catch(() => {});
    if (haltedWhileStarting.delete(key)) {
      void workers(parent).stop(ref.chatId, "design stopped").catch(() => {});
      // Started again meanwhile: no pump could start it while this start was under way.
      pump(parent);
      return;
    }
    // The attempt a restart cut off had already ended: a fresh one.
    if (resume && ref.state === "ended") return await startSession(parent, label, seed);
    changeDesign(sid, label, (x) => {
      x.sessionId = ref.chatId;
      x.sessionFile = ref.sessionFile;
      x.sessionEnded = false;
      x.workerState = "working";
    });
    given.set(key, "its first message");
    follow(parent, label, ref.chatId);
  } catch (err) {
    starting.delete(key);
    if (haltedWhileStarting.delete(key)) return pump(parent);
    if (seed) throw err;
    if (designOf(sid, label)) fail(parent, label, err instanceof Error ? err.message : String(err));
  }
}

/** Starts a stop came in during: when the start answers, its session is stopped at once. */
const haltedWhileStarting = new Set<string>();

const viewCwd = (sessionId: string): string => readDesigns(sessionId).cwd ?? agentRoot();

function fail(parent: DesignParent, label: string, why: string): void {
  stopWatching(parent.sessionId, label);
  clearLivePage(parent.sessionId, label);
  setPendingPage(parent.sessionId, label, null);
  changeDesign(parent.sessionId, label, (d) => {
    d.status = "failed";
    d.error = why;
    delete d.fix;
    delete d.live;
    delete d.thinking;
    delete d.thinkingSince;
    delete d.readingSkill;
    d.workerState = d.sessionEnded ? "ended" : "idle";
  });
  noteDesignEvent(parent.sessionId, { label, kind: "failed", reason: why });
  const d = designOf(parent.sessionId, label);
  if (!d?.sessionId || d.sessionEnded) giveBackAll(laneOf(parent, label), `Design ${label} failed before it took this message: ${why}`);
  finishRun(parent, label);
}

/** A run whose designs are all done says so; any design still without a session is started. */
function finishRun(parent: DesignParent, label: string): void {
  pump(parent);
  const d = designOf(parent.sessionId, label);
  if (!d) return;
  const run = runOf(parent.sessionId, d.runId);
  const view = viewOf(parent.sessionId);
  if (run?.phase === "generating" && view.designs.filter((x) => x.runId === run.id).every((x) => x.removed || x.status === "ready" || x.status === "failed" || x.status === "stopped")) setRunPhase(parent.sessionId, run.id, "done");
}

// ---- following a session -------------------------------------------------------------------------

const following = new Map<string, () => void>();

/** How long a session at work may say nothing before its card stops claiming it is writing. Long enough for a
    slow provider's whole-page wait, thinking included. Time it waits in its provider's queue doesn't count. */
let quietMs = 10 * 60_000;
export const setDesignQuietMsForTest = (ms: number): void => void (quietMs = ms);
const WENT_QUIET = "Its session went quiet and stopped responding.";
/** The same silence as the claude-code provider ends it, by its own 10 minutes (pi-config's session-bridge.ts words it):
    whichever limit runs out first, the design says the same. */
export const CLAUDE_WENT_QUIET = /Claude Code sent nothing for \d+ s; the request was ended/;
/** How often a silent session is looked up in its provider's queue, at most. */
const QUIET_CHECK_MS = 5_000;
/** The quiet watch's clock: a test moves it by hand. */
export interface DesignQuietClock {
  now(): number;
  /** Run `fn` in `ms`; returns the cancel. */
  after(ms: number, fn: () => void): () => void;
}
const realQuietClock: DesignQuietClock = {
  now: () => Date.now(),
  after: (ms, fn) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return () => clearTimeout(t);
  },
};
let quietClock = realQuietClock;
export const setDesignQuietClockForTest = (clock: DesignQuietClock | null): void => void (quietClock = clock ?? realQuietClock);
const watchdogs = new Map<string, () => void>();

function stopWatching(sessionId: string, label: string): void {
  const key = `${sessionId}\0${label}`;
  watchdogs.get(key)?.();
  watchdogs.delete(key);
}

/**
 * The session did something: its watch starts afresh. While it stays silent its provider's queue is looked at every few
 * seconds, and a session waiting there starts the watch afresh too. So the quiet time always runs whole from the end of
 * a wait, whatever the design was doing when it began to wait, and a queue misread once costs nothing. Counted in the
 * watch's own steps, not by the wall clock: a machine asleep is no silence.
 */
function heard(parent: DesignParent, label: string): void {
  stopWatching(parent.sessionId, label);
  const key = `${parent.sessionId}\0${label}`;
  const step = Math.min(QUIET_CHECK_MS, quietMs / 10);
  let left = quietMs;
  const look = (): void => {
    watchdogs.delete(key);
    const d = designOf(parent.sessionId, label);
    if (!d || !atWork(d) || !d.sessionId) return;
    left -= step;
    // The look that would end it reads the queue itself, never a moment-old copy. The wait may go on until just before
    // the next look, so that step is added.
    if (providerWaiting(undefined, quietClock.now(), left <= 0).sessions[d.sessionId]) left = quietMs + step;
    if (left > 0) return void watchdogs.set(key, quietClock.after(step, look));
    void workers(parent).abort(d.sessionId).catch(() => {});
    if (d.versions.length) {
      clearLivePage(parent.sessionId, label);
      changeDesign(parent.sessionId, label, (x) => {
        x.status = "ready";
        delete x.fix;
        delete x.live;
        delete x.thinking;
        delete x.thinkingSince;
      });
      noteUnchanged(parent.sessionId, label, WENT_QUIET);
      finishRun(parent, label);
    } else fail(parent, label, WENT_QUIET);
  };
  watchdogs.set(key, quietClock.after(step, look));
}

/** Watch a design's session: its status, its queue, and how its turns end. `quiet`: one that can't be watched is left as
    it stands. */
function follow(parent: DesignParent, label: string, chatId: string, quiet = false): void {
  const key = `${parent.sessionId}\0${label}`;
  const lane = laneOf(parent, label);
  following.get(key)?.();
  let baseline: string | null | undefined;
  try {
    baseline = readDesigns(parent.sessionId).internal?.[label]?.settleKey;
    const off = workers(parent).watch(chatId, null, (f) => {
      const d = designOf(parent.sessionId, label);
      if (!d || d.sessionId !== chatId) return;
      if (f.t === "event" || (f.t === "state" && f.state.status === "running")) heard(parent, label);
      if (f.t === "state") {
        setWorkerState(parent, label, f.state);
        if (f.state.status === "running") given.delete(key);
        const k = f.state.lastSettled?.key;
        if (k && k !== baseline) {
          baseline = k;
          changeDesigns(parent.sessionId, (s) => {
            const i = s.internal?.[label];
            if (i) i.settleKey = k;
          });
          settling.add(key);
          given.delete(key);
          void settled(parent, label, f.state).finally(() => {
            settling.delete(key);
            const last = f.state.lastSettled;
            // The next message would meet the same failure (a usage limit, a login): the words go back instead of being spent on it.
            if (last?.outcome === "error") giveBackHeld(lane, `The reply before it failed: ${last.error ?? "the model gave no reason."}`);
            laneIdle(lane);
          });
        } else if (f.state.status !== "running" && f.state.status !== "starting") restLater(lane);
      } else if (f.t === "event") {
        const e = f.event as { type?: string; message?: { role?: string }; sendKey?: string };
        // A think ends with its reply: until the next one begins there are no minutes to count.
        if (e.type === "message_end" && e.message?.role === "assistant" && d.thinkingSince) changeDesign(parent.sessionId, label, (x) => void delete x.thinkingSince);
        // Each reply as it ends: the card's cost keeps climbing through a long or repeated turn.
        if (e.type === "message_end" && e.message?.role === "assistant" && d.sessionFile) void noteUsage(parent.sessionId, label, d.sessionFile);
        // The first words of its reply: past the wait for a provider slot, so Queued ends here.
        if (e.type === "message_start" && e.message?.role === "assistant" && d.status === "queued") changeDesign(parent.sessionId, label, (x) => void (x.status = "writing"));
        if (e.type === "message_start" && e.message?.role === "user" && e.sendKey) sendTaken(lane, e.sendKey);
        if (e.type === "message_start" && e.message?.role === "user" && e.sendKey && readDesigns(parent.sessionId).internal?.[label]?.dropDraftOn === e.sendKey) dropDraft(parent.sessionId, label);
        if (e.type === "send_dropped" && e.sendKey) {
          if (given.get(key) === e.sendKey) given.delete(key);
          sendDropped(lane, e.sendKey);
        }
      } else if (f.t === "ended" && (f.cause === "killed" || f.cause === "died") && !f.resuming) {
        changeDesign(parent.sessionId, label, (x) => {
          x.sessionEnded = true;
          x.workerState = "ended";
        });
        // Its turn is over: the session that replaces it starts with no design_stream call made.
        changeDesigns(parent.sessionId, (s) => void delete s.internal?.[label]?.streamed);
        clearLivePage(parent.sessionId, label);
        if (d.versions.length && (atWork(d) || readDesigns(parent.sessionId).internal?.[label]?.by === "refine")) noteUnchanged(parent.sessionId, label, f.detail ?? "Its session stopped before it finished.");
        if (atWork(d)) {
          if (d.versions.length)
            changeDesign(parent.sessionId, label, (x) => {
              x.status = "ready";
              delete x.fix;
              delete x.thinking;
              delete x.thinkingSince;
            });
          else fail(parent, label, f.detail ?? "Its session stopped before it finished a page.");
        }
        given.delete(key);
        giveBackAll(lane, `Design ${label}'s session ended before it took this message.`);
      } else if (f.t === "ended" && f.cause === "idle") {
        changeDesign(parent.sessionId, label, (x) => void (x.workerState = "stopped"));
        given.delete(key);
        laneUnsure(lane);
        laneIdle(lane);
      } else if (f.t === "ended" || f.t === "gap") {
        // Reloaded, or continuing after a crash; or frames were lost.
        laneUnsure(lane);
        restLater(lane);
      }
    });
    following.set(key, off);
    if (designOf(parent.sessionId, label)?.status !== "ready") heard(parent, label);
  } catch (err) {
    if (!quiet) fail(parent, label, err instanceof Error ? err.message : String(err));
  }
}

function setWorkerState(parent: DesignParent, label: string, s: WorkerState): void {
  const next = s.status === "running" || s.status === "starting" ? "working" : s.status === "ended" ? "ended" : "idle";
  const d = designOf(parent.sessionId, label);
  if (d && d.workerState !== next) changeDesign(parent.sessionId, label, (x) => void (x.workerState = next));
}

const NO_PAGE = "The model finished without writing a page.";

/** Why a turn whose last reply the provider cut off at the model's output limit has no page, naming the limit and the
    effort it ran at: before any of the page was written (all of the reply went on thinking) or partway through it.
    Null when the last reply wasn't cut off. `begun`: some of a page exists (a draft, or one that doesn't land). */
async function cutOffProblem(d: Pick<DesignRecord, "model">, session: readonly HEntry[] | null, begun: boolean): Promise<string | null> {
  if (!session) return null;
  const turn = thisTurn(session);
  const last = [...turn].reverse().find((e) => e.kind === "assistant");
  if (last?.kind !== "assistant" || last.stop !== "length") return null;
  const wrote = last.blocks.some((b) => (b.type === "text" && b.text.includes(DESIGN_PAGE_START)) || (b.type === "toolCall" && b.name === DESIGN_STREAM_TOOL));
  // The cap the provider enforced is the reply's own output; the registry's limit (which a check may have raised since) only when usage is missing.
  const limit = (last.usage?.output || null) ?? (await outputLimitOf(d.model).catch(() => null));
  const effort = [...session].reverse().find((e) => e.kind === "setting" && e.what === "thinking");
  const level = effort?.kind === "setting" && effort.what === "thinking" && effort.level && effort.level !== "off" ? effort.level : null;
  const facts = [limit ? `output limit ${limit.toLocaleString("en-US")} tokens a reply` : null, level ? `effort ${effortWord(level)}` : null].filter(Boolean);
  return `Ran out of output ${begun || wrote ? "partway through the page" : "while thinking, before writing the page"}${facts.length ? ` (${facts.join(", ")})` : ""}.`;
}

/** An effort level as the Lookbook words it: "xhigh" Extra High, "max" Max. */
const effortWord = (level: string): string => (level === "xhigh" ? "Extra High" : level[0]!.toUpperCase() + level.slice(1));

let outputLimitOf: (ref: string) => Promise<number | null> = modelOutputLimit;
export const setDesignOutputLimitForTest = (fn: typeof outputLimitOf | null): void => void (outputLimitOf = fn ?? modelOutputLimit);

/** What a turn left: a page that lands, or why the one it wrote doesn't, and the session's branch when it has a file.
    A draft is checked here as at a hand-in: a turn that ended without one (the model stopped, its reply failed, it was
    stopped) never keeps a half-built page. */
async function writtenThisTurn(sid: string, label: string, d: DesignRecord): Promise<{ page: string | null; problem: string | null; session: readonly HEntry[] | null }> {
  const session = d.sessionFile ? await readBranch(d.sessionFile).catch(() => null) : null;
  return { ...pageThisTurn(sid, label, d, d.route === "reply" ? session : null), session };
}

function pageThisTurn(sid: string, label: string, d: DesignRecord, branch: readonly HEntry[] | null): { page: string | null; problem: string | null } {
  const pending = pendingPage(sid, label);
  // On the reply route a page written in a reply after the draft's last change replaces the draft.
  if (pending !== null && !(branch && replyPageIsNewer(branch))) {
    const problem = landingProblem(sid, pending);
    return problem ? { page: null, problem } : { page: pending, problem: null };
  }
  // A page written whole but never handed in (its session lost its tools, or stopped short) is still a page. Not on
  // the tool route once design_stream ran this turn: the live page is then a call it turned away, or the draft itself.
  const toolLess = d.route === "reply" || !readDesigns(sid).internal?.[label]?.streamed;
  const live = toolLess ? livePage(sid, label)?.text : undefined;
  const problem = live ? pageProblem(live) : null;
  if (live && !problem) return { page: live, problem: null };
  if (branch) {
    const reply = unsavedReplyPage(branch, readPage(sid, label));
    // A reply's page that didn't land is the draft its fix changes.
    if (reply.draft !== undefined) setPendingPage(sid, label, reply.draft);
    if (reply.page || reply.problem) return reply;
  }
  // So is a page written whole that didn't land: the tile goes on showing it while it is fixed, after a restart too.
  if (live && d.route !== "reply") setPendingPage(sid, label, live);
  return { page: null, problem };
}

/** What a hand-in would object to in a page: a landing check, or an image it names that isn't there. */
export const landingProblem = (sid: string, html: string): string | null => pageProblem(html) ?? assetNamesProblem(sid, html);

async function settled(parent: DesignParent, label: string, state: WorkerState): Promise<void> {
  const sid = parent.sessionId;
  stopWatching(sid, label);
  const was = designOf(sid, label);
  if (!was) return;
  const wrote = await writtenThisTurn(sid, label, was);
  const refused = changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    const out = i?.refused ?? null;
    if (i) {
      delete i.refused;
      delete i.streamed;
    }
    return out;
  });
  if (wrote.page && designOf(sid, label)) commitVersion(parent, label, wrote.page, undefined);
  const d = designOf(sid, label);
  if (!d) return;
  if (d.sessionFile) await noteUsage(sid, label, d.sessionFile);
  if (d.thinking || d.readingSkill)
    changeDesign(sid, label, (x) => {
      delete x.thinking;
      delete x.thinkingSince;
      delete x.readingSkill;
    });
  // A turn that has nothing new to land is fine for a design with a page (a question in Chat); for one without, that is the problem.
  // A reply cut off at the output limit says so, rather than the page problem it left or that it wrote none.
  const cutOff = wrote.page ? null : await cutOffProblem(d, wrote.session, wrote.problem !== null || pendingPage(sid, label) !== null);
  const withoutCutOff = wrote.page ? null : (wrote.problem ?? refused ?? (atWork(d) && !d.versions.length ? NO_PAGE : null));
  const problem = withoutCutOff && (cutOff ?? withoutCutOff);
  const s = state.lastSettled;
  // It went quiet: its provider ended it, or this server's own watch already has (heard) and this is that turn's end.
  // Then that is the reason, whatever its draft's own problem is.
  const watchEndedIt = !atWork(d) && d.unchanged?.reason === WENT_QUIET && s?.outcome !== "success";
  const quiet = watchEndedIt || (s?.outcome === "error" && CLAUDE_WENT_QUIET.test(s.error ?? ""));
  const failure = quiet ? WENT_QUIET : (s?.error ?? "The model's reply failed.");
  // The model can't act on these: a stop, or a provider's or login's failure.
  const fixable = !state.trip && s?.outcome === "success";
  if (problem && fixable && (await sendBack(parent, label, problem))) return;
  // Asked for a change and got none: a page that didn't land, or a turn that wrote nothing or stopped.
  if (d.versions.length && !wrote.page) {
    const asked = readDesigns(sid).internal?.[label]?.by === "refine";
    const stopped = state.trip ? `It was stopped: ${state.trip}.` : s?.outcome === "error" ? failure : s?.outcome === "aborted" ? "It was stopped before it finished." : null;
    if (quiet && (atWork(d) || problem || asked)) noteUnchanged(sid, label, WENT_QUIET);
    else if (problem || asked) noteUnchanged(sid, label, problem ?? stopped ?? cutOff ?? "It finished without changing the page.");
  }
  if (atWork(d)) {
    if (d.versions.length) {
      clearLivePage(sid, label);
      changeDesign(sid, label, (x) => {
        x.status = "ready";
        delete x.fix;
        delete x.live;
        delete x.thinking;
        delete x.thinkingSince;
        delete x.readingSkill;
      });
      if (problem) noteDesignEvent(sid, { label, kind: "failed", reason: quiet ? WENT_QUIET : problem });
    } else {
      fail(parent, label, state.trip ? `Stopped: ${state.trip}.` : s?.outcome === "error" ? failure : s?.outcome === "aborted" ? "It was stopped before it finished a page." : (problem ?? NO_PAGE));
      return;
    }
  }
  finishRun(parent, label);
}

/** One of the design's tries, or null when they are used up. */
function takeFixTry(sid: string, label: string): { attempt: number; session: number } | null {
  return changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (!i || (i.fixes ?? 0) >= DESIGN_FIX_TRIES) return null;
    i.fixes = (i.fixes ?? 0) + 1;
    return { attempt: i.fixes, session: i.attempt };
  });
}

/** While a page is fixed the tile goes on showing it: its draft, drawn again only when the tile shows something else.
    With no draft there is nothing to show. */
function keepDraftOnTile(sid: string, label: string): void {
  if (pendingPage(sid, label) === null) {
    clearLivePage(sid, label);
    if (designOf(sid, label)?.live) changeDesign(sid, label, (x) => void delete x.live);
    return;
  }
  drawDraft(sid, label);
  const page = livePage(sid, label);
  if (page && !designOf(sid, label)?.live) showLive(sid, label, page.version, page.draw);
}

/** The card reads Fixing, with its reason; what the tile shows is the caller's (keepDraftOnTile). */
function showFixing(sid: string, label: string, problem: string, attempt: number): DesignRecord {
  const d = changeDesign(sid, label, (x) => {
    x.status = "fixing";
    x.fix = { reason: problem, attempt, of: DESIGN_FIX_TRIES };
    delete x.error;
    delete x.thinking;
    delete x.thinkingSince;
    delete x.readingSkill;
  });
  noteDesignEvent(sid, { label, kind: "fixing", reason: problem });
  return d;
}

/** A request for a change ended with no new version: the card says so. A Refine must never just appear to do nothing. */
function noteUnchanged(sid: string, label: string, reason: string): void {
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) i.by = "chat";
  });
  changeDesign(sid, label, (x) => void (x.unchanged = { reason, at: new Date().toISOString() }));
}

function fixMessage(route: DesignRecord["route"], problem: string, attempt: number): string {
  const how = route === "reply" ? "with `design_stream` edits, or by writing the page again in your reply between the two marker lines" : "with `design_stream`: edits, an added part, or the page again";
  return `Your page didn't land, so nobody can see it yet (fix ${attempt} of ${DESIGN_FIX_TRIES}). What is wrong: ${problem}\n\nFix exactly that and change nothing else. Your draft is kept: change it however suits, ${how}, and call \`${DESIGN_HAND_IN_TOOL}\`.`;
}

/** Send a page that didn't land back to its session, while this design has tries left. False when it can't. */
async function sendBack(parent: DesignParent, label: string, problem: string): Promise<boolean> {
  const sid = parent.sessionId;
  const tried = takeFixTry(sid, label);
  if (!tried) return false;
  keepDraftOnTile(sid, label);
  const d = showFixing(sid, label, problem, tried.attempt);
  try {
    // Part of the work under way, so it goes ahead of whatever waits for that work to end.
    await handDesign(parent, label, { text: fixMessage(d.route, problem, tried.attempt), key: `fix:${tried.session}:${tried.attempt}`, by: "server" });
    heard(parent, label);
    return true;
  } catch {
    return false;
  }
}

export const DESIGN_HAND_IN_TOOL = "design_hand_in";
/** The page tool's name (server/design/tools.ts serves it). */
const DESIGN_STREAM_TOOL = "design_stream";

/** The turn just ended: everything after the user's last message. */
const thisTurn = (branch: readonly HEntry[]): readonly HEntry[] => branch.slice(branch.map((e) => e.kind).lastIndexOf("user") + 1);

const replyPageOf = (e: HEntry): string | null =>
  e.kind === "assistant" ? pageInReply(e.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""), DESIGN_PAGE_START, DESIGN_PAGE_END) : null;

/** The pages the replies of this turn carry between their markers, newest first. A page from an earlier turn is
    never among them: a question in Chat, with no new page, must not find one. */
function replyPages(branch: readonly HEntry[]): string[] {
  const out: string[] = [];
  for (const e of [...thisTurn(branch)].reverse()) {
    const page = replyPageOf(e);
    if (page !== null) out.push(page);
  }
  return out;
}

/** Whether a reply of this turn wrote a page after the draft's last change by `design_stream`: that page is then the
    one being worked on, and a draft saved before it is stale. */
export function replyPageIsNewer(branch: readonly HEntry[]): boolean {
  let page = -1;
  let edit = -1;
  thisTurn(branch).forEach((e, i) => {
    if (replyPageOf(e) !== null) page = i;
    else if (e.kind === "tool-result" && e.tool === DESIGN_STREAM_TOOL && !e.isError) edit = i;
  });
  return page > edit;
}

/** The newest page in this turn's replies that counts as landed. */
export const replyPageThisTurn = (branch: readonly HEntry[]): string | null => replyPages(branch).find((p) => !pageProblem(p)) ?? null;

/** The page a session has now: on the reply route one written in this turn's reply after its draft last changed (the
    newest that lands, else the newest), else its draft. Null when it has neither. */
export function draftNow(sid: string, label: string, branch: readonly HEntry[] | null): string | null {
  if (branch && replyPageIsNewer(branch)) return replyPageThisTurn(branch) ?? replyPages(branch)[0] ?? null;
  return pendingPage(sid, label);
}

/** A page a reply-route session wrote and never handed in, read from its session file: the live buffer is only
    this server's memory, and the file is what survives. Nothing once this turn's hand-in has dealt with it. `draft`:
    the newest page, when none landed. */
function unsavedReplyPage(branch: readonly HEntry[], current: string | null): { page: string | null; problem: string | null; draft?: string } {
  if (thisTurn(branch).some((e) => e.kind === "tool-result" && e.tool === DESIGN_HAND_IN_TOOL && !e.isError)) return { page: null, problem: null };
  const page = replyPageThisTurn(branch);
  if (page) return { page: page === current ? null : page, problem: null };
  const newest = replyPages(branch)[0];
  return newest === undefined ? { page: null, problem: null } : { page: null, problem: pageProblem(newest), draft: newest };
}

/** Cost per card, from the session's own replies. API prices apply on a subscription too. */
async function noteUsage(sessionId: string, label: string, file: string): Promise<void> {
  try {
    let input = 0;
    let output = 0;
    let cost = 0;
    let context: number | undefined;
    for (const e of await readBranch(file)) {
      if (e.kind !== "assistant" || !e.usage) continue;
      context = e.usage.input + e.usage.cacheRead + e.usage.cacheWrite + e.usage.output;
      input += e.usage.input + e.usage.cacheRead + e.usage.cacheWrite;
      output += e.usage.output;
      cost += (e.provider && e.model ? replyCost({ provider: e.provider, model: e.model }, e.usage, e.sentAt ?? Date.now()) : null) ?? e.usage.cost ?? 0;
    }
    changeDesign(sessionId, label, (d) => void (d.usage = { input, output, cost }));
    if (context !== undefined)
      changeDesigns(sessionId, (s) => {
        const i = s.internal?.[label];
        if (i) i.context = context;
      });
  } catch {
    // A card without a cost: the page is what matters.
  }
}

// ---- finished pages -----------------------------------------------------------------------------

const handInListeners = new Set<(e: { sessionId: string; label: string; version: number; note: DesignNote }) => void>();
/** Hear a design's hand-in (the coordinator's non-waking note). */
export function onDesignHandIn(fn: (e: { sessionId: string; label: string; version: number; note: DesignNote }) => void): () => void {
  handInListeners.add(fn);
  return () => handInListeners.delete(fn);
}

function commitVersion(parent: DesignParent, label: string, html: string, note: DesignNote | undefined): DesignVersion {
  const sid = parent.sessionId;
  const { by, historyId } = changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    const out = { by: i?.by ?? "chat", historyId: i?.historyId };
    if (i) {
      i.by = "chat";
      delete i.historyId;
    }
    return out;
  });
  const n = (designOf(sid, label)?.versions.at(-1)?.n ?? 0) + 1;
  if (historyId) historyVersion(sid, historyId, n);
  writePage(sid, label, n, html);
  // Its views, read from its markup: the browser pass below checks each one once the version is kept.
  const views = versionViews(html);
  const version: DesignVersion = { n, at: new Date().toISOString(), chars: html.length, by, ...(note ? { note } : {}), ...(views ? { views } : {}) };
  setPendingPage(sid, label, null);
  clearLivePage(sid, label);
  clearRefused(sid, label);
  changeDesign(sid, label, (d) => {
    d.versions.push(version);
    d.status = "ready";
    delete d.error;
    delete d.fix;
    delete d.unchanged;
    delete d.live;
    delete d.thinking;
    delete d.thinkingSince;
    delete d.readingSkill;
  });
  if (note) for (const fn of handInListeners) fn({ sessionId: sid, label, version: n, note });
  else noteDesignEvent(sid, { label, kind: "finished" });
  if (views) host?.checkViews?.(parent, label, n);
  return version;
}

/** Looks one message allows: two rounds of looking and fixing, at two widths each (q7). */
export const DESIGN_LOOKS_PER_MESSAGE = 4;

/** Count one design_look against the message that asked for it; throws when its rounds are used up. */
export function takeLook(sessionId: string, label: string): void {
  changeDesigns(sessionId, (s) => {
    const i = s.internal?.[label];
    if (!i) return;
    i.looks = (i.looks ?? 0) + 1;
    if (i.looks > DESIGN_LOOKS_PER_MESSAGE) throw new Error("You have used your two rounds of looking and fixing for this request. Call design_hand_in with what you have.");
  });
}

export { pageProblem };

/** A design tool turning a page away. The model hears why at once, which spends one of the design's tries, and the
    card says Fixing; the turn's end knows why if it stops there. With its tries used up the turn is over. */
export function refusedPage(parent: DesignParent, label: string, problem: string, html?: string): never {
  const sid = parent.sessionId;
  assertTakesPages(sid, label);
  // The page it was refused for stays its draft, kept on disk: its next edits apply to it, after a restart too, so a
  // fix can be a small edit, not the page again.
  if (html !== undefined && pendingPage(sid, label) !== html) {
    setPendingPage(sid, label, html);
    drawDraft(sid, label);
  }
  const tried = takeFixTry(sid, label);
  if (tried) {
    changeDesigns(sid, (s) => {
      const i = s.internal?.[label];
      if (i) i.refused = problem;
    });
    // The refused page stays on the tile while it is fixed; the fix's first change redraws it in place.
    keepDraftOnTile(sid, label);
    showFixing(sid, label, problem, tried.attempt);
    heard(parent, label);
    throw new Error(problem);
  }
  clearLivePage(sid, label);
  const d = designOf(sid, label);
  if (d?.sessionId) void workers(parent).abort(d.sessionId).catch(() => {});
  if (d?.versions.length) {
    stopWatching(sid, label);
    changeDesign(sid, label, (x) => {
      x.status = "ready";
      delete x.fix;
      delete x.live;
      delete x.thinking;
      delete x.thinkingSince;
      delete x.readingSkill;
    });
    noteUnchanged(sid, label, problem);
    noteDesignEvent(sid, { label, kind: "failed", reason: problem });
    finishRun(parent, label);
  } else if (d) fail(parent, label, problem);
  throw new Error(`${problem} Your tries for this page are used up, so stop now.`);
}

/** The page edits apply to: the one being worked on (its draft, or on the reply route a page in this turn's reply
    written since), else a copy of its newest version. */
export const editBase = (sid: string, label: string, branch: readonly HEntry[] | null = null): string | null => draftNow(sid, label, branch) ?? readPage(sid, label);

/** A page that landed: whatever an earlier call was refused for is over. */
function clearRefused(sid: string, label: string): void {
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) delete i.refused;
  });
}

/** Its session is reading a design skill: before the page starts, the tile says so instead of an empty Writing. */
export function readingSkill(parent: DesignParent, label: string): void {
  const d = designOf(parent.sessionId, label);
  if (!d || d.live || d.readingSkill || !atWork(d)) return;
  heard(parent, label);
  changeDesign(parent.sessionId, label, (x) => {
    if (x.status === "queued") x.status = "writing";
    x.readingSkill = true;
    delete x.thinking;
    delete x.thinkingSince;
  });
}

/** A design stopped or set aside takes no page, and spends no try, from a session that is still winding down: every
    design tool asks this first. */
export function assertTakesPages(sid: string, label: string): void {
  const d = designOf(sid, label);
  if (d && (d.status === "stopped" || d.removed)) throw new Error("This design was stopped, so this page isn't kept. Stop now.");
}

/** A design_stream call came in this turn, kept or turned away: its tools are there, so the turn's end takes only its
    draft, never the live page. */
export function streamCalled(sid: string, label: string): void {
  if (readDesigns(sid).internal?.[label]?.streamed) return;
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) i.streamed = true;
  });
}

/** A new request was taken up: the draft left from before it is no page anyone is working on. */
function dropDraft(sid: string, label: string): void {
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) delete i.dropDraftOn;
    if (s.pending) delete s.pending[label];
  });
  // The tile showed that draft as the page being written: the new request starts from the newest version.
  clearLivePage(sid, label);
  if (designOf(sid, label)?.live) changeDesign(sid, label, (x) => void delete x.live);
}

/** Keep the page as its draft: whole, unfinished or not. Nothing is checked here; the hand-in checks it. */
export function savePage(parent: DesignParent, label: string, html: string): void {
  assertTakesPages(parent.sessionId, label);
  setPendingPage(parent.sessionId, label, html);
  drawDraft(parent.sessionId, label);
}

export function handIn(parent: DesignParent, label: string, html: string, note: DesignNote): DesignVersion {
  assertTakesPages(parent.sessionId, label);
  return commitVersion(parent, label, html, note);
}

/** A slice of the page being written, as its session's process sent it. */
export function onLiveFrame(chatId: string, f: { thinking?: true; since?: number; gen: number; at: number; text: string; append?: true }): void {
  const owner = host?.owner(chatId);
  const label = owner && labelOf(owner.workerId);
  if (!owner || !label) return;
  const sid = owner.parent.sessionId;
  const d = designOf(sid, label);
  // A stopped or removed design keeps what the stop left: a slice its dying session still sent changes nothing.
  if (!d || d.sessionId !== chatId || d.sessionEnded || d.status === "stopped" || d.removed) return;
  // A chat that came back re-telling the page it already finished: that is no new page.
  if (f.at === 0 && !f.thinking && !livePage(sid, label) && f.text.trim() === readPage(sid, label)?.trim()) return;
  heard(owner.parent, label);
  if (f.thinking) {
    // The newer of the two: thinking after reading a skill is thinking, and the tile says so.
    // Each think counts from its own start (a chat on older code doesn't say when: the first sign heard stands in).
    const since = f.since !== undefined ? new Date(f.since).toISOString() : (d.thinkingSince ?? new Date().toISOString());
    if (!d.live && (!d.thinking || d.readingSkill || d.thinkingSince !== since))
      changeDesign(sid, label, (x) => {
        x.thinking = true;
        x.thinkingSince = since;
        delete x.readingSkill;
      });
    return;
  }
  const version = (d.versions.at(-1)?.n ?? 0) + 1;
  const slice = applySlice(sid, label, version, f);
  // A new document, or a part added to a draft the tile wasn't showing as written (after a fix was asked for).
  if (slice && (slice.began || d.live?.version !== version || d.live.draw !== slice.draw)) showLive(sid, label, version, slice.draw);
}

/** The tile shows the page being written, as the document `draw` names. */
function showLive(sid: string, label: string, version: number, draw: number): void {
  changeDesign(sid, label, (x) => {
    if (x.status !== "fixing") x.status = "writing";
    x.live = { version, chars: livePage(sid, label)?.chars ?? 0, draw };
    delete x.thinking;
    delete x.thinkingSince;
    delete x.readingSkill;
  });
}

/** The draft was saved: the page being written, as the tile shows it, is the draft. A part streamed onto it already is;
    after edits or a page written whole again it is drawn again, in place. */
export function drawDraft(sid: string, label: string): void {
  const d = designOf(sid, label);
  const draft = pendingPage(sid, label);
  if (!d || !draft || d.status === "stopped" || d.removed) return;
  const version = (d.versions.at(-1)?.n ?? 0) + 1;
  const draw = drawDraftLive(sid, label, version, draft);
  if (draw !== null) showLive(sid, label, version, draw);
}

export { livePage };

// ---- delivery -----------------------------------------------------------------------------------

export interface DesignSend {
  text: string;
  /** Client-made: a retry of the same send doesn't deliver it twice. */
  key: string;
  /** "server": the server's own message, sending a page back; what the next version came from stays as it was. */
  by: "user" | "coordinator" | "main" | "server";
  /** What the page shows this version came from. */
  version?: "refine" | "chat" | "coordinator";
  /** The words the history keeps, when they differ from what the session gets (a Refine's, without Sova's own lines). */
  historyText?: string;
  /** The Creative Director's tool call that sent it. */
  toolCallId?: string;
  /** The chat's images it brings, by name (design_send's images): checked by the sender. A designer that reads pictures
      gets each as a picture, numbered with its name and words; one that reads none, the words. */
  images?: string[];
}

/** A person's send from a page: the upload paths of the images attached, and a Refine's parts. */
export interface DesignPost extends DesignSend {
  by: "user" | "coordinator" | "main";
  paths?: string[];
  refine?: { quick: string[]; text: string };
}

/** Messages Sova handed a design's session, or started it with, by line, until its state says it runs or a turn of it
    ended: meanwhile it only looks idle, its message taken or not. */
const given = new Map<string, string>();
/** Designs whose finished turn is being dealt with: what it wrote lands before the next message goes. */
const settling = new Set<string>();
const rests = new Map<string, NodeJS.Timeout>();
const REST_MS = 300;

/** A session at rest with no turn's end to deal with (one just opened, a compaction over). A moment later, so a turn's
    end told in a frame of its own comes first. */
function restLater(lane: Lane): void {
  const key = startKey(lane.sid, lane.id);
  if (rests.has(key) || !hasWaiting(lane)) return;
  const t = setTimeout(() => {
    rests.delete(key);
    laneIdle(lane);
  }, REST_MS);
  t.unref?.();
  rests.set(key, t);
}

/** A design's line of waiting messages. */
function laneOf(parent: DesignParent, label: string): Lane {
  const sid = parent.sessionId;
  const key = startKey(sid, label);
  const working = (): boolean => starting.has(key) || settling.has(key) || (following.has(key) && designOf(sid, label)?.workerState === "working");
  return {
    sid,
    id: label,
    working,
    busy: () => working() || given.has(key),
    atRest: () => void given.delete(key),
    hand: (m, again) => handDesign(parent, label, m.job as DesignPost, m, again),
    file: () => designOf(sid, label)?.sessionFile ?? null,
    // The Creative Director's own call has long answered: it hears with its next message.
    undelivered: (m, why, told) => m.by !== "user" && (told || (m.by === "coordinator" && noteUndelivered(sid, label, m.text, why))),
  };
}

/**
 * The one way a message reaches a design's session: the page, Refine, the coordinator and the main chat alike. It joins
 * the design's line and is handed over in its turn. `entry`: how it stands in the line now; `done`: that it was handed
 * over or waits, or why it couldn't be. Throws when the design takes no messages, with nothing recorded.
 */
export function postDesign(parent: DesignParent, label: string, send: DesignPost): { entry?: DesignWaiting; done: Promise<{ queued: boolean }> } {
  const sid = parent.sessionId;
  const lane = laneOf(parent, label);
  const d = designOf(sid, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  // One sent again under its key answers how it stands, whatever became of the design since.
  if (!knownSend(lane, send.key)) {
    if (d.removed) throw new DesignRefused(`Design ${label} is removed: restore it first.`);
    if (d.status === "stopped") throw new DesignRefused(`Design ${label} is stopped: Start Again first.`);
    if (!d.sessionId && !starting.has(startKey(sid, label))) throw new Error(`Design ${label} hasn't started yet.`);
    // Its status is only known while it is followed, and after a restart a finished design isn't.
    if (d.sessionId && !d.sessionEnded && !following.has(startKey(sid, label))) follow(parent, label, d.sessionId, true);
  }
  return enqueue(lane, {
    key: send.key,
    sendKey: `design-send:${send.key}`,
    text: send.historyText ?? send.text,
    where: send.version === "refine" ? "refine" : send.by === "main" ? "main" : "chat",
    by: send.by,
    ...(send.paths?.length ? { images: send.paths } : {}),
    ...(send.refine ? { refine: send.refine } : {}),
    job: send,
  });
}

/** Send a design a message and hear what became of it: handed over, or waiting behind its work (`queued`). */
export async function deliverDesign(parent: DesignParent, label: string, send: DesignSend): Promise<{ queued: boolean }> {
  // Sova's own fix request is part of the work under way: it waits behind nothing and isn't listed.
  if (send.by === "server") return { queued: (await handDesign(parent, label, send)) === "queued" };
  return postDesign(parent, label, { ...send, by: send.by }).done;
}

/** Take a waiting message back before it is handed over. One the Creative Director sent is a person's Remove: it hears so
    with its next message, as of one never delivered, and is woken by nothing. */
export function takeBackDesign(parent: DesignParent, label: string, key: string): ReturnType<typeof takeBack> {
  const out = takeBack(laneOf(parent, label), key);
  if (typeof out === "object" && out.removed.by === "coordinator") noteUndelivered(parent.sessionId, label, out.removed.text, "The user removed it.");
  return out;
}

/**
 * Hand one message to a design's session, through the worker registry, so the session's file has one writer. A session
 * stopped as idle comes back by itself. One that has ended is replaced by a fresh session seeded from the stored page.
 * Throws when it can't be handed over. `held`: its place in the design's line; none for Sova's own fix request.
 */
async function handDesign(parent: DesignParent, label: string, send: DesignSend & { paths?: string[] }, held?: HeldMessage, again = false): Promise<HandedOver> {
  const sid = parent.sessionId;
  const lane = laneOf(parent, label);
  const key = `design-send:${send.key}`;
  const by = send.version ?? (send.by === "coordinator" ? "coordinator" : "chat");
  /** The design as it stands; throws once it takes no messages, or this one left its line while something was awaited. */
  const now = (): DesignRecord & { sessionId: string } => {
    const d = designOf(sid, label);
    if (!d?.sessionId || d.removed || d.status === "stopped" || (held && !stillWaiting(lane, held.key))) throw new DesignRefused(`Design ${label} was stopped before it took this message.`);
    return d as DesignRecord & { sessionId: string };
  };
  let names = send.images ?? [];
  let text = send.text;
  if (send.paths?.length) {
    const { ownImages } = await import("./asset-routes");
    const added = await ownImages(parent, send.paths);
    if (!added.names.length && !text) throw new Error(added.refused.join(" ") || "The images couldn't be read.");
    names = [...names, ...added.names];
    if (added.refused.length) text = [text, ...added.refused.map((r) => `[${r}]`)].filter(Boolean).join("\n\n");
  }
  const had = now();
  // One a server that stopped was starting a session for is taken up as that start, whatever the old session was.
  const alive = !(again && held?.fresh) && (await workers(parent).list()).some((r) => r.chatId === had.sessionId);
  const d = now();
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) {
      if (send.by !== "server") i.by = by;
      // A person's new request can be fixed like the first one was; the coordinator's or the server's can't reset it.
      if (send.by === "user") delete i.fixes;
      i.looks = 0;
    }
  });
  let noted: string | null = null;
  const brought = picturesOfImages(sid, names, screenUseOf(sid, d.runId));
  try {
    // What goes with it: the pictures it brings, fitted beside its words; a fresh session gets all of the design's again.
    const message = alive ? laterMessage(sid, d, text, brought) : restartMessage(sid, d, text, brought);
    // In the history before the session can have it: a reader of the session's file finds the item for each message.
    noted = noteSent(sid, label, send, key, by, !alive, message);
    // A new request starts from the finished page: a draft left over from before it is dropped once the session
    // takes it up (one still at work keeps its draft until then), or at once for a session started afresh.
    if (send.by !== "server") {
      if (!alive) dropDraft(sid, label);
      else
        changeDesigns(sid, (s) => {
          const i = s.internal?.[label];
          if (i) i.dropDraftOn = key;
        });
    }
    if (!alive) {
      if (held) noteHandOver(lane, held.key, { body: message.text, fresh: true });
      await restartFromPage(parent, d, message, again && !!held?.fresh);
      noteAdded(sid, label, brought);
      stands(sid, label, send);
      return "taken";
    }
    // Followed first: the session's feed says when it takes this.
    if (!following.has(startKey(sid, label))) follow(parent, label, d.sessionId, true);
    if (held) noteHandOver(lane, held.key, { body: message.text, from: sizeOf(d.sessionFile) });
    given.set(startKey(sid, label), key);
    const { queued } = await workers(parent).send(d.sessionId, { text: message.text, delivery: "followUp", key, ...(message.images.length ? { images: message.images } : {}) });
    noteAdded(sid, label, brought);
    stands(sid, label, send);
    return queued ? "queued" : "starting";
  } catch (err) {
    if (given.get(startKey(sid, label)) === key) given.delete(startKey(sid, label));
    // Never given: it leaves the history, and a retry under its key is recorded afresh.
    if (noted) unnoteSent(sid, label, key, noted);
    throw err instanceof Error ? err : new Error(String(err));
  }
}

/** A message reached the design: what the card said of the request before it is over. */
function stands(sid: string, label: string, send: DesignSend): void {
  const d = designOf(sid, label);
  if (!d || d.status === "stopped") return;
  changeDesign(sid, label, (x) => {
    // A failed design's reason stays until a Retry: a message doesn't make it not have failed.
    if (x.status !== "failed") delete x.error;
    if (send.by !== "server") delete x.unchanged;
  });
}

const sizeOf = (file: string | undefined): number => {
  try {
    return file ? statSync(file).size : 0;
  } catch {
    return 0;
  }
};

/** A later message with the pictures it brings: its words, then their legend. */
function laterMessage(sid: string, d: DesignRecord, text: string, brought: readonly DesignPicture[]): DesignFirstMessage {
  const out = picturesForMessage(sid, brought, text, { vision: d.vision, words: true, later: true });
  return { text: [text, out.legend].filter(Boolean).join("\n\n"), images: out.images, reference: "none", sent: out.sent, words: out.words };
}

/** A fresh session's first message: its page so far, the message, and every picture the design has, those it brings
    with them, so nothing it was given is lost with the old session. */
function restartMessage(sid: string, d: DesignRecord, text: string, brought: readonly DesignPicture[]): DesignFirstMessage {
  const page = readPage(sid, d.label);
  if (!page) throw new Error(`Design ${d.label} has no finished page to start again from. Use Retry.`);
  const pictures = uniquePictures([...designPictures(sid, d.label), ...brought]);
  const body = `This is your page so far, as you last delivered it:\n\n${page}${text ? `\n\n${text}` : ""}`;
  const out = picturesForMessage(sid, pictures, body, { vision: d.vision, words: true });
  return { text: out.legend ? `${body}\n\n${out.legend}` : body, images: out.images, reference: referenceKind(pictures, out.sent, d.vision), sent: out.sent, words: out.words };
}

/** The images a design was sent, kept on its record: a fresh session of it, and a design made from it, get them again. */
function noteAdded(sid: string, label: string, brought: readonly DesignPicture[]): void {
  if (!brought.length) return;
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (i) i.added = [...new Set([...(i.added ?? []), ...brought.map((p) => p.name)])];
  });
}

/** A message a design was given, in the history, once per key; the version it leads to fills in when it lands. */
function noteSent(sid: string, label: string, send: DesignSend, key: string, by: "refine" | "chat" | "coordinator", fresh: boolean, message?: { sent: readonly string[]; words: readonly string[] }): string | null {
  const seen = changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (!i) return false;
    if (i.sentKeys?.includes(key)) return true;
    i.sentKeys = [...(i.sentKeys ?? []), key].slice(-20);
    return false;
  });
  if (seen) return null;
  const via: DesignHistoryItem["via"] = send.by === "server" ? "fix" : send.by === "main" && !send.version ? "main" : by;
  const d = designOf(sid, label);
  const id = recordHistory(sid, { kind: "message", by: send.by, ...(d ? { runId: d.runId } : {}), label, via, text: send.historyText ?? send.text, ...(fresh ? { fresh: true as const } : {}), ...(message ? pictureFields(message) : {}), ...(send.toolCallId ? { toolCallId: send.toolCallId } : {}) });
  setHistoryId(sid, label, id);
  return id;
}

function unnoteSent(sid: string, label: string, key: string, id: string): void {
  dropHistory(sid, id);
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (!i) return;
    i.sentKeys = i.sentKeys?.filter((k) => k !== key);
    if (i.historyId === id) delete i.historyId;
  });
}

/** A refusal a person can act on (a removed or stopped design): the routes answer 409. */
export class DesignRefused extends Error {}

/** A session stopped for good: a new one starts from the stored page and is given the message, with the design's pictures.
    Until it has started the design names the old session, so a start that fails leaves the next message its own try. */
async function restartFromPage(parent: DesignParent, d: DesignRecord, message: DesignFirstMessage, resume: boolean): Promise<void> {
  changeDesign(parent.sessionId, d.label, (x) => void (x.sessionEnded = true));
  await startSession(parent, d.label, message, resume);
}

/** Try a failed design again, or Start Again a stopped one: in a fresh session, writing its page afresh. */
export function retryDesign(parent: DesignParent, label: string, by: DesignActor = "user", toolCallId?: string): void {
  const d = designOf(parent.sessionId, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  if (d.removed) throw new DesignRefused(`Design ${label} is removed: restore it first.`);
  if (d.status !== "failed" && d.status !== "stopped") throw new DesignRefused(`Design ${label} hasn't failed or been stopped.`);
  giveBackAll(laneOf(parent, label), `Design ${label} was started again before it took this message.`);
  given.delete(startKey(parent.sessionId, label));
  if (d.sessionId) void workers(parent).stop(d.sessionId, "retrying this design").catch(() => {});
  changeDesign(parent.sessionId, label, (x) => {
    x.status = "queued";
    delete x.error;
    delete x.fix;
    delete x.stopped;
    delete x.sessionId;
    delete x.sessionFile;
    x.sessionEnded = false;
    x.workerState = "stopped";
  });
  changeDesigns(parent.sessionId, (s) => {
    const i = s.internal?.[label];
    if (i) {
      delete i.fixes;
      delete i.refused;
      delete i.streamed;
    }
  });
  const run = runOf(parent.sessionId, d.runId);
  if (run?.phase === "done") setRunPhase(parent.sessionId, run.id, "generating");
  setHistoryId(parent.sessionId, label, recordHistory(parent.sessionId, { kind: "again", by, runId: d.runId, label, ...(toolCallId ? { toolCallId } : {}) }));
  pump(parent);
}

/** A design that is queued, starting, or whose session is at work: what Stop can stop. */
export function designStoppable(sid: string, d: DesignRecord): boolean {
  return !d.removed && (atWork(d) || starting.has(startKey(sid, d.label)) || (!!d.sessionId && !d.sessionEnded && d.workerState === "working"));
}

/**
 * Stop a design. Nothing its session still sends changes the card from here: the watch on it ends first. What it had
 * written is kept as a still before its session goes, so the still is on disk whatever happens next. One with no
 * version reads Stopped (never Failed) and never starts by itself, a restart included; one stopped mid-change keeps its
 * last finished version and reads Ready, saying the change was stopped.
 */
export function stopDesign(parent: DesignParent, label: string, by: DesignActor, toolCallId?: string): DesignRecord {
  const sid = parent.sessionId;
  const d = designOf(sid, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  if (d.removed) throw new DesignRefused(`Design ${label} is removed, so it isn't running.`);
  if (!designStoppable(sid, d)) throw new DesignRefused(`Design ${label} isn't queued or being written, so there's nothing to stop.`);
  return halt(parent, label, by, toolCallId);
}

function halt(parent: DesignParent, label: string, by: DesignActor, toolCallId?: string, removing = false): DesignRecord {
  const sid = parent.sessionId;
  const key = `${sid}\0${label}`;
  following.get(key)?.();
  following.delete(key);
  stopWatching(sid, label);
  if (starting.has(startKey(sid, label))) haltedWhileStarting.add(startKey(sid, label));
  // Before its session is stopped, and with the watch gone: the end this causes hands nothing over.
  given.delete(key);
  giveBackAll(laneOf(parent, label), `Design ${label} was ${removing ? "removed" : "stopped"} before it took this message.`);
  const d = designOf(sid, label)!;
  // The saved draft first: the live page may hold a part still being written onto it, or one already set aside.
  const written = pendingPage(sid, label) || livePage(sid, label)?.text || "";
  const at = new Date().toISOString();
  let still: DesignStill | undefined;
  if (!d.versions.length && written.trim()) {
    const n = changeDesigns(sid, (s) => {
      const i = ((s.internal ??= {})[label] ??= { attempt: 0, brief: "", by: "first", parentPath: parent.path });
      return (i.stills = (i.stills ?? 0) + 1);
    });
    // Saved before the session is stopped: the live page is only this server's memory.
    writeStill(sid, label, n, written);
    still = { n, chars: written.length, at };
  }
  clearLivePage(sid, label);
  setPendingPage(sid, label, null);
  const sessionId = d.sessionId;
  // Removed before it ever started: it was waiting, and reads so once restored.
  const waiting = removing && d.status === "queued" && !d.sessionId && !starting.has(startKey(sid, label));
  const out = changeDesign(sid, label, (x) => {
    if (x.versions.length) {
      x.status = "ready";
      // Its last version stands, as the tile already shows: no note.
      delete x.unchanged;
    } else {
      x.status = "stopped";
      x.stopped = { at, by, ...(still ? { still } : {}), ...(waiting ? { waiting: true as const } : {}) };
    }
    delete x.error;
    delete x.fix;
    delete x.live;
    delete x.thinking;
    delete x.thinkingSince;
    delete x.readingSkill;
    if (x.sessionId) {
      x.sessionEnded = true;
      x.workerState = "ended";
    }
  });
  changeDesigns(sid, (s) => {
    const i = s.internal?.[label];
    if (!i) return;
    i.by = "chat";
    delete i.fixes;
    delete i.refused;
    delete i.streamed;
    delete i.historyId;
  });
  if (sessionId) void workers(parent).stop(sessionId, "design stopped").catch(() => {});
  // A waiting design set aside wasn't stopped: its removal is the one thing that happened to it.
  if (!waiting) {
    recordHistory(sid, { kind: "stop", by, runId: d.runId, label, ...(still ? { still } : {}), ...(toolCallId ? { toolCallId } : {}) });
    if (by !== "coordinator") noteDesignEvent(sid, { label, kind: "stopped" });
  }
  finishRun(parent, label);
  return out;
}

/** Set a design aside: one still at work is stopped first. It keeps its label, versions and session, never starts by
    itself, and Restore always works. */
export function removeDesign(parent: DesignParent, label: string, by: DesignActor, toolCallId?: string): DesignRecord {
  const sid = parent.sessionId;
  const d = designOf(sid, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  if (d.removed) throw new DesignRefused(`Design ${label} is already removed.`);
  if (designStoppable(sid, d)) halt(parent, label, by, toolCallId, true);
  const out = changeDesign(sid, label, (x) => void (x.removed = { at: new Date().toISOString(), by }));
  recordHistory(sid, { kind: "remove", by, runId: d.runId, label, ...(toolCallId ? { toolCallId } : {}) });
  if (by !== "coordinator") noteDesignEvent(sid, { label, kind: "removed" });
  finishRun(parent, label);
  return out;
}

/** Put a removed design back exactly as it was. One that was waiting stays Stopped until someone starts it again. */
export function restoreDesign(parent: DesignParent, label: string, by: DesignActor, toolCallId?: string): DesignRecord {
  const sid = parent.sessionId;
  const d = designOf(sid, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  if (!d.removed) throw new DesignRefused(`Design ${label} isn't removed.`);
  const out = changeDesign(sid, label, (x) => void delete x.removed);
  recordHistory(sid, { kind: "restore", by, runId: d.runId, label, ...(toolCallId ? { toolCallId } : {}) });
  if (by !== "coordinator") noteDesignEvent(sid, { label, kind: "restored" });
  return out;
}

/** Delete one design, its session and its pages stay out of the view from here on. */
export function deleteDesign(parent: DesignParent, label: string): void {
  const d = designOf(parent.sessionId, label);
  if (!d) throw new Error(`No design ${label} in this chat.`);
  if (d.sessionId) void workers(parent).stop(d.sessionId, "design deleted").catch(() => {});
  following.get(`${parent.sessionId}\0${label}`)?.();
  following.delete(`${parent.sessionId}\0${label}`);
  clearLivePage(parent.sessionId, label);
  changeDesigns(parent.sessionId, (s) => {
    s.designs = s.designs.filter((x) => x.label !== label);
    for (const r of s.runs) r.labels = r.labels.filter((l) => l !== label);
    delete s.internal?.[label];
    delete s.waiting?.[label];
    delete s.sent?.[label];
  });
  pump(parent);
}

/** Metadata only, never a page: what the coordinator may know of every design. */
export function designsFor(sessionId: string): { label: string; direction: string; layout?: string; model: string; parents: string[]; status: DesignRecord["status"]; removed?: true; version: number; note?: DesignNote; costUsd?: number }[] {
  return viewOf(sessionId).designs.map((d) => {
    const last = d.versions.at(-1);
    return { label: d.label, direction: d.direction, ...(d.layout ? { layout: d.layout } : {}), model: d.model, parents: d.parents, status: d.status, ...(d.removed ? { removed: true as const } : {}), version: last?.n ?? 0, ...(last?.note ? { note: last.note } : {}), ...(d.usage ? { costUsd: d.usage.cost } : {}) };
  });
}

/** After a restart: the sessions still writing are followed again, and the designs it caught before their session
    started are started, each in the session its start had already opened when there is one. */
export function reattachDesigns(): void {
  for (const sid of designSessions()) {
    const view = viewOf(sid);
    const path = readDesigns(sid).parentPath;
    if (!path) continue;
    const parent = { sessionId: sid, path };
    for (const d of view.designs) {
      const lane = laneOf(parent, d.label);
      const waits = readDesigns(sid).waiting?.[d.label]?.find((m) => m.state !== "undelivered");
      // A message was starting it a new session: that start is taken up below, and the ended session says nothing.
      if (waits?.fresh) continue;
      // One with messages waiting too: what became of its turn while no server was here decides when they go.
      if (d.sessionId && (atWork(d) || hasWaiting(lane))) follow(parent, d.label, d.sessionId, !atWork(d));
    }
    pump(parent, true);
    for (const d of view.designs) pumpLane(laneOf(parent, d.label));
  }
}

/** Tests: a server that stopped and came back watches nothing and holds nothing it was in the middle of. */
export function forgetFollowing(): void {
  for (const off of following.values()) off();
  for (const t of rests.values()) clearTimeout(t);
  for (const m of [following, rests, given]) m.clear();
  starting.clear();
  settling.clear();
  haltedWhileStarting.clear();
}

export { readPage };
export type { DesignRun };
