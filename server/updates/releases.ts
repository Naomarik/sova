import type { UpdateCheckResult, UpdateRelease, UpdateTarget } from "../../shared/protocol";
import {
  branchMismatch,
  changelogSection,
  changelogSections,
  compareVersions,
  describeRunning,
  fetchPrivate,
  githubWebOf,
  isWithdrawn,
  lsRemoteArgs,
  parseLsRemote,
  releasesOf,
  sourceRef,
  withdrawnNote,
  WITHDRAWN_PREFIX,
  type CheckInput,
  type CheckOutcome,
} from "./check";
import { firstLine, type Git } from "./git";
import type { InstallInfo } from "./install-kind";
import { installerArgs } from "./runner";

/**
 * "A specific release": the releases a copy may hold, which of them its upgrade can install, and the check of a held
 * release (on it, behind it, ahead of it, or the held release withdrawn). Sova never moves on its own here: going back is
 * offered to an installed copy only, behind a confirm of its own.
 */

/** How many installable releases the Release dropdown lists. */
export const LIST_SIZE = 10;

/** Going back on a developer copy: the line the section shows instead of Go Back. */
export const DEVELOPER_BACK = "This is a developer copy, so it goes back with git, not from here.";

/** The line an older release's server/updates/state.ts carries when it knows "A specific release" (state.ts keeps it). */
export const HOLD_MARKER = "updates-source-kinds: stable master branch release";

/** The flags this copy's upgrade passes its target's install.sh, or null when no installer runs (a developer or check-only copy). */
export function upgradeFlags(info: Pick<InstallInfo, "kind" | "unit" | "installPort" | "noExtensions" | "noAppEntry">): string[] | null {
  if (info.kind !== "installer") return null;
  return installerArgs({ script: "", dir: "", binDir: "", installPort: info.installPort, service: !!info.unit, noExtensions: info.noExtensions, noAppEntry: info.noAppEntry }).filter((a) => a.startsWith("--"));
}

/** Whether install.sh's argument loop has a case for `flag` (`--no-app-entry) …`, `--port|-p) …`). */
export const takesFlag = (script: string, flag: string): boolean => new RegExp(`(?:^|[\\s|(])${flag.replace(/[^A-Za-z0-9]/g, "\\$&")}[|)]`, "m").test(script);

/**
 * Why `label`'s own install.sh can't run this copy's upgrade, or null when it can: it must keep the version that runs
 * (SOVA_KEEP_PREVIOUS) and take every flag the upgrade passes, since install.sh stops at an argument it doesn't know.
 */
export function installerRefusal(script: string, flags: string[], label: string): string | null {
  if (!script.includes("SOVA_KEEP_PREVIOUS")) return `${label}'s installer can't keep the version that runs, so we won't start it.`;
  const missing = flags.filter((f) => !takesFlag(script, f));
  if (missing.length > 0) return `${label}'s installer doesn't take ${missing.join(", ")}, which this copy's upgrade passes, so we won't start it.`;
  return null;
}

/** Whether this copy's upgrade can install the release at `sha` (its objects fetched); always, with no installer. */
async function installable(git: Git, sha: string, flags: string[] | null): Promise<boolean> {
  if (!flags) return true;
  const script = await git(["show", `${sha}:scripts/install.sh`]);
  return script.code === 0 && installerRefusal(script.stdout, flags, "") === null;
}

/** The running/older marks of a listed release against what runs now. */
export function markRelease(r: UpdateRelease, head: string | null, baseVersion: string | null): UpdateRelease {
  const running = !!head && r.sha === head;
  const c = baseVersion ? compareVersions(r.tag, baseVersion) : 1;
  return { ...r, running, older: !running && (c < 0 || (c === 0 && !!head)) };
}

/** Each release's date: its CHANGELOG.md heading's at the newest release, else its tag's. */
async function releaseDates(git: Git, newest: string | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const tags = await git(["for-each-ref", "--format=%(refname:strip=3)%09%(creatordate:short)", "refs/sova-updates/tags/"]);
  if (tags.code === 0) {
    for (const line of tags.stdout.split("\n")) {
      const [tag, date] = line.trim().split("\t");
      if (tag && date) out.set(tag, date);
    }
  }
  if (newest) {
    const log = await git(["show", `${newest}:CHANGELOG.md`]);
    if (log.code === 0) {
      for (const s of changelogSections(log.stdout)) {
        const d = /\d{4}-\d{2}-\d{2}/.exec(s.heading.slice(s.version.length + 3))?.[0];
        if (d) out.set(s.version, d);
      }
    }
  }
  return out;
}

