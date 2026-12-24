// Design mode's shapes (al_1): what the server keeps about a chat's designs, what the page reads, and
// the constants both sides need. Pure data and pure helpers: no DOM, no Solid, no node builtins, so
// both the server and the web app import it.
import { claudeName } from "../pi-config/extensions/claude-code/catalog.ts";
import { fireworksModelName } from "./fireworks";
import type { LookbookWhere } from "./lookbook-words";

/** A design's life, as kept. queued: its session is being started, or its model's first reply hasn't begun;
    writing: its session is at work (a wait for its provider in the middle of a turn changes no status: the
    provider's queue says who waits, and the card and the agents' texts read Queued from that); Fixing: the server sent its session back to repair a page that didn't land (`fix` says why);
    Ready: a finished page exists; Failed: the last attempt produced none; Stopped: someone stopped it before its
    first page, and it never starts again by itself (Start Again does). */
export type DesignStatus = "queued" | "writing" | "fixing" | "ready" | "failed" | "stopped";

/** Who stopped, removed or restored a design: the person (their click or a script), the Creative Director, or the main chat. */
export type DesignActor = "user" | "coordinator" | "main";

/** What a stopped design had written when it was stopped, kept as a still picture (never a version). */
export interface DesignStill {
  /** Its number among this design's stills, from 1: `GET /api/design/:label/page?still=<n>` reads it. */
  n: number;
  chars: number;
  at: string;
}

/** Why a design is being fixed (status "fixing"), for its card. */
export interface DesignFix {
  /** In plain words, for the card: "The page was cut off." */
  reason: string;
  /** This try, from 1. */
  attempt: number;
  /** The most tries a design gets. */
  of: number;
}

/** How a design's page reaches the card while it is written: through the design tool's argument, or,
    for a provider that delivers a tool's argument whole at the end, between markers in its reply. */
export type DesignStreamRoute = "tool" | "reply";

/** What a design session says about a finished page (`design_hand_in`): all the coordinator ever knows of it. */
export interface DesignNote {
  layout: string;
  sections: string;
  type: string;
  color: string;
}

/** One finished version of a page (`A`, `A2` are versions 1 and 2 of label A). */
export interface DesignVersion {
  n: number;
  at: string;
  chars: number;
  /** What asked for it. */
  by: "first" | "refine" | "chat" | "coordinator";
  note?: DesignNote;
  /** The views its page names (data-sova-view, else its role="tab" controls), in page order; absent: none, or a page
      saved before views were read. The first screen is never listed. */
  views?: DesignView[];
}

/** One view of a version's page, and what Sova's browser found when it clicked its way there. */
export interface DesignView {
  name: string;
  /** The view that must be open for its control to be on screen; absent: the first screen. */
  via?: string;
  /** declared: the designer named it; found: a role="tab" control in a page that names none. */
  source: "declared" | "found";
  /** unchecked: not yet clicked in a browser; unreachable: its control couldn't be clicked; unchanged: clicking it
      left the screen as it was. Both are warnings, never a reason to send the page back. */
  state: "ok" | "unreachable" | "unchanged" | "unchecked";
  /** It is the screen the page opens on: its control left the first screen unchanged, and it was the only one. */
  start?: true;
  /** What went wrong, in words a model can act on. */
  problem?: string;
}

/** A message sent to the Creative Director or a design that its session hasn't taken yet. Sova holds it and hands it
    over when the session's turn ends, one at a time, in the order sent; it leaves the list once the session takes it. */
export interface DesignWaiting {
  /** The sender's own key: the page's as it posted it. */
  key: string;
  /** The words as their sender wrote them, never what Sova wraps around them; empty for images alone. */
  text: string;
  where: LookbookWhere;
  by: "user" | "main" | "coordinator";
  at: string;
  /** sending: being handed over now. queued: it waits behind the session's work or an earlier message. undelivered: it
      never reached the session; its words stay here until the page takes them back. */
  state: "sending" | "queued" | "undelivered";
  /** The session's process has it already, so it can't be taken back. Always set while "sending". */
  handed?: true;
  /** undelivered: why, in plain words. */
  error?: string;
  /** The images the page sent with it: their upload paths, as posted. */
  images?: string[];
  /** A Refine: its quick prompts and its words apart (`text` holds both, one a line). */
  refine?: { quick: string[]; text: string };
}

/** What a send answers. No `waiting`: that key was already handed over or taken back, and nothing is sent twice. */
export interface DesignSendAnswer {
  waiting?: DesignWaiting;
}

/** What taking a waiting message back answers: it will never be delivered, and only one caller ever gets it. */
export interface DesignTakeBackAnswer {
  removed: DesignWaiting;
}

/** What one message box holds, unsent (GET and PUT /api/design/box-draft). */
export interface DesignBoxDraft {
  text: string;
  attachments: { path: string; name: string; mimeType: string; size: number }[];
}

export interface DesignUsage {
  input: number;
  output: number;
  cost: number;
}

