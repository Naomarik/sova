import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { CHECK_CHAT_REFUSAL, isQuietProfile } from "../shared/quiet-chats";
import { basename, dirname, join } from "node:path";
import { buildRequest, findCommand } from "../shared/commands-catalog";
import type { SessionSummary } from "../shared/protocol";
import { checkViewData } from "../shared/card-schema";
import { checkCardData, type ButtonsCard, type CardDataError, type DataCardKind } from "../shared/view-cards";
import {
  answerOf,
  CARD_FILE,
  CARD_FILE_MAX_BYTES,
  CARD_ID_RE,
  CARD_NAME_RE,
  CARD_TYPES_MAX,
  CARDS_DIR,
  KEY_MAX,
  normalizeCardInfo,
  normalizeCardSnapshot,
  notRaisedText,
  parseCardFile,
  VIEW_FILE,
  type CardAnswer,
  type CardDecl,
  type CardFolder,
  type CardInfo,
  type CardRaiser,
  type CardSnapshot,
  type ProjectCardsAnswer,
  type SessionCardsAnswer,
  VIEW_STATE_MAX_BYTES,
} from "../shared/transcript-cards";
import type { HEntry } from "../shared/harness";
import { VIS_OWN_KINDS_HOOK } from "../pi-config/extensions/mode/minor.ts";
import { DRAWING_VIEW_FILE, DRAWINGS_DIR, GUIDE_FILE, GUIDE_MAX_BYTES, KIND_FILE, KIND_FILE_MAX_BYTES, ownKindLine, parseKindFile, PROJECT_DRAWINGS_MAX, PROJECT_OWNER, type DrawingDecl } from "../shared/drawing-kinds";
import { typeOwnerWord } from "../shared/transcript-cards";
import { queueChatRole } from "../shared/merge-queue";
import { closedDoor, EXTENSION_CARD_DOORS } from "./extension-doors";
import { cardRunHeaders, cardSenderHeaders, type PressSender } from "./extension-sender";
import { CARD_SENDER_PREFIX } from "../shared/senders";
import { checkoutRootOf } from "../pi-config/extensions/mode/project-discovery.ts";
import { sessionIdsChanged, sessionsChanged } from "./list-generation";
import { projectRootOf } from "./project-root";
import { stateRoot } from "./state-root";
import { homeDirOf, homeGeneration, homeOf, homeRecordDirs, noteHomeFileWritten } from "./chat-homes/records";
import { OpenRecordIndex } from "./chat-homes/open-index";
import { findExtension, listedExtensions, readExtensionsWithOffers } from "./extensions";
import { extDrawingDecl } from "./extension-views";
import { cleanWebText } from "./web/untrusted";

/**
 * Transcript cards (§chat/transcript-cards), the server's side: a project's card folders
 * (§chat.transcript-cards/files), each session's snapshot of the types it may raise and its raised
 * cards with their answers, in `<state root>/session-cards/<session id>.json`, never in the
 * session's file; trust in `<state root>/card-trust.json` (§chat.transcript-cards/trust). Raising
 * (§chat.transcript-cards/card-tool, /raise-command) and answering (/answering) check every rule
 * here; the rest of the server (summaries, the routes a button runs) is reached through `deps`, so
 * this module imports no chat machinery and tests swap any part.
 */

export class CardRefusal extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 409,
    /** A press that needs its owner trusted first (§chat.transcript-cards/trust). */
    readonly needsTrust?: { owner: string; name: string },
  ) {
    super(message);
  }
}

export interface CardDeps {
  summary(path: string): Promise<SessionSummary | null>;
  /** The head of a session file: its id, cwd, the fork's parent path, and whether it holds a user message yet. */
  head(path: string): Promise<{ id?: string; cwd?: string; parent?: string; started?: boolean } | null>;
  /** The last entry of the session's branch that draws a row, by id (an outside card's place). */
  lastEntry(path: string): Promise<string | null>;
  /** An in-process request to the app, as the browser makes it. */
  request(path: string, init?: RequestInit, env?: object): Promise<Response>;
  now(): Date;
}

const ROW_KINDS = new Set<HEntry["kind"]>(["user", "assistant", "tool-result", "shell", "note", "compaction", "summary"]);

const defaults: CardDeps = {
  async summary(path) {
    return (await import("./sessions-index")).getSessionSummary(path);
  },
  async head(path) {
    const h = await (await import("./sessions-index")).readHead(path).catch(() => null);
    const header = (h?.header ?? null) as { id?: unknown; cwd?: unknown; parentSession?: unknown } | null;
    if (!header) return null;
    return {
      ...(typeof header.id === "string" ? { id: header.id } : {}),
      ...(typeof header.cwd === "string" ? { cwd: header.cwd } : {}),
      ...(typeof header.parentSession === "string" ? { parent: header.parentSession } : {}),
      started: h?.input === true,
    };
  },
  async lastEntry(path) {
    const branch = await (await import("./harness/pi/reader")).readTailBranch(path, 512 * 1024).catch(() => [] as HEntry[]);
    for (let i = branch.length - 1; i >= 0; i--) {
      const h = branch[i]!;
      if (h.id && ROW_KINDS.has(h.kind) && !(h.kind === "note" && !h.display)) return h.id;
    }
    return null;
  },
  async request(path, init, env) {
    if (!dispatch) throw new Error("The server's routes are not wired yet.");
    return dispatch(path, init, env);
  },
  now: () => new Date(),
};

let dispatch: ((path: string, init?: RequestInit, env?: object) => Promise<Response>) | null = null;
/** index.ts hands over Hono's in-process dispatch, so a button's request is the browser's own (every guard applies). */
export function setCardsDispatch(fn: (path: string, init?: RequestInit, env?: object) => Response | Promise<Response>): void {
  dispatch = async (path, init, env) => fn(path, init, env);
}

let deps: CardDeps = defaults;
/** The last entry of a session's branch that draws a row (an outside card's place): the merge queue's cards use it too. */
export const lastRowEntry = (path: string): Promise<string | null> => deps.lastEntry(path);
/** Tests: swap parts of what the cards read. */
export function setCardDeps(over: Partial<CardDeps> | null): void {
  deps = over ? { ...defaults, ...over } : defaults;
}

// ---- a project's card folders (§chat.transcript-cards/files) ------------------------------------

/** The checkout a session's cards come from: its own (a worktree's branch has its own), as project modes find it. */
export const cardsCheckoutOf = (cwd: string | undefined): string | null => (cwd ? checkoutRootOf(cwd) : null);

