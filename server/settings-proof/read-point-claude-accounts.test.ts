// Settings → Accounts' Claude logins registry (`claude-accounts` store, <agent dir>/claude-accounts.json), one read
// point (rule R3, the template of read-point-session-titles.test.ts): accounts.claude-logins and accounts.claude-order in
// force come from pi-config/extensions/claude-code/accounts.ts claudeAccountsInForce, read afresh at every call, and
// readAccounts and ClaudeLogins.accounts() (the owner readers every place uses) answer through the same strict
// whole-file read. The owner is pi-config's (self-contained: built-ins and its own siblings only). Generated per
// setting: save through the owner's writer (writeAccounts), read; save another, read; rewrite the file by hand, in
// place, keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the
// hand edit. Then what is stored and why: absent, unreadable and malformed files (not JSON, another version, bad
// records or devices) hold the defaults; a valid file, empty lists included, is stored; each directory's file is its
// own. Then the scans over every form of import: only the owner opens claude-accounts.json (the self-contained
// builtin-profiles path and a watcher naming credential files are named with why), and every caller of the read side is
// a place a declaration names or a named exemption, each setting being one it is a place of. The connected-accounts
// reader in pi-config (builtin-profiles readAccountsAt) answers through claudeAccountsInForce, so its callers are held
// to the same places beside the owner's.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import {
  ClaudeLogins,
  claudeAccountsInForce,
  readAccounts,
  writeAccounts,
  type ClaudeAccountsFile,
  type ClaudeAccountsInForce,
  type ClaudeDeviceEntry,
  type ClaudeLoginRecord,
} from "../../pi-config/extensions/claude-code/accounts.ts";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { reachableBody } from "./function-body.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof ClaudeAccountsInForce;
const ID_LOGINS = "accounts.claude-logins";
const ID_ORDER = "accounts.claude-order";
const IDS = [ID_LOGINS, ID_ORDER] as const;
const FIELD: Record<Id, "logins" | "devices"> = { [ID_LOGINS]: "logins", [ID_ORDER]: "devices" };
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "claude-accounts");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-ca-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const FILE = (dir: string) => join(dir, "claude-accounts.json");

const LOGIN_A: ClaudeLoginRecord = { id: "l-0000000a", addedAt: 1, enabled: true, device: null, identity: null };
const LOGIN_B: ClaudeLoginRecord = { id: "l-0000000b", label: "Work", addedAt: 2, enabled: false, device: "local", identity: { email: "a@b.c", plan: "pro" } };
const LOGIN_VALUES: ClaudeLoginRecord[][] = [[], [LOGIN_A], [LOGIN_A, LOGIN_B]];
const DEVICES_A: Record<string, ClaudeDeviceEntry> = {};
const DEVICES_B: Record<string, ClaudeDeviceEntry> = { local: { order: ["default"] } };
const DEVICES_C: Record<string, ClaudeDeviceEntry> = { local: { order: ["l-0000000a", "default"], defaultEnabled: false }, "dev-2": { order: [] } };
const DEVICE_VALUES: Record<string, ClaudeDeviceEntry>[] = [DEVICES_A, DEVICES_B, DEVICES_C];

/** Save the whole registry through the owner's writer, with one field changed and the other empty. */
function save(dir: string, field: "logins" | "devices", v: unknown): void {
  const value: ClaudeAccountsFile = { version: 1, logins: field === "logins" ? (v as ClaudeLoginRecord[]) : [], devices: field === "devices" ? (v as Record<string, ClaudeDeviceEntry>) : {} };
  writeAccounts(dir, value);
}

/** Each way the setting is read: the read point, readAccounts and ClaudeLogins.accounts(). */
function reads(dir: string, id: Id) {
  const p = claudeAccountsInForce(dir)[id];
  const read = readAccounts(dir);
  const accounts = new ClaudeLogins({ agentDir: dir }).accounts();
  return {
    claudeAccountsInForce: { value: p.value, why: p.why, stored: p.stored },
    "readAccounts (the registry)": read.state === "ok" ? read.value[FIELD[id]] : read.state,
    "ClaudeLogins.accounts()": accounts[FIELD[id]],
  };
}
const all = (v: unknown) => ({
  claudeAccountsInForce: { value: v, why: "stored", stored: v },
  "readAccounts (the registry)": v,
  "ClaudeLogins.accounts()": v,
});

