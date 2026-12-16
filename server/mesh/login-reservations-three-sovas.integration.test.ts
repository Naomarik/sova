// Logins reserved for groups of computers, end to end on three plain Sovas and no extension anywhere
// (§app.claude-logins/reserved, /reserved-chats, /move-to-linked): a shared Sova H and two linked computers X and Y,
// each paired with H on loopback (H grants each `sessions`). H turns reservations on with its own texts and lists X's
// computer in group gx; X moves its own login LX to H, reserved for gx. Real chat processes on the stand-in `claude`
// (scripts/fake-claude.mjs answers "Fake answer from login <id>."):
// - a chat X starts on H runs on LX from its first answer, though H's own login comes first in H's order;
// - a chat Y starts on H (Y in no group) never runs: its turn ends with H's own noLogin text, even with H's own login
//   limited; a pick of LX from it is refused;
// - a chat H's own page starts (operator, in no group) never runs on LX, with H's own login limited too;
// - X takes LX back, and H's record drops it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { type HermeticServer, startHermeticServer } from "../testing/hermetic-server";
import { RESERVATIONS_ROUTE as R } from "../login-reservations";

let H: HermeticServer;
let X: HermeticServer;
let Y: HermeticServer;
let xOnH = "";
let yOnH = "";
let LX = "";
let LH = "";
const NO_LOGIN = "Checker: nothing is reserved for this computer here.";
const MODEL = "claude-code-cli/claude-opus-5-5";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, fn: () => Promise<T | undefined | null | false> | T | undefined | null | false, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve(fn()).catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}
const freePort = () =>
  new Promise<number>((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
async function call(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<{ status: number; text: string; json: () => any }> {
  const res = await fetch(`${hs.base}${path}`, {
    method,
    headers: { "x-sova-token": hs.token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text) };
}
async function ok(hs: HermeticServer, method: string, path: string, body?: unknown): Promise<any> {
  const r = await call(hs, method, path, body);
  assert.ok(r.status < 300, `${method} ${path} -> ${r.status} ${r.text}`);
  return r.text ? r.json() : null;
}
const newestStarter = (hs: HermeticServer): string => {
  const lines = readFileSync(join(hs.agentDir, "sova", "session-started-by.jsonl"), "utf8").trim().split("\n");
  return (JSON.parse(lines.at(-1)!) as { by: string }).by;
};
async function addLogin(hs: HermeticServer, name: string): Promise<string> {
  await ok(hs, "POST", "/api/claude/accounts/flow", {});
  const done = await ok(hs, "POST", "/api/claude/accounts/flow/code", { code: `ok-${name}#s` });
  assert.equal(done.state, "done", JSON.stringify(done));
  return done.login.id as string;
}
/** Messages of a session file on H. */
const messages = (path: string): Array<{ role?: string; content?: unknown; stopReason?: string; errorMessage?: string }> =>
  existsSync(path)
    ? readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "message").map((e) => e.message)
    : [];
/** How the turn after `asked` ended: the login the stand-in answered on, or the error the turn ended with. */
function outcome(path: string, asked: string): { login?: string; error?: string } | undefined {
  const msgs = messages(path);
  let at = -1;
  msgs.forEach((m, i) => {
    if (m.role === "user" && JSON.stringify(m.content ?? "").includes(asked)) at = i;
  });
  if (at < 0) return undefined;
  for (const m of msgs.slice(at + 1)) {
    if (m.role !== "assistant") continue;
    const login = /Fake answer from login (\S+?)\./.exec(JSON.stringify(m.content ?? ""))?.[1];
    if (login) return { login };
    if (m.stopReason === "error") return { error: m.errorMessage ?? "" };
  }
  return undefined;
}
/** On `from` (H itself, or a linked computer through /peer/h), a new chat on H in Claude, `text` sent; its path on H. */
async function chatOnH(from: HermeticServer, text: string): Promise<string> {
  const pre = from === H ? "" : "/peer/h";
  const made = await ok(from, "POST", `${pre}/api/sessions`, { cwd: H.work });
  const path = String(made.path);
  await ok(from, "POST", `${pre}/api/sessions/configure`, { path, model: MODEL });
  await ok(from, "POST", `${pre}/api/sessions/prompt`, { path, text });
  return path;
}
async function send(from: HermeticServer, path: string, text: string): Promise<void> {
  const pre = from === H ? "" : "/peer/h";
  await ok(from, "POST", `${pre}/api/sessions/prompt`, { path, text });
}
const ended = (path: string, asked: string) => until(`the turn after "${asked}" in ${path}\n${H.log().slice(-2000)}`, () => outcome(path, asked), 90_000);
/** A pick from the composer, on the chat's socket on H (as the page sends it): the error frame it answers, if any. */
async function pick(path: string, login: string): Promise<string> {
  const ws = new WebSocket(`${H.base.replace("http", "ws")}/ws/chat?path=${encodeURIComponent(path)}&wire=2`, { headers: { "x-sova-token": H.token } } as never);
  const frames: any[] = [];
  ws.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
  try {
    await until(`the hello of ${path}`, () => frames.some((f) => f.type === "hello"), 60_000);
    ws.send(JSON.stringify({ type: "set_claude_login", login }));
    const err = await until(`an answer to the pick of ${login}`, () => frames.find((f) => f.type === "error" || f.type === "claude_login_refused"), 20_000);
    return String(err.message ?? JSON.stringify(err));
  } finally {
    ws.close();
  }
}
/** H's own login out: the stand-in answers every turn on it with a usage limit. */
const limitOnH = (id: string) => writeFileSync(join(H.agentDir, "claude-accounts", id, "FAKE_LIMIT"), "1");

before(async () => {
  const boot = () => startHermeticServer({ bootTimeoutMs: 90_000 });
  [H, X, Y] = await Promise.all([boot(), boot(), boot()]);
  const hPin = (await ok(H, "POST", "/api/mesh/lan/key")).fingerprint as string;
  const relayPort = await freePort();
  await ok(H, "PUT", "/api/mesh/lan/relay", { relay: { host: "127.0.0.1", port: relayPort } });
  for (const [hs, id, label] of [[X, "x", "Laptop X"], [Y, "y", "Laptop Y"]] as const) {
    const pin = (await ok(hs, "POST", "/api/mesh/lan/key")).fingerprint as string;
    await ok(H, "POST", "/api/mesh/lan/pairings", { id, label, role: "accept", pin, grant: "sessions" });
    await ok(hs, "POST", "/api/mesh/lan/pairings", { id: "h", label: "Shared H", role: "dial", pin: hPin, host: "127.0.0.1", port: relayPort });
    await ok(hs, "PUT", "/api/mesh/access", { peer: "h", grant: { preset: "sessions" } });
    await until(`${label}'s channels`, async () => {
      const p = ((await ok(hs, "GET", "/api/mesh/lan")).pairings as { id: string; channels?: { answer?: { state: string }; ask?: { state: string } } }[]).find((x) => x.id === "h");
      return p?.channels?.answer?.state === "connected" && p?.channels?.ask?.state === "connected";
    });
  }
  // H: on, with its own texts; learn each computer's caller as H records it.
  await ok(H, "PUT", R, { on: true, texts: { noLogin: NO_LOGIN } });
  await until("X starts a chat on H", async () => (await call(X, "POST", "/peer/h/api/sessions", { cwd: H.work })).status === 201);
  xOnH = newestStarter(H);
  await until("Y starts a chat on H", async () => (await call(Y, "POST", "/peer/h/api/sessions", { cwd: H.work })).status === 201);
  yOnH = newestStarter(H);
  assert.match(xOnH, /^peer:/);
  assert.match(yOnH, /^peer:/);
  assert.notEqual(xOnH, yOnH);
  await ok(H, "PUT", `${R}/groups/gx`, { label: "Group X", callers: [xOnH] });
  // H's own login, first in H's order; X's login moved in, reserved for gx.
  LH = await addLogin(H, "hown");
  LX = await addLogin(X, "xown");
  const moved = await ok(X, "POST", `/api/claude/accounts/${LX}/hand-over`, { peer: "h", group: "gx" });
  assert.equal(moved.handedOver.group, "gx");
}, { timeout: 300_000 });

after(async () => {
  await Promise.all([H?.stop(), X?.stop(), Y?.stop()]);
});

describe("three plain Sovas, no extension", { timeout: 300_000 }, () => {
  test("H lists LX as reserved for Group X, and its own login first", async () => {
    const rows = (await ok(H, "GET", "/api/claude/accounts")).logins as Array<{ id: string; reservedFor?: { group: string; label: string } }>;
    assert.deepEqual(rows.find((l) => l.id === LX)?.reservedFor, { group: "gx", label: "Group X" });
    assert.equal(rows.find((l) => l.id === LH)?.reservedFor, undefined);
    const view = await ok(H, "GET", R);
    assert.deepEqual(view.reserved, { claude: { [LX]: "gx" } });
    assert.deepEqual(view.texts, { noLogin: NO_LOGIN });
    assert.ok(!JSON.stringify(view).includes("@"), "no email in the record's read");
  });

  test("X's chat on H runs on LX from its first answer", async () => {
    const path = await chatOnH(X, "hello from X");
    assert.deepEqual(await ended(path, "hello from X"), { login: LX });
    assert.match(await pick(path, LH), /only on logins reserved for Group X/, "X's chat can't be moved off its group's logins");
  });

  test("Y's chat on H never runs, not on LX, H's own or default, even with H's own login out; Y can't pick LX", async () => {
    const path = await chatOnH(Y, "hello from Y");
    assert.deepEqual(await ended(path, "hello from Y"), { error: NO_LOGIN });
    limitOnH(LH);
    await send(Y, path, "again from Y");
    assert.deepEqual(await ended(path, "again from Y"), { error: NO_LOGIN });
    assert.match(await pick(path, LX), /reserved for Group X/, "Y's pick of LX is refused, naming the group");
    await send(Y, path, "third from Y");
    assert.deepEqual(await ended(path, "third from Y"), { error: NO_LOGIN }, "still nothing after the pick");
  });

  test("H's own page (operator, in no group) never runs on LX, even with H's own login out", async () => {
    const path = await chatOnH(H, "hello from H's page");
    const out = await ended(path, "hello from H's page");
    assert.notEqual(out.login, LX, JSON.stringify(out));
    assert.match(await pick(path, LX), /reserved for Group X/, "the page's pick of LX is refused");
  });

  test("X takes LX back: H drops it and its reservation", async () => {
    assert.deepEqual(await ok(X, "POST", `/api/claude/accounts/${LX}/take-back`, {}), { ok: true });
    await until("LX gone from H", async () => !((await ok(H, "GET", "/api/claude/accounts")).logins as Array<{ id: string }>).some((l) => l.id === LX));
    assert.equal((await ok(H, "GET", R)).reserved.claude?.[LX], undefined);
    assert.equal(((await ok(X, "GET", "/api/claude/accounts")).logins as Array<{ id: string }>).some((l) => l.id === LX), true);
  });
});