/** Every folder under `<checkout>/.sova/cards/`, each its type or what is wrong; past 16 types, the rest are broken. */
export function readCardFolders(checkout: string): CardFolder[] {
  const dir = join(checkout, CARDS_DIR);
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }
  const out: CardFolder[] = [];
  let valid = 0;
  for (const name of names) {
    const path = join(dir, name);
    let isDir = false;
    try {
      isDir = statSync(path).isDirectory();
    } catch {
      isDir = false;
    }
    if (!isDir) continue;
    const bad = (error: string): CardFolder => ({ name, path, ok: false, error });
    if (!CARD_NAME_RE.test(name)) {
      out.push(bad("The folder's name isn't lowercase letters, digits and hyphens starting with a letter, at most 32 characters."));
      continue;
    }
    let text: string;
    try {
      const buf = readFileSync(join(path, CARD_FILE));
      if (buf.length > CARD_FILE_MAX_BYTES) {
        out.push(bad(`${CARD_FILE} is over ${CARD_FILE_MAX_BYTES / 1024} KB.`));
        continue;
      }
      text = buf.toString("utf8");
    } catch {
      out.push(bad(`${CARD_FILE} is missing.`));
      continue;
    }
    const parsed = parseCardFile(name, text, existsSync(join(path, VIEW_FILE)));
    if (!parsed.ok) {
      out.push(bad(parsed.error));
      continue;
    }
    if (++valid > CARD_TYPES_MAX) {
      out.push(bad(`Past the first ${CARD_TYPES_MAX} card types; this one doesn't count.`));
      continue;
    }
    out.push({ name, path, ok: true, decl: parsed.decl });
  }
  return out;
}

/** The types a checkout's folders declare, as a snapshot takes them: data cards and views alike. */
export const snapshotTypes = (checkout: string | null): CardDecl[] => (checkout ? readCardFolders(checkout).flatMap((f) => (f.ok ? [f.decl] : [])) : []);

/** A drawing kind's folder as read: its kind (its guide's text with it), or what is wrong. */
export type DrawingFolder = { name: string; path: string; ok: true; decl: DrawingDecl } | { name: string; path: string; ok: false; error: string };

/** Every folder under `<checkout>/.sova/drawings/` (§chat.transcript-cards/drawing-kinds), listed as card folders are. */
export function readDrawingFolders(checkout: string): DrawingFolder[] {
  const dir = join(checkout, DRAWINGS_DIR);
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch {
    return [];
  }
  const out: DrawingFolder[] = [];
  let valid = 0;
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (!statSync(path).isDirectory()) continue;
    } catch {
      continue;
    }
    const bad = (error: string): DrawingFolder => ({ name, path, ok: false, error });
    let text: string;
    try {
      const buf = readFileSync(join(path, KIND_FILE));
      if (buf.length > KIND_FILE_MAX_BYTES) {
        out.push(bad(`${KIND_FILE} is over ${KIND_FILE_MAX_BYTES / 1024} KB.`));
        continue;
      }
      text = buf.toString("utf8");
    } catch {
      out.push(bad(`${KIND_FILE} is missing.`));
      continue;
    }
    const parsed = parseKindFile(name, text, existsSync(join(path, DRAWING_VIEW_FILE)), existsSync(join(path, GUIDE_FILE)));
    if (!parsed.ok) {
      out.push(bad(parsed.error));
      continue;
    }
    if (++valid > PROJECT_DRAWINGS_MAX) {
      out.push(bad(`Past the first ${PROJECT_DRAWINGS_MAX} drawing kinds; this one doesn't count.`));
      continue;
    }
    let guide = "";
    try {
      guide = readFileSync(join(path, GUIDE_FILE), "utf8").slice(0, GUIDE_MAX_BYTES);
    } catch {
      out.push(bad(`${GUIDE_FILE} can't be read.`));
      continue;
    }
    out.push({ name, path, ok: true, decl: { ...parsed.decl, guide } });
  }
  return out;
}

/**
 * The installed extensions' card types and drawing kinds (§app.extensions/views), as a chat's
 * snapshot takes them when it starts: each extension's offers, its guides read now. Swappable for tests.
 */
let extensionViews: () => { types: CardDecl[]; drawings: DrawingDecl[] } = () => {
  const types: CardDecl[] = [];
  const drawings: DrawingDecl[] = [];
  for (const { entry, offers } of readExtensionsWithOffers()) {
    for (const t of offers?.cards ?? []) types.push(t);
    for (const d of offers?.drawings ?? []) {
      const decl = extDrawingDecl(entry, d);
      if (decl) drawings.push(decl);
    }
  }
  return { types, drawings };
};
export function setExtensionViewsForTest(fn: (() => { types: CardDecl[]; drawings: DrawingDecl[] }) | null): void {
  extensionViews = fn ?? defaultExtensionViews;
}
const defaultExtensionViews = extensionViews;

/**
 * A chat's types and kinds: its checkout's, then the installed extensions'. Each name once (the
 * first wins: a project's own, then the manifest's order), so two owners can never share a fence
 * word or a type, and none of them has a name without a dot, as Sova's kinds do.
 */
export function snapshotOf(checkout: string | null): { types: CardDecl[]; drawings: DrawingDecl[] } {
  const ext = extensionViews();
  const types: CardDecl[] = [];
  for (const t of [...snapshotTypes(checkout), ...ext.types]) if (!types.some((x) => x.type === t.type)) types.push(t);
  const drawings: DrawingDecl[] = [];
  const own = checkout ? readDrawingFolders(checkout).flatMap((f) => (f.ok ? [f.decl] : [])) : [];
  for (const d of [...own, ...ext.drawings]) if (d.kind.includes(".") && !drawings.some((x) => x.kind === d.kind)) drawings.push(d);
  return { types, drawings };
}

/** A card's data checked against its type: a data card's shape is Sova's, a view's the one it declares. */
function checkDeclData(decl: CardDecl, data: unknown): { ok: true; data: unknown } | { ok: false; error: CardDataError } {
  return decl.draws === "view" ? checkViewData(decl.data, data) : checkCardData(decl.draws, data);
}

// ---- the store ----------------------------------------------------------------------------------

interface SessionRecord {
  v: 1;
  sessionId: string;
  path: string;
  /** The snapshot, taken at the first build; null: none. */
  snapshot: CardSnapshot | null;
  taken: boolean;
  takenAt: string;
  n: number;
  cards: CardInfo[];
  /** The project root the snapshot's project types belong to (trust is by it). */
  root?: string;
  /** The state Sova keeps for each view card, by card id (§chat.transcript-cards/view-api, "Keep state"). */
  states?: Record<string, unknown>;
}

