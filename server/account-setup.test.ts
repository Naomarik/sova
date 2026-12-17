// Whether an account here can answer a chat, as the server works it out (server/account-setup.ts): which source is asked
// and when (accountSetup, on stand-in sources), whether a Claude login a chat of this page runs on is signed in
// (claudeLoginHere, on throwaway login files and reservations), and what Antigravity last said (antigravitySignedIn).
// The route itself is account-setup-route.test.ts. Nothing here runs a program.
import { scratchAgentDir, dropScratchAgentDir } from "./testing/scratch-agent-dir"; // first: the agent dir before product modules load
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { AntigravityInfo } from "../shared/antigravity";
import { writeAccounts } from "../pi-config/extensions/claude-code/accounts.ts";
import { reservationsPath } from "../pi-config/extensions/claude-code/login-reservations.ts";
import { accountSetup, antigravitySignedIn, claudeLoginHere, type AccountSetupSources } from "./account-setup";

after(dropScratchAgentDir);

describe("accountSetup: which source answers", () => {
  /** Stand-in sources that count what each was asked. */
  function sources(o: Partial<AccountSetupSources> = {}) {
    const asked: string[] = [];
    const count = <A extends unknown[], R>(name: string, fn: (...a: A) => R) => (...a: A): R => {
      asked.push(name);
      return fn(...a);
    };
    const from: AccountSetupSources = {
      providers: count("providers", o.providers ?? (async () => [])),
      program: count("program", o.program ?? (() => null)),
      login: count("login", o.login ?? (() => false)),
      borrowable: count("borrowable", o.borrowable ?? (() => false)),
      asked: count("asked", o.asked ?? (async () => null)),
      antigravity: count("antigravity", o.antigravity ?? (() => false)),
    };
    return { from, asked };
  }
  const CLAUDE = "/opt/claude/bin/claude";

  test("a signed-in login's files decide: Claude Code isn't asked", async () => {
    const { from, asked } = sources({ program: () => CLAUDE, login: () => true });
    assert.deepEqual(await accountSetup(from), { connected: "yes", claude: { program: true, signedIn: true } });
    assert.equal(asked.includes("asked"), false);
    assert.equal(asked.includes("borrowable"), false);
  });

  test("a page whose chats run only on reserved logins, none signed in: nothing is claimed and nobody is asked", async () => {
    const { from, asked } = sources({ program: () => CLAUDE, login: () => null });
    assert.deepEqual(await accountSetup(from), { connected: "unknown", claude: { program: true, signedIn: null } });
    assert.equal(asked.includes("asked"), false);
  });

  test("a login of the pool this device can borrow counts as signed in", async () => {
    const { from, asked } = sources({ program: () => CLAUDE, borrowable: () => true });
    assert.equal((await accountSetup(from)).claude.signedIn, true);
    assert.equal(asked.includes("asked"), false);
  });

  test("no login's files and nothing to borrow: Claude Code is asked, with the program found, and its answer stands", async () => {
    for (const answer of [true, false, null]) {
      const programs: string[] = [];
      const { from } = sources({ program: () => CLAUDE, asked: async (p) => (programs.push(p), answer) });
      assert.equal((await accountSetup(from)).claude.signedIn, answer, String(answer));
      assert.deepEqual(programs, [CLAUDE]);
    }
    const { from } = sources({ program: () => CLAUDE, asked: () => Promise.reject(new Error("crashed")) });
    assert.equal((await accountSetup(from)).claude.signedIn, null, "a failed ask says nothing");
  });

  test("no program: signed out, and nothing is asked", async () => {
    const { from, asked } = sources();
    assert.deepEqual(await accountSetup(from), { connected: "no", claude: { program: false, signedIn: false } });
    assert.equal(asked.includes("asked"), false);
  });

  test("a source that throws reads as no answer: a login read or the pool as none, the provider list and Antigravity as unknown", async () => {
    const boom = () => {
      throw new Error("unreadable");
    };
    assert.equal((await accountSetup(sources({ login: boom, borrowable: boom }).from)).connected, "no");
    assert.equal((await accountSetup(sources({ providers: () => Promise.reject(new Error("pi")) }).from)).connected, "unknown");
    assert.equal((await accountSetup(sources({ providers: async () => null }).from)).connected, "unknown");
    assert.equal((await accountSetup(sources({ antigravity: boom }).from)).connected, "unknown");
  });

  test("the program is looked up at each read: one installed meanwhile counts with no restart", async () => {
    let installed: string | null = null;
    const { from } = sources({ program: () => installed, asked: async () => true });
    assert.equal((await accountSetup(from)).claude.program, false);
    installed = CLAUDE;
    assert.deepEqual((await accountSetup(from)).claude, { program: true, signedIn: true });
  });
});

