// What a chat's saved conversation holds behind an agreed list's lines, for the draft tool's `reworded`: for each cited
// message, whether the user typed it, its words, and what the agent had last said or shown before it; and the user's
// messages no line cites. Reads one session file; Node builtins only; judges nothing and never throws.
import { readFileSync } from "node:fs";

export const CUT = 2000;
/** Uncited messages given: the first the user typed in the chat, and this many of the newest. */
export const UNLISTED_MAX = 40;
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const n = (x) => x.toLocaleString("en-US");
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

/**
 * The replies behind `lines` (parseAgreed's), looked up in `session`: {file} | {missing: why} | {unreadable: why}.
 * `unlisted`: the user's messages on the chat's branch that no line cites, oldest first: the first they typed there (unless
 * a line cites it) and the newest UNLISTED_MAX; `leftOut`, when there are more: how many, and whether they follow that first.
 * → {chatState: "found" | "not-found" | "unreadable", why?, lines: [{id, kind, state, text, sources}], unlisted, leftOut?: {count, afterFirst}}
 */
export function repliesOf(lines, session) {
  let s = null, bad = session.file ? null : session.missing !== undefined ? { state: "not-found", why: session.missing } : { state: "unreadable", why: session.unreadable };
  if (!bad) try { s = readSession(session.file); if (!s.entries.length) bad = { state: "unreadable", why: "the chat's saved conversation holds nothing readable" }; } catch (e) { bad = { state: "unreadable", why: `the chat's saved conversation can't be read (${e?.code ?? "error"})` }; }
  const cited = new Set(), look = (ref) => {
    if (bad) return { id: ref, ...bad };
    const fits = s.byId.has(ref) ? [s.byId.get(ref)] : s.entries.filter((e) => e.id.toLowerCase().startsWith(ref));
    if (!fits.length) return { id: ref, state: "not-found", why: "the chat has no message with that id" };
    if (fits.length > 1) return { id: ref, state: "not-found", why: `${fits.length} entries of the chat start with that id` };
    const e = fits[0], at = e.timestamp ?? null;
    if (!isUserRole(e)) return { id: ref, state: "not-user", at, by: e.type === "message" ? (e.message?.role === "assistant" ? "the agent" : e.message?.role === "toolResult" ? "a tool" : `a ${e.message?.role} message`) : "the chat itself (not a message)" };
    const by = senderOf(s, e), text = clip(ownWords(contentText(e.message.content)));
    if (by) return { id: ref, state: "not-user", at, by, ...text };
    cited.add(e.id);
    return { id: ref, state: "user", at, ...text, ...(s.on.has(e.id) ? {} : { undone: true }), before: before(s, e) };
  };
  const out = lines.map((l) => {
    const sources = l.sources.map(look);
    // A replaced line owes nothing: its ids are named, and count as cited, but nothing is said against them.
    return { id: l.id, kind: l.kind, state: l.replaced ? "replaced" : sources.length ? "cited" : "unsourced", text: l.text, sources: l.replaced ? l.sources.map((id) => ({ id })) : sources };
  });
  if (bad) return { chatState: bad.state, why: bad.why, lines: out, unlisted: [] };
  const typed = s.chain.filter((e) => isUserRole(e) && !senderOf(s, e)), uncited = typed.filter((e) => !cited.has(e.id));
  const first = uncited.length && uncited[0] === typed[0] ? [uncited[0]] : [], rest = uncited.slice(first.length), count = Math.max(0, rest.length - UNLISTED_MAX);
  const unlisted = [...first, ...rest.slice(count)].map((e) => ({ id: e.id, at: e.timestamp ?? null, ...clip(ownWords(contentText(e.message.content))) }));
  return { chatState: "found", lines: out, unlisted, ...(count ? { leftOut: { count, afterFirst: first.length > 0 } } : {}) };
}
