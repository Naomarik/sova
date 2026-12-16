// Login reservations nobody set up cost nothing (§app.claude-logins/reserved): with no record, a chat's start, its login
// context, every selection and a pick touch login-reservations.json only by a failed stat (one per selection or refusal
// check), never the who-started record, and write nothing of theirs. With a record saying `on: false`, the record is
// still only stat'ed once read, and the start records who made it.
// The fs functions are spied on before any product module loads; a control with reservations on proves the spy sees.
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { scriptedModelsJson } from "./harness/pi/testing/scripted-model";

const agentDir = mkdtempSync(join(tmpdir(), "sova-reservations-off-io-"));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
mkdirSync(join(agentDir, "sova"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });
writeFileSync(join(agentDir, "models.json"), JSON.stringify(scriptedModelsJson()));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "scripted", defaultModel: "scripted", retry: { enabled: false } }));
const extFile = join(agentDir, "extensions-list.json");
process.env.SOVA_EXTENSIONS_FILE = extFile;
writeFileSync(extFile, JSON.stringify({ version: 1, extensions: [] }));

// ---- the spy: every sync and promise fs call that names a path, by kind -----------------------------------
type Kind = "stat" | "read" | "open" | "write";
const calls: Array<{ kind: Kind; fn: string; path: string }> = [];
let recording = false;
const KINDS: Record<string, Kind> = {
  statSync: "stat", lstatSync: "stat", existsSync: "stat", accessSync: "stat",
  readFileSync: "read", readdirSync: "read",
  openSync: "open",
  writeFileSync: "write", appendFileSync: "write", renameSync: "write", mkdirSync: "write", rmSync: "write",
  unlinkSync: "write", copyFileSync: "write", chmodSync: "write", truncateSync: "write",
};
const require = createRequire(import.meta.url);
const fsCjs = require("node:fs") as Record<string, unknown> & { promises: Record<string, unknown> };
const pathOf = (a: unknown): string => (typeof a === "string" ? a : a instanceof URL ? a.pathname : Buffer.isBuffer(a) ? a.toString() : "");
for (const [fn, kind] of Object.entries(KINDS)) {
  const orig = fsCjs[fn] as ((...a: unknown[]) => unknown) | undefined;
  if (typeof orig !== "function") continue;
  fsCjs[fn] = function (this: unknown, ...a: unknown[]) {
    if (recording) calls.push({ kind, fn, path: pathOf(a[0]) });
    if (recording && (fn === "renameSync" || fn === "copyFileSync")) calls.push({ kind, fn, path: pathOf(a[1]) });
    return orig.apply(this, a);
  };
}
const PROMISE_KINDS: Record<string, Kind> = { stat: "stat", lstat: "stat", access: "stat", readFile: "read", readdir: "read", open: "open", writeFile: "write", appendFile: "write", rename: "write", mkdir: "write", rm: "write", unlink: "write" };
for (const [fn, kind] of Object.entries(PROMISE_KINDS)) {
  const orig = fsCjs.promises[fn] as ((...a: unknown[]) => unknown) | undefined;
  if (typeof orig !== "function") continue;
  fsCjs.promises[fn] = function (this: unknown, ...a: unknown[]) {
    if (recording) calls.push({ kind, fn: `promises.${fn}`, path: pathOf(a[0]) });
    return orig.apply(this, a);
  };
}
(nodeModule as { syncBuiltinESMExports?: () => void }).syncBuiltinESMExports?.();

await import("./testing/in-process-chats");
const { disposeAllChats } = await import("./chat-manager");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { startedByFile } = await import("./session-senders");
const { loginContextEnv } = await import("./claude-login-context");
const { ClaudeLogins, loginContextFromEnv, loginDir, writeAccounts } = await import("../pi-config/extensions/claude-code/accounts.ts");
const { forgetReservationsForTest, reservationsPath } = await import("../pi-config/extensions/claude-code/login-reservations.ts");

after(async () => {
  await disposeAllChats();
});

const A = "l-0000000a";
const C = "l-0000000c";
writeAccounts(agentDir, {
  version: 1,
  logins: [
    { id: C, addedAt: 1, enabled: true, device: "local", identity: { accountUuid: "acct-c", email: "c@example.com" } },
    { id: A, addedAt: 2, enabled: true, device: "local", identity: { accountUuid: "acct-a", email: "a@example.com" } },
  ],
  devices: { local: { order: [C, A, "default"] } },
});
for (const id of [A, C]) {
  mkdirSync(loginDir(agentDir, id), { recursive: true });
  writeFileSync(join(loginDir(agentDir, id), ".credentials.json"), "{}");
}
const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: join(agentDir, "no-default") } });
const record = reservationsPath(agentDir);
const starters = startedByFile();

// Whether the spy sees the product's own fs calls: Node's builtin ESM exports follow syncBuiltinESMExports; Bun's
// namespace imports may not. Blind, the off tests can't prove anything: they skip, saying to run them on Node.
const { readReservations } = await import("../pi-config/extensions/claude-code/login-reservations.ts");
recording = true;
readReservations(agentDir);
recording = false;
const spySees = calls.some((c) => c.path === record);
calls.length = 0;
const blind = spySees ? undefined : "the fs spy can't see product modules on this runtime: run with pnpm run test:node";

