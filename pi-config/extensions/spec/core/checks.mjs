// The kept check (§tools.spec/kept-check): a landing's verification note kept as a fact a reader can recheck — who,
// when, at which commit, the record's and the words' fingerprints, each code file's state and the note itself.
//
// It lives in <spec>/checks/<path>.json, beside <spec>/claims/<path>.json, and never under the claims tree: the record
// layout reads only manifest.json and the claims tree, so no reader ever takes a check for a record, and a record's own
// fingerprint (sha of its canonical bytes) never covers it. A check can therefore never certify itself.
// Node standard library only; the check files are written by the draft tool's landing, never by the read-only core.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { canonRecord, recordFileOf } from "./layout.mjs";

export const CHECKS_DIR = "checks";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** The file a promise's check is kept in, relative to the spec directory: the record's own path, in checks/. */
export const checkFileOf = (id, dirKinds = ["section"]) => `${CHECKS_DIR}/${recordFileOf(id, dirKinds)}`;

/** What a check binds: the record's canonical fingerprint and the words' — the two a verification note binds to. */
export const bindingOf = (rec, words) => ({ recordSha: sha(canonRecord(rec)), wordsSha256: sha(String(words)) });

/** Whether a check still binds the record and the words it reads now. */
const binds = (c, binding) => obj(c) && typeof c.by === "string" && typeof c.at === "string" &&
  c.recordSha === binding.recordSha && c.wordsSha256 === binding.wordsSha256;

// Every check a spec keeps, by § id: <spec>/checks/**/*.json, each an object of id → check. A file that isn't one is
// no check (a check is evidence beside the spec, never a record: a malformed one is reported as unchecked, not refused).
// Symlinks are never followed.
export function readChecks(root, specRel = ".sova/spec") {
  const out = new Map();
  const walk = (dir) => {
    let names;
    try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) {
      const p = join(dir, n);
      let st;
      try { st = lstatSync(p); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { walk(p); continue; }
      if (!st.isFile() || !n.endsWith(".json")) continue;
      let j;
      try { j = JSON.parse(readFileSync(p, "utf8")); } catch { continue; }
      if (!obj(j)) continue;
      for (const [id, c] of Object.entries(j)) if (id.startsWith("§") && obj(c) && !out.has(id)) out.set(id, c);
    }
  };
  const dir = join(root, specRel, CHECKS_DIR);
  if (existsSync(dir)) walk(dir);
  return out;
}

/** A promise's reading in the label spot: checked with its day and who, else unchecked — a check that no longer binds
    the record and the words it reads now reads unchecked, never as a check. */
export function checkMarkOf(checks, id, rec, words) {
  const c = checks?.get(id);
  if (!c) return { check: "unchecked" };
  const binding = bindingOf(rec, words);
  return binds(c, binding) ? { check: "checked", at: String(c.at).slice(0, 10), by: c.by } : { check: "unchecked" };
}

/** The label spot's words: "checked 2026-12-11 by naomarik" or "unchecked". */
export const checkText = (m) => (m.check === "checked" ? `checked ${m.at} by ${m.by}` : "unchecked");

/** A promise's whole label spot, beside its declared labels: its kept check, and — only when it reads out of date or
    unknown — its freshness (§tools.spec/freshness). A current promise carries no freshness mark. */
export function marksOf(ctx, id, reading) {
  const mark = checkMarkOf(ctx.checks, id, ctx.claims.get(id), ctx.decls.get(id)?.text);
  const state = reading?.byId.get(id)?.state;
  return { ...mark, ...(state === "out of date" || state === "unknown" ? { freshness: state } : {}) };
}

/** Those marks as a line prints them: " · checked 2026-12-11 by naomarik · out of date", or " · unchecked". */
export const marksText = (m) => (m ? ` · ${checkText(m)}${m.freshness ? ` · ${m.freshness}` : ""}` : "");

/** The checks one landing writes: id → check, grouped by the file each lives in. → Map(rel → {id: check}). */
export function groupChecks(entries) {
  const out = new Map();
  for (const { id, dirKinds, check } of entries) {
    const rel = checkFileOf(id, dirKinds);
    if (!out.has(rel)) out.set(rel, {});
    out.get(rel)[id] = check;
  }
  return out;
}

/** A check file's text with these checks merged in (ids in code-point order, 2-space indent, trailing newline). */
export function mergeCheckFile(existingText, updates, removed = []) {
  let cur = {};
  if (typeof existingText === "string") { try { const j = JSON.parse(existingText); if (obj(j)) cur = j; } catch { /* rewritten below */ } }
  for (const id of removed) delete cur[id];
  Object.assign(cur, updates);
  const sorted = Object.fromEntries(Object.keys(cur).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((k) => [k, cur[k]]));
  return JSON.stringify(sorted, null, 2) + "\n";
}

/** Read one check file's bytes (null when absent): what a landing keeps to put back if it fails. */
export const readCheckFile = (root, rel) => { try { return readFileSync(join(root, rel)); } catch { return null; } };

/** Write one check file, making its folders. */
export function writeCheckFile(root, rel, text) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}
