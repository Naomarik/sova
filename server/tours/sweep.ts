import { lstatSync, readdirSync, type Stats } from "node:fs";
import { join } from "node:path";
import { stateRoot } from "../state-root";
import { idOf } from "../sessions-index";
import { containedPath } from "./assets";
import { extraSessionRoots } from "../paths";
import { isTourSession } from "./store";
import { TourShares } from "./shares";
import { TourJobStore } from "./job";
import { tourSessionDeletionStatus, type TourSessionDeletionStatus } from "./deleted";
import { captureTourOwnerRoots, currentTourOwnerRoot, currentTourOwnerRootsWithoutHomes, knownTourOwnerSessions, knownTourOwnerState, readKnownTourOwner, type KnownTourOwner, rememberTourOwner, scanTourOwnerFiles, tourOwnerHeader, tourOwnerHeaderReads, tourOwnerIndexesKnown, tourOwnerRootsStamp, type TourOwnerRoot, type TourOwnerRootLookup } from "./ownership";
import { idlePeriod, noteCall, noteTimerWork } from "../idle-readout";

export type TourOwnerState = "present" | "missing" | "unknown";
export interface TourSweepResult { checked: number; removed: number; unknown: number; failed: number }
export interface TourSweepOptions {
  root?: string;
  sessionRoots?: readonly TourOwnerRoot[];
  candidates?(): Promise<readonly string[]>;
  owners?(sessions: readonly string[], roots: readonly TourOwnerRoot[]): Promise<ReadonlyMap<string, TourOwnerState>>;
  cleanup?(sessionId: string): Promise<void>;
  warning?(): void;
  intervalMs?: number;
  schedule?(tick: () => void, intervalMs: number): () => void;
  /** Marker-less absence must hold on two passes at least `minMs` apart over the same session
      folders. In memory only: a restart starts over, so the first pass after a start never cleans on
      absence alone. Without a ledger (direct calls) one pass decides, as before. */
  absence?: TourAbsenceLedger;
  /** For startTourSweep's own ledger (default one minute). */
  absenceMs?: number;
  now?(): number;
  /** Told, with nothing else, each time absence alone cleaned a chat's tours. */
  removedAbsent?(): void;
  /** What full scans already settled, kept across passes. In memory only: each start scans once again.
      Without one (direct calls) every pass scans, as before. */
  scans?: TourScanLedger;
  /** Told, with nothing else, once for each chat whose tours a full scan could neither match nor confirm
      deleted: they are kept, and that chat is not searched for again while its recorded state and the
      session folders hold. */
  orphaned?(): void;
}
export interface TourAbsenceLedger { seen: Map<string, { at: number; roots: string }>; minMs: number }
/** Per chat: the cheap reading (owner record, recorded file, and which non-home folders are visible) a full scan ran under, and what it settled. A
    scan that proved absence is never kept: absence is always confirmed by a fresh one. */
export interface TourScanLedger { settled: Map<string, { reading: string; state: TourOwnerState }> }
/** Counts for the idle read-out: passes run, full scans of every transcript, headers read by them. */
const tourSweepCounts = { passes: 0, fullScans: 0, headersRead: 0 };
export const tourSweepCounters = (): Readonly<typeof tourSweepCounts> => ({ ...tourSweepCounts });
const warning = () => console.error("[tours] Deleted-chat cleanup is still pending; it will be retried.");
const removedAbsent = () => console.warn("[tours] Removed the recorded tours of a chat that is no longer in Sova's session folders.");
const orphaned = () => console.warn("[tours] Kept the tours of a chat Sova can neither find nor confirm deleted; it won't search all chats for it again unless its recorded chat file or Sova's session folders change, or Sova restarts.");
/** A folder of the sweep's own state, read through lstat: what it holds is kept until the folder changes (each
    write in these folders adds, renames or removes a file, which moves the folder's times), and only once the
    folder has been still for 2 s, so a change in the same clock tick as a reading can't hide behind it. */
