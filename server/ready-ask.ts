// Asking extensions about a finished branch (§app.extensions/ready-ask): who is asked, what each answer is kept as, and
// the lines and the chat's message they become. Nothing here holds a branch: a mark is kept before anything is asked,
// nobody waits for an answer, and every failure is only a line that says so.
import { randomUUID } from "node:crypto";
import { canonical } from "../pi-config/extensions/worktrees/state.ts";
import { SOVA_ASKS } from "../shared/extension-asks";
import { READY_ASK_MS, READY_STATES, READY_SUMMARY_MAX, READY_WHY, type BranchCaution, type ReadyState } from "../shared/ready-asks";
import { projectOfCheckout } from "./edit-ask-paths";
import type { ExtensionSaid, FailedAt, LandingStore, ReadyNote } from "./ready-to-land";

/** An installed extension whose description asks for `ready`, in the list's order. */
export interface ReadyAsker {
  id: string;
  title: string;
  /** Its program's address. */
  api?: string;
  /** `on`: it is asked. `off`: you turned it off. `down`: anything else that keeps it from running. */
  state: "on" | "off" | "down";
  /** Which start of its program this is, counted by this server: a branch with no answer is asked about once in each. */
  start?: number;
}

/** What a mark is kept by: the chat that made it, and the worktree's folder. */
export interface MarkedTree {
  session: string;
  path: string;
  /** The commit the worktree was made at, when known: where its work starts if git can't say. */
  madeAt?: string;
}

/** A branch its chat marked done, at the head the mark holds at. */
export interface FinishedBranch extends Pick<MarkedTree, "session" | "path"> {
  /** The project's root. */
  project: string;
  branch: string;
  commit: string;
  /** The commit the branch's own work starts from. */
  base: string;
}

const ANSWER_BYTES = 16 * 1024;
const ROUTE_MAX = 500;
/** An extension's own route: the alphabet of its page (src/lib/ext-route.ts EXT_SUB_RE). */
const ROUTE_RE = /^[A-Za-z0-9._~:%/-]+$/;
/** Branches one extension is asked about at once, but for one just marked. */
const AT_ONCE = 4;
/** Commits remembered as asked about: past it the oldest are forgotten, so one may be asked about once more. */
const ASKED_KEPT = 5000;

/** One plain line: no control, bidirectional or invisible character, cut at `max`. */
export function plainLine(v: unknown, max = READY_SUMMARY_MAX): string {
  if (typeof v !== "string") return "";
  const text = v.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/[\p{Cf}\p{Cs}\p{Co}]/gu, "").replace(/\s+/g, " ").trim();
  return [...text].slice(0, max).join("").trimEnd();
}

/** A 2xx answer's JSON; a throw for anything else, or one larger than ANSWER_BYTES. */
async function bodyOf(res: Response): Promise<unknown> {
  const reader = res.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > ANSWER_BYTES) throw new Error("too long");
      parts.push(value);
    }
  } catch (err) {
    void reader?.cancel().catch(() => {});
    throw err;
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
}

type Answer = { none: true } | { state: ReadyState; summary: string; route?: string } | { why: "nonsense" };

/** An answer as it is kept. `{}`: a project it doesn't cover. A route that isn't one of its page's is left out: what it
    says of the branch still counts. */
export function readyAnswer(raw: unknown): Answer {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { why: "nonsense" };
  if (!Object.keys(raw).length) return { none: true };
  const { state, summary, route } = raw as Record<string, unknown>;
  const text = plainLine(summary);
  if (!READY_STATES.includes(state as ReadyState) || !text) return { why: "nonsense" };
  const at = typeof route === "string" && route.length <= ROUTE_MAX && ROUTE_RE.test(route) ? route : undefined;
  return { state: state as ReadyState, summary: text, ...(at ? { route: at } : {}) };
}

/** The lines of one branch, in the askers' order. `head`: where it is now. `covers`: whether an extension last gave a
    state for this project. */
export function extensionCautions(askers: readonly ReadyAsker[], said: Readonly<Record<string, ExtensionSaid>> | undefined, head: string, covers: (ext: string) => boolean, chat: { id: string; path: string }): BranchCaution[] {
  return askers.flatMap((a): BranchCaution[] => {
    const from = { id: a.id, title: a.title };
    if (a.state !== "on") return covers(a.id) ? [{ from, state: "unchecked", text: READY_WHY[a.state] }] : [];
    const s = said && Object.hasOwn(said, a.id) ? said[a.id]! : undefined;
    if (!s || "none" in s) return [];
    if (s.commit !== head) return [{ from, state: "unsaid", text: head.slice(0, 7) }];
    if ("why" in s) return [{ from, state: "unchecked", text: READY_WHY[s.why] }];
    return [{ from, state: s.state, text: s.summary, ...(s.route ? { route: s.route, chat } : {}) }];
  });
}

