// A design session's page, while it is written, going out to the server. Runs in
// the design worker's process: reads the harness's stream deltas (worker-feed.ts never carries these),
// decodes the page as it arrives, and sends appended slices at a few a second over the chat link.
// Holds the whole page written so far, so a link that came back can be told it again from the start.
import type { HarnessEvent } from "../../shared/harness";
import { DESIGN_PAGE_END, DESIGN_PAGE_START } from "../../pi-config/extensions/mode/design-guide.ts";
import { HtmlArgDecoder, ReplyPageDecoder } from "../design/stream-decode";

/** Slices sent per second: the card redraws at about 3 Hz (t10, E3). */
export const DESIGN_LIVE_EVERY_MS = 300;

/** How often a session that is thinking says so: a model can think for minutes before its first page character. */
export const DESIGN_THINKING_EVERY_MS = 5_000;

export interface DesignLiveFrame {
  /** It is thinking and has no page text yet: a sign of life, with nothing to draw. */
  thinking?: true;
  /** With `thinking`: when the current think began (ms epoch). A tool call, text or another reply ends a think. */
  since?: number;
  /** Numbers the page within this process: each page written starts a new one. */
  gen: number;
  /** Where in the page `text` starts. A receiver not holding exactly `at` characters resyncs. */
  at: number;
  text: string;
  /** This page is a part added to the end of the draft the server keeps (the tool's `append`), not a page of its own:
      `at` counts from the draft's end, and the document on show goes on instead of starting again. */
  append?: true;
}

interface LiveClock {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
}
const realClock: LiveClock = {
  setTimeout: (fn, ms) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  },
  clearTimeout: (t) => clearTimeout(t as NodeJS.Timeout),
};

export class DesignLive {
  private gen = 0;
  private page = "";
  /** Whether the page being written is a part added to the draft's end. */
  private appending = false;
  private sent = 0;
  private timer: unknown = null;
  private tools = new Map<number, HtmlArgDecoder>();
  private reply: ReplyPageDecoder | null = null;

  constructor(
    private readonly send: (f: DesignLiveFrame) => void,
    private readonly everyMs = DESIGN_LIVE_EVERY_MS,
    private readonly clock: LiveClock = realClock,
    private readonly now: () => number = Date.now,
  ) {}

  attach(session: { subscribe(fn: (event: HarnessEvent) => void): () => void }): () => void {
    return session.subscribe((e) => this.onEvent(e));
  }

  private onEvent(e: HarnessEvent): void {
    if (e.type === "message.start" && e.role === "assistant") {
      this.thinkingSince = null;
      this.endPage();
      this.tools = new Map();
      this.reply = new ReplyPageDecoder(DESIGN_PAGE_START, DESIGN_PAGE_END);
      return;
    }
    if (e.type === "message.end" || e.type === "run.settled") return this.endPage();
    if (e.type !== "message.update" || e.role !== "assistant" || !e.stream) return;
    const s = e.stream;
    if (s.kind === "tool-call" || s.kind === "text" || s.kind === "tool-call.start") this.thinkingSince = null;
    if (s.kind === "tool-call") {
      let d = this.tools.get(s.index ?? -1);
      if (!d) this.tools.set(s.index ?? -1, (d = new HtmlArgDecoder()));
      const text = d.feed(s.delta);
      this.add(text, d.field === "append");
    } else if (s.kind === "text" && this.reply) {
      this.add(this.reply.feed(s.delta), false);
    } else if (s.kind === "thinking.start") {
      this.thinkingSince ??= this.now();
    } else if (s.kind === "thinking" || s.kind === "thinking.sign") {
      this.thinkingSeen();
    } else if (s.kind === "tool-call.end" || s.kind === "text.end") {
      this.endPage();
    }
  }

  private thinkingTimer: unknown = null;
  /** When the think under way began; null while it isn't thinking. */
  private thinkingSince: number | null = null;

  /** One sign of life at once, then at most one per interval while the thinking goes on. */
  private thinkingSeen(): void {
    const since = (this.thinkingSince ??= this.now());
    if (this.thinkingTimer !== null) return;
    this.send({ thinking: true, since, gen: this.gen, at: 0, text: "" });
    this.thinkingTimer = this.clock.setTimeout(() => void (this.thinkingTimer = null), DESIGN_THINKING_EVERY_MS);
  }

  private add(text: string, append: boolean): void {
    if (!text) return;
    if (!this.page.length || this.isNew) this.begin(append);
    this.page += text;
    this.isNew = false;
    if (this.timer === null) this.timer = this.clock.setTimeout(() => this.flush(), this.everyMs);
  }

  /** Whether the next characters start a new page (a tool call or a reply ended since the last ones). */
  private isNew = false;

  /** What was written goes out, and what comes next is another page. */
  private endPage(): void {
    this.flush();
    this.isNew = this.page.length > 0;
  }

  private begin(append: boolean): void {
    this.gen++;
    this.appending = append;
    this.page = "";
    this.sent = 0;
  }

  private flush(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.page.length > this.sent) {
      const text = this.page.slice(this.sent);
      const at = this.sent;
      this.sent = this.page.length;
      this.send({ gen: this.gen, at, text, ...(this.appending ? { append: true as const } : {}) });
    }
  }

  /** The link came back: the whole page so far, from the start. Only one still being written: a finished one is
      the server's to keep, and hearing it again would read as a new page. */
  resync(): void {
    if (!this.page.length || this.isNew) return;
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    this.sent = this.page.length;
    this.send({ gen: this.gen, at: 0, text: this.page, ...(this.appending ? { append: true as const } : {}) });
  }
}
