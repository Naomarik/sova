// Whether a draft is official: the one rule the draft tool's `drafts` and `prune --official` and a host's own
// readiness call (see DRAFTS.md, "Official"). Node builtins and this directory only; files alone, no Git, no process.
//
// A draft is official in a work tree when every claim it changed reads, in that tree's current spec, what the draft
// says or what a promotion recorded in that tree wrote for it, other than what the draft started from; prose also
// counts when its blocks carry the draft's change, as a Git merge of another change to the same claim leaves it; a
// record's list of open differences counts likewise, by its ids, until the draft landed it: what becomes of the list
// after that is other work's. A claim is a unit of one spec file: `r:§id` a record (in manifest.json, or a format 2
// record file), `m:key` another manifest key, `t:§id` a declaration's prose span, and `f:<file>` a file's non-blank
// lines outside every declaration (a whole file that is neither). Each promotion receipt records `claims`: {unit: [hash
// the draft said, hash written]}; a receipt without it counts, for the ids and files it names, what its own draft now
// says.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { declarationSpans } from "./sova-spec.mjs";
import { ROOT_FILE, assemble, isRecordFile, openIdsOf, withOpenIds } from "./layout.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : obj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
const readOr = (p) => { try { return readFileSync(p); } catch { return null; } };

// One declaration's lines grouped into blocks, the units a Git merge driver merges a declaration by when both sides
// changed it: a list item with its wrapped lines (a nested item starts its own), a table row, a heading, a fenced
// block's lines one by one, a paragraph, a blank line. → [block text without its last newline] | null (can't)
export function blocksOf(text) {
  if (text.includes("\uE000") || text.includes("\uE001") || !text.endsWith("\n")) return null;
  const out = []; let fence = false, open = false;
  for (const l of text.slice(0, -1).split("\n")) {
    const isFence = /^\s*(```|~~~)/.test(l);
    const starts = fence || isFence || !l.trim() || /^\s*([-*+]|\d+[.)])\s/.test(l) || /^\s*\|/.test(l) || /^#{1,6}\s/.test(l);
    if (isFence) fence = !fence;
    if (open && !starts) out[out.length - 1] += "\n" + l;
    else out.push(l);
    open = !isFence && !fence && !!l.trim() && !/^#{1,6}\s/.test(l) && !/^\s*\|/.test(l);
  }
  return out;
}

/** One spec file cut into claims: units (unit → hash), each declaration's prose (unit → text), and for a record with
 *  differences open, those and the hash of the rest of it (unit → {rest, ids}). Absent file: none. */
function cut(rel, buf) {
  const units = new Map(), texts = new Map(), open = new Map();
  if (!buf) return { units, texts, open };
  // Records, in either layout (layout.mjs): the root file's settings and, in format 1, its records; a format 2
  // record file beside a claim file holds records only.
  if (rel === ROOT_FILE || isRecordFile(rel)) {
    let v = null;
    try { v = JSON.parse(buf.toString("utf8")); } catch {}
    if (obj(v)) {
      const { meta, records } = rel === ROOT_FILE ? assemble(v) : { meta: {}, records: v };
      for (const [k, x] of Object.entries(meta)) units.set(`m:${k}`, sha(JSON.stringify(sortKeys(x))));
      for (const [id, rec] of Object.entries(records)) {
        units.set(`r:${id}`, sha(JSON.stringify(sortKeys(rec))));
        if (openIdsOf(rec).length) open.set(`r:${id}`, { rest: sha(JSON.stringify(sortKeys(withOpenIds(rec, [])))), ids: openIdsOf(rec) });
      }
      return { units, texts, open };
    }
  } else if (rel.endsWith(".md")) {
    const lines = buf.toString("utf8").split(/\r?\n/), inSpan = new Array(lines.length).fill(false);
    for (const d of declarationSpans(lines.join("\n"))) {
      const text = lines.slice(d.lines[0] - 1, d.lines[1]).join("\n") + "\n";
      units.set(`t:${d.id}`, sha(text));
      texts.set(`t:${d.id}`, text);
      for (let i = d.lines[0] - 1; i < d.lines[1]; i++) inSpan[i] = true;
    }
    units.set(`f:${rel}`, sha(lines.filter((l, i) => !inSpan[i] && l.trim()).join("\n")));
    return { units, texts, open };
  }
  units.set(`f:${rel}`, sha(buf));
  return { units, texts, open };
}
/** One spec file's claims, unit → hash (absent file: none). */
export const claimUnits = (rel, buf) => cut(rel, buf).units;
/** One spec file's declarations' prose, unit (`t:<id>`) → text (absent file: none). */
export const claimTexts = (rel, buf) => cut(rel, buf).texts;

/** The units `prop` changes from `base` in one file → [unit]. */
const changedUnits = (b, p) => [...new Set([...b.keys(), ...p.keys()])].filter((k) => b.get(k) !== p.get(k)).sort();

/** Whether prose `c` carries the change from `b` to `p`: each block `p` added is there, each it removed is gone. */
function carries(b, c, p) {
  const [B, C, P] = [b ?? "", c, p].map((t) => blocksOf(t));
  if (!B || !C || !P) return false;
  const n = (xs, x) => xs.filter((y) => y === x).length;
  return [...new Set([...B, ...P])].every((x) => { const d = n(P, x) - n(B, x); return d === 0 || (d > 0 ? n(C, x) >= n(P, x) : n(C, x) <= n(P, x)); });
}

/** The open differences a draft last landed on each record: id → [as it said them, as they were written]. What it changes
 *  in a list later is measured from these, until a refresh makes the current spec its base. `promotions`: its receipts. */
export function landedOpenOf(d, promotions) {
  const out = new Map(), refreshed = (Array.isArray(d?.refreshes) ? d.refreshes : []).at(-1)?.at ?? "";
  for (const pr of promotions) if (Array.isArray(pr?.ids) && !(refreshed > pr.at)) for (const id of pr.ids) {
    const x = pr.openFindings?.[id];
    out.set(id, Array.isArray(x) && x.length === 2 && x.every(Array.isArray) ? x : [[], []]);
  }
  return out;
}
/** What record `c` carries of `p`'s change since `b`, its open differences apart from the rest of it. `ids`: the ones `p`
 *  opened are there and the ones it took off (since `said`, when it landed some) are not; `done`: `p` landed as it is, so
 *  whatever became of them since is no longer its change. `whole`: and it says the rest too.
 *  Each side: its hashes and its cut's `open`. → {ids, whole} | null (no list on any side) */
function carriesOpen(k, b, c, p, said, done) {
  if (!said?.length && ![b, c, p].some((s) => s.open.get(k))) return null;
  const [B, C, P] = [b, c, p].map((s) => s.open.get(k) ?? { rest: s.units.get(k), ids: [] }), was = said ?? B.ids;
  const ids = done || P.ids.every((x) => was.includes(x) || C.ids.includes(x)) && was.every((x) => P.ids.includes(x) || !C.ids.includes(x));
  return { ids, whole: ids && !!C.rest && (C.rest === P.rest || B.rest === P.rest) };
}

/** What a promotion of one file records: {unit: [said, wrote]} for each unit the draft changed there. */
export function promotionClaims(rel, baseBuf, propBuf, wroteBuf) {
  const b = claimUnits(rel, baseBuf), p = claimUnits(rel, propBuf), w = claimUnits(rel, wroteBuf);
  return Object.fromEntries(changedUnits(b, p).map((k) => [k, [p.get(k) ?? null, w.get(k) ?? null]]));
}

/** What a promotion's receipt records of each claim, as `promotionClaims` made it; null: one from before that. */
export const receiptClaims = (pr) => (obj(pr?.claims) ? pr.claims : null);

function filesUnder(dir, rel = "", seen = null) {
  seen?.(join(dir, rel));
  let entries;
  try { entries = readdirSync(join(dir, rel), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => { const r = rel ? `${rel}/${e.name}` : e.name; return e.isDirectory() ? filesUnder(dir, r, seen) : e.isFile() ? [r] : []; });
}
const idOf = (unit) => (/^[rt]:/.test(unit) ? unit.slice(2) : null);
const draftJson = (dir) => { try { const d = JSON.parse(readFileSync(join(dir, "draft.json"), "utf8")); return obj(d) ? d : null; } catch { return null; } };

/**
 * Whether the draft in `draftDir` is official against the spec in `specDir`, counting the promotion receipts of every
 * draft in `draftsDir` (its own included). → undefined (not a readable draft) | {official, changed: how many claims it
 * changed, notOfficial: [§ id], read: [every path it read]}; a unit outside any § (a manifest key, a file's lines
 * outside its declarations) that isn't official makes the draft not official without naming an id.
 *
 * `io` lets a caller that judges many drafts share the work: any of `read(path)`, `hash(path)`, `cut(rel, buf, cut)`,
 * `json(dir, draftJson)` must answer as the default does for the same bytes, and `seen(path)` is told each file and
 * folder the answer rests on, which is more than `read` lists (a draft's files it didn't change). No `io` reads directly.
 */
export function draftOfficial(specDir, draftDir, draftsDir, io = {}) {
  const readFile = io.read ?? readOr;
  const cutOf = io.cut ? (rel, buf) => io.cut(rel, buf, cut) : cut;
  const metaOf = io.json ? (dir) => io.json(dir, draftJson) : draftJson;
  const digest = io.hash ?? ((p) => { const b = readFile(p); return b ? sha(b) : undefined; });
  const seen = io.seen ?? (() => {});
  const d = metaOf(draftDir);
  if (!d || !obj(d.base?.files)) return undefined;
  const own = join(draftDir, "spec"), base = join(draftDir, "base");
  let others = [];
  try { others = readdirSync(draftsDir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => join(draftsDir, e.name)).filter((x) => x !== draftDir); } catch {}
  const receipts = [{ d, mine: true }, ...others.map((dir) => ({ dir, d: metaOf(dir) }))].filter((x) => Array.isArray(x.d?.promotions));
  const read = [join(draftDir, "draft.json"), ...others.map((x) => join(x, "draft.json"))], notOfficial = new Set();
  const landed = landedOpenOf(d, Array.isArray(d.promotions) ? d.promotions : []);
  // A list edited back to what the draft started from after it landed another is a change, though its unit isn't one.
  const relisted = (p) => [...landed].flatMap(([id, [said]]) => {
    const k = `r:${id}`, ids = p.open.get(k)?.ids ?? [];
    return said.length && p.units.has(k) && said.some((x) => !ids.includes(x)) ? [k] : [];
  });
  let official = true, changed = 0, recs = null;
  const curRecords = () => {
    if (recs) return recs;
    recs = { units: new Map(), open: new Map() };
    for (const rel of [ROOT_FILE, ...filesUnder(specDir, "claims", seen).filter((f) => isRecordFile(f))]) {
      read.push(join(specDir, rel));
      const x = cutOf(rel, readFile(join(specDir, rel)));
      for (const [k, h] of x.units) if (k.startsWith("r:")) recs.units.set(k, h);
      for (const [k, v] of x.open) recs.open.set(k, v);
    }
    return recs;
  };
  for (const rel of [...new Set([...filesUnder(own, "", seen), ...Object.keys(d.base.files)])].sort()) {
    seen(join(own, rel));
    if (digest(join(own, rel)) === d.base.files[rel] && !(landed.size && (rel === ROOT_FILE || isRecordFile(rel)))) continue; // not changed by this draft
    read.push(join(own, rel), join(base, rel), join(specDir, rel));
    const [p, b, cur] = [own, base, specDir].map((from) => cutOf(rel, readFile(join(from, rel))));
    // Every unit hash a promotion in this tree wrote in this file: its own only as the draft still says it; another's
    // receipt from before claims were recorded, as that draft says it now, for the ids it names.
    const wrote = new Set(), landedAsSaid = new Set(), add = (k, h) => h && wrote.add(`${k}\0${h}`);
    for (const { dir, d: w, mine: self } of receipts) {
      let theirs = null;
      for (const pr of w.promotions) {
        const said = receiptClaims(pr);
        if (said) { for (const [k, v] of Object.entries(said)) if (Array.isArray(v) && (!self || v[0] === (p.units.get(k) ?? null))) { add(k, v[1]); if (self) landedAsSaid.add(k); } continue; }
        if (self || !Array.isArray(pr?.files) || !pr.files.includes(rel)) continue;
        if (!theirs) { read.push(join(dir, "spec", rel)); theirs = cutOf(rel, readFile(join(dir, "spec", rel))).units; }
        const ids = new Set(Array.isArray(pr.ids) ? pr.ids : []);
        for (const [k, h] of theirs) if (!idOf(k) || ids.has(idOf(k))) add(k, h);
      }
    }
    for (const k of new Set([...changedUnits(b.units, p.units), ...relisted(p)])) {
      changed++;
      // A write the draft started from (an earlier promotion its baseline already had) speaks for nothing it changed.
      // A record reads wherever current keeps it (format 1's manifest.json or a format 2 record file).
      const c = k.startsWith("r:") ? curRecords().units.get(k) : cur.units.get(k);
      const was = landed.get(k.slice(2)), done = landedAsSaid.has(k);
      const list = k.startsWith("r:") && (was || !done) ? carriesOpen(k, b, curRecords(), p, was?.[0], done) : null;
      if (c === p.units.get(k) || list?.whole || (c && c !== b.units.get(k) && wrote.has(`${k}\0${c}`) && (list?.ids ?? true))) continue;
      if (c && p.texts.has(k) && carries(b.texts.get(k), cur.texts.get(k), p.texts.get(k))) continue;
      official = false;
      if (idOf(k)) notOfficial.add(idOf(k));
    }
  }
  return { official, changed, notOfficial: [...notOfficial].sort(), read };
}
