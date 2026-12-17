// Run: npx tsx --test server/claude-accounts.test.ts (or pnpm test). Writes only under a mkdtemp
// dir; the `claude` it would run is scripts/fake-claude.mjs, which never contacts Anthropic.
// The login flows, which drive the fake `claude` as a child process, are in claude-accounts.integration.test.ts.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import { ClaudeAccountsService, signInUrl } from "./claude-accounts";
import { normalizeEntry } from "./transcript";
import { setNoteLogins } from "./claude-login-names";
import { ClaudeLogins, writeAccounts } from "../pi-config/extensions/claude-code/accounts.ts";
import { rowFor } from "./wire-rows";
import type { ClaudeAccountsInfo } from "../shared/protocol";
import { CLAUDE_INSTALL_COMMAND, CLAUDE_MISSING } from "../shared/account-setup";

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

describe("Settings → Accounts service", () => {
  test("lists only default with no registry", () => {
    const { svc } = service();
    const i = svc.info();
    assert.deepEqual(i.device, { id: "local", label: "This device" });
    assert.deepEqual(i.logins.map((l) => l.id), ["default"]);
    assert.equal(i.flow, null);
  });

  test("a malformed registry is reported and never overwritten", async () => {
    const { svc, agentDir } = service();
    writeFileSync(join(agentDir, "claude-accounts.json"), "{nope");
    const i = svc.info();
    assert.match(i.error ?? "", /not JSON/);
    assert.deepEqual(i.logins.map((l) => l.id), ["default"]);
    assert.equal((await svc.startFlow()).status, 409);
    assert.equal(svc.patch("default", { enabled: false }).status, 409);
    assert.equal(readFileSync(join(agentDir, "claude-accounts.json"), "utf8"), "{nope");
  });

  test("Add Login with no Claude program here: a 409 saying so and how to install it, and nothing is made", async (t) => {
    const base = join(root, `case-${++n}`);
    const agentDir = join(base, "agent");
    mkdirSync(agentDir, { recursive: true });
    const emptyPath = join(base, "empty-path");
    mkdirSync(emptyPath);
    // The program is looked up on the server's own PATH (claudeExecutable), where the runner's stand-in is.
    const path = process.env.PATH;
    process.env.PATH = emptyPath;
    t.after(() => (process.env.PATH = path));
    const svc = new ClaudeAccountsService({ agentDir, env: { PATH: emptyPath, HOME: base, PI_CODING_AGENT_DIR: agentDir } as NodeJS.ProcessEnv });
    const r = await svc.startFlow();
    assert.deepEqual(r, { status: 409, body: { error: `${CLAUDE_MISSING} Run this in a terminal, then try again: ${CLAUDE_INSTALL_COMMAND}` } });
    assert.deepEqual(readdirSync(agentDir), [], "no login directory, no registry");
    assert.equal(svc.info().flow, null);
  });
});

test("the sign-in URL is read after \"visit:\" on the same line or the next, once it is whole", () => {
  const url = "https://claude.example.invalid/oauth/authorize?code=true&x=1";
  assert.equal(signInUrl(`Opening browser to sign in…\nIf the browser didn't open, visit: ${url}\nPaste code here if prompted > `), url, "older CLIs: one line");
  assert.equal(signInUrl(`Opening browser to sign in…\nIf the browser didn't open, visit:\n${url}\nPaste code here if prompted > `), url, "Claude Code 2.1: the next line");
  assert.equal(signInUrl(`If the browser didn't open, visit:\n${url.slice(0, 30)}`), undefined, "a URL cut by a chunk boundary is not taken");
  assert.equal(signInUrl("Opening browser to sign in…\n"), undefined);
});

test("a sign-in URL printed as a clickable terminal link (OSC 8) or in colour reads as its plain text", () => {
  const url = "https://claude.example.invalid/oauth/authorize?code=true&x=1";
  const link = (end: string) => `\x1b]8;;${url}${end}${url}\x1b]8;;${end}`;
  assert.equal(signInUrl(`Opening browser to sign in…\nIf the browser didn't open, visit:\n\x1b]8;;${url}\x07${url}\x1b]8;;\x07\nPaste code here if prompted > `), url, "Claude Code 2.1.332 with TERM_PROGRAM=iTerm.app: OSC 8 ended by BEL, on the next line");
  assert.equal(signInUrl(`If the browser didn't open, visit: ${link("\x07")}\nPaste code here if prompted > `), url, "OSC 8 ended by BEL, on the same line");
  assert.equal(signInUrl(`If the browser didn't open, visit:\n${link("\x1b\\")}\n`), url, "OSC 8 ended by ESC \\, on the next line");
  assert.equal(signInUrl(`If the browser didn't open, visit: \x1b[36m${url}\x1b[39m\n`), url, "colour codes around the URL");
  assert.equal(signInUrl(`If the browser didn't open, visit: \x1b]8;;${url}\x07${url.slice(0, 30)}`), undefined, "a link cut by a chunk boundary is not taken");
  assert.equal(signInUrl(`If the browser didn't open, visit: \x1b]8;;${url}\x07${url}\x1b]8;`), undefined, "nor one whose closing sequence is not yet out");
});

describe("claude-login entries in the transcript", () => {
  test("a switch is one info row with its notice, marked loginNote on both wires; the plain record renders nothing", () => {
    const text = "Claude: switched a@example.com → b@example.com (5h limit, resets 15:00)";
    const [row, ...rest] = normalizeEntry({ type: "custom", id: "e1", customType: "claude-login", data: { v: 1, login: "l-0000000b", from: "l-0000000a", reason: "limit", text } } as any);
    assert.equal(rest.length, 0);
    assert.equal(row?.kind, "info");
    assert.equal(row?.text, text);
    assert.equal(row?.loginNote, true, "the server marks the switch note (§app.claude-logins/switch-login)");
    const w2 = rowFor(row!, 2);
    assert.equal(w2.meta, undefined);
    assert.ok(w2.facts);
    assert.equal(w2.loginNote, true, "the mark survives wire 2, where facts replace meta");
    assert.deepEqual(normalizeEntry({ type: "custom", id: "e2", customType: "claude-login", data: { v: 1, login: "l-0000000a" } } as any), []);
  });

  test("a new chat's id-only entry is worded from this device's logins; one it doesn't know is named so (§app.claude-logins/login-ids)", () => {
    const { agentDir, claudeDir } = service();
    writeAccounts(agentDir, { version: 1, logins: [{ id: "l-0000000a", addedAt: 1, enabled: true, device: "local", label: "Work", identity: { accountUuid: "u1", email: "a@example.com" } }], devices: {} });
    setNoteLogins(new ClaudeLogins({ agentDir, env: { HOME: agentDir, CLAUDE_CONFIG_DIR: claudeDir } as NodeJS.ProcessEnv }));
    after(() => setNoteLogins(null));
    const row = (data: unknown) => normalizeEntry({ type: "custom", id: "e3", customType: "claude-login", data } as any)[0];
    const manual = row({ v: 1, login: "l-0000000a", from: "default", reason: "manual" });
    assert.equal(manual?.text, "Claude: switched default → Work (chosen by you)");
    assert.equal(manual?.loginNote, true);
    assert.equal(row({ v: 1, login: "l-0000000a", from: "l-0000dead", reason: "moved", cause: "left" })?.text,
      "Claude: switched a login not on this device → Work (a login not on this device left this device)");
    assert.equal(row({ v: 1, login: "l-0000000a", from: "default", fromLabel: "me@example.com", reason: "manual" }), undefined, "an older entry without text renders nothing, as before");
  });
});
