// Run: pnpm test -- src/lib/models-live.test.ts
// Settings → Models' live screen factory (src/lib/models-live.ts createModelsLive), the one code the component uses:
// its two forms, the footer join, the seven reads on open, the check actions and their model-list reloads, the
// Fireworks poll, Try Again, Retry on the limits banner, the Add-a-key opener and the visit's temporary state reset
// (desk 3). Driven over a fake server with plain cells and fake timers, so breaking any live call turns a test red.
// Time (R6): 0.3 s fresh at load 40 (plain cells, fake timers, fake server; no app import).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClaudeAccountsInfo, FireworksCheckStatus, ModelCheckStatus, ModelInfo, ProviderKeysInfo } from "../../shared/protocol";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";
import type { Transport } from "../../shared/settings-kit";
import { createModelsLive } from "./models-live";
import { modelsLiveState, resetModelsState } from "./models-state";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

const NOW = 1_700_000_000_000;
const MODEL: ModelInfo = { ref: "ollama-cloud/known", provider: "ollama-cloud", id: "known", favorite: false, thinkingLevels: ["off"] };
const POLICY = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };
const LIMITS: ProviderLimitsInfo = { limits: { zai: 5, "ollama-cloud": 10 }, defaults: { zai: 5, "ollama-cloud": 10 }, stored: false, lowered: {}, min: 1, max: 999, file: "/home/proof/limits.json" };
const CHECK = (over: Partial<ModelCheckStatus> = {}): ModelCheckStatus => ({ provider: "ollama-cloud", enabled: true, checking: false, newModels: [], ...over });
const FW = (over: Partial<FireworksCheckStatus> = {}): FireworksCheckStatus => ({ provider: "fireworks", enabled: true, checking: false, hasKey: true, models: [], ...over });
const KEYS: ProviderKeysInfo = { rows: [], others: [], revealAllowed: false, meshSharesLogins: false, signIns: { claude: true, openai: false } };
const CLAUDE: ClaudeAccountsInfo = { device: { id: "local", label: "This device" }, logins: [], elsewhere: [], flow: null };

interface Call {
  method: string;
  path: string;
  body: unknown;
}
interface Gate {
  promise: Promise<void>;
  open(): void;
  entered?: () => void;
}

function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
}

function fakeServer() {
  const s = {
    calls: [] as Call[],
    models: [MODEL],
    modelsGate: null as Gate | null,
    checkGetGate: null as Gate | null,
    check: CHECK(),
    checkPost: null as { status: number; body: unknown } | null,
    checkPostGate: null as Gate | null,
    fireworksGet: FW(),
    fireworksGetFail: null as { status: number; error: string } | null,
    fireworksPost: null as { status: number; body: unknown } | null,
    fireworksGetList: [FW()] as FireworksCheckStatus[],
    limits: LIMITS,
  };
  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    s.calls.push({ method, path, body });
    if (path === "/api/settings/models") return json(method === "PUT" ? body : POLICY);
    if (path === "/api/settings/provider-limits") return json(method === "PUT" ? s.limits : s.limits);
    if (path === "/api/models") {
      if (s.modelsGate) {
        s.modelsGate.entered?.();
        await s.modelsGate.promise;
      }
      return json(s.models);
    }
    if (path === "/api/settings/models/check") {
      if (method === "GET") {
        if (s.checkGetGate) await s.checkGetGate.promise;
        return json(s.check);
      }
      if (s.checkPostGate) {
        s.checkPostGate.entered?.();
        await s.checkPostGate.promise;
      }
      if (s.checkPost) return json(s.checkPost.body, s.checkPost.status);
      return json(s.check);
    }
    if (path === "/api/settings/models/check/fireworks") {
      if (method === "POST") return s.fireworksPost ? json(s.fireworksPost.body, s.fireworksPost.status) : json(s.fireworksGet);
      if (s.fireworksGetFail) return json({ error: s.fireworksGetFail.error }, s.fireworksGetFail.status);
      const next = s.fireworksGetList.length > 1 ? s.fireworksGetList.shift()! : s.fireworksGetList[0]!;
      s.fireworksGet = next;
      return json(next);
    }
    if (path === "/api/settings/accounts/keys") return json(KEYS);
    if (path === "/api/claude/accounts") return json(CLAUDE);
    return json({ error: "no route" }, 404);
  };
  return { s, t };
}

