/**
 * The text of one document a chat used, for the reading window (the session pane's Gallery, Files):
 * GET /api/sessions/file. The chat is the gate: a file is served only when the chat's active branch read, wrote or
 * edited it with a file tool that succeeded, or the user's own message names it (shared/document-files.ts, the rules
 * the Gallery lists by). A path only the agent's words, a tool's output, a worker's report or another session names is
 * refused before anything on disk is asked about it, in one sentence that never says whether it is there.
 *
 * Past the gate the code reader's deny list holds (server/code-read.ts), on the path as written and on the place it
 * really leads to, and a link never leads out to a file the chat didn't use. Everything is checked again on the file
 * once it is open, so a swap between the check and the read gives a refusal.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { documentKind, documentPath, documentsNamedIn, fileToolUse } from "../shared/document-files";
import type { HEntry } from "../shared/harness";
import { SETUP_FILE_MAX_BYTES, type SessionSetupFileText } from "../shared/protocol";
import { isOwnInput, sendersOf } from "../shared/senders";
import { canonicalDeep } from "./chat-homes/root";
import { deniedPath, inCredentialFolder, maskSecrets } from "./code-read";
import { plan } from "./git-summary";
import { rowsOf } from "./transcript";

export const REFUSED = {
  path: "That isn't a full path to a file.",
  remote: "This session's files are on another machine.",
  folder: "This session's folder isn't known.",
  notUsed: "This chat didn't read, write or get pointed at that file.",
  kind: "Only text documents open here.",
  denied: "Its name or its folder is one Sova keeps closed, as it may hold a secret.",
  link: "It is a link to a file this chat didn't use.",
  gone: "It is no longer on disk.",
  notFile: "It isn't an ordinary file.",
  tooBig: "It is over 1 MB, too big to show here.",
  binary: "It isn't a text file.",
  unreadable: "Sova isn't allowed to read it.",
} as const;

export type SessionFileResult = { ok: true; file: SessionSetupFileText } | { ok: false; status: 400 | 403 | 404 | 409 | 413 | 415; error: string };
const no = (status: Exclude<SessionFileResult, { ok: true }>["status"], error: string): SessionFileResult => ({ ok: false, status, error });

/** A place with the home folder spelled out. */
const spelled = (path: string, home: string): string => (path.startsWith("~/") ? join(home, path.slice(2)) : path);

/** Every place the chat used, absolute: its file tools' calls that succeeded, by their whole argument, and what the
    user's own messages name. `branch` is the active branch, so nothing a rewind took back counts. */
export function usedDocuments(branch: readonly HEntry[], cwd: string, home: string): Set<string> {
  const out = new Set<string>();
  const add = (raw: string) => {
    const at = documentPath(raw, cwd);
    if (at && documentKind(at)) out.add(spelled(at, home));
  };
  const worked = new Set<string>();
  for (const h of branch) if (h.kind === "tool-result" && h.callId && h.isError !== true) worked.add(h.callId);
  for (const h of branch) {
    if (h.kind !== "assistant") continue;
    for (const b of h.blocks) {
      if (b.type !== "toolCall" || !fileToolUse(b.name) || !worked.has(b.id)) continue;
      const args = b.arguments as { path?: unknown; file_path?: unknown } | null | undefined;
      const path = args?.path ?? args?.file_path;
      if (typeof path === "string") add(path);
    }
  }
  const rows = rowsOf(branch);
  const senders = sendersOf(rows);
  for (const row of rows) if (isOwnInput(row, senders)) for (const raw of documentsNamedIn(row.text ?? "")) add(raw);
  return out;
}

const within = (dir: string, path: string): boolean => path.startsWith(dir.endsWith("/") ? dir : `${dir}/`);

/** The deny list on an absolute path. In the chat's own folder it holds from there down, the project's own top-level
    `.sova` let in: what the user called the folder (`token-shop`) says nothing about its files, unless it is a
    credential folder or lies in one. Anywhere else (`folder` null too) it holds on the whole path. */
function denied(path: string, folder: string | null): boolean {
  if (folder === null || !within(folder, path)) return deniedPath(path);
  return inCredentialFolder(folder) || deniedPath(relative(folder, path), { sovaOk: true });
}

