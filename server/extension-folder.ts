// What an extension's folder describes, by itself: the rules of its description file and of the mode folders it names.
// Reading a folder runs nothing. Sova reads a folder with these (extension-description.ts, which adds what only an
// installed list can tell), and so does the check an author runs (scripts/extension-check.mjs). So this module and all it
// imports use built-ins only, name each file with its ending and hold erasable syntax only: plain Node loads it.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { folderFileSteps, ModeFolderTooLarge, readModeDeclaration, sha256, snapshotOf, tooLargeText, type FolderReading, type ModeDeclaration } from "../pi-config/extensions/mode/project-discovery.ts";
import { isProjectModeId, PROJECT_MODE_ENTRY, saidName, toolsHashInput, type ProjectModeProblem, type ProjectModeSnapshot } from "../pi-config/extensions/mode/project-format.ts";
import { COMMANDS_MAX, extCommandsLeftOut } from "../shared/commands-ext.ts";
import { askMomentsOf } from "../shared/extension-asks.ts";
import { EXTENSION_CONTRACT } from "../shared/extension-contract.ts";
import { contractTooNew, parseContract, readsChats, type ExtensionAsks, type ExtensionModeAsk } from "../shared/extension-loader.ts";
import { offersOf } from "../shared/extension-offers.ts";
import { EXTENSION_DESCRIPTION, linkLeads, skippedPart, type LinkScope } from "./extension-fingerprint.ts";
import { viewOffersOf } from "./extension-views.ts";

export const contractWords = (): string => `1.${EXTENSION_CONTRACT}`;

export const EXTENSION_ID_RE = /^[A-Za-z0-9._-]+$/;
/** An id that can name a unit and a folder: never a path. */
export const validExtensionId = (id: string): boolean => EXTENSION_ID_RE.test(id) && id !== "." && id !== "..";

/** An extension's title, at most this many characters. */
export const TITLE_MAX = 80;
/** One line, no control character (U+2028/U+2029 and NEL among them), at most TITLE_MAX: it is written
    into the Overseer's prompt and into lines Sova writes around an extension's text. */
export const plainTitle = (t: string): boolean => t.length <= TITLE_MAX && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(t);

/** Most mode folders one extension names. */
export const EXTENSION_MODES_MAX = 8;

/** The mode folders an entry names, as written (relative to its folder); none for an entry with no folder. */
export const modeFoldersOf = (raw: Record<string, unknown>): string[] =>
  typeof raw.folder === "string" && Array.isArray(raw.modes) ? raw.modes.filter((m): m is string => typeof m === "string" && m !== "").slice(0, EXTENSION_MODES_MAX) : [];

/** A named folder's absolute path, when it is a folder inside the extension's once links are followed. */
export function modeFolderIn(folder: string, rel: string): string | null {
  if (isAbsolute(rel)) return null;
  try {
    const root = realpathSync(folder);
    const dir = resolve(folder, rel);
    const real = realpathSync(dir);
    return real.startsWith(root + sep) && statSync(real).isDirectory() ? dir : null;
  } catch {
    return null;
  }
}

/** One of an extension's modes as its MODE.md declares it: no other file is read. For the server's review and names. */
export function declaredMode(folder: string, rel: string): ModeDeclaration | ProjectModeProblem {
  const dir = modeFolderIn(folder, rel);
  const id = basename(resolve(folder, rel));
  return dir ? readModeDeclaration(dirname(dir), id) : { id, kind: "no-entry", path: join(folder, rel), error: `${saidName(rel)} is not a folder inside the extension's` };
}

/** The last reading of each mode folder. */
const lastRead = new Map<string, FolderReading>();
class LeadsOutside extends Error {}

/**
 * One of an extension's modes read now (`data`: the extension's data folder, never part of it), its copy naming the owner; or why it can't be used. What you approve of one is all
 * of its folder: MODE.md's own bytes too, unlike a project's, and in one with only instructions as well, so its hash is
 * never the "" that needs no approval. A link in it that leads outside the extension's folder leaves the mode out, since
 * what it leads to could change unseen; so does one into a folder of the extension's that approval skips.
 */