interface Timer {
  fn: () => void;
  ms: number;
  cleared: boolean;
}
function fakeTimers() {
  const timers: Timer[] = [];
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (h: unknown) => {
      if (h) (h as Timer).cleared = true;
    },
  };
}

const until = async (cond: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !cond(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(cond(), "the condition came true");
};

function setup(over: { openAccounts?: () => void } = {}) {
  resetModelsState();
  const { s, t } = fakeServer();
  const timers = fakeTimers();
  const joined: string[] = [];
  const live = createModelsLive({
    transport: t,
    cells: plainCells,
    join: (f) => joined.push(f.label),
    openAccounts: over.openAccounts,
    now: () => NOW,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  return { s, t, timers, joined, live };
}

const getPaths = (s: { calls: Call[] }) => s.calls.filter((c) => c.method === "GET").map((c) => c.path).sort();

test("live factory: open reads both forms, the model list, both checks, Accounts' keys and Claude logins, joins both forms, and clears the last visit's temporary state", async () => {
  const { s, timers, joined, live } = setup();
  modelsLiveState.setQuery("old");
  modelsLiveState.setOpened(["zai"]);
  modelsLiveState.setCheckError("old error");
  modelsLiveState.setFireworksAskError("old fireworks error");
  modelsLiveState.setChecking(true);
  modelsLiveState.setFireworksChecking(true);
  await live.open();
  assert.deepEqual(joined, ["Models", "Request limits"]);
  assert.deepEqual(getPaths(s), [
    "/api/claude/accounts",
    "/api/models",
    "/api/settings/accounts/keys",
    "/api/settings/models",
    "/api/settings/models/check",
    "/api/settings/models/check/fireworks",
    "/api/settings/provider-limits",
  ]);
  assert.equal(modelsLiveState.query(), "");
  assert.deepEqual(modelsLiveState.opened(), []);
  assert.equal(modelsLiveState.checkError(), null);
  assert.equal(modelsLiveState.fireworksAskError(), null);
  assert.equal(modelsLiveState.checking(), false);
  assert.equal(modelsLiveState.fireworksChecking(), false);
  assert.deepEqual(modelsLiveState.models(), [MODEL]);
  assert.equal(modelsLiveState.check()?.provider, "ollama-cloud");
  assert.equal(modelsLiveState.fireworks()?.provider, "fireworks");
  assert.deepEqual(modelsLiveState.keys(), KEYS);
  assert.deepEqual(modelsLiveState.claudeAccounts(), CLAUDE);
  assert.equal(live.policyForm.loaded(), true);
  assert.equal(live.limitsForm.loaded(), true);
  assert.equal(live.policyForm.dirty(), false);
  assert.equal(timers.timers.filter((x) => !x.cleared).length, 1, "the Fireworks poll is armed");
});

test("live factory: the model list loading flag is set while GET /api/models is in flight and cleared when it lands", async () => {
  const { s, live } = setup();
  const g = gate();
  s.modelsGate = g;
  let entered!: () => void;
  s.modelsGate.entered = () => (entered = () => {});
  const opening = live.open();
  await until(() => s.calls.some((c) => c.path === "/api/models"));
  assert.equal(modelsLiveState.modelsLoading(), true);
  g.open();
  await opening;
  assert.equal(modelsLiveState.modelsLoading(), false);
  assert.deepEqual(modelsLiveState.models(), [MODEL]);
});

test("Ollama Check Now: POSTs its route, updates the check line, reloads the model list; a failed press sets the line's error; a second press while in flight sends nothing", async () => {
  const { s, live } = setup();
  await live.open();
  s.calls.length = 0;
  s.models = [MODEL, { ...MODEL, ref: "ollama-cloud/fresh", id: "fresh" }];
  s.check = CHECK({ last: { at: NOW - 1000, ok: true, added: ["fresh"], retired: [], key: { result: "accepted" } } });
  const out = await live.checkOllamaAction.press(() => Promise.resolve(false));
  assert.equal(out.status, "saved");
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.path}`), ["POST /api/settings/models/check", "GET /api/models"]);
  assert.equal(modelsLiveState.check()?.last?.added[0], "fresh");
  assert.equal(modelsLiveState.checkError(), null);
  assert.equal((modelsLiveState.models() ?? []).length, 2, "the model list followed the check");

  s.calls.length = 0;
  s.checkPost = { status: 500, body: { error: "ollama unreachable" } };
  const failed = await live.checkOllamaAction.press(() => Promise.resolve(false));
  assert.equal(failed.status, "skipped", "the check line says the failure, not the button row");
  assert.equal(live.checkOllamaAction.error(), null, "no raw server words under the button");
  assert.equal(modelsLiveState.checkError(), "ollama unreachable");
  assert.equal(s.calls.filter((c) => c.method === "GET").length, 0, "a failed press doesn't reload the list");

  s.checkPost = null;
  s.checkPostGate = gate();
  s.calls.length = 0;
  const first = live.checkOllamaAction.press(() => Promise.resolve(false));
  await until(() => s.calls.filter((c) => c.path === "/api/settings/models/check" && c.method === "POST").length === 1);
  const busy = await live.checkOllamaAction.press(() => Promise.resolve(false));
  assert.deepEqual(busy, { status: "skipped", why: "busy" });
  assert.equal(s.calls.filter((c) => c.path === "/api/settings/models/check" && c.method === "POST").length, 1);
  s.checkPostGate.open();
  await first;
});

test("Fireworks Check Now: POSTs its route, updates the status and reloads the model list; a refusal sets the check's error; the blocked reasons are today's four", async () => {
  const { s, live } = setup();
  await live.open();
  s.calls.length = 0;
  s.fireworksGet = FW({ checkedAt: NOW - 1000, models: [{ ref: "fireworks/x", name: "X", state: "usable" }] });
  const out = await live.checkFireworksAction.press(() => Promise.resolve(false));
  assert.equal(out.status, "saved");
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.path}`), ["POST /api/settings/models/check/fireworks", "GET /api/models"]);
  assert.equal(modelsLiveState.fireworks()?.checkedAt, NOW - 1000);
  assert.equal(modelsLiveState.fireworksAskError(), null);

  s.fireworksPost = { status: 409, body: { error: "Model checks are off" } };
  const failed = await live.checkFireworksAction.press(() => Promise.resolve(false));
  assert.equal(failed.status, "skipped");
  assert.equal(live.checkFireworksAction.error(), null);
  assert.equal(modelsLiveState.fireworksAskError(), "Model checks are off");

  // The four blocked reasons, in today's words (checkNowBlocked).
  modelsLiveState.setFireworks(null);
  assert.equal(live.source.checkFireworksBlocked(), "Fireworks' last check hasn't loaded");
  modelsLiveState.setFireworks(FW({ commandKey: true }));
  assert.equal(live.source.checkFireworksBlocked(), "A command key isn't checked");
  modelsLiveState.setFireworks(FW({ enabled: false }));
  assert.equal(live.source.checkFireworksBlocked(), "Model checks are off on this server (PI_OFFLINE or SOVA_MODELS_FETCH=off)");
  modelsLiveState.setFireworks(FW({ hasKey: false }));
  assert.equal(live.source.checkFireworksBlocked(), "Add a Fireworks key in Settings → Accounts first");
  modelsLiveState.setFireworks(FW());
  assert.equal(live.source.checkFireworksBlocked(), null);
});

