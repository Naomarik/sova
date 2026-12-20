// Settings → Accounts' Claude login pool (`claude-pool` store, <state root>/claude-pool.json), one read point (rule R3,
// the template of read-point-session-titles.test.ts): accounts.pool-keeper, accounts.pool-order and
// accounts.pool-logins in force come from server/claude-pool/agent.ts claudePoolInForce, read afresh at every call, and
// PoolAgent.doc() and the poolAgent() service (account-setup, claude-accounts, claude-handover, claude-login-known,
// claude-login-state) answer through the same strict whole-document parse. Generated per setting: save A through the
// owner's writer (PoolAgent.updateDoc), read; save B, read; rewrite the file by hand, in place, keeping its time, size
// and inode, read. A cached answer anywhere on the path fails at the second save or the hand edit. Then what is stored
// and why: a missing, unreadable or refused document (not JSON, another version, bad stamps or records) holds the
// defaults; a valid document, a null keeper, empty order and empty logins included, is stored; each directory's file is
// its own. PoolAgent.doc() answers through claudePoolInForce (the same read, never a private one). Then the scans: only
// the owner opens claude-pool.json (the self-contained builtin-profiles path named with why); callers of the read side,
// including those of the connected-accounts reader (builtin-profiles readAccountsAt) that reads the pool list for
// claudeFable, are declared places or named non-readers; poolAgent() callers are places of the pooled logins or
// show-only.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { emptyDoc, newPoolLogin, parseDoc, reg, type PoolDoc, type PoolLogin } from "../claude-pool/doc";
import { PoolAgent, claudePoolInForce, poolDocPath, type ClaudePoolInForce } from "../claude-pool/agent";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof ClaudePoolInForce;
const ID_KEEPER = "accounts.pool-keeper";
const ID_ORDER = "accounts.pool-order";
const ID_LOGINS = "accounts.pool-logins";
const IDS = [ID_KEEPER, ID_ORDER, ID_LOGINS] as const;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "claude-pool");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-pool-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const poolAgentFor = (dir: string) => new PoolAgent({ agentDir: dir, stateDir: dir, self: () => "dev-a", peers: () => [], defaultClaudeDir: dir });
const docOf = (dir: string): PoolDoc => poolAgentFor(dir).doc();
const fieldOf = (doc: PoolDoc, id: Id): unknown => (id === ID_KEEPER ? doc.keeper.value : id === ID_ORDER ? doc.order.value : doc.logins);

const LOGIN_A: PoolLogin = newPoolLogin({ addedAt: 1, identity: null, label: "Work", enabled: true, device: "dev-a", now: 1 });
const LOGIN_B: PoolLogin = newPoolLogin({ addedAt: 2, identity: { email: "b@c.d" }, enabled: false, device: "dev-a", now: 2 });
const KEEPER_VALUES: (string | null)[] = [null, "dev-a"];
const ORDER_VALUES: string[][] = [[], ["l-0000000a"]];
const LOGIN_VALUES: Record<string, PoolLogin>[] = [{}, { "l-0000000a": LOGIN_A }, { "l-0000000a": LOGIN_A, "l-0000000b": LOGIN_B }];
const BASE: { keeper: PoolDoc["keeper"]; order: PoolDoc["order"]; logins: Record<string, PoolLogin> } = {
  keeper: reg("dev-seed", 0, "dev-a"),
  order: reg(["l-0000000b"], 0, "dev-a"),
  logins: { "l-0000000b": LOGIN_B },
};

/** A whole document with one field set and the rest at BASE. */
const docFor = (id: Id, v: unknown): PoolDoc => ({
  version: 1,
  keeper: id === ID_KEEPER ? reg(v as string | null, 1, "dev-a") : BASE.keeper,
  order: id === ID_ORDER ? reg(v as string[], 1, "dev-a") : BASE.order,
  logins: id === ID_LOGINS ? (v as Record<string, PoolLogin>) : BASE.logins,
});

/** Save the whole document through the owner's writer (PoolAgent.updateDoc). */
function save(dir: string, doc: PoolDoc): void {
  const agent = poolAgentFor(dir);
  try {
    agent.updateDoc((d) => {
      d.keeper = doc.keeper;
      d.order = doc.order;
      d.logins = doc.logins;
    });
  } finally {
    agent.stop();
  }
}

