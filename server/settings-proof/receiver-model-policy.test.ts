/**
 * Receiver contract for pi-config/extensions/model-policy/index.ts: the model-policy extension a chat
 * process loads must refuse a model that Settings → Models turned off (models.providers-off and
 * models.models-off), before the next message is sent and before the next request (ctx.abort), and put
 * back the previous allowed model on a pick. One extension instance is held across two saves, so the
 * second policy value is what the next message is judged by.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import modelPolicy from "../../pi-config/extensions/model-policy/index.ts";

const dir = mkdtempSync(join(tmpdir(), "sova-recv-model-policy-"));
const file = join(dir, "model-policy.json");
after(() => rmSync(dir, { recursive: true, force: true }));

type Handler = (event: any, ctx: any) => Promise<any>;
interface Rig {
  fire(event: string, payload?: Record<string, unknown>): Promise<any>;
  setCurrent(provider: string, id: string): void;
  notes: { text: string; level: string }[];
  status: (string | undefined)[];
  setModelCalls: string[];
  aborts: () => number;
}

function rig(start: { provider: string; id: string }): Rig {
  const handlers = new Map<string, Handler>();
  const notes: { text: string; level: string }[] = [];
  const status: (string | undefined)[] = [];
  const setModelCalls: string[] = [];
  let aborts = 0;
  let writes = 0;
  let model = { ...start };
  const ctx: any = {
    get model() {
      return model;
    },
    ui: {
      notify: (text: string, level: string) => notes.push({ text, level }),
      setStatus: (_key: string, text: string | undefined) => status.push(text),
    },
    modelRegistry: { getProviderDisplayName: (id: string) => id },
    abort: () => {
      aborts++;
    },
  };
  const pi = {
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    setModel: async (m: { provider: string; id: string }) => {
      setModelCalls.push(`${m.provider}/${m.id}`);
      model = { ...m };
      return true;
    },
  };
  modelPolicy(pi as never, { policyFile: file });
  return {
    fire: async (event, payload = {}) => handlers.get(event)?.({ type: event, ...payload }, ctx),
    setCurrent: (provider, id) => {
      model = { provider, id };
    },
    notes,
    status,
    setModelCalls,
    aborts: () => aborts,
  };
}

const writePolicy = (policy: Record<string, unknown>) => {
  writeFileSync(file, JSON.stringify({ version: 1, ...policy }));
  // readPolicy caches by mtime: a distinct mtime per save, as two saves a person makes are.
  const at = new Date(Date.now() + 5_000 * ++saves);
  utimesSync(file, at, at);
};
let saves = 0;
const empty = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };

test("models.providers-off: a provider turned off is refused before the next message and turn, and passes once on", async () => {
  const r = rig({ provider: "anthropic", id: "claude-sonnet-5" });
  writePolicy(empty);
  assert.equal(await r.fire("input", { text: "hello" }), undefined, "allowed passes to the model");
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 0);

  writePolicy({ ...empty, disabledProviders: ["anthropic"] });
  assert.deepEqual(await r.fire("input", { text: "hello" }), { action: "handled" }, "a message on a turned-off provider is not sent");
  assert.match(r.notes.at(-1)!.text, /Provider anthropic is turned off in Settings → Models/);
  assert.match(r.notes.at(-1)!.text, /Your message wasn't sent\./);
  assert.equal(r.notes.at(-1)!.level, "error");
  assert.equal(r.status.at(-1), "model off");
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 1, "the next request is aborted before anything is sent");
  assert.match(r.notes.at(-1)!.text, /The turn was stopped before anything was sent\./);
  assert.deepEqual(await r.fire("session_before_compact", {}), { cancel: true });
  assert.match(r.notes.at(-1)!.text, /Compaction was cancelled\./);
  assert.match((await r.fire("session_before_tree", {})).summary.summary, /Branch summary skipped/);
  assert.deepEqual(await r.fire("cache_warming_decision", {}), { action: "stop" });

  // A pick of a turned-off provider puts the previous allowed model back.
  const pick = rig({ provider: "zai", id: "glm-5.3" });
  writePolicy({ ...empty, disabledProviders: ["anthropic"] });
  await pick.fire("model_select", {
    model: { provider: "anthropic", id: "claude-sonnet-5" },
    previousModel: { provider: "zai", id: "glm-5.3" },
    source: "set",
  });
  assert.deepEqual(pick.setModelCalls, ["zai/glm-5.3"]);
  assert.match(pick.notes.at(-1)!.text, /Staying on zai\/glm-5\.3\./);

  // The same held extension, the provider back on: the next message is sent.
  writePolicy(empty);
  assert.equal(await r.fire("input", { text: "hello" }), undefined);
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 1, "no further abort");

  // Another provider turned off leaves this one allowed.
  writePolicy({ ...empty, disabledProviders: ["openai"] });
  assert.equal(await r.fire("input", { text: "hello" }), undefined);
  assert.equal(r.status.at(-1), undefined);
});

test("models.models-off: a model turned off is refused while its provider's other models run, and a pick is put back", async () => {
  const r = rig({ provider: "zai", id: "glm-5.3" });
  writePolicy(empty);
  assert.equal(await r.fire("input", { text: "hello" }), undefined);

  writePolicy({ ...empty, disabledModels: ["zai/glm-5.3"] });
  assert.deepEqual(await r.fire("input", { text: "hello" }), { action: "handled" });
  assert.match(r.notes.at(-1)!.text, /zai\/glm-5\.3 is turned off in Settings → Models/);
  assert.match(r.notes.at(-1)!.text, /Your message wasn't sent\./);
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 1);

  // Its provider's other model is still allowed.
  r.setCurrent("zai", "glm-5.3-flash");
  assert.equal(await r.fire("input", { text: "hello" }), undefined);
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 1, "the allowed model is not aborted");

  // Selecting the turned-off model puts the previous allowed one back.
  r.setCurrent("zai", "glm-5.3-flash");
  await r.fire("model_select", {
    model: { provider: "zai", id: "glm-5.3" },
    previousModel: { provider: "zai", id: "glm-5.3-flash" },
    source: "set",
  });
  assert.deepEqual(r.setModelCalls, ["zai/glm-5.3-flash"]);
  assert.match(r.notes.at(-1)!.text, /Staying on zai\/glm-5\.3-flash\./);

  // A restore replays history and is never rewritten: the session stays put and refuses the turn instead.
  r.setCurrent("zai", "glm-5.3");
  await r.fire("model_select", {
    model: { provider: "zai", id: "glm-5.3" },
    previousModel: { provider: "zai", id: "glm-5.3-flash" },
    source: "restore",
  });
  assert.deepEqual(r.setModelCalls, ["zai/glm-5.3-flash"], "a restore is not rewritten");
  assert.match(r.notes.at(-1)!.text, /This session won't send until you switch\./);

  // The same held extension, the model back on: the next message is sent.
  writePolicy(empty);
  assert.equal(await r.fire("input", { text: "hello" }), undefined);
  assert.equal(await r.fire("context", {}), undefined);
  assert.equal(r.aborts(), 1);
});
