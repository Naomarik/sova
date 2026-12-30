// What a chat's saved conversation holds behind an agreed list's lines, for the draft tool's `reworded`: for each cited
// message, whether the user typed it, when it was typed, its words, and what the agent had last said or shown before it;
// and the user's messages no line cites. Also notes each `You accepted` line whose cited message was typed before the
// alignment or question it replies to was shown. Reads one session file at a time (a list's sections each in their own
// chat); Node builtins only; never throws.
import { readFileSync } from "node:fs";

export const CUT = 2000;
/** Uncited messages given: the first the user typed in the chat, and this many of the newest. */
export const UNLISTED_MAX = 40;
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const n = (x) => x.toLocaleString("en-US");
const msOf = (v) => (typeof v === "number" ? (Number.isFinite(v) ? v : null) : typeof v === "string" && v.trim() ? (Number.isFinite(Date.parse(v)) ? Date.parse(v) : null) : null);
const isoOf = (ms) => (ms === null ? null : new Date(ms).toISOString());
/** At most CUT characters of a text, its start or its end, saying so when some is left out. */
function clip(text, end = false) {
  if (text.length <= CUT) return { text };
  let t = end ? text.slice(-CUT) : text.slice(0, CUT);
  if (end ? /^[\uDC00-\uDFFF]/.test(t) : /[\uD800-\uDBFF]$/.test(t)) t = end ? t.slice(1) : t.slice(0, -1);
  return { text: t, cut: `${end ? "the last" : "the first"} ${n(t.length)} of ${n(text.length)} characters` };
}

