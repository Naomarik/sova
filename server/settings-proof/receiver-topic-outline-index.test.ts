/**
 * Receiver contract for pi-config/extensions/topic-outline/index.ts: a session's summary line runs the
 * chain summaries.line-models saved in topic-outline.json, read at the session's start. A session
 * already started keeps the chain it started with; a session started after the save runs the new
 * primary (and its fallback when the primary cannot run). One extension instance is held across saves.
 */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

// Before any pi-config reader loads: the agent dir the extension's config and model policy resolve.
const AGENT = realpathSync(mkdtempSync(join(tmpdir(), "sova-recv-outline-index-")));
const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR };
process.env.PI_CODING_AGENT_DIR = AGENT;
const { default: topicOutline } = await import("../../pi-config/extensions/topic-outline/index.ts");
const { writeSummarizerSettings } = await import("../../server/topic-outline-settings.ts");
after(() => {
  if (previous.PI_CODING_AGENT_DIR === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previous.PI_CODING_AGENT_DIR;
  rmSync(AGENT, { recursive: true, force: true });
});

const file = join(AGENT, "topic-outline.json");
// The setting is only `summarizers`; the trigger's keys belong to the user, set short here so a summary runs at once.
writeFileSync(file, JSON.stringify({ trigger: { debounceMs: 0, minNewMessages: 1 } }));
const save = (primary: { backend: "pi"; model: string }, fallback: { backend: "pi"; model: string } | null) => {
  const result = writeSummarizerSettings({ primary, fallback }, file);
  assert.ok(!("error" in result), JSON.stringify(result));
};

const REPLY = JSON.stringify({ now: "n", overall: "o", topicUpdates: [{ kind: "new", heading: "H", from: "m1", to: "m1", summary: ["s"] }] });

/** One pi process's extension instance with a fake pi bus and per-context session manager. */
function harness(models: string[]) {
  const handlers = new Map<string, ((event: any, ctx: any) => any)[]>();
  const bus = new Map<string, Set<(value: unknown) => void>>();
  const requested: string[] = [];
  const appended: unknown[] = [];
  const onApplied: ((value: unknown) => void)[] = [];
  const pi = {
    events: {
      on: (name: string, fn: (value: unknown) => void) => {
        if (!bus.has(name)) bus.set(name, new Set());
        bus.get(name)!.add(fn);
        return () => bus.get(name)?.delete(fn);
      },
      emit: (name: string, value?: unknown) => {
        for (const fn of bus.get(name) ?? []) fn(value);
      },
    },
    on: (event: string, handler: (event: any, ctx: any) => any) => {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event)!.push(handler);
    },
    registerFlag: () => {},
    registerCommand: () => {},
    registerShortcut: () => {},
    getFlag: () => undefined,
    appendEntry: (type: string, data: unknown) => {
      appended.push({ type, data });
      for (const resolve of onApplied.splice(0)) resolve(data);
    },
  };
  topicOutline(pi as never);

  const contexts: any[] = [];
  const makeCtx = (sessionId: string, text: string) => {
    const entries = [{ type: "message", id: `${sessionId}-e1`, message: { role: "user", content: [{ type: "text", text }] } }];
    const ctx = {
      cwd: AGENT,
      mode: "tui",
      hasUI: false,
      isProjectTrusted: () => false,
      sessionManager: {
        getSessionId: () => sessionId,
        getBranch: () => entries,
        getEntries: () => entries,
        buildContextEntries: () => entries,
        getLeafId: () => entries.at(-1)!.id,
        getSessionFile: () => join(AGENT, `${sessionId}.jsonl`),
      },
      modelRegistry: {
        find: (provider: string, id: string) => (models.includes(id) ? { provider, id } : undefined),
        hasConfiguredAuth: () => true,
        complete: async (model: { provider: string; id: string }) => {
          requested.push(`${model.provider}/${model.id}`);
          return { stopReason: "stop", content: [{ type: "text", text: REPLY }] };
        },
      },
      ui: { setStatus: () => {}, notify: () => {} },
    };
    contexts.push(ctx);
    return { ctx, entries };
  };
  const fire = async (event: string, ctx: any, payload: Record<string, unknown> = {}) => {
    for (const handler of handlers.get(event) ?? []) await handler({ type: event, ...payload }, ctx);
  };
  const nextApplied = () =>
    new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the summary never applied; requested=${JSON.stringify(requested)} appended=${appended.length}`)), 1_000);
      onApplied.push((value) => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  const summarize = async (ctx: any) => {
    const applied = nextApplied();
    await fire("agent_settled", ctx);
    return applied;
  };
  return { makeCtx, fire, summarize, requested, appended };
}

test("summaries.line-models: a new session runs the saved primary, a held session keeps its own chain, and a save between sessions is what the next one runs", async () => {
  const h = harness(["one", "two", "three"]);

  // Save A: primary proof/one, fallback proof/two.
  save({ backend: "pi", model: "proof/one" }, { backend: "pi", model: "proof/two" });
  const first = h.makeCtx("s-1", "hello");
  await h.fire("session_start", first.ctx);
  await h.summarize(first.ctx);
  assert.deepEqual(h.requested, ["proof/one"], "the session summarised with the saved primary");

  // Save B while s-1 is held: its next summary still runs the chain it started with (the setting takes effect next session).
  save({ backend: "pi", model: "proof/three" }, { backend: "pi", model: "proof/two" });
  first.entries.push({ type: "message", id: "s-1-e2", message: { role: "user", content: [{ type: "text", text: "more" }] } });
  await h.summarize(first.ctx);
  assert.deepEqual(h.requested, ["proof/one", "proof/one"], "the running session kept the chain it started with");

  // A session started after the save runs Save B's primary.
  const second = h.makeCtx("s-2", "fresh");
  await h.fire("session_start", second.ctx);
  await h.summarize(second.ctx);
  assert.deepEqual(h.requested, ["proof/one", "proof/one", "proof/three"], "the new session ran the second save's primary");
});

test("summaries.line-models: the saved fallback runs when the primary cannot, and a save with only a primary runs it", async () => {
  const h = harness(["one", "four"]);

  // Primary not in the registry: the chain falls to the saved fallback.
  save({ backend: "pi", model: "proof/missing" }, { backend: "pi", model: "proof/four" });
  const withFallback = h.makeCtx("s-3", "hello");
  await h.fire("session_start", withFallback.ctx);
  await h.summarize(withFallback.ctx);
  assert.deepEqual(h.requested, ["proof/four"], "the fallback handled the summary when the primary could not run");

  // Only a primary saved (no fallback): it runs.
  save({ backend: "pi", model: "proof/one" }, null);
  const sole = h.makeCtx("s-4", "hello");
  await h.fire("session_start", sole.ctx);
  await h.summarize(sole.ctx);
  assert.deepEqual(h.requested, ["proof/four", "proof/one"]);
  assert.equal(h.appended.length, 2, "both sessions applied an outline");
});