/** Each way the setting is read: the read point and the owner's PoolAgent.doc(). */
function reads(dir: string, id: Id) {
  const p = claudePoolInForce(dir)[id];
  return {
    claudePoolInForce: { value: p.value, why: p.why, stored: p.stored },
    "PoolAgent.doc()": fieldOf(docOf(dir), id),
  };
}
const all = (v: unknown) => ({ claudePoolInForce: { value: v, why: "stored", stored: v }, "PoolAgent.doc()": v });

const VALUES: Record<Id, unknown[]> = { [ID_KEEPER]: KEEPER_VALUES, [ID_ORDER]: ORDER_VALUES, [ID_LOGINS]: LOGIN_VALUES };

describe("the Claude login pool's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in VALUES", () => {
    assert.equal((STORES["claude-pool"] as Store).owner, "server/claude-pool/agent.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new claude-pool setting needs its field in claudePoolInForce and VALUES here");
  });

  for (const id of IDS)
    for (const [a, b] of pairs(VALUES[id]))
      test(`${id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back`, () => {
        const dir = freshDir();
        save(dir, docFor(id, a));
        const va = fieldOf(parseDoc(JSON.parse(readFileSync(poolDocPath(dir), "utf8")))!, id);
        assert.deepEqual(reads(dir, id), all(va), "after the first save");
        save(dir, docFor(id, b));
        const vb = fieldOf(parseDoc(JSON.parse(readFileSync(poolDocPath(dir), "utf8")))!, id);
        writeFileSync(poolDocPath(dir), `${readFileSync(poolDocPath(dir), "utf8")}${" ".repeat(2048)}`);
        const edited = handEdit(
          poolDocPath(dir),
          (doc) => {
            if (id === ID_KEEPER) return { ...doc, keeper: { ...(doc.keeper as object), value: a } };
            if (id === ID_ORDER) return { ...doc, order: { ...(doc.order as object), value: a } };
            return { ...doc, logins: a };
          },
          () => reads(dir, id),
        );
        assert.deepEqual(edited.before, all(vb), "after the second save");
        assert.deepEqual(edited.after, all(va), "after the hand edit");
      });

  test("one document holds all three settings: saving one keeps the others, and the next read sees all", () => {
    const dir = freshDir();
    save(dir, { version: 1, keeper: reg("dev-a", 1, "dev-a"), order: reg(["l-0000000a"], 1, "dev-a"), logins: { "l-0000000a": LOGIN_A } });
    assert.deepEqual(claudePoolInForce(dir)[ID_KEEPER].value, "dev-a");
    assert.deepEqual(claudePoolInForce(dir)[ID_ORDER].value, ["l-0000000a"]);
    assert.deepEqual(claudePoolInForce(dir)[ID_LOGINS].value, { "l-0000000a": parseDoc(docOf(dir))!.logins["l-0000000a"] });
    save(dir, { version: 1, keeper: reg(null, 2, "dev-a"), order: reg([], 2, "dev-a"), logins: { "l-0000000a": LOGIN_A } });
    assert.equal(claudePoolInForce(dir)[ID_KEEPER].value, null, "a null keeper is stored");
    assert.deepEqual(claudePoolInForce(dir)[ID_ORDER].value, [], "an empty order is stored");
    assert.deepEqual(claudePoolInForce(dir)[ID_LOGINS].value, { "l-0000000a": parseDoc(docOf(dir))!.logins["l-0000000a"] }, "the logins stay");
  });
});

