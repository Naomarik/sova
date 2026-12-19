// An MCP server's sign-in, one read point (rule R3, the template of read-point-decisions-key.test.ts): the sign-in in
// force comes from server/mcp/forget-sign-in.ts mcpSignInInForce, and hasSignIn (the row's read: whether a sign-in is
// kept) is that same read reduced to whether it is stored. pi's OAuth store writes the file on a sign-in (quirk P33),
// so the saves here are the test's own writes in pi's shape; the owner's writer forgetSignIn removes an entry.
// Generated over sample tokens, all one length: save A, read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read. A sign-in cached anywhere on the path fails at the second save or the hand
// edit. Then the file's edges: no file, unreadable text, a document that isn't an object, an entry without an address,
// a second server's sign-in kept apart, a file given as the argument. Then the scans over every form of import: only
// the owner opens the file, and only the row's read or a module the declaration names calls the read point.
// The sign-in is a secret: no assertion compares or prints one. Each read is reduced to which sample it is (its
// index), why, whether it is stored, and the row's boolean.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { normalizeEntry, type McpEntry } from "../mcp/config";
import { forgetSignIn, hasSignIn, mcpSignInInForce, type McpSignInInForce } from "../mcp/forget-sign-in";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "mcp-auth");
const ID = "mcp-servers.sign-ins";
/** Sample tokens, all one length, so a hand edit to any of them fits the file another wrote. */
const TOKENS = ["sample-sign-in-token-aaaaaaaaaaaa", "sample-sign-in-token-bbbbbbbbbbbb", "sample-sign-in-token-cccccccccccc"] as const;
/** Which sample a sign-in is (-1: another; null: none). Never the value itself. */
const which = (v: string | undefined | null): number | null => {
  if (v === undefined || v === null || v === "") return null;
  try {
    const j = JSON.parse(v) as { tokens?: { access_token?: unknown } };
    return TOKENS.indexOf(j?.tokens?.access_token as (typeof TOKENS)[number]);
  } catch {
    return -1;
  }
};

const URL_AT = "https://read-point.example/";
const OTHER_URL = "https://other.example/";
/** pi's keys for the two servers (quirk P33: namespace and URL as URL prints it). */
const KEY = "mcp__read_point_probe|https://read-point.example/";
const OTHER_KEY = "mcp__other_server|https://other.example/";
const PROBE: McpEntry = normalizeEntry("read-point-probe", { url: URL_AT }, "computer");
const OTHER: McpEntry = normalizeEntry("other-server", { url: OTHER_URL }, "computer");
const authFile = () => join(scratchAgentDir, "mcp-auth.json");
const entryOf = (i: number) => ({ serverUrl: URL_AT, tokens: { token_type: "Bearer", access_token: TOKENS[i]! } });
const otherOf = (i: number) => ({ serverUrl: OTHER_URL, tokens: { token_type: "Bearer", access_token: TOKENS[i]! } });

/** A sign-in saved as pi's store writes the file, with the probe's token from sample `i` and another server's from `other`. */
function saveSignIn(i: number, other = 0): void {
  writeFileSync(authFile(), `${JSON.stringify({ [KEY]: entryOf(i), [OTHER_KEY]: otherOf(other) }, null, 2)}\n`, { mode: 0o600 });
}

/** Each way the sign-in is read, reduced to which sample, why and whether it is stored. */
function reads() {
  const s = mcpSignInInForce(PROBE)[ID];
  const o = mcpSignInInForce(OTHER)[ID];
  return {
    mcpSignInInForce: { is: which(s.value), why: s.why, stored: which(s.stored) },
    "the row's read (hasSignIn)": hasSignIn(PROBE),
    "another server's": { is: which(o.value), why: o.why },
  };
}
const stored = (i: number, other = 0) => ({
  mcpSignInInForce: { is: i, why: "stored", stored: i },
  "the row's read (hasSignIn)": true,
  "another server's": { is: other, why: "stored" },
});
const none = (other: number | null = null) => ({
  mcpSignInInForce: { is: null, why: "default", stored: null },
  "the row's read (hasSignIn)": false,
  "another server's": other === null ? { is: null, why: "default" } : { is: other, why: "stored" },
});

describe("an MCP server's sign-in read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the sign-in", () => {
    assert.equal((STORES["mcp-auth"] as Store).owner, "server/mcp/forget-sign-in.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.secret, "the sign-in is declared a secret");
  });

  for (const [a, b] of pairs(TOKENS.map((_, i) => i)))
    test(`save sign-in ${a}, save sign-in ${b}, edit by hand back to sign-in ${a}`, () => {
      saveSignIn(a, 2);
      assert.deepEqual(reads(), stored(a, 2), "after the first save");
      saveSignIn(b, 2);
      const edited = handEdit(authFile(), (doc) => ({ ...doc, [KEY]: entryOf(a) }), reads);
      assert.deepEqual(edited.before, stored(b, 2), "after the second save");
      assert.deepEqual(edited.after, stored(a, 2), "after the hand edit");
    });

  test("the owner's writer forgetSignIn removes this server's entry alone, and writes nothing when there is none", () => {
    saveSignIn(0, 1);
    assert.deepEqual(reads(), stored(0, 1));
    forgetSignIn(PROBE);
    assert.deepEqual(reads(), none(1), "only this server's sign-in is gone");
    assert.equal(statSync(authFile()).mode & 0o777, 0o600, "the file pi's store keeps stays owner-only");
    const bytes = readFileSync(authFile(), "utf8");
    const inode = statSync(authFile()).ino;
    forgetSignIn(PROBE);
    forgetSignIn(normalizeEntry("elsewhere", { url: "https://nowhere.example/" }, "computer"));
    assert.ok(readFileSync(authFile(), "utf8") === bytes, "forgetting one that isn't there writes nothing");
    assert.equal(statSync(authFile()).ino, inode, "not even by rewriting the same bytes in place (S1)");
    assert.deepEqual(reads(), none(1));
  });

  test("S1: forgetting never overwrites a file it can't read or that isn't an object: same bytes and same inode", () => {
    for (const text of ["not json", "null", "3", "[]", '"text"']) {
      writeFileSync(authFile(), text);
      const before = statSync(authFile());
      forgetSignIn(PROBE);
      forgetSignIn(OTHER);
      forgetSignIn(normalizeEntry("elsewhere", { url: "https://nowhere.example/" }, "computer"));
      const after = statSync(authFile());
      assert.equal(readFileSync(authFile(), "utf8"), text, `the bytes stay for ${JSON.stringify(text)}`);
      assert.equal(after.ino, before.ino, `the inode stays for ${JSON.stringify(text)}`);
      assert.deepEqual(reads(), none(), `the read point holds no sign-in for ${JSON.stringify(text)}`);
    }
  });
});

