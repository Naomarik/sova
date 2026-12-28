// The list Sova writes and what you approve: adding, approving, Turn On, Turn Off,
// Remove and Choose Folder, each on your own page only (server/extension-routes.ts), and the background pass,
// about every 3 s while anything is listed, that notices changed code, a folder gone, an entry taken off the list
// by hand, a program that stopped and one running with anything else than Sova's note of its start
// says. With nothing listed and nothing kept it stops, and only the list's own change wakes it: no folder is read, no program started.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { approvalOf, approvedIds, changeSaid, codeReadingOf, entryHash, filesChanged, forgetApproval, forgetApprovedFiles, forgetCodeReading, keepApprovedFiles, migrateTrust, OWN_FILES, recordApproval, restoreApproval, setCodeReading, versionOf, type ExtensionApproval } from "./extension-gate";
import { cantApprove, codeFoldersOf, codeHash, codeHashNow, codeRead, codeSig, codeSigNow, programFoldersOf, sizesAndTimes, type CodeFiles } from "./extension-fingerprint";
import { SOVA_ASKS } from "../shared/extension-asks";
import { readsChats, type ExtensionInspect, type ExtensionReloadResult, type ExtensionReview, type ExtensionRowDev } from "../shared/extension-loader";
import { asksOf, readDescription } from "./extension-description";
import { extensionKeys, realClock, SYNC_MS, wakeExtensionKeys } from "./extension-keys";
import { clearHealthOf, contractWords, extensionHealth, extensionsFile, listedExtension, listedExtensions, replacingProgram, tellPeersOfExtensions, validExtensionId, type ListedExtension } from "./extensions";
import { chatsDirForExtensions, removeExtensionFolders } from "./extension-chats";
import { extensionDataDir, forgetRanCode, forgetStartNotesForTest, freePort, keepRanCode, noteUntouched, ProgramNotFound, programRunLog, programStatus, programUnits, ranCodeOf, runsAsStarted, startNoteOf, startProgram, startStamp, stopProgram, type ProgramSpec } from "./extension-program";
import { releaseViewWaiters } from "./card-views";
import { cardOwnersChanged, closeCardsOfExtension, drawingOwner, setCardsTrusted } from "./transcript-cards";
import { forgetLinkTrust } from "./extension-link-trust";
import { editAsks, editsAskedChanged } from "./edit-ask-live";
import { forgetReadyAnswers, readyAskersChanged, readyProgramStarted } from "./ready-ask-live";
import { forgetEditsSwitch } from "./extension-edits";
import { LoaderRefusal } from "./extension-loader-refusal";
import { extensionApprovalRoot, modeFoldersOf, readExtensionModeInSteps } from "./modes/extension-modes";
import { approvalsOf } from "./project-mode-approvals";
import { forgetModeApprovals, modeVersions, moveModeApprovals } from "./extension-mode-approvals";
import { bumpDevRev, devExtensions, devModeOffered, devModeOn, devPagesOf, devRecordFor, devRecordOf, devStoreRefusal, forgetDevMode, noteDevChange, noteDevRefusal, noteListedFolders, recordDevMode, setDevLine } from "./extension-dev";

export { LoaderRefusal };

const named = (): boolean => !!process.env.SOVA_EXTENSIONS_FILE;
const CHANGED = "This extension changed since you looked. Check what it asks for, then approve it again.";
/** CHANGED, naming what changed when that is known, and where a file it writes itself belongs. */
const changedWords = (what: string | null): string =>
  what === null ? CHANGED : `This extension changed since you looked. What changed: ${what}. Check what it asks for, then approve it again. ${OWN_FILES}`;
const skipDir = (raw: Record<string, unknown>) => (typeof raw.id === "string" && validExtensionId(raw.id) ? extensionDataDir(raw.id) : undefined);

// ---- the list ------------------------------------------------------------------------------------

/** Inside a git checkout: the file is someone's source, and a save would dirty it. */
function inCheckout(path: string): boolean {
  for (let dir = dirname(path), up = dirname(dir); ; dir = up, up = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return true;
    if (up === dir) return false;
  }
}

