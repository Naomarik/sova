// Run: pnpm test -- server/asked-by.test.ts
// A session Sova makes because someone asked belongs to whoever asked, once login reservations are set up (§app.claude-logins/reserved-chats,
// asked-by.ts), by the rules of POST /api/sessions: each route here is driven by a linked computer, an extension, a chat
// with its key, one whose process ended, and this Sova's page. What nobody asked for just now (a schedule) stays as it
// was; no request from outside can name an asker; with no record nothing is recorded. The whole app, chats in this process.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { scriptedModelsJson } from "./harness/pi/testing/scripted-model";
import { scratchRoot } from "./test-scratch";

const tmp = scratchRoot("sova-asked-by-");
process.on("exit", () => rmSync(tmp, { recursive: true, force: true }));
const agentDir = join(tmp, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));
writeFileSync(join(agentDir, "mode.json"), JSON.stringify({ version: 1, mode: "normal", strict: false, minorModes: [] }));
process.env.SOVA_EXTENSIONS_FILE = join(agentDir, "extensions-list.json");
writeFileSync(process.env.SOVA_EXTENSIONS_FILE, JSON.stringify({ version: 1, extensions: [] }));

// A started chat's first turn (the Setup chat's, the scheduled one's) is refused at once: no model is called.
globalThis.fetch = (async () => Response.json({ error: { message: "no model here" } }, { status: 400 })) as typeof fetch;

const { installInProcessChats } = await import("./testing/in-process-chats");
const { disposeAllChats } = await import("./chat-manager");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { statingOwnNumber } = await import("./wire-gate");
const { setExtensionKeyCheck } = await import("./auth");
const { CALLER_HEADER, callerKeys } = await import("./caller-keys");
const { setChatRouter, setChatsKnownWaitForTest } = await import("./chat-handle");
const { forgetStartedByIndexForTest, startedByFile, startedByOf } = await import("./session-senders");
const { forgetReservationsForTest, reservationsPath } = await import("../pi-config/extensions/claude-code/login-reservations.ts");
const { readBuilds } = await import("./build-loadout");
const cards = await import("./transcript-cards");
const orgs = await import("./orgs");
const { homesRoot } = await import("./chat-homes/root");
const { settled } = await import("./workspace-git");
cards.setCardsDispatch(statingOwnNumber(app));

const EXT_KEY = "test-extension-key-builder";
setExtensionKeyCheck({ idOf: (k: string) => (k === EXT_KEY ? "builder" : null), isKey: (k: string) => k === EXT_KEY } as never);

const ws = join(tmp, "ws");
const org = await orgs.createOrg({ name: "Asked", dir: ws });
const root = join(tmp, "plain");
mkdirSync(root);
const project = await orgs.addProject(org.id, { name: "Plain", root });

after(async () => {
  setExtensionKeyCheck(null);
  await disposeAllChats();
  await settled(ws);
});

// Two chats a linked computer started: one runs here, the other's process ended.
const [RUNNING, ENDED] = ["0197a000-0000-7000-8000-0000000000b1", "0197a000-0000-7000-8000-0000000000b2"];
let live = new Set([RUNNING]);
callerKeys.setLiveness((id) => live.has(id));
const [runningKey, endedKey] = [RUNNING, ENDED].map((id) => callerKeys.issue(id, `unit-${id}`)) as [string, string];
const lines = () => (existsSync(startedByFile()) ? readFileSync(startedByFile(), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as { id: string; by: string }) : []);
beforeEach(() => {
  live = new Set([RUNNING]);
  writeFileSync(reservationsPath(agentDir), JSON.stringify({ version: 1, on: false, groups: [], reserved: {} }));
  forgetReservationsForTest();
  writeFileSync(startedByFile(), [RUNNING, ENDED].map((id) => `${JSON.stringify({ id, by: "peer:lan:pinx", at: 1 })}\n`).join(""));
  forgetStartedByIndexForTest();
});

type Asker = { peer?: string; headers?: Record<string, string> };
const EXTENSION: Asker = { headers: { "x-sova-token": EXT_KEY } };
const ASKERS: Array<[string, Asker, string | null]> = [
  ["a linked computer", { peer: "piny" }, "peer:lan:piny"],
  ["a chat, by its key", { headers: { [CALLER_HEADER]: runningKey } }, "peer:lan:pinx"],
  ["a chat whose process ended", { headers: { [CALLER_HEADER]: endedKey } }, null],
  ["this Sova's page", {}, "operator"],
];
const post = async (url: string, body: unknown, who: Asker = {}) => {
  const env = who.peer ? { meshPeer: { id: who.peer, label: who.peer, nodeId: `lan:${who.peer}`, dnsName: `${who.peer}.example` } } : undefined;
  const res = await app.request(url, { method: "POST", headers: { "content-type": "application/json", ...who.headers }, body: JSON.stringify(body) }, env);
  return { status: res.status, body: (await res.json()) as any };
};
const by = (id: string) => startedByOf(id)?.by ?? null;
const coding = (who?: Asker, body: object = {}) => post(`/api/projects/${project.id}/overseer/coding`, { worktree: "later", ...body }, who);

