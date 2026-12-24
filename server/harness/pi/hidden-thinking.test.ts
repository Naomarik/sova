// Run: pnpm test server/harness/pi/hidden-thinking.test.ts. A Claude model's long hidden think, end to end in
// process: the CLI's lines at their recorded times go through the real parser, provider stream, harness mapping and
// DesignLive into the Lookbook's quiet watch, all on one clock moved by hand. The designer that thinks is never
// stopped; one whose Claude Code goes silent is, at 10 minutes. The same lines leave an ordinary chat as it was.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { AssistantMessage, AssistantMessageEvent } from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai";
import type { HarnessEvent } from "../../../shared/harness";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "hidden-thinking-"));
after(() => rmSync(process.env.PI_CODING_AGENT_DIR!, { recursive: true, force: true }));

const { streamClaudeCode } = await import("../../../pi-config/extensions/claude-code/provider/stream.ts");
const { parseClaudeFrame } = await import("../../../pi-config/extensions/claude-code/provider/types.ts");
const { DesignLive } = await import("../../chat-runtime/design-live");
const { installDesignHost, launchDesigns, onLiveFrame, setDesignQuietClockForTest } = await import("../../design/batch");
const store = await import("../../design/store");
const { ReplyTimer } = await import("../../reply-timing");
const { attachStreamGuard } = await import("../../stream-guard");
const { harnessEventOf } = await import("./session");

const MIN = 60_000;
/** A line of the CLI and how long after the one before it came. */
interface Step {
  after: number;
  line: Record<string, unknown>;
}

const RECORDING = new URL("../../../pi-config/extensions/claude-code/provider/fixtures/fable-long-think.ndjson", import.meta.url);
const recorded = (): Step[] => readFileSync(RECORDING, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Step | { header: unknown }).filter((s): s is Step => "line" in s);

/** One clock for the provider (Date.now), DesignLive's timers and the quiet watch. */
function handClock() {
  const real = Date.now;
  let at = real();
  const due = new Set<{ at: number; fn: () => void }>();
  const after = (ms: number, fn: () => void) => {
    const t = { at: at + ms, fn };
    due.add(t);
    return t;
  };
  Date.now = () => at;
  setDesignQuietClockForTest({
    now: () => at,
    after: (ms, fn) => {
      const t = after(ms, fn);
      return () => void due.delete(t);
    },
  });
  return {
    now: () => at,
    timers: { setTimeout: (fn: () => void, ms: number) => after(ms, fn), clearTimeout: (t: unknown) => void due.delete(t as { at: number; fn: () => void }) },
    advance(ms: number): void {
      const end = at + ms;
      for (;;) {
        const next = [...due].sort((a, b) => a.at - b.at)[0];
        if (!next || next.at > end) break;
        due.delete(next);
        at = next.at;
        next.fn();
      }
      at = end;
    },
    end(): void {
      Date.now = real;
      setDesignQuietClockForTest(null);
    },
  };
}
type Clock = ReturnType<typeof handClock>;

let runs = 0;
/** A designer at work on a chat process that never answers: what it sends is the test's. */
async function designer() {
  const parent = { sessionId: `p${++runs}`, path: "/tmp/p.jsonl" };
  const chatId = `designer-${runs}`;
  installDesignHost({
    workers: () => ({ start: async () => ({ chatId, sessionFile: "", state: "live" }), watch: () => () => {}, abort: async () => {}, stop: async () => {} }) as never,
    owner: (id) => (id === chatId ? { parent, workerId: "design-A" } : undefined),
    checkViews: () => {},
  });
  const at = new Date().toISOString();
  store.changeDesigns(parent.sessionId, (s) => {
    s.cwd = process.env.PI_CODING_AGENT_DIR!;
    s.runs.push({ id: "r", phase: "setup", labels: [], createdAt: at, updatedAt: at, setup: { brief: "a page", models: [{ ref: "claude-code-cli/claude-fable-5-2", name: "Fable", design: true, coordinator: false, vision: true, route: "tool" }], directions: [{ name: "Minimalist", on: true }], layouts: [], combine: "pair" } });
  });
  launchDesigns(parent, "r", {});
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  store.changeDesign(parent.sessionId, "A", (d) => void (d.status = "writing")); // its reply began
  return { chatId, record: () => store.designOf(parent.sessionId, "A")! };
}

/** `steps` through the provider and the harness, each event told to `hear` at its time; `tick` after every line, one
    the provider ignores included. */
