// Asking extensions before an agent's edit (§app.extensions/edit-ask): the server's half. A chat asks here before each
// edit or write (server/harness/pi/edit-ask.ts); this finds which extensions cover the file, asks them together with
// two seconds between them, and answers. Everything that goes wrong lets the edit through and is said in the chat:
// nothing here may stop an edit but an extension's own refusal.
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { CHANGE_MAX, EDIT_ALLOWED_NOTE, EDIT_ASK_MS, type EditAsk, type EditMark, type EditNote, type EditReport, type EditVerdict, type HelperRefusal, type SessionEdits } from "../shared/edit-asks";
import { SOVA_ASKS } from "../shared/extension-asks";
import { type EditPlace, editGlobs, type EditTarget, editTarget } from "./edit-ask-paths";
import { endPermits, endPermitsOf, type MarkRecord, type Permit, readMarks, saveMarks, sessionOfMark } from "./edit-marks";
import { readStore, writeJsonStore } from "./state-file";
import { stateRoot } from "./state-root";

/** An installed extension that asks to be asked about edits, and that you let refuse them. */
export interface EditGuard {
  id: string;
  title: string;
  /** Its program's address. */
  api?: string;
  /** `on`: it can be asked. `off`: you turned it off. `down`: anything else that keeps it from running. */
  state: "on" | "off" | "down";
}

/** Whether an extension can refuse edits now (`on`), or why not: as a guard's state, or `gone`: removed, `unasked`: it no
    longer asks to be asked, `unlet`: you switched off letting it. */
export type EditStanding = EditGuard["state"] | "gone" | "unasked" | "unlet";

/** Who a chat is: the chat that started it (a helper), and the modes on in the chat at the top. */
export interface EditSession {
  parent?: string;
  /** What the chat that started it calls it. */
  name?: string;
  modesOn: readonly string[];
}

export interface EditAskDeps {
  /** Read at each edit: what is on now. */
  guards(): EditGuard[];
  session(id: string): EditSession;
  /** Folders added to Sova as projects, for one that is no git checkout. */
  roots(): readonly string[];
  /** A chat elsewhere: its files aren't this computer's. */
  remote(cwd: string): boolean;
  /** Every helper under a chat, at any depth. */
  helpers(id: string): HelperRefusal["session"][];
  /** The last row of a chat, where a helper's line stands. */
  lastRow(id: string): Promise<string | null>;
  archived(id: string): boolean;
  standing(ext: string): EditStanding;
  /** The process a chat runs in, null when it runs in none; undefined while that can't be said (Sova just started). */
  process(id: string): string | null | undefined;
  /** Tell a chat's working agent; false when it isn't working. */
  tell(id: string, text: string): Promise<boolean>;
  fetch: typeof fetch;
  now(): number;
}

/** What a late press on Allow Once is told, by why its extension can't refuse edits any more. */
const CANT_REFUSE: Record<Exclude<EditStanding, "on">, (title: string) => string> = {
  off: (t) => `${t} is off.`,
  down: (t) => `${t} isn't running.`,
  gone: (t) => `${t} was removed.`,
  unasked: (t) => `${t} no longer refuses edits.`,
  unlet: (t) => `\u201cLet ${t} refuse edits\u201d is switched off.`,
};
const WHY = { slow: "it took too long", off: "it's off", down: "it isn't answering", nonsense: "its answer made no sense", server: "Sova wasn't answering" } as const;
type Why = keyof typeof WHY;

/** After a late answer an extension isn't waited for again this long. */
export const SLOW_MS = 60_000;
const GLOBS_MAX = 200;
const GLOB_CHARS = 500;
/** All of an extension's globs in a project together, so that matching them never holds the server up. */
const GLOBS_CHARS = 20_000;
const REASON_MAX = 500;
const ANSWER_BYTES = 256 * 1024;
const OVER_MAX = 1_000;

/** What an extension last said it covers in a project. */
interface Coverage {
  globs: string[];
  covers: (p: EditPlace) => boolean;
  /** How often it had been told to read again when this was asked for (EditAsks.asOf): behind now, it is read again. */
  asOf: number;
}

class Slow extends Error {}
class Down extends Error {}

const coverageFile = (): string => join(stateRoot(), "extension-edit-coverage.json");
const at = (ext: string, project: string): string => `${ext}\n${project}`;