// A project's card whose button starts a session, raised in a chat of its own.
const checkout = join(tmp, "checkout");
const CARD = join(checkout, ".sova", "cards", "go");
mkdirSync(CARD, { recursive: true });
writeFileSync(join(CARD, "card.json"), JSON.stringify({ version: 1, toolkit: 1, title: "Go", when: "To start.", draws: "buttons", answer: "at-once" }));
execFileSync("git", ["init", "-q", checkout]);
async function pressStart(who: Asker): Promise<string> {
  const chat = (await post("/api/sessions", { cwd: checkout })).body as { path: string };
  const card = await cards.raiseCard({ path: chat.path, type: "project.go", data: { title: "Start?", buttons: [{ label: "Start", does: { kind: "run", command: "session.create", params: { cwd: root } } }, { label: "No", does: { kind: "answer" } }] }, by: { kind: "agent" }, toolCallId: "c" });
  cards.setCardsTrusted((await cards.sessionCardsAt(chat.path)).trust!.owner, true);
  const had = new Set(homes());
  const r = await post("/api/session-cards/answer", { path: chat.path, card: card.id, answer: { button: 0 } }, who);
  assert.deepEqual([r.status, r.body.card?.answer?.outcome?.state], [200, "done"], JSON.stringify(r.body));
  const made = homes().filter((id) => !had.has(id));
  assert.equal(made.length, 1, "one session, the button's");
  return made[0]!;
}
/** Every chat made through POST /api/sessions or as a coding session: each has a home of its own. */
const homes = () => readdirSync(homesRoot()).filter((n) => /^[0-9a-f]{8}-/.test(n));

for (const [who, asker, starter] of ASKERS) {
  test(`asked by ${who}: a project's coding session, a baton session and a session a card's button starts are ${starter ?? "nobody's"}`, async () => {
    const made = await coding(asker);
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(by(made.body.sessionId), starter, "coding session");
    forgetStartedByIndexForTest(); // a restart: it is on disk, under the session's own id
    assert.equal(by(made.body.sessionId), starter);
    const baton = await post("/api/baton", { orgId: org.id, projectId: project.id, to: "operator", publicTitle: "Ask", goal: "Find out" }, asker);
    assert.equal(baton.status, 201, JSON.stringify(baton.body));
    assert.equal(by(baton.body.sessionId), starter, "baton session");
    assert.equal(by(await pressStart(asker)), starter, "the card's");
  });
}

test("an extension opens a project's Setup chat (no coding or baton session: those doors are closed to its key): it is the extension's, whoever opens it later", async () => {
  assert.deepEqual([(await coding(EXTENSION)).status, (await post("/api/baton", {}, EXTENSION)).status], [403, 403]);
  const setup = (body: object, who: Asker) => post(`/api/projects/${project.id}/setup`, { model: "scripted/scripted", ...body }, who);
  const first = await setup({}, EXTENSION);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(by(first.body.sessionId), "ext:builder");
  const again = await setup({}, { peer: "piny" });
  assert.deepEqual([again.status, again.body.sessionId, by(first.body.sessionId)], [200, first.body.sessionId, "ext:builder"], "opening the one that is there changes nothing");
});

test("a Setup chat started fresh carries on in the earlier one's folder as a plain chat: it is whoever pressed that", async () => {
  const repo = join(tmp, "repo");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=t@example.invalid", "-c", "user.name=T", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "master");
  git(repo, "commit", "-q", "--allow-empty", "-m", "init");
  const p = await orgs.addProject(org.id, { name: "Repo", root: repo });
  const setup = (body: object, who: Asker) => post(`/api/projects/${p.id}/setup`, { model: "scripted/scripted", ...body }, who);
  const first = await setup({}, EXTENSION);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  git(first.body.worktree.path, "commit", "-q", "--allow-empty", "-m", "a proposal");
  let next = await setup({ fresh: true }, { peer: "piny" });
  for (let i = 0; i < 100 && next.status === 409; i++) {
    await new Promise((r) => setTimeout(r, 50)); // its first turn is still ending
    next = await setup({ fresh: true }, { peer: "piny" });
  }
  assert.equal(next.status, 201, JSON.stringify(next.body));
  assert.equal(next.body.worktree.path, first.body.worktree.path, "in the earlier one's folder");
  assert.notEqual(next.body.sessionId, first.body.sessionId);
  assert.deepEqual([by(first.body.sessionId), by(next.body.sessionId)], ["ext:builder", "peer:lan:piny"]);
});

