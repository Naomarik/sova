// Run: pnpm test:int server/settings-proof/experimental-teams.integration.test.ts
// Settings → Experimental's worker seam (al_1 seam list: the real-process witness for workers, R5 layer 3). Hand a
// chat's plan to its workers, proven where a worker starts. On a whole hermetic server
// (server/testing/hermetic-server.ts) whose chats run in a process of their own with pi-config's subagents extension,
// a chat with align on agrees a plan and marks it implementing (the stand-in model calls `align`), then starts a
// worker (it calls `agent_ops` spawn): the spawn asks the chat's mode engine for the plan
// (pi-config/extensions/subagents/index.ts → server/modes/engine.ts, which reads the switch then), and the worker's
// first model request carries it, or not. A loopback recorder before the stand-in keeps every request, so the
// worker's own one is read. The switch is saved as the screen's Save Changes saves it (the binding's save,
// bindings/experimental.test.helper.ts). The proof's rule is settings-proof/engine.test.helper.ts, narrowed to this
// follower (proveOnePlace); a chat open across the save, its plan agreed before it, starts its next worker by the
// switch then (the repaired case, 29df171bc). Also accounts.api-keys × workers, by proveOnePlace with the binding's
// save going through Accounts' own key route (PUT /api/settings/accounts/keys/mock for a key, DELETE for Remove Key, with the operator's page cookie):
// a worker's own pi process reads the agent dir's auth.json at each request, so its request's Authorization header
// is the effect; a worker started before the save follows the key saved after at its next request, and a worker
// started once key 1 is saved carries key 1 at its first request and follows each later save at its next request.
// The team places this file used to carry (Team briefing, How the coordinator briefs) are covered in the unit tier:
// the layer 1 record handoff-team-member.test.ts (and handoff.test.helper.ts's generated stability/undeclared checks)
// and the layer 2 contracts receiver-subagents-teams.test.ts (experimental.team-briefing, experimental.briefing-mode)
// and receiver-subagents-index.test.ts ("team briefing and its mode").
import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { SETTINGS } from "../../shared/settings";
import { startHermeticServer, type HermeticServer } from "../testing/hermetic-server";
import { EXPERIMENTAL_BINDINGS } from "./bindings/experimental.test.helper";
import { proveOnePlace, type PlaceProof, type ProofEnv, type SettingBinding } from "./engine.test.helper";

/** What a worker handed the plan starts with (pi-config/extensions/mode/align.ts CARD_OPENING's first line). */
const CARD_OPENING = "# The plan this chat is implementing";

let s: HermeticServer;
let env: ProofEnv;
const bodies: string[] = [];
/** The Authorization header each recorded request carried, in the same order as `bodies`. */
const auths: (string | undefined)[] = [];
const recorder = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    bodies.push(body.toString("utf8"));
    auths.push(req.headers.authorization);
    const out = request({ host: "127.0.0.1", port: s.mockPort, path: req.url, method: req.method, headers: req.headers }, (back) => {
      res.writeHead(back.statusCode ?? 502, back.headers);
      back.pipe(res);
    });
    out.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    out.end(body);
  });
});