export interface ListInput {
  git: Git;
  repo: string;
  /** `git ls-remote` of the releases and withdrawn markers (their objects fetched). */
  refs: Map<string, string>;
  flags: string[] | null;
  head: string | null;
  baseVersion: string | null;
  /** The held release: listed even when it fell out of the newest ones. */
  held: string | null;
}

/** The newest LIST_SIZE releases this copy's upgrade can install, newest first, marked; the held one after them when it isn't among them. */
export async function listReleases(i: ListInput): Promise<UpdateRelease[]> {
  const all = releasesOf(i.refs);
  // The newest mark is the newest release that isn't withdrawn; the dates come from the newest release's changelog.
  const newest = all.find(([t]) => !isWithdrawn(i.refs, t))?.[0] ?? null;
  const dates = await releaseDates(i.git, all[0]?.[1] ?? null);
  const web = githubWebOf(i.repo);
  const entry = async (tag: string, sha: string): Promise<UpdateRelease> =>
    markRelease(
      {
        tag,
        sha,
        date: dates.get(tag) ?? null,
        newest: tag === newest,
        running: false,
        older: false,
        withdrawn: isWithdrawn(i.refs, tag) ? await withdrawnNote(i.git, tag) : null,
        notesUrl: web ? `${web}/blob/${tag}/CHANGELOG.md` : null,
      },
      i.head,
      i.baseVersion,
    );
  const out: UpdateRelease[] = [];
  for (const [tag, sha] of all) {
    if (out.length >= LIST_SIZE) break;
    if (await installable(i.git, sha, i.flags)) out.push(await entry(tag, sha));
  }
  const heldSha = i.held ? i.refs.get(`refs/tags/${i.held}`) : undefined;
  if (i.held && heldSha && !out.some((r) => r.tag === i.held)) out.push(await entry(i.held, heldSha));
  return out;
}

/** `ls-remote` of every release and withdrawn marker, then their objects fetched: what listReleases reads. */
export async function fetchReleases(git: Git, repo: string): Promise<Map<string, string>> {
  const ls = await git(["ls-remote", repo, "refs/tags/v*", `refs/tags/${WITHDRAWN_PREFIX}*`], { timeoutMs: 60_000 });
  if (ls.code !== 0) throw new Error(`Couldn't reach Sova's repository: ${firstLine(ls)}.`);
  await fetchPrivate(git, repo, null);
  return parseLsRemote(ls.stdout);
}

/** The release `tag` at `sha` as an offer: its newest commit's subject and its notes (its objects fetched). */
async function targetOf(git: Git, repo: string, tag: string, sha: string): Promise<UpdateTarget> {
  const target: UpdateTarget = { sha, label: tag, version: tag, count: null, subject: null, notes: null, notesUrl: null };
  const subject = await git(["log", "-1", "--format=%s", sha]);
  if (subject.code === 0) target.subject = subject.stdout.trim() || null;
  const log = await git(["show", `${sha}:CHANGELOG.md`]);
  if (log.code === 0) target.notes = changelogSection(log.stdout, tag);
  const web = githubWebOf(repo);
  if (web) target.notesUrl = `${web}/blob/${tag}/CHANGELOG.md`;
  return target;
}

/** Whether the release at `sha` knows "A specific release" (else, once there, Update from shows Stable again). */
async function knowsHold(git: Git, sha: string): Promise<boolean> {
  const r = await git(["show", `${sha}:server/updates/state.ts`]);
  return r.code === 0 && r.stdout.includes(HOLD_MARKER);
}

/**
 * The check of a held release (`source.kind === "release"`): up to date on it (naming a newer release, never offering
 * it), behind it (available), ahead of it (back: going back, offered on an installed copy only), or the held release
 * withdrawn (hold-withdrawn: the newest release that isn't, as a move; never automatic). `flags`: this copy's
 * upgradeFlags, which a move's installer must take.
 */