/** One labelled design of a chat. */
export interface DesignRecord {
  label: string;
  runId: string;
  /** Its style, by name ("Mixed" for one made from others with none named). */
  direction: string;
  /** Its layout, by name; absent when the designer arranges its own page. */
  layout?: string;
  /** provider/modelId. */
  model: string;
  /** The labels it was made from (Phase 3); empty for a first-generation design. */
  parents: string[];
  status: DesignStatus;
  /** Why it failed, in plain words (status "failed"). */
  error?: string;
  /** Set while status is "fixing". */
  fix?: DesignFix;
  /** The last request for a change ended with no new version: why, in plain words. Gone with the next message or version. */
  unchanged?: { reason: string; at: string };
  route: DesignStreamRoute;
  /** Finished versions, oldest first; empty until the first hand-in. */
  versions: DesignVersion[];
  /** Its session is thinking and hasn't begun the page: draw that instead of an empty Writing. */
  thinking?: true;
  /** When the think under way began (ISO). Absent between two thinks, and on a record from before it was kept. */
  thinkingSince?: string;
  /** The skill folders this design may read with its skill reader, taken from its run at launch: a design revived after a
      restart keeps them. Absent: none. */
  skills?: { name: string; dir: string }[];
  /** Its session is reading a design skill and hasn't begun the page: the tile says so. Gone once the page starts. */
  readingSkill?: true;
  /** The page being written now, while there is one. */
  live?: {
    version: number;
    chars: number;
    /** Names the document on show while it is written: a page written whole again, or the draft drawn again after an
        edit, gets a new one, and the tile redraws in place. A part added to the end keeps it. */
    draw?: number;
    /** An estimate, in dollars, of the session's cost so far: its finished replies' real cost plus the page written so
        far at the model's output price. Absent for a model with no price; the real `usage` replaces it when the reply ends. */
    estimateUsd?: number;
  };
  /** The session's id once it has one; absent while queued. */
  sessionId?: string;
  sessionFile?: string;
  /** The session can no longer be reopened: Refine starts a fresh one from the stored page (f10). */
  sessionEnded?: boolean;
  /** The model's name as the picker shows it. */
  modelName: string;
  /** The thinking level its session runs at. Absent: low (the Setup card's designs); null: the model's own default. */
  effort?: string | null;
  /** Set while status is "stopped": who stopped it, and the still of what it had written, when it had written any. */
  stopped?: {
    at: string;
    by: DesignActor;
    still?: DesignStill;
    /** It was removed while still waiting for its first session, so it never started: it reads as waiting, not stopped,
        once restored, until someone starts it. */
    waiting?: true;
  };
  /** Set aside: shown in the folded Removed section, never started by itself, and still counted against the limits.
      Its status, versions and session are as they were; Restore clears this. */
  removed?: { at: string; by: DesignActor };
  /** The session's process, as far as the server knows. */
  workerState: "idle" | "working" | "stopped" | "ended";
  /** The model can read images; if false, Refine looks at a text outline and the card says so. */
  vision: boolean;
  /** Messages its session hasn't taken yet, oldest first; absent when there are none. */
  waiting?: DesignWaiting[];
  usage?: DesignUsage;
  createdAt: string;
  updatedAt: string;
}

/** One model row of the Setup card: two independent controls (q10, t25). */
export interface DesignModelChoice {
  /** provider/modelId. */
  ref: string;
  name: string;
  design: boolean;
  coordinator: boolean;
  vision: boolean;
  route: DesignStreamRoute;
  /** One of the composer's favorites when the card was made: it leads its provider's section. */
  favorite?: boolean;
  /** The thinking level its designs run at. Absent: not picked yet on a card with `pickEffort`; on an older card,
      DESIGN_DEFAULT_EFFORT when it offers that. */
  effort?: string;
  /** The levels it offers, in order (its ModelInfo.thinkingLevels). Absent, empty or only "off": no effort to pick. */
  efforts?: string[];
}

/** The effort a designing model's designs ran at when an older card (one without `pickEffort`) named none; what an
    unpicked effort is priced at. */
export const DESIGN_DEFAULT_EFFORT = "low";

/** Whether a model row has an effort to pick: some level besides "off". */
export const designHasEfforts = (m: Pick<DesignModelChoice, "efforts">): boolean => (m.efforts ?? []).some((l) => l !== "off");

/** The level a model row is priced and launched at: its effort, else low when it offers that, else null (the model's
    own). Whether a card's effort is picked at all is designRowEffort's. */
export function designEffortOf(m: Pick<DesignModelChoice, "effort" | "efforts">): string | null {
  if (m.effort) return m.effort;
  return (m.efforts ?? []).includes(DESIGN_DEFAULT_EFFORT) ? DESIGN_DEFAULT_EFFORT : null;
}

/** The level a row of this card shows: a level; null: the model's own (it offers none to pick, or an older card's model
    with no Low); undefined: not picked yet, which only a card with `pickEffort` can be. */
export function designRowEffort(setup: Pick<DesignSetup, "pickEffort">, m: Pick<DesignModelChoice, "effort" | "efforts">): string | null | undefined {
  if (!setup.pickEffort) return designEffortOf(m);
  if (!designHasEfforts(m)) return null;
  return m.effort || undefined;
}

/** The designing rows whose effort isn't picked yet, in the card's order: Start waits for each. */
export const designUnpickedEfforts = (setup: Pick<DesignSetup, "pickEffort" | "models">): DesignModelChoice[] => setup.models.filter((m) => m.design && designRowEffort(setup, m) === undefined);