type FolderReading = { stamp: string; still: boolean } | "missing" | "unsafe";
function readFolder(path: string): FolderReading {
  let stat: Stats;
  try { stat = lstatSync(path); } catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unsafe"; }
  if (!stat.isDirectory()) return "unsafe"; // lstat: a link is never a directory
  return { stamp: `${stat.dev}:${stat.ino}:${stat.mtimeMs}:${stat.ctimeMs}`, still: Date.now() - Math.max(stat.mtimeMs, stat.ctimeMs) > 2000 };
}
const folderMemo = new Map<string, { stamp: string; value: unknown }>();
function byFolder<T>(path: string, reading: { stamp: string; still: boolean }, read: () => T): T {
  const kept = folderMemo.get(path);
  if (kept && reading.still && kept.stamp === reading.stamp) return kept.value as T;
  const value = read();
  folderMemo.delete(path);
  if (reading.still) { folderMemo.set(path, { stamp: reading.stamp, value }); if (folderMemo.size > 64) folderMemo.delete(folderMemo.keys().next().value!); }
  return value;
}
interface KnownOwners { owners: ReadonlyMap<string, KnownTourOwner>; complete: boolean }
async function candidates(root: string): Promise<{ sessions: string[]; failed: boolean; known: KnownOwners }> {
  const sessions = new Set<string>(); let failed = false, rootChecked: boolean | undefined;
  const rootSafe = () => rootChecked ??= (() => { try { return !lstatSync(root).isSymbolicLink(); } catch { return false; } })();
  const folder = <T>(name: string, read: (path: string) => T): T | undefined => {
    const path = join(root, name), reading = readFolder(path);
    if (reading === "missing") return undefined;
    if (reading === "unsafe" || !rootSafe()) throw new Error("Unsafe tour state folder.");
    return byFolder(path, reading, () => read(path));
  };
  for (const name of ["tours", "tour-private"]) {
    try { for (const id of folder(name, path => readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory() && isTourSession(entry.name)).map(entry => entry.name)) ?? []) sessions.add(id); }
    catch { failed = true; }
  }
  try { for (const id of folder("tour-jobs", path => new TourJobStore(path, false).list().map(job => job.sessionId)) ?? []) sessions.add(id); }
  catch { failed = true; }
  try { for (const session of new TourShares(root).sessions()) sessions.add(session); } catch { failed = true; }
  let known: ReturnType<typeof knownTourOwnerSessions>;
  try { known = folder("tour-owners", () => knownTourOwnerSessions(root)) ?? { sessions: [], unknown: false, owners: new Map() }; }
  catch { known = { sessions: [], unknown: true, owners: new Map() }; }
  for (const id of known.sessions) sessions.add(id); failed ||= known.unknown;
  return { sessions: [...sessions], failed, known: { owners: known.owners, complete: !known.unknown } };
}
/** The pass's deletion markers: the marker folder is checked once, each chat's marker read once while the folder
    holds still. The cleanup itself always reads its chat's marker afresh. */
const deletionMemo = new Map<string, { stamp: string; statuses: Map<string, TourSessionDeletionStatus> }>();
function deletionStatuses(root: string): (id: string) => TourSessionDeletionStatus {
  const path = join(root, "tour-deleted");
  let reading: FolderReading;
  try { containedPath(root, path, true); reading = readFolder(path); } catch { reading = "unsafe"; }
  if (reading === "missing") return () => "not-deleted";
  if (reading === "unsafe") return id => tourSessionDeletionStatus(root, id);
  let kept = deletionMemo.get(path);
  if (!kept || kept.stamp !== reading.stamp || !reading.still) {
    kept = { stamp: reading.stamp, statuses: new Map() };
    deletionMemo.delete(path);
    if (reading.still) { deletionMemo.set(path, kept); if (deletionMemo.size > 64) deletionMemo.delete(deletionMemo.keys().next().value!); }
  }
  const statuses = kept.statuses;
  return id => { let status = statuses.get(id); if (!status) { status = tourSessionDeletionStatus(root, id); statuses.set(id, status); } return status; };
}
/** A pass's view of the visible session roots. The full list (every chat home's folder among them) is built
    only when the pass needs it, a full scan or an absence, then kept for the rest of the pass; the cheap
    reading asks only about each recorded owner's own folder. */
interface TourRootsView { list(): readonly TourOwnerRoot[]; lookup: readonly TourOwnerRoot[] | TourOwnerRootLookup; stamp(): string }
const listedView = (roots: readonly TourOwnerRoot[]): TourRootsView => ({ list: () => roots, lookup: roots, stamp: () => tourOwnerRootsStamp(roots) });
function currentView(): TourRootsView {
  let roots: readonly TourOwnerRoot[] | undefined, extras: readonly string[] | undefined;
  const extra = () => extras ??= extraSessionRoots();
  return { list: () => roots ??= (noteCall("tour owner roots listed"), captureTourOwnerRoots()), lookup: path => currentTourOwnerRoot(path, extra), stamp: () => tourOwnerRootsStamp(currentTourOwnerRootsWithoutHomes()) };
}
/** Cheap per-tick reading: only the owner record and the one file it names, never a listing of any root.
    "present" when that exact file is still a plain transcript with its own header under a visible root. */
