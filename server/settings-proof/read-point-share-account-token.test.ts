// Settings → Public links' Cloudflare Account connector token, one read point (rule R3, the template of
// read-point-decisions-key.test.ts): the saved token in force comes from server/share/tunnel/account-token.ts
// shareAccountTokenInForce, and readAccountToken / hasAccountToken answer through the same read. Generated over sample
// tokens: save A through the owner's writer, read; save B, read; rewrite the file by hand, in place, keeping its time,
// size and inode, read. A token cached anywhere on the path (the file's stat included) fails at the second save or the
// hand edit. Then the candidate's own file: a token pasted while a setup waits for Verify is not the saved store's
// value, and a file that isn't a token holds nothing. Then the scans: only the owner opens the token's files, and only
// a place a declaration names, the row, or the tunnel wiring calls the readers.
// The token is a secret: no assertion here compares or prints one. Each read is reduced to which sample it is.
// Time (R6): the scans walk every product source (productSources) and import the server graph: 1.6-2.4 s fresh at
// low load, up to 6.8 s at load 45.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import {
  candidateTokenFile,
  deleteAccountToken,
  hasAccountToken,
  readAccountToken,
  readCandidateToken,
  shareAccountTokenInForce,
  tokenFile,
  validAccountToken,
  writeAccountToken,
} from "../share/tunnel/account-token";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "share-account-token");
const ID = "public-links.account-token";
/** Sample tokens in the Cloudflare dashboard's shape (base64 JSON with a, t and s), all one length. */
const tokenOf = (m: string) => Buffer.from(JSON.stringify({ a: `account-${m}`, t: `tunnel-${m}`, s: `secret-${m}` })).toString("base64");
const TOKENS = [tokenOf("a"), tokenOf("b"), tokenOf("c")] as const;
/** Which sample a value is (-1: another; null: none). Never the value itself. */
const which = (v: string | undefined | null) => (v ? TOKENS.indexOf(v as (typeof TOKENS)[number]) : null);

/** Each way the token is read, reduced to which sample, from where and why. */
function reads() {
  const t = shareAccountTokenInForce()[ID];
  return {
    shareAccountTokenInForce: { is: which(t.value), why: t.why, stored: which(t.stored) },
    readAccountToken: which(readAccountToken()),
    hasAccountToken: hasAccountToken(),
  };
}
const fromFile = (i: number) => ({ shareAccountTokenInForce: { is: i, why: "stored", stored: i }, readAccountToken: i, hasAccountToken: true });
const none = { shareAccountTokenInForce: { is: null, why: "default", stored: null }, readAccountToken: null, hasAccountToken: false };

describe("the connector token's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the token", () => {
    assert.equal((STORES["share-account-token"] as Store).owner, "server/share/tunnel/account-token.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.secret, "the token is declared a secret");
    assert.ok(TOKENS.every((t) => validAccountToken(t).ok), "the samples are tokens the schema takes");
  });

  for (const [a, b] of pairs(TOKENS.map((_, i) => i)))
    test(`save token ${a}, save token ${b}, edit by hand back to token ${a}`, () => {
      writeAccountToken(TOKENS[a]!);
      assert.deepEqual(reads(), fromFile(a), "after the first save");
      writeAccountToken(TOKENS[b]!);
      const edited = handEdit(tokenFile(), { text: (old) => old.replace(TOKENS[b]!, TOKENS[a]!) }, reads);
      assert.deepEqual(edited.before, fromFile(b), "after the second save");
      assert.deepEqual(edited.after, fromFile(a), "after the hand edit");
    });
});

describe("the connector token's read point says what is stored, what is in force and why", () => {
  test("no file, a file that isn't a token, and a candidate token are not the saved store's value", () => {
    deleteAccountToken();
    assert.deepEqual(reads(), none, "no file: the default empty token");
    writeFileSync(tokenFile(), "TUNNEL_TOKEN='not-a-token'\n");
    assert.deepEqual(reads(), none, "a file holding no valid token reads as nothing stored");
    deleteAccountToken();
    // A candidate token (waiting for Verify) has its own file: the store's read point holds the saved token only.
    writeAccountToken(TOKENS[2]!, candidateTokenFile());
    assert.equal(which(readCandidateToken()), 2, "the candidate's token is readable as the candidate's");
    assert.deepEqual(shareAccountTokenInForce()[ID], { value: "", stored: undefined, why: "default" }, "the saved token is still none");
    writeAccountToken(TOKENS[1]!);
    assert.equal(which(shareAccountTokenInForce()[ID].value), 1, "the saved token stands over the candidate's");
    assert.equal(readFileSync(tokenFile(), "utf8").includes("TUNNEL_TOKEN="), true, "the file keeps its TUNNEL_TOKEN line");
    deleteAccountToken();
    assert.deepEqual(reads(), none, "removed: the default again, candidate dropped with it");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/share/tunnel/account-token.ts";
const OWNER_MODULE = "server/share/tunnel/account-token";
/** The read point's functions: the token in force, what is saved, whether one is saved. */
const READ_POINT = ["shareAccountTokenInForce", "readAccountToken", "hasAccountToken"];
/** Beside the read point, what any module may take from the owner: the token's schema, the file paths, the tunnel's own parts. */
const ANY = ["NOT_A_TOKEN", "validAccountToken", "tokenFile", "candidateTokenFile", "accountTunnel", "AccountTunnelControl", "mountAccountRoutes"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/public-links-routes.ts": { names: ["hasCandidateToken", "promoteCandidateToken", "dropCandidateToken"], why: "the row's GET and PUT, and the candidate's Verify (promotes its token) and Cancel (drops it)" },
  "server/share/tunnel/wiring.ts": { names: ["readCandidateToken"], why: "the Account tunnel runs from the candidate's token while a new setup waits for Verify" },
};
/** Product modules that name the token's files outside the owner, and why none of them acts on the token's value. */
const NAMES_FILE: Record<string, string> = {
  "server/overseer-redact.ts": "the Overseer's redactor reads every secret file to scrub it from what the Overseer reads; it never uses the token",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show whether a token is held or save one, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/public-links-routes.ts": "the row's GET (hasToken) and PUT (an Account needs one), the candidate's Verify and Cancel",
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);

describe("the connector token has one read point", () => {
  test("only the owner reaches the owner's readers, opens the token's files or takes its candidates", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the connector token through server/share/tunnel/account-token.ts shareAccountTokenInForce or readAccountToken");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const naming = sources.filter((f) => f.path !== OWNER && /account-token(?:\.candidate)?\.env/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens tunnels/account-token.env");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place the declaration names, or the row's own read", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the connector token is one of its places: add it to the follower's by");
    assert.ok(found.includes("server/public-links-routes.ts"), "the row's read (hasAccountToken) calls the read point");
  });
});