describe("an MCP server's sign-in read point says what is stored, what is in force and why", () => {
  test("no file, unreadable text and a document that isn't an object hold no sign-in", () => {
    rmSync(authFile(), { force: true });
    assert.deepEqual(reads(), none());
    writeFileSync(authFile(), "not json");
    assert.deepEqual(reads(), none());
    for (const text of ["null", "[]", '"text"', "3"])
      for (const shape of [() => writeFileSync(authFile(), text)]) {
        shape();
        assert.deepEqual(reads(), none(), `a file holding ${JSON.stringify(text)}`);
      }
  });

  test("an address the entry names is part of pi's key; a command server never has a sign-in", () => {
    saveSignIn(0, 1);
    assert.equal(mcpSignInInForce({ name: "c", kind: "command" })[ID].why, "default");
    assert.equal(hasSignIn({ name: "read-point-probe", kind: "address", url: "not a url" }), false);
    assert.equal(mcpSignInInForce({ name: "read-point-probe", kind: "address", url: "not a url" })[ID].why, "default");
    assert.equal(mcpSignInInForce({ name: "read-point-probe", kind: "address", url: "https://read-point.example" })[ID].why, "stored", "the same address without its trailing slash is pi's key too");
    assert.equal(mcpSignInInForce({ name: "read-point-probe", kind: "address", url: "https://elsewhere.example/" })[ID].why, "default");
    assert.equal(hasSignIn({ name: "other-server", kind: "address", url: OTHER_URL }), true);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "mcp-auth-other.json");
    writeFileSync(other, JSON.stringify({ [KEY]: entryOf(1) }));
    const s = mcpSignInInForce(PROBE, other)[ID];
    assert.deepEqual({ is: which(s.value), why: s.why, stored: which(s.stored) }, { is: 1, why: "stored", stored: 1 });
    rmSync(other, { force: true });
    saveSignIn(0, 2);
    assert.equal(mcpSignInInForce(PROBE)[ID].why, "stored");
    assert.deepEqual(reads(), stored(0, 2));
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/mcp/forget-sign-in.ts";
const OWNER_MODULE = "server/mcp/forget-sign-in";
/** The read point and the reader built on it (the row's boolean). */
const READ_POINT = ["mcpSignInInForce", "hasSignIn"];
/** What any module may take from the owner beside the read point: the answer's type. */
const ANY = ["McpSignInInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/mcp/routes.ts": { names: ["forgetSignIn"], why: "the row's Remove and an Edit that moves the address forget the old sign-in" },
};
/** Product modules that name the file outside the owner, and why none of them acts on a sign-in. */
const NAMES_FILE: Record<string, string> = {
  "server/overseer-redact.ts": "the Overseer's redactor reads every secret file to scrub it from what the Overseer reads; it never uses the sign-in",
  "pi-config/extensions/sandbox/backends/darwin-seatbelt.ts": "the sandbox denies a chat's commands the file; it reads nothing",
  "pi-config/extensions/sandbox/backends/linux-bwrap.ts": "the sandbox denies a chat's commands the file; it reads nothing",
};
type Id = keyof McpSignInInForce;
/** Callers that only show whether a sign-in is saved, the setting they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/mcp/rows.ts": { shows: [ID], why: "the row shows only whether a sign-in is saved (signsIn); it never shows the sign-in" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));

describe("an MCP server's sign-in has one read point", () => {
  test("only the owner reaches the owner's readers or opens the file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read an MCP server's sign-in through server/mcp/forget-sign-in.ts mcpSignInInForce or hasSignIn");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'](?:[^"'\n]*\/)?mcp-auth\.json["']/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text) && !f.path.startsWith("shared/settings/")).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens mcp-auth.json (pi itself writes it, quirk P33)");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place the declaration names, or the row", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an MCP server's sign-in is one of its places: add it to the follower's by");
    assert.ok(found.includes("server/mcp/rows.ts"), "server/mcp/rows.ts (the row's hasSignIn) calls the read point");
    // The declared places (server/harness/pi/mcp.ts for a chat's start, server/mcp/check.ts for a Check) reach pi's own
    // store, which reads and writes mcp-auth.json itself (quirk P33): this module is Sova's one read of the file.
    for (const m of named) assert.ok(sources.some((f) => f.path === m), `${m}, a declared place, still exists`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !shows?.includes(id as Id) && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads an MCP server's sign-in is one of its places");
  });
});