export async function checkHeldRelease(input: CheckInput & { flags: string[] | null }): Promise<CheckOutcome> {
  const { git, repo, source, head } = input;
  if (source.kind !== "release") throw new Error("checkHeldRelease checks a held release.");
  const tag = source.tag;
  const ls = await git(lsRemoteArgs(repo, source), { timeoutMs: 60_000 });
  if (ls.code !== 0) throw new Error(`Couldn't reach Sova's repository: ${firstLine(ls)}.`);
  const refs = parseLsRemote(ls.stdout);
  const sha = refs.get(sourceRef(source));
  if (!sha) throw new Error(`Sova's repository has no release ${tag}.`);
  const all = releasesOf(refs);
  const isAncestor = async (a: string, b: string) => (await git(["merge-base", "--is-ancestor", a, b])).code === 0;

  if (isWithdrawn(refs, tag)) {
    await fetchPrivate(git, repo, null);
    const w = await withdrawnNote(git, tag);
    let move: [string, string] | null = null;
    for (const r of all) {
      if (r[0] === tag || isWithdrawn(refs, r[0])) continue;
      if (await installable(git, r[1], input.flags)) {
        move = r;
        break;
      }
    }
    const runs = !!move && move[1] === head;
    // Only a move forward is offered here: going back to it is chosen under Update from, behind going back's own confirm.
    let older = false;
    if (move && !runs) {
      const base = (await describeRunning(git, refs)).baseVersion;
      older = (await isAncestor(move[1], head)) || (!!base && compareVersions(move[0], base) <= 0);
    }
    const target = move && !runs && !older ? await targetOf(git, repo, move[0], move[1]) : null;
    const next = target
      ? `${target.label} is the newest release you can move to.`
      : runs
        ? `You run ${move![0]}, the newest release; choose it under Update from to hold it.`
        : older
          ? `${move![0]} is the newest release that isn't; choose it under Update from to go back to it.`
          : "There's no other release to move to yet.";
    return { result: { state: "hold-withdrawn", tag, why: w.why, at: w.at, target, message: `${tag} was withdrawn: ${w.why}. ${next}` }, refs };
  }

  if (sha === head) {
    const newest = all.find(([t]) => !isWithdrawn(refs, t))?.[0];
    return { result: { state: "up-to-date", ...(newest && compareVersions(newest, tag) > 0 ? { newest } : {}) }, refs };
  }
  const wrong = input.kind === "developer" ? branchMismatch(source, input.branch) : null;
  if (wrong) return { result: { state: "diverged", target: { sha, label: tag, version: tag, count: null, subject: null, notes: null, notesUrl: null }, message: wrong }, refs };

  await fetchPrivate(git, repo, sourceRef(source));
  const target = await targetOf(git, repo, tag, sha);
  if (await isAncestor(head, sha)) {
    const n = await git(["rev-list", "--count", `${head}..${sha}`]);
    target.count = n.code === 0 ? Number(n.stdout.trim()) : null;
    return { result: { state: "available", target }, refs };
  }
  const running = await describeRunning(git, refs);
  const base = running.baseVersion;
  if ((await isAncestor(sha, head)) || (base && compareVersions(base, tag) >= 0)) {
    const leaving = all.map(([t]) => t).filter((t) => compareVersions(t, tag) > 0 && (!base || compareVersions(t, base) <= 0));
    const on = running.version ?? base ?? head.slice(0, 7);
    const message = input.kind === "installer" ? `You're on ${on}, newer than ${tag}, the release you chose.` : DEVELOPER_BACK;
    return { result: { state: "back", target, leaving, predates: !(await knowsHold(git, sha)), message }, refs };
  }
  const message: string =
    input.kind === "installer"
      ? `This copy isn't on ${tag}'s history (you installed another branch). Upgrading installs ${tag} as it is.`
      : `Your copy's ${input.branch ? `branch ${input.branch}` : "commit"} isn't part of ${tag}'s history, so we won't move it.`;
  const result: UpdateCheckResult = { state: "diverged", target, message };
  return { result, refs };
}