/** Why a provider's section isn't on a Setup card: it can't run right now. */
export type DesignLeftOutWhy = "signed-out" | "bad-key" | "no-key" | "not-running" | "not-downloaded";

/** A provider's section left off a Setup card (or some of its models, for not-downloaded), with why. */
export interface DesignLeftOut {
  /** Its picker section's id (designSectionOf). */
  section: string;
  /** The section's name as the picker shows it. */
  name: string;
  why: DesignLeftOutWhy;
  /** The names the main chat asked for that sit in it. */
  models?: string[];
}

export interface DesignDirection {
  name: string;
  on: boolean;
  /** A style's family ("Quiet"), which only groups the list; absent on a layout and on a run made before families. */
  family?: string;
}

/** How ticked styles and layouts make designs: pair: one layout per style, the shorter list repeating and the
    pairs shifting per model; every: each style in each layout. */
export type DesignCombine = "pair" | "every";

/** The Setup card's state: what the main chat filled in and the person changed. */
export interface DesignSetup {
  brief: string;
  models: DesignModelChoice[];
  /** The styles (the Style row); the name stays `directions` so stored runs read as they were. */
  directions: DesignDirection[];
  /** The layouts (the Layout row). Absent on a run made before layouts: none ticked. */
  layouts?: DesignDirection[];
  /** Absent reads as pair. */
  combine?: DesignCombine;
  /** What Shuffle last dealt: 0 or absent is the ticked order. */
  pairSeed?: number;
  /** The addresses in what the person wants, each with how it is used. Absent on a run made before links. */
  links?: DesignLink[];
  /** Effort is picked, never filled in: a designing row with efforts and no `effort` waits to be picked, and a picked
      level is kept as it is, low included. Set on every card made since; absent on an older one, whose rows with no
      `effort` run at low. */
  pickEffort?: true;
}

/** How a link's page is used. images: its images are used (and the screen goes to designers that can read
    pictures); feel: only its look, put into words, reaches the designers; content: Not a Reference, the address is
    the page's content (a contact link, say) and is never looked at, captured or described. */
export type DesignLinkUse = "images" | "feel" | "content";
export const isDesignLinkUse = (v: unknown): v is DesignLinkUse => v === "images" || v === "feel" || v === "content";

export interface DesignLink {
  url: string;
  /** null until someone chooses; a person's choice is never replaced by the coordinator's. */
  use: DesignLinkUse | null;
  by?: "user" | "coordinator";
}

/** A design skill a run uses: a folder holding SKILL.md, read by the Creative Director and offered to its designers. */
export interface DesignSkill {
  /** Its SKILL.md front matter's name, else the folder's. */
  name: string;
  /** Its front matter's description; may be empty. */
  description: string;
  /** The folder holding SKILL.md, absolute. */
  dir: string;
  /** project: found in the run's folder; named: a folder the user named for this run. */
  from: "project" | "named";
}

/** A skill the user named for a run that couldn't be found: the Creative Director asks about it on the brief. */
export interface DesignSkillMissing {
  /** What the user named, as passed on. */
  asked: string;
  reason: string;
}

/** A written file a run carries (al_1): handed over by path, its text copied when it was attached, so the card, every
    design's first message and the brief's record show one and the same text however the file on disk changes. */
export interface DesignMaterial {
  /** Its file's name ("audit.md"): one name holds one text, so attaching that name again replaces it. */
  name: string;
  /** The path it was read from, as given. */
  file: string;
  /** Its length in characters, as taken. */
  chars: number;
  /** The text as it stood when it was attached: never read from disk again. */
  text: string;
  /** When it was attached. */
  at: string;
}

/** What one Lookbook may carry of written material. No character cap: the chat decides, and the estimate says its size. */
export const DESIGN_MATERIAL = Object.freeze({
  /** The most files one run carries. */
  files: 3,
  /** One file's most bytes, as read. */
  bytes: 1_000_000,
});

/** The file types a run's material may be: Markdown or plain text, taken whole. */
export const MATERIAL_TEXT_TYPES: ReadonlySet<string> = new Set([".md", ".markdown", ".txt"]);

export type DesignRunPhase = "setup" | "researching" | "brief" | "generating" | "done" | "stopped";

/** One thing the brief's What Was Handed Over lists: a name, its size, and how to open it as it was taken. */
export interface DesignHandoverItem {
  /** request: the user's words on the card; material: a written file; image/picture: a picture by its short name;
      skill: a design skill; link: an address and how it is used; plan: the designs the Setup makes; prompt: the Full
      Prompt; picture: a picture a designer was sent. */
  kind: "request" | "material" | "image" | "skill" | "link" | "plan" | "prompt" | "picture";
  /** Its name in the list: a file's name, an image's short name, a skill's name, the Full Prompt's title. */
  name: string;
  /** Its size in characters, when it is text: the request, a written file, the Full Prompt. */
  size?: number;
  /** A line under its name: how a link is used, that a skill was left out, that a picture went in words. */
  note?: string;
  /** The text as it was given, for the read-only viewer: the user's words, a file's text as taken, the Full Prompt. */
  text?: string;
}

