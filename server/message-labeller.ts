// Labelling each message the user types (§app.message-labels/labelling), in the background: nothing waits on
// it and the agent never sees a label. What is pending is read from the transcripts each time (the user's typed
// messages since the switch went on, with no stored label), never kept, so a restart or a provider down for an hour
// costs nothing but the wait. Only the retry pacing lives in memory. No clock scans the list: a pass runs when a session
// file the watch named or a row a listing built again may hold a new message (server/session-events.ts), once over the
// whole list at the start and when the settings are written, at a retry's due time, and TICK_MS after a pass whose
// budget left work.

import { withUsageContext } from "../pi-config/extensions/llm-inflight/attribution.ts";
import { withoutFooter, head, tail, exclusionReason } from "./attention-signals";
import { DecisionError, type Answer, type DecisionProvider, type DecisionRequest, type Question } from "./decide";
import { MESSAGE_HEAD_CHARS, REPLY_TAIL_CHARS, type OwnMessage } from "./message-input";
import { pendingMessages } from "./time-spent-messages";
import { MESSAGE_LABELS, REAL_LABELS, type MessageLabel, type MessageLabelStore } from "./message-labels";
import type { DecisionSettings, SessionSummary } from "../shared/protocol";
import { idlePeriod, noteTimerWork } from "./idle-readout";

/** The labels as the classifier gets them: the words of the tuned variant n4-rule, the user's own meanings. */
export const LABEL_OPTIONS: Record<MessageLabel, string> = {
  specifying:
    "Says WHAT the deliverable should be: new work of its own however small, a problem in something the agent did not make here, a requirement of work not produced yet, or taking the agent's recommendations or picks (unless purely about process).",
  directing:
    "Says HOW the agent works, with no WHAT: process steps (verify, commit, push, merge, test, measure, mock-ups, review), order, who or which model, how to report; or moves work on: a short go-ahead or approval, also one that names the thing or the tool to use, next piece, stop, picks on purely process questions.",
  reworking:
    "Rejects, changes, removes, redoes or fixes something the agent made, showed or reported in this conversation, or says it is wrong, missing or broken, in any tone, also worded as a wish or handed to another agent.",
  asking:
    "Nothing requested, chosen or approved: wants only an answer, explanation (in any form), status, opinion, or a finding from a check.",
  unsorted:
    "The message has none of the person's own words to judge. Never choose this when any of the four fits.",
};