describe("claudeLoginHere: a login a chat of this page runs on", () => {
  const A = "l-0000000a";
  let n = 0;
  /** A fresh agent dir and Claude Code directory; `signedIn` lists the logins whose files hold a token. */
  function place(o: { signedIn: string[]; added?: string[]; reservations?: unknown }) {
    const base = join(scratchAgentDir, `here-${++n}`);
    const agentDir = join(base, "agent");
    const claudeDir = join(base, "claude");
    mkdirSync(agentDir, { recursive: true });
    mkdirSync(claudeDir, { recursive: true });
    const token = (dir: string) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
    };
    if (o.signedIn.includes("default")) token(claudeDir);
    const added = o.added ?? [];
    if (added.length) {
      writeAccounts(agentDir, { version: 1, logins: added.map((id) => ({ id, addedAt: 1, enabled: true, device: "local", identity: null })), devices: { local: { order: [...added, "default"] } } });
      for (const id of added) if (o.signedIn.includes(id)) token(join(agentDir, "claude-accounts", id));
    }
    if (o.reservations !== undefined) writeFileSync(reservationsPath(agentDir), typeof o.reservations === "string" ? o.reservations : JSON.stringify(o.reservations));
    return claudeLoginHere(agentDir, { HOME: base, CLAUDE_CONFIG_DIR: claudeDir });
  }
  const record = (operatorIn: boolean) => ({
    version: 1,
    on: true,
    texts: {},
    groups: [{ id: "g1", label: "Team", callers: operatorIn ? ["operator"] : ["peer:other"] }],
    reserved: { claude: { [A]: "g1" } },
  });

  test("no reservations: Claude Code's own login or an added one, signed in, counts; none signed in is false", () => {
    assert.equal(place({ signedIn: ["default"] }), true);
    assert.equal(place({ signedIn: [A], added: [A] }), true);
    assert.equal(place({ signedIn: [], added: [A] }), false);
  });

  test("reservations that can't be read: every chat is refused, so nothing is claimed", () => {
    assert.equal(place({ signedIn: ["default"], reservations: "{not json" }), null);
  });

  test("a login reserved for a group this page isn't in doesn't count", () => {
    assert.equal(place({ signedIn: [A], added: [A], reservations: record(false) }), false);
    assert.equal(place({ signedIn: ["default", A], added: [A], reservations: record(false) }), true, "Claude Code's own login still does");
  });

  test("this page's chats run only on its group's logins: one signed in counts; none signed in claims nothing, Claude Code's own included", () => {
    assert.equal(place({ signedIn: [A], added: [A], reservations: record(true) }), true);
    assert.equal(place({ signedIn: ["default"], added: [A], reservations: record(true) }), null);
  });
});

describe("antigravitySignedIn: what Antigravity last said", () => {
  const NOW = 1_000_000_000;
  const info = (o: Partial<AntigravityInfo>): AntigravityInfo => ({ enabled: true, status: null, usage: null, checking: false, ...o });
  /** The answer, and whether agy was asked again. */
  const said = (i: AntigravityInfo) => {
    let asks = 0;
    const answer = antigravitySignedIn(i, () => asks++, NOW);
    return [answer, asks] as const;
  };

  test("switched off is false and never asks", () => {
    assert.deepEqual(said(info({ enabled: false, status: { state: "off" } })), [false, 0]);
  });

  test("signed in is true and isn't asked again", () => {
    assert.deepEqual(said(info({ status: { state: "signed-in", checkedAt: 0 } })), [true, 0]);
  });

  test("not signed in is false, asked again once its answer is a minute old so a sign-in in agy shows", () => {
    assert.deepEqual(said(info({ status: { state: "not-signed-in", checkedAt: NOW - 59_999 } })), [false, 0]);
    assert.deepEqual(said(info({ status: { state: "not-signed-in", checkedAt: NOW - 60_000 } })), [false, 1]);
    assert.deepEqual(said(info({ status: { state: "not-installed", checkedAt: NOW - 60_000 } })), [false, 1]);
    assert.deepEqual(said(info({ checking: true, status: { state: "not-signed-in", checkedAt: 0 } })), [false, 0], "never over a running check");
  });

  test("no answer yet, or an error: unknown, and asked", () => {
    assert.deepEqual(said(info({ status: null })), [null, 1]);
    assert.deepEqual(said(info({ status: { state: "error", reason: "x", checkedAt: 0 } })), [null, 1]);
  });
});