/** One side of the brief's What Was Handed Over: the Creative Director, or the designers. */
export interface DesignHandoverSide {
  side: "coordinator" | "designers";
  items: DesignHandoverItem[];
}

/** What the page knows beside the run, so the list is built from what was sent rather than a subset of it. */
export interface DesignHandoverFacts {
  /** The chat's images this run may name, by the rule the messages use (`runOwnImage`; src/lib/design-brief.ts assetsOfRun
      gives exactly these): the page hands over the catalogue's names, so an image added after the run was made is on the
      Creative Director's side as it is in its first message. Absent: the run's own attached images. */
  images?: readonly string[];
  /** Each picture's size in its original bytes, by its short name (a screenshot's or an image's). Absent: no size. */
  pictureBytes?: Readonly<Record<string, number>>;
}

/** One run: a Setup card and the batch started from it. */
export interface DesignRun {
  id: string;
  setup: DesignSetup;
  /** setup: the card is being filled in; researching: the coordinator is preparing the brief;
      brief: the brief is on the card, waiting for Start; generating: the team is at work; done: every design has
      reached Ready or Failed; stopped: the run was ended before it finished. */
  phase: DesignRunPhase;
  /** The labels this run produced, in order. */
  labels: string[];
  /** What will be built, agreed on the card before any design runs: the coordinator's first design_brief creates it. */
  brief?: DesignBrief;
  /** Why the coordinator stopped, in plain words. */
  error?: string;
  /** The chat's page images are still being captured or described: Start waits, since what goes is what's on the card. */
  imagesBusy?: "capturing" | "describing";
  /** The number of designs the person confirmed for a launch above 12: good for that number alone. */
  confirmedDesigns?: number;
  /** The design skills this run's Creative Director and designers use: named when the run is made, changed by the main chat's
      edit until Start on the brief (the designers get them as they stand at Start). Absent: none (or a run made before skills). */
  skills?: DesignSkill[];
  /** Skills the user named for this run that weren't found. */
  skillsMissing?: DesignSkillMissing[];
  /** The images the user attached when asking for this Lookbook, by asset name: the run's own, as the ones they paste
      once it has begun are (whatever their age in the chat). Absent: none. */
  images?: string[];
  /** Images taken off this run by name (they stay in the chat's Page Assets): never the run's own, whatever their age. */
  imagesLeftOut?: string[];
  /** The written files this run carries, each with its text as taken when it was attached; changed by the main chat's
      edit until Start on the brief (the designers get them as they stand then). Absent: none (or a run made before
      material). */
  material?: DesignMaterial[];
  /** Providers that couldn't run when the card's model list was built, and why: their models aren't on the card. */
  leftOut?: DesignLeftOut[];
  /** Picker sections the user hid (remembered for later cards): their rows stay in setup.models, unticked, undrawn. */
  hiddenSections?: string[];
  /** Names the main chat asked for that sit in a hidden section. */
  hiddenAsked?: string[];
  /** When the Setup last changed (the user's save, the chat's edit, Hide or Show): a save names the stamp of the card it
      was made from (setupAt, else createdAt) and is refused when a newer change came first. Absent: never changed. */
  setupAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** One thing a Lookbook's designs were told, or done to them, in time order (`GET /api/design/history?path=`): each
    Full Prompt revision, a Start, every message a design was given (by whom, its words, the version it led to), a new
    design and what it was made from, and each stop, removal and restore. Never a page's code. */
export interface DesignHistoryItem {
  /** h1, h2 ...: never reused in a chat. */
  id: string;
  at: string;
  kind: "prompt" | "start" | "message" | "new" | "again" | "stop" | "remove" | "restore";
  /** user: the person (their box, card, Chat or click); coordinator: the Creative Director; main: the main chat passing
      something on; server: Sova itself (a page sent back to be fixed). */
  by: "user" | "coordinator" | "main" | "server";
  runId?: string;
  /** The design it concerns (message, new, again, stop, remove, restore). */
  label?: string;
  /** prompt: the Full Prompt's revision (the brief's textRev); start: the revision Start launched. */
  rev?: number;
  /** prompt: the whole Full Prompt; start: what each design was given beyond its style and layout (the Full Prompt with
      Sova's additions); message: the words as sent; new: the Creative Director's instructions. */
  text?: string;
  /** start: each design it launched; noPictures: its model reads none, so the pictures went to it as words. */
  designs?: { label: string; direction: string; layout?: string; model: string; noPictures?: true }[];
  /** new: the labels it was made from (empty: made from the brief); its model, style and layout. */
  parents?: string[];
  model?: string;
  direction?: string;
  layout?: string;
  /** message: what sent it. refine and chat are a person's; fix is Sova sending a page back. */
  via?: "refine" | "chat" | "coordinator" | "main" | "fix";
  /** message: its session had ended, so a fresh one started from the stored page. */
  fresh?: true;
  /** start, message, new: the images sent with it as pictures, by name, in send order. */
  pictures?: string[];
  /** start, message, new: the images the size limit sent as descriptions instead, by name. */
  picturesInWords?: string[];
  /** start: the written files it launched with, each by name and size, its text as taken when it was attached (al_1). */
  material?: { name: string; chars: number; text: string }[];
  /** The version this led to, once it landed (message, new, again). */
  version?: number;
  /** stop: the still kept of what it had written. */
  still?: DesignStill;
  /** The Creative Director's tool call that did this, so its raw tool row can fold into this item. */
  toolCallId?: string;
  /** Rebuilt from what an older Lookbook kept, not recorded at the time. */
  recovered?: true;
}

/** `GET /api/design/history?path=`. */
export interface DesignHistory {
  v: 1;
  items: DesignHistoryItem[];
  /** Items were dropped from the front to stay within the cap. */
  trimmed?: true;
}

/** Everything a chat's Design card and Gallery tab read (`GET /api/design?path=`). */
export interface DesignChatView {
  v: 1;
  sessionId: string;
  runs: DesignRun[];
  designs: DesignRecord[];
  /** The history's newest item and count: when either moves, fetch `GET /api/design/history` again. */
  history?: { count: number; last?: string };
  /** Filled in by the coordinator's own code (a2); null before it starts. */
  coordinator: DesignCoordinatorView | null;
  caps: DesignCaps;
}

/** The coordinator as the page reads it. */
export interface DesignCoordinatorView {
  sessionId: string;
  sessionFile: string;
  model: string;
  status: "starting" | "running" | "idle" | "ended";
  /** Its card's full text, newest revision (a2); empty until it writes one. */
  card: string;
  revision: number;
  /** Messages its session hasn't taken yet, oldest first; absent when there are none. */
  waiting?: DesignWaiting[];
  /** Designs it knows of: their count, for the card's header. */
  tracking: number;
  /** A question it is waiting on you for, on its card. */
  ask?: DesignAsk;
}

/** The screen the coordinator found, on the brief. */
export interface DesignConfirm {
  text: string;
  /** Picture addresses, served by this Sova. */
  screenshots: string[];
  url?: string;
  /** The page in words, for a coordinator that reads no images. */
  outline?: string;
}

/** A yes-or-no (or a sign-in) the coordinator raised on its card; only a click answers it. */
export type DesignAsk = { id: string; text: string } & (
  | { kind: "start-project"; project: string; instance?: string; branch?: string }
  | { kind: "stop-project"; project: string; instance: string }
  | { kind: "site"; origin: string }
  | { kind: "sign-in"; origin: string; fields: string[]; reason?: string }
  | { kind: "test-account"; origin: string; fields: string[] }
  /** Capturing a signed-in page's images: asked once per site, saying what's saved and which model reads it. */
  | { kind: "capture-signed-in"; origin: string }
  /** `design_new` in one turn is one launch: above the free limit it asks first. */
  | { kind: "spend"; count: number }
);

/** The answer to a sign-in on the coordinator's card. */
export interface DesignSignInAnswer {
  username?: string;
  password?: string;
  account?: string;
  code?: string;
}

/** A sign-in answer as a route accepts it: only those fields, each a short string. */
export function isDesignSignInAnswer(v: unknown): v is DesignSignInAnswer {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const e = Object.entries(v);
  return e.length > 0 && e.every(([k, x]) => ["username", "password", "account", "code"].includes(k) && typeof x === "string" && x.length <= 4096);
}

/** One of the coordinator's questions on the brief, the same shape as an alignment card's. */
export interface DesignBriefQuestion {
  /** q1, q2 ...: never reused within a run. */
  id: string;
  topic: string;
  ask: string;
  context?: string;
  options?: { label: string; tradeoff: string }[];
  recommendation: { choice: string; why: string };
  /** Set once answered; the question is open until then. */
  answer?: DesignBriefAnswer;
}

export interface DesignBriefAnswer {
  /** The option picked, by index into options. */
  option?: number;
  /** The person's own words, instead of or as well as an option. */
  text?: string;
  /** recommended: Go With Recommendations answered it. */
  by: "you" | "recommended";
  at: string;
}

/** What Just Its Feel gives designers: one look at the page, in words. */
export type DesignLook =
  /** One quick look is under way, or the coordinator has still to open the page. */
  | { state: "reading" }
  | { state: "ready"; text: string; by: "vision" | "user"; model?: string }
  /** None of the person's models could read it: said plainly, never made up. */
  | { state: "unread"; reason: string };

export type DesignBriefWriting = "first" | "summary" | "answers" | "told" | "rewrite" | "screen";

export interface DesignBrief {
  /** The version on the card: every change raises it, and Start names the one it was pressed on. */
  rev: number;
  /** Raised when the summary, Full Prompt or questions change: what the coordinator's baseRev is held to. */
  textRev: number;
  summary: string;
  /** What the design sessions get, word for word; null until written. */
  prompt: string | null;
  /** user: saved by the person, so nothing else may change it. */
  promptBy: "coordinator" | "user" | null;
  /** The person edited the summary and hasn't told the coordinator anything since: it may not change it. */
  summaryHeld?: boolean;
  /** The Full Prompt is being written, and why; null when it is settled. */
  writing: { cause: DesignBriefWriting; stalled?: true; nudged?: true } | null;
  /** Something would change a Full Prompt the person saved: Keep My Prompt or Rewrite It, and Start waits. */
  conflict: { cause: "summary" | "told" | "answer" | "screen" } | null;
  questions: DesignBriefQuestion[];
  /** The look in words per link on Just Its Feel, by the link's address. */
  looks: Record<string, DesignLook>;
  /** The screen found, when there is one: Not This Screen clears it. */
  screen?: DesignConfirm;
  /** The colors and font names read off a captured page, by the link's address, as notes the designers get. Editable. */
  notes?: Record<string, { text: string; by: "capture" | "user" }>;
  /** Which images go to the designers, by the image's name; an image not listed goes. A person's click stands. */
  imageUse?: Record<string, { use: boolean; by: "user" | "coordinator" }>;
  /** How each pasted screenshot is used, by its name: rebuild (that screen is what's redesigned; designers that read pictures
      get it) or feel (only its words go). A person's click stands. */
  screenUse?: Record<string, { use: "rebuild" | "feel"; by: "user" | "coordinator" }>;
  /** Which of the run's named skills the designers use, by name, as the Creative Director chose (design_brief's skills).
      Absent: all of them. */
  skills?: string[];
  /** What the designs are estimated to cost in dollars, with the models and directions chosen now; absent when a price isn't known. */
  estimateUsd?: number;
  /** The kept images as Start would send them: names, the pictures each designer that reads pictures gets, in send order;
      words, those the message's size limit moves to descriptions. Absent: not worked out yet. */
  pictures?: { names: string[]; words: string[] };
  /** Set at Start: the brief is frozen from then on. */
  startedRev?: number;
  startedAt?: string;
}

/** About what one picture costs a design in input tokens each step it is read: a 1024px picture is 1,050 to 1,400. */
export const DESIGN_PICTURE_TOKENS = 1_200;

/** The input a design's pictures add to its estimate, for a model that reads them: each is read again with every later
    step of its turn, and twice is the fair middle, as with a skill's files. */
export const designPictureTokens = (pictures: number): number => Math.max(0, pictures) * DESIGN_PICTURE_TOKENS * 2;

/** Whether an image the user supplied is this run's own: pasted since the run began, or attached when it was asked for
    (run.images). Start, the Creative Director and the card all read a run's images by this one rule. */
export const runOwnImage = (a: { source: string; name: string; addedAt: string }, run: Pick<DesignRun, "createdAt" | "images" | "imagesLeftOut">): boolean =>
  a.source === "yours" && !(run.imagesLeftOut ?? []).includes(a.name) && (a.addedAt >= run.createdAt || (run.images ?? []).includes(a.name));

/** The skills a run's designers use: those the brief names among the run's skills, or all of the run's when it names none. */
export function designerSkills(run: Pick<DesignRun, "skills" | "brief">): DesignSkill[] {
  const all = run.skills ?? [];
  const picked = run.brief?.skills;
  return picked ? all.filter((s) => picked.includes(s.name)) : all;
}

/** How a link is used, in the brief's words. */
const handoverLinkNote = (use: DesignLinkUse | null): string =>
  use === "images" ? "Use Its Images" : use === "feel" ? "Just Its Feel" : use === "content" ? "Not a Reference" : "not chosen yet";

/**
 * What each side of a Lookbook was handed, in two groups: the Creative Director (the user's request, the material, the
 * images, the skills, the links and the plan) and the designers (the Full Prompt, the material, the skills with any left
 * out named, and the pictures). Worked out from the run alone, the same fields the first messages are built from, so the
 * list the brief shows can't drift from what was sent. Before Start the pictures are those Start would send
 * (`brief.pictures`), after it those it sent.
 */
export function handoverLines(run: DesignRun, facts: DesignHandoverFacts = {}): DesignHandoverSide[] {
  const material: DesignHandoverItem[] = (run.material ?? []).map((m) => ({ kind: "material", name: m.name, size: m.chars, text: m.text }));
  const request: DesignHandoverItem[] = [{ kind: "request", name: "Your request", size: run.setup.brief.length, text: run.setup.brief }];
  const images: DesignHandoverItem[] = (facts.images ?? run.images ?? []).map((name) => {
    const bytes = facts.pictureBytes?.[name];
    return { kind: "image", name, ...(bytes !== undefined ? { size: bytes } : {}) };
  });
  const skills: DesignHandoverItem[] = [
    ...(run.skills ?? []).map((k): DesignHandoverItem => ({ kind: "skill", name: k.name, ...(k.description ? { note: k.description } : {}) })),
    ...(run.skillsMissing ?? []).map((m): DesignHandoverItem => ({ kind: "skill", name: m.asked, note: "not found" })),
  ];
  const links: DesignHandoverItem[] = (run.setup.links ?? []).map((l) => ({ kind: "link", name: l.url, note: handoverLinkNote(l.use) }));
  const plan = designPlan(run.setup);
  const planItem: DesignHandoverItem[] = plan.items.length
    ? [{ kind: "plan", name: `${plan.items.length} designs`, note: `${plan.styles} style${plan.styles === 1 ? "" : "s"}${plan.layouts ? ` × ${plan.layouts} layout${plan.layouts === 1 ? "" : "s"}` : ""} · ${plan.models} model${plan.models === 1 ? "" : "s"}` }]
    : [];
  // The designers' side: the same material, the skills they get with the ones left out named, and the pictures Start
  // sends them (a picture the size limit moves to words says so).
  const theirs = designerSkills(run);
  const leftOut = (run.skills ?? []).filter((k) => !theirs.includes(k)).map((k): DesignHandoverItem => ({ kind: "skill", name: k.name, note: "Left out" }));
  const prompt = run.brief?.prompt;
  const designerSide: DesignHandoverItem[] = [
    ...(prompt !== null && prompt !== undefined ? [{ kind: "prompt" as const, name: "The Full Prompt", size: prompt.length, text: prompt }] : []),
    ...material.map((m) => ({ ...m })),
    ...theirs.map((k): DesignHandoverItem => ({ kind: "skill", name: k.name, ...(k.description ? { note: k.description } : {}) })),
    ...leftOut,
  ];
  const pictures = run.brief?.pictures;
  const row = (name: string, inWords: boolean): DesignHandoverItem => {
    const bytes = facts.pictureBytes?.[name];
    return { kind: "picture", name, ...(bytes !== undefined ? { size: bytes } : {}), ...(inWords ? { note: "in words" } : {}) };
  };
  // `names` are the pictures attached and `words` those the message's size guard moved to descriptions: the two are
  // never the same list, so each is listed on its own and an overflow picture still has its row.
  for (const name of pictures?.names ?? []) designerSide.push(row(name, false));
  for (const name of pictures?.words ?? []) designerSide.push(row(name, true));
  return [
    { side: "coordinator", items: [...request, ...material, ...images, ...skills, ...links, ...planItem] },
    { side: "designers", items: designerSide },
  ];
}

/** Why Start can't be pressed: code to branch on, label for the button. */
export interface DesignBriefBlock {
  code: "question" | "writing" | "stalled" | "conflict" | "link-use" | "screenshot-use" | "look" | "images" | "no-designs" | "effort";
  label: string;
  /** effort: the designing rows whose effort isn't picked, by ref, in the card's order. */
  refs?: string[];
}

/** A model's name in the Lookbook's words, as everywhere in Sova: a Claude model by its catalog name ("Opus 5.5"),
    any other by the name the card holds (its id). */
export const designModelName = (m: { ref: string; name: string }): string => claudeName(m.ref) ?? fireworksModelName(m.ref) ?? m.name;

/** Why Start waits for effort, in a sentence: the designer or how many, or null when each is picked. */
export function designEffortReason(setup: Pick<DesignSetup, "pickEffort" | "models">): { refs: string[]; sentence: string; label: string } | null {
  const open = designUnpickedEfforts(setup);
  if (!open.length) return null;
  const one = open.length === 1 ? designModelName(open[0]!) : null;
  return {
    refs: open.map((m) => m.ref),
    sentence: one ? `Pick an effort for ${one}.` : `Pick an effort for ${open.length} models.`,
    label: one ? `Pick an Effort for ${one}` : `Pick an Effort for ${open.length} Models`,
  };
}

/** The brief's named reason Start waits, or null: the server refuses Start by exactly this. `screenshots`: the names of
    the pasted screenshots that go to the designers (ticked), each of which needs Rebuild or Just Its Feel. */
export function designBriefBlock(run: Pick<DesignRun, "brief" | "setup" | "imagesBusy">, screenshots: readonly string[] = []): DesignBriefBlock | null {
  const b = run.brief;
  if (!b) return { code: "writing", label: "Writing the Brief" };
  const open = b.questions.filter((q) => !q.answer).length;
  if (open) return { code: "question", label: `Answer ${open} Question${open === 1 ? "" : "s"} First` };
  if (b.conflict) return { code: "conflict", label: "Choose Keep My Prompt or Rewrite It" };
  if (b.writing?.stalled || (b.prompt === null && !b.writing)) return { code: "stalled", label: "The Creative Director Hasn't Written the Prompt" };
  if (b.writing || b.prompt === null) return { code: "writing", label: "Writing the Full Prompt" };
  const links = run.setup.links ?? [];
  if (links.some((l) => l.use === null)) return { code: "link-use", label: "Choose How to Use Your Link" };
  if (screenshots.some((n) => !b.screenUse?.[n])) return { code: "screenshot-use", label: "Choose Rebuild or Just Its Feel" };
  if (links.some((l) => l.use === "feel" && b.looks[l.url]?.state === "reading")) return { code: "look", label: "Reading the Page's Look" };
  if (run.imagesBusy) return { code: "images", label: run.imagesBusy === "capturing" ? "Still Reading the Page's Images" : "Still Describing the Images" };
  const models = run.setup.models.filter((m) => m.design).length;
  const directions = run.setup.directions.filter((d) => d.on).length;
  if (!models || !directions) return { code: "no-designs", label: "Pick a Model and a Direction" };
  const effort = designEffortReason(run.setup);
  if (effort) return { code: "effort", label: effort.label, refs: effort.refs };
  return null;
}

/** One design a setup will make. */
export interface DesignPlanItem {
  /** provider/modelId. */
  model: string;
  style: string;
  layout?: string;
}

/** A setup's designs, and how its count line reads them. */
export interface DesignPlan {
  items: DesignPlanItem[];
  models: number;
  styles: number;
  layouts: number;
  combine: DesignCombine;
  /** Pair Up: how many designs each model makes (the longer of the two lists); else 0. */
  pairs: number;
}

/** A permutation of 0..n-1 from a seed: 0 is the identity, any other seed a fixed shuffle. */
function dealOrder(n: number, seed: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  if (!seed) return order;
  let s = seed >>> 0 || 1;
  const next = () => {
    // xorshift32: small, stable on every runtime, so the line and the launch deal alike.
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
  for (let i = n - 1; i > 0; i--) {
    const j = next() % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * The one rule that turns a Setup into designs; the count line, the pairs line, the estimate, the limits and the
 * launch all read it. No layout ticked: every model makes every style. Pair Up: each model makes max(styles, layouts)
 * designs, round i pairing style i with layout i + the model's index (both lists repeating), so the pairs shift per
 * model; pairSeed shuffles the layouts' order first. Every Mix: every model makes every style in every layout.
 * Ordered style-major then model, as runs have always been labelled.
 */
export function designPlan(setup: Pick<DesignSetup, "models" | "directions" | "layouts" | "combine" | "pairSeed">): DesignPlan {
  const models = setup.models.filter((m) => m.design).map((m) => m.ref);
  const styles = setup.directions.filter((d) => d.on).map((d) => d.name);
  const ticked = (setup.layouts ?? []).filter((d) => d.on).map((d) => d.name);
  const combine: DesignCombine = setup.combine === "every" ? "every" : "pair";
  const items: DesignPlanItem[] = [];
  const base = { models: models.length, styles: styles.length, layouts: ticked.length, combine };
  if (!models.length || !styles.length) return { items, ...base, pairs: 0 };
  if (!ticked.length) {
    for (const style of styles) for (const model of models) items.push({ model, style });
    return { items, ...base, pairs: 0 };
  }
  if (combine === "every") {
    for (const style of styles) for (const layout of ticked) for (const model of models) items.push({ model, style, layout });
    return { items, ...base, pairs: 0 };
  }
  const layouts = dealOrder(ticked.length, setup.pairSeed ?? 0).map((i) => ticked[i]!);
  const rounds = Math.max(styles.length, layouts.length);
  for (let i = 0; i < rounds; i++) {
    models.forEach((model, m) => items.push({ model, style: styles[i % styles.length]!, layout: layouts[(i + m) % layouts.length]! }));
  }
  return { items, ...base, pairs: rounds };
}

/** "Bold & Vibrant · Bento", or the style alone. */
export const designDirectionLine = (d: { direction: string; layout?: string }): string => (d.layout ? `${d.direction} · ${d.layout}` : d.direction);

/** The full addresses a person's text names, in order, once each: what Setup's link rows come from. */
export function designLinksIn(text: string): string[] {
  const out: string[] = [];
  const add = (raw: string): void => {
    const url = raw.replace(/[.,;:!?]+$/, "");
    if (!out.includes(url)) out.push(url);
  };
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"'`)\]]+/gi)) add(m[0]);
  for (const m of text.matchAll(/(?<![\w./-])(localhost|127\.0\.0\.1):\d{2,5}\b[^\s<>"'`)\]]*/g)) add(`http://${m[0]}`);
  return out;
}

export interface DesignCaps {
  batchDefault: number;
  askAbove: number;
}

/** The main chat's tool whose result anchors a Lookbook card. */
export const DESIGN_TOOL = "lookbook";

/** What a `design` result's details say when it put a card in the chat. */
export const isDesignCardDetails = (v: unknown): v is { designCard: { runId: string } } => typeof (v as { designCard?: { runId?: unknown } } | null | undefined)?.designCard?.runId === "string";

/** A batch: 6 by default; a launch above 12 asks once, and no size is refused. */
export const DESIGN_BATCH_DEFAULT = 6;
export const DESIGN_ASK_ABOVE = 12;
/** The safety stop on one reply of a design session, tool call or reply text alike: runaway output, not a page limit. */
export const DESIGN_SAFETY_CHARS = 1_048_576;
/** The times the server sends a page that didn't land back to its session before the card reads Failed. */
export const DESIGN_FIX_TRIES = 2;

/** The marker lines a no-tool-stream model writes its page between, in its reply (q15, t31). */
export const DESIGN_PAGE_OPEN = "<<<design-page>>>";
export const DESIGN_PAGE_CLOSE = "<<<end-design-page>>>";

/** Providers that deliver a tool's argument whole at the end (report E1, t8). `antigravity-cli`: agy sends a tool
    call's arguments whole, in one notification, so a design page reaches the card through the reply. */
const NO_TOOL_STREAM_PROVIDERS = ["ollama-cloud", "google", "google-vertex", "google-gemini-cli", "google-antigravity", "antigravity-cli"];

/** The route a model's page takes to the card. */
export function designRouteOf(ref: string): DesignStreamRoute {
  const provider = ref.split("/", 1)[0] ?? "";
  return NO_TOOL_STREAM_PROVIDERS.includes(provider) ? "reply" : "tool";
}

/** The label after `n` earlier ones of a chat: A … Z, then AA, AB … (t14). */
export function designLabel(n: number): string {
  let i = n;
  let out = "";
  do {
    out = String.fromCharCode(65 + (i % 26)) + out;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return out;
}

/** A label as the routes accept it. */
export const isDesignLabel = (s: unknown): s is string => typeof s === "string" && /^[A-Z]{1,4}$/.test(s);
