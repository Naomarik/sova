// Logins reserved for groups of computers on the server (§app.claude-logins/reserved, /reserved-chats,
// /move-to-linked), with no extension installed or running: the record's routes, chats bound to their starter's
// group at creation (a linked computer, this Sova's page, an extension), what every other chat may use, the texts,
// the record that can't be read (mid-run and cold start), and moving a login in. The provider's side (a child's
// first login, failover, the turn's refusal) is in pi-config/extensions/claude-code/provider/login-failover.test.ts.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { scriptedModelsJson } from "./harness/pi/testing/scripted-model";

const agentDir = mkdtempSync(join(tmpdir(), "sova-reservations-"));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));
// No extension at all: nothing asks for senders.
const extFile = join(agentDir, "extensions-list.json");
process.env.SOVA_EXTENSIONS_FILE = extFile;
writeFileSync(extFile, JSON.stringify({ version: 1, extensions: [] }));

await import("./testing/in-process-chats");
const { disposeAllChats } = await import("./chat-manager");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { setExtensionKeyCheck } = await import("./auth");
const { listedExtensions, recordsAsked } = await import("./extensions");
const { forgetStartedByIndexForTest, startedByBytesReadForTest, startedByFile, startedByOf } = await import("./session-senders");
const { loginContextEnv } = await import("./claude-login-context");
const { ClaudeLogins, loginContextFromEnv, loginDir, readLeaving, updateAccounts, writeAccounts } = await import("../pi-config/extensions/claude-code/accounts.ts");
const { forgetReservationsForTest, parseReservations, readReservations, reservationsPath, UNREADABLE_TEXT, DEFAULT_TEXTS } = await import("../pi-config/extensions/claude-code/login-reservations.ts");
const { loginOptions, reservedLoginRefusal } = await import("./claude-login-known");
const { classifyRequest } = await import("./mesh/access");
const { chatClaudeLogin } = await import("./claude-login-state");
const { arrive, callOff, giveBack, release } = await import("./claude-handover");
const { dropLoginReservation, RESERVATIONS_ROUTE: R } = await import("./login-reservations");

// One extension, `builder`, by its key (it is installed nowhere: only its key is known, as a key sync would).
const EXT_KEY = "test-extension-key-builder";
setExtensionKeyCheck({ idOf: (k: string) => (k === EXT_KEY ? "builder" : null), isKey: (k: string) => k === EXT_KEY } as never);

after(async () => {
  setExtensionKeyCheck(null);
  await disposeAllChats();
});

const A = "l-0000000a"; // reserved for computer X's group
const B = "l-0000000b"; // reserved for the service group (an extension)
const C = "l-0000000c"; // nobody's
writeAccounts(agentDir, {
  version: 1,
  logins: [
    { id: C, addedAt: 1, enabled: true, device: "local", identity: { accountUuid: "acct-c", email: "c@example.com" } },
    { id: A, addedAt: 2, enabled: true, device: "local", identity: { accountUuid: "acct-a", email: "a@example.com" } },
    { id: B, addedAt: 3, enabled: true, device: "local", identity: { accountUuid: "acct-b", email: "b@example.com" } },
  ],
  devices: { local: { order: [C, A, B, "default"] } },
});
for (const id of [A, B, C]) {
  mkdirSync(loginDir(agentDir, id), { recursive: true });
  writeFileSync(join(loginDir(agentDir, id), ".credentials.json"), "{}");
}
const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: join(agentDir, "no-default") } });
const record = reservationsPath(agentDir);