async function replay(clock: Clock, steps: Step[], hear: (e: HarnessEvent) => void, tick: () => void = () => {}): Promise<AssistantMessage> {
  const model = { id: "claude-fable-5-2", name: "Fable", provider: "claude-code-cli", api: "claude-code-cli", baseUrl: "claude-code-cli://local", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1_000_000, maxTokens: 128_000 } as never;
  let consumed: () => void = () => {};
  const bridge = {
    async *runTurn() {
      for (const step of steps) {
        clock.advance(step.after);
        tick();
        const frame = parseClaudeFrame(step.line);
        if (!frame) continue;
        yield frame;
        // What the frame said is heard before time moves on.
        await new Promise<void>((r) => ((consumed = r), setTimeout(r, 0)));
      }
    },
  };
  let saved!: AssistantMessage;
  for await (const e of streamClaudeCode(bridge, model, normalizeContext({ messages: [{ role: "user", content: "design it", timestamp: 1 }] })) as AsyncIterable<AssistantMessageEvent>) {
    if (e.type === "done" || e.type === "error") {
      saved = e.type === "done" ? e.message : e.error;
      hear(harnessEventOf({ type: "message_end", message: saved }));
    } else hear(harnessEventOf({ type: e.type === "start" ? "message_start" : "message_update", message: e.partial, ...(e.type === "start" ? {} : { assistantMessageEvent: e }) }));
    consumed();
  }
  return saved;
}

const ev = (event: unknown, after = 0): Step => ({ after, line: { type: "stream_event", event } });
const progress = (after: number): Step => ({ after, line: { type: "system", subtype: "thinking_tokens" } });
const opened = [ev({ type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 0 } } }, 3_000), ev({ type: "content_block_start", index: 0, content_block: { type: "thinking" } }, 1_000)];
const closed = [
  ev({ type: "content_block_stop", index: 0 }, 1_000),
  ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 5, output_tokens: 900 } }),
  ev({ type: "message_stop" }),
  { after: 0, line: { type: "result", subtype: "success", is_error: false, result: "" } },
];
const thinks = (minutes: number): Step[] => Array.from({ length: minutes * 4 }, () => progress(15_000));

/** The recording up to the end of its think, then a plain end: its page's arguments are blanked, so they can't be run. */
const recordedThink = (): Step[] => {
  const all = recorded();
  const end = all.findIndex((s) => (s.line.event as { type?: string } | undefined)?.type === "content_block_stop");
  return [...all.slice(0, end), ...closed];
};
const LONG: [string, () => Step[]][] = [
  ["a think of 18 minutes", () => [...opened, ...thinks(18), ...closed]],
  ["the recorded Fable think", recordedThink],
];

test("the recording is one think past 10 minutes, whose every sign comes while its block is open", () => {
  const all = recorded();
  const at = (type: string) => all.findIndex((s) => (s.line.event as { type?: string } | undefined)?.type === type);
  const [open, close] = [at("content_block_start"), at("content_block_stop")];
  const kinds = (from: number, to: number) => new Set(all.slice(from, to).map((s) => s.line).filter((l) => parseClaudeFrame(l)?.type === "thinking_progress" || (l.event as { delta?: { type?: string } } | undefined)?.delta?.type === "thinking_delta").map((l) => (l.subtype ?? "delta") as string));
  assert.deepEqual([...kinds(open, close)].sort(), ["delta", "thinking_tokens"]);
  assert.equal(kinds(0, open).size + kinds(close, all.length).size, 0);
  assert.ok(all.slice(open, close).reduce((ms, s) => ms + s.after, 0) > 10 * MIN);
});

for (const [name, steps] of LONG)
  test(`${name} is never taken for silence`, async () => {
    const d = await designer();
    const clock = handClock();
    try {
      onLiveFrame(d.chatId, { gen: 0, at: 1, text: "" }); // its watch starts on this clock
      const signs: { at: number; since?: number }[] = [];
      const live = new DesignLive((f) => {
        if (f.thinking) signs.push({ at: clock.now(), since: f.since });
        onLiveFrame(d.chatId, f);
      }, undefined, clock.timers, clock.now);
      let hear!: (e: HarnessEvent) => void;
      live.attach({ subscribe: (fn) => ((hear = fn), () => {}) });
      const began = clock.now();
      await replay(clock, steps(), (e) => {
        hear(e);
        assert.notEqual(d.record().status, "failed", `still at work ${Math.round((clock.now() - began) / 1000)} s in`);
      });
      const span = signs.at(-1)!.at - signs[0]!.at;
      assert.ok(span > 10 * MIN, `it thought past the limit: ${span} ms`);
      const gaps = signs.slice(1).map((s, i) => s.at - signs[i]!.at);
      assert.ok(Math.min(...gaps) >= 5_000 && Math.max(...gaps) < 2 * MIN, `a sign now and then: ${Math.min(...gaps)} to ${Math.max(...gaps)} ms`);
      assert.equal(d.record().status, "writing");
    } finally {
      clock.end();
    }
  });

