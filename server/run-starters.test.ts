// Run: pnpm test server/run-starters.test.ts. Real chats in this process on a throwaway agent dir; no model is called.
//
// Who a session Sova starts by itself belongs to (§app.claude-logins/reserved-chats), once login reservations are set up:
// an automation's, a schedule's and a playbook run's, each made first and then given its profile, its modes and its first
// message; and a new chat's on the default profile, which is opened again while it is applied. And who typed that first
// message, recorded only while an extension asks for senders.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { scriptedModelsJson } from "./harness/pi/testing/scripted-model";
import { scratchRoot } from "./test-scratch";

const tmp = scratchRoot("sova-run-starters-");
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
for (const d of [join(agentDir, "sessions", "live"), join(agentDir, "sova")]) mkdirSync(d, { recursive: true });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...half, id: "plain", label: "Plain" }] }));
process.env.SOVA_EXTENSIONS_FILE = join(agentDir, "extensions-list.json");
writeFileSync(process.env.SOVA_EXTENSIONS_FILE, JSON.stringify({ version: 1, extensions: [] }));
globalThis.fetch = (async () => Response.json({ error: { message: "no model here" } }, { status: 400 })) as typeof fetch;
const cwd = join(tmp, "cwd");
mkdirSync(cwd);

const { LocalChatHandle } = await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats } = await import("./chat-manager");
const { buildApp } = await import("./app");
const { readExtensions } = await import("./extensions");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { statingOwnNumber } = await import("./wire-gate");
const { createAutomationSession } = await import("./automation-session");
const { startScheduleKeeper } = await import("./schedule-routes");
const { realHost } = await import("./playbook-runs/start");
const { defaultProfileFile } = await import("./default-profile");
const { forgetStartedByIndexForTest, sessionSenders, startedByFile } = await import("./session-senders");
const { reservationContext } = await import("./login-reservations");
const { loginContextEnv } = await import("./claude-login-context");
const { LOGIN_CONTEXT_ENV } = await import("../pi-config/extensions/claude-code/accounts.ts");
const { forgetReservationsForTest, reservationsPath } = await import("../pi-config/extensions/claude-code/login-reservations.ts");
const { DEFAULT_LIMITS } = await import("../shared/profiles");
after(() => disposeAllChats());

const request = statingOwnNumber(app);
const keeper = startScheduleKeeper(request) as unknown as { deps: { create(root: string, profile: object, text: string, title: string): Promise<{ ok: boolean; id: string; path: string; error?: string }> } };
const permissions = { remove: [], grant: [], oneAtATime: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false };
type Made = { ok: boolean; id?: string; path?: string; error?: string };
const RUNS: Record<string, () => Promise<Made>> = {
  "an automation": () => createAutomationSession(request, cwd, { id: "nightly", label: "Nightly", when: "", triggers: [], playbook: "nightly", session: "long-running", settings: {}, permissions }, "Go.", "Nightly") as Promise<Made>,
  "a schedule": () => keeper.deps.create(cwd, { source: "user", id: "plain" }, "Go.", "Scheduled"),
  "a playbook run": async () => {
    const res = await request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, ownProfile: true }) });
    const made = (await res.json()) as { id: string; path: string; error?: string };
    if (res.status !== 201) return { ok: false, error: made.error };
    const applied = await realHost.applyProfile(made.path, { ...half, id: "playbook-x", label: "X", icon: "branch", description: "", source: "user" } as never);
    assert.ok(applied.ok, JSON.stringify(applied));
    assert.ok((await realHost.prompt(made.path, "Go.")).ok);
    return { ok: true, id: made.id, path: made.path };
  },
};
const lines = () => (existsSync(startedByFile()) ? readFileSync(startedByFile(), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: string; by: string }) : []);
beforeEach(() => {
  rmSync(startedByFile(), { recursive: true, force: true });
  writeFileSync(reservationsPath(agentDir), JSON.stringify({ version: 1, on: true, groups: [], reserved: {} }));
  forgetReservationsForTest();
  forgetStartedByIndexForTest();
});
const modes = async (path: string) => { const m = (await acquireChat(path)).modeState; return [m.mode, ...m.minorModes].join(" "); };
const sessions = async () => ((await (await request("/api/sessions")).json()) as { id: string }[]).map((s) => s.id).sort();