export const LABEL_QUESTIONS: Record<string, Question> = {
  label: {
    type: "choice",
    instructions:
      "One message a person sent their coding agent. Label what the message does to the work, never its tone or mood. `message` is its start. `previous_reply_tail` is the end of the agent's reply before it: what the agent made, reported, proposed, offered or asked. `last_turn_delivered_results` says the agent's last turn changed files, showed an image or handed in a report, so there may be produced work to judge. `attaches_image` says the message carries an image, usually of that work. Sova's own pick wording (\"al_1: take your recommendation on q1… My answers: 1b — <text>\") means picking options the agent offered: the text after each pick is the option's own wording, and read the agent's questions in the previous reply to see what each pick is about. Every message gets one of the four labels: take the first that applies. 1. reworking: the message rejects, changes, removes, redoes or fixes anything the agent already made, showed, wrote or ran in this conversation (code, a screen, a page, a report, a link, a command, how it handled a worker), or says that result is wrong, missing, useless or still broken. Any change asked for in what the agent just delivered or showed is reworking, even when worded as a new idea or a wish (\"it might be nice if…\", \"we can also drop…\", \"any chance you could…\"), when it adds to that work, or when another agent is to do it; in any tone. When the last turn delivered results and the message asks to change, move, restyle, remove from, overhaul or redo the thing it points at (\"that chart\", \"it\", \"here\", \"this section\"), take it as made here: reworking, not specifying. A plain question about whether or why a result shows, with no complaint, is not reworking. 2. specifying: the message says WHAT the deliverable itself should be: its content, features, requirements or scope. That covers new work of its own, however small: a feature, a fix, a page, a setting to change, or an action on something outside the agent's own process (send a test message too, close an app). It covers a problem report about something this agent did not make in this conversation, and adding, changing or dropping a requirement of work not produced yet. It also covers taking the agent's recommendations or picking among its options (\"go with your recommendations\", \"fine\", \"2b\"): that is specifying by default, also when you cannot read the questions, and so is a bare short yes to the agent's recommendation (\"sure\", \"works for me\", \"fine\"); only when every question is purely about how the agent works (who does it, which model, how to test or land), with no feature content, is it directing. Any WHAT in the message makes it specifying, even when it also approves, says how to work, or asks a question: one clause about what the deliverable must contain, cover or leave out is enough, however much of the message is about method or staffing. Naming the thing a go-ahead is about, or the one tool or option it picks as it says to go on, is not a WHAT. 3. directing: the message says HOW the agent does its job, with no WHAT. That means steps of the process: verify, check, commit, push, merge, land, release, deploy, restart, measure, test, take screenshots, make mock-ups or a prototype to look at, plan again, review. It means their order and timing, who or which model or tool does them (a team, a subagent, a reviewer), and standing instructions for how to work or report from now on. It also means moving the work on: go-aheads and approvals of what is already decided (go, continue, proceed, fix it, do it all), approving an action the agent offered to take (kill that process, delete those files, land, merge, restart, rerun), moving on to the next planned piece of work (\"now work on the next screen\"), stopping or pausing the agent's own work, recommendations or picks on questions purely about how the agent works, handing over what the work needs (a token, a path), or asking to see the produced work itself (a link, a diff, screenshots). Naming a task only to say how it should be run is directing. A short go-ahead or approval is directing, also when it names the thing it moves on, starts with a yes to the agent's recommendation or picks one tool or option as it says to go on (a pick with no go-ahead stays specifying): \"ship it\", \"yes, sort that out\", \"go on then\", \"ok, let's make it happen\", \"get the branch queued up\", \"take option two and carry on\". Only a substantive description of what the work should be (its content, features, requirements or scope) makes it specifying; a go-ahead to work the agent offered stays directing when it only adds how carefully, fully or simply to do it. 4. asking: nothing is requested, chosen or approved. That covers a question, a request for an explanation, status, opinion or summary (also in a given form: with visuals or diagrams, as tradeoffs, simpler), a remark or view with no request, \"how can we fix X?\" or a check that it understood (\"…, right?\") with no request, and a check, test, investigation or watch whose only output is a finding for him (look into, check, research or watch X and tell me). A question attached to a request, pick or go-ahead takes that one's label instead: a go-ahead with a question is directing. Mixed messages: saying what the deliverable should be and also how to work is specifying; a go-ahead plus only HOW is directing; an investigation that also says who or how is to do it is directing. Choose unsorted only if the message has none of the person's own words to judge.",
    options: LABEL_OPTIONS,
  },
};

/** What one message is asked with. Redacted and capped by the decision layer, like every request. */
export function labelRequest(sessionId: string, m: OwnMessage): DecisionRequest {
  return {
    purpose: "message-label",
    dedupeKey: `message-label:${sessionId}:${m.id}`,
    questions: LABEL_QUESTIONS,
    state: {
      message: head(m.text, MESSAGE_HEAD_CHARS),
      previous_reply_tail: tail(withoutFooter(m.previousReply), REPLY_TAIL_CHARS),
      last_turn_delivered_results: m.delivered,
      attaches_image: m.image,
    },
  };
}

/**
 * What is stored for an answer. When the top choice is "unsorted", the most likely of the four real labels is stored
 * instead (the first in REAL_LABELS' order on a tie), with its own confidence by the same measure; "unsorted" stays
 * only when the answer gave none of the four any weight.
 */