// The invisible marker written beside a message someone else sent, by its type. The merge queue and `worktree land`
// read the same ones (worktrees/landing.ts SENT_MARKERS; a test holds the two together).
export const SENT_MARKERS = {
  "sova-overseer-sent": "the Overseer",
  "sova-baton-sent": "another person in a shared chat",
  "sova-session-sent": "another session",
  "sova-topic-delivered": "a chat queue",
  "sova-member-sent": "a linked computer",
};
// How a machine's message starts, where the text is the only mark a session file has.
const TAGS = [
  [/^sova:|^go ahead: land |^\[sova\b/i, "Sova"],
  [/^\[from session /i, "another session"],
  [/^\[topic\s/i, "a chat queue"],
  [/^\[merge-queue\b/i, "the merge queue"],
  [/^\[overseer-brief\]/i, "the Overseer"],
  [/^\[(?:schedule s\d|wake_nudge\s)/i, "a wake-up"],
  [/^\[job j\d/i, "a background job"],
  [/^\[(?:instruction from |handover\s|team (?:inbox|report|question|notice))/i, "an agent team"],
  [/^\[link_msg\s/i, "a linked agent"],
  [/^\[(?:[a-z]+_)+[a-z]+[\s\]]/, "Sova"],
];
/** Who sent a user message that the user didn't type, by how it starts, or null. */
export const machineSender = (text) => { const t = text.trimStart(); return TAGS.find(([re]) => re.test(t))?.[1] ?? null; };

const contentText = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (p?.type === "text" ? String(p.text ?? "") : p?.type === "image" ? "[image]" : "")).filter(Boolean).join("\n") : "";
/** The user's own words: a note the merge queue held for their answer rides last, and isn't theirs. */
function ownWords(text) {
  const lines = text.split(/\r\n|\r|\n/), at = lines.findIndex((l, i) => i > 0 && !lines[i - 1].trim() && /^\[merge-queue held note (?:rq|ak)_/.test(l));
  return at < 0 ? text : lines.slice(0, at - 1).join("\n");
}

function readSession(file) {
  const entries = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (obj(e) && typeof e.id === "string" && e.type !== "session") entries.push(e);
  }
  const byId = new Map(entries.map((e) => [e.id, e])), sent = new Map();
  let worker = false;
  for (const e of entries) {
    if (e.type !== "custom" || typeof e.customType !== "string") continue;
    if (e.customType === "subagents-worker-session") worker = true;
    if (typeof e.data?.targetId !== "string" || !(Object.hasOwn(SENT_MARKERS, e.customType) || /^sova-[a-z-]+-sent$/.test(e.customType))) continue;
    // A shared chat marks the user's own messages too, as the operator's.
    if ((e.customType === "sova-baton-sent" || e.customType === "sova-member-sent") && e.data.by === "operator") continue;
    sent.set(e.data.targetId, SENT_MARKERS[e.customType] ?? "another sender");
  }
  // The conversation as it stands: from the newest entry up. What was undone hangs beside it.
  const chain = [], on = new Set();
  for (let e = entries.at(-1); e && !on.has(e.id); e = byId.get(e.parentId)) { on.add(e.id); chain.unshift(e); }
  return { entries, byId, sent, worker, chain, on };
}
const isUserRole = (e) => e.type === "message" && e.message?.role === "user";
const senderOf = (s, e) => s.sent.get(e.id) ?? (s.worker ? "whoever briefed a worker (this chat is a worker's)" : machineSender(contentText(e.message.content)));

/** What the agent had last said before entry `e`, and the alignment questions it had last shown. */
function before(s, e) {
  let said = null, shown = null, turn = false;
  const failed = new Set(), seen = new Set([e.id]);
  for (let x = s.byId.get(e.parentId); x && !seen.has(x.id); x = s.byId.get(x.parentId)) {
    seen.add(x.id);
    if (isUserRole(x) && !senderOf(s, x)) turn = true; // what follows was shown before an earlier message of the user's
    if (said && shown && turn) break;
    const m = x.type === "message" ? x.message : null;
    if (m?.role === "toolResult" && m.isError) failed.add(m.toolCallId);
    if (m?.role !== "assistant" || !Array.isArray(m.content)) continue;
    const text = contentText(m.content.filter((c) => c?.type === "text"));
    if (!said && text.trim()) said = { id: x.id, at: x.timestamp ?? null, ...clip(text, true) };
    if (shown && turn) continue;
    const asked = m.content.filter((c) => c?.type === "toolCall" && c.name === "align" && !failed.has(c.id)).flatMap((c) => questionsIn(c.arguments));
    if (asked.length) shown = { at: x.timestamp ?? null, questions: [...asked, ...(shown?.questions ?? [])] };
  }
  return said || shown ? { ...(said ?? { id: null, at: null, text: "" }), ...(shown ? { questions: shown.questions, questionsAt: shown.at } : {}) } : null;
}
function questionsIn(args) {
  const word = (v) => (typeof v === "string" ? clip(v).text : "");
  return (Array.isArray(args?.ops) ? args.ops : [args]).flatMap((o) => (Array.isArray(o?.questions) ? o.questions : [])).filter(obj).map((q) => ({
    topic: word(q.topic), ask: word(q.ask),
    options: (Array.isArray(q.options) ? q.options : []).map((x) => (typeof x === "string" ? word(x) : [word(x?.label), word(x?.tradeoff)].filter(Boolean).join(": "))),
    ...(q.recommendation ? { recommended: word(typeof q.recommendation === "string" ? q.recommendation : q.recommendation.choice) } : {}),
  }));
}

/** When each alignment and each of its questions was first shown, from the align tool results' doc snapshots. */
function alignTimes(entries) {
  const out = new Map();
  for (const e of entries) {
    const m = e.type === "message" ? e.message : null;
    if (m?.role !== "toolResult" || m.toolName !== "align" || m.isError === true) continue;
    const doc = obj(m.details) ? m.details.doc : null;
    if (!obj(doc) || typeof doc.id !== "string" || !/^al_\d+$/.test(doc.id)) continue;
    let a = out.get(doc.id), fresh = !a;
    if (!a) { a = { createdAt: null, explicit: false, questions: new Map() }; out.set(doc.id, a); }
    const entryAt = msOf(e.timestamp) ?? msOf(m.timestamp), created = msOf(doc.createdAt), updated = msOf(doc.updatedAt);
    if (created !== null) {
      if (!a.explicit || created < a.createdAt) { a.createdAt = created; a.explicit = true; }
    } else if (!a.explicit && entryAt !== null && (a.createdAt === null || entryAt < a.createdAt)) a.createdAt = entryAt;
    if (!Array.isArray(doc.questions)) continue;
    const qAt = fresh ? (created ?? updated ?? entryAt) : (updated ?? entryAt);
    if (qAt === null) continue;
    for (const q of doc.questions) {
      if (!obj(q) || typeof q.id !== "string" || !/^q\d+$/.test(q.id)) continue;
      if (!a.questions.has(q.id)) a.questions.set(q.id, qAt);
    }
  }
  return out.size ? out : alignTimesFromCalls(entries);
}

/** Fallback shown times from the assistant's align tool calls when the session holds no result doc snapshots. */
function alignTimesFromCalls(entries) {
  const out = new Map(), failed = new Set();
  for (const e of entries) {
    const m = e.type === "message" ? e.message : null;
    if (m?.role === "toolResult" && m.isError === true && typeof m.toolCallId === "string") failed.add(m.toolCallId);
  }
  let nextDoc = 1;
  for (const e of entries) {
    const m = e.type === "message" ? e.message : null;
    if (m?.role !== "assistant" || !Array.isArray(m.content)) continue;
    const at = msOf(e.timestamp) ?? msOf(m.timestamp);
    for (const c of m.content) {
      if (c?.type !== "toolCall" || c.name !== "align" || failed.has(c.id)) continue;
      const args = obj(c.arguments) ? c.arguments : {}, ops = Array.isArray(args.ops) ? args.ops : [args];
      const create = ops.find((o) => obj(o) && o.op === "create");
      if (create) {
        const id = `al_${nextDoc++}`, a = { createdAt: at, questions: new Map(), qCount: 0 };
        out.set(id, a);
        for (const _q of (Array.isArray(create.questions) ? create.questions : []).filter(obj)) {
          const qid = `q${++a.qCount}`;
          if (at !== null) a.questions.set(qid, at);
        }
        continue;
      }
      const target = typeof args.doc === "string" && out.has(args.doc) ? args.doc : out.size === 1 ? [...out.keys()][0] : null;
      if (!target) continue;
      const a = out.get(target);
      for (const o of ops) {
        if (!obj(o) || o.op !== "add" || !Array.isArray(o.questions)) continue;
        for (const _q of o.questions.filter(obj)) {
          const qid = `q${++a.qCount}`;
          if (at !== null) a.questions.set(qid, at);
        }
      }
    }
  }
  return out;
}

/** What a `You accepted` line's citation names besides the message id: alignment id(s) and question id(s), quotes ignored. */
function acceptedTarget(text) {
  const plain = text.replace(/"[^"]*"/g, '\"\"').replace(/“[^”]*”/g, '\"\"');
  const m = /\bYou accepted\b[^(]*\(([^)]*)/i.exec(plain);
  if (!m) return null;
  const aligns = [...new Set([...m[1].matchAll(/\bal_(\d+)\b/gi)].map((x) => `al_${x[1]}`.toLowerCase()))];
  const questions = [...new Set([...m[1].matchAll(/\b(?:questions?\s*|q)(\d+)\b/gi)].map((x) => `q${x[1]}`))];
  return { aligns, questions };
}

/** Each not-replaced `You accepted` line whose cited user message was typed before the alignment or question it replies to was shown. */
function typedBeforeShown(lines, aligns) {
  const out = [];
  for (const l of lines) {
    if (l.kind !== "accepted" || l.state === "replaced" || !Array.isArray(l.sources)) continue;
    const target = acceptedTarget(l.text);
    if (!target || target.aligns.length > 1) continue;
    let alignId = target.aligns[0] ?? null;
    const questions = target.questions;
    if (!alignId) {
      if (questions.length) {
        const ids = new Set();
        let ok = true;
        for (const q of questions) {
          const found = [...aligns].filter(([, a]) => a.questions.has(q)).map(([id]) => id);
          if (!found.length) { ok = false; break; }
          for (const id of found) ids.add(id);
        }
        if (!ok || ids.size !== 1) continue;
        alignId = [...ids][0];
      } else if (aligns.size === 1) alignId = [...aligns.keys()][0];
      else continue;
    }
    const a = aligns.get(alignId);
    if (!a) continue;
    let shownAt = null, what = alignId;
    if (questions.length) {
      const times = [];
      for (const q of questions) {
        const t = a.questions.get(q);
        if (t === undefined) { times.length = 0; break; }
        times.push(t);
      }
      if (!times.length) continue;
      shownAt = Math.max(...times);
      what = `${questions.join(", ")} of ${alignId}`;
    } else if (a.createdAt !== null) shownAt = a.createdAt;
    if (shownAt === null) continue;
    for (const src of l.sources) {
      if (src.state !== "user" || typeof src.typedAt !== "string") continue;
      const typed = msOf(src.typedAt);
      if (typed !== null && typed < shownAt) {
        out.push({ line: l.id, id: src.id, typedAt: src.typedAt, shownAt: isoOf(shownAt), what });
        break;
      }
    }
  }
  return out;
}

/**
 * The replies behind `lines` (parseAgreed's), looked up in `session`: {file} | {missing: why} | {unreadable: why}.
 * `unlisted`: the user's messages on the chat's branch that no line cites, oldest first: the first they typed there (unless
 * a line cites it) and the newest UNLISTED_MAX; `leftOut`, when there are more: how many, and whether they follow that first.
 * `early`: each `You accepted` line whose cited user message was typed before its alignment or question was shown.
 * → {chatState: "found" | "not-found" | "unreadable", why?, lines: [{id, chat, kind, state, text, sources}], unlisted, leftOut?: {count, afterFirst}, early}
 */
export function repliesOf(lines, session) {
  let s = null, aligns = new Map(), bad = session.file ? null : session.missing !== undefined ? { state: "not-found", why: session.missing } : { state: "unreadable", why: session.unreadable };
  if (!bad) try { s = readSession(session.file); if (!s.entries.length) bad = { state: "unreadable", why: "the chat's saved conversation holds nothing readable" }; else aligns = alignTimes(s.entries); } catch (e) { bad = { state: "unreadable", why: `the chat's saved conversation can't be read (${e?.code ?? "error"})` }; }
  const cited = new Set(), look = (ref) => {
    if (bad) return { id: ref, ...bad };
    const fits = s.byId.has(ref) ? [s.byId.get(ref)] : s.entries.filter((e) => e.id.toLowerCase().startsWith(ref));
    if (!fits.length) return { id: ref, state: "not-found", why: "the chat has no message with that id" };
    if (fits.length > 1) return { id: ref, state: "not-found", why: `${fits.length} entries of the chat start with that id` };
    const e = fits[0], at = e.timestamp ?? null, typed = msOf(e.message?.timestamp);
    if (!isUserRole(e)) return { id: ref, state: "not-user", at, by: e.type === "message" ? (e.message?.role === "assistant" ? "the agent" : e.message?.role === "toolResult" ? "a tool" : `a ${e.message?.role} message`) : "the chat itself (not a message)" };
    const by = senderOf(s, e), text = clip(ownWords(contentText(e.message.content)));
    if (by) return { id: ref, state: "not-user", at, by, ...text };
    cited.add(e.id);
    return { id: ref, state: "user", at, ...(typed !== null ? { typedAt: isoOf(typed) } : {}), ...text, ...(s.on.has(e.id) ? {} : { undone: true }), before: before(s, e) };
  };
  const out = lines.map((l) => {
    const sources = l.sources.map(look);
    // A replaced line owes nothing: its ids are named, and count as cited, but nothing is said against them.
    return { id: l.id, chat: l.chat ?? null, kind: l.kind, state: l.replaced ? "replaced" : sources.length ? "cited" : "unsourced", text: l.text, sources: l.replaced ? l.sources.map((id) => ({ id })) : sources };
  });
  const early = typedBeforeShown(out, aligns);
  if (bad) return { chatState: bad.state, why: bad.why, lines: out, unlisted: [], early: [] };
  const typed = s.chain.filter((e) => isUserRole(e) && !senderOf(s, e)), uncited = typed.filter((e) => !cited.has(e.id));
  const first = uncited.length && uncited[0] === typed[0] ? [uncited[0]] : [], rest = uncited.slice(first.length), count = Math.max(0, rest.length - UNLISTED_MAX);
  const unlisted = [...first, ...rest.slice(count)].map((e) => ({ id: e.id, at: e.timestamp ?? null, ...clip(ownWords(contentText(e.message.content))) }));
  return { chatState: "found", lines: out, unlisted, ...(count ? { leftOut: { count, afterFirst: first.length > 0 } } : {}), early };
}

/**
 * The replies of each section of an agreed list (parseAgreed's), each looked up in its own chat through `sessionFor`:
 * one `repliesOf` result per section, with its `chat`; an unreadable or missing chat is that section's alone.
 * → [{chat, chatState, why?, lines, unlisted, leftOut?, early}]
 */
export function repliesOfSections(sections, sessionFor) {
  return sections.map((section) => ({ chat: section.chat ?? null, ...repliesOf(section.lines, sessionFor(section.chat ?? null)) }));
}
