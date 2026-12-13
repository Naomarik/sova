// How stale a promise is (§tools.spec/freshness): its own words against its own code, dated from Git history one
// promise at a time. A claim file's date would make an untouched neighbour look as new as the promise a commit did
// change, so every declaration is dated by its own lines and never by its file.
//
// Which commit last wrote a line is asked of one `git log --first-parent -p --unified=0` walk, whose hunks are
// replayed backwards onto the committed text: each commit's patch is against the version the one before it in the walk
// left, so the chain is exact, and one walk serves every promise in view where a `git blame` per claim file would be a
// process per file. It dates a change at the commit that brought it into the first-parent history (a merged branch's
// change at the merge), which is the newest commit that changed those words all the same.
//
// The same walk dates the code: a promise's `code` list was re-pointed by a commit that wrote its record's code lines
// (or deleted lines among them), and the value at that commit is compared with the version before it — so a commit that
// rewrites a record without changing the list re-points nothing. The files a promise's record lists are dated from one
// `--name-only` walk over the history, filtered here.
//
// Nothing is written, and a tree without Git answers `unknown`, never `current`: an undatable promise is a reading,
// never a failure. The walk reads commits only: words or files changed in the working tree and not committed are not a
// date (the committed text is what is dated), and a promise whose committed claim file has no such declaration is
// unknown.
import { spawnSync } from "node:child_process";
import { recordsIn } from "./layout.mjs";

export const CURRENT = "current";
export const OUT_OF_DATE = "out of date";
export const UNKNOWN = "unknown";
const WORST_SHOWN = 10;
// Files in view above this many: the walk covers the caller's whole claims tree rather than naming each file, so Git
// does not diff every commit against a long pathspec.
const FILE_MAX = 48;
const MAX_BUFFER = 512 * 1024 * 1024;
const gitEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" });

function git(root, args, input) {
  const r = spawnSync("git", ["-c", "core.fsmonitor=false", "--no-optional-locks", "-C", root, ...args],
    { shell: false, maxBuffer: MAX_BUFFER, input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], env: gitEnv() });
  if (r.error || r.status !== 0) return null;
  return r.stdout;
}

/** Every commit's place in Git's own topological order (descendants before ancestors): Map(sha → index). */
function rankOf(root) {
  const out = git(root, ["rev-list", "--topo-order", "--all"]);
  if (out === null) return null;
  const rank = new Map();
  out.toString("utf8").split("\n").forEach((commit, i) => { if (commit) rank.set(commit, i); });
  return rank;
}

