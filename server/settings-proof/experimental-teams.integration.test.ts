// Run: pnpm test:int server/settings-proof/experimental-teams.integration.test.ts
// Settings → Experimental's team and worker places (al_1 seam list: the real-process check for teams and workers). Hand a
// chat's plan to its workers, proven where a worker starts. On a whole hermetic server (server/testing/hermetic-server.ts) whose chats run in a
// process of their own with pi-config's subagents extension, a chat with align on agrees a plan and marks it
// implementing (the stand-in model calls `align`), then starts a worker (it calls `agent_ops` spawn): the spawn asks
// the chat's mode engine for the plan (pi-config/extensions/subagents/index.ts → server/modes/engine.ts, which reads the
// switch then), and the worker's first model request carries it, or not. A loopback recorder before the stand-in keeps
// every request, so the worker's own one is read. The switch is saved as the screen's Save Changes saves it (the
// binding's save, bindings/experimental.test.helper.ts). The proof's rule is settings-proof/engine.test.helper.ts,
// narrowed to this follower (proveOnePlace); a chat open across the save, its plan agreed before it, starts its next
// worker by the switch then (the repaired case, 29df171bc).
// Team briefing and How the coordinator briefs are proven where a team is made: the chat calls team_ops create (a team's
// coordinator and monitor on the stand-in, saved into the default helper profile through the Profiles screen's route).
// Team briefing: a team named by its members' roles alone is made, or refused; a team made before the save keeps its
// mode for a member added later. How the coordinator briefs: its coordinator's first request is told to brief all at
// once or one at a time; a team made before the save keeps its order for its coordinator's successor (team_succeed).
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
  await teamRolesOnStandIn();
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

/** The API key pi's auth.json holds for the stand-in's provider, as the Accounts screen's save leaves it. */
const saveWorkerKey = (key: string) => writeFileSync(join(s.agentDir, "auth.json"), JSON.stringify({ mock: { type: "api_key", key } }));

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

test("Hand a chat's plan to its workers: on, the next worker a chat starts is handed its agreed plan; off, it isn't", { timeout: 600_000 }, async () => {
  saveWorkerKey("proof-worker-key-1");
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.plan-to-workers"], "workers", "pi-config/extensions/subagents/index.ts", binding, PLACE, env), []);

  // accounts.api-keys × workers (R5 layer 3): a key in the agent dir's auth.json reaches the worker's provider,
  // and the worker's own pi process reads a key saved afterwards at its next request.
  const lastWorker = startedWorkers.at(-1)!;
  const first = requestsOf(lastWorker)[0];
  assert.equal(first?.authorization, "Bearer proof-worker-key-1", "the worker's request was sent with auth.json's saved key");
  saveWorkerKey("proof-worker-key-2");
  const word = "Auth key two: say done again.";
  await turn(await theChat(), call("agent_ops", { op: "steer", id: lastWorker.id, message: word }));
  const next = await until(`${lastWorker.id}'s request after ${word}`, () =>
    requestsOf(lastWorker).find(({ body }) => messagesOf(body).some((m) => m.role === "user" && textOf(m).includes(word))),
  );
  assert.equal(next.authorization, "Bearer proof-worker-key-2", "the worker's own pi process read the new auth.json key at its next request");
});

// ── Team briefing and How the coordinator briefs, where a team is made (team_ops create) ─────────────────────────

/** A team's coordinator and monitor on the stand-in, saved into the default helper profile as the Profiles screen saves its helpers. */
async function teamRolesOnStandIn(): Promise<void> {
  const { joined } = await ok<{ joined: { key: string; name: string; library?: Record<string, unknown> }[] }>(env.request("/api/profiles"), "the profiles");
  const row = joined.find((r) => r.key === "library:stand-in");
  if (!row?.library) throw new Error("the default helper profile isn't listed with its helpers");
  const { id: _id, name: _name, ...helpers } = row.library as { id: string; name: string; teams: { coordinator: Record<string, unknown>; monitor: Record<string, unknown> } };
  const standIn = { backend: "pi", model: "mock/m1", effort: "off" };
  const teams = { ...helpers.teams, coordinator: { ...helpers.teams.coordinator, primary: standIn, fallback: null }, monitor: { ...helpers.teams.monitor, primary: standIn, fallback: null } };
  await ok(env.request("/api/profiles/mine", post({ key: row.key, name: row.name, helpers: { ...helpers, teams } })), "the team roles");
}