const call = async (method: string, url: string, body?: unknown, opts: { peer?: string; key?: string } = {}) => {
  const res = await app.request(
    url,
    { method, headers: { "content-type": "application/json", ...(opts.key ? { "x-sova-token": opts.key } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) },
    opts.peer ? { meshPeer: { id: opts.peer, label: opts.peer, nodeId: `lan:${opts.peer}`, dnsName: `${opts.peer}.example` } } : undefined,
  );
  return { status: res.status, body: (await res.json()) as any };
};
/** A chat started through POST /api/sessions: by a linked computer (its pin), an extension's key, or this host's own page. */
async function start(by: { peer?: string; key?: string } = {}): Promise<string> {
  const r = await call("POST", "/api/sessions", { cwd }, by);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}
/** The context a chat's process is handed at its start, as the provider reads it. */
const handed = (chatId: string, parentOf?: (id: string) => string | undefined) => loginContextFromEnv(loginContextEnv(cwd, chatId, parentOf));
const starterOnly = (chatId: string) => handed(chatId)?.starter;

test("off: no record, nothing opened or written; a chat started then keeps today's order", async () => {
  assert.equal(existsSync(record), false);
  const view = await call("GET", R);
  assert.equal(view.status, 200);
  assert.deepEqual(view.body, { v: 1, on: false, texts: {}, groups: [], reserved: {} });
  const before = await start({ peer: "pinx" });
  assert.equal(existsSync(startedByFile()), false, "no who-started line while off and nothing asks for senders");
  assert.equal(handed(before), undefined, "no context: this computer's order, as today");
  assert.equal(existsSync(record), false, "a read writes nothing");
  const accounts = await call("GET", "/api/claude/accounts");
  assert.equal("handOver" in accounts.body, false, "no capability flag: the contract number says it");
  assert.equal(accounts.body.logins.some((l: any) => "reservedFor" in l), false);
});

test("login reserved for computer X, no extension installed: X's chat runs on it from its first answer, Y's never, and can't pick it", async () => {
  assert.equal((await call("PUT", R, { on: true })).body.on, true);
  assert.equal((await call("PUT", `${R}/groups/gx`, { label: "Computer X", callers: ["peer:lan:pinx"] })).status, 200);
  assert.equal((await call("PUT", `${R}/groups/gy`, { label: "Computer Y", callers: ["peer:lan:piny"] })).status, 200);
  const reserved = await call("PUT", `/api/claude/accounts/${A}/reservation`, { group: "gx" });
  assert.equal(reserved.status, 200, JSON.stringify(reserved.body));
  assert.deepEqual(reserved.body, { v: 1, on: true, texts: {}, groups: [{ id: "gx", label: "Computer X", callers: ["peer:lan:pinx"] }, { id: "gy", label: "Computer Y", callers: ["peer:lan:piny"] }], reserved: { claude: { [A]: "gx" } } });
  assert.equal(statSync(record).mode & 0o777, 0o600);
  const rows = (await call("GET", "/api/claude/accounts")).body.logins;
  assert.deepEqual(rows.find((l: any) => l.id === A).reservedFor, { group: "gx", label: "Computer X" });
  assert.equal(recordsAsked("senders"), false, "no extension asks for senders");

  const x = await start({ peer: "pinx" });
  assert.equal(startedByOf(x)?.by, "peer:lan:pinx", "recorded by Sova itself at creation, in its one who-started record");
  assert.equal(statSync(startedByFile()).mode & 0o777, 0o600);
  const ctxX = handed(x);
  assert.equal(ctxX?.starter, "peer:lan:pinx");
  assert.equal((await logins.acquire(undefined, ctxX)).id, A, "the first model call's login is X's, though C comes first");
  assert.equal(logins.reservationRefusal(ctxX), undefined);

  const y = await start({ peer: "piny" });
  const ctxY = handed(y);
  assert.equal(logins.reservationRefusal(ctxY), DEFAULT_TEXTS.noLogin, "Y has none reserved: the chat doesn't run");
  await assert.rejects(logins.acquire(undefined, ctxY), /no login reserved for it/, "and nothing hands it X's, or default");
  assert.equal((logins.pickable(A, ctxY) as { refused: string }).refused, "That Claude login is reserved for Computer X.");
  assert.equal((logins.pickable(C, ctxX) as { refused: string }).refused, "This session runs only on logins reserved for Computer X.");

  const z = await start({ peer: "pinz" });
  assert.equal(logins.reservationRefusal(handed(z)), DEFAULT_TEXTS.noLogin, "a linked computer in no group gets no login");
  const mine = await start();
  assert.equal(starterOnly(mine), "operator");
  assert.equal(logins.reservationRefusal(handed(mine)), undefined);
  assert.equal(logins.select(undefined, handed(mine)).id, C, "this Sova's page, listed in no group: the device order without X's");
  assert.equal(logins.walk(undefined, handed(mine)).includes(A), false);

  // The composer's list marks every login the chat can't move to, with the row's words.
  assert.deepEqual(chatClaudeLogin([], logins, { context: ctxX })?.reserved, { [C]: "Only logins reserved for Computer X", [B]: "Only logins reserved for Computer X", default: "Only logins reserved for Computer X" });
  assert.deepEqual(chatClaudeLogin([], logins, { context: handed(mine) })?.reserved, { [A]: "Reserved for Computer X" }, "everyone else: X's alone");
  assert.equal(chatClaudeLogin([], logins, { context: ctxX, poolLogins: () => ["l-0000p00l"] })?.reserved?.["l-0000p00l"], "Only logins reserved for Computer X", "a pool login not in this device's order too");
  const noLogin = chatClaudeLogin([], logins, { context: ctxY });
  assert.deepEqual([noLogin?.id, noLogin?.name], ["none", "No login reserved for this session"], "never shown as default");
  // A worker (and its worker) follows the chat at the top of its chain; a restart works it out again.
  const parents: Record<string, string> = { w1: x, w2: "w1" };
  assert.equal(handed("w2", (id) => parents[id])?.starter, "peer:lan:pinx");
  assert.equal((await logins.acquire(undefined, handed("w2", (id) => parents[id]))).id, A, "a helper runs on X's login too");
  assert.deepEqual(handed(x), ctxX, "the same at every start");
});

test("the same with an extension installed but stopped: switched off, or on with its backend not running", async () => {
  const dist = join(agentDir, "ext-dist");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "index.html"), "<!doctype html>");
  // Its backend's address answers nothing; it asks Sova to record senders, as an extension that groups computers would.
  const entry = { id: "grouper", title: "Grouper", dist, api: "http://127.0.0.1:1", records: ["senders"] };
  try {
    for (const [how, listed] of [["switched off", { ...entry, off: true }], ["on, its backend not running", entry]] as const) {
      writeFileSync(extFile, JSON.stringify({ version: 1, extensions: [listed] }));
      assert.equal(listedExtensions()?.length, 1, `${how}: installed`);
      const ctxX = handed(await start({ peer: "pinx" }));
      const ctxY = handed(await start({ peer: "piny" }));
      assert.equal((await logins.acquire(undefined, ctxX)).id, A, `${how}: X's chat runs on X's login`);
      assert.equal(logins.reservationRefusal(ctxY), DEFAULT_TEXTS.noLogin, `${how}: Y's never`);
      await assert.rejects(logins.acquire(undefined, ctxY), /no login reserved for it/);
      assert.equal("refused" in logins.pickable(A, ctxY), true, `${how}: and Y can't pick it`);
      assert.equal(logins.walk(undefined, handed(await start())).includes(A), false, `${how}: nor the page's chats`);
    }
  } finally {
    writeFileSync(extFile, JSON.stringify({ version: 1, extensions: [] }));
    listedExtensions();
  }
  assert.equal(recordsAsked("senders"), false);
});

