// The session pane's light rows (LightTranscript, shared/protocol.ts): what it holds, what to ask for
// next, and how an answer lands on it. The pane reads these rows after every change to the session's
// file, so it asks only for the rows after the last one it holds and appends them; the whole branch comes
// back when the server's row set was built again since (a rewind, a fork, a fact that makes earlier rows
// read differently) or the row it names isn't on the branch, and replaces what was held.
import type { LightTranscript, TranscriptItem } from "../../shared/protocol";

/** What the pane holds: its rows, and the row set they came from. */
export interface LightHeld {
  items: TranscriptItem[] | null;
  /** The `set` of the answer the rows came from: absent before the first one, and from a server that
      sends none (it answers the whole branch every time, which is what an ask then must be). */
  set?: string;
}

/** What to ask for next: the rows after the last one held, while the copy knows the row set it came
    from; nothing (the whole branch) before the first answer, for an empty branch, and from a server
    that sent no `set`. */
export function lightAsk(held: LightHeld): { after: string; set: string } | null {
  const last = held.items?.at(-1);
  return last && held.set !== undefined ? { after: last.id, set: held.set } : null;
}

/** The rows held after `answer`: appended when it is only the rows after the last one held
    (`whole: false`), and the answer's alone otherwise — the whole branch (a first read, a rewind, a
    fork, an older server's answer) replaces them. A row id already held is kept once: the server cuts
    an answer after the row it is given (and answers the whole branch when that id repeats), so this
    only guards against an answer overlapping what is held — a file whose own rows repeat an entry id
    cannot be appended to exactly by id at all; this at least never doubles a row. */
export function mergeLight(held: LightHeld, answer: LightTranscript): LightHeld {
  if (answer.whole !== false || held.items === null) return { items: answer.items, set: answer.set };
  const have = new Set(held.items.map((it) => it.id));
  const added = answer.items.filter((it) => !have.has(it.id));
  return added.length ? { items: [...held.items, ...added], set: answer.set } : { items: held.items, set: answer.set };
}
