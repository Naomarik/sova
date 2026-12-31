// Optional record fields: embeds (surfaces drawn inside a claim), core (the always-on frame), about
// (a note → what it serves), notOwned (an area → the § that own what a reader might expect it to;
// the map prints each owner's heading, so the manifest stays relations only) and openFindings (the
// differences still open on a promise or an area, by their ids alone). Node stdlib only; reads the
// parsed graph, never writes. A spec whose records carry none of these fields gets no output from here.

import { openIdsOf } from "./layout.mjs";
import { testNameOf } from "./named-tests.mjs";

export const FRAME_CAP = 12000;
const ID_LIST = ["embeds", "about", "notOwned"];

// Decisions are project facts, not alignment snapshots. Reject extra fields rather than copying a
// session reference, quote, or caller-supplied target into the record. Never infer an actor or a basis.
// reason is why the choice was made and reasonBy who gave it; rationale is only ever why recommendation
// was recommended, whatever was chosen.
const DECISION_KEYS = new Set(["id", "statement", "ask", "chosenOption", "basis", "rule", "by", "decidedByModel", "recordedBy", "recordedByModel", "at",
  "reason", "reasonBy", "recommendation", "rationale", "recommendedBy", "supersedes"]);
const DECISION_BASES = ["stated", "accepted-recommendation", "delegated", "automatic", "unknown"];
const WHO_KEYS = new Set(["by", "decidedByModel", "recordedBy", "recordedByModel", "reasonBy", "recommendedBy"]);
const NEEDS = { chosenOption: "ask", reasonBy: "reason", rationale: "recommendation", recommendedBy: "recommendation" };
const DECISION_ID = /^dec_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DECISION_AT = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/;

const LOCAL_REF = /(?:\b(?:ag|al)_\d+\b|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b|\b(?:pi-)?session:|(?:^|\s)(?:~\/|\/(?:home|Users)\/|[A-Z]:\\Users\\))/i;
// A home path however Markdown, quotes or a label wrap it. A path inside a project (`site/home/x`, `./home/x`,
// `@/home/x`, `[slug]/home/x`), a web address or a `/users/…` route is none.
const HOME_PATH = /(?<![A-Za-z0-9./~\]})@#-])(?:~\/|\/(?:home|Users)\/)|(?<![A-Za-z0-9])[A-Za-z]:[\\/]+Users[\\/]|\bfile:\/\/[^/\s]*\/(?:home|Users)\//;
// Shapes only: a private quote on one line passes, so whoever writes the text answers for it.
// loaded: the entry is already in a record, where its facts are fixed. A wrapped home path refuses what is being
// written, never a spec that was kept before this rule: that would leave it unreadable with no way to mend it.
export function decisionTextProblem(key, value, { loaded = false } = {}) {
  if (typeof value !== "string" || !value.trim() || /[\0-\x1f\x7f\u2028\u2029]/.test(value) ||
      (key !== "id" && key !== "supersedes" && (LOCAL_REF.test(value) || (!loaded && HOME_PATH.test(value)))) ||
      (WHO_KEYS.has(key) && /^(?:dec_|ag_|al_|session[_-])/i.test(value)))
    return `decision ${key} must be non-empty project-safe text on one line`;
  if (key.endsWith("ByModel") && !MODEL_ID.test(value)) return `decision ${key} must be one model id`;
  return null;
}
const FINDING_ID = /^find_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
/** Views say how many differences are open on a record, never which. → {open: n} | {} when none is */
export const openOf = (rec) => (openIdsOf(rec).length ? { open: openIdsOf(rec).length } : {});
export const openText = (e) => (e.open ? ` · ${e.open} difference${e.open === 1 ? "" : "s"} open` : "");

