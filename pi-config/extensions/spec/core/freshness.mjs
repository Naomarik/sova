// How stale a promise is (§tools.spec/freshness): its own words against its own code, dated from Git history one
// promise at a time. A claim file's date would make an untouched neighbour look as new as the promise a commit did
// change, so the walk dates each declaration by its own lines — `git blame` reads a file's whole history in one pass and
// says which commit last wrote each line — and compares that with the commits that changed the files its record lists
// and with the commits that re-pointed its code list (its record file's versions, compared by value). Nothing is
// written, and a tree without Git answers `unknown`, never `current`: an undatable promise is a reading, never a failure.
import { spawnSync } from "node:child_process";

export const CURRENT = "current";
export const OUT_OF_DATE = "out of date";
export const UNKNOWN = "unknown";
const WORST_SHOWN = 10;
const MAX_BUFFER = 256 * 1024 * 1024;
const ZERO = /^0+$/;
const gitEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" });

function git(root, args) {
  const r = spawnSync("git", ["-c", "core.fsmonitor=false", "--no-optional-locks", "-C", root, ...args],
    { shell: false, maxBuffer: MAX_BUFFER, stdio: ["ignore", "pipe", "pipe"], env: gitEnv() });
  if (r.error || r.status !== 0) return null;
  return r.stdout.toString("utf8");
}

/** Every commit's place in Git's own topological order (descendants before ancestors): Map(sha → index). */
function rankOf(root) {
  const text = git(root, ["rev-list", "--topo-order", "--all"]);
  if (text === null) return null;
  const out = new Map();
  text.split("\n").forEach((commit, i) => { if (commit) out.set(commit, i); });
  return out;
}

/** Which commit last wrote each line of `file` in the working tree: one `git blame` per file, `[sha per line]` or null
    when the file has no committed history (a new, untracked claim file). An uncommitted line carries Git's zero id. */
function blameOf(root, file) {
  const text = git(root, ["blame", "--porcelain", "--", file]);
  if (text === null) return null;
  const lines = [];
  let current = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("\t")) { lines.push(current); continue; }
    const m = /^([0-9a-f]{40,64}) \d+ \d+(?: \d+)?$/.exec(line);
    if (m) current = m[1];
  }
  return lines;
}

/** The commits that touched any of `paths` (root-relative), each with those of them it changed: [{commit, files:Set}].
    One walk over the whole history, filtered here: a pathspec of thousands of files makes Git diff every commit
    against every one of them, which costs minutes, where the plain list costs one pass. */
function history(root, paths) {
  const prefix = git(root, ["rev-parse", "--show-prefix"])?.trim() ?? "";
  const want = new Set(paths.map((p) => `${prefix}${p}`));
  const text = git(root, ["log", "--format=%x01%H", "--name-only", "--no-renames"]);
  if (text === null) return null;
  const byCommit = new Map();
  let cur = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("\x01")) {
      const commit = line.slice(1).trim();
      if (!byCommit.has(commit)) byCommit.set(commit, { commit, files: new Set() });
      cur = byCommit.get(commit);
    } else if (line && cur && want.has(line)) cur.files.add(line.slice(prefix.length));
  }
  return [...byCommit.values()];
}

/** A batched `git cat-file --batch`: Map(`<rev>:<path>` → text | null) over the spec, newest first. */
function blobs(root, specs) {
  const out = new Map();
  if (!specs.length) return out;
  const r = spawnSync("git", ["-c", "core.fsmonitor=false", "--no-optional-locks", "-C", root, "cat-file", "--batch"],
    { shell: false, input: specs.map((x) => `${x}\n`).join(""), maxBuffer: MAX_BUFFER, stdio: ["pipe", "pipe", "pipe"], env: gitEnv() });
  if (r.error || r.status !== 0) return out;
  const buf = r.stdout;
  let at = 0;
  for (const spec of specs) {
    const nl = buf.indexOf(10, at);
    if (nl < 0) break;
    const head = buf.subarray(at, nl).toString("utf8").split(" ");
    at = nl + 1;
    if (head.length < 3 || head[1] === "missing") { out.set(spec, null); continue; }
    const size = Number(head[2]);
    if (!Number.isSafeInteger(size) || size < 0) break;
    out.set(spec, head[1] === "blob" ? buf.subarray(at, at + size).toString("utf8") : null);
    at += size + 1;
  }
  return out;
}

/** A record file's text as {§id → its code list as written}, for the re-point comparison. */
function codesOf(text) {
  const out = new Map();
  let j;
  try { j = JSON.parse(text); } catch { return out; }
  if (!j || typeof j !== "object" || Array.isArray(j)) return out;
  for (const [id, rec] of Object.entries(j)) if (id.startsWith("§") && rec && typeof rec === "object") out.set(id, JSON.stringify(rec.code ?? null));
  return out;
}

const newestOf = (shas, rank) => {
  let best = null;
  for (const sha of shas) {
    if (!sha || ZERO.test(sha)) continue;
    const at = rank.get(sha);
    if (at === undefined) continue;
    if (best === null || at < rank.get(best)) best = sha;
  }
  return best;
};

/**
 * The reading for every promise in view.
 *   claims: Map(§id → {file (root-relative claim file), lines: [first, last] (1-based, the passage `read` returns)})
 *   code:   Map(§id → [root-relative code paths]) — the record's own list
 *   recordFile: Map(§id → root-relative file the record lives in)
 * → {byId: Map(§id → {state, reason?, commits?}), counts: {current, outOfDate, unknown}, worst: [{id, reason, commits}]}
 */