before(async () => {
  await new Promise<void>((r) => recorder.listen(0, "127.0.0.1", r));
  s = await startHermeticServer({ extensions: ["subagents"] });
  // Every chat and worker reaches the stand-in through the recorder.
  const models = join(s.agentDir, "models.json");
  writeFileSync(models, readFileSync(models, "utf8").replaceAll(`127.0.0.1:${s.mockPort}`, `127.0.0.1:${(recorder.address() as AddressInfo).port}`));
  const headers = { "x-sova-token": s.token, "content-type": "application/json" };
  env = {
    agentDir: s.agentDir,
    request: (path, init = {}) => fetch(`${s.base}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } }),
    files: { agentDir: s.agentDir, stateDir: join(s.agentDir, "sova") },
  };
});
after(async () => {
  await s?.stop();
  await new Promise<void>((r) => recorder.close(() => r()));
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, get: () => Promise<T | undefined> | T | undefined, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const got = await get();
    if (got !== undefined) return got;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(100);
  }
}
async function ok<T>(res: Promise<Response>, what: string): Promise<T> {
  const r = await res;
  const text = await r.text();
  if (!r.ok) throw new Error(`${what}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

type Message = { role: string; content?: unknown };
const textOf = (m: Message | undefined) => (typeof m?.content === "string" ? m.content : JSON.stringify(m?.content ?? ""));
const messagesOf = (body: string): Message[] => {
  try {
    return (JSON.parse(body) as { messages?: Message[] }).messages ?? [];
  } catch {
    return [];
  }
};

type Chat = { path: string; id: string };
let turns = 0;
/** Send `text` to the chat and wait until its turn has ended: the stand-in answered the call's result, and the chat is idle. */
async function turn(c: Chat, text: string): Promise<void> {
  const tag = `turn-${++turns}`;
  await ok(env.request("/api/sessions/prompt", post({ path: c.path, text: `${tag} ${text}` })), tag);
  await until(`${tag}'s call answered`, () =>
    bodies.some((b) => {
      const msgs = messagesOf(b);
      const at = msgs.findIndex((m) => m.role === "user" && textOf(m).includes(tag));
      return at >= 0 && msgs.slice(at + 1).some((m) => m.role === "tool") ? true : undefined;
    })
      ? true
      : undefined,
  );
  await until(`${tag}'s turn ended`, async () => (((await (await env.request(`/api/sessions/summary?id=${encodeURIComponent(c.id)}`)).json()) as { busy?: boolean }).busy === false ? true : undefined));
}
const call = (tool: string, args: unknown) => `[[call:${tool} ${JSON.stringify(args)}]]`;

/** A new chat with align on (its mode menu's route), its plan agreed and marked implementing through the align tool. */
async function aChatWithPlan(): Promise<Chat> {
  const c = await aChat();
  await ok(env.request(`/api/mode?path=${encodeURIComponent(c.path)}`, post({ mode: "normal", minorModes: ["align"] })), "align on");
  await turn(c, call("align", { ops: [{ op: "create", title: "Export settings", summary: "Let the user download the settings as a file.", findings: ["Settings live per machine."], approach: ["Add an Export button."], technical: ["Reuse streamJsonl."], rejected: [{ option: "Copy by hand", why: "too slow" }], questions: [{ topic: "Format", ask: "Which format?", options: [{ label: "CSV", tradeoff: "plain" }, { label: "JSON", tradeoff: "nested" }], recommendation: { choice: "CSV", why: "plainer" } }] }] }));
  await turn(c, call("align", { ops: [{ op: "accept_all" }, { op: "status", to: "implementing" }] }));
  return c;
}

let workers = 0;
const startedWorkers: Worker[] = [];
type Worker = { task: string; id: string };
/** The chat starts a worker (agent_ops spawn, as its model calls it): the worker's task and id. */
async function aWorker(c: Chat): Promise<Worker> {
  const n = ++workers;
  const task = `Worker task ${n}: say done.`;
  await turn(c, call("agent_ops", { op: "spawn", prompt: task, name: `w${n}`, wake: false }));
  const said = bodies.flatMap((b) => messagesOf(b).filter((m) => m.role === "tool").map(textOf)).find((t) => new RegExp(`ag_\\d+\\s+w${n}\\s`).test(t));
  const id = said && new RegExp(`(ag_\\d+)\\s+w${n}\\s`).exec(said)?.[1];
  if (!id) throw new Error(`worker w${n} wasn't started`);
  const worker = { task, id };
  startedWorkers.push(worker);
  return worker;
}
/** The worker's own model requests (its first user message is its task; the chat's carries the call around it). */
const requestsOf = (w: Worker) =>
  bodies
    .map((body, i) => ({ body, authorization: auths[i] }))
    .filter(({ body }) => {
      const first = textOf(messagesOf(body).find((m) => m.role === "user"));
      return first.includes(w.task) && !first.includes("[[call:");
    });
/** Whether the request carries the chat's plan: its system prompt holds the card. */
const carriesPlan = (body: string) => messagesOf(body).filter((m) => m.role === "system" || m.role === "developer").map(textOf).join("\n").includes(CARD_OPENING);
/** Whether a new worker the chat starts is handed the plan, at its first model request. */
async function newWorkerHandedPlan(c: Chat): Promise<boolean> {
  const w = await aWorker(c);
  return carriesPlan((await until(`${w.id}'s first request`, () => requestsOf(w)[0])).body);
}
let steers = 0;
/** A worker started before the save, given more work after it (agent_ops steer, as its chat sends it): whether its next request carries the plan. */
async function steeredHandedPlan(c: Chat, w: Worker): Promise<boolean> {
  const word = `Steer ${++steers}: say done again.`;
  await turn(c, call("agent_ops", { op: "steer", id: w.id, message: word }));
  return carriesPlan((await until(`${w.id}'s request after ${word}`, () => requestsOf(w).find(({ body }) => messagesOf(body).some((m) => m.role === "user" && textOf(m).includes(word))))).body);
}

/** The stand-in provider's key route as the Accounts screen's Save and Remove Key send it (PUT a key, DELETE none), with the operator's page cookie, not the token in a header. */
async function accountsKey(method: "PUT" | "DELETE", key?: string): Promise<Response> {
  const { authCookieName } = await import("../auth");
  return fetch(`${s.base}/api/settings/accounts/keys/mock`, {
    method,
    headers: { "content-type": "application/json", cookie: `${authCookieName(s.agentDir)}=${s.token}` },
    ...(key === undefined ? {} : { body: JSON.stringify({ key }) }),
  });
}
/** A worker started before the save, given more work after it (agent_ops steer): the Authorization header its next request carries. */
async function steeredAuthorization(c: Chat, w: Worker): Promise<string> {
  const word = `Auth steer ${++steers}: say done again.`;
  await turn(c, call("agent_ops", { op: "steer", id: w.id, message: word }));
  return (
    await until(`${w.id}'s request after ${word}`, () =>
      requestsOf(w).find(({ body }) => messagesOf(body).some((m) => m.role === "user" && textOf(m).includes(word))),
    )
  ).authorization ?? "";
}

/** One chat for the whole proof, its plan agreed once, before the first save: each save's worker is its next one. */
let chat: Promise<Chat> | undefined;
const theChat = () => (chat ??= aChatWithPlan());

const PLACE: PlaceProof<boolean, boolean> = {
  seam: "pi-config/extensions/subagents/index.ts spawnBatch (mode:worker-discover asks the chat's engine, server/modes/engine.ts, which reads align-worker-card.json then) → whether a worker's first model request carries the chat's agreed plan",
  // The same chat across every save (the repaired case): its next worker is started by the switch as saved then.
  observe: async () => newWorkerHandedPlan(await theChat()),
  expect: (v) => v,
  // A worker already running keeps what it started with: given more work after the save, its next request is as its first.
  opened: { take: async () => aWorker(await theChat()), observe: async (h) => steeredHandedPlan(await theChat(), h as Worker) },
};
/** The binding's own save (Save Changes' PUT /api/settings); its in-process world (prepare) is not this server's. */
const binding: SettingBinding = { save: EXPERIMENTAL_BINDINGS["experimental.plan-to-workers"].save, places: {} };

/** How many key saves the binding has made: after the first, a second worker is started (with a key already saved). */
let keySaves = 0;
/** accounts.api-keys' own save: Accounts' key route for the stand-in provider — Save for a key, Remove Key (DELETE) for none. */
const API_KEY_BINDING: SettingBinding = {
  save: async (v: Record<string, string>) => {
    const res = v.mock ? await accountsKey("PUT", v.mock) : await accountsKey("DELETE");
    if (!res.ok) throw new Error(`the key wasn't saved: ${res.status} ${await res.text()}`);
    keySaves += 1;
    return res;
  },
  values: [{ mock: "proof-worker-key-1" }, { mock: "proof-worker-key-2" }, {}],
  places: {},
};
/** The worker running before any key was saved: the plan proof's last worker, else one started now. The placed check steers it, and it is the opened handle for the first save. */
let keyWorker: Promise<Worker> | undefined;
const theKeyWorker = () =>
  (keyWorker ??= (async () => {
    const w = startedWorkers.at(-1) ?? (await aWorker(await theChat()));
    await until(`${w.id}'s first request`, () => requestsOf(w)[0]);
    return w;
  })());
/** A second worker, started once right after key 1 is saved (so it starts with a key already in auth.json), held from then on; its first request must carry key 1 and it is the opened handle for every later save. */
let keyWorkerAfterKey: Promise<Worker> | undefined;
const secondKeyWorker = () =>
  (keyWorkerAfterKey ??= (async () => {
    const w = await aWorker(await theChat());
    const first = await until(`${w.id}'s first request`, () => requestsOf(w)[0]);
    assert.equal(first.authorization, "Bearer proof-worker-key-1", "a worker started after key 1 was saved sends with that key on its first request");
    return w;
  })());
/** accounts.api-keys × workers (R5 layer 3): a worker's own pi process reads the agent dir's auth.json at each request; the Authorization header is its effect (the follower's next-request moment). */
const API_KEY_PLACE: PlaceProof<Record<string, string>, string> = {
  seam: "pi-config/extensions/subagents/index.ts agent_spawn → a worker's own pi process on the same agent dir reads auth.json at each request: the Authorization header its request to the stand-in carries (Bearer mock from models.json with no key saved)",
  observe: async () => {
    const c = await theChat();
    const held = await theKeyWorker();
    // After the first save, start the second worker once: a process that begins with a key already saved is checked too.
    if (keySaves > 0) await secondKeyWorker();
    return steeredAuthorization(c, held);
  },
  expect: (v) => (v.mock ? `Bearer ${v.mock}` : "Bearer mock"),
  // Before the first save: the worker that started before any key. After it: the worker started once key 1 was saved,
  // held across each later save — both must follow the change at their next request.
  opened: {
    take: async () => (keyWorkerAfterKey ? await keyWorkerAfterKey : await theKeyWorker()),
    observe: async (h) => steeredAuthorization(await theChat(), h as Worker),
  },
};

test("Hand a chat's plan to its workers: on, the next worker a chat starts is handed its agreed plan; off, it isn't", { timeout: 600_000 }, async () => {
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.plan-to-workers"], "workers", "pi-config/extensions/subagents/index.ts", binding, PLACE, env), []);

  // accounts.api-keys × workers (R5 layer 3): the key is saved through Accounts' own key route, and the worker's
  // own pi process sends with it.
  assert.deepEqual(await proveOnePlace(SETTINGS["accounts.api-keys"], "workers", "pi-config/extensions/subagents/index.ts", API_KEY_BINDING, API_KEY_PLACE, env), []);
});

async function aChat(): Promise<Chat> {
  const made = await ok<{ path: string; id: string }>(env.request("/api/sessions", post({ cwd: realpathSync(s.work) })), "a new chat");
  return { path: made.path, id: made.id };
}