/** The text of the tool result that answered the call sent in the turn tagged `tag`. */
const resultOf = (tag: string): string | undefined => {
  for (const b of bodies) {
    const msgs = messagesOf(b);
    const at = msgs.findIndex((m) => m.role === "user" && textOf(m).includes(tag));
    const tool = at >= 0 ? msgs.slice(at + 1).find((m) => m.role === "tool") : undefined;
    if (tool) return textOf(tool);
  }
  return undefined;
};
/** Send a call in a turn of its own; the tool's answer. */
async function called(c: Chat, tool: string, args: unknown): Promise<string> {
  await turn(c, call(tool, args));
  return resultOf(`turn-${turns} `) ?? "(no result)";
}
let crews = 0;
const ROLE_ONLY = { role: "dev", backend: "pi", model: "mock/m1", effort: "off" };
/** A chat makes a team whose one member is named by its role alone: what team_ops create answers. */
async function roleOnlyTeam(): Promise<{ said: string; name: string; chat: Chat }> {
  const chat = await aChat();
  const name = `Crew ${++crews}`;
  return { said: await called(chat, "team_ops", { op: "create", name, objective: `Ship ${crews}`, members: [ROLE_ONLY] }), name, chat };
}
async function aChat(): Promise<Chat> {
  const made = await ok<{ path: string; id: string }>(env.request("/api/sessions", post({ cwd: realpathSync(s.work) })), "a new chat");
  return { path: made.path, id: made.id };
}


/** What team_ops create or add answered: the team made (or the member added), or refused for a member with no task (create's words; add's, which name the team's own mode). */
const madeOrRefused = (said: string): string =>
  /^(Created team_\d+|Added \d+ member)/.test(said)
    ? "made"
    : said.includes("has no prompt: give every member its own task.") || /must not be blank: this team started with Team briefing off/.test(said)
      ? "refused: a member has no task"
      : `(neither: ${said.slice(0, 300)})`;
/** A team made before the save, its member given a task (made whatever the switch says): its chat and name. */
async function aTeamWithTask(): Promise<{ chat: Chat; name: string; said: string }> {
  const chat = await aChat();
  const name = `Crew ${++crews}`;
  const said = await called(chat, "team_ops", { op: "create", name, objective: `Ship ${crews}`, members: [{ ...ROLE_ONLY, prompt: "Say done." }] });
  if (madeOrRefused(said) !== "made") throw new Error(`the team wasn't made: ${said.slice(0, 300)}`);
  return { chat, name, said };
}

const TEAM_BRIEFING: PlaceProof<boolean, string> = {
  seam: "pi-config/extensions/subagents/index.ts team_create (teamBriefingOf, read at each create) → whether a team named by its members' roles alone is made, each member waiting for its coordinator's brief",
  observe: async () => madeOrRefused((await roleOnlyTeam()).said),
  expect: (v) => (v ? "made" : "refused: a member has no task"),
  // A team made before the save keeps the mode it was made with: a member added to it later by its role alone follows
  // that team's mode, not the switch as it stands (team_add, the team's recorded briefing).
  opened: { take: aTeamWithTask, observe: async (h) => (({ chat, name }) => called(chat, "team_ops", { op: "add", team: name, members: [{ ...ROLE_ONLY, role: `qa${++crews}` }] }).then(madeOrRefused))(h as { chat: Chat; name: string }) },
};

