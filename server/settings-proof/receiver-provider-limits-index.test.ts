/**
 * Receiver contract for pi-config/extensions/provider-limits/index.ts: the extension re-registers each
 * provider the saved provider-limits.json names with a gated stream (applyGates), and re-checks before
 * each turn, so a limit saved while a chat runs reaches a provider it had not gated yet. The same pi and
 * registry are held across two saves.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { acquireSlot, registerSession, unregisterSession, type WaitInfo } from "../../pi-config/extensions/provider-limits/gate.ts";
import { applyGates } from "../../pi-config/extensions/provider-limits/index.ts";
import type { StreamSimple } from "../../pi-config/extensions/provider-limits/stream.ts";

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-recv-pl-index-"));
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

interface Seen {
  provider: string;
  calls: number;
  /** How many of the provider's slot files were on disk as the request reached the provider. */
  slotsAtCall: number[];
}
/** A provider whose inner request answers at once, recording the slots held at the moment it is reached. */
function recordingInner(dir: string, provider: string): { seen: Seen; inner: StreamSimple } {
  const seen: Seen = { provider, calls: 0, slotsAtCall: [] };
  const inner = (() => {
    seen.calls++;
    seen.slotsAtCall.push(slotCount(dir, provider));
    async function* events() {
      yield { type: "done", reason: "stop", message: {} };
    }
    return events();
  }) as unknown as StreamSimple;
  return { seen, inner };
}

const collect = async (stream: AsyncIterable<unknown>): Promise<unknown[]> => {
  const out: unknown[] = [];
  for await (const event of stream) out.push(event);
  return out;
};
const modelOf = (provider: string) => ({ id: "m", provider, api: "openai-completions" }) as never;
const context = { messages: [] } as never;

test("models.request-limits: the saved providers are gated, new ones join at the next check, and a removed limit stops claiming slots", async (t) => {
  const dir = scratch();
  const configs = new Map<string, { api?: string; streamSimple?: StreamSimple }>();
  const registered: string[] = [];
  const pi = {
    registerProvider(name: string, config: { api?: string; streamSimple?: StreamSimple }) {
      registered.push(name);
      configs.set(name, { ...configs.get(name), ...config });
    },
  };
  const alpha = recordingInner(dir, "alpha");
  const beta = recordingInner(dir, "beta");
  configs.set("alpha", { api: "openai-completions", streamSimple: alpha.inner });
  configs.set("beta", { api: "openai-completions", streamSimple: beta.inner });
  const models = [
    { id: "m", provider: "alpha", api: "openai-completions" },
    { id: "m", provider: "beta", api: "openai-completions" },
    { id: "m", provider: "unlisted", api: "openai-completions" },
  ];
  let activeConfigs = configs;
  const registry = {
    getAll: () => models,
    getRegisteredProviderConfig: (provider: string) => activeConfigs.get(provider) as never,
  };

  // Save A: alpha 1. Only alpha (limited and in the registry) is gated.
  save(dir, { alpha: 1 });
  assert.deepEqual(applyGates(pi as never, registry as never, () => dir), ["alpha"]);
  assert.deepEqual(registered, ["alpha"]);
  const gatedAlpha = configs.get("alpha")!.streamSimple!;
  assert.notEqual(gatedAlpha, alpha.inner, "alpha's stream is re-registered gated");
  assert.equal(configs.has("unlisted"), false, "a provider the file does not name is left alone");

  // With the one slot taken the gated request waits and never reaches the provider.
  const held = await acquireSlot("alpha", { agentDir: dir, kind: "interactive" });
  assert.ok(held);
  const waits: (WaitInfo | null)[] = [];
  let onWait!: () => void;
  const sawWait = new Promise<void>((resolve) => (onWait = resolve));
  registerSession("s-alpha", "interactive", (info) => {
    waits.push(info);
    onWait();
  });
  t.after(() => unregisterSession("s-alpha"));
  const ac = new AbortController();
  const waiting = collect(gatedAlpha(modelOf("alpha"), context, { sessionId: "s-alpha", signal: ac.signal } as never) as unknown as AsyncIterable<unknown>);
  await sawWait;
  assert.equal(waits[0]?.limit, 1);
  assert.equal(alpha.seen.calls, 0, "the provider was not reached while its saved slot was taken");
  ac.abort();
  await waiting;
  held.release();

  // Same limit, slot free: the gated request runs holding its slot.
  await collect(gatedAlpha(modelOf("alpha"), context) as unknown as AsyncIterable<unknown>);
  assert.deepEqual(alpha.seen.slotsAtCall, [1], "the provider was reached holding the slot the saved limit claimed");

  // Save B: beta 2 joins while the same pi and registry are held. Alpha is not wrapped twice.
  save(dir, { alpha: 1, beta: 2 });
  assert.deepEqual(applyGates(pi as never, registry as never, () => dir), ["beta"], "the newly limited provider is gated at the next check");
  assert.deepEqual(registered, ["alpha", "beta"]);
  assert.equal(configs.get("alpha")!.streamSimple, gatedAlpha, "alpha keeps the one gated stream it already had");
  const gatedBeta = configs.get("beta")!.streamSimple!;
  assert.notEqual(gatedBeta, beta.inner);

  // beta's saved value is 2: with one slot already taken its request still runs (it would wait at 1).
  const heldBeta = await acquireSlot("beta", { agentDir: dir, kind: "interactive" });
  assert.ok(heldBeta);
  await collect(gatedBeta(modelOf("beta"), context) as unknown as AsyncIterable<unknown>);
  assert.deepEqual(beta.seen.slotsAtCall, [2], "beta ran under its own saved limit of 2 with one slot already taken");
  heldBeta.release();

  // Save C: alpha's limit is removed. Its held gated stream no longer claims a slot.
  save(dir, { beta: 2 });
  await collect(gatedAlpha(modelOf("alpha"), context) as unknown as AsyncIterable<unknown>);
  assert.deepEqual(alpha.seen.slotsAtCall, [1, 0], "with the limit gone the request reached the provider with no slot claimed");

  // A provider the file names but this runtime has no models for is not registered.
  save(dir, { beta: 2, ghost: 1 });
  assert.deepEqual(applyGates(pi as never, registry as never, () => dir), []);
  assert.deepEqual(registered, ["alpha", "beta"]);
});