/** One `git cat-file --batch`: Map("<rev>:<path>" → text | null). */
function blobs(root, specs) {
  const out = new Map();
  if (!specs.length) return out;
  const buf = git(root, ["cat-file", "--batch"], specs.map((s) => `${s}\n`).join(""));
  if (buf === null) return out;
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

/**
 * One history walk, newest commit first: which of `want` (root-relative) each commit changed, and the hunks that say
 * which of its lines it wrote.
 * → {commits: [{commit, files: Map(rel → [{oldStart, oldLen, start, len}])}]} or null, where `start` is a hunk's first
 *   line in the commit's own version (1-based) and `len` the lines it wrote there, `oldLen` the lines it replaced.
 */
function walk(root, paths, want, prefix) {
  const out = git(root, ["log", "-p", "--unified=0", "--no-renames", "--format=%x01%H", "--", ...paths]);
  if (out === null) return null;
  const commits = [];
  let commit = null, file = null;
  const keep = (rel) => (want === null ? rel : want.has(rel) ? rel : null);
  const strip = (p) => (p.startsWith("b/") ? p.slice(2) : p);
  for (const line of out.toString("utf8").split("\n")) {
    if (line.startsWith("\x01")) {
      commit = { commit: line.slice(1).trim(), files: new Map() };
      commits.push(commit);
      file = null;
      continue;
    }
    if (line.startsWith("+++ ")) {
      const raw = line.slice(4).trim();
      file = raw === "/dev/null" ? null : keep(strip(prefix && raw.startsWith(`b/${prefix}`) ? raw.slice(prefix.length) : raw));
      if (file !== null && !commit.files.has(file)) commit.files.set(file, []);
      continue;
    }
    if (line.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (m && file !== null) commit.files.get(file).push({ oldStart: Number(m[1]), oldLen: m[2] === undefined ? 1 : Number(m[2]), start: Number(m[3]), len: m[4] === undefined ? 1 : Number(m[4]) });
      continue;
    }
  }
  return { commits };
}

/**
 * Which commits touched each of `spans` (Map(id → [first, last], 0-based, in the newest version), a promise's own lines
 * or a record's own block), newest commit first: a commit touched a span when one of its hunks wrote or deleted a line
 * of it, and the span then moves to where its lines stand in the version before.
 * → Map(id → [commit]) | Map(id → []) for a span no commit in the walk touched.
 */
function trackSpans(hunks, spans, n) {
  const hits = new Map([...spans.keys()].map((id) => [id, []]));
  const own = new Map([...spans].map(([id, [first, last]]) => [id, [Math.min(first, n - 1), Math.min(last, n - 1)]]));
  for (const { commit, list } of hunks) {
    const moves = list.map((h) => ({ end: h.start + h.len, delta: h.oldLen - h.len })).sort((a, b) => a.end - b.end || a.delta - b.delta);
    // Where a line of this version stands in the one before: the hunks that end at or before it moved it.
    const moved = (line) => { let d = 0; for (const m of moves) { if (m.end > line) break; d += m.delta; } return line + d; };
    for (const [id, span] of own) {
      const lo = span[0] + 1, hi = span[1] + 1;
      let touched = false;
      const covered = [];
      for (const h of list) {
        if (h.len > 0) {
          const from = Math.max(h.start, lo), to = Math.min(h.start + h.len - 1, hi);
          if (from <= to) { covered.push([from, to]); touched = true; }
        } else if (h.start > lo && h.start <= hi) touched = true; // deleted lines inside the span
      }
      if (touched) hits.get(id).push(commit);
      // The span's lines this commit did not write are still there, in order: the first and last of them bound it.
      covered.sort((a, b) => a[0] - b[0]);
      let first = null, last = null, at = lo;
      for (const [from, to] of covered) {
        if (from > at) { if (first === null) first = at; last = from - 1; }
        at = Math.max(at, to + 1);
      }
      if (at <= hi) { if (first === null) first = at; last = hi; }
      if (first !== null) own.set(id, [moved(first) - 1, moved(last) - 1]);
      else {
        // The whole span was rewritten: the hunks that covered it say where it stood in the version before.
        if (!covered.length) { own.delete(id); continue; }
        const from = Math.min(...list.filter((h) => h.len > 0 && h.start <= hi && h.start + h.len - 1 >= lo).map((h) => h.oldStart));
        const to = Math.max(...list.filter((h) => h.len > 0 && h.start <= hi && h.start + h.len - 1 >= lo).map((h) => h.oldStart + h.oldLen - 1));
        own.set(id, [from - 1, to - 1]);
      }
    }
  }
  return hits;
}

/**
 * The reading for every promise in view.
 *   claims: Map(§id → {file}) — root-relative claim file
 *   code:   Map(§id → [root-relative code paths]) — the record's own list
 *   recordFile: Map(§id → root-relative file the record lives in)
 *   spans:  (claim file body) → [{id, lines: [first, last]}] — the declarations of the committed text
 *   walk:   [root-relative path] — what a whole-spec walk covers (the claims tree, and a format 1 manifest)
 * → {byId: Map(§id → {state, reason?, commits?}), counts: {current, outOfDate, unknown}, worst: [{id, reason, commits}]}
 */
export function freshnessReading(root, { claims, code, recordFile, spans, walk: walkPaths = [] }) {
  const ids = [...claims.keys()];
  const all = (state) => ({ byId: new Map(ids.map((id) => [id, { state }])), counts: tally(ids.map(() => state)), worst: [] });
  if (!ids.length) return { byId: new Map(), counts: { current: 0, outOfDate: 0, unknown: 0 }, worst: [] };
  if (git(root, ["rev-parse", "--is-inside-work-tree"])?.toString("utf8").trim() !== "true") return all(UNKNOWN);
  const rank = rankOf(root);
  if (!rank) return all(UNKNOWN);
  const prefix = git(root, ["rev-parse", "--show-prefix"])?.toString("utf8").trim() ?? "";
  const at = (rel) => `${prefix}${rel}`;

  const claimFiles = [...new Set(ids.map((id) => claims.get(id).file))];
  const recordFiles = [...new Set(ids.map((id) => recordFile.get(id)).filter(Boolean))];
  const needed = [...new Set([...claimFiles, ...recordFiles])];
  // The committed text of each file: a claim's declarations, a record's code lines, both as today's lines.
  const head = blobs(root, needed.map((f) => `HEAD:${at(f)}`));
  const textOf = (rel) => { const t = head.get(`HEAD:${at(rel)}`); return t == null ? null : t; };
  const linesOf = (rel) => { const t = textOf(rel); return t === null ? null : t.replace(/\n$/, "").split("\n"); };
  const declsOf = new Map(); // claim file → Map(id → [first, last])
  for (const file of claimFiles) {
    const text = textOf(file);
    if (text === null) continue;
    const own = new Map();
    for (const d of spans(text)) if (claims.has(d.id)) own.set(d.id, d.lines);
    declsOf.set(file, own);
  }
  const codeSpanOf = new Map(); // record file → Map(id → the record's code lines, [first, last] in the committed text)
  for (const file of recordFiles) {
    const text = textOf(file);
    if (text === null) continue;
    const where = new Map();
    for (const id of ids) if (recordFile.get(id) === file) { const span = codeSpanIn(text, id); if (span) where.set(id, span); }
    if (where.size) codeSpanOf.set(file, where);
  }

  // One walk over the spec's own history, its first parents only: each commit's patch is against the version the one
  // before it in the walk left, so the whole history replays exactly, a merged branch's change with the merge that
  // brought it in (never the branch's own commit, which the chain never visits).
  const patched = needed.length <= FILE_MAX ? walk(root, needed, new Set(needed), prefix) : walk(root, walkPaths, new Set(needed), prefix);
  if (!patched) return all(UNKNOWN);
  const hunksOf = (file) => patched.commits.filter((c) => c.files.has(file)).map((c) => ({ commit: c.commit, list: c.files.get(file) }));

  // -- the words: the newest commit that touched each promise's own lines
  const wordsAt = new Map();
  for (const file of claimFiles) {
    const own = declsOf.get(file), n = linesOf(file)?.length ?? 0;
    if (!own || !n) continue;
    for (const [id, commits] of trackSpans(hunksOf(file), own, n)) wordsAt.set(id, commits.length ? commits[0] : null);
  }

  // -- the code: the commits that changed the files a promise lists
  const datable = ids.filter((id) => wordsAt.get(id));
  const codeFiles = [...new Set(datable.flatMap((id) => code.get(id) ?? []))];
  const touches = codeTouches(root, codeFiles, prefix);
  if (touches === null) return all(UNKNOWN);

  // -- the code lists: a commit that touched a promise's own code lines re-pointed its list only if the list it holds
  // differs from the version before, so every touching commit after the promise's words is a candidate, the value decides
  const listAt = new Map();
  const pending = [];
  for (const [file, spans] of codeSpanOf) {
    const n = linesOf(file)?.length ?? 0;
    if (!n) continue;
    for (const [id, commits] of trackSpans(hunksOf(file), spans, n)) {
      const after = commits.filter((c) => rank.get(c) < rank.get(wordsAt.get(id)));
      if (after.length) pending.push({ file, id, commits: after });
    }
  }
  if (pending.length) {
    const specs = [...new Set(pending.flatMap(({ file, commits }) => commits.flatMap((c) => [`${c}:${at(file)}`, `${c}^:${at(file)}`])))];
    const got = blobs(root, specs);
    const codes = new Map(); // one JSON parse per version, not one per promise
    const codesAt = (spec) => { if (!codes.has(spec)) codes.set(spec, codesOf(got.get(spec))); return codes.get(spec); };
    for (const { file, id, commits } of pending) for (const c of commits) {
      const now = codesAt(`${c}:${at(file)}`).get(id), then = codesAt(`${c}^:${at(file)}`).get(id);
      if (now === undefined || then === undefined || now === then) continue;
      if (!(listAt.get(id) ?? []).includes(c)) listAt.set(id, [...(listAt.get(id) ?? []), c]);
    }
  }

  const readings = new Map();
  for (const id of ids) {
    const words = wordsAt.get(id);
    if (!words) { readings.set(id, { state: UNKNOWN }); continue; }
    const wordRank = rank.get(words), files = code.get(id) ?? [];
    // A file whose history holds no commit can't be dated: the promise is unknown, never current.
    if (files.some((f) => !touches.get(f))) { readings.set(id, { state: UNKNOWN }); continue; }
    const moved = files.flatMap((f) => touches.get(f) ?? []).filter((c) => rank.get(c) < wordRank);
    const repointed = (listAt.get(id) ?? []).filter((c) => rank.get(c) < wordRank);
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

/** A record's `code` entry in its record file's text: [first, last] (0-based, inclusive) or null when the record or its
    code list isn't there. Its own lines are the only ones a re-point can write. */
function codeSpanIn(text, id) {
  const lines = text.split("\n");
  const first = lines.findIndex((l) => l.trim().startsWith(`"${id}":`));
  if (first < 0) return null;
  const opens = (l, o) => (l.match(o === "{" ? /\{/g : /\[/g) ?? []).length;
  const closes = (l, o) => (l.match(o === "{" ? /\}/g : /\]/g) ?? []).length;
  let depth = 0, end = lines.length - 1;
  for (let i = first; i < lines.length; i++) {
    depth += opens(lines[i], "{") - closes(lines[i], "{");
    if (depth <= 0) { end = i; break; }
  }
  const key = lines.findIndex((l, i) => i >= first && i <= end && /^\s*"code"\s*:/.test(l));
  if (key < 0) return null;
  let open = 0, last = key;
  for (let i = key; i <= end; i++) {
    open += opens(lines[i], "[") - closes(lines[i], "[");
    last = i;
    if (open <= 0) break;
  }
  return [key, last];
}

/** A record file's text as {§id → its code list as written}, for the value comparison: the records a format 1 manifest
    keeps under `claims` too, through the layout module, the one place that knows. */
function codesOf(text) {
  const out = new Map();
  if (text == null) return out;
  let j;
  try { j = JSON.parse(text); } catch { return out; }
  for (const [id, rec] of Object.entries(recordsIn(j))) if (id.startsWith("§") && rec && typeof rec === "object") out.set(id, JSON.stringify(rec.code ?? null));
  return out;
}

/** For each of `paths`, the commits that changed it, newest first: Map(path → [commit]). One `--name-only` walk over
    the whole history, filtered here (naming even a few dozen files makes Git diff every commit against each of them):
    every commit that changed a listed file counts, on a branch as on the main line. */
function codeTouches(root, paths, prefix) {
  const out = new Map(paths.map((p) => [p, []]));
  if (!paths.length) return out;
  const want = new Map(paths.map((p) => [`${prefix}${p}`, p]));
  const raw = git(root, ["log", "--format=%x01%H", "--name-only", "--no-renames"]);
  if (raw === null) return null;
  let commit = null;
  for (const line of raw.toString("utf8").split("\n")) {
    if (line.startsWith("\x01")) { commit = line.slice(1).trim(); continue; }
    const rel = line ? want.get(line) : undefined;
    if (rel !== undefined) out.get(rel).push(commit);
  }
  return out;
}

const tally = (states) => ({
  current: states.filter((s) => s === CURRENT).length,
  outOfDate: states.filter((s) => s === OUT_OF_DATE).length,
  unknown: states.filter((s) => s === UNKNOWN).length,
});

/** The counts' one line, as `check` and `map` print them. */
export const freshnessText = (counts) => `freshness: ${counts.current} current · ${counts.outOfDate} out of date · ${counts.unknown} unknown`;
