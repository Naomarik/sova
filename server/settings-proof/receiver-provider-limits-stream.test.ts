/**
 * Receiver contract for pi-config/extensions/provider-limits/stream.ts: models.request-limits reaches a
 * provider's stream, which must claim one of the provider's saved slots before the request is sent and
 * give it back when the stream ends. The gated stream is one held object across two saves; the second
 * value is what the next request claims under.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { registerSession, unregisterSession, type WaitInfo } from "../../pi-config/extensions/provider-limits/gate.ts";
import { gateStreamSimple, type StreamSimple } from "../../pi-config/extensions/provider-limits/stream.ts";

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-recv-pl-stream-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const save = (dir: string, limits: Record<string, number>): void => {
  writeFileSync(join(dir, "provider-limits.json"), `${JSON.stringify({ version: 1, limits }, null, 2)}\n`);
};
const slotCount = (dir: string, provider: string): number => {
  try {
    return readdirSync(join(dir, "provider-limits", provider, "slots")).filter((f) => f.endsWith(".json")).length;
  } catch {
    return 0;
  }
};

interface InnerState {
  calls: number;
  open: number;
  maxOpen: number;
  releases: (() => void)[];
  watchers: Set<() => void>;
}
/** A provider whose requests stay open until released, counting what reaches it at once. */
function controlledInner(state: InnerState): StreamSimple {
  const changed = () => {
    for (const wake of [...state.watchers]) wake();
  };
  const inner = (() => {
    state.calls++;
    state.open++;
    state.maxOpen = Math.max(state.maxOpen, state.open);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    state.releases.push(release);
    changed();
    async function* events() {
      await held;
      state.open--;
      changed();
      yield { type: "text_delta", contentIndex: 0, delta: "x" };
      yield { type: "done", reason: "stop", message: {} };
    }
    return events();
  }) as unknown as StreamSimple;
  return inner;
}

async function until(state: InnerState, pred: () => boolean, what: string): Promise<void> {
  if (pred()) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      state.watchers.delete(check);
      reject(new Error(`timed out waiting for ${what}`));
    }, 1_000);
    const check = () => {
      if (!pred()) return;
      clearTimeout(timer);
      state.watchers.delete(check);
      resolve();
    };
    state.watchers.add(check);
  });
}

const collect = async (stream: AsyncIterable<unknown>): Promise<unknown[]> => {
  const out: unknown[] = [];
  for await (const event of stream) out.push(event);
  return out;
};

const model = { id: "m", provider: "proofp", api: "openai-completions" } as never;
const context = { messages: [] } as never;

test("models.request-limits: a gated stream claims the provider's slot before sending, waits while full, and reads the next save at the next request", async (t) => {
  const dir = scratch();
  save(dir, { proofp: 1 });
  const state: InnerState = { calls: 0, open: 0, maxOpen: 0, releases: [], watchers: new Set() };
  const inner = controlledInner(state);
  const changed = () => {
    for (const wake of [...state.watchers]) wake();
  };
  const gated = gateStreamSimple(inner, { provider: "proofp", agentDir: () => dir, retry: false });

  // Save A = 1: the first request holds the one slot; the second waits at 1 and never reaches the inner stream.
  const first = collect(gated(model, context) as unknown as AsyncIterable<unknown>);
  await until(state, () => state.calls === 1, "the first request to reach the provider");
  assert.equal(slotCount(dir, "proofp"), 1, "the slot is held while the request is in flight");

  const waits: (WaitInfo | null)[] = [];
  registerSession("s-wait", "interactive", (info) => {
    waits.push(info);
    changed();
  });
  t.after(() => unregisterSession("s-wait"));
  const second = collect(gated(model, context, { sessionId: "s-wait" } as never) as unknown as AsyncIterable<unknown>);
  await until(state, () => waits.some((info) => info?.limit === 1), "the second request to report waiting at the saved limit");
  assert.equal(state.calls, 1, "the request over the limit was not sent");
  assert.equal(slotCount(dir, "proofp"), 1, "waiting claims no second slot");

  // Finishing the first stream gives its slot back; the waiting request is sent holding the slot.
  state.releases[0]!();
  assert.deepEqual((await first).map((e: any) => e.type), ["text_delta", "done"]);
  await until(state, () => state.calls === 2, "the waiting request to be sent once a slot frees");
  assert.equal(slotCount(dir, "proofp"), 1, "the second request holds the freed slot");
  state.releases[1]!();
  await second;
  assert.equal(slotCount(dir, "proofp"), 0, "the second stream's slot is given back when it ends");

  // Save B = 2 while the same gated stream object is held: two new requests run alongside each other.
  save(dir, { proofp: 2 });
  const third = collect(gated(model, context, { sessionId: "s-parallel-a" } as never) as unknown as AsyncIterable<unknown>);
  await until(state, () => state.calls === 3, "a third request under the saved limit of 2");
  const fourth = collect(gated(model, context, { sessionId: "s-parallel-b" } as never) as unknown as AsyncIterable<unknown>);
  await until(state, () => state.calls === 4, "the fourth request to start under the saved limit of 2 (it would wait at 1)");
  assert.equal(slotCount(dir, "proofp"), 2, "two slots held under the saved 2");
  assert.equal(state.maxOpen, 2, "two requests reached the provider at once only after the save said 2");

  // The maximum: 999 admits three more requests at once, alongside the two held.
  save(dir, { proofp: 999 });
  const maxRequests = [1, 2, 3].map((i) => collect(gated(model, context, { sessionId: `s-max-${i}` } as never) as unknown as AsyncIterable<unknown>));
  await until(state, () => state.calls === 7, "three concurrent requests under the maximum 999");
  assert.equal(slotCount(dir, "proofp"), 5, "two old slots and three new ones are held");
  assert.equal(state.maxOpen, 5, "requests run at their saved limits, never above");

  // A saved file without this provider means no limit: the request passes with no slot at all.
  state.releases.splice(0, state.releases.length).forEach((release) => release());
  await Promise.all([third, fourth, ...maxRequests]);
  await until(state, () => state.open === 0, "every released stream to end");
  assert.equal(slotCount(dir, "proofp"), 0, "every slot is given back when its stream ends");
  save(dir, {});
  const unlimited = collect(gated(model, context, { sessionId: "s-unlimited" } as never) as unknown as AsyncIterable<unknown>);
  await until(state, () => state.calls === 8, "a request for a provider the file no longer limits");
  assert.equal(slotCount(dir, "proofp"), 0, "no slot is claimed where the saved file has no limit");
  state.releases.at(-1)!();
  await unlimited;
  assert.equal(waits.at(-1), null, "the wait status cleared when the waiting request was sent");
});