/** The coordinator's standing words for how it briefs (pi-config/extensions/subagents/teams.ts, by the team's recorded mode). */
const BRIEFS_ALL = "brief every member whose brief is still owed before you route the team";
const BRIEFS_ONE = "send the brief of the member whose work comes first with team_steer, then brief the next when the work needs it";
/** How the coordinator `role` of the team with objective `objective` is told to brief, at its first model request. */
async function coordinatorBriefs(objective: string, role: string): Promise<string> {
  const first = await until(`${role} of "${objective}"'s first request`, () =>
    bodies.map((b) => textOf(messagesOf(b).find((m) => m.role === "user"))).find((t) => t.includes(`Objective: ${objective}\\n`) || t.includes(`Objective: ${objective}\n`) ? t.includes(`Your role: ${role} (coordinator)`) : false),
  );
  const all = first.includes(BRIEFS_ALL);
  const one = first.includes(BRIEFS_ONE);
  return all && !one ? "all" : one && !all ? "one" : `(neither or both: all ${all}, one ${one})`;
}
/** The coordinator of the team made by `said` (its worker id, from the create's roster lines). */
const coordinatorOf = (said: string): string => {
  const id = /(ag_\d+)\s+coordinator\s/.exec(said)?.[1];
  if (!id) throw new Error(`no coordinator in: ${said.slice(0, 600)}`);
  return id;
};

const BRIEFING_MODE: PlaceProof<"all" | "one", string> = {
  seam: "pi-config/extensions/subagents/index.ts team_create (teamBriefingOf: the mode recorded on the team) → how its coordinator is told to brief, at its first model request",
  observe: async () => {
    const t = await roleOnlyTeam();
    if (madeOrRefused(t.said) !== "made") throw new Error(`the team wasn't made: ${t.said.slice(0, 300)}`);
    return coordinatorBriefs(`Ship ${crews}`, "coordinator");
  },
  expect: (v) => v,
  // A team made before the save keeps its order: its coordinator stopped after the save, the chat starts its successor
  // (team_succeed, from the team's recorded mode), which is told to brief as the team was made.
  opened: {
    take: async () => {
      const t = await roleOnlyTeam();
      if (madeOrRefused(t.said) !== "made") throw new Error(`the team wasn't made: ${t.said.slice(0, 300)}`);
      return { ...t, objective: `Ship ${crews}` };
    },
    observe: async (h) => {
      const t = h as { chat: Chat; name: string; said: string; objective: string };
      await called(t.chat, "agent_ops", { op: "kill", id: coordinatorOf(t.said) });
      const said = await until("the successor's start", async () => {
        const r = await called(t.chat, "team_ops", { op: "succeed", team: t.name, role: "coordinator" });
        return /coordinator-2/.test(r) ? r : /live/.test(r) ? undefined : Promise.reject(new Error(`team_succeed: ${r.slice(0, 400)}`));
      }, 30_000);
      void said;
      return coordinatorBriefs(t.objective, "coordinator-2");
    },
  },
};
const briefingOn = async (env: ProofEnv) => {
  const r = await EXPERIMENTAL_BINDINGS["experimental.team-briefing"].save(true, env);
  if (!r.ok) throw new Error(`Team briefing on: ${r.status} ${await r.text()}`);
};

test("Team briefing: on, a team is made with its members named by role alone; off, each needs its task; a team keeps the mode it was made with", { timeout: 600_000 }, async () => {
  const binding: SettingBinding = { save: EXPERIMENTAL_BINDINGS["experimental.team-briefing"].save, places: {} };
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.team-briefing"], "teams", "pi-config/extensions/subagents/index.ts", binding, TEAM_BRIEFING, env), []);
});

test("How the coordinator briefs: a team made after the save is briefed all at once or one at a time as saved; a team made before keeps its order", { timeout: 600_000 }, async () => {
  const binding: SettingBinding = { prepare: briefingOn, save: EXPERIMENTAL_BINDINGS["experimental.briefing-mode"].save, places: {} };
  assert.deepEqual(await proveOnePlace(SETTINGS["experimental.briefing-mode"], "teams", "pi-config/extensions/subagents/index.ts", binding, BRIEFING_MODE, env), []);
});