for (const [name, steps, quietFrom] of [
  ["one that says nothing at all", [] as Step[], 0],
  ["one that thinks 12 minutes, then goes silent", [...opened, ...thinks(12)], 12 * MIN + 4_000],
  ["one whose Claude Code reports only its own status", [...opened, ...Array.from({ length: 60 }, () => ({ after: 15_000, line: { type: "system", subtype: "status" } }))], 0],
] as const)
  test(`${name} is stopped after 10 minutes of silence, with today's message`, async () => {
    const d = await designer();
    const clock = handClock();
    try {
      onLiveFrame(d.chatId, { gen: 0, at: 1, text: "" });
      const began = clock.now();
      let failedAt = 0;
      const look = () => {
        if (!failedAt && d.record().status === "failed") failedAt = clock.now() - began;
      };
      const live = new DesignLive((f) => onLiveFrame(d.chatId, f), undefined, clock.timers, clock.now);
      let hear!: (e: HarnessEvent) => void;
      live.attach({ subscribe: (fn) => ((hear = fn), () => {}) });
      await replay(clock, [...steps], (e) => {
        if (e.type === "message.end") return; // the bridge ends it here; the watch is what is asked
        hear(e);
      }, look);
      if (quietFrom) assert.equal(failedAt, 0, "not while it thinks");
      for (let t = 0; t < 11 * MIN && !failedAt; t += 1_000) {
        clock.advance(1_000);
        look();
      }
      assert.equal(d.record().status, "failed");
      assert.equal(d.record().error, "Its session went quiet and stopped responding.");
      assert.ok(Math.abs(failedAt - quietFrom - 10 * MIN) <= 20_000, `10 minutes after its last sign, not ${failedAt} ms in`);
    } finally {
      clock.end();
    }
  });

for (const [name, steps] of LONG)
  test(`${name} in an ordinary chat: the saved message, its timing and the stream guard are what they are without signs`, async () => {
    const seen = async (quiet: boolean) => {
      const clock = handClock();
      try {
        const timer = new ReplyTimer(clock.now);
        let guard: (e: HarnessEvent) => void = () => {};
        const trips: unknown[] = [];
        attachStreamGuard(
          { subscribe: (fn: (e: HarnessEvent) => void) => ((guard = fn), () => {}), abort: async () => {} } as never,
          () => ({ outputChars: 100, toolArgChars: 100, whitespaceRunChars: 100, thinkingChars: 1, runWallMs: null, starvedMs: 1e9, starvedMinArgChars: 1e9 }) as never,
          { onTrip: (t) => void trips.push(t) },
        );
        guard(harnessEventOf({ type: "agent_start" }));
        const start = clock.now();
        timer.observe({ type: "request.start", at: start } as HarnessEvent);
        let timing: unknown;
        const kinds: string[] = [];
        // Without the signs: the provider as it was, every other event at the same time.
        const saved = await replay(clock, steps(), (e) => {
          const sign = e.type === "message.update" && e.stream?.kind === "thinking.sign";
          if (sign) kinds.push("sign");
          if (sign && quiet) return;
          guard(e);
          const r = timer.observe(e);
          if (r) timing = "measured" in r ? { first: r.measured.firstAt - start, end: r.measured.endAt - start, thinking: r.measured.thinking, text: r.measured.text, tool: r.measured.tool } : r;
        });
        return { signs: kinds.length, rest: { timing, trips, content: saved.content, usage: saved.usage, stop: saved.stopReason } };
      } finally {
        clock.end();
      }
    };
    const withSigns = await seen(false);
    assert.ok(withSigns.signs > 10);
    assert.deepEqual(withSigns.rest, (await seen(true)).rest);
    assert.ok((withSigns.rest.timing as { thinking: { ms: number } }).thinking.ms > 10 * MIN, "the think is timed whole");
  });
