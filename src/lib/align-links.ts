// An alignment question's links (§chat.alignment/card): the findings it rests on and the approach
// steps its answer shapes, resolved against the document, the one closed line that names them, and
// the other way round, which open questions each step waits on and how its marker reads. Pure, so
// the card's rules are tested without a DOM.
import type { AlignDocInfo, AlignQuestionInfo } from "../../shared/protocol";
import { questionStateOf } from "./align";

/** One linked item: its id and its full text. */
export interface AlignLinkTarget {
  id: string;
  text: string;
}

/** The question's links, as the card's links line and its panel draw them. */
export interface AlignQuestionLinks {
  basedOn: AlignLinkTarget[];
  shapes: AlignLinkTarget[];
}

/** Ids resolved in order, each once; an id the document doesn't hold (an older or hand-edited one) is left out. */
function resolve(ids: readonly string[] | undefined, items: readonly { id: string; text: string }[]): AlignLinkTarget[] {
  if (!ids?.length) return [];
  const byId = new Map(items.map((i) => [i.id, i.text]));
  const seen = new Set<string>();
  const out: AlignLinkTarget[] = [];
  for (const id of ids) {
    const text = byId.get(id);
    if (text === undefined || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, text });
  }
  return out;
}

/** The findings `q` is based on and the steps it shapes, each present in `doc`. */
export function questionLinks(doc: Pick<AlignDocInfo, "findings" | "approach">, q: Pick<AlignQuestionInfo, "basedOn" | "shapes">): AlignQuestionLinks {
  return { basedOn: resolve(q.basedOn, doc.findings), shapes: resolve(q.shapes, doc.approach) };
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * The question's closed links line: "Based on 2 findings · shapes 3 steps", naming only the parts it
 * has ("Based on 1 finding", "Shapes 2 steps"), the first word capitalised; null when no link
 * resolves, so the line doesn't show at all.
 */
export function linksLine(l: AlignQuestionLinks): string | null {
  const parts: string[] = [];
  if (l.basedOn.length > 0) parts.push(`based on ${count(l.basedOn.length, "finding", "findings")}`);
  if (l.shapes.length > 0) parts.push(`shapes ${count(l.shapes.length, "step", "steps")}`);
  if (parts.length === 0) return null;
  const line = parts.join(" · ");
  return line[0]!.toUpperCase() + line.slice(1);
}

/** An open question a step waits on. */
export interface AlignWaitingQuestion {
  id: string;
  topic: string;
  ask: string;
}

/**
 * Per approach step id, the open questions whose answer shapes it, in the questions' order. A
 * decided or dropped question adds nothing; a step no open question shapes has no entry.
 */
export function waitsOn(doc: Pick<AlignDocInfo, "approach" | "questions">): Record<string, AlignWaitingQuestion[]> {
  const steps = new Set(doc.approach.map((a) => a.id));
  const out: Record<string, AlignWaitingQuestion[]> = {};
  for (const q of doc.questions) {
    if (questionStateOf(q) !== "open") continue;
    for (const id of new Set(q.shapes ?? [])) {
      if (!steps.has(id)) continue;
      (out[id] ??= []).push({ id: q.id, topic: q.topic, ask: q.ask });
    }
  }
  return out;
}

/** A step's one waits-on marker: its text ("waits on q1, q2") and its accessible name ("Waits on q1, q2"). */
export function waitsOnMarker(qs: readonly AlignWaitingQuestion[]): { text: string; label: string } {
  const ids = qs.map((q) => q.id).join(", ");
  return { text: `waits on ${ids}`, label: `Waits on ${ids}` };
}
