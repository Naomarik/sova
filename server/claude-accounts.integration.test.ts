// Run: npx tsx --test server/claude-accounts.integration.test.ts (or pnpm test). Writes only under a mkdtemp
// dir; the `claude` it runs is scripts/fake-claude.mjs, which never contacts Anthropic.
// The cases that run no child process are in claude-accounts.test.ts.
import assert from "node:assert/strict";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync as readdir, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { writeGiveBack } from "../pi-config/extensions/claude-code/accounts.ts";
import { readReservations, updateReservations } from "../pi-config/extensions/claude-code/login-reservations.ts";
import { ClaudeAccountsService } from "./claude-accounts";
import { PoolAgent } from "./claude-pool/agent";
import { normalizeEntry } from "./transcript";
import { rowFor } from "./wire-rows";
import type { ClaudeAccountsInfo, ClaudeLoginFlowState } from "../shared/protocol";

const FAKE = fileURLToPath(new URL("../scripts/fake-claude.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "sova-claude-accounts-test-"));
after(() => rmSync(root, { recursive: true, force: true }));
const shim = join(root, "claude");
writeFileSync(shim, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE)} "$@"\n`);
chmodSync(shim, 0o755);

let n = 0;
function service() {
  const base = join(root, `case-${++n}`);
  const agentDir = join(base, "agent");
  const claudeDir = join(base, "claude");
  mkdirSync(agentDir, { recursive: true });
  mkdirSync(join(claudeDir, "projects"), { recursive: true });
  const env = { PATH: process.env.PATH, HOME: base, PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir, ANTHROPIC_API_KEY: "must-not-reach-the-login" } as NodeJS.ProcessEnv;
  return { svc: new ClaudeAccountsService({ agentDir, env, executable: shim, timeouts: { url: 5000, finish: 5000, logout: 5000 } }), agentDir, claudeDir };
}
const info = (r: { body: unknown }) => r.body as ClaudeAccountsInfo;
const flow = (r: { body: unknown }) => r.body as ClaudeLoginFlowState;

describe("Settings → Accounts service", () => {
  test("adds a login through `claude auth login`: URL, code, identity; never a token", async () => {
    const { svc, agentDir, claudeDir } = service();
    const started = flow(await svc.startFlow());
    assert.equal(started.state, "waiting");
    assert.match((started as { url: string }).url, /^https:\/\/claude\.example\.invalid\//);
    assert.equal(flow(await svc.submitCode({ code: "no-hash" })).state, "waiting", "an invalid code keeps the flow waiting");
    assert.match((svc.info().flow as { error?: string }).error ?? "", /did not accept/);
    const done = flow(await svc.submitCode({ code: "ok-work#state" }));
    assert.equal(done.state, "done");
    const login = (done as Extract<ClaudeLoginFlowState, { state: "done" }>).login;
    assert.match(login.id, /^l-[0-9a-f]{8}$/);
    assert.equal(login.identity?.email, "work@example.com");
    assert.equal(login.identity?.accountUuid, "acct-work");
    assert.equal(login.signedIn, true);
    assert.equal((done as { sharedAccount: boolean }).sharedAccount, false);
    const i = svc.info();
    assert.deepEqual(i.logins.map((l) => l.id), [login.id, "default"], "appended to this device's order; Claude Code's own login stays last");
    assert.ok(!JSON.stringify(i).includes("fake\""), "no credential field reaches the wire");
    const dir = join(agentDir, "claude-accounts", login.id);
    assert.equal(lstatSync(dir).mode & 0o777, 0o700);
    assert.equal(lstatSync(join(dir, "projects")).isSymbolicLink(), true);
    assert.ok(!existsSync(join(claudeDir, ".credentials.json")), "default's directory is untouched");
    const registry = JSON.parse(readFileSync(join(agentDir, "claude-accounts.json"), "utf8"));
    assert.equal(registry.logins[0].device, "local");
    assert.ok(!JSON.stringify(registry).includes("accessToken"));
  });

  test("a login signed in reserved for a group (§app.claude-logins/reserved) is reserved from the moment it is registered, and leaves no pool", async () => {
    const { ClaudeLogins } = await import("../pi-config/extensions/claude-code/accounts.ts");
    const { readReservations, updateReservations } = await import("../pi-config/extensions/claude-code/login-reservations.ts");
    const { svc, agentDir } = service();
    updateReservations(agentDir, (r) => { r.on = true; r.groups = [{ id: "gx", label: "Computer X", callers: ["peer:lan:pinx"] }]; });
    assert.equal((await svc.startFlow({ reservedFor: "nobody" })).status, 400, "only a listed group");
    const pooled: string[] = [];
    (svc as unknown as { pool: () => unknown }).pool = () => ({ addedHere: (id: string) => pooled.push(id), view: () => null, doc: () => ({ logins: {} }) });
    await svc.startFlow({ reservedFor: "gx" });
    const done = flow(await svc.submitCode({ code: "ok-x#s" }));
    assert.equal(done.state, "done");
    const id = (done as Extract<ClaudeLoginFlowState, { state: "done" }>).login.id;
    const reserved = () => { const s = readReservations(agentDir); return s.kind === "ok" ? s.record.reserved.claude?.[id] : "unreadable"; };
    assert.equal(reserved(), "gx");
    assert.deepEqual((done as Extract<ClaudeLoginFlowState, { state: "done" }>).login.reservedFor, { group: "gx", label: "Computer X" }, "the row says who it is reserved for");
    assert.deepEqual(pooled, [], "never offered to the pool");
    const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir } });
    assert.notEqual(logins.select().id, id, "no chat outside the group takes it");
    assert.equal(flow(await svc.remove(id)).state === undefined, true);
    assert.equal(reserved(), undefined, "removing it drops its reservation");
  });

  test("a second login of the same account is kept and flagged as sharing it; one flow at a time", async () => {
    const { svc } = service();
    await svc.startFlow();
    await svc.submitCode({ code: "ok-team#s" });
    await svc.startFlow();
    assert.equal((await svc.startFlow()).status, 409, "one flow at a time");
    const second = flow(await svc.submitCode({ code: "ok-team+2#s" }));
    assert.equal(second.state, "done");
    assert.equal((second as { sharedAccount: boolean }).sharedAccount, true);
    assert.equal(svc.info().logins.length, 3);
  });

  test("a refused sign-in or a cancel adds nothing and leaves no directory", async () => {
    const { svc, agentDir } = service();
    await svc.startFlow();
    const failed = flow(await svc.submitCode({ code: "bad#s" }));
    assert.equal(failed.state, "failed");
    assert.match((failed as { error: string }).error, /status code 400/);
    await svc.startFlow();
    svc.cancelFlow();
    assert.deepEqual(svc.info().logins.map((l) => l.id), ["default"]);
    assert.ok(!existsSync(join(agentDir, "claude-accounts")) || readdir(join(agentDir, "claude-accounts")).length === 0);
  });

  test("order, enable, label, clear and remove", async () => {
    const { svc, agentDir } = service();
    await svc.startFlow();
    const a = (flow(await svc.submitCode({ code: "ok-a#s" })) as { login: { id: string } }).login.id;
    await svc.startFlow();
    const b = (flow(await svc.submitCode({ code: "ok-b#s" })) as { login: { id: string } }).login.id;
    assert.equal(svc.setOrder({ order: [b, "default"] }).status, 400, "the order lists every login of this device");
    assert.deepEqual(info(svc.setOrder({ order: [b, a, "default"] })).logins.map((l) => l.id), [b, a, "default"]);
    const patched = info(svc.patch(a, { enabled: false, label: "Work" }));
    assert.deepEqual(patched.logins.find((l) => l.id === a)?.enabled, false);
    assert.equal(patched.logins.find((l) => l.id === a)?.label, "Work");
    assert.equal(info(svc.patch("default", { enabled: false })).logins.find((l) => l.id === "default")?.enabled, false);
    assert.equal(svc.patch("default", { label: "x" }).status, 400);
    writeFileSync(join(agentDir, "claude-accounts-state.json"), JSON.stringify({ version: 1, logins: { [b]: { kind: "limit", at: Date.now(), until: Date.now() + 60_000 } } }));
    assert.equal(svc.info().logins.find((l) => l.id === b)?.standing.state, "limited");
    assert.equal(info(svc.clear(b)).logins.find((l) => l.id === b)?.standing.state, "ready");
    const removed = await svc.remove(b);
    assert.equal(removed.status, 200);
    assert.deepEqual(info(removed).logins.map((l) => l.id), [a, "default"]);
    assert.ok(!existsSync(join(agentDir, "claude-accounts", b)), "its directory is deleted");
    assert.equal((await svc.remove("default")).status, 400);
    assert.equal((await svc.remove("l-deadbeef")).status, 404);
  });
});

describe("removing a login its owner has taken back, the release still owed (§app.claude-logins/move-to-linked)", () => {
  test("its files and keychain item are deleted with no sign-out, which would end the owner's copy; one only asked for is signed out as before", async () => {
    const base = service();
    const { agentDir } = base;
    // Every run of `claude`, by its arguments.
    const ran = join(root, `ran-${n}`);
    const recorder = join(root, `claude-recorder-${n}`);
    writeFileSync(recorder, `#!/bin/sh\necho "$@" >> ${JSON.stringify(ran)}\nexec ${JSON.stringify(shim)} "$@"\n`);
    chmodSync(recorder, 0o755);
    const deleted: string[][] = [];
    const keychain = { platform: "darwin" as const, home: "/fixture/home", userHome: "/fixture/home", execSync: () => "", exec: async (_file: string, args: string[]) => (deleted.push(args), "") };
    const agent = new PoolAgent({ agentDir, stateDir: join(agentDir, "sova"), self: () => "local", peers: () => [], defaultClaudeDir: base.claudeDir, log: () => {} });
    const env = { PATH: process.env.PATH, HOME: join(root, `case-${n}`), PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: base.claudeDir } as NodeJS.ProcessEnv;
    const svc = new ClaudeAccountsService({ agentDir, env, executable: recorder, timeouts: { url: 5000, finish: 5000, logout: 5000 }, keychain, pool: () => agent });
    const add = async (name: string): Promise<string> => {
      await svc.startFlow();
      return (flow(await svc.submitCode({ code: `ok-${name}#s` })) as { login: { id: string } }).login.id;
    };
    const [taken, asked] = [await add("taken"), await add("asked")];
    const owner = "peer:lan:laptop";
    updateReservations(agentDir, (r) => {
      r.on = true;
      r.groups = [{ id: "g", label: "G", callers: [owner] }];
      r.reserved = { claude: { [taken]: "g", [asked]: "g" } };
      r.broughtBy = { [taken]: owner, [asked]: owner };
    });
    const goneAt = Date.now() + 60_000; // the stamp the owner was told
    writeGiveBack(agentDir, taken, { at: Date.now(), giveBack: { by: owner, attempt: "one", sent: true, goneAt } });
    writeGiveBack(agentDir, asked, { at: Date.now(), until: Date.now() + 30_000, giveBack: { by: owner, attempt: "two" } });
    const signOuts = () => readFileSync(ran, "utf8").split("\n").filter((l) => l === "auth logout").length;

    const removed = await svc.remove(taken);
    assert.equal(removed.status, 200);
    assert.equal(signOuts(), 0, "never signed out");
    assert.deepEqual(info(removed).logins.map((l) => l.id), [asked, "default"]);
    assert.equal(existsSync(join(agentDir, "claude-accounts", taken)), false, "its copy here is gone");
    const item = createHash("sha256").update(join(agentDir, "claude-accounts", taken)).digest("hex").slice(0, 8);
    assert.deepEqual(deleted.map((a) => [a[0], a[2]]), [["delete-generic-password", `Claude Code-credentials-${item}`]]);
    const state = readReservations(agentDir);
    assert.ok(state.kind === "ok");
    assert.deepEqual([state.record.reserved.claude, state.record.broughtBy], [{ [asked]: "g" }, { [asked]: owner }]);
    assert.deepEqual(agent.doc().logins[taken]!.removed, { value: true, at: goneAt, by: "local" }, "the pool says it is gone with the mark the owner was told");

    assert.equal((await svc.remove(asked)).status, 200);
    assert.equal(signOuts(), 1, "its owner holds nothing yet: signed out, as any login removed");
    assert.equal(deleted.length, 1);
  });
});

