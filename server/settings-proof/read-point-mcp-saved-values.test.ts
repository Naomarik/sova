// An MCP server's saved secrets, one read point (rule R3, the template of read-point-decisions-key.test.ts): the
// value a start fills in comes from server/mcp/saved-values.ts mcpSecretInForce; secretValue (what a start fills),
// readSecret and hasSecret (what is saved, the row's "saved") and secretValues (what an error line scrubs) answer
// through the same read. Generated over sample values: save A through the row's writer, read; save B, read; rewrite
// the file by hand, in place, keeping its time, size and inode, read; through the read point, each of those readers
// and a project server's start (readyToRun). A value cached anywhere on the path fails at the second save or the
// hand edit. Then a computer entry's environment variable, inherited while nothing is saved and never by a project's
// server; and the scans over every form of import: only the owner opens the folder's files, and only a place the
// declaration names, the row (which shows only whether one is saved) or the row's writes reach the owner.
// The values are secrets: no assertion compares or prints one. Each read is reduced to which sample it is (its index)
// and why.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { readsThrough } from "./read-point-picks.test.helper";
import { hasSecret, mcpSecretInForce, mcpSecretsDir, readSecret, removeSecret, saveSecret, secretValue, secretValues, withoutSecrets } from "../mcp/saved-values";
import { normalizeEntry } from "../mcp/config";
import { versionOf } from "../mcp/fingerprint";
import { approve } from "../mcp/trust";
import { readyToRun, secretNames } from "../mcp/resolve";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "mcp-secrets");
const ID = "mcp-servers.secrets";
/** Sample values, all one length, so a hand edit to any of them fits the file another wrote. */
const VALUES = ["sample-mcp-value-aaaaaaaaaaaa", "sample-mcp-value-bbbbbbbbbbbb", "sample-mcp-value-cccccccccccc"] as const;
/** Which sample a value is (-1: another; null: none). Never the value itself. */
const which = (v: string | undefined | null) => (v ? VALUES.indexOf(v as (typeof VALUES)[number]) : null);

// A project's server that names one secret, approved, so a start fills it from what is saved.
const dir = join(scratchAgentDir, "checkout-mcp-secrets");
mkdirSync(dir, { recursive: true });
const RAW = { command: "c", env: { T: "${PROJECT_TOKEN}" } };
writeFileSync(join(dir, ".mcp.json"), JSON.stringify({ mcpServers: { s: RAW } }));
const project = { kind: "project", projectId: "read-point", checkout: dir } as const;
approve(project, "s", versionOf(normalizeEntry("s", RAW, "project"), dir));
const computer = { kind: "computer" } as const;

/** The project server's one saved file (the folder holds no other of that name). */
function projectFile(): string {
  const mine = readdirSync(mcpSecretsDir()).filter((n) => n.endsWith(".PROJECT_TOKEN"));
  assert.equal(mine.length, 1, "one saved file for the project's secret");
  return join(mcpSecretsDir(), mine[0]!);
}

/** Each way the value is read, reduced to which sample and why. */
function reads() {
  const s = mcpSecretInForce(project, "s", "PROJECT_TOKEN")[ID];
  const start = readyToRun(project, "s");
  return {
    mcpSecretInForce: { is: which(s.value), why: s.why, stored: which(s.stored) },
    secretValue: which(secretValue(project, "s", "PROJECT_TOKEN")),
    readSecret: which(readSecret(project, "s", "PROJECT_TOKEN")),
    "the row (hasSecret)": hasSecret(project, "s", "PROJECT_TOKEN"),
    "a start (readyToRun)": start.ok ? which(start.entry.env?.T) : start.reason,
    "an error line's scrub (secretValues)": VALUES.findIndex((v) => withoutSecrets(v, secretValues(project, "s")) === "[secret]"),
  };
}
const saved = (i: number) => ({
  mcpSecretInForce: { is: i, why: "stored", stored: i },
  secretValue: i,
  readSecret: i,
  "the row (hasSecret)": true,
  "a start (readyToRun)": i,
  "an error line's scrub (secretValues)": i,
});

describe("an MCP secret's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the secret", () => {
    assert.equal((STORES["mcp-secrets"] as Store).owner, "server/mcp/saved-values.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.secret, "the value is declared a secret");
  });

  for (const [a, b] of pairs(VALUES.map((_, i) => i)))
    test(`save value ${a}, save value ${b}, edit by hand back to value ${a}`, () => {
      saveSecret(project, "s", "PROJECT_TOKEN", VALUES[a]!);
      assert.deepEqual(reads(), saved(a), "after the first save");
      saveSecret(project, "s", "PROJECT_TOKEN", VALUES[b]!);
      const edited = handEdit(projectFile(), { text: () => VALUES[a]! }, reads);
      assert.deepEqual(edited.before, saved(b), "after the second save");
      assert.deepEqual(edited.after, saved(a), "after the hand edit");
    });
});