describe("the Claude login pool's read point says what is stored and why", () => {
  test("missing, unreadable and refused documents hold the defaults; a valid document, all empty, is stored", () => {
    const dir = freshDir();
    const defaults = {
      [ID_KEEPER]: { value: null, why: "default", stored: undefined },
      [ID_ORDER]: { value: [], why: "default", stored: undefined },
      [ID_LOGINS]: { value: {}, why: "default", stored: undefined },
    };
    assert.deepEqual(claudePoolInForce(dir), defaults);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({ ...emptyDoc(), version: 2 }),
      JSON.stringify({ version: 1, keeper: { value: "Bad Device", at: 1, by: "dev-a" }, order: reg([], 0, ""), logins: {} }),
      JSON.stringify({ version: 1, keeper: reg(null, 0, ""), order: reg(["bad"], 0, ""), logins: {} }),
      JSON.stringify({ version: 1, keeper: reg(null, 0, ""), order: reg([], 0, ""), logins: "x" }),
    ]) {
      writeFileSync(poolDocPath(dir), text);
      assert.deepEqual(claudePoolInForce(dir), defaults, text);
    }
    const empty = emptyDoc();
    writeFileSync(poolDocPath(dir), JSON.stringify(empty));
    assert.deepEqual(claudePoolInForce(dir), {
      [ID_KEEPER]: { value: null, why: "stored", stored: null },
      [ID_ORDER]: { value: [], why: "stored", stored: [] },
      [ID_LOGINS]: { value: {}, why: "stored", stored: {} },
    });
    writeFileSync(poolDocPath(dir), JSON.stringify({ version: 1, keeper: reg("dev-a", 1, "dev-a"), order: reg(["l-0000000a"], 1, "dev-a"), logins: { "l-0000000a": LOGIN_A } }));
    const point = claudePoolInForce(dir);
    assert.equal(point[ID_KEEPER].why, "stored");
    assert.equal(point[ID_KEEPER].value, "dev-a");
    assert.deepEqual(point[ID_ORDER].value, ["l-0000000a"]);
    assert.deepEqual(point[ID_LOGINS].value, { "l-0000000a": parseDoc(docOf(dir))!.logins["l-0000000a"] });
  });

  test("each directory's pool document is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, { version: 1, keeper: reg("dev-a", 1, "dev-a"), order: reg([], 1, "dev-a"), logins: {} });
    assert.equal(claudePoolInForce(one)[ID_KEEPER].value, "dev-a");
    assert.deepEqual(claudePoolInForce(two)[ID_KEEPER], { value: null, why: "default", stored: undefined });
    save(two, { version: 1, keeper: reg("dev-b", 1, "dev-b"), order: reg(["l-0000000a"], 1, "dev-b"), logins: {} });
    assert.equal(claudePoolInForce(two)[ID_KEEPER].value, "dev-b");
    assert.equal(claudePoolInForce(one)[ID_KEEPER].value, "dev-a", "another directory doesn't change the first");
    writeFileSync(poolDocPath(one), JSON.stringify(emptyDoc()));
    assert.equal(claudePoolInForce(one)[ID_KEEPER].value, null, "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/claude-pool/agent.ts";
const OWNER_MODULE = "server/claude-pool/agent";
/** The read point and the owner's PoolAgent (its doc() is the registry read). */
const READ_POINT = ["claudePoolInForce", "PoolAgent"];
/** What any module may take from the owner beside the read point: types, constants and helpers. */
const ANY = ["KILL_GRACE_MS", "PullStatus", "CommitReply", "LendReply", "PoolPeer", "ReturnReply", "PoolAgentOptions", "clearPicksOf", "poolDocPath"];
/** Modules that may take the whole owner module: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name claude-pool.json outside the owner, and why none of them opens the document. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "pi-config/extensions/subagents/builtin-profiles.ts": "pi-config stays self-contained: reads the pool list itself for the connected-accounts check (the logins a linked computer may lend, claudeFable); readAccountsAt's callers are scanned beside the owner's",
};
/** Callers that take a name of the read side without reading the pool document. */
const NOT_READERS: Record<string, string> = {
  "server/claude-accounts.ts": "imports PoolAgent as a type only (the injected pool service's type); reads no pool document itself",
  "server/claude-pool/pool-test-fixtures.ts": "the pool's test fixtures module, loaded by integration tests only; never run by Sova",
};
/** Callers that only show the pool or host its routes, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/claude-pool/index.ts": { shows: "all", why: "the pool's own running agent and routes: the peer document and the browser keeper/order/pin/return writes" },
};
/** poolAgent()'s callers that only show the pool beside the registry, and why. */
const SHOW_ONLY_POOL: Record<string, string> = {
  "server/account-setup.ts": "the Connect an account card shows the pool beside the registry (whether a pooled login can be borrowed)",
  "server/claude-accounts.ts": "Settings → Accounts' Claude logins service shows the pool beside the registry, and writes a pooled login's name and Use through the pool agent",
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "claude-pool");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const loginsPlaces = new Set(placesOf(SETTINGS.find((d) => d.id === ID_LOGINS)!).flatMap((p) => p.by ?? []));
/** The extension's connected-accounts reader reads the pool list only for claudeFable; a caller that takes just `.claude` does not follow the pool. */
const EXT_MODULE = "pi-config/extensions/subagents/builtin-profiles";
const EXT_READS = ["readAccountsAt"];
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...importersOf(sources, EXT_MODULE, EXT_READS)])].filter((m) => m !== OWNER).sort();
/** Every read of the owner's read side answers the three settings of one document; readAccountsAt reads the pooled logins only. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  ...Object.fromEntries(READ_POINT.map((n) => [n, () => IDS])),
  readAccountsAt: (use) => ("field" in use && use.field === "claude" ? [] : [ID_LOGINS]),
};

describe("the Claude login pool has one read point", () => {
  test("only the owner reaches the owner's readers or opens claude-pool.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Claude login pool through server/claude-pool/agent.ts claudePoolInForce or PoolAgent.doc()");
    const name = /["'`](?:[^"'`\n]*\/)?claude-pool\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens claude-pool.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the owner's read side is a place a declaration names, a show-only module, or a named non-reader", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m] && !SHOW_ONLY_POOL[m] && !NOT_READERS[m]), [], "a module that follows the Claude login pool is one of its places: add it to the follower's by");
    for (const m of ["server/claude-pool/index.ts", "server/claude-accounts.ts", "server/claude-pool/pool-test-fixtures.ts", "server/account-setup.ts"])
      assert.ok(found.includes(m), `${m} calls the read side`);
    assert.ok(importersOf(sources, EXT_MODULE, EXT_READS).includes("server/account-setup.ts"), "the scan follows readAccountsAt's callers beside the owner's");
  });

  test("every poolAgent() caller that reads the document is a place of the pooled logins or show-only", () => {
    const poolCallers = ["server/claude-pool", "server/claude-pool/index"].flatMap((mod) => importersOf(sources, mod, ["poolAgent"]));
    const readers = [...new Set(poolCallers)];
    assert.deepEqual(readers.filter((m) => !loginsPlaces.has(m) && !SHOW_ONLY_POOL[m]), [], "a module that reads the pool's document is a place of accounts.pool-logins: add it to the follower's by");
    for (const m of ["server/account-setup.ts", "server/claude-accounts.ts", "server/claude-handover.ts", "server/claude-login-known.ts", "server/claude-login-state.ts"]) assert.ok(readers.includes(m), `${m} calls poolAgent()`);
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m] && !NOT_READERS[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE || i.from === EXT_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !named.has(m))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the Claude login pool is one of its places");
  });

  test("PoolAgent.doc() answers through claudePoolInForce, never opening the file on its own", () => {
    const dir = freshDir();
    const agent = poolAgentFor(dir);
    try {
      const docA: PoolDoc = { ...emptyDoc(), keeper: reg("dev-a", 1, "dev-a") };
      const docB: PoolDoc = { ...docA, order: reg(["l-0000000a"], 2, "dev-a") };
      writeFileSync(poolDocPath(dir), JSON.stringify(docA));
      assert.deepEqual(agent.doc(), parseDoc(JSON.parse(JSON.stringify(docA))), "a valid file written behind the agent is what doc() answers");
      assert.equal(agent.doc().keeper.value, claudePoolInForce(dir)[ID_KEEPER].value, "doc() answers the read point's value in force");
      writeFileSync(poolDocPath(dir), JSON.stringify(docB));
      assert.deepEqual(agent.doc(), parseDoc(JSON.parse(JSON.stringify(docB))), "a later write is seen at the next doc()");
      // Divergent: the file holds a keeper and a later version the read point refuses, so it is in force as the default.
      writeFileSync(poolDocPath(dir), JSON.stringify({ ...docB, keeper: reg("dev-a", 3, "dev-a"), version: 2 }));
      assert.equal(claudePoolInForce(dir)[ID_KEEPER].why, "default");
      assert.equal(claudePoolInForce(dir)[ID_KEEPER].value, null);
      assert.deepEqual(agent.doc(), emptyDoc(), "doc() answers the read point's default, not the keeper the stored file names");
      writeFileSync(poolDocPath(dir), "not json");
      assert.deepEqual(agent.doc(), emptyDoc(), "an unreadable file is the default document, as the read point says");
    } finally {
      agent.stop();
    }
  });
});