/** What the chat that marked a branch is told of a failed answer. */
export function failedAnswerText(a: { title: string; branch: string; commit: string; summary: string }): string {
  return `${a.title} checked ${a.branch} at ${a.commit.slice(0, 7)}, which you marked done, and it failed: ${a.summary}${/[.!?…]$/.test(a.summary) ? "" : "."} That doesn't hold the branch. If it is right, fix it, commit, and mark the new commit done; if it isn't, tell the user why.`;
}

/** The marks kept, of one project or of all: read from the store alone, so it costs the same for one mark or many. */
export function markedTrees(store: Pick<LandingStore, "marks">, project?: string): MarkedTree[] {
  const want = project === undefined ? undefined : canonical(project);
  return store.marks().flatMap(({ sessionId, path }) => (want === undefined || canonical(projectOfCheckout(path)) === want ? [{ session: sessionId, path }] : []));
}

export interface ReadyAskDeps {
  /** Read at each question: what is on now. */
  askers(): ReadyAsker[];
  store: Pick<LandingStore, "mark" | "say" | "setCovers" | "notesFor" | "handNotes" | "addNote" | "noteInRun" | "failedKnown">;
  /** Every mark kept, of one project or of all. */
  marks(project?: string): MarkedTree[];
  /** The branch at a mark, its head read now. undefined: not marked at its head, landed, or not readable. */
  branch(t: MarkedTree): Promise<FinishedBranch | undefined>;
  /** Resolves once the extension's program answers anything, or has had its time to start. Absent: it does. */
  up?(a: ReadyAsker): Promise<void>;
  /** Queue a note, named by its id, for a chat's working agent; false when it isn't working, or its turn is only starting (the
      note made there may tell it). Absent: it never is. */
  intoRun?(session: string, id: string, text: string): Promise<boolean>;
  /** Something is kept that this chat's rows don't show yet. */
  changed(session: string): void;
  fetch: typeof fetch;
  now(): number;
}

class Slow extends Error {}

const keyOf = (t: Pick<MarkedTree, "session" | "path">, ext: string, commit: string): string => `${t.session}\n${t.path}\n${ext}\n${commit}`;
const warn = (what: string, err: unknown): void => console.warn(`[ready-ask] ${what}: ${err instanceof Error ? err.message : String(err)}`);

/** A question about one commit for one extension, from before its turn comes until its answer is kept or dropped. */
interface Question {
  key: string;
  n: number;
}
const answered = (s: ExtensionSaid | undefined, commit: string): boolean => !!s && s.commit === commit && !("why" in s);
const saidOf = (m: { said?: Record<string, ExtensionSaid> } | undefined, ext: string): ExtensionSaid | undefined => (m?.said && Object.hasOwn(m.said, ext) ? m.said[ext] : undefined);

/** The extensions that are on and have given no answer for this commit: none at all, or none that could be read. */
export const unanswered = (askers: readonly ReadyAsker[], said: Record<string, ExtensionSaid> | undefined, commit: string): string[] =>
  askers.filter((a) => a.state === "on" && !answered(saidOf({ said }, a.id), commit)).map((a) => a.id);

export class ReadyAsks {
  private n = 0;
  /** The newest question out, by branch, extension and commit: an older one's answer is dropped. */
  private readonly out = new Map<string, number>();
  /** The start of the program each of those was last asked in. */
  private readonly asked = new Map<string, number>();
  /** Read-agains under way, and what each is asked for meanwhile ("" for every project). */
  private readonly sweeps = new Map<string, Set<string>>();
  /** Per extension, the questions being asked in turn and those waiting for one. */
  private readonly turns = new Map<string, { running: number; waiting: (() => void)[] }>();
  /** Per extension, the wait for the start of its program it is in. */
  private readonly ups = new Map<string, { start: number; ready: Promise<void> }>();

  constructor(private readonly d: ReadyAskDeps) {}

  /** A branch was marked at `commit`: every extension that is on is asked. Never throws; resolved once each has
      answered or can't. */
  async ask(t: MarkedTree, commit: string): Promise<void> {
    await Promise.all(this.on().map((a) => this.about(a, t, commit, this.open(a, t, commit))));
  }

