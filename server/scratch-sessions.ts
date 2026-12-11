// Scratch sessions (SessionSummary.scratch): the mark a chat gets when it is started as one, and the empty folder of
// Sova's own it runs in. Harness-neutral: Sova's own store, never an entry in the conversation.
//
// The mark is set at creation (POST /api/sessions { scratch: true }) and copied to a fork; nothing else sets or clears
// it while the chat exists: a scratch session never becomes an ordinary one, nor an ordinary one scratch. Its Delete
// (server/sessions-index.ts deleteScratchSession) drops it.
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { agentRoot, stateRoot } from "./state-root";
import { ACCOUNTS_DIR_NAME, defaultClaudeDir } from "../pi-config/extensions/claude-code/accounts.ts";
import { listBridgeSessionRecords } from "../pi-config/extensions/claude-code/provider/session-records.ts";
import { readStore, writeJsonStore } from "./state-file";
import { ownStoreWrite, sessionIdsChanged } from "./list-generation";
import { homesGeneration, splitOutSet, withHomeSet } from "./chat-homes/records";
import { parseIdList } from "./archived-sessions";

/** Chats without a home keep their mark in this server-wide list of ids. Read per call: the state root moves in tests. */
const scratchFile = () => join(stateRoot(), "scratch-sessions.json");
/** A chat with a home keeps its mark in `<home>/chat/meta.json` under this field (server/chat-homes/records.ts). */
const FIELD = "scratch-sessions.json";

function loadFile(file: string): Set<string> {
  const r = readStore(file, parseIdList, { label: "scratch marks" });
  return r.state === "ok" ? r.value : new Set();
}
const load = (file: string): Set<string> => withHomeSet(loadFile(file), "meta", FIELD);

function stamp(file: string): string {
  try {
    const st = statSync(file);
    return `${st.ino}:${st.size}:${st.mtimeMs}`;
  } catch {
    return "";
  }
}

/** As archived-sessions.ts: a read trusts the set for a second without a stat, then re-reads a file another process changed. */
const CHECK_MS = 1000;
let cache: { file: string; stamp: string; checked: number; gen: number; ids: Set<string> } | null = null;

function current(): Set<string> {
  const file = scratchFile();
  const now = Date.now();
  const gen = homesGeneration();
  if (cache && cache.file === file && cache.gen === gen && now - cache.checked < CHECK_MS) return cache.ids;
  const s = stamp(file);
  if (cache && cache.file === file && cache.gen === gen && cache.stamp === s) {
    cache.checked = now;
    return cache.ids;
  }
  const ids = load(file);
  cache = { file, stamp: s, checked: now, gen: homesGeneration(), ids };
  return ids;
}

export function isScratch(id: string): boolean {
  return current().has(id);
}

/** Every scratch session's id (Delete All). */
export function scratchIds(): string[] {
  return [...current()];
}

/** Set or clear one id's mark: the home's write, then the file's; the cache only after both (a throw keeps the old marks). */
function setScratch(id: string, on: boolean): void {
  const file = scratchFile();
  const next = load(file);
  if (on ? next.has(id) : !next.has(id)) {
    cache = { file, stamp: stamp(file), checked: Date.now(), gen: homesGeneration(), ids: next };
    return;
  }
  if (on) next.add(id);
  else next.delete(id);
  const { legacy, legacyChanged } = splitOutSet(next, "meta", FIELD, id);
  if (legacyChanged) ownStoreWrite(file, () => writeJsonStore(file, [...legacy]));
  cache = { file, stamp: stamp(file), checked: Date.now(), gen: homesGeneration(), ids: next };
  sessionIdsChanged([id]);
}

/** Mark a chat scratch, at its creation or its fork's. Throws when the mark couldn't be saved: the caller undoes the start. */
export function markScratch(id: string): void {
  setScratch(id, true);
}

/** A deleted chat's mark goes; a save that fails is logged, never failing the rest of the delete (the file is gone already). */
export function forgetScratch(id: string): void {
  try {
    setScratch(id, false);
  } catch (err) {
    console.warn(`[scratch-sessions] ${id}: its scratch mark was not cleared: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Where every scratch session's folder is: one empty folder each, `<stateRoot>/scratch/<uuid>`. */
export const scratchRoot = (): string => join(stateRoot(), "scratch");

/** A fresh, empty folder for a new scratch session to run in. */
export function makeScratchFolder(): string {
  const dir = join(scratchRoot(), randomUUID());
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

/** Whether `cwd` is one of the scratch folders themselves (a direct child of the scratch root), never anything else. */
export function isScratchFolder(cwd: string): boolean {
  if (!cwd) return false;
  const root = scratchRoot();
  const parent = dirname(resolve(cwd));
  return parent === resolve(root) || dirname(real(cwd)) === real(root);
}

/**
 * Remove a deleted scratch session's folder: only a folder directly under the scratch root, never anything else. The
 * caller checked that no other chat still runs there (a fork shares its source's folder). False when nothing was removed.
 */
export function removeScratchFolder(cwd: string): boolean {
  if (!isScratchFolder(cwd)) return false;
  try {
    rmSync(cwd, { recursive: true, force: true });
    return true;
  } catch (err) {
    console.warn(`[scratch-sessions] its folder ${cwd} could not be removed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** Every Claude Code config directory a chat's conversation may be copied into: Claude Code's own, and each added
    login's under `<agent dir>/claude-accounts/`, by what is on disk (a login removed since keeps its folder's files). */
export function claudeConfigDirs(env: NodeJS.ProcessEnv = process.env, agentDir: string = agentRoot()): string[] {
  const dirs = [defaultClaudeDir(env, agentDir)];
  const logins = join(agentDir, ACCOUNTS_DIR_NAME);
  try {
    for (const d of readdirSync(logins, { withFileTypes: true })) if (d.isDirectory()) dirs.push(join(logins, d.name));
  } catch {
    // no added logins
  }
  return dirs;
}

/**
 * Remove Claude Code's own on-disk copy of one conversation: the records the claude-code provider's bridge made for
 * session `id`, whose names are derived from that id alone (never another session's), with the folder of the same
 * name the CLI keeps beside one, in every login's config directory. Looked for under `cwd`'s project directory (as
 * given and as resolved). A deleted scratch session calls it for its own id and each of its helpers' ids, with the
 * scratch session's folder (server/sessions-index.ts dropScratchRest). How many records went.
 */
export function removeClaudeCodeCopy(id: string, cwd: string, configDirs: readonly string[] = claudeConfigDirs()): number {
  const cwds = [...new Set([resolve(cwd), real(cwd)])];
  const seen = new Set<string>();
  let n = 0;
  for (const dir of configDirs) {
    const projectsRoot = join(dir, "projects");
    if (!existsSync(projectsRoot)) continue;
    for (const c of cwds) {
      for (const r of listBridgeSessionRecords(id, { cwd: c, projectsRoot })) {
        // A login's `projects` may be a link to Claude Code's own: one file, removed once.
        const key = real(r.file);
        if (seen.has(key)) continue;
        seen.add(key);
        try {
          rmSync(r.file, { force: true });
          rmSync(join(dirname(r.file), r.sessionId), { recursive: true, force: true });
          n++;
        } catch (err) {
          console.warn(`[scratch-sessions] ${id}: Claude Code's copy ${r.file} could not be removed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }
  return n;
}