test("a coding session or a Send to Person… started from a to-do, and the chat of an owner's request, are whoever pressed it", async () => {
  const { addTodo } = await import("./overseer-todos");
  const { projectOverseerPaths } = await import("./project-overseer-store");
  const { fileRequest } = await import("./project-assistant-store");
  const todo = addTodo({ text: "Fix the footer" }, projectOverseerPaths(project.id).todos);
  const code = await post(`/api/projects/${project.id}/overseer/items/code`, { todoId: todo.id }, { peer: "piny" });
  assert.equal(code.status, 201, JSON.stringify(code.body));
  assert.equal(by(code.body.sessionId), "peer:lan:piny");
  const sent = await post(`/api/orgs/${org.id}/projects/${project.id}/items/send`, { todoId: todo.id, to: "operator", publicTitle: "The footer", question: "What should it say?" }, { peer: "piny" });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(by(sent.body.sessionId), "peer:lan:piny");
  const asked = fileRequest(org.id, { projectId: project.id, kind: "bug", title: "Broken", text: "It is broken." });
  const chat = await post(`/api/orgs/${org.id}/owner/requests/${asked.id}/chat`, {}, { headers: { [CALLER_HEADER]: runningKey } });
  assert.equal(chat.status, 200, JSON.stringify(chat.body));
  assert.equal(by(chat.body.sessionId), "peer:lan:pinx");
});

test("who asked isn't known yet (just after a restart), or can't be recorded: 500, and no coding session is made", async () => {
  const before = [readBuilds(project.id).length, homes().length];
  const warn = console.warn;
  console.warn = () => {};
  const refused = { error: "Couldn't record who started this session, so it wasn't made. Try again." };
  try {
    live.clear();
    setChatRouter({ ready: async () => {}, known: () => new Promise(() => {}), get: () => undefined, all: () => [], acquire: async () => assert.fail("not opened"), close: async () => false });
    setChatsKnownWaitForTest(20);
    assert.deepEqual(await coding({ headers: { [CALLER_HEADER]: runningKey } }), { status: 500, body: refused });
    setChatsKnownWaitForTest(null);
    installInProcessChats();
    rmSync(startedByFile());
    mkdirSync(startedByFile());
    assert.deepEqual(await coding({ peer: "piny" }), { status: 500, body: refused });
  } finally {
    console.warn = warn;
    setChatsKnownWaitForTest(null);
    installInProcessChats();
    rmSync(startedByFile(), { recursive: true, force: true });
  }
  assert.deepEqual([readBuilds(project.id).length, homes().length], before);
});

test("a scheduled session is this Sova's page's, also while someone else's request is being answered", async () => {
  const { startScheduleKeeper } = await import("./schedule-routes");
  const keeper = startScheduleKeeper(statingOwnNumber(app)) as unknown as { deps: { create(root: string, profile: object, text: string, title: string): Promise<unknown> } };
  const had = lines().length;
  const [theirs] = await Promise.all([coding({ peer: "piny" }), keeper.deps.create(root, { source: "sova", id: "merge-reviewer" }, "go", "Scheduled")]);
  const now = lines().slice(had);
  assert.deepEqual(now.map((l) => [l.id === theirs.body.sessionId, l.by]).sort(), [[false, "operator"], [true, "peer:lan:piny"]]);
});

test("a playbook's Start is only ever this Sova's page's: a linked computer, an extension or a chat is refused, so its new chat is never another's", async () => {
  for (const who of [{ peer: "piny" }, EXTENSION, { headers: { [CALLER_HEADER]: runningKey } }]) {
    const r = await post("/api/playbook-runs/pr_000000000000/start", { revision: 1 }, who);
    assert.deepEqual([r.status, r.body.yourClick], [403, true], JSON.stringify(who));
  }
});

test("nothing a request from outside sends names an asker", async () => {
  const as = { by: "peer:lan:pinx" };
  const claims = { asker: as, starter: as, startedBy: as, caller: as, asked: as, env: { asker: as }, "Symbol(sova-asker)": as, meshPeer: { nodeId: "lan:pinx" } };
  const headers = { "x-sova-asker": "peer:lan:pinx", "x-sova-starter": "peer:lan:pinx", "sova-asker": JSON.stringify(as), "Symbol-sova-asker": "peer:lan:pinx" };
  const query = `?asker=peer:lan:pinx&starter=peer:lan:pinx&startedBy=peer:lan:pinx`;
  for (const [who, starter] of [[{ headers }, "operator"], [{ headers, peer: "piny" }, "peer:lan:piny"]] as const) {
    const plain = await post(`/api/sessions${query}`, { cwd: root, ...claims }, who);
    const build = await post(`/api/projects/${project.id}/overseer/coding${query}`, { worktree: "later", ...claims }, who);
    const baton = await post(`/api/baton${query}`, { orgId: org.id, projectId: project.id, to: "operator", publicTitle: "Ask", goal: "Find out", ...claims }, who);
    assert.deepEqual([plain.status, build.status, baton.status], [201, 201, 201]);
    assert.deepEqual([by(plain.body.id), by(build.body.sessionId), by(baton.body.sessionId)], [starter, starter, starter]);
  }
});

test("with no reservations record nothing is recorded, whoever asks", async () => {
  rmSync(reservationsPath(agentDir));
  forgetReservationsForTest();
  rmSync(startedByFile());
  for (const [, asker] of ASKERS) assert.equal((await coding(asker)).status, 201);
  assert.equal(existsSync(startedByFile()), false);
  assert.equal(readdirSync(join(agentDir, "sova")).includes("session-started-by.jsonl"), false);
});