export function* modeSteps(ext: string, folder: string, rel: string, data: string): Generator<void, ProjectModeSnapshot | ProjectModeProblem> {
  const read = declaredMode(folder, rel);
  if ("kind" in read) return read;
  try {
    const scope: LinkScope = { top: realpathSync(folder), ...(isDir(data) ? { skip: realpathSync(data) } : {}), whole: [realpathSync(read.dir)] };
    const link = (path: string, child: string): string => {
      const leads = linkLeads(path, scope);
      if (leads === "out") throw new LeadsOutside(`${saidName(child)} is a link that leads out of what approval checks`);
      return leads === "gone" ? ":gone" : "";
    };
    const shas = yield* folderFileSteps(read.dir, { last: lastRead, link });
    const files = { ...shas, [`./${PROJECT_MODE_ENTRY}`]: read.entrySha };
    const { tools, commands, hooks } = read.parsed;
    return snapshotOf(read, sha256(toolsHashInput(tools, files, { commands, hooks })), { ext });
  } catch (error) {
    return { id: read.id, kind: "parse", path: read.dir, error: error instanceof ModeFolderTooLarge ? tooLargeText(error) : error instanceof Error ? error.message : String(error) };
  }
}

const KEYS = new Set(["version", "id", "title", "description", "icon", "needsContract", "page", "backend", "commands", "screens", "cards", "drawings", "reads", "records", "modes", "asks"]);
const BACKEND_KEYS = new Set(["run", "folder"]);

/** What only an installed list can tell of a folder. */
export interface Installed {
  /** Where another extension of this id is from, when there is one. */
  taken(id: string, folder: string): string | null;
  /** The mode ids that come before those of the extension `id`: such a mode is offered instead of its own. */
  shadowing(id: string): ReadonlySet<string>;
}

/** What a folder describes, as the list entry it becomes (no `api`: Sova assigns that). */
export interface Described {
  entry: Record<string, unknown> & { id: string; title: string; folder: string };
  leftOut: string[];
  asks: ExtensionAsks;
  needs: string;
}

const inFolder = (folder: string, rel: string): string | null => {
  if (isAbsolute(rel)) return null;
  try {
    const root = realpathSync(folder);
    const real = realpathSync(join(root, rel));
    return real === root || real.startsWith(root + sep) ? resolve(folder, rel) : null;
  } catch {
    return null;
  }
};

const isDir = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** The folder approval skips that `path` lies in, inside `folder` once links are followed, if any. */
function skippedFolderOf(folder: string, path: string): string | null {
  try {
    const root = realpathSync(folder);
    const real = realpathSync(path);
    if (!real.startsWith(root + sep)) return null;
    return skippedPart(real.slice(root.length + 1).split(sep));
  } catch {
    return null;
  }
}
const outOfSight = (what: string, where: string) => ({ ok: false as const, reason: `Its ${what} is in ${where}, which approval doesn't check, so this can't be added. Move it to another folder.` });

const nonEmpty = (v: unknown): boolean => Array.isArray(v) && v.length > 0;

/** The first contract whose descriptions may name `modes`. */
const MODES_CONTRACT: [number, number] = [1, 30];
export const MODES_NEED = "Brings a mode, so a Sova older than 1.30 can't use it.";

/** The modes an entry's folder brings, as the review states them, and what was left out and why. From each MODE.md alone:
    what only a mode's other files show (too many, a link that leads outside) the review adds in steps (extension-loader.ts). */
export function modesOf(raw: Record<string, unknown>, id: string, shadowing: Installed["shadowing"]): { modes: ExtensionModeAsk[]; leftOut: string[] } {
  const modes: ExtensionModeAsk[] = [];
  const leftOut: string[] = [];
  const said = (id: string) => (isProjectModeId(id) ? id : saidName(id));
  const folder = raw.folder;
  if (typeof folder !== "string") return { modes, leftOut };
  const taken = shadowing(id);
  for (const rel of modeFoldersOf(raw)) {
    const read = declaredMode(folder, rel);
    if ("kind" in read) {
      leftOut.push(`the mode ${said(read.id)}: ${read.error}`);
      continue;
    }
    if (modes.some((m) => m.id === read.id)) {
      leftOut.push(`the mode ${read.id}: named twice`);
      continue;
    }
    const lines = (list: readonly { name?: string; on?: string; command: readonly string[] }[] | undefined) => (list ?? []).map((x) => ({ name: x.name ?? x.on ?? "", command: [...x.command] }));
    modes.push({
      id: read.id,
      description: read.parsed.description,
      tools: lines(read.parsed.tools),
      commands: lines(read.parsed.commands),
      hooks: lines(read.parsed.hooks),
      ...(taken.has(read.id) ? { shadowed: true as const } : {}),
    });
  }
  return { modes, leftOut };
}