/** Read, change and write the list whole, keeping other entries and every key Sova doesn't know. */
function changeList(change: (entries: unknown[]) => void): void {
  const file = extensionsFile();
  let doc: Record<string, unknown> = { version: 1, extensions: [] };
  let text: string | null = null;
  let path = file;
  try {
    if (lstatSync(file).isSymbolicLink()) {
      path = realpathSync(file);
      if (inCheckout(path)) throw new LoaderRefusal("Sova can't change the list: it's a link into a git checkout. Edit it there. Nothing was changed.", 409, "list");
    }
    text = readFileSync(path, "utf8");
  } catch (err) {
    if (err instanceof LoaderRefusal) throw err;
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw new LoaderRefusal("Sova can't change the list: it can't be read whole. Nothing was changed.", 409, "list");
  }
  if (text !== null) {
    try {
      doc = JSON.parse(text) as Record<string, unknown>;
    } catch {
      doc = null as unknown as Record<string, unknown>;
    }
    if (!doc || doc.version !== 1 || !Array.isArray(doc.extensions)) throw new LoaderRefusal("Sova can't change the list: it can't be read whole. Nothing was changed.", 409, "list");
  }
  change(doc.extensions as unknown[]);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`);
  renameSync(tmp, path);
}

const isEntry = (r: unknown, id: string): r is Record<string, unknown> => typeof r === "object" && r !== null && (r as { id?: unknown }).id === id;

function putEntry(entry: Record<string, unknown>): void {
  changeList((list) => {
    const i = list.findIndex((r) => isEntry(r, entry.id as string));
    if (i >= 0) list[i] = entry;
    else list.push(entry);
  });
}

function setOff(id: string, off: boolean): void {
  changeList((list) => {
    const e = list.find((r) => isEntry(r, id));
    if (!e) throw new LoaderRefusal("No such extension.", 404);
    const rec = e as Record<string, unknown>;
    if (off) rec.off = true;
    else delete rec.off;
  });
}

/** Whatever changed what is active: the keys follow at once, and peers hear. */
function activeMoved(): void {
  releaseViewWaiters();
  wakeExtensionKeys();
  tellPeersOfExtensions();
  cardOwnersChanged();
  editsAskedChanged();
  readyAskersChanged();
  noteLastActive();
  wakePass();
}

// ---- what you approve ----------------------------------------------------------------------------

const hasRun = (raw: Record<string, unknown>): boolean => Array.isArray(raw.run) && raw.run.length > 0;

/** The record approved for `described`, over the one on the list: its keys replaced, others kept, its port kept. */
function mergedEntry(described: Record<string, unknown>, was: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(was ?? {}) };
  for (const k of ["description", "icon", "dist", "run", "programFolder", "commands", "screens", "cards", "drawings", "reads", "records", "modes", "asks", "needsContract"]) delete out[k];
  Object.assign(out, described);
  if (!hasRun(described)) {
    // A program it no longer names: the port goes too. A hand-written `api` with no `run` stays what it was.
    if (was && hasRun(was)) delete out.api;
  }
  return out;
}

type ModeVersions = Awaited<ReturnType<typeof modeVersions>>;

/**
 * Everything one approval writes, or nothing: when one of the writes fails, those before it are put back, exactly as they
 * were. Another process reads each file by itself, so the order counts. The modes' approvals come first: a chat never sees
 * the new code approved and its mode not (§chat.mode-menu/extension-mode-updates). The list comes last: an entry is never
 * live under an older approval. Putting back goes the other way round. So wherever Sova dies in it, what is approved is
 * what was, or the very versions this approval is of.
 */
function writeApproval(raw: Record<string, unknown>, v: Pick<ExtensionApproval, "version" | "entry" | "code" | "sig">, modes: ModeVersions, { carries = carriesModes(raw.id as string), moved = true, listed = true } = {}): void {
  const id = raw.id as string;
  const was = approvalOf(id);
  const putModesBack = moveModeApprovals(id, modes, carries);
  try {
    if (moved) recordApproval(id, { version: v.version, entry: v.entry, code: v.code, sig: v.sig });
    if (listed) putEntry(raw);
  } catch (err) {
    try {
      if (moved && was) restoreApproval(id, was);
      else if (moved) forgetApproval(id);
    } finally {
      putModesBack();
    }
    throw err;
  }
}

/** Your own approval of an entry. */
function approveEntry(raw: Record<string, unknown>, v: Awaited<ReturnType<typeof versionOfRaw>>, modes: ModeVersions, carries?: boolean): void {
  const id = raw.id as string;
  writeApproval(raw, v, modes, { carries });
  keepApprovedFiles(id, v.version, v.files);
  setCodeReading(id, { sig: v.sig, code: v.code });
}

/** What Review shows of an entry on the list, or of a folder: its record as it would be approved, and that version. */
export async function versionOfRaw(raw: Record<string, unknown>): Promise<{ version: string; entry: string; code: string; sig: string; files: CodeFiles }> {
  const folders = codeFoldersOf(raw, skipDir(raw));
  const sig = await codeSig(folders);
  const { code, files } = await codeRead(folders);
  const entry = entryHash(raw);
  return { version: versionOf(entry, code), entry, code, sig, files };
}

/** The files each extension's last Review read, so a refused approval can name what changed since. */
const reviewed = new Map<string, { version: string; files: CodeFiles }>();

/** What changed in an extension's code since you approved it, for its row: read once for each state the pass sees. */
const changes = new Map<string, { key: string; what: Promise<ReturnType<typeof changeSaid>> }>();
export function changedSinceApproved(l: ListedExtension): Promise<ReturnType<typeof changeSaid>> {
  const id = l.valid!.entry.id;
  const key = `${approvalOf(id)?.version}\0${codeReadingOf(id)?.sig}`;
  const had = changes.get(id);
  if (had?.key === key) return had.what;
  const what = codeRead(codeFoldersOf(l.raw, skipDir(l.raw))).then((now) => changeSaid(id, now));
  changes.set(id, { key, what });
  return what;
}

/** The version an approval is about to record: refused when it isn't the one Review showed, or can't be approved at all. */
async function versionToApprove(raw: Record<string, unknown>, shown: unknown): ReturnType<typeof versionOfRaw> {
  const v = await versionOfRaw(raw);
  const cant = cantApprove(v.code);
  if (cant) throw new LoaderRefusal(cant, 409, "invalid");
  if (shown === v.version) return v;
  const looked = reviewed.get(raw.id as string);
  throw new LoaderRefusal(changedWords(looked?.version === shown ? filesChanged(looked!.files, v.files) : null), 409, "changed");
}

/** Review's reading of an entry on the list: a folder's re-read description, or the hand-written record as it stands. */
export function candidateOf(l: ListedExtension): { ok: true; raw: Record<string, unknown>; leftOut?: string[] } | { ok: false; reason: string } {
  if (typeof l.raw.folder !== "string") return { ok: true, raw: l.raw };
  const d = readDescription(l.raw.folder, l.valid?.entry.id);
  if (!d.ok) return d;
  if (d.described.entry.id !== l.valid?.entry.id) return { ok: false, reason: `This folder now describes ${d.described.entry.id}, not ${l.valid?.entry.id}.` };
  return { ok: true, raw: mergedEntry(d.described.entry, l.raw), leftOut: d.described.leftOut };
}

/** What the entry's program is, whole: its files and what a start is told besides Sova's own address and folders. */
const ranReading = new Map<string, { key: string; code: string }>();
async function programCodeOf(raw: Record<string, unknown>): Promise<string> {
  const id = raw.id as string;
  const folders = programFoldersOf(raw, skipDir(raw));
  const told = JSON.stringify([raw.run, raw.folder, raw.programFolder ?? null, readsChats(raw)]);
  const key = `${told}\n${await codeSig(folders)}`;
  const was = ranReading.get(id);
  if (was?.key === key) return was.code;
  const code = createHash("sha256").update(`${told}\n${await codeHash(folders)}`).digest("hex").slice(0, 32);
  ranReading.set(id, { key, code });
  return code;
}

/** One thing at a time per program: a start racing the pass's own start would lose its port. */
const programQueue = new Map<string, Promise<unknown>>();
function oneAtATime<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (programQueue.get(id) ?? Promise.resolve()).then(fn, fn);
  const settled = run.catch(() => {});
  programQueue.set(id, settled);
  void settled.then(() => {
    if (programQueue.get(id) === settled) programQueue.delete(id);
  });
  return run;
}
const stopOne = (id: string): Promise<void> => oneAtATime(id, () => stopProgram(id));

/** Your Stops and Turn Offs, counted: one that comes while your start is still reading the files is the later word. */
const stops = new Map<string, number>();
const stopsOf = (id: string): number => stops.get(id) ?? 0;
const noteStop = (id: string): void => void stops.set(id, stopsOf(id) + 1);

/** How long a started program is asked ten times a second whether it answers; after that, once a second. */
const START_SOON_MS = 5_000;

/** The answer the row calls Running: it has read its files. One that says it isn't ready may still read them. */
const answered = (api: string): Promise<boolean> =>
  fetch(`${api}/api/health`, { headers: { ...SOVA_ASKS }, signal: AbortSignal.timeout(1500) }).then(
    (r) => (void r.body?.cancel(), r.ok),
    () => false,
  );

/** Every covered file's size and times, its change time too: no edit puts that back, a rename into place neither. */
const timesOf = (raw: Record<string, unknown>): Promise<string> => codeSig({ ...codeFoldersOf(raw, skipDir(raw)), brings: true });

/**
 * A program reads its files some time after its process starts, which no check before the start covers. So once it first
 * answers, however late, they are looked at one time: untouched since before the start, it runs the code it was started
 * as, and the note of its start says so. Without that a Changed row says it may run the changed code (changedLine). It
 * ends when the program is down or was started again. For the row's words only: nothing waits for this, and it stops and
 * starts nothing.
 */
async function settleStart(raw: Record<string, unknown>): Promise<void> {
  const id = raw.id as string;
  const note = startNoteOf(id);
  if (named() || !note || note.untouched) return;
  for (const soon = Date.now() + START_SOON_MS; !(await answered(raw.api as string)); ) {
    const late = Date.now() > soon;
    await new Promise((done) => setTimeout(done, late ? 1000 : 100));
    if (startNoteOf(id) !== note || (late && !isUp(await programStatus(id)))) return;
  }
  // A note an older Sova made has no times: the code still being what you approved is what there is to go by.
  const same = note.files !== undefined ? note.files === (await timesOf(raw)) : !devModeOn(id) && approvalOf(id)?.code === (await versionOfRaw(raw)).code;
  if (same) noteUntouched(id, note);
}
const settleLater = (raw: Record<string, unknown>): void => void settleStart(raw).catch((err: unknown) => console.warn(`[extensions] ${raw.id}: its files weren't looked at after its start: ${(err as Error).message}`));

/** Programs a start left down because a file changed while the old one stopped, and the code it found then. */
const changedInStop = new Map<string, string>();
/** Said of that code only: edited since, it is an ordinary change. */
export const changedAsItStopped = (id: string): boolean => changedInStop.has(id) && changedInStop.get(id) === codeReadingOf(id)?.code;

/** Whether it started one. `you`: your own click, as it stood then (stopsOf); absent, not yours. `only`: start this program code and no other (the pass, in Development mode). */
async function startNow(raw: Record<string, unknown>, restart: boolean, you?: number, only?: string): Promise<boolean> {
  const id = raw.id as string;
  const replaces = restart && isUp(await programStatus(id));
  if (restart) await stopProgram(id);
  changedInStop.delete(id);
  if (you !== undefined) {
    if (you !== stopsOf(id)) return false;
    stopped.delete(id);
    recentStarts.delete(id);
  }
  // Both read before the start, so a save during it is never taken for the code that runs; the times first, so they cover the reading too.
  const files = named() ? undefined : await timesOf(raw);
  const code = await programCodeOf(raw);
  if (only !== undefined && code !== only) return false;
  noteStart(id);
  const was = tried.get(id);
  tried.set(id, { code, again: (was?.code ?? ranCodeOf(id)?.code) === code });
  const spec = specOf(raw);
  // Outside Development mode only what you approved starts, read here whoever read it before: the old program's stop can take seconds.
  const approved = async (): Promise<boolean> => {
    if (named() || devModeOn(id)) return true;
    const now = await versionOfRaw(raw);
    const a = approvalOf(id);
    if (a?.code === now.code && a.entry === now.entry) return true;
    setCodeReading(id, { sig: now.sig, code: now.code });
    if (replaces) changedInStop.set(id, now.code);
    return false;
  };
  try {
    const started = await startProgram(spec, approved, files);
    if (started) keepRanCode(id, { code, ...(spec.chatsDir ? { readsChats: true as const } : {}) });
    // One left running as it was, or not what you approved: this code hasn't been tried.
    else if (was) tried.set(id, was);
    else tried.delete(id);
    notFound.delete(id);
    // What it covers may have changed with it.
    editAsks().stale(id, undefined, true);
    if (started) {
      readyProgramStarted(id);
      settleLater(raw);
    }
    return started;
  } catch (err) {
    if (!(err instanceof ProgramNotFound)) throw err;
    notFound.set(id, { message: err.message, stamp: stampOrNull(spec) });
    return false;
  }
}

/** What a start of this entry's program is handed now: the same form for a start and for the watch's comparison. */
function specOf(raw: Record<string, unknown>): ProgramSpec {
  const chatsDir = readsChats(raw) ? chatsDirForExtensions() : null;
  return { id: raw.id as string, run: raw.run as string[], folder: raw.folder as string, api: raw.api as string, ...(chatsDir ? { chatsDir } : {}) };
}

/**
 * Before a new build of a view is handed over: the code folders read afresh, because a save reaches a page
 * within a second and the pass may not have come yet. Without holding up other requests.
 */
export async function codeStillApproved(id: string): Promise<boolean> {
  if (named()) return true;
  const l = listedExtension(id);
  const a = approvalOf(id);
  if (!l || !a) return false;
  if (devModeOn(id)) {
    await acceptEdits(id).catch((err: unknown) => console.warn(`[extensions] ${id}: its edit wasn't accepted: ${(err as Error).message}`));
    return listedExtension(id)?.state === "on";
  }
  const folders = codeFoldersOf(l.raw, skipDir(l.raw));
  const sig = await codeSig(folders);
  const was = codeReadingOf(id);
  const code = a.sig === sig ? a.code : was?.sig === sig && was.code ? was.code : await codeHash(folders);
  setCodeReading(id, { sig, code });
  return code === a.code;
}

/** Whether approving this extension carries its modes' approvals: only while you have it approved (a named list counts).
    Without that, one still kept is from before a Remove, written back by a chat that was saving another meanwhile. */
const carriesModes = (id: string): boolean => named() || approvalOf(id) !== undefined;

/** An address for a program that has none: its own port, once. Whichever way an entry is approved. */
async function givePort(raw: Record<string, unknown>): Promise<void> {
  if (hasRun(raw) && typeof raw.api !== "string") raw.api = `http://127.0.0.1:${await freePort()}`;
}

/** A unit still running: an approved version with no program leaves nothing behind it. */
async function stopIfRunning(id: string): Promise<void> {
  const st = await programStatus(id);
  if (st.state === "active" || st.state === "activating") await stopOne(id);
}

/** What an approval does to the program: the version with one starts, unless it's off; one with none stops the old one. */
function settleProgram(raw: Record<string, unknown>): Promise<void> {
  if (!hasRun(raw)) return stopIfRunning(raw.id as string);
  if (raw.off === true) return Promise.resolve();
  return startIfProgram(raw, true).finally(replacingProgram(raw.id as string));
}

/** Your own start, restart or approval: it clears a stop and the count of recent starts. */
function startIfProgram(raw: Record<string, unknown>, restart: boolean, asked = stopsOf(raw.id as string)): Promise<void> {
  if (!hasRun(raw) || typeof raw.api !== "string") return Promise.resolve();
  return oneAtATime(raw.id as string, async () => void (await startNow(raw, restart, asked)));
}

/** Review, of a folder: the one reason it can't be used, or all it states, at the version Install must carry back. */
export async function reviewFolder(folder: string, self?: string): Promise<ExtensionInspect> {
  const d = readDescription(folder, self);
  if (!d.ok) return d;
  if (self !== undefined && d.described.entry.id !== self) return { ok: false, reason: `This folder describes ${d.described.entry.id}, not ${self}.` };
  const raw = mergedEntry(d.described.entry, listedExtension(d.described.entry.id)?.raw);
  delete raw.off;
  return reviewOf(raw, d.described.needs, d.described.leftOut);
}

/** Review, of an entry on the list (Waiting for You, Changed). */
export async function reviewEntry(id: string): Promise<ExtensionInspect> {
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  const c = candidateOf(l);
  if (!c.ok) return c;
  const needs = typeof c.raw.needsContract === "string" ? c.raw.needsContract : undefined;
  return reviewOf(c.raw, needs, c.leftOut);
}

async function reviewOf(raw: Record<string, unknown>, needs: string | undefined, leftOutIn: string[] | undefined): Promise<ExtensionInspect> {
  const id = raw.id as string;
  const title = typeof raw.title === "string" && raw.title ? raw.title : id;
  const { version, code, files } = await versionOfRaw(raw);
  const cant = cantApprove(code);
  if (cant) return { ok: false, reason: cant };
  reviewed.set(id, { version, files });
  const stated = asksOf(raw, id, title);
  const leftOut = [...(leftOutIn ?? stated.leftOut)];
  // What only a whole reading of a mode's folder shows, in steps: too large, a link that leads outside.
  if (stated.asks.modes) {
    const broken = new Set<string>();
    for (const rel of modeFoldersOf(raw)) {
      const read = await readExtensionModeInSteps(id, raw.folder as string, rel);
      if (!("kind" in read) || broken.has(read.id) || !stated.asks.modes.some((m) => m.id === read.id)) continue;
      broken.add(read.id);
      leftOut.push(`the mode ${read.id}: ${read.error}`);
    }
    // Approving an update carries the modes you approved; adding one, or approving one for the first time, approves none.
    const had = (mode: string) => !!listedExtension(id) && carriesModes(id) && approvalsOf(extensionApprovalRoot(id), mode).length > 0;
    const modes = stated.asks.modes.filter((m) => !broken.has(m.id)).map((m) => (had(m.id) ? { ...m, approved: true as const } : m));
    if (modes.length) stated.asks.modes = modes;
    else delete stated.asks.modes;
  }
  const review: ExtensionReview = {
    id,
    title,
    ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    ...(typeof raw.folder === "string" ? { folder: raw.folder } : {}),
    version,
    asks: stated.asks,
    ...(needs ? { needs } : {}),
    has: contractWords(),
    leftOut,
    ...(hasRun(raw) ? { noServiceManager: true } : {}),
  };
  return { ok: true, review };
}

/** Install and Turn On: from the folder Review read, at the version Review showed. Nothing runs before this. */
export async function installFolder(folder: string, version: unknown, dev = false): Promise<string> {
  if (dev) needDevOffered();
  const d = readDescription(folder);
  if (!d.ok) throw new LoaderRefusal(d.reason, 400, "invalid");
  const was = listedExtension(d.described.entry.id);
  const raw = mergedEntry(d.described.entry, was?.raw);
  delete raw.off;
  const modes = await modeVersions(raw.id as string, raw);
  const v = await versionToApprove(raw, version);
  await givePort(raw);
  if (!was) editAsks().forget(raw.id as string);
  // Still on the list: an update by its folder. Not on it: nothing was approved before (Remove forgot it).
  approveEntry(raw, v, modes, was ? undefined : false);
  settleDevMode(raw, dev);
  const started = settleProgram(raw);
  activeMoved();
  await started;
  return raw.id as string;
}

/** Approve one on the list, at the version Review showed: the description re-read into the entry. */
export async function approveExtension(id: string, version: unknown, dev = false): Promise<void> {
  if (dev) needDevOffered();
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  const c = candidateOf(l);
  if (!c.ok) throw new LoaderRefusal(c.reason, 409, "invalid");
  // Read before the version it is checked against: a file changed in between makes the versions differ, or a hash nothing has.
  const modes = await modeVersions(id, c.raw);
  const v = await versionToApprove(c.raw, version);
  const raw = { ...c.raw };
  await givePort(raw);
  approveEntry(raw, v, modes);
  // A trust to link computers without asking was for the version approved before: approving again turns it off.
  forgetLinkTrust(id);
  settleDevMode(raw, dev);
  const started = settleProgram(raw);
  activeMoved();
  await started;
}

/** Choose Folder: the same id from another folder, after the same review. Development mode was for the folder before, so it ends. */
export async function chooseFolder(id: string, folder: string, version: unknown): Promise<void> {
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  const d = readDescription(folder, id);
  if (!d.ok) throw new LoaderRefusal(d.reason, 400, "invalid");
  if (d.described.entry.id !== id) throw new LoaderRefusal(`This folder describes ${d.described.entry.id}, not ${id}.`, 400, "invalid");
  const raw = mergedEntry(d.described.entry, l.raw);
  const modes = await modeVersions(id, raw);
  const v = await versionToApprove(raw, version);
  await givePort(raw);
  approveEntry(raw, v, modes);
  // A trust to link computers without asking was for the version approved before: approving again turns it off.
  forgetLinkTrust(id);
  forgetDevMode(id);
  const started = settleProgram(raw);
  activeMoved();
  await started;
}

export async function turnOn(id: string): Promise<void> {
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  const asked = stopsOf(id);
  setOff(id, false);
  if (devModeOn(id)) {
    // On first, then the files as they are: a Turn Off that comes while they are read is the later word.
    activeMoved();
    await acceptEdits(id, true).catch((err: unknown) => console.warn(`[extensions] ${id}: its edit wasn't accepted: ${(err as Error).message}`));
  }
  const now = listedExtension(id);
  const started = now?.state === "on" ? startIfProgram(now.raw, false, asked) : Promise.resolve();
  activeMoved();
  await started;
}

export async function turnOff(id: string): Promise<void> {
  if (!listedExtension(id)) throw new LoaderRefusal("No such extension.", 404);
  setOff(id, true);
  noteStop(id);
  activeMoved();
  stopped.delete(id);
  await stopOne(id);
}

/** Start, Restart Program, Reload Extension (Development mode only), or stop it: only while it is what you approved. */
export async function programAction(id: string, action: unknown): Promise<void> {
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  if (action === "stop") {
    stopped.add(id);
    noteStop(id);
    await stopOne(id);
    return;
  }
  if (action !== "start" && action !== "restart" && action !== "reload") throw new LoaderRefusal("Expected action: start, restart, reload or stop.", 400, "invalid");
  const asked = stopsOf(id);
  if (devModeOn(id) && action !== "start") {
    if (l.state !== "on") throw new LoaderRefusal("This extension isn't on, so its program won't start.", 409, "invalid");
    const r = await reload(id, { restart: true, by: action, asked });
    const why = r.unusable ?? r.error;
    if (why && action === "reload") throw new LoaderRefusal(why, 409, "invalid");
    return;
  }
  if (action === "reload") throw new LoaderRefusal("Development mode is off for this extension. Nothing was reloaded.", 409, "invalid");
  if (l.state !== "on") throw new LoaderRefusal("This extension isn't on, so its program won't start.", 409, "invalid");
  if (!hasRun(l.raw)) throw new LoaderRefusal("You run this program yourself, so Sova doesn't start or stop it.", 409, "invalid");
  // Only a start checks the version: code changed a moment ago never runs unseen.
  if (devModeOn(id)) {
    // Your own start runs the files as they are.
    await acceptEdits(id, true);
    const now = listedExtension(id);
    if (now?.state === "on") await startIfProgram(now.raw, false, asked);
    return;
  }
  if (!named()) {
    const v = await versionOfRaw(l.raw);
    if (approvalOf(id)?.code !== v.code) {
      setCodeReading(id, { sig: v.sig, code: v.code });
      throw new LoaderRefusal(CHANGED, 409, "changed");
    }
  }
  await startIfProgram(l.raw, action === "restart", asked);
}

/** What Remove and an entry leaving the list by hand both do. */
async function forget(id: string, deleteData = false): Promise<void> {
  // A name no valid entry can have, from a hand-edited file, reaches no unit, cards or data folder: only its approval goes.
  const real = validExtensionId(id);
  if (real) await stopOne(id);
  forgetApproval(id);
  forgetApprovedFiles(id);
  reviewed.delete(id);
  changes.delete(id);
  try {
    forgetModeApprovals(id);
  } catch (err) {
    console.warn(`[extensions] ${id}: its modes' approvals weren't forgotten: ${(err as Error).message}`);
  }
  forgetLinkTrust(id);
  forgetEditsSwitch(id);
  editAsks().forget(id);
  editsAskedChanged();
  forgetReadyAnswers(id);
  readyAskersChanged();
  forgetDevMode(id);
  forgetDevNotes(id);
  forgetCodeReading(id);
  clearHealthOf(id);
  stopped.delete(id);
  notFound.delete(id);
  recentStarts.delete(id);
  tried.delete(id);
  changedInStop.delete(id);
  absent.delete(id);
  if (!real) return;
  forgetRanCode(id);
  setCardsTrusted(`ext:${id}`, false);
  setCardsTrusted(drawingOwner(id), false);
  closeCardsOfExtension(id);
  if (deleteData) {
    rmSync(extensionDataDir(id), { recursive: true, force: true });
    removeExtensionFolders(id);
  }
}

/** Remove. `key`: an id, or `~<place>` for a dropped entry with none. The folder is never touched. */
export async function removeExtension(key: string, deleteData: boolean): Promise<void> {
  if (key.startsWith("~")) {
    const at = Number(key.slice(1));
    changeList((list) => {
      if (!Number.isInteger(at) || at < 0 || at >= list.length) throw new LoaderRefusal("No such extension.", 404);
      list.splice(at, 1);
    });
    return;
  }
  const list = listedExtensions();
  if (list === null) throw new LoaderRefusal("Sova can't change the list: it can't be read whole. Nothing was changed.", 409, "list");
  const id = key;
  if (!list.some((l) => l.valid?.entry.id === id || l.raw.id === id)) throw new LoaderRefusal("No such extension.", 404);
  changeList((entries) => {
    for (let i = entries.length - 1; i >= 0; i--) if (isEntry(entries[i], id)) entries.splice(i, 1);
  });
  activeMoved();
  await forget(id, deleteData);
}

// ---- the program's watch -------------------------------------------------------------------------

/** Stopped with Stop: not started again until Start or the next server start. */
const stopped = new Set<string>();
/** What a start couldn't find, for the row, and the start it was for: an entry changed since is tried again. */
const notFound = new Map<string, { message: string; stamp: string | null }>();
const stampOrNull = (spec: ProgramSpec): string | null => {
  try {
    return startStamp(spec);
  } catch {
    return null;
  }
};
/** Not found for the entry as it stands now. */
const stillNotFound = (id: string, raw: Record<string, unknown>): boolean => {
  const was = notFound.get(id);
  if (!was) return false;
  if (was.stamp !== null && was.stamp === stampOrNull(specOf(raw))) return true;
  notFound.delete(id);
  return false;
};
const startedAt = new Map<string, number>();
const recentStarts = new Map<string, number[]>();
const START_BURST = 5;
const START_WINDOW_MS = 60_000;
/** The program code of its last start, or try at one: the AI's reload of any other isn't held to the limit. `again`: the
    one before it was of the same code, so what that run wrote still holds. */
const tried = new Map<string, { code: string; again: boolean }>();
const noteStart = (id: string) => {
  const now = Date.now();
  startedAt.set(id, now);
  recentStarts.set(id, [...(recentStarts.get(id) ?? []).filter((t) => now - t < START_WINDOW_MS), now]);
};
export const programStartedAt = (id: string): number | undefined => startedAt.get(id);
export const programNotFound = (id: string): string | undefined => notFound.get(id)?.message;

/** Programs that read chats, stopped for a Chats folder move (§app.chat-homes/chats-folder): none starts until released. */
const heldForMove = new Set<string>();

/**
 * A Chats folder move: every program that reads chats (it was handed the homes folder as SOVA_CHATS_DIR) stops and
 * stays stopped until releaseChatReaders. Resolves to their ids.
 */
export async function holdChatReaders(): Promise<string[]> {
  const ids: string[] = [];
  for (const l of listedExtensions() ?? []) {
    if (!l.valid || !hasRun(l.raw)) continue;
    const id = l.valid.entry.id;
    // In Development mode one may still run as it was started, its entry since edited to read none.
    if (!readsChats(l.raw) && !(devModeOn(id) && ranCodeOf(id)?.readsChats)) continue;
    heldForMove.add(id);
    ids.push(id);
    await stopIfRunning(id).catch((err: unknown) => console.warn(`[extensions] ${id}: stop for the chats folder move failed: ${(err as Error).message}`));
  }
  return ids;
}

/** After the move (or its cancel): the held programs start again, each handed the homes folder in force now. */
export async function releaseChatReaders(): Promise<void> {
  const ids = [...heldForMove];
  heldForMove.clear();
  for (const id of ids) await watchProgram(id);
}

/** A running unit as Sova started it; an entry it can't even compare (a hand-written address) is treated as not. */
const asStarted = (raw: Record<string, unknown>, st: Awaited<ReturnType<typeof programStatus>>): boolean => {
  try {
    return runsAsStarted(specOf(raw), st);
  } catch {
    return false;
  }
};

/**
 * One program that should run, while what it runs is what you approved: started when it isn't running, and started
 * again when it runs with anything else than Sova's note of its start says (another folder, command, address or
 * folders handed to it; or no note, once). Read again in its turn: a stop may have come first. A restart is a start:
 * it counts toward the limit, and only approved code starts. In Development mode, where edits are approved as they come,
 * only the code of its last start does: anything else waits for a reload.
 */
const watchProgram = (id: string): Promise<void> =>
  oneAtATime(id, async () => {
    const l = listedExtension(id);
    if (!l || l.state !== "on" || !hasRun(l.raw) || typeof l.raw.api !== "string" || stopped.has(id) || heldForMove.has(id) || stillNotFound(id, l.raw)) return;
    const st = await programStatus(id);
    if ((st.state === "active" || st.state === "activating") && asStarted(l.raw, st)) return;
    const recent = (recentStarts.get(id) ?? []).filter((t) => Date.now() - t < START_WINDOW_MS);
    if (recent.length >= START_BURST) return;
    let only: string | undefined;
    if (devModeOn(id)) {
      const ran = ranCodeOf(id);
      if (droppedProgram.has(id) || !ran || ran.failed || ran.code !== (await programCodeOf(l.raw))) return;
      only = ran.code;
    }
    // Only a start checks the version.
    if (!named()) {
      const v = await versionOfRaw(l.raw);
      setCodeReading(id, { sig: v.sig, code: v.code });
      if (approvalOf(id)?.code !== v.code) return;
    }
    await startNow(l.raw, false, undefined, only).catch((err) => console.warn(`[extensions] ${id}: start failed: ${(err as Error).message}`));
  });

// ---- the background pass -------------------------------------------------------------------------

/** Ids missing from whole reads in a row, as the key sync counts them: a save that moves the file away keeps them. */
const absent = new Map<string, number>();
const LEAVE_AFTER = 2;
let known = new Set<string>();
let lastActive = "";
const activeWords = (list: ListedExtension[]): string => list.filter((l) => l.active).map((l) => `${l.valid!.entry.id}:${l.state}`).join("\n");
const noteLastActive = (): void => {
  lastActive = activeWords(listedExtensions() ?? []);
};

/** Read one entry's code as the pass does: the sig, and the hash only when the sig moved. */
async function readCode(l: ListedExtension): Promise<void> {
  const id = l.valid!.entry.id;
  const folder = l.raw.folder;
  if (typeof folder === "string" && !isFolder(folder)) {
    setCodeReading(id, { sig: "", missing: true });
    return;
  }
  if (named()) {
    forgetCodeReading(id);
    return;
  }
  if (!approvalOf(id)) return;
  if (devModeOn(id)) {
    try {
      await acceptEdits(id);
    } catch (err) {
      console.warn(`[extensions] ${id}: its edit wasn't accepted: ${(err as Error).message}`);
    }
    return;
  }
  const folders = codeFoldersOf(l.raw, skipDir(l.raw));
  const sig = await codeSig(folders);
  const was = codeReadingOf(id);
  if (was?.sig === sig && !was.missing) return;
  const a = approvalOf(id);
  setCodeReading(id, { sig, code: a?.sig === sig ? a.code : await codeHash(folders) });
}

const isFolder = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

let passing = false;
/** One pass. Never throws. */
export async function loaderPass(): Promise<void> {
  if (passing) return;
  passing = true;
  try {
    const list = listedExtensions();
    if (list === null) return; // a list that can't be read whole changes nothing
    const ids = new Set(list.flatMap((l) => (l.valid ? [l.valid.entry.id] : [])));
    // Off the list by hand: Remove's clean-up, data kept.
    for (const id of [...new Set([...known, ...absent.keys(), ...(named() ? [] : approvedIds())])]) {
      if (ids.has(id)) {
        absent.delete(id);
        continue;
      }
      const n = (absent.get(id) ?? 0) + 1;
      if (n >= LEAVE_AFTER) await forget(id);
      else absent.set(id, n);
    }
    known = ids;
    noteListedFolders();
    for (const l of list) if (l.valid) await readCode(l);
    const after = listedExtensions() ?? list;
    let units: Set<string> | null = null;
    for (const l of after) {
      if (!l.valid) continue;
      const id = l.valid.entry.id;
      if (!hasRun(l.raw)) {
        // No program on the entry: a unit under its name is what an older version left.
        units ??= new Set(await programUnits());
        if (units.has(id)) await stopIfRunning(id);
      } else if (l.state === "folder-not-found" || l.state === "needs-newer" || l.state === "waiting" || l.state === "off") {
        // A folder gone stops the program; anything else that isn't active does too.
        await stopIfRunning(id);
      } else await watchProgram(id);
      if (devModeOn(id)) await readWaiting(id);
    }
    editsAskedChanged();
    readyAskersChanged();
    const words = activeWords(after);
    if (words !== lastActive) {
      lastActive = words;
      releaseViewWaiters();
      wakeExtensionKeys();
      tellPeersOfExtensions();
      cardOwnersChanged();
    }
  } catch (err) {
    console.warn(`[extensions] the pass failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    passing = false;
  }
}

/** Nothing listed and nothing kept: the pass can wait for the list to change. */
const idle = (): boolean => !known.size && !absent.size && !(named() ? 0 : approvedIds().length) && !(listedExtensions() ?? [1]).length;

let wakePass: () => void = () => {};

/**
 * At a server start, before it answers anything: the first start's approvals, then a whole reading of what is
 * approved, so nothing changed is served even once. Then units back to the list, a pass every SYNC_MS while
 * anything is listed, and a wait on the list's folder otherwise. Returns the stop (tests).
 */
export function startExtensionLoader(): () => void {
  if (!named()) {
    migrateTrust(() => {
      const out: Record<string, ExtensionApproval> = {};
      for (const l of listedExtensions() ?? []) {
        if (!l.valid) continue;
        const folders = codeFoldersOf(l.raw, skipDir(l.raw));
        const entry = entryHash(l.raw);
        const code = codeHashNow(folders);
        if (cantApprove(code) !== null) continue; // It waits for a review, which says why.
        out[l.valid.entry.id] = { version: versionOf(entry, code), entry, code, sig: codeSigNow(folders), at: new Date().toISOString() };
      }
      return out;
    });
  }
  // Whole, now: the listener answers nothing until this returns.
  for (const l of listedExtensions() ?? []) {
    if (!l.valid) continue;
    const id = l.valid.entry.id;
    if (typeof l.raw.folder === "string" && !isFolder(l.raw.folder)) {
      setCodeReading(id, { sig: "", missing: true });
      continue;
    }
    const a = named() ? undefined : approvalOf(id);
    // In Development mode what changed while Sova was down is accepted, never Changed: the pass below reads it.
    if (!a || devRecordFor(id, l.raw.folder)) continue;
    const folders = codeFoldersOf(l.raw, skipDir(l.raw));
    const sig = codeSigNow(folders);
    setCodeReading(id, { sig, code: a.sig === sig ? a.code : codeHashNow(folders) });
  }
  const list = listedExtensions() ?? [];
  known = new Set(list.flatMap((l) => (l.valid ? [l.valid.entry.id] : [])));
  noteLastActive();
  editsAskedChanged();
  readyAskersChanged();
  extensionKeys.sync();
  void reconcileUnits();

  const clock = realClock();
  let stopTimer: (() => void) | null = null;
  const tick = () => {
    void loaderPass().then(() => {
      if (idle() && stopTimer && watching) {
        stopTimer();
        stopTimer = null;
      }
    });
  };
  const ensure = () => {
    if (!stopTimer) stopTimer = clock.every(tick, SYNC_MS);
  };
  wakePass = () => {
    ensure();
    tick();
  };
  const unwatch = clock.watch(() => {
    if (stopTimer) return;
    if (!idle()) ensure();
    else if ((listedExtensions() ?? []).length) ensure();
  });
  const watching = unwatch !== null;
  if (!watching || !idle()) ensure();
  return () => {
    stopTimer?.();
    stopTimer = null;
    unwatch?.();
    wakePass = () => {};
  };
}

/** Units back to the list at a server start: an active, approved one not running is started, and one running with
    anything else than its start note says is started again (watchProgram); a Changed one is neither; a unit whose id
    isn't active, or whose entry names no program, is stopped. Only a start checks the version. */
async function reconcileUnits(): Promise<void> {
  try {
    noteListedFolders();
    for (const { id } of devExtensions()) {
      if (devModeOn(id)) await acceptEdits(id).catch((err: unknown) => console.warn(`[extensions] ${id}: its edit wasn't accepted: ${(err as Error).message}`));
    }
    const list = listedExtensions();
    if (list === null) return;
    const on = new Set(list.filter((l) => l.active && hasRun(l.raw)).map((l) => l.valid!.entry.id));
    for (const id of await programUnits()) if (!on.has(id)) await stopOne(id);
    for (const l of list) {
      if (l.valid && l.state === "on") {
        // One Sova left before it had looked at its files; a start here makes a note of its own.
        if (hasRun(l.raw) && typeof l.raw.api === "string") settleLater(l.raw);
        await watchProgram(l.valid.entry.id);
      }
      if (l.valid && devModeOn(l.valid.entry.id)) await readWaiting(l.valid.entry.id);
    }
  } catch (err) {
    console.warn(`[extensions] bringing programs back failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Tests: as a fresh process. */
export function resetLoaderForTest(): void {
  stopped.clear();
  stops.clear();
  notFound.clear();
  startedAt.clear();
  recentStarts.clear();
  tried.clear();
  changedInStop.clear();
  absent.clear();
  known = new Set();
  lastActive = "";
  passing = false;
  for (const m of [ranReading, unusable, leftOutOf, waitingOf, uncovered]) m.clear();
  droppedProgram.clear();
  forgetStartNotesForTest();
}

// ---- Development mode ----------------------------------------------------------------------------

/** Why the folder's description can't be used now; the entry last accepted stays. */
const unusable = new Map<string, string>();
const leftOutOf = new Map<string, string[]>();
/** Its program's code isn't what it was last started with; `up`: and one is running. */
const waitingOf = new Map<string, { up: boolean }>();
/** Its description names no program any more, and the one that ran before that edit runs on until a reload. */
const droppedProgram = new Set<string>();

const isUp = (st: Awaited<ReturnType<typeof programStatus>>): boolean => st.state === "active" || st.state === "activating";

function forgetDevNotes(id: string): void {
  unusable.delete(id);
  leftOutOf.delete(id);
  waitingOf.delete(id);
  droppedProgram.delete(id);
  ranReading.delete(id);
  uncovered.delete(id);
}

function needDevOffered(): void {
  const newer = devStoreRefusal();
  if (newer) throw new LoaderRefusal(newer, 409, "dev");
  if (!devModeOffered()) throw new LoaderRefusal("This server's extensions come from a list its environment names, so development mode isn't needed here. Nothing was changed.", 409, "dev");
}

/** An approval was just written with its entry: the review's tick turns the mode on, for one that is off too (it applies
    once that is on), and one kept for another folder ends. */
function settleDevMode(raw: Record<string, unknown>, tick: boolean): void {
  const id = raw.id as string;
  if (tick && typeof raw.folder === "string") {
    recordDevMode(id, raw.folder, typeof raw.title === "string" ? raw.title : id);
    forgetLinkTrust(id);
  } else if (devModeOffered() && !devRecordFor(id, raw.folder)) forgetDevMode(id);
}

/** The switch, from the user's own page. On needs an extension with a folder, on as approved now. */
export async function setDevMode(id: string, on: boolean): Promise<void> {
  if (!listedExtension(id)) throw new LoaderRefusal("No such extension.", 404);
  if (!on) return endDevMode(id);
  needDevOffered();
  if (devModeOn(id)) return;
  const refuse = () => new LoaderRefusal("This extension isn't on as you approved it, so development mode can't be turned on. Nothing was changed.", 409, "dev");
  const l = listedExtension(id);
  const a = approvalOf(id);
  if (!l || l.state !== "on" || typeof l.raw.folder !== "string" || !a) throw refuse();
  const v = await versionOfRaw(l.raw);
  const running = hasRun(l.raw) ? await programCodeOf(l.raw) : null;
  const now = listedExtension(id);
  if (!now || now.state !== "on" || approvalOf(id)?.version !== a.version || v.version !== a.version) throw refuse();
  // A program started before Sova noted the code of a start: what runs outside this mode is what you approved.
  if (running !== null && !ranCodeOf(id)) keepRanCode(id, { code: running });
  recordDevMode(id, l.raw.folder, l.valid?.entry.title ?? id);
  forgetLinkTrust(id);
}

/** Off: the last version accepted stays approved, and its program runs that version, as after any approval. */
async function endDevMode(id: string): Promise<void> {
  const was = devModeOn(id);
  // An edit there at the switch that its program wasn't started with: it runs what is approved now, or, edited again meanwhile, nothing.
  let due = false;
  if (was) {
    const took = await acceptEdits(id, true).then(
      () => true,
      (err: unknown) => (console.warn(`[extensions] ${id}: its last edit wasn't accepted: ${(err as Error).message}`), false),
    );
    const l = listedExtension(id);
    due = took && l?.state === "on" && hasRun(l.raw) && ranCodeOf(id)?.code !== (await programCodeOf(l.raw));
  }
  forgetDevMode(id);
  forgetDevNotes(id);
  if (!was) return;
  wakePass();
  await oneAtATime(id, async () => {
    const l = listedExtension(id);
    if (!l?.active || stopped.has(id) || heldForMove.has(id)) return;
    if (!hasRun(l.raw)) return isUp(await programStatus(id)) ? stopProgram(id) : undefined;
    if (due) await startNow(l.raw, true).catch((err: unknown) => console.warn(`[extensions] ${id}: start failed: ${(err as Error).message}`));
  });
}

const accepting = new Map<string, Promise<unknown>>();
/**
 * In Development mode: the folder's description read into the entry, and that version recorded as approved, with nobody
 * asked. It starts and stops nothing. A description that can't be used leaves the entry as it is, its files accepted.
 * An entry someone edited in the list file isn't an edit to the folder: it waits for you. `reloading`: a program the
 * description no longer names goes now, not at the next reload.
 */
function acceptEdits(id: string, reloading = false): Promise<void> {
  const run = (accepting.get(id) ?? Promise.resolve()).then(
    () => acceptNow(id, reloading),
    () => acceptNow(id, reloading),
  );
  accepting.set(id, run);
  const done = () => {
    if (accepting.get(id) === run) accepting.delete(id);
  };
  run.then(done, done);
  return run;
}

/** The last reading of a description that asks for what no approval can cover: its entry, its files' sizes and times, why. */
const uncovered = new Map<string, { entry: string; sig: string; code: string }>();
/** What accepting this entry would record, `a` being what is approved now: hashed only when its sizes and times moved. The modes come first, as in Approve. */
async function readToAccept(id: string, raw: Record<string, unknown>, a: ExtensionApproval): Promise<{ modes: Awaited<ReturnType<typeof modeVersions>>; sig: string; entry: string; code: string; files: CodeFiles | null }> {
  const modes = await modeVersions(id, raw);
  const folders = codeFoldersOf(raw, skipDir(raw));
  const sig = await codeSig(folders);
  const entry = entryHash(raw);
  const was = codeReadingOf(id);
  const known = entry !== a.entry ? undefined : a.sig === sig ? a.code : was?.sig === sig ? was.code : undefined;
  // A description no approval can cover isn't the entry on the list, so its reading is kept apart: every pass comes to it.
  const refused = uncovered.get(id);
  if (refused?.entry === entry && refused.sig === sig) return { modes, sig, entry, code: refused.code, files: null };
  // One read before that isn't what is approved is read again for its files' names, but not one no approval can hold.
  if (known !== undefined && (known === a.code || cantApprove(known) !== null)) return { modes, sig, entry, code: known, files: null };
  const read = await codeRead(folders);
  if (entry !== a.entry && cantApprove(read.code) !== null) uncovered.set(id, { entry, sig, code: read.code });
  else if (entry !== a.entry) uncovered.delete(id);
  return { modes, sig, entry, ...read };
}

async function acceptNow(id: string, reloading: boolean): Promise<void> {
  // A save while its files are read is read again; one that never settles waits for the next pass.
  for (let tries = 0; tries < 5; tries++) {
    const l = listedExtension(id);
    const a = approvalOf(id);
    if (!l?.valid || !a || !devModeOn(id)) return;
    if (!isFolder(l.raw.folder as string)) return setCodeReading(id, { sig: "", missing: true });
    const c = candidateOf(l);
    let raw: Record<string, unknown> = { ...(c.ok ? c.raw : l.raw) };
    let drops = c.ok && !hasRun(c.raw) && hasRun(l.raw) && !reloading && isUp(await programStatus(id));
    // What to do about a program is the last good description's to say: it named none, and now it goes.
    if (!c.ok && reloading && droppedProgram.has(id)) for (const k of ["run", "programFolder", "api"]) delete raw[k];
    if (drops) for (const k of ["run", "programFolder", "api"]) if (l.raw[k] !== undefined) raw[k] = l.raw[k];
    await givePort(raw);
    let { modes, sig, entry, code, files } = await readToAccept(id, raw, a);
    let bad = c.ok ? undefined : c.reason;
    if (cantApprove(code) !== null && c.ok && entry !== entryHash(l.raw)) {
      // Asking for a mode brings the whole folder's rules, which it doesn't pass: that description can't be used, and the last good one stays.
      bad = cantApprove(code)!;
      raw = { ...l.raw };
      drops = false;
      ({ modes, sig, entry, code, files } = await readToAccept(id, raw, a));
    }

    // Read again after the last wait: a Turn Off, a Remove, an approval or another save may have come in between.
    const now = listedExtension(id);
    const approved = approvalOf(id);
    if (!now?.valid || !approved || !devModeOn(id)) return;
    if (approved.at !== a.at || approved.version !== a.version || entryHash(now.raw) !== entryHash(l.raw)) continue;
    const again = candidateOf(now);
    if (again.ok !== c.ok || (again.ok && c.ok && entryHash(again.raw) !== entryHash(c.raw))) continue;
    if (entryHash(now.raw) !== a.entry && entry !== a.entry) return;

    // No approval holds code that can't be covered whole (cantApprove), Development mode's neither: it reads Changed until it can.
    const cant = cantApprove(code);
    if (cant !== null) {
      setCodeReading(id, { sig, code });
      unusable.set(id, cant);
      setDevLine(id, cant);
      return;
    }
    if (now.raw.off === true) raw.off = true;
    else delete raw.off;
    const moved = entry !== a.entry || code !== a.code;
    // An edit accepted is an update approved: it carries the modes you had approved and no other (§chat.mode-menu/extension-mode-updates).
    // Asked at each reading: a mode's own folder counts files the extension's code doesn't.
    const rewritten = entryHash(now.raw) !== entry || now.raw.api !== raw.api;
    try {
      writeApproval(raw, { version: versionOf(entry, code), entry, code, sig }, modes, { moved, listed: rewritten });
    } catch (err) {
      // The entry on the list is the last good one, still live: the row and a reload say why.
      unusable.set(id, (err as Error).message);
      setDevLine(id, descriptionLine((err as Error).message));
      // By the entry still on the list, as a mode's call reads it: this one may bring no mode, which covers other files.
      noteDevRefusal(id, { why: (err as Error).message, sig: sizesAndTimes(await codeSig(codeFoldersOf(now.raw, skipDir(now.raw)))) });
      throw err;
    }
    noteDevRefusal(id, undefined);
    if (moved && files) keepApprovedFiles(id, versionOf(entry, code), files);
    setCodeReading(id, { sig, code });
    if (drops) droppedProgram.add(id);
    else if (bad === undefined || !hasRun(raw)) droppedProgram.delete(id);
    if (c.ok && bad === undefined) {
      unusable.delete(id);
      if (c.leftOut?.length) leftOutOf.set(id, c.leftOut);
      else leftOutOf.delete(id);
      if (moved) noteDevChange(id, typeof raw.title === "string" ? raw.title : id);
    } else unusable.set(id, bad!);
    setDevLine(id, bad === undefined ? undefined : descriptionLine(bad));
    if (rewritten) activeMoved();
    return;
  }
}

const descriptionLine = (reason: string): string => `The last good description stays on. ${reason}`;

/** Whether its program's code waits for a reload, for the row and the AI. Off a request's path: it reads the files. */
async function readWaiting(id: string): Promise<void> {
  const l = listedExtension(id);
  if (!l || l.state !== "on" || !hasRun(l.raw)) return void waitingOf.delete(id);
  const same = !droppedProgram.has(id) && ranCodeOf(id)?.code === (await programCodeOf(l.raw));
  if (same) waitingOf.delete(id);
  else waitingOf.set(id, { up: isUp(await programStatus(id)) });
}

/** A program stopped with edits waiting: its row says that, not that it exited. One you stopped waits for you. */
export const waitsStopped = (id: string): boolean => waitingOf.get(id)?.up === false && !stopped.has(id) && devModeOn(id);

/** The row's Development mode: where it is on, and where it can be turned on. */
export function rowDevOf(l: ListedExtension): ExtensionRowDev | undefined {
  const id = l.valid?.entry.id;
  if (id === undefined || !devModeOffered()) return undefined;
  const r = devRecordFor(id, l.raw.folder);
  if (!r) return l.state === "on" && typeof l.raw.folder === "string" && approvalOf(id) ? { on: false } : undefined;
  const waits = waitingOf.get(id);
  const reason = unusable.get(id);
  const said = [
    // One that reads Changed says it on its own line.
    ...(reason !== undefined && l.state !== "changed" ? [descriptionLine(reason)] : []),
    ...(waits?.up ? ["Its program's code changed. It runs at the next reload."] : waitsStopped(id) ? ["Its program is stopped, waiting for a reload."] : []),
  ];
  return { on: true, ...(r.lastChange ? { lastChange: r.lastChange } : {}), ...(said.length ? { line: said.join(" ") } : {}) };
}

const RELOAD_LOG_LINES = 40;
const RELOAD_WAIT_MS = 20_000;

/** Its program answers, or exited, or was stopped, or the wait ran out. Whether it still runs. */
async function answers(id: string): Promise<boolean> {
  const end = Date.now() + RELOAD_WAIT_MS;
  for (;;) {
    if (!isUp(await programStatus(id))) return false;
    clearHealthOf(id);
    if ((await extensionHealth(id))?.status === "ok" || Date.now() > end) return true;
    await new Promise((done) => setTimeout(done, 200));
  }
}

interface Reloaded {
  restarted: boolean;
  pages?: number;
  held?: "stop" | "limit";
  /** The start itself failed. */
  error?: string;
  /** Its description can't be used, so nothing was restarted. */
  unusable?: string;
}

/**
 * One reload, the AI's or yours: the files accepted as they are, the program restarted when its code or command isn't
 * what it was last started with (or `restart`), waited for, and then its open pages told. Restart Program clears a stop
 * and runs the files even while the description can't be used; a reload starts nothing you stopped. Only the AI's is
 * held to the limit of starts, and only for code and a command already tried: a fix always starts.
 */
async function reload(id: string, { restart, by, asked = stopsOf(id) }: { restart: boolean; by: "ai" | "reload" | "restart"; asked?: number }): Promise<Reloaded> {
  const you = by === "restart";
  // A list that can't be written is told as its reason, below.
  await acceptEdits(id, true).catch((err: unknown) => {
    if (!unusable.has(id)) throw err;
  });
  const reason = unusable.get(id);
  if (reason !== undefined && !you) return { restarted: false, unusable: reason };
  const out = await oneAtATime(id, async (): Promise<Reloaded> => {
    const l = listedExtension(id);
    if (!l || l.state !== "on" || !devModeOn(id)) return { restarted: false };
    const st = await programStatus(id);
    if (!hasRun(l.raw) || typeof l.raw.api !== "string") {
      if (isUp(st)) await stopProgram(id);
      return { restarted: false };
    }
    if (you ? asked !== stopsOf(id) : stopped.has(id)) return { restarted: false, held: "stop" };
    if (heldForMove.has(id)) return { restarted: false, error: "Sova is moving your chats, so its program starts again when that is done." };
    const ran = ranCodeOf(id);
    const code = await programCodeOf(l.raw);
    if (!restart && isUp(st) && ran && ran.code === code && asStarted(l.raw, st)) return { restarted: false };
    if (by === "ai" && tried.get(id)?.code === code && (recentStarts.get(id) ?? []).filter((t) => Date.now() - t < START_WINDOW_MS).length >= START_BURST) return { restarted: false, held: "limit" };
    try {
      const restarted = await startNow(l.raw, true, you ? asked : undefined);
      const missing = notFound.get(id)?.message;
      return { restarted, ...(!restarted && missing ? { error: missing } : {}) };
    } catch (err) {
      return { restarted: false, error: (err as Error).message };
    }
  });
  const l = listedExtension(id);
  if (l?.state !== "on" || !devModeOn(id)) return out;
  if (hasRun(l.raw) && !out.held && !(await answers(id)) && out.restarted) {
    const ran = ranCodeOf(id);
    // It exited before it answered: the pass doesn't start it over and over. One you stopped meanwhile didn't fail.
    if (ran && !stopped.has(id) && listedExtension(id)?.state === "on") keepRanCode(id, { ...ran, failed: true });
  }
  await readWaiting(id);
  return { ...out, pages: bumpDevRev(id).pages };
}

/** Its program's lines for an answer: those since its last start, so an error already fixed doesn't read as today's. The
    same code just started again, with nothing written and no answer yet, has the run before's: a crash loop's error. */
async function reloadLog(id: string, state: ExtensionReloadResult["state"]): Promise<Pick<ExtensionReloadResult, "log" | "logOf">> {
  const { log, from, silent } = await programRunLog(id, RELOAD_LOG_LINES);
  if (from === null) return { log, logOf: "unknown" };
  if (silent && from > 0 && state === "starting" && tried.get(id)?.again) return { log: log.slice(0, from), logOf: "before" };
  return { log: log.slice(from) };
}

async function devResult(id: string, did: Reloaded): Promise<ExtensionReloadResult> {
  const l = listedExtension(id);
  if (!l) throw new LoaderRefusal("No such extension.", 404);
  const { rowOf } = await import("./extension-routes");
  const row = await rowOf(l);
  const run = hasRun(l.raw);
  const health = l.state === "on" && run && row.state !== "running" ? await extensionHealth(id) : null;
  const reason = unusable.get(id);
  const leftOut = leftOutOf.get(id);
  const line = did.error ?? row.line ?? (waitsStopped(id) ? "Its program is stopped, waiting for a reload." : undefined);
  return {
    state: row.state,
    ...(line ? { line } : {}),
    ...(health?.error ? { healthError: health.error } : {}),
    description: { ok: reason === undefined, ...(reason !== undefined ? { reason } : {}), ...(leftOut ? { leftOut } : {}) },
    restarted: did.restarted,
    ...(waitingOf.has(id) ? { waiting: true } : {}),
    ...(did.held ? { held: did.held } : {}),
    ...(await reloadLog(id, row.state)),
    pages: did.pages ?? 0,
    rev: devRecordOf(id)?.rev ?? 0,
  };
}

function needDev(id: string): void {
  if (!listedExtension(id)) throw new LoaderRefusal("No such extension.", 404);
  if (!devModeOn(id)) throw new LoaderRefusal("Development mode is off for this extension. Only the user turns it on, in Settings → Extensions. Nothing was done.", 409, "dev");
}

/** The AI's reload. It never clears your Stop or Turn Off. */
export async function reloadExtension(id: string, opts: { restart?: boolean } = {}): Promise<ExtensionReloadResult> {
  needDev(id);
  return devResult(id, await reload(id, { restart: opts.restart === true, by: "ai" }));
}

/** Where it stands, with nothing started or told. */
export async function extensionDevStatus(id: string): Promise<ExtensionReloadResult> {
  needDev(id);
  await acceptEdits(id).catch((err: unknown) => {
    if (!unusable.has(id)) throw err;
  });
  await readWaiting(id);
  const l = listedExtension(id);
  return devResult(id, { restarted: false, pages: devPagesOf(id), ...(l && hasRun(l.raw) && stopped.has(id) ? { held: "stop" as const } : {}) });
}
