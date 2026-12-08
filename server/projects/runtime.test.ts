// Run: pnpm exec tsx --test server/projects/runtime.test.ts. The software registry through its routes
// (§app/project-runtime): a standalone project's runtime/<p>, read from main's HEAD; the automatic conformance
// (the engine's conform stubbed: its own suite is the engine's tests); registration and drift. A throwaway PI_CODING_AGENT_DIR and repos in the OS temp dir.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";
import type { ProjectRuntimeView } from "../../shared/project-runtime";
import { linkPiConfigExtensions } from "../testing/agent-dir";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "sova-project-runtime-")));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
linkPiConfigExtensions(agentDir);

const { registerProjectRoutes } = await import("./routes");
const { closeAllOrgHosts, hostOf } = await import("../org-engine");
const { projectEngine } = await import("../project-services/routes");
const { engineOf, runtimeSid } = await import("./spaces");
after(() => closeAllOrgHosts());

// The automatic conformance: the engine's own run is its tests' (conform.ts); here it answers a pass or a failure.
let conformAnswer: { pass: boolean; failed?: { id: string; detail: string } } = { pass: true };
const conformCalls: unknown[] = [];
const engine = projectEngine();
const realRun = engine.run.bind(engine);
engine.run = (async (verb: string, body: unknown, caller: never, opts?: never) => {
  if (verb !== "conform") return realRun(verb, body, caller, opts);
  conformCalls.push(body);
  const { observeRuntime } = await import("../project-services/observe");
  const facts = await observeRuntime((body as { project: string }).project);
  const hash = facts.def.state === "present" ? facts.def.hash : "";
  return {
    v: 1,
    verb: "conform",
    ok: conformAnswer.pass,
    conform: {
      suiteVersion: facts.suite,
      defHash: hash,
      ref: "HEAD",
      pass: conformAnswer.pass,
      checks: conformAnswer.failed ? [{ id: conformAnswer.failed.id, ok: false, detail: conformAnswer.failed.detail }] : [{ id: "ready", ok: true, detail: "" }],
      leaks: [],
      memory: { instances: [{ label: "A", peakBytes: 2_000_000, steadyBytes: 1_000_000, services: [{ name: "site", peakBytes: 2_000_000, steadyBytes: 1_000_000 }] }] },
    },
  } as never;
}) as typeof engine.run;