test("nobody but X falls back to X's login, even with every other one out", async () => {
  const ctxY = handed(await start({ peer: "piny" }));
  const ctxOp = handed(await start());
  writeFileSync(join(agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [C]: { kind: "limit", at: Date.now(), until: Date.now() + 3_600_000 } } }));
  try {
    for (const ctx of [undefined, ctxOp, ctxY]) {
      if (ctx === ctxY) assert.throws(() => logins.select(undefined, ctx));
      else assert.notEqual(logins.select(undefined, ctx).id, A);
      if (ctx !== ctxY) assert.notEqual((await logins.acquire(undefined, ctx)).id, A);
      assert.equal(logins.failover({ id: C, label: "c", env: {}, accountUuid: "acct-c" }, { kind: "limit" }, ctx)?.id === A, false);
      assert.equal("refused" in logins.pickable(A, ctx), true, "nor can pick it");
    }
  } finally {
    rmSync(join(agentDir, "claude-accounts-state.json"), { force: true });
  }
});

test("any starter kind binds: this Sova's page in a group, and an extension listed in a group binds all its chats", async () => {
  assert.equal((await call("PUT", `${R}/groups/svc`, { label: "Build service", callers: ["ext:builder"] })).status, 200);
  assert.equal((await call("PUT", `/api/claude/accounts/${B}/reservation`, { group: "svc" })).status, 200);
  const runs = [await start({ key: EXT_KEY }), await start({ key: EXT_KEY })];
  for (const run of runs) {
    assert.equal(startedByOf(run)?.by, "ext:builder");
    assert.equal((await logins.acquire(undefined, handed(run))).id, B, "both runs on the service group's login");
  }
  assert.equal(logins.walk(undefined, handed(await start())).includes(B), false, "the page's chats never use it");
  // The page itself listed in a group.
  assert.equal((await call("PUT", `${R}/groups/ops`, { label: "Operators", callers: ["operator"] })).status, 200);
  const op = handed(await start());
  assert.equal(logins.reservationRefusal(op), DEFAULT_TEXTS.noLogin, "bound to a group with no login: refused, never C or default");
  assert.equal((await call("DELETE", `${R}/groups/ops`)).status, 200);
  assert.equal(logins.select(undefined, op).id, C, "group gone: the page's order again");
});

test("texts: supplied with the switch, kept in the record, used with no extension; Sova's own otherwise", async () => {
  const texts = { noLogin: "Ask the admin for a login.", limited: "Busy until {time}; back at {time}.", signIn: "Sign {name} in again.", off: "Turned off." };
  const r = await call("PUT", R, { on: true, texts });
  assert.deepEqual(r.body.texts, texts);
  const ctxY = handed(await start({ peer: "piny" }));
  assert.equal(logins.reservationRefusal(ctxY), "Ask the admin for a login.");
  assert.equal(handed(await start({ peer: "piny" }))?.reservations?.texts.noLogin, "Ask the admin for a login.", "carried to the chat process");
  // Limited: the record's text with the reset time.
  const ctxX = handed(await start({ peer: "pinx" }));
  // At noon, whatever the time now: a reset after midnight carries its weekday.
  const noon = new Date(2026, 0, 7, 12).getTime();
  const atNoon = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: join(agentDir, "no-default") }, now: () => noon });
  writeFileSync(join(agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [A]: { kind: "limit", at: noon, until: noon + 3_600_000 } } }));
  try {
    assert.equal(atNoon.reservationRefusal(ctxX), "Busy until 13:00; back at 13:00.");
    await call("PUT", R, { on: true, texts: {} });
    assert.equal(atNoon.reservationRefusal(ctxX), "The logins reserved for this session are limited until 13:00. Send again after 13:00.");
  } finally {
    rmSync(join(agentDir, "claude-accounts-state.json"), { force: true });
  }
  assert.equal((await call("PUT", R, { on: true, texts: { noLogin: "x".repeat(201) } })).status, 400);
  assert.equal((await call("PUT", R, { on: true, texts: { noLogin: "<b>hi</b>" } })).status, 400);
  assert.equal((await call("PUT", R, { on: true, texts: { other: "x" } })).status, 400);
});