export function decisionsProblem(rec, how) {
  if (rec?.decisions === undefined) return null;
  if (!["behavior", "surface"].includes(rec.kind)) return "decisions belong on a behavior or surface";
  if (!Array.isArray(rec.decisions) || !rec.decisions.length) return "decisions must be a non-empty list";
  const seen = new Set(), replaced = new Set();
  for (const d of rec.decisions) {
    if (!d || typeof d !== "object" || Array.isArray(d) || Object.keys(d).some((k) => !DECISION_KEYS.has(k))) return "invalid decision or unexpected field";
    for (const k of ["id", "statement", "recordedBy", "at", ...Object.keys(d)]) {
      const problem = decisionTextProblem(k, d[k], how);
      if (problem) return problem;
    }
    if (!DECISION_ID.test(d.id) || seen.has(d.id)) return "decision id must be a unique dec_<UUIDv4>";
    const day = DECISION_AT.exec(d.at)?.[1];
    if (!day || !Number.isFinite(Date.parse(d.at)) || new Date(day).toISOString().slice(0, 10) !== day) return "decision at must be an ISO date or timestamp";
    for (const [k, needs] of Object.entries(NEEDS)) if (d[k] && !d[needs]) return `decision ${k} needs its ${needs}`;
    if (!DECISION_BASES.includes(d.basis ?? "unknown")) return "invalid decision basis";
    if ((d.basis === "automatic") !== !!d.rule) return "only automatic decisions take a rule and must keep it";
    if (d.basis === "delegated" && d.by) return "a delegated decision is the agent's: it takes no by";
    if (d.decidedByModel && (d.by || !["delegated", "automatic"].includes(d.basis))) return "decidedByModel belongs on a delegated or automatic decision, without by";
    if (d.supersedes) {
      if (!seen.has(d.supersedes) || replaced.has(d.supersedes)) return "supersedes must name an earlier, unreplaced decision on this record";
      replaced.add(d.supersedes);
    }
    seen.add(d.id);
  }
  return null;
}

export function decisionsOf(rec) {
  if (rec?.decisions === undefined || decisionsProblem(rec, { loaded: true })) return {};
  return { decisions: rec.decisions.map((d) => ({ ...d, basis: d.basis ?? "unknown" })) };
}

const replacements = (list) => new Map(list.filter((d) => d.supersedes).map((d) => [d.supersedes, d.id]));
// The choices that still stand, newest first: those no later entry on the record replaces.
export function currentDecisions(list) {
  const by = replacements(list);
  return list.filter((d) => !by.has(d.id)).reverse();
}
// In record order, each replaced entry naming what replaced it. Derived for a reader, never stored.
export function decisionHistory(list) {
  const by = replacements(list);
  return list.map((d) => (by.has(d.id) ? { ...d, replacedBy: by.get(d.id) } : d));
}

// The choice that now stands in place of one of a history's entries: the end of its chain.
export function standingFor(history, decision) {
  const byId = new Map(history.map((d) => [d.id, d]));
  let now = decision;
  while (now.replacedBy) now = byId.get(now.replacedBy);
  return now;
}

// Navigation carries references to the current choices, not the answer or anyone's identity.
export function decisionRefsOf(rec) {
  const { decisions } = decisionsOf(rec);
  if (!decisions) return {};
  const refs = currentDecisions(decisions).map(({ id, basis, at }) => ({ id, basis, at })), n = fitting(refs, 1024);
  return { decisions: refs.slice(0, n), ...(n < refs.length ? { decisionsOmitted: `${refs.length - n} current decisions not shown` } : {}),
    ...(decisions.length > refs.length ? { decisionsReplaced: decisions.length - refs.length } : {}) };
}
const fitting = (list, bytes) => {
  let n = 0;
  while (n < list.length && (bytes -= Buffer.byteLength(JSON.stringify(list[n])) + 1) >= 0) n++;
  return n;
};

// What a read shows of a record's decisions by default: the current ones, newest first, whole entries only, and at
// least the newest however long it is. Whatever is left out is counted, never silently absent.
export function decisionView(rec, id) {
  const { decisions } = decisionsOf(rec);
  if (!decisions) return null;
  const current = currentDecisions(decisions), replaced = decisions.length - current.length;
  return {
    within: (bytes, least = 1) => Math.max(least, fitting(current, bytes)),
    take: (n) => ({
      decisions: current.slice(0, n),
      ...(n < current.length ? { decisionsOmitted: `${current.length - n} current decisions not shown` } : {}),
      ...(replaced ? { decisionsReplaced: replaced } : {}),
      ...(replaced || n < current.length ? { decisionsNext: `read '${id}' --history` } : {}),
    }),
  };
}