/** Each command left out as the review says it, by its place in the list; those past the most Sova reads as one. */
export function commandsLeftOut(commands: unknown): { at: number; said: string }[] {
  const list = Array.isArray(commands) ? commands : [];
  const nameOf = (at: number) => (typeof list[at]?.name === "string" && list[at].name.trim() ? saidName(list[at].name) : `at place ${at + 1}`);
  const more = list.length - COMMANDS_MAX;
  return [...extCommandsLeftOut(list).map(({ at, why }) => ({ at, said: `the command ${nameOf(at)}: ${why}` })), ...(more > 0 ? [{ at: COMMANDS_MAX, said: `${more} more of its commands: Sova reads the first ${COMMANDS_MAX} only` }] : [])];
}

/** What the review states: what an entry validly offers, and what was left out of it. */
export function asksOf(raw: Record<string, unknown>, id: string, title: string, shadowing: Installed["shadowing"]): { asks: ExtensionAsks; leftOut: string[] } {
  const dist = typeof raw.dist === "string" ? raw.dist : undefined;
  const { offers, dropped } = offersOf(id, raw);
  const views = viewOffersOf({ id, title, ...(dist ? { dist } : {}) }, raw);
  const commands = offers?.commands ?? [];
  const overseer = commands.filter((c) => c.overseer);
  const brings = modesOf(raw, id, shadowing);
  const asked = askMomentsOf(raw);
  const asks: ExtensionAsks = {
    ...(Array.isArray(raw.run) ? { program: raw.run as string[] } : {}),
    ...(dist ? { page: true } : {}),
    ...(raw.run !== undefined || raw.api !== undefined ? { key: true } : {}),
    ...(views.offers.cards?.length ? { cards: views.offers.cards.map((c) => c.title) } : {}),
    ...(commands.length ? { commands: commands.map((c) => c.label) } : {}),
    ...(commands.some((c) => c.menu === "composer") ? { plusMenu: true } : {}),
    ...(overseer.length ? { overseer: overseer.map((c) => c.label) } : {}),
    ...(offers?.screens?.length ? { screens: offers.screens } : {}),
    ...(views.offers.drawings?.length ? { drawings: views.offers.drawings.map((d) => d.kind) } : {}),
    ...(readsChats(raw) ? { readsChats: true } : {}),
    ...(offers?.records?.length ? { records: offers.records } : {}),
    ...(brings.modes.length ? { modes: brings.modes } : {}),
    ...(asked.moments.length ? { moments: asked.moments } : {}),
  };
  // Name each and say why: "1 of its commands" alone is what the log says for itself.
  const said = dropped.flatMap((d) => (/^\d+ of its commands$/.test(d) ? commandsLeftOut(raw.commands).map((c) => c.said) : [d]));
  return { asks, leftOut: [...said, ...views.dropped, ...brings.leftOut, ...asked.dropped] };
}