export function storedLabel(answer: Extract<Answer, { type: "choice" }>): { label: MessageLabel; confidence: number } {
  if (answer.choice !== "unsorted") return { label: answer.choice as MessageLabel, confidence: answer.confidence };
  let best: MessageLabel | null = null;
  let peak = 0;
  for (const l of REAL_LABELS) {
    const p = answer.probabilities[l] ?? 0;
    if (Number.isFinite(p) && p > peak) (best = l), (peak = p);
  }
  if (!best) return { label: "unsorted", confidence: answer.confidence };
  const n = MESSAGE_LABELS.length;
  return { label: best, confidence: Math.max(0, (n * peak - 1) / (n - 1)) };
}

const TICK_MS = idlePeriod(10_000);
/** The first whole-list pass after the start, and how long events gather before a pass. */
const FIRST_PASS_MS = idlePeriod(10_000);
const PASS_DELAY_MS = 1_000;
/** Decisions per pass, and files read: a long-off switch turned on catches up over a few passes, not at once. */
const TICK_BUDGET = 6;
const READ_BUDGET = 8;
/** After a failed ask, in order; the chain's own backing off keeps a dead provider from being called meanwhile. */
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000] as const;

export interface LabellerDeps {
  settings: () => DecisionSettings;
  /** The decision chain; null while it has no provider at all. */
  provider: () => DecisionProvider | null;
  list: () => Promise<SessionSummary[]>;
  /** One session's row as the list has it (sessions-index listedSessionAt), with no whole list built for it. */
  row?: (path: string) => Promise<SessionSummary | undefined>;
  /** This server holds a runtime for it. */
  held: (path: string) => boolean;
  /** The session's own messages, read from its file. */
  read: (path: string) => Promise<OwnMessage[]>;
  store: () => MessageLabelStore;
  now?: () => number;
  home?: string;
  /** A one-shot timer (tests drive it); returns its cancel. Default: setTimeout, never keeping the process up. */
  timer?: (fn: () => void, ms: number) => () => void;
}

export class MessageLabeller {
  /** Per session: the file's stamp when read, and what was pending in it. */
  private readonly seen = new Map<string, { stamp: string; pending: OwnMessage[] }>();
  /** Per message: when to ask again. `Infinity`: the request itself is wrong, Sova's own bug; not until a restart. */
  private readonly retry = new Map<string, { at: number; tries: number }>();
  private ticking = false;
  private started = false;
  /** Session files that may hold a new message since the last pass, and rows a listing handed with some of them. */
  private readonly queued = new Set<string>();
  private readonly given = new Map<string, SessionSummary>();
  /** The next pass reads the whole list. */
  private wholeDue = false;
  private again = false;
  private passTimer: (() => void) | null = null;
  /** The pass a timer started last (idle). */
  private running: Promise<void> = Promise.resolve();
  /** One timer per session file whose next retry is due. */
  private readonly retryTimers = new Map<string, { at: number; t: () => void }>();
  constructor(private readonly d: LabellerDeps) {}

  private now = () => (this.d.now ?? Date.now)();
  private later = (fn: () => void, ms: number): (() => void) => {
    if (this.d.timer) return this.d.timer(fn, ms);
    const t = setTimeout(fn, ms);
    t.unref?.();
    return () => clearTimeout(t);
  };

  /** Starts listening: one whole-list pass soon, then a pass only when something tells of a new message. */
  start(firstPassMs = FIRST_PASS_MS): void {
    if (this.started) return;
    this.started = true;
    this.wholeDue = true;
    this.schedule(firstPassMs);
  }

  /** Settles once the pass a timer started last has ended (tests). */
  idle(): Promise<void> {
    return this.running;
  }

  stop(): void {
    this.started = false;
    this.passTimer?.();
    this.passTimer = null;
    for (const r of this.retryTimers.values()) r.t();
    this.retryTimers.clear();
  }

  /** A session file the watch named (null: it can't say which). */
  noteFile(path: string | null): void {
    if (!this.started || this.d.settings().features.messageLabels !== true) return;
    if (path === null) this.wholeDue = true;
    else this.queued.add(path);
    this.schedule(PASS_DELAY_MS);
  }