const call = async (method: string, url: string, body?: unknown, peer?: string) => {
  const res = await app.request(
    url,
    { method, headers: { "content-type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) },
    peer ? { meshPeer: { id: peer, label: peer, nodeId: `lan:${peer}`, dnsName: `${peer}.example` } } : undefined,
  );
  return { status: res.status, body: (await res.json()) as any };
};
async function start(peer?: string): Promise<string> {
  const r = await call("POST", "/api/sessions", { cwd }, peer);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}

/** Run `fn` with the spy on; the calls it made. */
async function observe(fn: () => unknown | Promise<unknown>) {
  calls.length = 0;
  recording = true;
  try {
    await fn();
  } finally {
    recording = false;
  }
  return calls.slice();
}
const on = (cs: typeof calls, file: string) => cs.filter((c) => c.path === file);

/** The selections a chat's process makes, `n` of them: each is one selection. */
async function selections(ctx: ReturnType<typeof loginContextFromEnv>, n: number) {
  for (let i = 0; i < n; i++) {
    logins.select(undefined, ctx);
  }
}

test("the spy sees: with reservations on, the record is read and the who-started record written", { skip: blind }, async () => {
  writeFileSync(record, JSON.stringify({ version: 1, on: true, texts: {}, groups: [{ id: "gx", label: "X", callers: ["peer:lan:pinx"] }], reserved: { claude: { [A]: "gx" } } }), { mode: 0o600 });
  forgetReservationsForTest();
  const cs = await observe(async () => {
    const id = await start("pinx");
    const ctx = loginContextFromEnv(loginContextEnv(cwd, id));
    assert.equal(ctx?.starter, "peer:lan:pinx");
    logins.select(undefined, ctx);
  });
  assert.ok(on(cs, record).some((c) => c.kind === "read"), `record read: ${JSON.stringify(on(cs, record))}`);
  assert.ok(on(cs, starters).some((c) => c.kind === "write" || c.kind === "open"), "who-started line written and read");
  rmSync(record);
  rmSync(starters, { force: true });
  forgetReservationsForTest();
});

for (const variant of ["absent", "on: false"] as const) {
  const absent = variant === "absent";
  test(`${variant}: a chat's start, its context and 10 selections touch the record only by stat; the who-started record ${absent ? "never" : "gets the starter"}`, { skip: blind }, async () => {
    if (!absent) {
      writeFileSync(record, JSON.stringify({ version: 1, on: false, texts: { noLogin: "kept" }, groups: [{ id: "gx", label: "X", callers: ["peer:lan:pinx"] }], reserved: { claude: { [A]: "gx" } } }), { mode: 0o600 });
      forgetReservationsForTest();
      logins.select(); // the first read parses it; from here on, a stat per selection
    }
    rmSync(starters, { force: true });
    const cs = await observe(async () => {
      const id = await start("pinx");
      const env = loginContextEnv(cwd, id, () => undefined);
      if (absent) assert.deepEqual(env, loginContextEnv(cwd), "the chat's launch env is exactly what it is with no reservations");
      const ctx = loginContextFromEnv(env);
      assert.equal(ctx?.starter, absent ? undefined : "peer:lan:pinx", "off: kept for when they are on again");
      assert.equal(!ctx?.reservations, absent);
      await selections(ctx, 10);
      assert.equal(logins.select(undefined, ctx).id, C, "today's device order");
      assert.equal("refused" in logins.pickable(A, ctx), !absent, "any login can be picked with no record; off, a reserved one can't");
      assert.equal(logins.reservationRefusal(ctx), undefined);
    });
    const touched = on(cs, record);
    console.log(`${variant}: ${cs.length} fs calls in all; on the record: ${touched.length} (${[...new Set(touched.map((c) => c.fn))].join(", ") || "none"}); on the who-started record: ${on(cs, starters).length}`);
    assert.deepEqual([...new Set(touched.map((c) => c.kind))], touched.length ? ["stat"] : [], `record only stat'ed: ${JSON.stringify(touched)}`);
    // start (1 noteStartedBy) + context (1) + 10 selections + 1 select + pickable + refusal check: a bounded few per call.
    assert.ok(touched.length <= 20, `at most a stat per call, got ${touched.length}`);
    if (absent) {
      assert.deepEqual(on(cs, starters), [], "the who-started record is neither read nor written");
      assert.deepEqual(cs.filter((c) => c.kind === "write" && /login-reservations|session-started-by/.test(c.path)), []);
      assert.equal(cs.some((c) => c.path === record && c.fn !== "statSync"), false, "never opened, only a failed stat");
    } else {
      assert.equal(on(cs, starters).filter((c) => c.fn === "appendFileSync").length, 1, "one line, appended");
      rmSync(record);
    }
    forgetReservationsForTest();
  });
}