export function freshnessReading(root, { claims, code, recordFile }) {
  const ids = [...claims.keys()];
  const all = (state) => ({ byId: new Map(ids.map((id) => [id, { state }])), counts: tally(ids.map(() => state)), worst: [] });
  if (!ids.length) return { byId: new Map(), counts: { current: 0, outOfDate: 0, unknown: 0 }, worst: [] };
  if (git(root, ["rev-parse", "--is-inside-work-tree"])?.trim() !== "true") return all(UNKNOWN);
  const rank = rankOf(root);
  if (!rank) return all(UNKNOWN);

  // The newest commit that changed each promise's own words: the newest of its own lines, never its file's.
  const blamed = new Map();
  const blame = (file) => (blamed.has(file) ? blamed.get(file) : (blamed.set(file, blameOf(root, file)), blamed.get(file)));
  const wordsAt = new Map();
  for (const id of ids) {
    const c = claims.get(id), lines = blame(c.file);
    if (!lines) { wordsAt.set(id, null); continue; }
    const own = [];
    let held = true;
    for (let i = c.lines[0] - 1; i < c.lines[1]; i++) {
      const sha = lines[i];
      if (!sha || ZERO.test(sha)) { held = false; break; } // a line only the working tree holds: no commit is its date
      own.push(sha);
    }
    wordsAt.set(id, held ? newestOf(own, rank) : null);
  }

  // The commits that changed the files the promises list, and the ones that re-pointed a code list.
  const datable = ids.filter((id) => wordsAt.get(id));
  const codeFiles = [...new Set(datable.flatMap((id) => code.get(id) ?? []))];
  const recordFiles = [...new Set(datable.map((id) => recordFile.get(id)).filter(Boolean))];
  const walked = codeFiles.length || recordFiles.length ? history(root, [...codeFiles, ...recordFiles]) : [];
  if (walked === null) return all(UNKNOWN);
  const touches = new Map();
  for (const c of walked) for (const f of c.files) touches.set(f, [...(touches.get(f) ?? []), c.commit]);
  // The commits that re-pointed a promise's code list: its record file's own versions, newest first, each read once, by
  // value — a commit that rewrote the file but kept the same list has re-pointed nothing.
  const listAt = new Map();
  const byRecord = new Map();
  for (const id of datable) {
    const file = recordFile.get(id);
    if (!file) continue;
    if (!byRecord.has(file)) byRecord.set(file, []);
    byRecord.get(file).push(id);
  }
  for (const [file, own] of byRecord) {
    // Only versions after the oldest of these promises' own words can re-point a list they read now.
    const since = Math.max(...own.map((id) => rank.get(wordsAt.get(id))));
    const versions = (touches.get(file) ?? []).filter((c) => rank.get(c) < since);
    if (versions.length < 2) continue;
    const text = blobs(root, versions.map((c) => `${c}:${file}`));
    let newer = null; // {commit, codes}
    for (const commit of versions) {
      const body = text.get(`${commit}:${file}`);
      if (body == null) continue;
      const codes = codesOf(body);
      // Every re-point counts, not only the newest: each version is compared with the one before it.
      if (newer) for (const [id, list] of newer.codes) {
        if (!own.includes(id) || !codes.has(id) || codes.get(id) === list) continue;
        if (!(listAt.get(id) ?? []).includes(newer.commit)) listAt.set(id, [...(listAt.get(id) ?? []), newer.commit]);
      }
      newer = { commit, codes };
    }
  }

  const readings = new Map();
  for (const id of ids) {
    const words = wordsAt.get(id);
    if (!words) { readings.set(id, { state: UNKNOWN }); continue; }
    const at = rank.get(words), files = code.get(id) ?? [];
    // A file whose history holds no commit can't be dated: the promise is unknown, never current.
    if (files.some((f) => !touches.get(f))) { readings.set(id, { state: UNKNOWN }); continue; }
    const moved = files.flatMap((f) => touches.get(f) ?? []).filter((c) => rank.get(c) < at);
    const repointed = (listAt.get(id) ?? []).filter((c) => rank.get(c) < at);
    const commits = new Set([...moved, ...repointed]).size;
    if (!commits) { readings.set(id, { state: CURRENT }); continue; }
    readings.set(id, { state: OUT_OF_DATE, reason: moved.length ? "code moved" : "code list re-pointed", commits });
  }
  const counts = tally(ids.map((id) => readings.get(id).state));
  const worst = ids.filter((id) => readings.get(id).state === OUT_OF_DATE)
    .map((id) => ({ id, reason: readings.get(id).reason, commits: readings.get(id).commits }))
    .sort((a, b) => b.commits - a.commits || (a.id < b.id ? -1 : 1)).slice(0, WORST_SHOWN);
  return { byId: readings, counts, worst };
}

const tally = (states) => ({
  current: states.filter((s) => s === CURRENT).length,
  outOfDate: states.filter((s) => s === OUT_OF_DATE).length,
  unknown: states.filter((s) => s === UNKNOWN).length,
});

/** The counts' one line, as `check` and `map` print them. */
export const freshnessText = (counts) => `freshness: ${counts.current} current · ${counts.outOfDate} out of date · ${counts.unknown} unknown`;
