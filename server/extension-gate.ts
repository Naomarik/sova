// What you approved of each extension: `<state root>/extension-trust.json`,
// outside every repository, and what the background pass last read of its code folders. A request
// reads these and never walks a folder; only server/extension-fingerprint.ts walks, off a request's path.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { saidName } from "../pi-config/extensions/mode/project-format.ts";
import { cantApprove, type CodeFiles } from "./extension-fingerprint";
import { extensionDataDir } from "./extension-keys";
import { validExtensionId } from "./extensions";
import { stateRoot } from "./state-root";

export const extensionTrustFile = (): string => join(stateRoot(), "extension-trust.json");

export interface ExtensionApproval {
  version: string;
  /** The entry's hash and its code folders' hash, the two parts of `version`. */
  entry: string;
  code: string;
  /** The code folders' sizes and times when hashed: the same at a start means no hashing. */
  sig: string;
  at: string;
  /** The entry approved before this one: what the list still holds until it is written too (entryApproved). */
  from?: string;
}

interface TrustFile {
  version: 1;
  approved: Record<string, ExtensionApproval>;
}

/** Read per call: the file is small, and a stat answers most reads. */
let cached: { file: string; sig: string; doc: TrustFile } | null = null;

function read(): TrustFile {
  const file = extensionTrustFile();
  let sig: string;
  try {
    const st = statSync(file);
    sig = `${st.mtimeMs}:${st.size}:${st.ino}`;
  } catch {
    cached = null;
    return { version: 1, approved: {} };
  }
  if (cached?.file === file && cached.sig === sig) return cached.doc;
  let doc: TrustFile = { version: 1, approved: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<TrustFile>;
    if (raw?.version === 1 && raw.approved && typeof raw.approved === "object") doc = { version: 1, approved: raw.approved };
  } catch {
    // unreadable: nothing is approved
  }
  cached = { file, sig, doc };
  return doc;
}

function write(doc: TrustFile): void {
  const file = extensionTrustFile();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  cached = null;
}

export const approvalOf = (id: string): ExtensionApproval | undefined => read().approved[id];
export const approvedIds = (): string[] => Object.keys(read().approved);

export function recordApproval(id: string, a: Omit<ExtensionApproval, "at">): void {
  const doc = read();
  const from = Object.hasOwn(doc.approved, id) ? doc.approved[id]!.entry : undefined;
  write({ version: 1, approved: { ...doc.approved, [id]: { ...a, at: new Date().toISOString(), ...(from !== undefined && from !== a.entry ? { from } : {}) } } });
}

/** How long an approval holds for the entry approved before it: the list is written right after it. */
const LIST_FOLLOWS_MS = 5_000;
/** Whether this is the entry you approved. The approval is written first and the list after it, and another process reads
    both: one that comes between them finds the entry approved until then, which is no edit of the list. */
export const entryApproved = (a: ExtensionApproval, entry: string): boolean =>
  a.entry === entry || (a.from === entry && Math.abs(Date.now() - Date.parse(a.at)) < LIST_FOLLOWS_MS);

/** Put an approval back exactly as it was: what it approved couldn't be written after all. */
export function restoreApproval(id: string, a: ExtensionApproval): void {
  write({ version: 1, approved: { ...read().approved, [id]: a } });
}

export function forgetApproval(id: string): void {
  const doc = read();
  if (!(id in doc.approved)) return;
  const approved = { ...doc.approved };
  delete approved[id];
  write({ version: 1, approved });
}

// ---- which file changed --------------------------------------------------------------------------

/** What each file was when you approved it: `<state root>/extension-approved-files/<id>.json`. Words only, never a verdict. */
const approvedFilesFile = (id: string): string => join(stateRoot(), "extension-approved-files", `${basename(extensionDataDir(id))}.json`);

