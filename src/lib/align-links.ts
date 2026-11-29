// An alignment question's links (§chat.alignment/card): the findings it rests on and the approach
// steps its answer shapes, resolved against the document, and the other way round, which open
// questions each step waits on. Pure, so the card's rules are tested without a DOM.
import type { AlignDocInfo, AlignQuestionInfo } from "../../shared/protocol";
import { questionStateOf } from "./align";

/** One linked item: its id and its full text. */
export interface AlignLinkTarget {
  id: string;
  text: string;
}

/** The question's links, as the card's chip row draws them. */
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

/** Whether the chip row shows at all: only when the question has a link that resolves. */
export const hasLinks = (l: AlignQuestionLinks): boolean => l.basedOn.length > 0 || l.shapes.length > 0;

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