  /** Rows a listing built again: each may hold a new message. */
  noteRows(rows: readonly SessionSummary[]): void {
    if (!this.started || this.d.settings().features.messageLabels !== true) return;
    for (const r of rows) {
      this.queued.add(r.path);
      this.given.set(r.path, r);
    }
    this.schedule(PASS_DELAY_MS);
  }

  /** A decision provider may have become available, or changed (server/decide-availability.ts): every message waiting
      on a retry is asked again now, in one whole-list pass. A request Sova itself got wrong still waits for a restart. */
  providersChanged(): void {
    if (!this.started) return;
    for (const [key, r] of this.retry) if (r.at !== Infinity) this.retry.delete(key);
    for (const r of this.retryTimers.values()) r.t();
    this.retryTimers.clear();
    this.settingsChanged();
  }

  /** The Decisions settings were written (the switch, a folder excluded): one whole-list pass. */
  settingsChanged(): void {
    if (!this.started) return;
    this.wholeDue = true;
    this.schedule(PASS_DELAY_MS);
  }

  private schedule(ms: number): void {
    if (!this.started) return;
    if (this.ticking) {
      this.again = true;
      return;
    }
    if (this.passTimer) return;
    this.passTimer = this.later(() => {
      this.passTimer = null;
      this.running = this.pass().catch((err) => console.warn("[message-labels]", err instanceof Error ? err.message : String(err)));
    }, ms);
  }

  private retryAt(path: string, at: number): void {
    if (!this.started || !Number.isFinite(at)) return;
    const cur = this.retryTimers.get(path);
    if (cur && cur.at <= at) return;
    cur?.t();
    const t = this.later(() => {
      this.retryTimers.delete(path);
      this.queued.add(path);
      this.schedule(0);
    }, Math.max(0, at - this.now()));
    this.retryTimers.set(path, { at, t });
  }

  private async pass(): Promise<void> {
    if (this.ticking) {
      this.again = true;
      return;
    }
    const whole = this.wholeDue;
    this.wholeDue = false;
    const paths = whole ? null : [...this.queued];
    this.queued.clear();
    const given = new Map(this.given);
    this.given.clear();
    const rows = async (): Promise<SessionSummary[]> => {
      if (!paths) return this.d.list();
      const out: SessionSummary[] = [];
      for (const p of paths) {
        const s = given.get(p) ?? (this.d.row ? await this.d.row(p).catch(() => undefined) : (await this.d.list()).find((x) => x.path === p));
        if (s) out.push(s);
      }
      return out;
    };
    const left = await this.run(rows);
    if (left) {
      // The budget ran out: what is left, TICK_MS later (the whole list again when the whole list was read).
      if (whole) this.wholeDue = true;
      else for (const p of left) this.queued.add(p);
      this.schedule(TICK_MS);
    } else if (this.again || this.wholeDue || this.queued.size) {
      this.again = false;
      this.schedule(PASS_DELAY_MS);
    }
  }

  /** One pass over the whole list (tests, and the start). Returns how many messages it labelled. */
  async tick(): Promise<number> {
    let done = 0;
    await this.run(() => this.d.list(), (n) => (done = n));
    return done;
  }