test("Try Again reads Fireworks' last check again; when its findings change the model list is read again; a failed read keeps its error", async () => {
  const { s, live } = setup();
  await live.open();
  s.calls.length = 0;
  s.fireworksGetList = [FW({ checkedAt: NOW - 1000, models: [{ ref: "fireworks/x", name: "X", state: "usable" }] }), FW({ checkedAt: NOW - 1000, models: [{ ref: "fireworks/x", name: "X", state: "usable" }] })];
  modelsLiveState.setFireworks(FW({ checkedAt: NOW - 2000, models: [{ ref: "fireworks/x", name: "X", state: "usable" }] }));
  await live.source.refreshFireworks();
  assert.deepEqual(s.calls.map((c) => `${c.method} ${c.path}`), ["GET /api/settings/models/check/fireworks", "GET /api/models"], "the changed check reloads the list first");
  assert.equal(modelsLiveState.fireworks()?.checkedAt, NOW - 1000);

  s.fireworksGetFail = { status: 500, error: "boom" };
  await live.source.refreshFireworks();
  assert.equal(modelsLiveState.fireworksLoadError(), "boom");
});

test("the Fireworks poll runs every 2 s while a check runs, every 30 s otherwise; closing clears it and a late answer writes nothing", async () => {
  const { s, timers, live } = setup();
  s.fireworksGetList = [FW({ checking: true })];
  await live.open();
  assert.equal(timers.timers.at(-1)!.ms, 2000, "2 s while a check runs");
  // The server answers not checking next: the next arm is the 30 s idle poll.
  s.fireworksGetList = [FW({ checkedAt: NOW - 1000 })];
  const first = timers.timers.at(-1)!;
  first.fn();
  await until(() => timers.timers.filter((x) => !x.cleared).length === 1 && timers.timers.at(-1) !== first);
  assert.equal(timers.timers.at(-1)!.ms, 30_000);

  // A press started before the tab is closed lands nowhere after it.
  s.checkPost = null;
  s.checkPostGate = gate();
  s.calls.length = 0;
  void live.checkOllamaAction.press(() => Promise.resolve(false));
  await until(() => s.calls.some((c) => c.path === "/api/settings/models/check" && c.method === "POST"));
  live.close();
  modelsLiveState.setCheck(CHECK({ last: { at: NOW - 500, ok: true, added: ["old"], retired: [] } }));
  s.check = CHECK({ last: { at: NOW, ok: true, added: ["late"], retired: [] } });
  s.checkPostGate!.open();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(modelsLiveState.check()?.last?.added[0], "old", "the late answer was ignored after close");
  assert.equal(timers.timers.every((x) => x.cleared), true, "every timer was cleared");
});