  /** A reading found no answer from these for the commit a mark holds at: each is asked once in a start of its program,
      and not while a question about it is out. */
  async askMissing(t: MarkedTree, commit: string, exts: readonly string[]): Promise<void> {
    const due = this.on().filter((a) => {
      const key = keyOf(t, a.id, commit);
      return exts.includes(a.id) && !this.out.has(key) && this.asked.get(key) !== (a.start ?? 0);
    });
    await Promise.all(due.map((a) => {
      const q = this.open(a, t, commit);
      return this.inTurn(a.id, () => this.about(a, t, commit, q));
    }));
  }

  /** The extension asked for its answers to be read again. One reading at a time each: more while it runs is one more. */
  async askAgain(ext: string, project?: string): Promise<void> {
    const waiting = this.sweeps.get(ext);
    if (waiting) return void waiting.add(project ?? "");
    const next = new Set<string>([project ?? ""]);
    this.sweeps.set(ext, next);
    try {
      while (next.size) {
        const now = next.has("") ? [undefined] : [...next];
        next.clear();
        for (const p of now) await Promise.all(this.d.marks(p).map((t) => this.inTurn(ext, () => this.again(ext, t))));
      }
    } catch (err) {
      warn(ext, err);
    } finally {
      this.sweeps.delete(ext);
    }
  }

  /** Tell the chat of a failed answer without starting a turn: at its next step while it works, else at its next turn,
      which is also where one goes that comes as a turn starts and its note was already made.
      Once: not again while a note of it waits, and that waits until the chat's transcript holds it (`notes`), so one a
      Stop kept from its next step is told at the next turn. */
  async tell(session: string, of: FailedAt, text: string): Promise<void> {
    try {
      if (this.d.store.failedKnown(session, of)) return;
      const id = randomUUID();
      this.d.store.addNote(session, { id, ext: of.ext, path: of.path, commit: of.commit });
      if (await this.d.intoRun?.(session, id, text).catch(() => false)) this.d.store.noteInRun(session, id);
    } catch (err) {
      warn(of.ext, err);
    }
  }

  /** What this chat's agent is told at its next turn: each waiting note whose answer still stands, for the commit the
      mark holds at, in that answer's own words now. One that doesn't goes untold, so the same failure is told again if
      it comes back. `reached`: when the last card note in the chat was written; `holds`: the notes in it by id, queued
      into a turn. */
  async notes(session: string, reached: number, holds: readonly string[] = []): Promise<string[]> {
    const { store } = this.d;
    const waiting = store.notesFor(session, reached, holds);
    if (!waiting.length) return [];
    const git = new Map(await Promise.all(waiting.map(async (n) => [n.id, await this.d.branch({ session, path: n.path }).catch(() => undefined)] as const)));
    // One a request took over meanwhile is that request's to tell.
    const all = store.notesFor(session, reached, holds).filter((n) => git.has(n.id));
    // Read after Git answered, in one go with what is kept of it: an answer that came meanwhile is the one told.
    const on = new Map(this.on().map((a) => [a.id, a]));
    const said = (n: ReadyNote, b: FinishedBranch | undefined): string | undefined => {
      const [a, s] = [on.get(n.ext), saidOf(store.mark(session, n.path), n.ext)];
      if (!a || b?.commit !== n.commit || s?.commit !== n.commit || !("state" in s) || s.state !== "fail") return undefined;
      return failedAnswerText({ title: a.title, branch: b.branch, commit: n.commit, summary: s.summary });
    };
    const texts = all.map((n) => said(n, git.get(n.id)));
    const ids = (told: boolean) => all.filter((_, i) => (texts[i] !== undefined) === told).map((n) => n.id);
    store.handNotes(session, ids(true), this.d.now(), ids(false));
    return texts.filter((t) => t !== undefined);
  }

  private on(): ReadyAsker[] {
    try {
      return this.d.askers().filter((a) => a.state === "on");
    } catch (err) {
      warn("the extensions asked", err);
      return [];
    }
  }

  private kept(write: () => boolean | void): boolean {
    try {
      return write() !== false;
    } catch (err) {
      warn("an answer wasn't kept", err);
      return false;
    }
  }

  private async inTurn(ext: string, run: () => Promise<void>): Promise<void> {
    const t = this.turns.get(ext) ?? { running: 0, waiting: [] };
    this.turns.set(ext, t);
    // A turn that ends hands its place on, so none is taken between the two.
    if (t.running >= AT_ONCE) await new Promise<void>((go) => t.waiting.push(go));
    else t.running++;
    try {
      await run();
    } finally {
      const next = t.waiting.shift();
      if (next) next();
      else if (--t.running === 0) this.turns.delete(ext);
    }
  }