test("guards: a reserved login is no project's or organization's; routes check what they take; off drops every binding and keeps the record", async () => {
  assert.equal(reservedLoginRefusal(A), "That Claude login is reserved for Computer X.");
  assert.equal(reservedLoginRefusal(C), undefined);
  assert.deepEqual(loginOptions().map((o) => o.id), ["default", C]);
  assert.equal((await call("PUT", `${R}/groups/bad id`, { label: "B", callers: [] })).status, 400);
  assert.equal((await call("PUT", `${R}/groups/z`, { label: "Z", callers: Array.from({ length: 9 }, (_, i) => `peer:lan:p${i}`) })).status, 400);
  assert.equal((await call("PUT", `${R}/groups/z`, { label: "Z", callers: ["someone"] })).status, 400, "only the senders forms");
  // A caller is in one group at most: a write that would list it in a second is refused, and nothing is written.
  const before = readFileSync(join(agentDir, "login-reservations.json"), "utf8");
  const twice = await call("PUT", `${R}/groups/z`, { label: "Z", callers: ["peer:lan:pinz", "peer:lan:piny"] });
  assert.deepEqual([twice.status, twice.body.error], [400, 'peer:lan:piny is already in group "Computer Y" (gy); a caller can be in one group only. Nothing was changed.']);
  const whole = await call("PUT", R, { on: true, groups: [{ id: "g1", label: "One", callers: ["operator"] }, { id: "g2", label: "Two", callers: ["ext:builder", "operator"] }] });
  assert.deepEqual([whole.status, whole.body.error], [400, 'operator is already in group "One" (g1); a caller can be in one group only. Nothing was changed.']);
  assert.equal(readFileSync(join(agentDir, "login-reservations.json"), "utf8"), before, "nothing written");
  assert.equal((await call("PUT", `${R}/groups/gy`, { label: "Computer Y", callers: ["peer:lan:piny", "peer:lan:piny2"] })).status, 200, "a group may relist its own callers");
  assert.equal(parseReservations({ version: 1, on: true, groups: [{ id: "a", label: "A", callers: ["operator"] }, { id: "b", label: "B", callers: ["operator"] }] }), null, "a record listing a caller twice is not a good record");
  assert.equal((await call("PUT", `/api/claude/accounts/${A}/reservation`, { group: "nobody" })).status, 400);
  assert.equal((await call("PUT", "/api/claude/accounts/default/reservation", { group: "gx" })).status, 404, "this host's own login is never reserved");
  assert.equal((await call("DELETE", `${R}/groups/nobody`)).status, 404);
  // A peer reads with sessions and writes only with admin, as every /api/claude route.
  assert.deepEqual(
    [classifyRequest("GET", R).need, classifyRequest("PUT", R).need, classifyRequest("PUT", `${R}/groups/g`).need, classifyRequest("PUT", `/api/claude/accounts/${A}/reservation`).need],
    ["sessions", "admin", "admin", "admin"],
  );
  assert.equal((await call("PUT", `${R}/groups/gx`, { label: "Computer X", callers: ["peer:lan:pinx", "peer:lan:pinx2"] })).status, 200);
  const x2 = await start({ peer: "pinx2" });
  assert.equal((await logins.acquire(undefined, handed(x2))).id, A, "a group's second computer");
  const off = await call("PUT", R, { on: false });
  assert.deepEqual([off.body.on, off.body.reserved.claude[A], off.body.groups.length > 0], [false, "gx", true], "kept for switching back on");
  assert.equal(handed(x2), undefined, "off: no chat is bound");
  assert.equal(logins.select().id, C);
  assert.equal(logins.walk().includes(A), true, "and nothing is left out: today's order");
  assert.equal(reservedLoginRefusal(A), undefined);
  assert.equal((await call("PUT", R, { on: true })).body.on, true);
});

test("can't be read, mid-run: the last good copy stands in the server and in a chat process started after", async () => {
  // This Sova's page in a group with C reserved for it, beside the extension's group (B).
  assert.equal((await call("PUT", `${R}/groups/ops`, { label: "Operators", callers: ["operator"] })).status, 200);
  assert.equal((await call("PUT", `/api/claude/accounts/${C}/reservation`, { group: "ops" })).status, 200);
  const x = await start({ peer: "pinx" });
  const y = await start({ peer: "piny" });
  const ext = await start({ key: EXT_KEY });
  const op = await start();
  writeFileSync(record, "{ not json");
  assert.equal(readReservations(agentDir).kind, "ok", "the server keeps its last good copy");
  const ctxX = handed(x);
  const ctxY = handed(y);
  const [ctxExt, ctxOp] = [handed(ext), handed(op)];
  assert.equal(ctxX?.reservations?.reserved.claude?.[A], "gx", "the chat process is seeded with it");
  // A fresh chat process: nothing read yet, the file bad; the seed decides.
  forgetReservationsForTest();
  assert.equal((await logins.acquire(undefined, ctxX)).id, A, "X keeps its login");
  assert.equal(logins.reservationRefusal(ctxY), DEFAULT_TEXTS.noLogin, "Y is still refused");
  assert.equal(logins.walk(undefined, { starter: "operator", reservations: ctxX!.reservations! }).includes(A), false, "the page's chats still never use X's");
  assert.deepEqual([ctxExt?.reservations?.reserved.claude?.[B], ctxOp?.reservations?.reserved.claude?.[C]], ["svc", "ops"], "both seeded");
  assert.equal((await logins.acquire(undefined, ctxExt)).id, B, "the extension's chat keeps its group's login");
  assert.equal((await logins.acquire(undefined, ctxOp)).id, C, "the page's chat keeps its group's login");
  assert.deepEqual([logins.walk(undefined, ctxExt), logins.walk(undefined, ctxOp)], [[B], [C]], "and nothing else");
  // The server, restarted with the file bad, has no copy: closed (below).
});

