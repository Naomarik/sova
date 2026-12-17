// Rebuild proof from the active branch. A journal entry isn't evidence by itself.
import { createHash } from "node:crypto";
import type { HEntry } from "../shared/harness";
import { applyAlignCall, optionLetter, projectSafeDecision, type AlignQuestion, type RecordedDecision } from "../pi-config/extensions/mode/align.ts";
import { typedGoAhead } from "../pi-config/extensions/worktrees/landing.ts";
import { alignDocsIn } from "./align-state";
import { newestUserMessageIn } from "./merge-queue/typed-word";

export type Issue = { id: string; topic: string; premise: string };
export type Link = { doc: string; q: string; revision: string };
export type Proof = { source: string; statement: string; entry: string; ask: string; doc?: string; decision?: RecordedDecision };
export type Question = Issue & { token: string; link?: Link; after?: string };
export const hash = (...parts: string[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const same = (a: string, b: string) => flat(a) === flat(b);
const safe = (s: string) => !!s.trim() && s.length <= 600 && !/[\r\n\0]/.test(s) && projectSafeDecision({ text: s } as RecordedDecision);
const choice = (s: string) => safe(s) && !typedGoAhead(s) && !/^(?:go ahead|proceed|ok(?:ay)?|do it|approved?|land|merge|you decide|your call)[.! ]*$/i.test(s);
const revision = (q: AlignQuestion) => hash(JSON.stringify([q.spec, q.ask, q.topic, q.context, q.options, q.recommendation, q.decisionHistory]));

export function activeLink(issue: Issue, history: HEntry[]): Link | undefined {
  const open = alignDocsIn(history).flatMap(doc => doc.phase === "dropped" || doc.phase === "done" ? [] : doc.questions
    .filter(q => !q.dropped && !q.decision && q.spec === issue.id && same(q.ask, issue.topic))
    .map(q => ({ doc: doc.id, q: q.id, revision: revision(q) })));
  return open.length === 1 ? open[0] : undefined;
}

// The card composes an ordinary user message. Require the actual doc, question
// and option, not just a substring or the tool's claimed basis.
function cardPick(line: string, doc: string, q: AlignQuestion, d: Pick<RecordedDecision, "basis" | "text">) {
  if (!line.startsWith(`${doc}: `)) return false;
  const body = line.slice(doc.length + 2);
  if (d.basis === "accepted-recommendation" && d.text === flat(q.recommendation.choice)) {
    if (body === "go with your recommendations for every open question, and go ahead.") return true;
    const recs = /^take your recommendation on (q\d+(?:, q\d+)*(?: and q\d+)?)\.(?: My answers: .+\.)?$/.exec(body);
    if (recs?.[1]?.split(/, | and /).includes(q.id)) return true;
  }
  const picks = /(?:^my|\. My) answers: (.+)\.$/.exec(body)?.[1]?.split("; ");
  return q.options?.some((o, i) => same(o.label, d.text) && picks?.includes(`${q.id.slice(1)}${optionLetter(i)} — ${o.label}`));
}

function personal(history: readonly HEntry[], index: number) {
  if (history[index]?.kind !== "user") return "";
  const message = newestUserMessageIn(history.filter((h, i) => i <= index || h.kind === "state"));
  return message.sentBy ? "" : message.text.trim();
}

export function resolveSpecQuestion(issue: Question, session: string, history: readonly HEntry[]): Proof[] {
  const out: Proof[] = [];
  const tag = `Spec ${issue.token}`;
  const source = (statement: string, ...entries: string[]) => hash(session, issue.token, issue.id, issue.topic, issue.premise, statement, ...entries);
  let ask: string | undefined;
  const floor = issue.after ? history.findIndex(h => h.id === issue.after) : -1;
  for (let i = floor + 1; issue.token && i < history.length; i++) {
    const entry = history[i]!;
    if (!entry.id) continue;
    if (entry.kind === "assistant" && entry.blocks.some(b => b.type === "text" && b.text.split("\n").some(line =>
      same(line, `${tag} (${issue.id}): ${issue.topic}`) || same(line, `${tag}: ${issue.topic}`)))) ask = entry.id;
    if (!ask || entry.kind !== "user") continue;
    for (const line of personal(history, i).split("\n")) {
      if (!line.startsWith(`${tag}: `)) continue;
      const statement = line.slice(tag.length + 2).trim();
      if (choice(statement)) out.push({ source: source(statement, ask, entry.id), ask, entry: entry.id, statement });
    }
  }
  for (const doc of alignDocsIn(history)) {
    if (doc.phase === "dropped") continue;
    for (const q of doc.questions) {
      const d = q.decision;
      if (q.dropped || !d?.id || d.target !== issue.id || q.spec !== issue.id || !same(d.ask, q.ask) || !same(q.ask, issue.topic)) continue;
      if (!(d.basis === "stated" || d.basis === "accepted-recommendation") || !projectSafeDecision(d) || !choice(d.text)) continue;
      const linked = issue.link?.doc === doc.id && issue.link.q === q.id && issue.link.revision === revision(q);
      if (issue.link && !linked) continue;
      // A Spec tag from another premise is never an ordinary Align answer.
      if (/^Spec [a-f0-9]{16}$/.test(q.topic) && issue.token && !same(q.topic, tag)) continue;
      let open = -1;
      for (let i = 0; i < history.length; i++) {
        const e = history[i]!;
        if (!(e.kind === "tool-result" && e.tool === "align" && !e.isError || e.kind === "state" && e.key === "align-doc")) continue;
        const event = alignDocsIn([e]).find(a => a.id === doc.id);
        if (!event) continue;
        const earlier = event.questions.find(a => a.id === q.id);
        if (!earlier || earlier.dropped || event.phase === "dropped" || revision(earlier) !== revision(q)) { open = -1; continue; }
        if (!earlier.decision) { if (open < 0) open = i; continue; }
        if (earlier.decision.id !== d.id) { open = -1; continue; }
        if (open < 0 || JSON.stringify(earlier.decision) !== JSON.stringify(d)) break;
        for (let j = Math.max(open, floor) + 1; j < i; j++) {
          const reply = personal(history, j);
          if (!reply) continue;
          const lines = reply.split("\n");
          const tagged = !!issue.token && lines.some(line => same(line, `${tag}: ${d.text}`));
          if (issue.token && !tagged && !linked && !same(q.topic, tag)) continue;
          const direct = same(reply, d.text) && doc.questions.length === 1;
          if (!tagged && !direct && !lines.some(line => same(line, `${q.ask}: ${d.text}`) || cardPick(line, doc.id, q, d))) continue;
          const user = history[j]!, asked = history[open]!;
          if (!user.id || !asked.id || !e.id) continue;
          out.push({ source: source(d.text, doc.id, q.id, revision(q), JSON.stringify(d), asked.id, user.id, e.id), doc: doc.id, decision: d, entry: user.id, ask: asked.id, statement: d.text });
        }
        break;
      }
    }
  }
  return out;
}

// The host has identified these open questions. Re-check on the *live*
// branch just before appending, even if the user switched Align off or the
// agent already answered. One normal Align snapshot per changed document.
export function closeLinkedCards(rows: Question[], history: HEntry[], now: string) {
  const docs = alignDocsIn(history);
  return docs.flatMap(doc => {
    if (doc.phase === "dropped" || doc.phase === "done") return [];
    const ops = [];
    for (const q of doc.questions) {
      if (q.decision || q.dropped) continue;
      const related = rows.filter(r => r.id === q.spec && same(r.topic, q.ask) && (r.link ?
        r.link.doc === doc.id && r.link.q === q.id && r.link.revision === revision(q) : q.topic === `Spec ${r.token}`));
      if (related.length !== 1) continue;
      const row = related[0]!;
      const floor = row.after ? history.findIndex(h => h.id === row.after) : -1;
      if (row.after && floor < 0) continue;
      let start = -1;
      const choices = new Map<string, boolean>();
      for (let i = 0; i < history.length; i++) {
        const e = history[i]!;
        if (e.kind === "tool-result" && e.tool === "align" || e.kind === "state" && e.key === "align-doc") {
          const event = alignDocsIn([e]).find(d => d.id === doc.id);
          if (!event) continue;
          const old = event.questions.find(a => a.id === q.id);
          if (!old || old.decision || old.dropped || revision(old) !== revision(q)) { start = -1; choices.clear(); }
          else if (start < 0) start = i;
          continue;
        }
        if (i <= floor || start < 0 || !e.id || e.kind !== "user") continue;
        for (const line of personal(history, i).split("\n")) {
          const tag = `Spec ${row.token}: `;
          if (line.startsWith(tag)) choices.set(line.slice(tag.length).trim(), false);
          const rec = flat(q.recommendation.choice);
          if (cardPick(line, doc.id, q, { basis: "accepted-recommendation", text: rec })) choices.set(rec, true);
          for (const o of q.options ?? []) if (cardPick(line, doc.id, q, { basis: "stated", text: o.label })) choices.set(o.label, false);
        }
      }
      if (choices.size !== 1) continue;
      const [text, accept] = [...choices][0]!;
      if (choice(text)) ops.push(accept ? { op: "accept", qs: [q.id] } : { op: "decide", q: q.id, basis: "stated", decision: text });
    }
    if (!ops.length) return [];
    const { details } = applyAlignCall(docs, { doc: doc.id, ops }, { now, readFile: () => "" });
    for (const q of details.doc?.questions ?? []) {
      if (q.decision?.id && !doc.questions.find(old => old.id === q.id)?.decision) q.decision.recordedBy = "Sova";
    }
    return [details];
  });
}