// Who made a choice, in words: a person or model only when recorded. Delegation alone already says it was the agent.
export const deciderOf = (d) => d.by ?? d.decidedByModel ?? (d.basis === "delegated" ? "the agent" : "not recorded");
// The choice's own why, then the recommendation's, each with its source: the two never read as one.
export const whyText = (d) => (d.reason ? `why: ${d.reason} (from: ${d.reasonBy ?? "not recorded"})` : "why: not recorded");
export const recommendedText = (d) => `recommended by ${d.recommendedBy ?? "not recorded"}: ${d.recommendation}${d.rationale ? `, recommended because: ${d.rationale}` : ""}`;

// One decision for a person at a terminal.
export function decisionText(d) {
  if (d.tooLong) return [`   decision${d.replacedBy ? " (replaced)" : ""}: ${d.id} [${d.basis}; ${d.at}] is ${d.tooLong} bytes, too long for this page: use a larger --budget, or open its record`];
  return [
    `   decision${d.replacedBy ? " (replaced)" : ""}: ${d.statement} [${d.basis}; decided by ${deciderOf(d)}; ${d.at}]`,
    ...(d.ask ? [`     asked: ${d.ask}${d.chosenOption ? ` → ${d.chosenOption}` : ""}`] : []),
    ...(d.rule ? [`     rule: ${d.rule}`] : []),
    `     ${whyText(d)}`,
    ...(d.recommendation ? [`     ${recommendedText(d)}`] : []),
  ];
}

// The words a search may find a promise by: what was decided, recommended and why, never who.
const SEARCHED = ["statement", "ask", "chosenOption", "reason", "recommendation", "rationale", "rule"];
export const decisionWords = (d) => SEARCHED.map((k) => d[k]).filter(Boolean).join("\n");
export const historyOf = (rec) => decisionHistory(decisionsOf(rec).decisions ?? []);

// Shape errors, checked with the record (a malformed field is a record error, like a malformed requires).
// bad(code, message, id) records the error; idRe is the core's § grammar.
export function fieldShape(rec, id, bad, idRe) {
  for (const key of ID_LIST) {
    if (rec[key] === undefined) continue;
    if (!Array.isArray(rec[key])) { bad("record-invalid", `${key} must be an array`, id); continue; }
    for (const t of rec[key]) if (typeof t !== "string" || !idRe.test(t)) bad("id-invalid", `${key} entry ${JSON.stringify(t)} is not a § identifier`, id);
  }
  if (rec.core !== undefined && typeof rec.core !== "boolean") bad("record-invalid", "core must be true or false", id);
  if (rec.tests !== undefined) {
    if (!["behavior", "surface"].includes(rec.kind)) bad("record-invalid", "tests belong on a behavior or surface", id);
    else if (!Array.isArray(rec.tests)) bad("record-invalid", "tests must be an array", id);
    else for (const [i, name] of rec.tests.entries()) if (testNameOf(name) === null)
      bad("record-invalid", `tests[${i}] must be one printable line of 1–500 characters with no surrounding whitespace`, id);
  }
  if (rec.openFindings !== undefined) {
    const ids = rec.openFindings;
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string" || !FINDING_ID.test(x)) || new Set(ids).size !== ids.length)
      bad("record-invalid", "openFindings must list each open difference once, as find_ and a UUID", id);
  }
  const problem = decisionsProblem(rec, { loaded: true });
  if (problem) bad("record-invalid", problem, id);
}