test("can't be read, cold start: every chat's turn is refused, whoever started it; nothing is written or lent", async () => {
  const peerChat = await start({ peer: "pinx" });
  const extChat = await start({ key: EXT_KEY });
  writeFileSync(record, "{ not json");
  forgetReservationsForTest();
  assert.equal(readReservations(agentDir).kind, "closed");
  const opChat = await start();
  assert.equal(startedByOf(opChat)?.by, "operator", "starters are still recorded while closed");
  for (const [who, ctx] of [["peer", handed(peerChat)], ["ext", handed(extChat)], ["operator", handed(opChat)], ["none", undefined]] as const) {
    assert.equal(ctx?.reservations, undefined, `${who}: no good copy to carry`);
    assert.equal(logins.reservationRefusal(ctx), UNREADABLE_TEXT, `${who}: refused`);
  }
  assert.throws(() => logins.select(undefined, handed(peerChat)), /can't be read/);
  assert.equal(logins.select().id, "default", "background work runs only on this host's own login");
  assert.equal(logins.walk().every((id) => id === "default"), true);
  assert.equal((await call("GET", R)).status, 409);
  assert.equal((await call("PUT", R, { on: false })).status, 409, "a write never builds on nothing");
  assert.equal((await call("GET", "/api/claude/accounts")).body.reservationsUnreadable, true, "Settings → Accounts warns");
  assert.deepEqual([reservedLoginRefusal(A), reservedLoginRefusal(C)], [UNREADABLE_TEXT, UNREADABLE_TEXT], "no project or organization is given a login that might be reserved");
  assert.deepEqual([reservedLoginRefusal("default"), reservedLoginRefusal("none")], [undefined, undefined], "this host's own login is never reserved");
  // Fixed: back to the rules.
  writeFileSync(record, JSON.stringify({ version: 1, on: true, texts: {}, groups: [{ id: "gx", label: "Computer X", callers: ["peer:lan:pinx", "peer:lan:pinx2"] }, { id: "gy", label: "Computer Y", callers: ["peer:lan:piny"] }, { id: "svc", label: "Build service", callers: ["ext:builder"] }], reserved: { claude: { [A]: "gx", [B]: "svc" } } }));
  assert.equal((await logins.acquire(undefined, handed(peerChat))).id, A);
  assert.equal((await logins.acquire(undefined, handed(extChat))).id, B);
});

test("moving a login in: only while on, only for a listed group's linked computer; refusals store and log nothing; no credential in any answer or log", async () => {
  const L = "l-0000000d";
  const SECRET = "fake-access-token-move";
  const files = { credentials: JSON.stringify({ claudeAiOauth: { accessToken: SECRET, refreshToken: "fake-refresh-move" } }), claudeJson: { oauthAccount: { emailAddress: "d@example.com" } } };
  const said: string[] = [];
  const keep = { log: console.log, warn: console.warn, error: console.error };
  for (const k of ["log", "warn", "error"] as const) console[k] = (...a: unknown[]) => void said.push(a.map(String).join(" "));
  const login = { id: L, identity: { accountUuid: "acct-d", email: "d@example.com" }, addedAt: 5 };
  const snapshot = () => [existsSync(loginDir(agentDir, L)), JSON.stringify(readReservations(agentDir)), readdirSync(agentDir).sort().join(",")];
  try {
    const answers: unknown[] = [];
    const before = snapshot();
    const refusals: Array<[unknown, string, string]> = [
      [{ login, group: "gx", files }, "peer:lan:piny", "not-in-group"],
      [{ login, group: "nobody", files }, "peer:lan:pinx", "not-in-group"],
      [{ login, files }, "peer:lan:pinx", "not-in-group"],
    ];
    for (const [body, caller, code] of refusals) {
      const r = await arrive(caller, body);
      answers.push(r);
      assert.equal((r as { code: string }).code, code);
    }
    await call("PUT", R, { on: false });
    const offBefore = snapshot();
    const off = await arrive("peer:lan:pinx", { login, group: "gx", files });
    assert.equal((off as { code: string }).code, "reservations-off");
    assert.deepEqual(snapshot(), offBefore, "off: nothing stored");
    await call("PUT", R, { on: true });
    assert.deepEqual(snapshot()[0], before[0], "refused: no login stored");
    assert.equal(said.length, 0, "and nothing logged");

    const ok = await arrive("peer:lan:pinx", { login, group: "gx", files });
    answers.push(ok);
    assert.deepEqual(ok, { ok: true });
    assert.equal(readReservations(agentDir).kind === "ok" && (readReservations(agentDir) as any).record.reserved.claude[L], "gx", "reserved from the moment it arrived");
    assert.equal(logins.walk().includes(L), false, "in no shared order");
    assert.ok(logins.walk(undefined, { starter: "peer:lan:pinx" }).includes(L), "X's chats use it");

    const notYours = await giveBack("peer:lan:piny", { id: L, attempt: "t" }, 10);
    answers.push(notYours);
    assert.equal((notYours as { code: string }).code, "not-handed");
    const back = await takeBack("peer:lan:pinx", L);
    assert.equal((back as { files: { credentials: string } }).files.credentials, files.credentials, "only its group's computer gets it back");
    answers.push(release("peer:lan:piny", { id: L }));
    const gone = release("peer:lan:pinx", { id: L });
    answers.push(gone);
    assert.deepEqual(gone, { ok: true });
    assert.equal(existsSync(loginDir(agentDir, L)), false, "its copy here is deleted");
    assert.equal((readReservations(agentDir) as any).record.reserved.claude[L], undefined, "and its reservation");
    assert.equal(new ClaudeLogins({ agentDir }).accounts().logins.some((l) => l.id === L), false);
    for (const a of answers) assert.ok(!JSON.stringify(a).includes(SECRET), `no credential in ${JSON.stringify(a).slice(0, 80)}`);
  } finally {
    Object.assign(console, keep);
  }
  assert.ok(!said.join("\n").includes(SECRET) && !said.join("\n").includes("fake-refresh-move"), "nor in any log line");
});

/** The asks a linked computer makes to take `id` back, until it is answered with more than "waiting". */
async function takeBack(caller: string, id: string, attempt = "t", drainMs = 10): Promise<any> {
  for (;;) {
    const r = await giveBack(caller, { id, attempt }, drainMs);
    if (!("waiting" in r)) return r;
  }
}
/** Remove a login, without the sign-out its route runs (that route: server/mesh/login-move.integration.test.ts). */
function removeHere(id: string): void {
  updateAccounts(agentDir, (a) => {
    a.logins = a.logins.filter((l) => l.id !== id);
  });
  dropLoginReservation(id);
  rmSync(loginDir(agentDir, id), { recursive: true, force: true });
}
const FILES = { credentials: JSON.stringify({ claudeAiOauth: { accessToken: "fake-access", refreshToken: "fake-refresh" } }), claudeJson: {} };
const moveIn = (caller: string, id: string, group: string) => arrive(caller, { login: { id, identity: { accountUuid: `acct-${id}` }, addedAt: 5 }, group, files: FILES });

test("a group removed (deleted, or left out of a new list): its logins stay reserved and nobody uses them; listed again, they work for it; unreserving or removing the login frees it", async () => {
  const x = handed(await start({ peer: "pinx" }));
  const contexts = async () => [undefined, handed(await start()), handed(await start({ peer: "piny" })), handed(await start({ key: EXT_KEY })), handed(await start({ peer: "pinx" }))];
  const groups = (await call("GET", R)).body.groups as Array<{ id: string }>;
  const gx = groups.find((g) => g.id === "gx")!;
  const removals: Array<[string, () => Promise<{ status: number; body: any }>]> = [
    ["deleted", async () => {
      assert.equal((await call("PUT", `${R}/groups/gx`, { ...gx, callers: [] })).status, 200); // emptied first, as an extension does
      return call("DELETE", `${R}/groups/gx`);
    }],
    ["left out", () => call("PUT", R, { on: true, groups: groups.filter((g) => g.id !== "gx") })],
  ];
  for (const [how, remove] of removals) {
    const gone = await remove();
    assert.deepEqual([gone.status, gone.body.groups.some((g: any) => g.id === "gx"), gone.body.reserved.claude[A]], [200, false, "gx"], `${how}: still reserved`);
    for (const ctx of await contexts()) {
      assert.equal(logins.walk(undefined, ctx).includes(A), false, `${how}: in no chat's order, nor background work's (${ctx?.starter})`);
      const refused = (logins.pickable(A, ctx) as { refused?: string }).refused;
      assert.equal(refused, "That Claude login is reserved for a group that was removed.", `${how}: no pick`);
    }
    assert.equal(logins.reservationRefusal(x), DEFAULT_TEXTS.noLogin, `${how}: its own computer's chats wait too`);
    assert.deepEqual([reservedLoginRefusal(A), loginOptions().some((o) => o.id === A)], ["That Claude login is reserved for a group that was removed.", false], `${how}: no project's or organization's`);
    // What Settings → Accounts and the composer show names no id.
    const row = (await call("GET", "/api/claude/accounts")).body.logins.find((l: any) => l.id === A);
    assert.deepEqual(row.reservedFor, { group: "gx", label: "a group that was removed" });
    assert.equal(chatClaudeLogin([], logins, { context: undefined })?.reserved?.[A], "Reserved for a group that was removed");
    // A chat process started now, the file then unreadable, keeps it unused too.
    const good = readFileSync(record, "utf8");
    const seeded = handed(await start());
    writeFileSync(record, "{ not json");
    forgetReservationsForTest();
    assert.equal(logins.walk(undefined, seeded).includes(A), false, `${how}: from the last good copy`);
    writeFileSync(record, good);
    assert.equal((await call("PUT", `${R}/groups/gx`, gx)).status, 200);
    assert.equal((await logins.acquire(undefined, x)).id, A, `${how}: listed again, it works for its group`);
  }
  // Freed on purpose, its group still gone.
  assert.equal((await call("DELETE", `${R}/groups/gx`)).status, 200);
  assert.equal((await call("PUT", `/api/claude/accounts/${A}/reservation`, { group: null })).status, 200);
  assert.equal(logins.walk().includes(A), true, "unreserved: an ordinary login");
  await call("PUT", `${R}/groups/gx`, gx);
  const D = "l-000000d1";
  assert.deepEqual(await moveIn("peer:lan:pinx", D, "gx"), { ok: true });
  await call("DELETE", `${R}/groups/gx`);
  removeHere(D);
  assert.deepEqual([(readReservations(agentDir) as any).record.reserved.claude[D], (readReservations(agentDir) as any).record.broughtBy], [undefined, undefined], "removed: nothing of it stays in the record");
  await call("PUT", `${R}/groups/gx`, gx);
  await call("PUT", `/api/claude/accounts/${A}/reservation`, { group: "gx" });
});

test("the computer that moved a login here takes it back whatever became of its group; no other computer does", async () => {
  const X1 = "peer:lan:pinx";
  const Y1 = "peer:lan:piny";
  const code = (r: unknown) => (r as { code?: string }).code;
  const [gx, gy] = ["gx", "gy"].map((id) => ((readReservations(agentDir) as any).record.groups as Array<{ id: string }>).find((g) => g.id === id)!);
  const D = "l-000000d2";
  // Its group deleted.
  assert.deepEqual(await moveIn(X1, D, "gx"), { ok: true });
  await call("DELETE", `${R}/groups/gx`);
  assert.equal(code(await giveBack(Y1, { id: D, attempt: "y" })), "not-handed");
  assert.equal(code(await giveBack("peer:lan:pinx2", { id: D, attempt: "y" })), "not-handed", "nor one its group listed");
  assert.equal((await takeBack(X1, D)).files.credentials, FILES.credentials);
  assert.equal(code(release(Y1, { id: D })), "not-handed");
  assert.deepEqual(release(X1, { id: D }), { ok: true });
  // The computer moved to another group; its login stayed reserved for the first, which lists others still.
  await call("PUT", `${R}/groups/gx`, gx);
  assert.deepEqual(await moveIn(X1, D, "gx"), { ok: true });
  await call("PUT", `${R}/groups/gx`, { ...gx, callers: ["peer:lan:pinx2"] });
  await call("PUT", `${R}/groups/gy`, { ...gy, callers: [X1] });
  // Moved in again (the first answer was lost): its group now, and still its login. A stranger's is refused.
  assert.equal(code(await moveIn(Y1, D, "gy")), "not-in-group");
  await call("PUT", `${R}/groups/svc`, { label: "Build service", callers: ["ext:builder", Y1] });
  assert.equal(code(await moveIn(Y1, D, "svc")), "refused", "a group of its own doesn't let another computer claim it");
  assert.deepEqual(await moveIn(X1, D, "gy"), { ok: true });
  assert.equal((readReservations(agentDir) as any).record.reserved.claude[D], "gy");
  // Another computer of the listed group moving the same login again doesn't become the one that brought it.
  await call("PUT", `${R}/groups/gy`, { ...gy, callers: [X1, "peer:lan:pinz"] });
  assert.deepEqual(await moveIn("peer:lan:pinz", D, "gy"), { ok: true });
  await call("DELETE", `${R}/groups/gy`);
  assert.equal(code(await giveBack("peer:lan:pinz", { id: D, attempt: "z" })), "not-handed");
  assert.ok((await takeBack(X1, D)).files);
  assert.deepEqual(release(X1, { id: D }), { ok: true });
  // Unreserved on purpose: an ordinary login here, nobody's to take.
  await call("PUT", `${R}/groups/gx`, gx);
  assert.deepEqual(await moveIn(X1, D, "gx"), { ok: true });
  await call("PUT", `/api/claude/accounts/${D}/reservation`, { group: null });
  assert.equal(code(await giveBack(X1, { id: D, attempt: "x" })), "not-handed");
  removeHere(D);
  await call("PUT", `${R}/groups/svc`, { label: "Build service", callers: ["ext:builder"] });
  await call("PUT", `${R}/groups/gy`, gy);
});

test("a take-back given up or abandoned before its files went out leaves the login working here; once they may be stored there, it never works here again", async () => {
  const X1 = "peer:lan:pinx";
  const D = "l-000000d3";
  assert.deepEqual(await moveIn(X1, D, "gx"), { ok: true });
  const ctx = handed(await start({ peer: "pinx" }));
  const usable = () => logins.walk(undefined, ctx).includes(D) && !("refused" in logins.pickable(D, ctx));
  const leases = join(loginDir(agentDir, D), ".sova-leases");
  mkdirSync(leases, { recursive: true });
  const lease = join(leases, `${process.pid}.json`);
  const reply = (at = Date.now()) => writeFileSync(lease, JSON.stringify({ v: 1, owner: process.pid, users: 1, busy: 1, children: [], lastActiveAt: at, at }));
  const ask = (attempt: string, caller = X1) => giveBack(caller, { id: D, attempt }, 60_000);
  const realNow = Date.now;
  try {
    // A reply runs: waiting, and unused here meanwhile. Called off: it works here again, and a late ask changes nothing.
    reply();
    assert.equal(usable(), true);
    for (let i = 0; i < 3; i++) assert.deepEqual(await ask("one"), { waiting: true });
    assert.equal(usable(), false);
    assert.equal((await ask("other", "peer:lan:pinx2") as any).code, "busy", "two computers of a group at once: the first goes on");
    assert.equal((callOff("peer:lan:pinx2", { id: D, attempt: "one" }) as any).code, "not-handed");
    assert.deepEqual(callOff(X1, { id: D, attempt: "one" }), { ok: true });
    assert.equal(usable(), true);
    assert.equal((await ask("one") as any).code, "refused");
    assert.equal(usable(), true);
    // The asker is gone (its Sova stopped): the mark ends by itself.
    assert.deepEqual(await ask("two"), { waiting: true });
    assert.equal(usable(), false);
    Date.now = () => realNow() + 31_000;
    assert.equal(readLeaving(agentDir, D), undefined);
    assert.equal(usable(), true);
    Date.now = realNow;
    // The files went out: no time ends that; the answer lost, they are answered again; only that try's call-off counts.
    rmSync(lease);
    assert.ok((await takeBack(X1, D, "three")).files);
    Date.now = () => realNow() + 24 * 3_600_000;
    assert.equal(usable(), false);
    Date.now = realNow;
    assert.ok("files" in (await ask("four")), "answered again, at once");
    assert.equal((callOff(X1, { id: D, attempt: "three" }) as any).code, "not-handed", "an earlier try's call-off, come late");
    assert.equal(usable(), false);
    assert.deepEqual(callOff(X1, { id: D, attempt: "four" }), { ok: true });
    assert.equal(usable(), true, "that computer says it holds nothing");
    assert.equal((release(X1, { id: D }) as any).code, "not-handed", "nothing to release: its copy stays");
    assert.equal(existsSync(loginDir(agentDir, D)), true);
    await takeBack(X1, D, "five");
    assert.deepEqual(release(X1, { id: D }), { ok: true });
  } finally {
    Date.now = realNow;
  }
});

test("a copy of a session is its copier's: recorded at the copy, it runs on their group's login, never the original's", async () => {
  const E = "l-0000000e"; // Y's
  assert.deepEqual(await moveIn("peer:lan:piny", E, "gy"), { ok: true });
  const id = "0197a000-0000-7000-8000-00000000f0f0";
  const path = join(agentDir, "sessions", "--copy--", `2026-01-01T00-00-00-000Z_${id}.jsonl`);
  mkdirSync(join(agentDir, "sessions", "--copy--"), { recursive: true });
  const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
  // X's chat, its newest login record X's own.
  writeFileSync(path, [
    { type: "session", version: 3, id, timestamp: at(0), cwd },
    { type: "custom", id: "l1", parentId: null, timestamp: at(1), customType: "claude-login", data: { login: A, label: "a" } },
    { type: "message", id: "u1", parentId: "l1", timestamp: at(2), message: { role: "user", content: [{ type: "text", text: "question" }], timestamp: 0 } },
    { type: "message", id: "a1", parentId: "u1", timestamp: at(3), message: { role: "assistant", content: [{ type: "text", text: "answer" }], stopReason: "stop", timestamp: 0 } },
  ].map((l) => `${JSON.stringify(l)}\n`).join(""));
  utimesSync(path, Date.now() / 1000 - 600, Date.now() / 1000 - 600);
  appendFileSync(startedByFile(), `${JSON.stringify({ id, by: "peer:lan:pinx", at: 1 })}\n`);
  for (const [who, opts, login] of [["Y", { peer: "piny" }, E], ["this Sova's page", {}, C]] as const) {
    const copy = await call("POST", "/api/sessions/fork", { path, entryId: "a1" }, opts);
    assert.equal(copy.status, 201, JSON.stringify(copy.body));
    const ctx = handed(copy.body.id);
    assert.equal(ctx?.starter, "peer" in opts ? "peer:lan:piny" : "operator", who);
    assert.equal((await logins.acquire(A, ctx)).id, login, `${who}: though the copy's newest login record is X's`);
  }
  assert.equal(startedByOf(id)?.by, "peer:lan:pinx", "the original stays X's");
});

test("who started a chat is read from an index, not the whole file per spawn; it follows appends and survives a restart", async () => {
  const a = await start({ peer: "pinx" });
  const b = await start({ peer: "piny" });
  const by = (id: string) => startedByOf(id)?.by ?? null;
  assert.deepEqual([by(a), by(b)], ["peer:lan:pinx", "peer:lan:piny"]);
  const read = startedByBytesReadForTest();
  for (let i = 0; i < 50; i++) assert.equal(by(i % 2 ? a : b), i % 2 ? "peer:lan:pinx" : "peer:lan:piny");
  assert.equal(by("no-such-chat"), null);
  assert.equal(startedByBytesReadForTest(), read, "no lookup reads the file again");

  // Another server on the same state root appends: only those bytes are read, a half-written line waits for its end.
  const line = `${JSON.stringify({ id: "elsewhere-1", by: "peer:lan:pinz", at: 1 })}\n`;
  appendFileSync(startedByFile(), line.slice(0, 20));
  assert.equal(by("elsewhere-1"), null, "not yet whole");
  appendFileSync(startedByFile(), line.slice(20));
  assert.equal(by("elsewhere-1"), "peer:lan:pinz");
  assert.equal(startedByBytesReadForTest() - read, Buffer.byteLength(line), "just the appended line");

  // A restart reads it once, to the same answers.
  const size = statSync(startedByFile()).size;
  forgetStartedByIndexForTest();
  assert.deepEqual([by(a), by(b), by("elsewhere-1")], ["peer:lan:pinx", "peer:lan:piny", "peer:lan:pinz"]);
  assert.equal(startedByBytesReadForTest() - read - Buffer.byteLength(line), size, "once, whole");

  // A file replaced by another is read again from its start; the newest line for an id wins.
  const tmp = `${startedByFile()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ id: a, by: "peer:lan:first", at: 1 })}\n${JSON.stringify({ id: a, by: "peer:lan:newest", at: 2 })}\n`);
  renameSync(tmp, startedByFile());
  assert.deepEqual([by(a), by(b)], ["peer:lan:newest", null]);
});
