// What a line of a record has to look like: its fields, and the earlier lines it points to. Asked of each line when a
// record is read and before one is written, so that a line changed by hand is found out, never taken for something else.
import type { LedgerFact, LedgerLine } from "../../shared/spec-ledger";

type Is = (v: unknown) => boolean;
const str: Is = (v) => typeof v === "string", num: Is = (v) => Number.isInteger(v) && (v as number) > 0, yes: Is = (v) => v === true, bool: Is = (v) => typeof v === "boolean";
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const one = (...of: string[]): Is => (v) => of.includes(v as string), maybe = (is: Is): Is => (v) => v === undefined || is(v), or = (a: Is, b: Is): Is => (v) => a(v) || b(v), none: Is = (v) => v === null;
const list = (is: Is): Is => (v) => Array.isArray(v) && v.every(is), map = (is: Is): Is => (v) => obj(v) && Object.values(v).every(is);
const has = (fields: Record<string, Is>): Is => (v) => obj(v) && Object.entries(fields).every(([k, is]) => is(v[k]));

const strs = list(str), at = { find: str, round: num }, rounds = list(has(at)), source = has({ from: one("card", "reply"), session: str });
const version = has({ rev: str, words: maybe(str), files: maybe(str), commit: or(str, none), unreadable: maybe(str) });
const finding = has({ id: str, kind: one("stale", "differs", "choice"), line: maybe(str), about: maybe(str), with: maybe(str), home: maybe(str), undecided: maybe(yes), agreed: str, built: str, why: str, cost: maybe(str) });
const group = has({ g: str, promises: strs, lines: strs, weight: (v) => typeof v === "number", area: maybe(str), tooLarge: maybe(str) }), pair: Is = (v) => strs(v) && (v as unknown[]).length === 2;
const job = (v: unknown) => obj(v) && (v.why === "last" || (v.why === "look" ? has(at)(v) : one("group", "again")(v.why) && str(v.g)));

/** Every kind there is: a new one has to be added here, or nothing compiles. */
const SHAPES: { [K in LedgerFact["kind"]]: Is } = {
  snapshot: has({ root: str, list: maybe(has({ hash: str, text: str })), rows: maybe(list(has({ id: str, title: str, change: str, rev: str, words: str, decisions: maybe(strs) }))), beside: maybe(obj) }),
  plan: has({ root: str, version: str, lines: map(str), links: list(pair), groups: list(group), last: has({ lines: strs }), settled: bool }),
  assign: has({ root: str, plan: num, to: str, seat: str, job, subjects: strs }),
  release: has({ assign: num, why: str }),
  again: has({ root: str, subjects: strs }),
  look: has({ root: str, subjects: strs, ...at }),
  files: has({ fh: str, files: map(or(str, none)) }),
  begin: has({ root: str, subject: str, draft: maybe(str), assign: maybe(num), version, saw: list(has({ ...at, fix: maybe(num) })) }),
  review: has({ begin: num, verdict: one("matches", "differs", "unchecked"), why: maybe(str), tried: list(has({ what: str })), found: list(finding), still: rounds, settled: rounds, mistaken: maybe(list(has({ ...at, why: str }))), moves: maybe(yes), links: maybe(list(pair)) }),
  result: has({ root: str, items: list(has({ promise: maybe(str), line: maybe(str), said: one("met", "partly", "not-met", "stopped"), part: maybe(str), question: maybe(str), asked: maybe(str), fixes: maybe(has(at)) })) }),
  nobody: has({ root: str, promise: str, why: str }),
  "ask-end": has({ ask: str, how: one("answered", "withdrawn") }),
  intent: has({ root: str, promise: str, pin: maybe(str), why: str }),
  card: has({ session: str, card: str, made: str }),
  answer: has({ items: list(has({ ...at, step: one("asked", "given", "released", "replaced", "dropped"), choice: maybe(one("accept", "change")), decision: maybe(str), text: maybe(str), why: maybe(str), source })) }),
  sent: has({ items: list(has({ ...at, to: str, name: str })) }),
  from: has({ work: str, line: num, root: str, fixed: maybe(rounds), still: maybe(rounds), settled: maybe(rounds), accepted: maybe(rounds), mistaken: maybe(list(has({ ...at, why: str }))) }),
  removed: has({ folder: str, main: str }),
  "open-written": has({ root: str, added: map(strs), removed: map(strs) }),
  mark: has({ id: str, step: one("prepared", "complete"), root: str, branch: str, commit: str, works: strs, draft: maybe(str), plan: maybe(num), pins: maybe(map(str)), revs: maybe(map(str)), counts: maybe(obj) }),
  unmark: has({ mark: str, why: str }),
  reply: has({ of: num, session: str, entry: str }),
  landed: has({ root: str, run: str, target: str, commit: str, pins: map(str), open: map(strs) }),
};
export const isKnown = (line: LedgerLine): boolean => Object.hasOwn(SHAPES, line.kind);

/** Its own fields alone, whatever it points to. */
export const looksRight = (line: LedgerLine): boolean => !isKnown(line) || (SHAPES[line.kind](line) && by(line.by));
const by = has({ role: one("server", "chat", "worker"), session: maybe(str), chat: maybe(str), name: maybe(str) });

/** What is wrong with it. `before`: the lines there are before it, the first being number 2. A kind nobody here knows is a newer Sova's. */
export function wrongWith(line: LedgerLine, before: readonly LedgerLine[]): string | undefined {
  if (!isKnown(line)) return;
  if (!looksRight(line)) return `isn't a ${line.kind} as it should be`;
  const points = (seq: number, ...kinds: string[]) => (kinds.includes(before[seq - 2]?.kind ?? "") ? undefined : `points to line ${seq}, which is no ${kinds.join(" or ")}`);
  switch (line.kind) {
    case "assign": return points(line.plan, "plan");
    case "release": return points(line.assign, "assign");
    case "review": return points(line.begin, "begin");
    case "ask-end": return points(Number.parseInt(line.ask, 10), "result", "nobody");
    case "result": return line.items.map((i) => (i.asked === undefined ? undefined : points(Number.parseInt(i.asked, 10), "result"))).find(Boolean);
    case "reply": return points(line.of, "mark", "answer");
    case "begin": {
      const { files } = line.version;
      if (files !== undefined && !before.some((l) => l.kind === "files" && l.fh === files)) return "names a set of files that isn't on record";
      return line.assign === undefined ? undefined : points(line.assign, "assign");
    }
    default: return undefined;
  }
}