export const cardsDir = () => join(stateRoot(), "session-cards");
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
/** A chat with a home keeps its record in `<home>/chat/cards/<session id>.json`. */
const recordFile = (sessionId: string) => {
  const home = homeDirOf(sessionId);
  return join(home ? join(home, "chat", "cards") : cardsDir(), `${sessionId}.json`);
};
/** Every folder that holds records: the server-wide one and each home's. */
const recordDirs = (): string[] => [cardsDir(), ...homeRecordDirs("cards")];
const records = new Map<string, { dir: string; rec: SessionRecord | null; gen: number }>();

function writeAtomic(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(tmp, file);
}

function readRecord(sessionId: string): SessionRecord | null {
  if (!SESSION_ID_RE.test(sessionId)) return null;
  const dir = cardsDir();
  const hit = records.get(sessionId);
  // Its home arrived, was forgotten or written by another process since: its record is read again.
  const gen = homeGeneration(sessionId);
  if (hit && hit.dir === dir && hit.gen === gen) return hit.rec;
  let rec: SessionRecord | null = null;
  try {
    const raw = JSON.parse(readFileSync(recordFile(sessionId), "utf8")) as Record<string, unknown>;
    if (raw?.v === 1 && raw.sessionId === sessionId) {
      const cards = (Array.isArray(raw.cards) ? raw.cards : []).map(normalizeCardInfo).filter((c): c is CardInfo => !!c);
      rec = {
        v: 1,
        sessionId,
        path: typeof raw.path === "string" ? raw.path : "",
        snapshot: normalizeCardSnapshot(raw.snapshot),
        taken: raw.taken === true,
        takenAt: typeof raw.takenAt === "string" ? raw.takenAt : "",
        n: typeof raw.n === "number" ? raw.n : cards.length,
        cards,
        ...(typeof raw.root === "string" ? { root: raw.root } : {}),
        ...(raw.states && typeof raw.states === "object" && !Array.isArray(raw.states) ? { states: raw.states as Record<string, unknown> } : {}),
      };
    }
  } catch {
    // missing or unreadable: none
  }
  records.set(sessionId, { dir, rec, gen });
  return rec;
}

function saveRecord(rec: SessionRecord): void {
  writeAtomic(recordFile(rec.sessionId), rec);
  records.set(rec.sessionId, { dir: cardsDir(), rec, gen: homeGeneration(rec.sessionId) });
  noteHomeFileWritten(rec.sessionId, "cards");
  const open = openOf(rec);
  openIndex.put(rec.sessionId, open.length ? open : undefined, homeOf(rec.sessionId));
  // This chat's cards: no other row reads them.
  sessionIdsChanged([rec.sessionId]);
}

/** Tests: forget what was read. */
export function resetCardsForTest(): void {
  records.clear();
  openIndex.reset();
  inflight.clear();
}

const freshRecord = (sessionId: string, path: string): SessionRecord => ({ v: 1, sessionId, path, snapshot: null, taken: false, takenAt: "", n: 0, cards: [] });

// ---- the snapshot (§chat.transcript-cards/files, "Fixed per chat") ------------------------------

const inflight = new Map<string, Promise<CardSnapshot | null>>();

/**
 * The card types a session may raise, recorded the first time its tools are built and read from
 * that record ever after (a reopen, a reload, a restart's reconnect, a resumed Claude Code chat); a
 * fork starts with its parent's; a session that already holds a user message and has none records none.
 */
export function cardSnapshotFor(sessionId: string, path: string, cwd?: string): Promise<CardSnapshot | null> {
  if (!SESSION_ID_RE.test(sessionId)) return Promise.resolve(null);
  const rec = readRecord(sessionId);
  if (rec?.taken) return Promise.resolve(rec.snapshot);
  let p = inflight.get(sessionId);
  if (!p) {
    p = takeSnapshot(sessionId, path, cwd).finally(() => inflight.delete(sessionId));
    inflight.set(sessionId, p);
  }
  return p;
}

async function takeSnapshot(sessionId: string, path: string, cwd?: string): Promise<CardSnapshot | null> {
  const head = await deps.head(path).catch(() => null);
  let snapshot: CardSnapshot | null = null;
  let root: string | undefined;
  let inherited = false;
  if (head?.parent) {
    const parentId = (await deps.head(head.parent).catch(() => null))?.id;
    const parent = parentId ? readRecord(parentId) : null;
    if (parent?.taken) {
      snapshot = parent.snapshot;
      root = parent.root;
      inherited = true;
    }
  }
  // A session that talked before its types were snapshotted keeps what it had: none. Reading the
  // folders now would change its tools at its next reload (a Claude Code chat restarts on that).
  if (!inherited && !head?.started) {
    const at = cwd ?? head?.cwd;
    const { types, drawings } = snapshotOf(cardsCheckoutOf(at));
    if (types.length || drawings.length) {
      snapshot = { v: 1, types, ...(drawings.length ? { drawings } : {}) };
      root = at ? ((await projectRootOf(at).catch(() => null)) ?? cardsCheckoutOf(at) ?? undefined) : undefined;
    }
  }
  const again = readRecord(sessionId);
  if (again?.taken) return again.snapshot;
  saveRecord({ ...(again ?? freshRecord(sessionId, path)), snapshot, taken: true, takenAt: deps.now().toISOString(), ...(root ? { root } : {}) });
  return snapshot;
}

/** The types this session is offered: a merge queue chat's leave out every extension's, whenever recorded (§chat.transcript-cards/queue-chats). */
export async function offeredCardSnapshot(sessionId: string, path: string, cwd?: string): Promise<CardSnapshot | null> {
  const snapshot = await cardSnapshotFor(sessionId, path, cwd);
  if (!snapshot?.types.some((t) => t.ext)) return snapshot;
  if (!isQuietProfile((await deps.summary(path).catch(() => null))?.profile)) return snapshot;
  return { ...snapshot, types: snapshot.types.filter((t) => !t.ext) };
}

/** The snapshot a session's record holds, read without taking one (undefined: none recorded yet). */
export function recordedCardSnapshot(sessionId: string): CardSnapshot | null | undefined {
  const rec = readRecord(sessionId);
  return rec?.taken ? rec.snapshot : undefined;
}

// ---- trust (§chat.transcript-cards/trust) -------------------------------------------------------

export const cardTrustFile = () => join(stateRoot(), "card-trust.json");