const app = new Hono();
registerProjectRoutes(app);
const json = (method: string, body?: unknown) => ({ method, headers: { "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString();
const commit = (dir: string, files: Record<string, string>, msg: string) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(join(dir, f, ".."), { recursive: true });
    writeFileSync(join(dir, f), text);
  }
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", msg);
};

const definition = (port: number) =>
  JSON.stringify({
    version: 1,
    sources: ["index.html"],
    services: { site: { static: ".", ports: { http: { base: port, stride: 1 } }, isolation: { method: "ports", why: "Each copy serves its own files on its own port." } } },
  });

const root = join(tmp, "site");
mkdirSync(root);
git(root, "init", "-q", "-b", "main");
commit(root, { "index.html": "<p>hi</p>\n" }, "init");

const res = await app.request("/api/projects", json("POST", { root }));
assert.equal(res.status, 201);
const pid = ((await res.json()) as { project: { id: string } }).project.id;

const read = async (): Promise<ProjectRuntimeView> => {
  const r = await app.request(`/api/projects/${pid}/runtime`);
  assert.equal(r.status, 200);
  return (await r.json()) as ProjectRuntimeView;
};
/** Effects run after the step: wait until the registry stands where the test expects it. */
async function until(standing: ProjectRuntimeView["standing"], ms = 5000): Promise<ProjectRuntimeView> {
  const t0 = Date.now();
  let v = await read();
  while (v.standing !== standing && Date.now() - t0 < ms) {
    await new Promise((r) => setTimeout(r, 50));
    v = await read();
  }
  assert.equal(v.standing, standing);
  return v;
}

test("a new project is born with its registry: unregistered while main declares nothing", async () => {
  const host = hostOf(engineOf(pid)!);
  assert.ok(host.configuration(runtimeSid(pid)), "runtime/<p> exists");
  assert.equal(host.data(runtimeSid(pid))?.orgId, undefined, "no organization in it");
  // A host whose model picker lists the playbook's first model: nothing refuses a start.
  const { setOfferedRefsForTest, onboardModels } = await import("./onboard");
  setOfferedRefsForTest(async () => [onboardModels()[0]!]);
  try {
    const v = await read();
    assert.equal(v.standing, "unregistered");
    assert.equal(v.playbookState, "idle");
    assert.equal(v.can.onboard, true);
  } finally {
    setOfferedRefsForTest(null);
  }
});

test("a definition on main conforms by itself, and a pass registers it with its memory", async () => {
  // A definition only in the working tree is not main's.
  writeFileSync(join(root, "dirty.txt"), "x");
  commit(root, { ".sova/project.json": definition(18731) }, "define the site");
  const v = await until("registered");
  assert.equal(v.def?.state, "present");
  assert.deepEqual(v.services.map((s) => [s.name, s.kind, s.scope, s.isolation?.method, s.ports]), [["site", "static", "checkout", "ports", [{ name: "http", port: 18731 }]]]);
  assert.equal(conformCalls.length, 1, "one conformance on main");
  assert.deepEqual(conformCalls[0], { project: root });
  assert.equal(v.registered?.hash, v.def!.hash);
  assert.equal(v.proof?.pass, true);
  assert.deepEqual(v.services[0]!.memory, { peakBytes: 2_000_000, steadyBytes: 1_000_000 });
  const lines = v.feed.map((f) => f.line);
  assert.ok(lines.includes("Conformance is running on main."), JSON.stringify(lines));
  assert.ok(lines[0]!.startsWith("The project's software is registered: 1 service, proven at "), "newest first");
});

test("a source changing on main is drift: stale, naming the path", async () => {
  commit(root, { "index.html": "<p>changed</p>\n" }, "change a source");
  const v = await read();
  assert.equal(v.standing, "stale");
  assert.deepEqual(v.drift, ["index.html"]);
  assert.equal(v.feed[0]!.line, "The project's stack changed since its software was registered (index.html). Run the Project verbs playbook to bring it up to date.");
  assert.equal(conformCalls.length, 1, "drift conforms nothing by itself");
});

test("a new definition conforms afresh; a failure is failed, and the next definition conforms again", async () => {
  conformAnswer = { pass: false, failed: { id: "ready", detail: "site never listened" } };
  commit(root, { ".sova/project.json": definition(18741) }, "move the port");
  const f = await until("failed");
  assert.equal(f.feed[0]!.line, "Conformance failed on main at ready: site never listened.");
  assert.equal(conformCalls.length, 2);
  conformAnswer = { pass: true };
  commit(root, { ".sova/project.json": definition(18751) }, "move the port again");
  const r = await until("registered");
  assert.equal(r.registered?.hash, r.def!.hash);
  assert.equal(conformCalls.length, 3);
});

test("an invalid definition on main is failed with the parser's error", async () => {
  commit(root, { ".sova/project.json": "{\"version\": 1, \"services\": {\"site\": {}}}" }, "break it");
  const v = await read();
  assert.equal(v.standing, "failed");
  assert.equal(v.def?.state, "invalid");
  assert.ok(v.feed[0]!.line.startsWith("The definition on main is invalid: "), v.feed[0]!.line);
});

test("no model on this host: the line says the press's own sentence before any press", async () => {
  const { setOfferedRefsForTest, noOnboardModel } = await import("./onboard");
  setOfferedRefsForTest(async () => []);
  try {
    const v = await read();
    assert.equal(v.can.onboard, false);
    assert.equal(v.can.onboardWhy, noOnboardModel());
    const r = await app.request(`/api/projects/${pid}/verbs/onboard`, json("POST", {}));
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { error: string }).error, v.can.onboardWhy, "the press says the same");
  } finally {
    setOfferedRefsForTest(null);
  }
});

