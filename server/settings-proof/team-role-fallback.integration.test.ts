// Run: pnpm test:int server/settings-proof/team-role-fallback.integration.test.ts
// Settings → Profiles' helpers, proven where a team role's fallback is taken after its start (87d9e11e4), on a whole
// hermetic server whose chats and team members each run in a process of their own (server/testing/hermetic-server.ts):
// the al_1 seam list's real-process check for team roles. The monitor's primary and fallback are saved into this
// computer's default helper profile through the screen's own route (POST /api/profiles/mine, its helpers); a chat makes
// a team (the stand-in model calls team_ops create), Sova adds the monitor on its primary, a provider on a loopback port
// that answers every request with a monthly usage limit (429), and the subagents runtime in the chat's process moves
// the monitor to the fallback saved. What is proven, per fallback saved: the team's monitor ends on it and the team's
// events say it moved there (GET /api/insights/session, what the session pane reads).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startHermeticServer, type HermeticServer } from "../testing/hermetic-server";

/** A provider whose every answer is a monthly usage limit: the monitor's primary runs out at its first turn. */
const outage = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.writeHead(429, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "you (proof) have reached your monthly usage limit, add usage credits", type: "usage_limit" } }));
  });
});

let s: HermeticServer;
const headers = () => ({ "x-sova-token": s.token, "content-type": "application/json" });
async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(`${s.base}${path}`, { method, headers: headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
  return JSON.parse(text) as T;
}

before(async () => {
  await new Promise<void>((r) => outage.listen(0, "127.0.0.1", r));
  const port = (outage.address() as AddressInfo).port;
  s = await startHermeticServer({
    extensions: ["subagents"],
    // The outage provider beside the stand-in, and a second stand-in model to fall back to; no retries of a refusal.
    prepare: ({ agentDir }) => {
      const file = join(agentDir, "models.json");
      const models = JSON.parse(readFileSync(file, "utf8")) as { providers: Record<string, { models: { id: string }[] }> };
      const mock = models.providers.mock!;
      mock.models.push({ ...mock.models[0]!, id: "m2" });
      models.providers.outage = { baseUrl: `http://127.0.0.1:${port}/v1`, api: "openai-completions", apiKey: "outage", models: [{ id: "o1", contextWindow: 100000, maxTokens: 4000 }] } as never;
      writeFileSync(file, JSON.stringify(models, null, 2));
      const settings = join(agentDir, "settings.json");
      writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), retry: { enabled: false } }, null, 2));
    },
  });
});
after(async () => {
  await s?.stop();
  await new Promise<void>((r) => outage.close(() => r()));
});

type Choice = { backend: string; model: string; effort: string };
const PRIMARY: Choice = { backend: "pi", model: "outage/o1", effort: "off" };
const MOCK = (id: string): Choice => ({ backend: "pi", model: `mock/${id}`, effort: "off" });

/** Save the default helper profile's team roles as the Profiles screen saves a profile's helpers: the monitor on PRIMARY, falling back to `fallback`. */
async function saveFallback(fallback: Choice): Promise<void> {
  const { joined } = await api<{ joined: { key: string; name: string; library?: Record<string, unknown> }[] }>("GET", "/api/profiles");
  const row = joined.find((r) => r.key === "library:stand-in");
  assert.ok(row?.library, "the default helper profile is listed with its helpers");
  const { id: _id, name: _name, ...helpers } = row.library as { id: string; name: string; teams: { coordinator: Record<string, unknown>; monitor: Record<string, unknown> } };
  const teams = { ...helpers.teams, coordinator: { ...helpers.teams.coordinator, primary: MOCK("m1"), fallback: null }, monitor: { ...helpers.teams.monitor, enabled: true, primary: PRIMARY, fallback } };
  await api("POST", "/api/profiles/mine", { key: row.key, name: row.name, helpers: { ...helpers, teams } });
}

interface Insight {
  teams: { id: string; members: { workerId: string; role: string; backend: string; model?: string }[]; events?: { kind: string; role: string; text: string }[] }[];
}
/** A new chat whose model makes a team (its first message asks the stand-in to call team_ops create): its path. */
async function aTeam(n: number): Promise<string> {
  const args = { op: "create", name: `Crew ${n}`, objective: "Ship", members: [{ role: "dev", prompt: "build", backend: "pi", model: "mock/m1", effort: "off" }] };
  const made = await api<{ path: string }>("POST", "/api/sessions", { cwd: s.work });
  await api("POST", "/api/sessions/prompt", { path: made.path, text: `Make the team. [[call:team_ops ${JSON.stringify(args)}]]` });
  return made.path;
}
/** The team's monitor once it settles on a model other than its primary, and what the team's events say of the move. */
async function monitorAfterFallback(path: string): Promise<{ monitor: string | undefined; said: string[] }> {
  const end = Date.now() + 25_000;
  let last: Insight | undefined;
  while (Date.now() < end) {
    last = await api<Insight>("GET", `/api/insights/session?path=${encodeURIComponent(path)}`).catch(() => undefined);
    const team = last?.teams[0];
    const said = (team?.events ?? []).filter((e) => e.kind === "handover" && /fallback/.test(e.text)).map((e) => e.text);
    const monitors = (team?.members ?? []).filter((m) => m.role.startsWith("monitor"));
    const now = monitors.at(-1);
    if (said.length && now && now.model && !now.model.startsWith("outage/")) return { monitor: `${now.backend}/${now.model}`, said };
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`the monitor never moved to its fallback: ${JSON.stringify(last?.teams[0] ?? null).slice(0, 1500)}`);
}

test("a team's monitor whose primary runs out after its start moves to the fallback the helper profile saves, each one saved", async () => {
  let n = 0;
  for (const id of ["m2", "m1"]) {
    await saveFallback(MOCK(id));
    const got = await monitorAfterFallback(await aTeam(++n));
    assert.equal(got.monitor, `pi/mock/${id}`, `the monitor on the fallback saved (mock/${id})`);
    assert.equal(got.said.length, 1, "one move");
    assert.match(got.said[0]!, new RegExp(`^Monitor moved to its fallback ${id}: o1 hit its monthly usage limit\\.$`));
  }
});