/** Whether some part of `path` is a link whose target isn't there: said as any other link out, never as "gone". */
function brokenLink(path: string): boolean {
  for (let at = path; at !== dirname(at); at = dirname(at)) {
    let link = false;
    try {
      link = lstatSync(at).isSymbolicLink();
    } catch {
      continue;
    }
    if (!link) return false;
    try {
      realpathSync(at);
      return false;
    } catch {
      return true;
    }
  }
  return false;
}

/** Where `path` really leads, or null when a link takes it to a file the chat didn't use. In the chat's folder every
    link must stay inside it; elsewhere a linked folder is followed (the path names it) but the file itself must not be
    a link. Either way a link to a file the chat used too is fine. */
function followed(path: string, used: ReadonlySet<string>, cwd: string): string | null {
  if (brokenLink(path)) return null;
  const real = canonicalDeep(path);
  if (real === path) return real;
  const root = canonicalDeep(cwd);
  if (within(cwd, path) ? within(root, real) : real === join(canonicalDeep(dirname(path)), path.slice(path.lastIndexOf("/") + 1))) return real;
  if (within(root, real)) return real;
  for (const u of used) if (u !== path && (u === real || canonicalDeep(u) === real)) return real;
  return null;
}

export interface SessionFileDeps {
  home?: string;
  /** Between the checks and the open (tests swap the file here). */
  beforeOpen?: () => void;
}

/** One document's text, or why not. `cwd` is the session header's folder, `branch` its active branch. */
export function readSessionFile(file: string, cwd: string | null, branch: readonly HEntry[], deps: SessionFileDeps = {}): SessionFileResult {
  const home = deps.home ?? homedir();
  if (file.includes("\0") || file.split("/").includes("..")) return no(400, REFUSED.path);
  if (cwd === null) return no(409, REFUSED.folder);
  const where = plan(cwd);
  if (where.kind === "remote") return no(409, REFUSED.remote);
  if (where.kind === "refuse") return no(409, REFUSED.folder);
  const at = documentPath(file, cwd);
  if (!at) return no(400, REFUSED.path);
  const path = spelled(at, home);

  const used = usedDocuments(branch, cwd, home);
  if (!used.has(path)) return no(404, REFUSED.notUsed);
  if (documentKind(path) !== "text") return no(415, REFUSED.kind);
  if (denied(path, cwd)) return no(403, REFUSED.denied);

  const real = followed(path, used, cwd);
  if (real === null) return no(403, REFUSED.link);
  // Judged by its own folder only when it was written there: a link never makes a strict case a lenient one.
  if (denied(real, within(cwd, path) ? canonicalDeep(cwd) : null)) return no(403, REFUSED.denied);
  if (documentKind(real) !== "text") return no(403, REFUSED.link);

  deps.beforeOpen?.();
  let fd: number;
  try {
    // Never through a link made since, and never waiting on a pipe.
    fd = openSync(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return no(404, REFUSED.gone);
    if (code === "ELOOP") return no(403, REFUSED.link);
    if (code === "EACCES" || code === "EPERM") return no(403, REFUSED.unreadable);
    return no(415, REFUSED.notFile);
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return no(415, REFUSED.notFile);
    if (!stillThere(real, st)) return no(403, REFUSED.link);
    // A second name for the same file may be a secret's, as the code reader holds.
    if (st.nlink > 1) return no(403, REFUSED.link);
    const bytes = readUpTo(fd, SETUP_FILE_MAX_BYTES + 1);
    if (st.size > SETUP_FILE_MAX_BYTES || bytes.length > SETUP_FILE_MAX_BYTES) return no(413, REFUSED.tooBig);
    if (bytes.includes(0)) return no(415, REFUSED.binary);
    return { ok: true, file: { path, text: maskSecrets(bytes.toString("utf8")) } };
  } catch {
    return no(403, REFUSED.unreadable);
  } finally {
    closeSync(fd);
  }
}

/** Whether the open file is the one `real` still names, reached through no link. */
function stillThere(real: string, open: Stats): boolean {
  try {
    const now = lstatSync(real);
    return realpathSync(real) === real && now.dev === open.dev && now.ino === open.ino;
  } catch {
    return false;
  }
}

/** At most `max` bytes, however much the file grew since it was measured. */
function readUpTo(fd: number, max: number): Buffer {
  const buf = Buffer.alloc(max);
  let n = 0;
  while (n < max) {
    const got = readSync(fd, buf, n, max - n, null);
    if (got === 0) break;
    n += got;
  }
  return buf.subarray(0, n);
}