function readTrust(file = cardTrustFile()): Record<string, { at: string }> {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; trusted?: unknown };
    if (raw?.version !== 1 || !raw.trusted || typeof raw.trusted !== "object") return {};
    const out: Record<string, { at: string }> = {};
    for (const [k, v] of Object.entries(raw.trusted as Record<string, unknown>)) if (v && typeof v === "object") out[k] = { at: String((v as { at?: unknown }).at ?? "") };
    return out;
  } catch {
    return {};
  }
}

/** The trust key of a project's cards: its project root, so every branch and worktree of it. */
export const projectOwner = (root: string): string => `project:${root}`;

export const cardsTrusted = (owner: string, file = cardTrustFile()): boolean => !!readTrust(file)[owner];

/** Trust an owner's cards, or stop trusting them: a trust grant the page alone makes, never a catalogue command. */
export function setCardsTrusted(owner: string, on: boolean, file = cardTrustFile()): void {
  if (!/^project:\//.test(owner) && !/^(?:ext|list-top):[A-Za-z0-9._-]+$/.test(owner)) throw new CardRefusal("owner names a project's cards (project:<root>), an extension's (ext:<id>) or its drawing at the top of the session list (list-top:<id>).", 400);
  const all = readTrust(file);
  if (on) all[owner] = { at: deps.now().toISOString() };
  else delete all[owner];
  writeAtomic(file, { version: 1, trusted: all });
}

/** The trust key of an extension's cards: its id, whatever its manifest entry says later. */
export const extensionOwner = (id: string): string => `ext:${id}`;

/** The trust key of what an extension draws at the top of the session list: to run its own commands, nothing of Sova's. Never the cards' trust, nor the cards' this one. */
export const drawingOwner = (id: string): string => `list-top:${id}`;

const listedTitle = (id: string): string | undefined => (listedExtensions() ?? []).find((l) => l.valid?.entry.id === id)?.valid?.entry.title;
export const ownerName = (owner: string): string => (/^(?:ext|list-top):/.test(owner) ? (listedTitle(owner.slice(owner.indexOf(":") + 1)) ?? owner.slice(owner.indexOf(":") + 1)) : basename(owner.replace(/^project:/, "")) || owner);

/** An extension's cards' trust, as its page shows it with Stop Trusting Cards. */
export const extensionCardsTrust = (id: string): { owner: string; name: string; trusted: boolean } => {
  const owner = extensionOwner(id);
  return { owner, name: ownerName(owner), trusted: cardsTrusted(owner) };
};

/**
 * Whose a card type is, as trust is kept (§chat.transcript-cards/trust): a project's (its root, so
 * every branch and worktree) or an extension's (its id); null when it has none to ask for.
 */
function ownerOfType(rec: SessionRecord, type: string): { owner: string; name: string } | null {
  if (typeOwnerWord(type) === PROJECT_OWNER) return rec.root ? { owner: projectOwner(rec.root), name: ownerName(projectOwner(rec.root)) } : null;
  const ext = rec.snapshot?.types.find((t) => t.type === type)?.ext;
  return ext ? { owner: extensionOwner(ext.id), name: ext.title } : null;
}

/**
 * A project's card folders on its main checkout, read now, each its type or what is wrong with it,
 * and whether its cards are trusted: what its Settings tab lists. The trust key is the one its
 * chats' cards ask under, so Stop Trusting Cards there stops every branch's.
 */
export async function projectCards(projectRoot: string): Promise<ProjectCardsAnswer> {
  const checkout = cardsCheckoutOf(projectRoot) ?? projectRoot;
  const owner = projectOwner((await projectRootOf(projectRoot).catch(() => null)) ?? checkout);
  const folders = readCardFolders(checkout).map((f) => {
    const path = `${CARDS_DIR}/${f.name}`;
    return f.ok ? { name: f.name, path, ok: true as const, type: f.decl.type, title: f.decl.title } : { name: f.name, path, ok: false as const, error: f.error };
  });
  const drawings = readDrawingFolders(checkout).map((f) => {
    const path = `${DRAWINGS_DIR}/${f.name}`;
    return f.ok ? { name: f.name, path, ok: true as const, kind: f.decl.kind } : { name: f.name, path, ok: false as const, error: f.error };
  });
  return { folders, ...(drawings.length ? { drawings } : {}), trust: { owner, name: ownerName(owner), trusted: cardsTrusted(owner) } };
}

// ---- raising (§chat.transcript-cards/card-tool, /raise-command) ---------------------------------

export interface RaiseInput {
  path: string;
  /** Known to a tool call; else read from the summary. */
  sessionId?: string;
  type: unknown;
  data?: unknown;
  key?: unknown;
  by: CardRaiser;
  toolCallId?: string;
  /** Another revision of an open card's data, or marking it done (session.card.post with `card`). */
  card?: unknown;
  done?: unknown;
}

const NOTHING = "Nothing was raised:";

async function summaryOf(path: string): Promise<SessionSummary> {
  const s = await deps.summary(path);
  if (!s) throw new CardRefusal("No such session.", 404);
  return s;
}

// ---- card news (§app.events/card-news) -------------------------------------------------------------

export type CardNews = { name: "card.raised" | "card.changed" | "card.answered"; id: string; path: string; card: string; cardType: string };
const cardNewsListeners = new Set<(e: CardNews) => void>();
/** Told of each raise, revision and answer, at the act itself: never the card's data or its answer. */
export function onCardNews(fn: (e: CardNews) => void): () => void {
  cardNewsListeners.add(fn);
  return () => cardNewsListeners.delete(fn);
}
function cardNews(name: CardNews["name"], id: string, path: string, card: CardInfo): void {
  for (const fn of cardNewsListeners) {
    try {
      fn({ name, id, path, card: card.id, cardType: card.type });
    } catch (err) {
      console.warn(`[cards] card news failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Raise a card, give an open one a new revision of its data, or mark it done: every rule checked, the card recorded and returned. */
export async function raiseCard(input: RaiseInput): Promise<CardInfo> {
  const s = await summaryOf(input.path);
  const sessionId = input.sessionId ?? s.id;
  if (s.archived) throw new CardRefusal(`${NOTHING} this session is archived.`);
  if (s.workerSession || s.overseer || s.projectOverseer || s.baton) throw new CardRefusal(`${NOTHING} cards show only in ordinary chats.`);
  if (input.card !== undefined) return reviseCard(input, sessionId);
  if (typeof input.type !== "string" || !input.type) throw new CardRefusal(`${NOTHING} type names one of the session's card types.`, 400);
  const snapshot = await cardSnapshotFor(sessionId, input.path, s.cwd);
  const decl = snapshot?.types.find((t) => t.type === input.type);
  if (!decl) throw new CardRefusal(`${NOTHING} "${input.type}" is not a card type this session may raise.`, 400);
  if (input.by.kind === "extension" && decl.ext?.id !== (input.by.id ?? input.by.title)) throw new CardRefusal(`${NOTHING} ${EXTENSION_CARD_DOORS.raiseOthers}`, 403);
  if (s.checkChat) throw new CardRefusal(`${NOTHING} ${CHECK_CHAT_REFUSAL}`);
  if (decl.ext && queueChatRole(s.profile)) throw new CardRefusal(`${NOTHING} the merge queue's own chats take no extension's cards.`);
  if (input.by.kind === "agent" && !decl.when) throw new CardRefusal(`${NOTHING} "${input.type}" is raised only from outside the chat.`, 400);
  let key: string | undefined;
  if (decl.placement === "follow") {
    if (typeof input.key !== "string" || !input.key.trim()) throw new CardRefusal(`${NOTHING} "${input.type}" follows the chat, so it needs a key.`, 400);
    if ([...input.key].length > KEY_MAX) throw new CardRefusal(`${NOTHING} key is longer than ${KEY_MAX} characters.`, 400);
    key = input.key;
  } else if (input.key !== undefined) throw new CardRefusal(`${NOTHING} "${input.type}" takes no key.`, 400);
  const draws = decl.draws;
  const checked = checkDeclData(decl, input.data);
  if (!checked.ok) throw new CardRefusal(notRaisedText(checked.error), 400);
  const after = input.toolCallId ? undefined : await deps.lastEntry(input.path).catch(() => null);
  const rec = readRecord(sessionId) ?? freshRecord(sessionId, input.path);
  const at = deps.now().toISOString();
  let revision: number | undefined;
  if (key !== undefined) {
    const same = rec.cards.filter((c) => c.type === decl.type && c.key === key);
    revision = same.length + 1;
    // Each revision stands where it was raised; only the newest is the card (§chat.transcript-cards/placement).
    for (const c of same) if (c.state === "open") c.state = "superseded";
  }
  const card: CardInfo = {
    id: `cd_${++rec.n}`,
    type: decl.type,
    title: decl.title,
    draws,
    ...(draws === "view" ? { view: { toolkit: decl.toolkit ?? 0, ...(decl.height ? { height: decl.height } : {}) } } : {}),
    answerMode: decl.answer,
    placement: decl.placement,
    ...(key !== undefined ? { key, revision } : {}),
    data: checked.data,
    at,
    by: input.by,
    ...(input.toolCallId ? { toolCallId: input.toolCallId } : { after: after ?? null }),
    // One that takes no answer starts open too, so it can change in place until it is marked done (§chat.transcript-cards/updating-cards).
    state: "open",
  };
  rec.cards.push(card);
  rec.path = input.path;
  saveRecord(rec);
  cardNews("card.raised", sessionId, input.path, card);
  return card;
}

/** session.card.post with `card`: a new revision of an open card's data in place (its answer kept), or done. */
function reviseCard(input: RaiseInput, sessionId: string): CardInfo {
  if (typeof input.card !== "string" || !CARD_ID_RE.test(input.card)) throw new CardRefusal(`${NOTHING} card names a card of the session (cd_N).`, 400);
  const rec = readRecord(sessionId);
  const card = rec?.cards.find((c) => c.id === input.card);
  if (!rec || !card) throw new CardRefusal(`${NOTHING} the session has no card ${input.card}.`, 404);
  if (card.state === "superseded" || card.state === "done") throw new CardRefusal(`${NOTHING} ${card.id} is ${card.state === "done" ? "done" : "replaced by a newer revision"}.`);
  if (input.type !== undefined && input.type !== card.type) throw new CardRefusal(`${NOTHING} ${card.id} is a ${card.type} card.`, 400);
  if (input.by.kind === "extension" && ownerOfType(rec, card.type)?.owner !== extensionOwner(input.by.id ?? input.by.title)) throw new CardRefusal(`${NOTHING} ${EXTENSION_CARD_DOORS.changeOthers}`, 403);
  if (input.data !== undefined) {
    const decl = rec.snapshot?.types.find((t) => t.type === card.type);
    if (!decl && card.draws === "view") throw new CardRefusal(`${NOTHING} ${card.type} is no longer one of the session's card types.`, 409);
    const checked = decl ? checkDeclData(decl, input.data) : checkCardData(card.draws as DataCardKind, input.data);
    if (!checked.ok) throw new CardRefusal(notRaisedText(checked.error), 400);
    card.data = checked.data;
  }
  if (input.done === true) card.state = "done";
  else if (input.data === undefined) throw new CardRefusal(`${NOTHING} give data for a new revision, or done: true.`, 400);
  saveRecord(rec);
  cardNews("card.changed", sessionId, input.path, card);
  return card;
}

// ---- answering (§chat.transcript-cards/answering) -----------------------------------------------

/** A caller whose chat's title isn't known. */
export const ANOTHER_CHAT = "another chat";

/** Who answers: the user, only ever said by the route once it has seen their page, or a caller by its kind and name. */
export type CardAnswerer = "you" | Exclude<CardRaiser, { kind: "agent" }>;

/**
 * An answer's `by`. "you" is the user's alone, and extensions read it as their word, so a name someone chose (a chat's
 * title, an extension's id) never stands there by itself: it is always quoted after what it names, with
 * nothing in it that hides or turns text around.
 */
function answererText(who: CardAnswerer): string {
  if (who === "you") return who;
  if (who.kind === "script") return "a script";
  const name = cleanWebText(who.kind === "extension" ? (who.id ?? who.title) : who.title).replace(/\s+/g, " ").replace(/"/g, "'").trim();
  return who.kind === "chat" && (!name || name === ANOTHER_CHAT) ? ANOTHER_CHAT : `the ${who.kind} "${name}"`;
}

export interface AnswerInput {
  path: string;
  card: unknown;
  answer: unknown;
  by: CardAnswerer;
  /** A gathered pick recorded once its message went out. */
  via: "at-once" | "send";
  /** The extension whose key calls (never the page's): it answers only its own cards, and never a button that acts. */
  extensionKey?: string;
  /** Whose press it is (asked-by.ts askedThrough): a session its command makes is theirs. */
  env?: object;
}

/** Record an answer on an open card; a button that sends or runs does it, once its owner is trusted. */
export async function answerCard(input: AnswerInput): Promise<CardInfo> {
  const s = await summaryOf(input.path);
  if (typeof input.card !== "string" || !CARD_ID_RE.test(input.card)) throw new CardRefusal("card names a card of the session (cd_N).", 400);
  const rec = readRecord(s.id);
  const card = rec?.cards.find((c) => c.id === input.card);
  if (!rec || !card) throw new CardRefusal(`The session has no card ${input.card}.`, 404);
  if (card.answerMode === "none") throw new CardRefusal(`${card.id} takes no answer.`);
  if (card.state !== "open") throw new CardRefusal(card.answer ? `${card.id} is already answered: ${card.answer.text}.` : `${card.id} is ${card.state === "done" ? "done" : "replaced by a newer revision"}.`);
  if (input.via === "at-once" && card.answerMode !== "at-once") throw new CardRefusal(`${card.id} gathers its answer: it goes with the next message.`);
  const a = answerOf(card, input.answer);
  if (!a.ok) throw new CardRefusal(a.error, 400);
  // A button that acts runs only for a trusted owner (a command that only looks always runs).
  const button = card.draws === "buttons" && "button" in a.value && input.via === "at-once" ? (card.data as ButtonsCard).buttons[a.value.button] : undefined;
  const does = button?.does;
  if (input.extensionKey !== undefined) {
    if (ownerOfType(rec, card.type)?.owner !== extensionOwner(input.extensionKey)) throw new CardRefusal(EXTENSION_CARD_DOORS.answerOthers, 403);
    if (does && does.kind !== "answer") throw new CardRefusal(EXTENSION_CARD_DOORS.pressActing, 403);
  }
  if (does && does.kind !== "answer") {
    const acts = does.kind === "send" || findCommand(does.command)?.effect !== "looks";
    const who = ownerOfType(rec, card.type);
    if (acts && (!who || !cardsTrusted(who.owner)))
      throw new CardRefusal(`This card's ${who?.owner.startsWith("ext:") ? "extension" : "project"} isn't trusted to act for you yet: trust its cards first. Nothing was ${does.kind === "send" ? "sent" : "run"}.`, 409, who ?? undefined);
  }
  // The first answer claims the card, before anything is awaited.
  const answer: CardAnswer = { value: a.value, text: a.text, by: answererText(input.by), at: deps.now().toISOString(), via: input.via };
  card.answer = answer;
  card.state = "answered";
  saveRecord(rec);
  cardNews("card.answered", s.id, input.path, card);
  if (does && does.kind !== "answer") {
    const ownerExt = ownerExtensionOf(rec, card.type);
    const sender = senderForPress(ownerExt, card, s);
    const outcome = does.kind === "send" ? await sendAs(input.path, does.text, sender) : await runCommand(does.command, does.params ?? {}, input.path, ownerExt, sender, input.env);
    answer.outcome = outcome;
    saveRecord(rec);
  }
  return card;
}

/** The extension a card's type belongs to, or undefined for a project's: what its button or view does goes under its name. */
const ownerExtensionOf = (rec: SessionRecord, type: string): string | undefined => rec.snapshot?.types.find((t) => t.type === type)?.ext?.id;

/** Who a press's message goes out as: its extension always; a project's card only while the chat waits on its alignment
    answers, because a press never answers one or ends that wait (§chat.alignment/session-mark). Else nobody: as it was. */
function senderForPress(ownerExt: string | undefined, card: CardInfo, s: SessionSummary): PressSender | undefined {
  if (ownerExt) return { ext: ownerExt };
  return (s.align?.openQuestions ?? 0) > 0 ? { sessionId: `${CARD_SENDER_PREFIX}${card.type}`, title: dataTitle(card) ?? card.title } : undefined;
}

async function sendAs(path: string, text: string, sender?: PressSender): Promise<{ state: "done" | "failed"; text: string }> {
  const req = buildRequest(findCommand("session.send")!, { session: path, text, delivery: "followUp" });
  const res = await deps.request(req.url, { method: req.method, headers: { "content-type": "application/json", ...(sender ? cardSenderHeaders(sender) : {}) }, body: JSON.stringify(req.body) });
  if (res.ok) {
    await res.body?.cancel();
    return { state: "done", text: "Sent." };
  }
  const j = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return { state: "failed", text: typeof j?.error === "string" ? j.error : `Sending failed (${res.status}).` };
}

/** A button's command, as the web app would run it: the catalogue entry's own request, answered in the route's words. */
async function runCommand(id: string, params: Record<string, unknown>, path: string, ownerExt?: string, sender?: PressSender, env?: object): Promise<{ state: "done" | "failed"; text: string }> {
  const entry = findCommand(id);
  if (!entry) return { state: "failed", text: `${id} is no Sova command.` };
  // A session param the button left out is this card's session.
  const values = { ...params };
  if (entry.params.session && values.session === undefined) values.session = path;
  let req: ReturnType<typeof buildRequest>;
  try {
    req = buildRequest(entry, values);
  } catch (err) {
    return { state: "failed", text: err instanceof Error ? err.message : String(err) };
  }
  // A click on an extension's card never opens a door its key can't (§app.extensions/not-you).
  if (ownerExt && closedDoor(req.method, new URL(req.url, "http://sova").pathname)) return { state: "failed", text: `An extension's card can't run ${entry.label}. Nothing ran.` };
  const res = await deps.request(req.url, { method: req.method, headers: { "content-type": "application/json", "x-sova-command": id, ...cardRunHeaders(), ...(sender ? cardSenderHeaders(sender) : {}) }, ...(req.body ? { body: JSON.stringify(req.body) } : {}) }, env);
  const j = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (res.ok) return { state: "done", text: `${entry.label} done.` };
  return { state: "failed", text: typeof j?.error === "string" ? j.error : `${entry.label} failed (${res.status}).` };
}

// ---- a view's own calls (§chat.transcript-cards/view-api) --------------------------------------

/** The view card a call names, in its session: refused unless it is one. */
function viewCardOf(rec: SessionRecord | null, id: unknown): CardInfo {
  if (typeof id !== "string" || !CARD_ID_RE.test(id)) throw new CardRefusal("card names a card of the session (cd_N).", 400);
  const card = rec?.cards.find((c) => c.id === id);
  if (!rec || !card) throw new CardRefusal(`The session has no card ${id}.`, 404);
  if (card.draws !== "view") throw new CardRefusal(`${card.id} isn't a view: only a view keeps state or runs commands.`, 400);
  const ext = rec.snapshot?.types.find((t) => t.type === card.type)?.ext;
  if (ext) {
    // Its view runs no command and keeps no state while it isn't what you approved.
    const now = findExtension(ext.id);
    if (!now) throw new CardRefusal(`${ext.title} isn't on, so this card's view can't do that.`, 409);
    if (now.changed) throw new CardRefusal(`${ext.title} changed and is waiting for your approval.`, 409);
  }
  return card;
}

/** Keep a view card's state: a JSON value of at most 64 KB, its own card's only; null forgets it. */
export async function setCardState(path: string, id: unknown, value: unknown): Promise<void> {
  const s = await summaryOf(path);
  const rec = readRecord(s.id);
  const card = viewCardOf(rec, id);
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    json = undefined;
  }
  if (json === undefined) throw new CardRefusal("state must be JSON.", 400);
  if (new TextEncoder().encode(json).length > VIEW_STATE_MAX_BYTES) throw new CardRefusal(`state is larger than ${VIEW_STATE_MAX_BYTES / 1024} KB.`, 400);
  const states = { ...(rec!.states ?? {}) };
  if (value === null) delete states[card.id];
  else states[card.id] = JSON.parse(json);
  rec!.states = states;
  saveRecord(rec!);
}

/** Param types a view may leave out though required: a session param is its card's own session. */
const FILLED_IN = new Set<string>(["session"]);

const PARAM_TYPES: Record<string, (v: unknown) => boolean> = {
  string: (v) => typeof v === "string",
  path: (v) => typeof v === "string",
  session: (v) => typeof v === "string",
  number: (v) => typeof v === "number" && Number.isFinite(v),
  integer: (v) => typeof v === "number" && Number.isInteger(v),
  boolean: (v) => typeof v === "boolean",
  list: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"),
  json: () => true,
};

/** A view's params for a catalogue entry, checked as the entry declares them: the first that doesn't fit, or null. */
export function commandParamsError(entry: NonNullable<ReturnType<typeof findCommand>>, params: unknown): string | null {
  if (params !== undefined && (params === null || typeof params !== "object" || Array.isArray(params))) return "params must be an object.";
  const given = (params ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(given)) if (!(k in entry.params)) return `${entry.id} takes no param "${k}".`;
  for (const [name, p] of Object.entries(entry.params)) {
    const v = given[name];
    if (v === undefined) {
      if (p.required && !FILLED_IN.has(p.type) && p.default === undefined) return `${entry.id} needs "${name}".`;
      continue;
    }
    if (v === null && p.nullable) continue;
    if (!PARAM_TYPES[p.type]!(v)) return `${entry.id}'s "${name}" must be ${p.type === "list" ? "a list of strings" : `a ${p.type}`}.`;
    if (p.enum && !p.enum.includes(String(v))) return `${entry.id}'s "${name}" must be one of ${p.enum.join(", ")}.`;
  }
  return null;
}

/** The result of a view's command: the route's own status and body. */
export interface CardRun {
  ok: boolean;
  status: number;
  body: unknown;
}

/**
 * A view card runs one of Sova's commands (§chat.transcript-cards/view-api): its params checked as
 * the catalogue entry declares them, then EVERY command, reads included, refused (needsTrust) until
 * its owner's cards are trusted: untrusted, a view gets only the data its own card was raised with
 * (a read such as session.read would hand it the whole chat, or any other by its session param).
 * Trusted, the entry's own request is made in-process as the web app makes it, answered in the
 * route's words, and recorded with the card's type as the caller.
 */
export async function runCardCommand(path: string, id: unknown, command: unknown, params: unknown, audit?: (row: { command: string; method: string; route: string; status: number }) => void, env?: object): Promise<CardRun> {
  const s = await summaryOf(path);
  const rec = readRecord(s.id);
  const card = viewCardOf(rec, id);
  const entry = typeof command === "string" ? findCommand(command) : undefined;
  if (!entry) throw new CardRefusal(`${String(command)} is no Sova command.`, 400);
  const bad = commandParamsError(entry, params);
  if (bad) throw new CardRefusal(bad, 400);
  const who = ownerOfType(rec!, card.type);
  if (!who || !cardsTrusted(who.owner))
    throw new CardRefusal(`This card's ${who?.owner.startsWith("ext:") ? "extension" : "project"} isn't trusted to use Sova's commands for you yet: trust its cards first. ${entry.label} didn't run.`, 409, who ?? undefined);
  const values: Record<string, unknown> = { ...((params ?? {}) as Record<string, unknown>) };
  if (entry.params.session && values.session === undefined) values.session = entry.sessionKey === "id" ? s.id : path;
  let req: ReturnType<typeof buildRequest>;
  try {
    req = buildRequest(entry, values);
  } catch (err) {
    throw new CardRefusal(err instanceof Error ? err.message : String(err), 400);
  }
  const ownerExt = ownerExtensionOf(rec!, card.type);
  if (ownerExt && closedDoor(req.method, new URL(req.url, "http://sova").pathname)) throw new CardRefusal(`An extension's card can't run ${entry.label}. Nothing ran.`, 403);
  const res = await deps.request(req.url, { method: req.method, headers: { "content-type": "application/json", "x-sova-command": entry.id, ...cardRunHeaders(), ...(ownerExt ? cardSenderHeaders({ ext: ownerExt }) : (s.align?.openQuestions ?? 0) > 0 ? cardSenderHeaders({ sessionId: `${CARD_SENDER_PREFIX}${card.type}`, title: dataTitle(card) ?? card.title }) : {}) }, ...(req.body ? { body: JSON.stringify(req.body) } : {}) }, env);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text.slice(0, 64 * 1024);
  }
  audit?.({ command: entry.id, method: req.method, route: entry.route.path, status: res.status });
  return { ok: res.ok, status: res.status, body };
}

/** A session's snapshot drawing kind for a fence word (the page's drawing build asks by it). */
export async function sessionDrawingKind(path: string, kind: unknown): Promise<{ decl: DrawingDecl; checkout: string | null }> {
  const s = await summaryOf(path);
  const rec = readRecord(s.id);
  const decl = typeof kind === "string" ? rec?.snapshot?.drawings?.find((d) => d.kind === kind) : undefined;
  if (!decl) throw new CardRefusal(`${String(kind)} is not a drawing kind of this session.`, 404);
  return { decl, checkout: cardsCheckoutOf(s.cwd) };
}

/** A session's snapshot type for a card type name (the page's view build asks by it). */
export async function sessionCardType(path: string, type: unknown): Promise<{ decl: CardDecl; checkout: string | null }> {
  const s = await summaryOf(path);
  const rec = readRecord(s.id);
  const decl = typeof type === "string" ? rec?.snapshot?.types.find((t) => t.type === type) : undefined;
  if (!decl) throw new CardRefusal(`${String(type)} is not a card type of this session.`, 404);
  return { decl, checkout: cardsCheckoutOf(s.cwd) };
}

// ---- reads --------------------------------------------------------------------------------------

/** A session's cards and the types its snapshot holds (GET /api/session-cards, session.card.get). */
export async function sessionCardsAt(path: string): Promise<SessionCardsAnswer> {
  const s = await summaryOf(path);
  const rec = readRecord(s.id);
  const owner = rec?.root ? projectOwner(rec.root) : null;
  // An extension no longer on the list, or on it but not active: its cards show their error box.
  const owners = [...new Set((rec?.snapshot?.types ?? []).flatMap((t) => (t.ext ? [t.ext.id] : [])))];
  const listed = owners.length ? (listedExtensions() ?? []) : [];
  const standing = (id: string) => listed.find((l) => l.valid?.entry.id === id);
  const gone = owners.filter((id) => !standing(id));
  const off = owners.filter((id) => standing(id)?.state === "off");
  const blocked = owners.filter((id) => {
    const l = standing(id);
    return !!l && !l.active && l.state !== "off";
  });
  return {
    cards: rec?.cards ?? [],
    ...(rec?.snapshot?.drawings?.length ? { drawings: rec.snapshot.drawings.map(({ guide: _g, ...d }) => d) } : {}),
    ...(gone.length ? { gone } : {}),
    ...(off.length ? { off } : {}),
    ...(blocked.length ? { blocked } : {}),
    types: rec?.snapshot?.types ?? [],
    ...(rec?.states && Object.keys(rec.states).length ? { states: rec.states } : {}),
    ...(owner ? { trust: { owner, name: ownerName(owner), trusted: cardsTrusted(owner) } } : {}),
  };
}

/** Whether a session has any card at all (the page's poll stops when none). */
export const hasCards = (sessionId: string): boolean => (readRecord(sessionId)?.cards.length ?? 0) > 0;

// ---- the agent's note and Needs you -------------------------------------------------------------

/**
 * The hidden note at the agent's next turn (§chat.transcript-cards/answering): every answer given
 * at once since `since` (the last note's time on the branch), naming the card, the answer, who gave
 * it and any command's outcome. The same text until a newer answer, so the note hook sends it once.
 */
export function cardNoteFor(sessionId: string, since?: string | null): string | null {
  const rec = readRecord(sessionId);
  const from = since ? Date.parse(since) || 0 : 0;
  const lines: string[] = [];
  for (const c of rec?.cards ?? []) {
    const a = c.answer;
    if (!a || a.via !== "at-once" || Date.parse(a.at) <= from) continue;
    const who = a.by === "you" ? "The user" : a.by;
    const outcome = a.outcome ? ` ${a.outcome.state === "done" ? "It went through" : "It failed"}: ${a.outcome.text}` : "";
    lines.push(`Card ${c.id} (${c.type}, "${c.title}"): ${who} chose ${a.text}.${outcome}`);
  }
  return lines.length ? lines.join("\n") : null;
}

/** An open card's Needs you item: its title and when it was raised. */
export interface OpenCard {
  id: string;
  title: string;
  at: number;
  /** The extension whose card this is: while it isn't active, nothing can answer, so it isn't waiting. */
  ext?: string;
  /** Its view draws it: while its extension reads Changed, that view doesn't run, so it isn't waiting either. */
  view?: boolean;
}

/** The extension that owns a card's type, from the session's snapshot. */
const extOfCard = (rec: SessionRecord, c: CardInfo): string | undefined => rec.snapshot?.types.find((t) => t.type === c.type)?.ext?.id;

/** Every open card waiting on an answer: answerable, open, the newest revision of its key. */
function openOf(rec: SessionRecord): OpenCard[] {
  return rec.cards.filter((c) => c.state === "open" && c.answerMode !== "none").map((c) => {
    const ext = extOfCard(rec, c);
    return { id: c.id, title: dataTitle(c) ?? c.title, at: Date.parse(c.at) || 0, ...(ext ? { ext } : {}), ...(ext && c.draws === "view" ? { view: true } : {}) };
  });
}

const dataTitle = (c: CardInfo): string | undefined => {
  const t = (c.data as { title?: unknown } | null)?.title;
  return typeof t === "string" && t.trim() ? t : undefined;
};

/** The chats with open cards, from one index of every record (only a changed home's folder is read again). */
const openIndex = new OpenRecordIndex<OpenCard[]>("cards", cardsDir, (id) => {
  const rec = readRecord(id);
  const open = rec ? openOf(rec) : [];
  return rec && open.length ? open : undefined;
});

/** A session's open cards (§app.overseer/attention-digest, `card-waiting`), from one index of every record. */
export function openCardsOf(sessionId: string): OpenCard[] {
  const open = openIndex.get(sessionId) ?? [];
  // Asked only when an extension's card is open: a card with no extension reads no list.
  if (!open.some((c) => c.ext)) return open;
  const active = new Map(readExtensionsWithOffers().map((e) => [e.entry.id, e.entry]));
  return open.filter((c) => {
    if (!c.ext) return true;
    const e = active.get(c.ext);
    return !!e && !(c.view && e.changed);
  });
}

/** What is active changed, so what waits on an answer may have. */
export const cardOwnersChanged = (): void => sessionsChanged();

/**
 * Remove: its open cards close, so none stays in Needs You with nothing left to
 * answer it. Scans every record: it happens only when an extension leaves.
 */
export function closeCardsOfExtension(id: string): void {
  const names: string[] = [];
  for (const d of recordDirs()) {
    try {
      names.push(...readdirSync(d));
    } catch {
      // none there
    }
  }
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    const rec = readRecord(n.slice(0, -5));
    if (!rec) continue;
    let changed = false;
    for (const c of rec.cards) {
      if (c.state === "open" && extOfCard(rec, c) === id) {
        c.state = "done";
        changed = true;
      }
    }
    if (changed) saveRecord(rec);
  }
}

// ---- the agent's guides for own drawing kinds (§chat.transcript-cards/drawing-kinds) -----------

/**
 * The hook the vis_guide tool reads (pi-config/extensions/mode, VIS_OWN_KINDS_HOOK): a session's own
 * drawing kinds with their guides, from its snapshot alone, so the tool's words are fixed per chat.
 * Installed once per process, where chat runtimes are built.
 */
export function installVisOwnKindsHook(): void {
  const g = globalThis as Record<symbol, unknown>;
  if (typeof g[VIS_OWN_KINDS_HOOK] === "function") return;
  g[VIS_OWN_KINDS_HOOK] = (sessionId: string) => (recordedCardSnapshot(sessionId)?.drawings ?? []).map((d) => ({ kind: d.kind, guide: d.guide, line: ownKindLine(d) }));
}