test("the setup line's reason is read once per few seconds, the same answer a fresh read gives", async () => {
  const { setOfferedRefsForTest, onboardRefusal, onboardRefusalCached, ONBOARD_REFUSAL_TTL_MS } = await import("./onboard");
  let lists = 0;
  setOfferedRefsForTest(async () => (lists++, []));
  try {
    const first = await read();
    const second = await read();
    assert.equal(lists, 1, "the second poll lists no models");
    assert.deepEqual([first.can.onboardWhy, second.can.onboardWhy], [await onboardRefusal(pid), await onboardRefusal(pid)]);
    lists = 0;
    await onboardRefusalCached(pid, Date.now() + ONBOARD_REFUSAL_TTL_MS);
    assert.equal(lists, 1, "past its time it is read again");
  } finally {
    setOfferedRefsForTest(null);
  }
});

test("the registry's read writes nothing: a Project verbs chat no longer open stays in its record for a press to close", async () => {
  const file = (await import("./verbs-chat")).verbsRecordFileForTest();
  const before = `${JSON.stringify({ [pid]: { current: { sessionId: "gone", path: join(tmp, "gone.jsonl"), startedAt: "2026-01-01T00:00:00.000Z", run: "gone" }, history: [] } }, null, 2)}\n`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, before);
  const { setOfferedRefsForTest, onboardModels } = await import("./onboard");
  setOfferedRefsForTest(async () => [onboardModels()[0]!]);
  try {
    const v = await read();
    assert.equal(v.can.onboard, true, "a chat no longer open isn't the one a press opens: a new start may go ahead");
    assert.equal(readFileSync(file, "utf8"), before, "the record is as it was");
  } finally {
    setOfferedRefsForTest(null);
    rmSync(file, { force: true });
  }
});

test("Set Up with a Chat is refused for an archived project, and the line says why before any press", async () => {
  const a = await app.request(`/api/projects/${pid}/archive`, json("POST", {}));
  assert.equal(a.status, 200);
  const v = await read();
  assert.equal(v.can.onboard, false);
  const r = await app.request(`/api/projects/${pid}/verbs/onboard`, json("POST", { why: "first time" }));
  assert.equal(r.status, 409);
  const said = ((await r.json()) as { error: string }).error;
  assert.match(said, /is archived\. Unarchive it first\.$/);
  assert.equal(v.can.onboardWhy, said, "the line says the press's own sentence");
  assert.equal((await read()).playbookState, "idle", "nothing started");
  await app.request(`/api/projects/${pid}/unarchive`, json("POST", {}));
});

test("the registry lists the definition's data resources, a production-derived one as sensitive", async () => {
  const dataDef = JSON.stringify({
    version: 1,
    sources: ["index.html"],
    data: { db: { kind: "dir", from: "index.html", sensitive: true }, cache: { kind: "dir", from: "index.html" } },
    services: { site: { static: ".", ports: { http: { base: 18761, stride: 1 } } } },
  });
  commit(root, { ".sova/project.json": dataDef }, "declare data");
  const v = await read();
  assert.equal(v.def?.state, "present", JSON.stringify(v.def));
  assert.deepEqual(v.data, [{ name: "db", kind: "dir", sensitive: true }, { name: "cache", kind: "dir", sensitive: false }]);
});