/** One folder → what it describes, or the one reason it can't be used. The first thing that fails is the one answer, in the words of the copy deck. */
export function describeFolder(folderIn: string, installed: Installed): { ok: true; described: Described } | { ok: false; reason: string } {
  const bad = (reason: string) => ({ ok: false as const, reason });
  const folder = resolve(folderIn);
  const file = join(folder, EXTENSION_DESCRIPTION);
  if (!existsSync(file)) return bad("This folder has no extension description (sova-extension.json), so it can't be added.");
  let d: Record<string, unknown>;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return bad("Its description can't be read: it isn't a JSON object.");
    d = parsed as Record<string, unknown>;
  } catch (err) {
    return bad(`Its description can't be read: ${(err as Error).message}.`);
  }
  // Read first, so a newer file says it needs a newer Sova and not that it is broken.
  const needs = parseContract(d.needsContract);
  if (!needs) return bad("Its description doesn't say which Sova it needs.");
  if (contractTooNew(needs, [1, EXTENSION_CONTRACT])) return bad(`This needs a newer Sova (${d.needsContract as string}; this one has ${contractWords()}).`);
  for (const k of Object.keys(d)) if (!KEYS.has(k)) return bad(`Its description has a key Sova doesn't know: ${k}.`);
  const usable = (field: string, why: string) => bad(`Its description can't be used: ${field} ${why}.`);
  if (d.version !== 1) return usable("version", "must be 1");
  if (typeof d.id !== "string" || !EXTENSION_ID_RE.test(d.id) || d.id === "." || d.id === "..") return usable("id", "may hold only letters, digits, dots, dashes and underscores");
  const title = typeof d.title === "string" ? d.title.trim() : "";
  if (!title || !plainTitle(title)) return usable("title", `must be one line of at most ${TITLE_MAX} characters`);
  const entry: Described["entry"] = { id: d.id, title, folder };
  if (typeof d.description === "string" && d.description.trim()) entry.description = d.description.trim();
  if (typeof d.icon === "string") entry.icon = d.icon;
  entry.needsContract = d.needsContract;
  if (d.page !== undefined) {
    const dist = typeof d.page === "string" ? inFolder(folder, d.page) : null;
    if (!dist) return usable("page", "must be a folder inside this one");
    if (!isDir(dist) || !existsSync(join(dist, "index.html"))) return usable("page", "must hold an index.html");
    const hidden = skippedFolderOf(folder, dist);
    if (hidden) return outOfSight("page", hidden);
    entry.dist = dist;
  }
  let hasBackend = false;
  if (d.backend !== undefined) {
    const b = d.backend as Record<string, unknown> | null;
    if (typeof b !== "object" || b === null || Array.isArray(b)) return usable("backend", "must be an object with run");
    for (const k of Object.keys(b)) if (!BACKEND_KEYS.has(k)) return bad(`Its description has a key Sova doesn't know: backend.${k}.`);
    if (!Array.isArray(b.run) || !b.run.length || b.run.some((w) => typeof w !== "string" || !w)) return usable("backend", "run must be the program and its arguments, as words");
    // A word naming a file approval skips; a bare argument that names a folder is only an argument.
    for (const word of b.run as string[]) {
      const path = resolve(folder, word);
      if (!existsSync(path) || !statSync(path).isFile()) continue;
      const hidden = skippedFolderOf(folder, path);
      if (hidden) return outOfSight("program", hidden);
    }
    entry.run = b.run;
    if (b.folder !== undefined) {
      const program = typeof b.folder === "string" ? inFolder(folder, b.folder) : null;
      if (!program || !isDir(program)) return usable("backend", "folder must be a folder inside this one");
      const hidden = skippedFolderOf(folder, program);
      if (hidden) return outOfSight("program", hidden);
      entry.programFolder = program;
    }
    hasBackend = true;
  }
  // `reads: ["chats"]` (§app.extensions/reads-chats): the only value it takes.
  if (d.reads !== undefined) {
    if (!readsChats(d)) return usable("reads", 'may only be ["chats"]');
    entry.reads = ["chats"];
  }
  // `modes` (§chat.mode-menu/extension-modes): folders inside this one. A broken or clashing mode leaves out only itself
  // (modesOf); a list that isn't one, or a folder approval can't see, is the whole description's fault.
  if (d.modes !== undefined) {
    if (!Array.isArray(d.modes) || d.modes.some((m) => typeof m !== "string" || !m)) return usable("modes", "must be a list of folders inside this one");
    if (d.modes.length > EXTENSION_MODES_MAX) return usable("modes", `may name at most ${EXTENSION_MODES_MAX} folders`);
    if (d.modes.length && contractTooNew(MODES_CONTRACT, needs)) return bad(MODES_NEED);
    for (const rel of d.modes as string[]) {
      const dir = modeFolderIn(folder, rel);
      if (!dir) return usable("modes", `must be folders inside this one (${saidName(rel)} isn't)`);
      const hidden = skippedFolderOf(folder, dir);
      if (hidden) return outOfSight("mode", hidden);
    }
    if (d.modes.length) entry.modes = [...d.modes];
  }
  if (d.id.toLowerCase() === "project") return bad("The name project is Sova's own, so this can't be added.");
  const taken = installed.taken(d.id, folder);
  if (taken !== null) return bad(`There's already an extension named ${d.id}, from ${taken}.`);
  if (!hasBackend && (nonEmpty(d.commands) || nonEmpty(d.screens))) return bad("It lists commands or screens but no program to answer them.");
  if (!hasBackend && nonEmpty(d.asks)) return bad("It lists asks but no program to answer them.");
  for (const k of ["commands", "screens", "cards", "drawings", "records", "asks"]) if (d[k] !== undefined) entry[k] = d[k];
  const { asks, leftOut } = asksOf(entry, d.id, title, installed.shadowing);
  return { ok: true, described: { entry, leftOut, asks, needs: d.needsContract as string } };
}