/** Best-effort: without it a change is said with no file named. */
export function keepApprovedFiles(id: string, version: string, files: CodeFiles): void {
  try {
    const file = approvedFilesFile(id);
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version, files }), { mode: 0o600 });
    renameSync(tmp, file);
  } catch (err) {
    console.warn(`[extensions] ${id}: its approved files weren't kept: ${(err as Error).message}`);
  }
}

/** The files of the version approved now; null when they weren't kept (approved before Sova kept them). */
export function approvedFiles(id: string): CodeFiles | null {
  try {
    const kept = JSON.parse(readFileSync(approvedFilesFile(id), "utf8")) as { version?: unknown; files?: CodeFiles };
    return kept.version === approvalOf(id)?.version && kept.files ? kept.files : null;
  } catch {
    return null;
  }
}

export function forgetApprovedFiles(id: string): void {
  if (validExtensionId(id)) rmSync(approvedFilesFile(id), { force: true });
}

/** "lib/run.sh" in quotes, and 2 more files: what is new, gone or different; null when nothing is. */
export function filesChanged(was: CodeFiles, now: CodeFiles): string | null {
  const names = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((f) => was[f] !== now[f]).sort();
  if (names.length === 0) return null;
  const first = saidName(names[0]!);
  return names.length === 1 ? first : `${first} and ${names.length - 1} more file${names.length === 2 ? "" : "s"}`;
}

/** Where a file an extension keeps rewriting belongs, said beside a change that names a file. */
export const OWN_FILES = "A file it writes itself belongs in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR).";

/** What a reading of changed code has to say of itself: why it can't be approved, else the files changed, when known. */
export function changeSaid(id: string, now: { code: string; files: CodeFiles }): { cant?: string; files?: string } {
  const cant = cantApprove(now.code);
  if (cant) return { cant };
  const was = approvedFiles(id);
  const files = was && filesChanged(was, now.files);
  return files ? { files } : {};
}

let migrated = false;

/**
 * The first start of this version: with no trust file, every valid entry is
 * approved once by `seed`, and the file is written even with none, so anything later waits. Before
 * this has run, no file means nothing has been decided, so entries count as approved.
 */
export function migrateTrust(seed: () => Record<string, ExtensionApproval>): void {
  migrated = true;
  try {
    statSync(extensionTrustFile());
    return;
  } catch {
    // the first start
  }
  write({ version: 1, approved: seed() });
}

/** A trust file exists, or this process hasn't yet run the first start's approval. */
export const trustDecided = (): boolean => {
  if (migrated) return true;
  try {
    statSync(extensionTrustFile());
    return true;
  } catch {
    return false;
  }
};

/** Tests: as a fresh process. */
export function resetGateForTest(): void {
  migrated = false;
  cached = null;
  code.clear();
}

// ---- the background pass's last reading ---------------------------------------------------------

/** What the pass last read of an entry's code. `code` absent: read for presence only. */
export interface CodeReading {
  sig: string;
  code?: string;
  /** Its folder is gone. */
  missing?: boolean;
}
const code = new Map<string, CodeReading>();
export const codeReadingOf = (id: string): CodeReading | undefined => code.get(id);
export const setCodeReading = (id: string, r: CodeReading): void => void code.set(id, r);
export const forgetCodeReading = (id: string): void => void code.delete(id);

// ---- the version -------------------------------------------------------------------------------

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)]));
  return v;
}

/** The entry as approved: all of it but `off`, and the port Sova assigned to a program it runs. */
export function entryHash(raw: Record<string, unknown>): string {
  const { off: _off, ...rest } = raw;
  if (rest.run !== undefined) delete rest.api;
  return sha(JSON.stringify(stable(rest))).slice(0, 32);
}

/** What a page is told of an approved version: the same for the same one, and no use as an approval's. */
export const versionMark = (id: string): string | undefined => {
  const a = approvalOf(id);
  return a && sha(`shown\n${a.version}`).slice(0, 16);
};

export const versionOf = (entry: string, codeHash: string): string => sha(`${entry}\n${codeHash}`).slice(0, 32);