  /**
   * One pass over `rowsOf()`, within the budget. Returns the paths of the sessions it couldn't get to (null: done); a
   * session whose pending messages wait on a retry gets a timer at its due time.
   */
  private async run(rowsOf: () => Promise<SessionSummary[]>, labelled?: (n: number) => void): Promise<string[] | null> {
    if (this.ticking) return null;
    const settings = this.d.settings();
    const store = this.d.store();
    const on = settings.features.messageLabels === true;
    store.noteSwitch(on, this.now());
    if (!on) {
      this.seen.clear();
      return null;
    }
    const periods = store.periods();
    const since = periods[0]?.from;
    const provider = this.d.provider();
    if (since === undefined || !provider) return null;
    this.ticking = true;
    try {
      let reads = READ_BUDGET;
      let budget = TICK_BUDGET;
      let done = 0;
      noteTimerWork("message labels tick");
      const list = await rowsOf();
      const left: string[] = [];
      for (let i = 0; i < list.length; i++) {
        const s = list[i]!;
        if (budget <= 0) {
          left.push(...list.slice(i).map((x) => x.path));
          break;
        }
        const active = Date.parse(s.lastActiveAt);
        if (Number.isFinite(active) && active < since) continue;
        if (this.barred(s)) continue;
        let seen = this.seen.get(s.path);
        if (seen?.stamp !== s.lastActiveAt) {
          if (reads-- <= 0) {
            left.push(s.path);
            continue;
          }
          let own: Awaited<ReturnType<LabellerDeps["read"]>>;
          try {
            own = await this.d.read(s.path);
          } catch {
            // Moved or deleted since it was listed: the rest of the pass goes on; nothing is kept, so it is read again
            // at the next pass that names it.
            continue;
          }
          seen = { stamp: s.lastActiveAt, pending: pendingMessages(own, store.read(s.id), periods) };
          this.seen.set(s.path, seen);
        }
        let waiting = Infinity;
        for (const m of [...seen.pending]) {
          if (budget <= 0) {
            left.push(s.path);
            break;
          }
          const key = `${s.id}:${m.id}`;
          const wait = this.retry.get(key);
          if (wait && wait.at > this.now()) {
            waiting = Math.min(waiting, wait.at);
            continue;
          }
          // Noted just after its entry was written: a read in between took it for typed.
          if (store.read(s.id).program.has(m.id)) {
            seen.pending.splice(seen.pending.indexOf(m), 1);
            continue;
          }
          // The switch or the session's eligibility may have changed during the last call: nothing more goes out.
          if (this.barred(s)) break;
          budget--;
          if (await this.ask(s, m, key, provider, store)) {
            seen.pending.splice(seen.pending.indexOf(m), 1);
            done++;
          } else {
            const again = this.retry.get(key)?.at;
            if (again !== undefined) waiting = Math.min(waiting, again);
          }
        }
        // A message waiting on a retry is asked again at its due time: a timer, never a scan.
        if (waiting !== Infinity) this.retryAt(s.path, waiting);
      }
      labelled?.(done);
      return left.length ? left : null;
    } finally {
      this.ticking = false;
    }
  }

  /** The Decisions gate on the settings as they are now, never as a pass began. */
  private barred(s: SessionSummary): boolean {
    return !!exclusionReason(s, this.d.settings(), this.d.held(s.path), this.d.home, "messageLabels");
  }

  private async ask(s: SessionSummary, m: OwnMessage, key: string, provider: DecisionProvider, store: MessageLabelStore): Promise<boolean> {
    const session = s.id;
    try {
      // The usage ledger: this decision is the session's one-shot.
      const r = await withUsageContext({ owner: session, cwd: s.cwd, kind: "oneshot" }, () => provider.decide(labelRequest(session, m)));
      // The switch or the session's eligibility may have changed while the call ran: then the answer is dropped, and the
      // message stays owed if it is ever allowed again.
      if (this.barred(s)) return false;
      const answer = r.answers.label as Extract<Answer, { type: "choice" }> | undefined;
      if (answer?.type !== "choice" || !(MESSAGE_LABELS as readonly string[]).includes(answer.choice)) throw new DecisionError("malformed-answer", "no label in the answer");
      store.label(session, m.id, { ...storedLabel(answer), provider: r.provider, model: r.model, at: this.now(), sentAt: m.sentAt });
      this.retry.delete(key);
      return true;
    } catch (err) {
      const failure = err instanceof DecisionError ? err.failure : "server";
      const tries = (this.retry.get(key)?.tries ?? 0) + 1;
      this.retry.set(key, { tries, at: failure === "bad-request" ? Infinity : this.now() + RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]! });
      console.warn(`[message-labels] ${key}: ${failure}`);
      return false;
    }
  }
}