async function cheapReading(id: string, roots: TourRootsView, root: string, known?: KnownOwners): Promise<{ present: boolean; reading: string }> {
  const owner = known?.owners.get(id);
  const birth = owner ? { status: "known" as const, owner } : known?.complete ? { status: "absent" as const } : readKnownTourOwner(id, root);
  if (birth.status !== "known") return { present: false, reading: `record:${birth.status}` };
  const state = await knownTourOwnerState(birth.owner, roots.lookup);
  return { present: state === "present", reading: `${state}:${birth.owner.file}` };
}
export function tourOwnerStates(sessions: readonly string[], suppliedRoots?: readonly TourOwnerRoot[], root = stateRoot(), scanOwners: typeof scanTourOwnerFiles = scanTourOwnerFiles, scans?: TourScanLedger): Promise<ReadonlyMap<string, TourOwnerState>> {
  return ownerStatesIn(sessions, suppliedRoots ? listedView(suppliedRoots) : currentView(), root, scanOwners, scans);
}
async function ownerStatesIn(sessions: readonly string[], view: TourRootsView, root: string, scanOwners: typeof scanTourOwnerFiles, scans?: TourScanLedger, known?: KnownOwners): Promise<ReadonlyMap<string, TourOwnerState>> {
  const found = new Map<string, TourOwnerState>();
  const rest: string[] = [], readings = new Map<string, string>();
  let rootsStamp: string | undefined;
  for (const id of new Set(sessions)) {
    const cheap = await cheapReading(id, view, root, known);
    if (cheap.present) { scans?.settled.delete(id); found.set(id, "present"); continue; }
    const reading = `${cheap.reading}|${rootsStamp ??= view.stamp()}`, settled = scans?.settled.get(id);
    if (settled?.reading === reading) { found.set(id, settled.state); continue; }
    rest.push(id); readings.set(id, reading);
  }
  if (!rest.length) return found;
  const roots = view.list(), scan = await scanOwners(roots), wanted = new Set(rest);
  tourSweepCounts.fullScans++;
  let headersComplete = true;
  for (const file of scan.files) {
    const header = await tourOwnerHeader(file), named = idOf(file);
    tourSweepCounts.headersRead++;
    if (!header?.id) { headersComplete = false; if (wanted.has(named)) found.set(named, "unknown"); continue; }
    if (wanted.has(header.id)) { found.set(header.id, "present"); await rememberTourOwner(header.id, file, { root, sessionRoots: roots }); }
    else if (wanted.has(named) && found.get(named) !== "present") found.set(named, "unknown");
  }
  for (const id of rest) if (!found.has(id)) {
    const birth = readKnownTourOwner(id, root);
    found.set(id, scan.complete && headersComplete && tourOwnerIndexesKnown(root) && birth.status === "known" ? await knownTourOwnerState(birth.owner, roots) : "unknown");
  }
  if (scans) for (const id of rest) {
    const state = found.get(id) ?? "unknown";
    if (state === "missing") scans.settled.delete(id);
    else scans.settled.set(id, { reading: readings.get(id)!, state });
  }
  return found;
}
/** Filesystem-only recovery. Never equates an unreadable listing or a filtered-out husk with absence. */
export async function sweepMissingTourOwners(options: TourSweepOptions = {}): Promise<TourSweepResult> {
  const root = options.root ?? stateRoot(), result: TourSweepResult = { checked: 0, removed: 0, unknown: 0, failed: 0 };
  const warn = options.warning ?? warning;
  let sessions: readonly string[], owners: ReadonlyMap<string, TourOwnerState> = new Map(), known: KnownOwners | undefined;
  let view: TourRootsView;
  // Supplied roots (or a supplied owner check) get one listed snapshot up front, as before; the server's own
  // sweep lists every chat home only when a pass needs the full list.
  try { view = options.sessionRoots || options.owners ? listedView(captureTourOwnerRoots(options.sessionRoots)) : currentView(); } catch { result.failed++; warn(); return result; }
  try {
    const collected = options.candidates ? { sessions: await options.candidates(), failed: false, known: undefined } : await candidates(root);
    known = collected.known;
    sessions = [...new Set(collected.sessions)].filter(isTourSession);
    if (collected.failed) result.failed++;
  } catch { result.failed++; warn(); return result; }
  tourSweepCounts.passes++;
  const markedBefore = deletionStatuses(root), unmarked = sessions.filter(id => markedBefore(id) === "not-deleted");
  const scans = options.scans, alreadySettled = new Set(scans?.settled.keys());
  if (scans) for (const id of scans.settled.keys()) if (!unmarked.includes(id)) scans.settled.delete(id);
  // The pass-wide reading may use the records this pass listed; the confirming check reads them afresh.
  const ownerStates = (ids: readonly string[], listed?: KnownOwners) => options.owners?.(ids, view.list()) ?? ownerStatesIn(ids, view, root, scanTourOwnerFiles, scans, listed);
  try { if (unmarked.length) owners = await ownerStates(unmarked, known); }
  catch { result.failed++; }
  const absence = options.absence, now = options.now ?? Date.now;
  let rootsKeyed: string | undefined; const rootsKey = () => rootsKeyed ??= JSON.stringify(view.list());
  if (absence) for (const id of absence.seen.keys()) if (!sessions.includes(id)) absence.seen.delete(id);
  const cleanup = options.cleanup ?? (async (id: string) => { const { removeSessionTours } = await import("./lifecycle"); await removeSessionTours(id); });
  const markedAfter = deletionStatuses(root); // Again after the owner checks' awaits: a marker made meanwhile counts.
  for (const session of sessions) {
    result.checked++;
    const deletion = markedAfter(session);
    const status = deletion === "deleted" ? "missing" : deletion === "unknown" ? "unknown" : (owners.get(session) ?? "unknown");
    if (status === "present") { absence?.seen.delete(session); continue; }
    if (status === "unknown") { absence?.seen.delete(session); result.unknown++; continue; }
    try {
      const marker = tourSessionDeletionStatus(root, session);
      if (marker === "unknown") { absence?.seen.delete(session); result.unknown++; continue; }
      if (marker !== "deleted" && absence) {
        // Absence alone: a second sighting at least a minute later, over the same folders, confirms it. A
        // first sighting rests on this pass's reading; only the confirming one checks again before cleaning.
        const first = absence.seen.get(session), at = now();
        if (!first || first.roots !== rootsKey()) { absence.seen.set(session, { at, roots: rootsKey() }); result.unknown++; continue; }
        if (at - first.at < absence.minMs) { result.unknown++; continue; }
      }
      if (marker === "not-deleted") {
        const current = await ownerStates([session]);
        if (current.get(session) === "present") { absence?.seen.delete(session); continue; }
        if (current.get(session) !== "missing") { absence?.seen.delete(session); result.unknown++; continue; }
      }
      if (marker !== "deleted" && JSON.stringify(captureTourOwnerRoots(options.sessionRoots)) !== rootsKey()) { absence?.seen.delete(session); result.unknown++; continue; }
      await cleanup(session); result.removed++;
      if (marker !== "deleted") { absence?.seen.delete(session); (options.removedAbsent ?? removedAbsent)(); }
    } catch { absence?.seen.delete(session); result.failed++; }
  }
  if (scans) for (const [id, settled] of scans.settled) if (!alreadySettled.has(id) && settled.state === "unknown") (options.orphaned ?? orphaned)();
  if (result.failed || result.unknown) warn();
  return result;
}
export interface TourSweepControl {
  /** The startup pass. */
  first: Promise<TourSweepResult>;
  run(): Promise<TourSweepResult>;
  /** Cancels the timer and resolves once a pass already running has finished; starts none. */
  stop(): Promise<void>;
}
/** One startup pass and one inexpensive, non-overlapping retry per minute; interval never holds shutdown.
    The pending warning is said once, and again only after a clean pass. */