test("an automation's, a schedule's and a playbook run's session are this Sova's page's, as any it starts by itself, once", async () => {
  for (const [what, run] of Object.entries(RUNS)) {
    const r = await run();
    assert.ok(r.ok, `${what}: ${JSON.stringify(r)}`);
    assert.deepEqual(lines().filter((l) => l.id === r.id).map((l) => l.by), ["operator"], what);
    forgetStartedByIndexForTest(); // a restart: it is on disk, under the session's own id
    // What its process is started with, again after its profile reopened it: a readable starter, so its Claude turns run.
    assert.equal(reservationContext(r.id!)?.starter, "operator", what);
    assert.deepEqual(Object.keys(JSON.parse(loginContextEnv(cwd, r.id!)[LOGIN_CONTEXT_ENV]!)).sort(), ["reservations", "starter"], what);
  }
});

test("a run whose starter can't be recorded is refused: no session is made and nothing is sent", async () => {
  const before = await sessions();
  const warn = console.warn;
  console.warn = () => {};
  try {
    mkdirSync(startedByFile());
    for (const [what, run] of Object.entries(RUNS)) {
      const r = await run();
      assert.deepEqual([r.ok, r.error], [false, "Couldn't record who started this session, so it wasn't made. Try again."], what);
    }
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(await sessions(), before);
});

test("a new chat on the default profile belongs to whoever started it, in the default's modes, its model usable or not", async () => {
  const modeled = (model: string) => writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...half, id: "plain", label: "Plain" }, { ...half, id: "house", label: "House", model, mode: "delegate", minorModes: ["spec"] }] }));
  writeFileSync(defaultProfileFile(), JSON.stringify({ version: 1, profile: "house" }));
  try {
    for (const [model, refused] of [["scripted/scripted", false], ["scripted/gone", true]] as const) {
      modeled(model);
      for (const [peer, by] of [[undefined, "operator"], ["piny", "peer:lan:piny"]] as const) {
        const env = peer ? { meshPeer: { id: peer, label: peer, nodeId: `lan:${peer}`, dnsName: `${peer}.example` } } : undefined;
        const res = await app.request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd }) }, env);
        const made = (await res.json()) as { id: string; path: string; defaultNotApplied?: string };
        assert.equal(res.status, 201, JSON.stringify(made));
        assert.deepEqual([lines().filter((l) => l.id === made.id).map((l) => l.by), await modes(made.path), !!made.defaultNotApplied], [[by], "delegate spec", refused], `${model}, ${by}`);
      }
    }
  } finally {
    rmSync(defaultProfileFile(), { force: true });
  }
});

/** The user messages in a run's chat and who each is recorded as typed by, once its first one is there. */
async function typed(r: Made): Promise<{ sent: number; by: string[] }> {
  const sent = () => readFileSync(r.path!, "utf8").split("\n").filter((l) => l.includes('"role":"user"') && l.includes("Go.")).length;
  for (let i = 0; i < 200 && !sent(); i++) await new Promise((ok) => setTimeout(ok, 25));
  await new Promise((ok) => setTimeout(ok, 100)); // a second send would have landed by now
  return { sent: sent(), by: (await sessionSenders(r.path!, r.id!)).messages.map((m) => m.by) };
}
/** One installed extension, asking for senders or not. */
function installed(asks: boolean): void {
  writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: [{ id: "team-bar", title: "Team bar", ...(asks ? { records: ["senders"] } : {}) }] }));
  readExtensions();
}

test("a schedule's first message is recorded as this Sova's page's while an extension asks for senders; an automation's and a playbook run's are nobody's", async () => {
  for (const asks of [true, false]) {
    installed(asks);
    for (const [what, run] of Object.entries(RUNS)) {
      const r = await run();
      assert.ok(r.ok, `${what}: ${JSON.stringify(r)}`);
      assert.deepEqual(await typed(r), { sent: 1, by: asks && what === "a schedule" ? ["operator"] : [] }, `${what}, asked: ${asks}`);
    }
  }
});

test("a schedule's run refused because it would be in a new user's modes sends nothing and records no message", async () => {
  installed(true);
  const first = join(agentDir, "mode-first.json");
  writeFileSync(first, JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
  const switchMode = LocalChatHandle.prototype.switchMode;
  const before = await sessions();
  try {
    LocalChatHandle.prototype.switchMode = async () => { throw new Error("no switch"); };
    const r = await RUNS["a schedule"]!();
    assert.equal(r.ok, false);
    assert.match(r.error!, /^Created the session, but sent it nothing: /);
  } finally {
    LocalChatHandle.prototype.switchMode = switchMode;
    rmSync(first);
    installed(false);
  }
  const rows = (await (await request("/api/sessions")).json()) as { id: string; path: string }[];
  const made = rows.filter((s) => !before.includes(s.id));
  assert.equal(made.length, 1, "the empty session stays");
  assert.doesNotMatch(readFileSync(made[0]!.path, "utf8"), /Go\./);
  assert.deepEqual((await sessionSenders(made[0]!.path, made[0]!.id)).messages, []);
});