/** The globs that are taken: whole ones, in the order given, until the first that goes over what all may hold. */
function usable(paths: readonly unknown[]): string[] {
  const out: string[] = [];
  let letters = 0;
  for (const p of paths) {
    if (typeof p !== "string" || !p.trim() || p.length > GLOB_CHARS) continue;
    if (out.length === GLOBS_MAX || (letters += p.length) > GLOBS_CHARS) break;
    out.push(p);
  }
  return out;
}

/** Someone else's words inside a sentence of Sova's: one line, with nothing in it that isn't seen or that turns the text
    around, so they can't pass for more than they are. */
export const oneLine = (text: string): string => text.replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/[\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/gu, "").replace(/ {2,}/g, " ").trim();

/** Plain text for the agent, at most REASON_MAX long; null when there is none. */
function reasonOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  return [...oneLine(v)].slice(0, REASON_MAX).join("") || null;
}
/** What the agent reads. */
export const refusalText = (title: string, reason: string): string => `${oneLine(title)} refused this edit: ${reason}${/[.!?…]$/.test(reason) ? "" : "."} Nothing was changed.`;

export class EditAsks {
  private readonly coverage = new Map<string, Coverage>();
  private readonly reading = new Map<string, { asOf: number; read?: Promise<Coverage> }>();
  /** How often what an extension covers, in one project or in all, was said to have changed. */
  private readonly changes = new Map<string, number>();
  /** Questions whose chat has stopped waiting: what comes for one now changes nothing. */
  private readonly over = new Set<string>();
  /** Until when an extension isn't waited for. */
  private readonly slowUntil = new Map<string, number>();
  /** Which chats heard that an extension didn't say which files it covers now: once each. */
  private readonly unknownSaid = new Set<string>();
  private readonly listeners = new Set<(sessions: string[] | "all") => void>();
  private loaded: string | null = null;

  constructor(private readonly d: EditAskDeps) {}