  private open(a: ReadyAsker, t: MarkedTree, commit: string): Question {
    const q = { key: keyOf(t, a.id, commit), n: ++this.n };
    this.out.set(q.key, q.n);
    this.asked.delete(q.key);
    this.asked.set(q.key, a.start ?? 0);
    if (this.asked.size > ASKED_KEPT) this.asked.delete(this.asked.keys().next().value!);
    return q;
  }

  /** The question is over. `unasked`: it was never put, or its answer is no use, so a later reading may ask. */
  private close(q: Question, unasked = false): void {
    if (this.out.get(q.key) !== q.n) return;
    this.out.delete(q.key);
    if (unasked) this.asked.delete(q.key);
  }

  private started(a: ReadyAsker): Promise<void> {
    const start = a.start ?? 0;
    const was = this.ups.get(a.id);
    if (was?.start === start) return was.ready;
    const ready = (this.d.up?.(a) ?? Promise.resolve()).catch((err) => warn(a.id, err));
    this.ups.set(a.id, { start, ready });
    return ready;
  }

  /** Asks about `commit`, if the mark still holds there once the program is up. */
  private async about(a: ReadyAsker, t: MarkedTree, commit: string, q: Question): Promise<void> {
    try {
      await this.started(a);
      const b = await this.d.branch(t);
      const now = this.on().find((x) => x.id === a.id);
      if (this.out.get(q.key) !== q.n) return;
      if (now && b?.commit === commit) await this.one(now, b, q);
      else this.close(q, true);
    } catch (err) {
      warn(a.id, err);
      this.close(q, true);
    }
  }

  /** Asks again about a marked branch, at the head it has now. */
  private async again(ext: string, t: MarkedTree): Promise<void> {
    try {
      const b = await this.d.branch(t);
      const a = this.on().find((x) => x.id === ext);
      if (a && b) await this.one(a, b, this.open(a, t, b.commit));
    } catch (err) {
      warn(ext, err);
    }
  }

  private async one(a: ReadyAsker, b: FinishedBranch, q: Question): Promise<void> {
    try {
      const answer = await this.question(a, b);
      if (!(await this.standsFor(a.id, b))) return this.close(q, true);
      if (this.out.get(q.key) !== q.n) return;
      const said: ExtensionSaid = { commit: b.commit, at: this.d.now(), ...answer };
      this.close(q);
      // The mark is gone (taken back, or landed): so is what was asked of it.
      if (!this.kept(() => this.d.store.say(b.session, b.path, a.id, said))) return;
      if (!("why" in answer)) this.kept(() => this.d.store.setCovers(a.id, b.project, "state" in answer));
      this.d.changed(b.session);
    } catch (err) {
      warn(a.id, err);
      this.close(q, true);
    }
  }

  /** Whether an answer for this commit may take the place of what is kept: over another commit's, only while the mark
      holds here, so none ever replaces a newer commit's. */
  private async standsFor(ext: string, b: FinishedBranch): Promise<boolean> {
    for (;;) {
      const kept = saidOf(this.d.store.mark(b.session, b.path), ext)?.commit;
      if (kept === undefined || kept === b.commit) return true;
      if ((await this.d.branch(b))?.commit !== b.commit) return false;
      if (saidOf(this.d.store.mark(b.session, b.path), ext)?.commit === kept) return true;
    }
  }

  private async question(a: ReadyAsker, b: FinishedBranch): Promise<Answer | { why: "slow" | "down" }> {
    if (!a.api) return { why: "down" };
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => {
      timer = setTimeout(() => {
        no(new Slow());
        stop.abort();
      }, READY_ASK_MS);
    });
    try {
      const body = { moment: "ready", project: b.project, branch: b.branch, commit: b.commit, base: b.base, chat: b.session };
      // Straight to its program, never with a credential of Sova's. No answer at all is told apart from a wrong one.
      const asked = this.d
        .fetch(`${a.api}/api/asks/ready`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...SOVA_ASKS }, body: JSON.stringify(body), redirect: "manual", signal: stop.signal })
        .then((res) => bodyOf(res).then(readyAnswer, (): Answer => ({ why: "nonsense" })), () => ({ why: "down" as const }));
      return await Promise.race([asked, late]);
    } catch (err) {
      return { why: err instanceof Slow ? "slow" : "down" };
    } finally {
      clearTimeout(timer);
    }
  }
}