test("Add a key in Accounts opens Accounts on its Fireworks tab; Retry on the unreadable banner reads the limits again", async () => {
  let opened = 0;
  const { s, live } = setup({ openAccounts: () => void opened++ });
  s.limits = { ...LIMITS, error: "bad json" };
  await live.open();
  assert.equal(modelsLiveState.limits()?.error, "bad json");
  live.source.addFireworksKey();
  assert.equal(opened, 1);
  s.calls.length = 0;
  s.limits = LIMITS;
  await live.source.retryLimits();
  assert.deepEqual(s.calls.filter((c) => c.path === "/api/settings/provider-limits").length, 1);
  assert.equal(modelsLiveState.limits()?.error, undefined);
});

test("the search and opened groups are this visit's state only: set, then cleared when the tab opens again", async () => {
  const { live } = setup();
  await live.open();
  live.source.setQuery("glm");
  live.source.toggleProvider("zai");
  assert.equal(modelsLiveState.query(), "glm");
  assert.deepEqual(modelsLiveState.opened(), ["zai"]);
  live.source.toggleProvider("zai");
  assert.deepEqual(modelsLiveState.opened(), []);
  live.source.toggleProvider("zai");
  await live.open();
  assert.equal(modelsLiveState.query(), "");
  assert.deepEqual(modelsLiveState.opened(), []);
});
