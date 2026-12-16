// Login reservations driven by a plain script, no extension anywhere (§app.claude-logins/reserved): the `sova`
// command line (scripts/sova.mjs, Sova's token) against one hermetic Sova runs the catalogue commands only — switch on
// with its own texts, add a group listing this Sova's own page (`operator`), reserve a login, read it all back — and
// then a chat this Sova's page starts runs on the reserved login from its first answer, though another login comes
// first in the order. With the group emptied of `operator`, the page's next chat never runs on it. A caller listed in a
// second group is refused, and the record is as before.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { type HermeticServer, startHermeticServer } from "../testing/hermetic-server";

let S: HermeticServer;
const CLI = fileURLToPath(new URL("../../scripts/sova.mjs", import.meta.url));
const MODEL = "claude-code-cli/claude-opus-5-5";
const NO_LOGIN = "Script: no login for this one.";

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
function sova(args: string[]): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^SOVA_|^PI_/.test(k)) env[k] = v;
    const p = spawn("node", [CLI, ...(args[0] === "list" ? args : ["run", ...args])], { env: { ...env, SOVA_URL: S.base, SOVA_TOKEN: S.token }, cwd: S.work });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => done({ code: code ?? -1, out, err }));
  });
}
async function sovaOk(args: string[]): Promise<any> {
  const r = await sova(args);
  assert.equal(r.code, 0, `sova ${args.join(" ")}: ${r.err}${r.out}`);
  try {
    return JSON.parse(r.out);
  } catch {
    return r.out;
  }
}
async function api(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${S.base}${path}`, { method, headers: { "x-sova-token": S.token, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  assert.ok(res.status < 300, `${method} ${path} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}
async function addLogin(name: string): Promise<string> {
  await api("POST", "/api/claude/accounts/flow", {});
  const done = await api("POST", "/api/claude/accounts/flow/code", { code: `ok-${name}#s` });
  return done.login.id as string;
}
function outcome(path: string, asked: string): { login?: string; error?: string } | undefined {
  if (!existsSync(path)) return undefined;
  const msgs = readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "message").map((e) => e.message);
  let at = -1;
  msgs.forEach((m: any, i: number) => {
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
async function pageChat(text: string): Promise<{ login?: string; error?: string }> {
  const made = await api("POST", "/api/sessions", { cwd: S.work });
  const path = String(made.path);
  await api("POST", "/api/sessions/configure", { path, model: MODEL });
  await api("POST", "/api/sessions/prompt", { path, text });
  return until(`the turn after "${text}"\n${S.log().slice(-2000)}`, () => outcome(path, text), 90_000);
}

let first = "";
let reserved = "";
before(async () => {
  S = await startHermeticServer({ bootTimeoutMs: 90_000 });
  first = await addLogin("first");
  reserved = await addLogin("kept");
}, { timeout: 180_000 });
after(async () => {
  await S?.stop();
});

test("a plain script switches reservations on, adds a group, reserves a login and reads it back", { timeout: 120_000 }, async () => {
  const listed = await sova(["list"]);
  for (const id of ["login-reservations.get", "login-reservations.set", "login-reservations.group.set", "login-reservations.group.delete", "login-reservations.login.reserve", "login-reservations.login.unreserve"])
    assert.ok(listed.out.includes(id), `${id} is in the catalogue`);
  await sovaOk(["login-reservations.set", "--on", "true", "--unlisted-peers", "unreserved", "--texts", JSON.stringify({ noLogin: NO_LOGIN })]);
  await sovaOk(["login-reservations.group.set", "--group", "page", "--label", "This page", "--callers", "operator"]);
  await sovaOk(["login-reservations.login.reserve", "--login", reserved, "--group", "page"]);
  const v = await sovaOk(["login-reservations.get"]);
  assert.equal(v.on, true);
  assert.deepEqual([v.texts, v.unlistedPeers], [{ noLogin: NO_LOGIN }, "unreserved"]);
  assert.deepEqual(v.groups, [{ id: "page", label: "This page", callers: ["operator"] }]);
  assert.deepEqual(v.reserved, { claude: { [reserved]: "page" } });
  const twice = await sova(["login-reservations.group.set", "--group", "other", "--label", "Other", "--callers", "operator"]);
  assert.notEqual(twice.code, 0, "a caller in a second group is refused");
  const after = JSON.parse(JSON.stringify(await api("GET", "/api/login-reservations")));
  assert.deepEqual(after.groups.map((g: { id: string }) => g.id), ["page"], "and nothing was written");
});

test("the page, listed in the group, runs on the reserved login from its first answer", { timeout: 120_000 }, async () => {
  assert.deepEqual(await pageChat("page in the group"), { login: reserved });
});

test("the page, no longer listed, never runs on it", { timeout: 120_000 }, async () => {
  await sovaOk(["login-reservations.group.set", "--group", "page", "--label", "This page", "--callers", "peer:lan:nobody"]);
  const out = await pageChat("page in no group");
  assert.equal(out.login, first, JSON.stringify(out));
});