describe("the Claude logins registry's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in FIELD", () => {
    assert.equal((STORES["claude-accounts"] as Store).owner, "pi-config/extensions/claude-code/accounts.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new claude-accounts setting needs its field in claudeAccountsInForce and FIELD here");
  });

  for (const [a, b] of pairs(LOGIN_VALUES))
    test(`${ID_LOGINS}: save ${JSON.stringify(a.map((l) => l.id))}, save ${JSON.stringify(b.map((l) => l.id))}, edit by hand back`, () => {
      const dir = freshDir();
      save(dir, "logins", a);
      assert.deepEqual(reads(dir, ID_LOGINS), all(a), "after the first save");
      save(dir, "logins", b);
      writeFileSync(FILE(dir), `${readFileSync(FILE(dir), "utf8")}${" ".repeat(1024)}`);
      const edited = handEdit(FILE(dir), (doc) => ({ ...doc, logins: a }), () => reads(dir, ID_LOGINS));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  for (const [a, b] of pairs(DEVICE_VALUES))
    test(`${ID_ORDER}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back`, () => {
      const dir = freshDir();
      save(dir, "devices", a);
      assert.deepEqual(reads(dir, ID_ORDER), all(a), "after the first save");
      save(dir, "devices", b);
      writeFileSync(FILE(dir), `${readFileSync(FILE(dir), "utf8")}${" ".repeat(1024)}`);
      const edited = handEdit(FILE(dir), (doc) => ({ ...doc, devices: a }), () => reads(dir, ID_ORDER));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  test("both settings live in one file: saving one keeps the other, and the next read sees both", () => {
    const dir = freshDir();
    writeAccounts(dir, { version: 1, logins: [LOGIN_A], devices: DEVICES_B });
    writeAccounts(dir, { version: 1, logins: [LOGIN_A, LOGIN_B], devices: DEVICES_B });
    assert.deepEqual(claudeAccountsInForce(dir)[ID_ORDER].value, DEVICES_B, "the other setting is kept");
    writeAccounts(dir, { version: 1, logins: [LOGIN_A, LOGIN_B], devices: DEVICES_C });
    assert.deepEqual(claudeAccountsInForce(dir)[ID_LOGINS].value, [LOGIN_A, LOGIN_B], "and survives the other save");
    assert.deepEqual(claudeAccountsInForce(dir)[ID_ORDER].value, DEVICES_C);
  });
});

describe("the Claude logins registry's read point says what is stored and why", () => {
  test("absent, unreadable and malformed files hold the defaults; a valid file, empty lists included, is stored", () => {
    const dir = freshDir();
    const defaults = {
      [ID_LOGINS]: { value: [], why: "default", stored: undefined },
      [ID_ORDER]: { value: {}, why: "default", stored: undefined },
    };
    assert.deepEqual(claudeAccountsInForce(dir), defaults);
    assert.equal(readAccounts(dir).state, "absent");
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      "3",
      JSON.stringify({ version: 2, logins: [], devices: {} }),
      JSON.stringify({ version: 1, logins: "x", devices: {} }),
      JSON.stringify({ version: 1, logins: [{ id: "bad", addedAt: 1, enabled: true, device: null, identity: null }], devices: {} }),
      JSON.stringify({ version: 1, logins: [], devices: { "Bad Device": { order: [] } } }),
      JSON.stringify({ version: 1, logins: [], devices: {}, extra: 1 }),
    ]) {
      writeFileSync(FILE(dir), text);
      assert.deepEqual(claudeAccountsInForce(dir), defaults, text);
      const read = readAccounts(dir);
      assert.equal(read.state, "malformed", text);
      assert.ok(read.errors!.length > 0, text);
    }
    writeFileSync(FILE(dir), JSON.stringify({ version: 1, logins: [], devices: {} }));
    assert.deepEqual(claudeAccountsInForce(dir), {
      [ID_LOGINS]: { value: [], why: "stored", stored: [] },
      [ID_ORDER]: { value: {}, why: "stored", stored: {} },
    });
    assert.deepEqual(readAccounts(dir).value, { version: 1, logins: [], devices: {} });
    assert.deepEqual(new ClaudeLogins({ agentDir: dir }).accounts(), { version: 1, logins: [], devices: {} });
  });

  test("each directory's registry is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    writeAccounts(one, { version: 1, logins: [LOGIN_A], devices: DEVICES_B });
    assert.deepEqual(claudeAccountsInForce(one)[ID_LOGINS].value, [LOGIN_A]);
    assert.deepEqual(claudeAccountsInForce(two), {
      [ID_LOGINS]: { value: [], why: "default", stored: undefined },
      [ID_ORDER]: { value: {}, why: "default", stored: undefined },
    });
    writeAccounts(two, { version: 1, logins: [LOGIN_B], devices: DEVICES_C });
    assert.deepEqual(claudeAccountsInForce(two)[ID_LOGINS].value, [LOGIN_B]);
    assert.deepEqual(claudeAccountsInForce(one)[ID_LOGINS].value, [LOGIN_A], "another directory doesn't change the first");
    writeFileSync(FILE(one), JSON.stringify({ version: 1, logins: [], devices: {} }));
    assert.deepEqual(claudeAccountsInForce(one)[ID_LOGINS].value, [], "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "pi-config/extensions/claude-code/accounts.ts";
const OWNER_MODULE = "pi-config/extensions/claude-code/accounts";
/** The read point and the owner's registry readers that answer through the same whole-file read. */
const READ_POINT = ["claudeAccountsInForce", "readAccounts", "ClaudeLogins", "hostLogins", "loginEnabled", "deviceEntry", "deviceOrder"];
/** What any module may take from the owner beside the read point: types, paths, helpers and the registry's writers. */
const ANY = [
  "ACCOUNTS_DIR_NAME", "ACCOUNTS_FILE_NAME", "CLAUDE_LOGIN_ENTRY", "ClaudeAccountFailure", "ClaudeAccountsFile", "ClaudeLoginChoice",
  "ClaudeLoginContext", "ClaudeLoginEntry", "ClaudeLoginIdentity", "ClaudeLoginPreference", "ClaudeLoginSwitch", "DEFAULT_LOGIN_ID",
  "LOCAL_DEVICE_ID", "LOGIN_CONTEXT_ENV", "LeavingReason", "LoginGoneCause", "LoginUser", "NO_LOGIN_ID", "PICKS_DIR_NAME",
  "UNKNOWN_LOGIN_NAME", "accountsStatePath", "assignedHere", "causeText", "claudeBaseEnv", "claudeConfigDirEnv", "claudeJsonPath",
  "clearLeaving", "clearLoginPick", "clearStanding", "credentialsMtime", "defaultAgentDir", "defaultClaudeDir", "ensureLoginDir",
  "groupByAccount", "heldHere", "includesFable", "isLoginId", "legacyLoginEntries", "loginContextFromEnv", "loginDir", "loginEntryFor",
  "loginNoteText", "manualSwitchText", "markLeaving", "movedText", "newLoginId", "pidAlive", "planLabel", "poolActive", "poolAgentAlive",
  "poolAgentPath", "preferenceText", "readAccountsState", "readIdentityFile", "readIdentityFromStatus", "readLeaving", "readLoginPicks",
  "readLoginUse", "readPlanFile", "readWants", "readiness", "recordedLogin", "recordedLoginDevice", "reservedText", "switchText",
  "thisDeviceId", "updateAccounts", "writeAccounts", "writeGiveBack",
];
/** Modules that may take the whole module: types only (a dynamic import in a type) or the Claude path helper. */
const PER: Record<string, { names: string[]; why: string }> = {
  "pi-config/extensions/claude-code/provider/types.ts": { names: ["*"], why: "type-only references to ClaudeLoginEntry and ClaudeLoginChoice (import(\"../accounts.ts\").Type)" },
  "server/session-setup.ts": { names: ["*"], why: "dynamic import of defaultClaudeDir (the Claude directory path), never the registry" },
};
/** Product modules that name claude-accounts.json outside the owner, and why none of them opens the registry behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "pi-config/extensions/subagents/builtin-profiles.ts": "pi-config stays self-contained: builds the registry path for AccountPaths and the connected-accounts memo's stamp; reads the registry through claudeAccountsInForce (readAccountsAt), whose callers this test scans beside the owner's",
  "server/decide-availability.ts": "watches credential file names for a change; never opens or parses the registry",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that take a name of the read side without reading the registry. */
const NOT_READERS: Record<string, string> = {
  "pi-config/extensions/claude-code/provider/login-command.ts": "imports ClaudeLogins as a type only (a parameter type); reads no account",
  "pi-config/extensions/claude-code/provider/types.ts": "type-only references; reads nothing",
  "server/claude-pool/pool-test-fixtures.ts": "the pool's test fixtures module, loaded by integration tests only; never run by Sova",
  "server/session-setup.ts": "dynamic import of defaultClaudeDir (a path helper); reads no account",
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "claude-accounts");
const places = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
/** The extension's connected-accounts reader answers through the owner's read point; its callers follow the registry too. */
const EXT_MODULE = "pi-config/extensions/subagents/builtin-profiles";
const EXT_READS = ["readAccountsAt"];
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...importersOf(sources, EXT_MODULE, EXT_READS)])].filter((m) => m !== OWNER).sort();
/** Every read of the read point answers both settings (the logins list and the device order in the same file); readAccountsAt reads which added logins are signed in (the logins list only). */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  ...Object.fromEntries(READ_POINT.map((n) => [n, () => IDS])),
  readAccountsAt: () => [ID_LOGINS],
};