test("sova_project's Software block says what a proposed run's branch holds, by what its playbook proposes", async () => {
  const { softwareLines } = await import("./runtime");
  const view = (proposes: "definition" | "deploy", label: string, branch: string) =>
    ({
      standing: "registered", playbookState: "proposed", def: null, services: [], orphans: [], drift: null, proof: null,
      playbook: { sessionId: "s1", playbookId: "p", label, proposes, startedBy: "operator", startedAt: "", branch },
    }) as unknown as ProjectRuntimeView;
  const run = (v: ProjectRuntimeView) => softwareLines(v).find((l) => l.includes("playbook:"));
  assert.match(run(view("deploy", "Project deploy", "sova/d"))!, /^Project deploy playbook: proposes a deploy recipe on sova\/d \(/);
  assert.match(run(view("definition", "Project verbs", "sova/v"))!, /^Project verbs playbook: proposes a definition on sova\/v \(/);
});

test("an onboard build still open (working, waiting on questions, proposing, or ended with no change but not archived) is found even when the runtime lost it", async () => {
  const { openOnboardRun } = await import("./runtime");
  const b = (data: Record<string, unknown>, configuration: string[] = ["build", "tree-open", "no-commits"], running = true) => ({ id: `build/p/${String(data.sessionId)}`, statechart: "build", configuration, running, data: { kind: "onboard", projectId: "p", ...data } });
  const none = () => false;
  // The D13 shape: the first turn's end heard without its questions ended the runtime's run; the build still waits on 11.
  assert.deepEqual(openOnboardRun([b({ sessionId: "s1", title: "Release playbook maker: acme", turn: "idle", questions: 11 })], "p", none), { sessionId: "s1", title: "Release playbook maker: acme" });
  // Ended with no change while its chat is still open: found, flagged ended. It refuses nothing: it is the project's
  // standing Project verbs chat, which a press opens and an overseer's start messages (verbs-chat.ts).
  assert.deepEqual(openOnboardRun([b({ sessionId: "s1", title: "Maker", turn: "idle", questions: 0 })], "p", none), { sessionId: "s1", title: "Maker", ended: true });
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "working" })], "p", none)?.sessionId, "s1");
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "idle" }, ["build", "tree-open", "unmerged"])], "p", none)?.sessionId, "s1", "a proposal waits for its review");
  // Ended runs, other kinds, other projects and archived chats never hold a new start.
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "idle" }, ["build", "tree-open", "merged"])], "p", none), null);
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "working" }, ["build", "tree-removed", "unmerged"])], "p", none), null);
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "working", kind: "coding" })], "p", none), null);
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "working", projectId: "q" })], "p", none), null);
  assert.equal(openOnboardRun([b({ sessionId: "s1", turn: "working" }, undefined, false)], "p", none), null);
  assert.equal(openOnboardRun([b({ sessionId: "s1", questions: 3 })], "p", (id) => id === "s1"), null, "an archived chat holds nothing");
});

test("the 5-minute tick reads a project only when its main moved or its proof changed (idle CPU a8): otherwise stats, no Git", async () => {
  const { runtimeTickPass, settleRuntimeForTest } = await import("./runtime");
  // A pass, then the reads it started: an observe still in flight holds the stamp it was taken at (a move during it is
  // read on the next pass).
  const pass = async (): Promise<number> => {
    const n = await runtimeTickPass();
    await settleRuntimeForTest();
    return n;
  };
  const { conformStampsFile } = await import("../project-services/conform");
  await read(); // the page's read observes main: what it rested on is the tick's too
  assert.equal(await pass(), 0, "nothing moved since the last read: no project read");
  assert.equal(await pass(), 0);
  commit(root, { "tick.txt": "t\n" }, "main moves");
  assert.equal(await pass(), 1, "main moved: that project read again");
  assert.equal(await pass(), 0);
  git(root, "checkout", "-q", "-b", "tick-side");
  assert.equal(await pass(), 1, "a branch switch on the main checkout: read again");
  git(root, "checkout", "-q", "main");
  await pass();
  const file = conformStampsFile();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${readStampsText(file)}`);
  assert.equal(await pass(), 1, "a new conformance stamp (its proof): read again");
  assert.equal(await pass(), 0);
});

function readStampsText(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return `{"version":1,"stamps":{}}\n`;
  }
}