  /** These chats' marks changed, or what may be allowed in any. */
  onNews(fn: (sessions: string[] | "all") => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** Whether anything is to be asked: while not, a chat asks the server nothing. */
  asking(): boolean {
    this.load();
    return this.d.guards().some((g) => g.state === "on" || [...this.coverage.keys()].some((k) => k.startsWith(`${g.id}\n`)));
  }

  // ---- an edit ------------------------------------------------------------------------------------

  /** Never throws, and answers within EDIT_ASK_MS. */
  async ask(a: EditAsk): Promise<EditVerdict> {
    try {
      const guards = this.d.guards();
      if (!guards.length || this.d.remote(a.cwd)) return { ok: true };
      const target = editTarget(a.cwd, a.path, () => [a.cwd, ...this.d.roots()]);
      if (!target.places.length) return { ok: true };
      return await this.askAll(a, guards, target);
    } catch (err) {
      console.warn(`[edit-ask] ${err instanceof Error ? err.message : String(err)}`);
      return { ok: true };
    }
  }

  private async askAll(a: EditAsk, guards: EditGuard[], target: EditTarget): Promise<EditVerdict> {
    const who = this.d.session(a.sessionId);
    const top = this.topOf(a.sessionId);
    const stop = new AbortController();
    const late = setTimeout(() => stop.abort(new Slow()), EDIT_ASK_MS);
    const skipped: { g: EditGuard; place: EditPlace; why: Why }[] = [];
    let lent = false;
    let answered = false;
    try {
      const refused = await new Promise<{ g: EditGuard; place: EditPlace; reason: string } | null>((done) => {
        let left = guards.length;
        const one = async (g: EditGuard) => {
          try {
            const place = await this.covered(g, target, a.sessionId, stop.signal, (p, why) => skipped.push({ g, place: p, why }));
            if (!place || answered) return;
            // One that is off refuses nothing: an allowance waits until it is on again.
            if (g.state !== "on") return void skipped.push({ g, place, why: g.state });
            // Taken in the step that finds it, so of two edits at once only one is let through.
            if (this.lend(top, g.id, target.key, a)) return void (lent = true);
            if (!g.api) return void skipped.push({ g, place, why: "down" });
            if (this.isSlow(g.id)) return void skipped.push({ g, place, why: "slow" });
            const answer = await this.question(g, a, place, who, stop.signal);
            if ("refuse" in answer) done({ g, place, reason: answer.refuse });
            else if ("why" in answer) skipped.push({ g, place, why: answer.why });
          } catch (err) {
            console.warn(`[edit-ask] ${g.id}: ${err instanceof Error ? err.message : String(err)}`);
          } finally {
            if (--left === 0) done(null);
          }
        };
        for (const g of guards) void one(g);
      });
      answered = true;
      // The chat gave up, made the edit and said so: how it ends is told apart (ended).
      if (this.over.has(a.ask)) return { ok: true };
      if (refused) {
        // An edit another extension refused doesn't use one up.
        this.settle(a.sessionId, a.ask, false);
        const { g, place, reason } = refused;
        const after = who.parent ? await Promise.race([this.d.lastRow(who.parent).catch(() => null), new Promise<undefined>((r) => setTimeout(r, 200))]) : undefined;
        if (this.over.has(a.ask)) return { ok: true };
        this.mark(a, [{ ext: g.id, title: g.title, file: place.file, key: target.key, state: "refused", reason, ...(after !== undefined ? { after } : {}), ...(who.name ? { by: who.name } : {}) }]);
        return { refuse: refusalText(g.title, reason) };
      }
      if (skipped.length) this.mark(a, skipped.map(({ g, place, why }) => ({ ext: g.id, title: g.title, file: place.file, key: target.key, state: "unchecked" as const, why: WHY[why] })));
      return lent ? { ok: true, allowed: true } : { ok: true };
    } finally {
      answered = true;
      clearTimeout(late);
      // Whoever is still being asked isn't waited for.
      stop.abort(new Error("answered"));
    }
  }

  /** The place an extension covers, or null. When what it covers was never heard, or may have
      changed since, and can't be read, the chat hears so once. */
  private async covered(g: EditGuard, target: EditTarget, session: string, signal: AbortSignal, unheard: (p: EditPlace, why: Why) => void): Promise<EditPlace | null> {
    this.load();
    let unread: { place: EditPlace; why: Why } | null = null;
    for (const place of target.places) {
      let c = this.coverage.get(at(g.id, place.project));
      if (g.state === "on" && g.api && (!c || c.asOf !== this.asOf(g.id, place.project))) {
        let why: Why | null = "slow";
        if (!this.isSlow(g.id))
          try {
            c = await this.readCoverage(g, place.project, signal);
            why = null;
          } catch (err) {
            why = this.failed(g, err);
          }
        if (why) unread ??= { place, why };
      }
      if (c?.covers(place)) return place;
    }
    const said = `${session}\n${g.id}`;
    if (unread && !this.unknownSaid.has(said)) {
      this.unknownSaid.add(said);
      unheard(unread.place, unread.why);
    }
    return null;
  }

  private readCoverage(g: EditGuard, project: string, signal: AbortSignal): Promise<Coverage> {
    const key = at(g.id, project);
    const asOf = this.asOf(g.id, project);
    let r = this.reading.get(key);
    // One asked for before the extension said it changed may hold what it covered before that.
    if (r?.asOf !== asOf) {
      const mine: typeof r = { asOf };
      this.reading.set(key, mine);
      mine.read = (async () => {
        const own = AbortSignal.timeout(EDIT_ASK_MS);
        const body = await this.json(g, `/api/asks/edit?project=${encodeURIComponent(project)}`, {}, own);
        const paths = (body as { paths?: unknown } | null)?.paths;
        if (!Array.isArray(paths)) throw new TypeError("no paths");
        const globs = usable(paths);
        const c: Coverage = { globs, covers: editGlobs(globs), asOf };
        // A newer read of it, or its removal, has taken this one's place.
        if (this.reading.get(key) !== mine) return c;
        const before = this.coverage.get(key);
        this.coverage.set(key, c);
        if (before?.globs.join("\n") !== globs.join("\n")) this.save();
        return c;
      })();
      const done = () => void (this.reading.get(key) === mine && this.reading.delete(key));
      mine.read.then(done, done);
      r = mine;
    }
    return Promise.race([r!.read!, new Promise<never>((_, no) => signal.addEventListener("abort", () => no(signal.reason), { once: true }))]);
  }

  private async question(g: EditGuard, a: EditAsk, place: EditPlace, who: EditSession, signal: AbortSignal): Promise<{ allow: true } | { refuse: string } | { why: Why } | Record<string, never>> {
    try {
      const body = {
        moment: "edit",
        project: place.project,
        checkout: place.checkout,
        session: a.sessionId,
        caller: `${who.parent ? "helper" : "chat"}:${a.sessionId}`,
        tool: a.tool,
        path: place.file,
        change: a.change,
        modesOn: [...((!who.parent && a.modesOn) || who.modesOn)],
      };
      const v = (await this.json(g, "/api/asks/edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, signal)) as { allow?: unknown; refuse?: unknown } | null;
      if (v && typeof v === "object" && v.refuse === undefined && v.allow === true) return { allow: true };
      const reason = v && typeof v === "object" && v.allow === undefined ? reasonOf(v.refuse) : null;
      return reason ? { refuse: reason } : { why: "nonsense" };
    } catch (err) {
      const why = this.failed(g, err);
      return why ? { why } : {};
    }
  }

  private async json(g: EditGuard, tail: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
    let res: Response;
    try {
      // Straight to its program, never with a credential of Sova's.
      res = await this.d.fetch(`${g.api}${tail}`, { ...init, headers: { ...(init.headers as Record<string, string>), ...SOVA_ASKS }, redirect: "manual", signal });
    } catch (err) {
      if (signal.aborted) throw signal.reason;
      throw new Down(err instanceof Error ? err.message : String(err));
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new TypeError(`HTTP ${res.status}`);
    }
    const reader = res.body?.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read().catch((err: unknown) => {
        throw signal.aborted ? signal.reason : new Down(String(err));
      });
      if (done) break;
      if ((size += value.length) > ANSWER_BYTES) {
        void reader.cancel().catch(() => {});
        throw new TypeError("too long");
      }
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown;
  }

  /** What a failed request says of its extension; null when it was only no longer waited for. */
  private failed(g: EditGuard, err: unknown): Why | null {
    if (err instanceof Slow || (err as { name?: string } | null)?.name === "TimeoutError") {
      this.slowUntil.set(g.id, this.d.now() + SLOW_MS);
      return "slow";
    }
    if (err instanceof Down) {
      // It may come back covering something else.
      this.stale(g.id);
      return "down";
    }
    return err instanceof TypeError || err instanceof SyntaxError ? "nonsense" : null;
  }

  private isSlow(id: string): boolean {
    return (this.slowUntil.get(id) ?? 0) > this.d.now();
  }

  // ---- what each extension covers -----------------------------------------------------------------

  /** What an extension covers may have changed: read again at the next edit. A program that just started gets a new
      chance too (`fresh`). */
  stale(id: string, project?: string, fresh = false): void {
    const what = project === undefined ? id : at(id, project);
    this.changes.set(what, (this.changes.get(what) ?? 0) + 1);
    if (fresh) this.slowUntil.delete(id);
    for (const k of this.unknownSaid) if (fresh && k.endsWith(`\n${id}`)) this.unknownSaid.delete(k);
  }

  /** Only ever grows, so an answer asked for before a change is never taken for one asked for after it. */
  private asOf(id: string, project: string): number {
    return (this.changes.get(id) ?? 0) + (this.changes.get(at(id, project)) ?? 0);
  }

  /** Removed: nothing of it is kept but the marks in chats, and no allowance of theirs that wasn't used. */
  forget(id: string): void {
    this.load();
    let any = false;
    for (const k of [...this.coverage.keys()]) if (k.startsWith(`${id}\n`)) any = this.coverage.delete(k) || any;
    for (const k of [...this.reading.keys()]) if (k.startsWith(`${id}\n`)) this.reading.delete(k);
    this.slowUntil.delete(id);
    if (any) this.save();
    for (const s of endPermitsOf(id)) this.news(s);
  }

  private load(): void {
    const file = coverageFile();
    if (this.loaded === file) return;
    this.loaded = file;
    this.coverage.clear();
    const r = readStore<Record<string, Record<string, string[]>>>(file, (raw) => {
      const o = raw as { v?: unknown; covers?: unknown } | null;
      return o && o.v === 1 && o.covers && typeof o.covers === "object" ? { ok: true, value: o.covers as Record<string, Record<string, string[]>> } : { ok: false, why: "it isn't what extensions cover" };
    }, { label: "what extensions cover" });
    if (r.state !== "ok") return;
    for (const [id, projects] of Object.entries(r.value))
      for (const [project, paths] of Object.entries(projects ?? {})) {
        if (!Array.isArray(paths)) continue;
        const globs = usable(paths);
        this.coverage.set(at(id, project), { globs, covers: editGlobs(globs), asOf: -1 });
      }
  }

  private save(): void {
    const covers: Record<string, Record<string, string[]>> = {};
    for (const [k, c] of this.coverage) {
      const [id, project] = k.split("\n") as [string, string];
      (covers[id] ??= {})[project] = c.globs;
    }
    try {
      writeJsonStore(coverageFile(), { v: 1, covers });
    } catch (err) {
      console.warn(`[edit-ask] what extensions cover wasn't saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- the marks ----------------------------------------------------------------------------------

  private topOf(id: string): string {
    let top = id;
    for (let i = 0; i < 50; i++) {
      const up = this.d.session(top).parent;
      if (!up || up === top) break;
      top = up;
    }
    return top;
  }

  private news(id: string): void {
    const sessions = [id];
    for (let up = this.d.session(id).parent; up && !sessions.includes(up); up = this.d.session(up).parent) sessions.push(up);
    this.say(sessions);
  }

  /** Which extensions can refuse edits changed: Allow Once may show or go in any chat. */
  standingsChanged(): void {
    this.say("all");
  }

  private say(sessions: string[] | "all"): void {
    for (const fn of [...this.listeners]) {
      try {
        fn(sessions);
      } catch (err) {
        console.warn(`[edit-ask] ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  /** An edit's marks, in place of any it had: by its own question, since a model may use a call id again. */
  private mark(a: Pick<EditAsk, "ask" | "entry" | "sessionId" | "callId" | "tool">, marks: (Omit<EditMark, "id" | "callId" | "entry" | "tool" | "at"> & { key: string; after?: string | null; by?: string })[]): void {
    const rec = readMarks(a.sessionId);
    rec.marks = rec.marks.filter((m) => m.ask !== a.ask);
    for (const m of marks) rec.marks.push({ ...m, id: `${a.sessionId}.${++rec.n}`, ask: a.ask, callId: a.callId, ...(a.entry ? { entry: a.entry } : {}), tool: a.tool, at: new Date(this.d.now()).toISOString() });
    this.keep(rec);
    this.news(a.sessionId);
  }

  /** What a chat tells after an edit. Never throws. */
  async report(reports: readonly EditReport[]): Promise<void> {
    for (const r of reports) {
      try {
        if (r.kind === "ended") this.ended(r.sessionId, r.ask, r.ok);
        else await this.missed(r.ask);
      } catch (err) {
        console.warn(`[edit-ask] ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  /** Its chat waits for no answer any more. */
  private giveUp(ask: string): void {
    this.over.add(ask);
    if (this.over.size > OVER_MAX) this.over.delete(this.over.values().next().value!);
  }

  private ended(session: string, ask: string, ok: boolean): void {
    this.giveUp(ask);
    this.settle(session, ask, ok);
    // A refusal its chat never heard refused nothing: Stop came first.
    const rec = readMarks(session);
    const heard = rec.marks.filter((m) => m.ask !== ask || m.state === "unchecked");
    if (heard.length === rec.marks.length) return;
    rec.marks = heard;
    this.keep(rec);
    this.news(session);
  }

  // ---- lending an allowance -----------------------------------------------------------------------

  /** Whether an edit may take it: it is lent to none, or to one whose chat's process is gone, which never ends. */
  private free(p: Permit): boolean {
    if (!p.lent) return true;
    const on = this.d.process(p.lent.session);
    // Lent before it could be said where that chat ran: only its running nowhere says it is gone.
    if (p.lent.on === undefined) return on === null;
    return on !== undefined && on !== p.lent.on;
  }

  /** Lend this edit the allowance there is for it, if there is one. */
  private lend(top: string, ext: string, key: string, a: EditAsk): boolean {
    if (this.over.has(a.ask)) return false;
    const rec = readMarks(top);
    const p = rec.permits.find((x) => x.ext === ext && x.key === key && this.free(x));
    if (!p) return false;
    p.lent = { ask: a.ask, session: a.sessionId, on: this.d.process(a.sessionId) };
    this.keep(rec);
    return true;
  }

  /** The edit ended: made, it used up what it was lent; else that is there again. */
  private settle(session: string, ask: string, made: boolean): void {
    const rec = readMarks(this.topOf(session));
    if (!rec.permits.some((p) => p.lent?.ask === ask)) return;
    if (made) rec.permits = rec.permits.filter((p) => p.lent?.ask !== ask);
    else for (const p of rec.permits) if (p.lent?.ask === ask) delete p.lent;
    this.keep(rec);
  }

  /** Saved, or at least so while this server runs: a disk that takes no write changes no answer. */
  private keep(rec: MarkRecord): void {
    try {
      saveMarks(rec);
    } catch (err) {
      console.warn(`[edit-ask] a chat's edit marks weren't saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** An edit made with no answer from here: said for each extension known to cover the file. */
  private async missed(a: Omit<EditAsk, "change">): Promise<void> {
    this.load();
    this.giveUp(a.ask);
    const target = this.d.remote(a.cwd) ? null : editTarget(a.cwd, a.path, () => [a.cwd, ...this.d.roots()]);
    const marks = this.d.guards().flatMap((g) => {
      const place = target?.places.find((p) => this.coverage.get(at(g.id, p.project))?.covers(p));
      return place && target ? [{ ext: g.id, title: g.title, file: place.file, key: target.key, state: "unchecked" as const, why: WHY.server }] : [];
    });
    // A refusal that came too late refused nothing.
    if (marks.length || readMarks(a.sessionId).marks.some((m) => m.ask === a.ask)) this.mark(a, marks);
  }

  // ---- Allow Once ---------------------------------------------------------------------------------

  /** Your press on a refused edit's Allow Once: one edit of that file, in that chat or by any of its helpers. */
  async allow(id: string): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }> {
    const session = sessionOfMark(id);
    const gone = { ok: false as const, status: 404 as const, error: "That refused edit isn't here any more. Nothing was allowed." };
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(session)) return gone;
    const top = this.topOf(session);
    // First: an archived chat's files are packed away.
    if (this.d.archived(top) || this.d.archived(session)) return { ok: false, status: 409, error: "That chat is archived. Unarchive it first. Nothing was allowed." };
    const rec = readMarks(session);
    const m = rec.marks.find((x) => x.id === id && x.state !== "unchecked");
    if (!m) return gone;
    const standing = this.d.standing(m.ext);
    if (standing !== "on") return { ok: false, status: 409, error: `${CANT_REFUSE[standing](oneLine(m.title))} Nothing was allowed.` };
    if (m.state === "allowed") return { ok: true };
    m.state = "allowed";
    const topRec = top === session ? rec : readMarks(top);
    // One edit, however many of its refusals are pressed before it is made.
    const open = topRec.permits.find((p) => p.ext === m.ext && p.key === m.key && this.free(p));
    if (open) open.marks.push(m.id);
    else topRec.permits.push({ ext: m.ext, key: m.key, marks: [m.id], at: new Date(this.d.now()).toISOString() });
    saveMarks(rec);
    if (topRec !== rec) saveMarks(topRec);
    const parent = this.d.session(session).parent;
    const title = oneLine(m.title);
    const text = `The user allowed one edit of ${oneLine(m.file)}, which ${title} refused. One edit of that file can be made now, by this chat or any of its helpers; ${title} isn't asked about it, and is asked again after it.`;
    for (const who of [session, ...(parent ? [parent] : [])]) await this.tell(who, text, m.ext);
    this.news(session);
    return { ok: true };
  }

  /** At its next step while it works, else at its next turn (`note`): never a turn of its own. */
  private async tell(id: string, text: string, ext: string): Promise<void> {
    if (await this.d.tell(id, text).catch(() => false)) return;
    const rec = readMarks(id);
    rec.notes.push({ id: randomUUID(), text, ext });
    saveMarks(rec);
  }

  /** What a chat's agent is told at the start of its next turn: every press it hasn't been told of. `had`: the last one its
      transcript holds (EditNote.upTo). Kept until one is there. */
  note(id: string, had: string | null): EditNote | null {
    const rec = readMarks(id);
    const told = had === null ? -1 : rec.notes.findIndex((n) => n.id === had);
    if (told >= 0) {
      rec.notes = rec.notes.slice(told + 1);
      saveMarks(rec);
    }
    const notes = rec.notes.filter((n) => n.text);
    return notes.length ? { text: notes.map((n) => n.text).join("\n"), upTo: notes.at(-1)!.id } : null;
  }

  // ---- the page -----------------------------------------------------------------------------------

  marks(id: string): Omit<SessionEdits, "canAllow"> {
    const shown = ({ ask: _q, key: _k, after: _a, by: _b, ...m }: ReturnType<typeof readMarks>["marks"][number]): EditMark => m;
    const helpers = this.d.helpers(id).flatMap((h) => readMarks(h.id).marks.filter((m) => m.state !== "unchecked").map((m): HelperRefusal => ({ ...shown(m), session: m.by ? { ...h, name: m.by } : h, ...(m.after !== undefined ? { after: m.after } : {}) })));
    const edits = readMarks(id).marks.map(shown);
    const on = [...new Set(edits.filter((m) => m.state !== "unchecked").map((m) => m.ext))].filter((ext) => this.d.standing(ext) === "on");
    return { edits, helpers, on };
  }

  archived(id: string): void {
    for (const s of endPermits(id)) this.news(s);
  }
}

export { CHANGE_MAX, EDIT_ALLOWED_NOTE };
