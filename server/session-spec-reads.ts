import type { HEntry } from '../shared/harness';
import type { SpecRead } from '../shared/session-spec';
import { answerText, scanSpecAnswer } from './spec-activity';
import { NO_SPEC_HERE } from './spec-coding-tool';

export const promiseId = (value: unknown): string | undefined =>
  typeof value === 'string' && /^§[\w-]+(?:[./][\w-]+)*$/u.test(value.trim()) ? value.trim() : undefined;

export interface Passage {
  id?: string;
  title?: string;
  kind: SpecRead;
  frame?: boolean;
  wording?: string;
}

type Fields = Record<string, unknown>;
export const object = (v: unknown): Fields => v && typeof v === 'object' && !Array.isArray(v) ? v as Fields : {};
const items = (v: unknown) => Array.isArray(v) ? v.map(object) : [];
const titleOf = (v: unknown) => typeof v === 'string' && v.trim() ? v : undefined;

/** A cursor binds the answer to a particular input fingerprint. Don't join fragments merely
 * because they name the same promise or have the same length. Use one reader per actor. */
export function passageReader() {
  const continuations = new Map<string, { end: number; total: number }>();
  const key = (root: string, id: string, draft: unknown, cursor: unknown) => JSON.stringify([root, id, draft, cursor]);
  return (root: string, args: Fields, result?: HEntry): Passage[] => {
    const failed = (kind: SpecRead) => [{ id: promiseId(args.id), kind }];
    if (!result || result.kind !== 'tool-result') return failed('missing');
    if (result.isError) return failed('failed');
    const text = answerText(result);
    if (text.trim() === NO_SPEC_HERE) return failed('no-spec');
    const scan = scanSpecAnswer(text);
    if (!scan.answered) return failed(scan.incomplete ? 'unreadable' : 'failed');
    const answer = object(JSON.parse(text));
    if (answer.command !== args.op) return failed('unreadable');
    const out: Passage[] = [];
    const titles = new Map<string, string | undefined>();
    const note = (item: Fields) => {
      const id = promiseId(item.id);
      if (id) titles.set(id, titleOf(item.title));
    };
    for (const item of [...items(answer.lines), object(answer.seed), object(answer.area)]) {
      note(item);
      note(object(item.part));
    }
    for (const frame of [false, true]) {
      for (const item of items(frame ? object(answer.frame).items : answer.items)) {
        note(item);
        items(item.parts).forEach(note);
        if (answer.command !== 'read') continue;
        const id = promiseId(item.id);
        if (!id) continue;
        const { start, end, total, complete } = object(item.fragment);
        const wording = typeof item.text === 'string' && item.text ? item.text : undefined;
        if (!wording) continue; // Title alone is never proof of delivery.
        let whole = complete === true || (frame && item.fragment === undefined);
        if (typeof start === 'number' && typeof end === 'number' && typeof total === 'number' && end <= total && end > start) {
          const previous = continuations.get(key(root, id, args.draft, args.cursor));
          const contiguous = start === 0 || (previous?.end === start && previous.total === total);
          whole = contiguous && end === total;
          if (contiguous && !whole && typeof answer.next === 'string') {
            continuations.set(key(root, id, args.draft, answer.next), { end, total });
          }
        }
        out.push({ id, title: titles.get(id), frame, wording, kind: whole ? 'read' : 'partial' });
      }
    }
    const delivered = new Set(out.map((p) => p.id));
    for (const raw of scan.deliveries.keys()) {
      const id = promiseId(raw);
      if (id && !delivered.has(id)) out.push({ id, title: titles.get(id), kind: 'match' });
    }
    if (!out.length && answer.command === 'read') return failed('unreadable');
    return out;
  };
}