describe("Settings → Accounts on macOS, credentials in the keychain (§app.claude-logins/macos-keychain)", () => {
  /** A service whose fake `claude` keeps each login's credentials as a keychain item would be named, and whose attribute queries read them. */
  function macService() {
    const base = service();
    const keychainDir = join(root, `keychain-${n}`);
    mkdirSync(keychainDir, { recursive: true });
    const env = { PATH: process.env.PATH, HOME: join(root, `case-${n}`), PI_CODING_AGENT_DIR: base.agentDir, CLAUDE_CONFIG_DIR: base.claudeDir, FAKE_CLAUDE_KEYCHAIN: keychainDir, USER: "someone" } as NodeJS.ProcessEnv;
    const queries: string[][] = [];
    const execSync = (_file: string, args: string[]) => {
      queries.push(args);
      if (args.includes("-w")) throw new Error("the secret is never read here");
      if (!existsSync(join(keychainDir, args[2]!))) throw new Error("exit 44");
      return `    "mdat"<timedate>=0x00  "20261004130350Z\\000"\n`;
    };
    const keychain = { platform: "darwin" as const, home: "/fixture/home", userHome: "/fixture/home", execSync };
    const svc = new ClaudeAccountsService({ agentDir: base.agentDir, env, executable: shim, timeouts: { url: 5000, finish: 5000, logout: 5000 }, keychain });
    return { svc, agentDir: base.agentDir, keychainDir, queries };
  }

  test("adding a login finishes when Claude Code wrote its keychain item (no file); it is signed in; Remove signs it out through Claude Code", async () => {
    const { svc, agentDir, keychainDir, queries } = macService();
    await svc.startFlow();
    const done = flow(await svc.submitCode({ code: "ok-mac#s" }));
    assert.equal(done.state, "done", JSON.stringify(done));
    const login = (done as Extract<ClaudeLoginFlowState, { state: "done" }>).login;
    const dir = join(agentDir, "claude-accounts", login.id);
    assert.equal(login.signedIn, true);
    assert.ok(!existsSync(join(dir, ".credentials.json")), "no file: the credentials are the item");
    assert.deepEqual(readdir(keychainDir), [`Claude Code-credentials-${createHash("sha256").update(dir).digest("hex").slice(0, 8)}`]);
    assert.ok(queries.every((q) => !q.includes("-w")));
    assert.equal(svc.info().logins.find((l) => l.id === login.id)?.signedIn, true);
    assert.equal((await svc.remove(login.id)).status, 200);
    assert.deepEqual(readdir(keychainDir), [], "claude auth logout deleted the item");
  });

  test("Sign In Again runs in the login's own directory (its item's name), and a cancel never removes that directory", async () => {
    const { svc, agentDir, keychainDir } = macService();
    await svc.startFlow();
    const id = ((flow(await svc.submitCode({ code: "ok-mac#s" })) as Extract<ClaudeLoginFlowState, { state: "done" }>).login).id;
    const dir = join(agentDir, "claude-accounts", id);
    for (const f of readdir(keychainDir)) rmSync(join(keychainDir, f)); // signed out elsewhere
    await svc.startFlow({ login: id });
    svc.cancelFlow();
    assert.ok(existsSync(dir), "a cancelled sign-in again keeps the login's directory");
    await svc.startFlow({ login: id });
    const again = flow(await svc.submitCode({ code: "ok-mac#s" }));
    assert.equal(again.state, "done", JSON.stringify(again));
    assert.deepEqual(readdir(join(agentDir, "claude-accounts")), [id], "no second directory");
    assert.deepEqual(readdir(keychainDir), [`Claude Code-credentials-${createHash("sha256").update(dir).digest("hex").slice(0, 8)}`]);
    assert.equal(svc.info().logins.find((l) => l.id === id)?.signedIn, true);
  });

  test("a login with neither file nor item is not signed in, and a refused sign-in adds nothing", async () => {
    const { svc, agentDir } = macService();
    await svc.startFlow();
    assert.equal(flow(await svc.submitCode({ code: "bad#s" })).state, "failed");
    assert.ok(!existsSync(join(agentDir, "claude-accounts")) || readdir(join(agentDir, "claude-accounts")).length === 0);
  });
});