describe("an MCP secret's read point says what is stored, what is in force and why", () => {
  const e = normalizeEntry("c", { command: "c", env: { T: "${COMPUTER_TOKEN}" } }, "computer");
  const standing = (owner: typeof computer | typeof project, env: NodeJS.ProcessEnv) => {
    const s = mcpSecretInForce(owner, "c", "COMPUTER_TOKEN", env)[ID];
    return { is: which(s.value), why: s.why, stored: which(s.stored), from: s.from ?? null, fills: which(secretValue(owner, "c", "COMPUTER_TOKEN", env)), asks: secretNames(owner, e, env).includes("COMPUTER_TOKEN") };
  };

  test("a computer entry inherits the environment's variable while nothing is saved; a saved value stands over it", () => {
    removeSecret(computer, "c", "COMPUTER_TOKEN");
    const env = { COMPUTER_TOKEN: VALUES[2] };
    assert.deepEqual(standing(computer, env), { is: 2, why: "inherited", stored: null, from: "COMPUTER_TOKEN", fills: 2, asks: false });
    saveSecret(computer, "c", "COMPUTER_TOKEN", VALUES[0]);
    assert.deepEqual(standing(computer, env), { is: 0, why: "stored", stored: 0, from: null, fills: 0, asks: true });
    removeSecret(computer, "c", "COMPUTER_TOKEN");
    assert.deepEqual(standing(computer, {}), { is: null, why: "default", stored: null, from: null, fills: null, asks: true });
  });

  test("a project's server never takes the environment's variable", () => {
    removeSecret(project, "c", "COMPUTER_TOKEN");
    assert.deepEqual(standing(project, { COMPUTER_TOKEN: VALUES[1] }), { is: null, why: "default", stored: null, from: null, fills: null, asks: true });
    removeSecret(project, "s", "PROJECT_TOKEN");
    const start = readyToRun(project, "s", { PROJECT_TOKEN: VALUES[1] });
    assert.deepEqual(start.ok ? { ok: true, fills: which(start.entry.env?.T) } : start, { ok: false, how: "failed", reason: "PROJECT_TOKEN isn't saved yet" });
  });

  test("an empty saved value is saved: it stands over the variable", () => {
    saveSecret(computer, "c", "COMPUTER_TOKEN", "");
    const s = mcpSecretInForce(computer, "c", "COMPUTER_TOKEN", { COMPUTER_TOKEN: VALUES[1] })[ID];
    assert.deepEqual({ why: s.why, empty: s.value === "" && s.stored === "" }, { why: "stored", empty: true });
    removeSecret(computer, "c", "COMPUTER_TOKEN");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/mcp/saved-values.ts";
const OWNER_MODULE = "server/mcp/saved-values";
/** The read point and the readers built on it. */
const READ_POINT = ["mcpSecretInForce", "secretValue", "readSecret", "hasSecret", "secretValues"];
/** What any module may take from the owner beside the read point: the scrub over values it was given, types. */
const ANY = ["withoutSecrets", "McpSecretInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/mcp/routes.ts": { names: ["saveSecret", "removeSecret", "removeServerSecrets"], why: "the row's own Save Secret, Remove and the server's Remove" },
};
/** Product modules that name the secrets' folder outside the owner, and why none of them acts on a value. */
const NAMES_FOLDER: Record<string, string> = {
  "server/overseer-redact.ts": "the Overseer's redactor reads every secret file to scrub it from what the Overseer reads; it never uses a value",
  "pi-config/extensions/sandbox/backends/darwin-seatbelt.ts": "the sandbox denies a chat's commands the folder; it reads nothing",
  "pi-config/extensions/sandbox/backends/linux-bwrap.ts": "the sandbox denies a chat's commands the folder; it reads nothing",
};
/** Callers that only show whether a value is saved, or scrub with what is saved, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/mcp/rows.ts": "the row shows only whether each secret is saved, and scrubs the saved values out of its error lines",
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));

describe("an MCP secret has one read point", () => {
  test("only the owner reaches the owner's readers or opens the folder's files", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read a saved MCP secret through server/mcp/saved-values.ts mcpSecretInForce or the readers built on it");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const folder = /["'`]secrets["'`]\s*,\s*["'`]mcp["'`]|["'`/]secrets\/mcp\b/;
    const naming = sources.filter((f) => f.path !== OWNER && folder.test(f.text) && !f.path.startsWith("shared/settings/")).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FOLDER[m]), [], "only the owner opens <state root>/secrets/mcp");
    for (const m of Object.keys(NAMES_FOLDER)) assert.ok(naming.includes(m), `${m} still names the folder`);
    assert.ok(folder.test(sources.find((f) => f.path === OWNER)!.text), "the folder scan finds the owner's own");
  });

  test("every caller of the read point is a place the declaration names, or the row", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an MCP secret is one of its places: add it to the follower's by");
    for (const m of ["server/mcp/resolve.ts", "server/harness/pi/mcp.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads an MCP secret is one of its places");
  });
});