describe("the Claude logins registry has one read point", () => {
  test("only the owner reaches the owner's readers or opens claude-accounts.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Claude logins registry through pi-config/extensions/claude-code/accounts.ts claudeAccountsInForce or readAccounts");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?claude-accounts\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens claude-accounts.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or a named non-reader", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !places.has(m) && !NOT_READERS[m]), [], "a module that follows the Claude logins registry is one of its places: add it to the follower's by or an action's effects");
    for (const m of [
      "pi-config/extensions/claude-code/provider/index.ts",
      "pi-config/extensions/subagents/builtin-profiles.ts",
      "pi-config/extensions/topic-outline/summarizers/claude-cli.ts",
      "pi-config/extensions/usage-status/index.ts",
      "pi-config/extensions/usage-status/fetch.ts",
      "server/account-setup.ts",
      "server/claude-accounts.ts",
      "server/claude-handover.ts",
      "server/claude-login-known.ts",
      "server/claude-login-names.ts",
      "server/claude-login-state.ts",
      "server/claude-pool/agent.ts",
      "server/transport/agent-wire.ts",
      "server/web/depth.ts",
    ])
      assert.ok(found.includes(m), `${m} calls the read point`);
    assert.ok(importersOf(sources, EXT_MODULE, EXT_READS).includes("server/account-setup.ts"), "the scan follows readAccountsAt's callers beside the owner's");
  });

  test("the extension's connected-accounts reader answers the registry through claudeAccountsInForce, with no private parse beside it", () => {
    const file = sources.find((f) => f.path === "pi-config/extensions/subagents/builtin-profiles.ts")!;
    const body = reachableBody(file.text, "readAccountsAt", ["claudeAccountsInForce", "claudeFableKnown"]);
    assert.match(body, /claudeAccountsInForce\(/, "readAccountsAt reads the registry through claudeAccountsInForce, never parsing the file itself");
    assert.ok(!/\bp\.claudeAccounts\b/.test(body), `readAccountsAt opens no private registry path (AccountPaths.claudeAccounts) beside the read point:\n${body}`);
    assert.ok(!/claude-accounts\.json/.test(body), `readAccountsAt opens no private registry file beside the read point:\n${body}`);
    assert.ok(!/\breadAccounts\s*\(/.test(body), `readAccountsAt takes added logins through claudeAccountsInForce, not a second readAccounts call:\n${body}`);
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers()
      .filter((m) => !NOT_READERS[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE || i.from === EXT_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !places.has(m))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the Claude logins registry is one of its places");
  });
});