// Targets that exist and are the right kind; the frame under its cap. add(severity, code, message, where).
export function checkFields(ctx, add, parentOf) {
  const areaOf = (t) => (ctx.decls.get(t)?.level === 2 && parentOf ? parentOf(t, ctx.dirKinds ?? []) ?? t : t);
  const owners = new Map();
  for (const [id, r] of ctx.claims) {
    for (const decision of r.decisions ?? []) {
      if (owners.has(decision.id)) add("error", "decision-duplicate", `${id} and ${owners.get(decision.id)} share a decision id`, { id });
      owners.set(decision.id, id);
    }
    if (r.notOwned !== undefined && ctx.decls.has(id) && ctx.decls.get(id).level !== 1)
      add("warn", "not-owned-not-area", `${id} is not an area (H1); notOwned belongs on areas`, { id });
    for (const owner of r.notOwned ?? []) {
      if (!ctx.claims.has(owner)) add("warn", "dangling-edge", `${id} says ${owner} owns what it does not, but ${owner} has no record`, { id });
      else if (areaOf(owner) === id) add("warn", "not-owned-inside", `${id} says ${owner} owns what it does not, but ${owner} is inside ${id}`, { id });
    }
    // A misplaced about is a misuse to report, not a malformed graph: it never blocks a read.
    if (r.about !== undefined && r.kind !== "note") add("warn", "about-not-note", `${id} is a ${r.kind}; about belongs on notes`, { id });
    for (const t of r.embeds ?? []) {
      if (!ctx.claims.has(t)) add("warn", "dangling-edge", `${id} embeds ${t}, which has no record`, { id });
      else if (ctx.claims.get(t).kind !== "surface") add("warn", "embeds-not-surface", `${id} embeds ${t}, a ${ctx.claims.get(t).kind}; embeds names surfaces`, { id });
    }
    for (const t of r.about ?? []) {
      if (!ctx.claims.has(t)) add("warn", "dangling-edge", `${id} about ${t}, which has no record`, { id });
      else if (!["surface", "behavior"].includes(ctx.claims.get(t).kind)) add("warn", "about-wrong-kind", `${id} about ${t}, a ${ctx.claims.get(t).kind}; about names a surface or behavior`, { id });
    }
  }
  frameFinding(frameOf(ctx), add);
}
export function frameFinding(frame, add) {
  if (frame?.overCap) add("warn", "frame-over-cap", `the frame (core: true records) is ${frame.bytes} B, over the ${FRAME_CAP} B cap; it is delivered whole`);
}

// ---------------------------------------------------------------- embeds
export const embedsOf = (ctx, id) => (ctx.claims.get(id)?.embeds ?? []).filter((t) => ctx.claims.has(t) && ctx.decls.has(t));
export const embeddedBy = (ctx, id) => [...ctx.claims].filter(([, r]) => (r.embeds ?? []).includes(id)).map(([k]) => k).sort();

// ---------------------------------------------------------------- about
// Notes whose about names one of targets: [{id: note, target}], by note id then target order.
export function aboutNotes(ctx, targets) {
  const out = [];
  for (const [id, r] of [...ctx.claims].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!Array.isArray(r.about) || !ctx.decls.has(id)) continue;
    const t = targets.find((x) => r.about.includes(x));
    if (t !== undefined) out.push({ id, target: t });
  }
  return out;
}

// Notes whose about names any id in delivered (a Set): [{id: note, targets}], by note id, each note once,
// its targets the delivered ids it serves in its own about order.
export function aboutDelivered(ctx, delivered) {
  const out = [];
  for (const [id, r] of [...ctx.claims].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!Array.isArray(r.about) || !ctx.decls.has(id)) continue;
    const targets = [...new Set(r.about)].filter((t) => delivered.has(t));
    if (targets.length) out.push({ id, targets });
  }
  return out;
}

// ---------------------------------------------------------------- the frame
// Every core: true record with a span, in file and line order; an H1 gives its own span (its lede).
// → null when the spec flags none, else {passages, bytes, cap, overCap}.
export function frameOf(ctx) {
  const ids = [...ctx.claims].filter(([id, r]) => r.core === true && ctx.decls.has(id)).map(([id]) => id);
  if (!ids.length) return null;
  ids.sort((a, b) => {
    const x = ctx.decls.get(a), y = ctx.decls.get(b);
    return x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line;
  });
  const passages = ids.map((id) => {
    const d = ctx.decls.get(id), r = ctx.claims.get(id), labels = {};
    if (r.authority !== undefined) labels.authority = r.authority;
    if (r.evidence !== undefined) labels.evidence = r.evidence;
    return { id, kind: r.kind, ...(Object.keys(labels).length ? { labels } : {}), file: d.file, lines: d.lines, text: d.text };
  });
  const bytes = passages.reduce((n, p) => n + Buffer.byteLength(p.text), 0);
  return { passages, bytes, cap: FRAME_CAP, overCap: bytes > FRAME_CAP };
}
// What every response prints about the frame: never its text.
export const frameSummary = (frame) => (frame ? { passages: frame.passages.length, bytes: frame.bytes, cap: frame.cap, overCap: frame.overCap } : null);
export const frameLine = (s) => `frame: ${s.passages} passage(s), ${s.bytes} B of the ${s.cap} B cap${s.overCap ? " (OVER the cap, delivered whole)" : ""}: read it with read --frame`;
