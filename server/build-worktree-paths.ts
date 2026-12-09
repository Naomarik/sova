import { join } from "node:path";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { stateRoot } from "./state-root";

/**
 * Where each adopted build's worktree is on this host (a `later` coding session's, made by its session's own
 * `worktree` tool): `<state root>/build-worktrees.json` `{version: 1, paths: {<session id>: {branch, path}}}`.
 * The tool records it in the session's file; finding it there means reading the whole conversation, so it is read
 * once, when the build adopts the worktree (or the first time an older build is located), and remembered here,
 * across restarts. Host-local, like every worktree path: never in the build's statechart, which other hosts read.
 * A path holds for its branch only: a build whose branch is another one is located again.
 */

export const buildWorktreesFile = (): string => join(stateRoot(), "build-worktrees.json");

const VERSION = 1;
type Paths = Record<string, { branch: string; path: string }>;

export function parseBuildWorktrees(v: unknown): StoreParse<Paths> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, why: "not an object" };
  const r = v as Record<string, unknown>;
  if (typeof r.version === "number" && r.version > VERSION) return { ok: false, newer: true, why: `version ${r.version}; this Sova reads ${VERSION}` };
  if (r.version !== VERSION || !r.paths || typeof r.paths !== "object" || Array.isArray(r.paths)) return { ok: false, why: "not a build worktrees file" };
  const out: Paths = {};
  let dropped = 0;
  for (const [id, e] of Object.entries(r.paths as Record<string, unknown>)) {
    const x = e as Record<string, unknown> | null;
    if (x && typeof x.branch === "string" && x.branch && typeof x.path === "string" && x.path) out[id] = { branch: x.branch, path: x.path };
    else dropped++;
  }
  return { ok: true, value: out, dropped };
}

/** The file read once per state root (the tests move it), then kept in memory: only this process writes it. */
let held: { file: string; paths: Paths } | null = null;
const pathsNow = (): { file: string; paths: Paths } => {
  const file = buildWorktreesFile();
  if (held?.file !== file) {
    const r = readStore(file, parseBuildWorktrees, { label: "build worktrees" });
    held = { file, paths: r.state === "ok" ? { ...r.value } : {} };
  }
  return held;
};

/** The remembered worktree of the build `sessionId` on `branch`, or undefined. */
export function rememberedBuildWorktree(sessionId: string, branch: string): string | undefined {
  const e = pathsNow().paths[sessionId];
  return e && e.branch === branch ? e.path : undefined;
}

/** Remember it (written at once; a failed write leaves it in memory, and the next start finds it again by reading). */
export function rememberBuildWorktree(sessionId: string, branch: string, path: string): void {
  const h = pathsNow();
  const e = h.paths[sessionId];
  if (e && e.branch === branch && e.path === path) return;
  h.paths[sessionId] = { branch, path };
  try {
    writeJsonStore(h.file, { version: VERSION, paths: h.paths });
  } catch (err) {
    console.warn(`[build] the worktree of ${sessionId} was not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Forget every build `keep` no longer knows (its session, or its project, is gone), in one write; what it forgot.
    Nothing is written when nothing goes. */
export function forgetBuildWorktrees(keep: (sessionId: string) => boolean): string[] {
  const h = pathsNow();
  const gone = Object.keys(h.paths).filter((id) => !keep(id));
  if (!gone.length) return gone;
  for (const id of gone) delete h.paths[id];
  try {
    writeJsonStore(h.file, { version: VERSION, paths: h.paths });
  } catch (err) {
    console.warn(`[build] the build worktrees file was not pruned: ${err instanceof Error ? err.message : String(err)}`);
  }
  return gone;
}

/** Tests: read the file again. */
export function resetBuildWorktreesForTest(): void {
  held = null;
}