export function startTourSweep(options: TourSweepOptions = {}): TourSweepControl {
  let stopped = false, inFlight: Promise<TourSweepResult> | undefined, warned = false;
  const warn = options.warning ?? warning;
  const absence: TourAbsenceLedger = options.absence ?? { seen: new Map(), minMs: options.absenceMs ?? 60_000 };
  const scans: TourScanLedger = options.scans ?? { settled: new Map() };
  const once = { ...options, absence, scans, warning: () => { if (!warned) { warned = true; warn(); } } };
  const run = (): Promise<TourSweepResult> => {
    if (inFlight) return inFlight;
    if (stopped) return Promise.resolve({ checked: 0, removed: 0, unknown: 0, failed: 0 });
    noteCall("tour sweep pass"); // Every pass, cheap or not: the standing idle check bounds a pass's file calls by it.
    const scansBefore = tourSweepCounts.fullScans, headersBefore = tourOwnerHeaderReads();
    const work = sweepMissingTourOwners(once).then(result => {
      if (!result.failed && !result.unknown) warned = false;
      // Counted only when the pass did more than stat recorded owner files: a scan, a header read or a cleanup.
      if (tourSweepCounts.fullScans !== scansBefore || tourOwnerHeaderReads() !== headersBefore || result.removed) noteTimerWork("tour owner sweep");
      return result;
    })
      .finally(() => { if (inFlight === work) inFlight = undefined; });
    inFlight = work; return work;
  };
  const schedule = options.schedule ?? ((tick: () => void, ms: number) => { const timer = setInterval(tick, ms); timer.unref(); return () => clearInterval(timer); });
  const cancel = schedule(() => { if (!stopped) void run(); }, options.intervalMs ?? idlePeriod(60_000));
  const first = run(); first.catch(() => {}); // Startup never fails on cleanup; the next tick retries.
  return { first, run, async stop() { stopped = true; cancel(); await inFlight?.catch(() => {}); } };
}
