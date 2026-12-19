// Settings → Decisions' Jev key, one read point (rule R3, the template of read-point-decisions.test.ts): the key in
// force comes from server/decide-secret.ts jevKeyInForce, and readJevKey is that same read in its callers' shape,
// which the row's GET (through the decisions runtime's keyInfo) and the chain the checks run read. Generated over
// sample keys: save A through the owner's writer, read; save B, read; rewrite the file by hand, in place, keeping its
// time, size and inode, read. A key cached anywhere on the path fails at the second save or the hand edit. Then the
// override: SOVA_JEV_KEY set is in force with the stored key kept, and unset gives the stored key back. Then the
// scans over every form of import: only the owner opens the file or reads the variable, and only a place the
// declaration names (or the row's own writes) calls the read point.
// The key is a secret: no assertion here compares or prints a key. Each read is reduced to which sample it is (its
// index; the row's GET by which sample's last four characters it shows), where it comes from and why, and the row's
// GET is checked never to carry the key.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { readsThrough } from "./read-point-picks.test.helper";
import { deleteJevKey, JEV_KEY_ENV, jevKeyFile, jevKeyInForce, last4, readJevKey, writeJevKey } from "../decide-secret";
import { createDecisionRuntime, type DecisionRuntime } from "../decide-runtime";
import { createJevProvider } from "../decide-jev";
import { JEV_KEY_REFUSAL } from "../../shared/decision-limits";
import { decisionsInfo, deleteKey, putJevKey } from "../decide-routes";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "decisions-key");
const ID = "decisions.jev-key";
/** Sample keys, all one length, so a hand edit to any of them fits the file another wrote. */
const KEYS = ["sample-jev-key-aaaaaaaaaaaaaaaa", "sample-jev-key-bbbbbbbbbbbbbbbb", "sample-jev-key-cccccccccccccccc"] as const;
/** Which sample a value is (-1: another; null: none). Never the value itself. */
const which = (v: string | undefined | null) => (v ? KEYS.indexOf(v as (typeof KEYS)[number]) : null);

const saved = process.env[JEV_KEY_ENV];
delete process.env[JEV_KEY_ENV];
after(() => {
  if (saved === undefined) delete process.env[JEV_KEY_ENV];
  else process.env[JEV_KEY_ENV] = saved;
});

const runtime = createDecisionRuntime({ callsFile: null, log: () => {} });
/** Each way the key is read, reduced to which sample, from where and why. */
function reads() {
  const k = jevKeyInForce()[ID];
  const shape = readJevKey();
  const info = decisionsInfo(runtime).key;
  return {
    jevKeyInForce: { is: which(k.value), why: k.why, stored: which(k.stored) },
    readJevKey: shape ? { is: which(shape.key), source: shape.source } : null,
    "GET /api/settings/decisions": { present: info.present, source: info.source ?? null, last4Of: info.last4 === undefined ? null : KEYS.findIndex((k) => last4(k) === info.last4) },
  };
}
const fromFile = (i: number) => ({
  jevKeyInForce: { is: i, why: "stored", stored: i },
  readJevKey: { is: i, source: "file" },
  "GET /api/settings/decisions": { present: true, source: "file", last4Of: i },
});

describe("the Jev key's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the key", () => {
    assert.equal((STORES["decisions-key"] as Store).owner, "server/decide-secret.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.secret, "the key is declared a secret");
  });

  for (const [a, b] of pairs(KEYS.map((_, i) => i)))
    test(`save key ${a}, save key ${b}, edit by hand back to key ${a}`, () => {
      writeJevKey(KEYS[a]!);
      assert.deepEqual(reads(), fromFile(a), "after the first save");
      writeJevKey(KEYS[b]!);
      const edited = handEdit(jevKeyFile(), { text: () => KEYS[a]! }, reads);
      assert.deepEqual(edited.before, fromFile(b), "after the second save");
      assert.deepEqual(edited.after, fromFile(a), "after the hand edit");
    });

  test("the row's GET never carries the key, only its last four characters", () => {
    writeJevKey(KEYS[1]);
    const info = decisionsInfo(runtime);
    const body = JSON.stringify(info);
    assert.ok(typeof info.key.last4 === "string" && info.key.last4.length === 4, "the row shows a last four, four characters long");
    assert.ok(!body.includes(KEYS[1]), "the key is not in the row's GET");
    for (let i = 0; i + 5 <= KEYS[1]!.length; i++) assert.ok(!body.includes(KEYS[1]!.slice(i, i + 5)), `no run of five characters of the key is in the row's GET (at ${i})`);
    assert.equal(info.key.present, true);
  });
});

describe("the Jev key's read point says what is stored, what is in force and why", () => {
  test("SOVA_JEV_KEY overrides the stored key, which is kept; unset, the stored key is in force again", async () => {
    writeJevKey(KEYS[0]);
    process.env[JEV_KEY_ENV] = KEYS[2];
    try {
      const k = jevKeyInForce()[ID];
      assert.deepEqual({ is: which(k.value), why: k.why, stored: which(k.stored), from: k.from }, { is: 2, why: "overridden", stored: 0, from: JEV_KEY_ENV });
      assert.deepEqual(reads().readJevKey, { is: 2, source: "env" });
      assert.deepEqual(reads()["GET /api/settings/decisions"], { present: true, source: "env", last4Of: 2 });
      const put = await putJevKey({ key: KEYS[1] }, runtime);
      assert.equal(put.status, 409, "the row can't save a key while the variable is set");
      assert.equal((put.body as { error?: string }).error, "SOVA_JEV_KEY is set in the server's environment; it overrides a stored key.", "the refusal is fixed words");
      assert.ok(!JSON.stringify(put.body).includes(KEYS[2]!), "the refusal never names the variable's value");
      assert.ok(!JSON.stringify(put.body).includes(KEYS[1]!), "nor the key pasted");
      const del = deleteKey(runtime);
      assert.equal(del.status, 409, "nor remove one");
      assert.equal((del.body as { error?: string }).error, "SOVA_JEV_KEY is set in the server's environment; unset it there.", "the delete refusal is fixed words");
      assert.ok(!JSON.stringify(del.body).includes(KEYS[2]!), "the delete refusal never names the variable's value");
      assert.equal(which(jevKeyInForce()[ID].stored), 0, "the stored key is kept as it was");
    } finally {
      delete process.env[JEV_KEY_ENV];
    }
    assert.deepEqual(reads(), fromFile(0));
    const asArg = jevKeyInForce({ [JEV_KEY_ENV]: KEYS[1] })[ID];
    assert.deepEqual({ is: which(asArg.value), why: asArg.why }, { is: 1, why: "overridden" }, "the environment is the read point's argument too");
  });

  test("the Jev key's refusals are fixed words: never what was pasted, nor Jev's own text carrying the key", async () => {
    delete process.env[JEV_KEY_ENV];
    // A pasted value that is no key: the refusal is the fixed rule.
    const raw = `has a space ${KEYS[1]}`;
    const bad = await putJevKey({ key: raw }, runtime);
    assert.equal(bad.status, 400);
    assert.equal((bad.body as { error?: string }).error, JEV_KEY_REFUSAL);
    assert.ok(!JSON.stringify(bad.body).includes(KEYS[1]!), "the refusal never echoes what was pasted");
    // A Jev that echoes the Authorization header (the key) in its refusal body.
    const echo = (status: number) =>
      createJevProvider({
        key: () => null,
        fetch: (async (_url: string, init: RequestInit) =>
          new Response(JSON.stringify({ detail: { error_type: "authentication_error", message: `bad ${String((init.headers as Record<string, string>).authorization)}` } }), { status })) as unknown as typeof fetch,
      });
    const rejecting = echo(401);
    const refusedCheck = await rejecting.checkKey(KEYS[1]!);
    assert.equal(refusedCheck.failure, "auth");
    assert.equal(refusedCheck.message, "Jev rejected the key: bad Bearer [redacted]", "the exact words, Jev's text scrubbed");
    assert.ok(!refusedCheck.message?.includes(KEYS[1]!), "the checked key is scrubbed from the message");
    const rt = {
      jev: { checkKey: (k: string) => rejecting.checkKey(k) },
      keyInfo: () => ({ present: true, status: "rejected" as const }),
      setKeyStatus: () => {},
    } as unknown as DecisionRuntime;
    const refused = await putJevKey({ key: KEYS[1] }, rt);
    assert.equal(refused.status, 422);
    assert.equal((refused.body as { status?: string }).status, "rejected");
    assert.equal((refused.body as { message?: string }).message, "Jev rejected the key: bad Bearer [redacted]", "the saved-key refusal keeps Sova's exact words");
    for (let i = 0; i + 5 <= KEYS[1]!.length; i++) assert.ok(!JSON.stringify(refused.body).includes(KEYS[1]!.slice(i, i + 5)), `no run of five characters of the key is in the refusal (at ${i})`);
    const down = echo(500);
    const downCheck = await down.checkKey(KEYS[1]!);
    assert.equal(downCheck.failure, "server");
    assert.equal(downCheck.message, "Jev answered 500: bad Bearer [redacted]", "the exact words, Jev's text scrubbed");
    assert.ok(!downCheck.message?.includes(KEYS[1]!), "the checked key is scrubbed from the message");
  });

  test("an unusable variable overrides nothing; an unusable file and no file hold nothing", () => {
    writeJevKey(KEYS[0]);
    const short = jevKeyInForce({ [JEV_KEY_ENV]: "too short" })[ID];
    assert.deepEqual({ is: which(short.value), why: short.why }, { is: 0, why: "stored" });
    writeFileSync(jevKeyFile(), "has a space inside it, so it is no key\n");
    const bad = jevKeyInForce({})[ID];
    assert.deepEqual({ is: which(bad.value), why: bad.why, stored: which(bad.stored) }, { is: null, why: "default", stored: null });
    assert.equal(readJevKey({}), null);
    deleteJevKey();
    const none = jevKeyInForce({})[ID];
    assert.deepEqual({ is: which(none.value), why: none.why, stored: which(none.stored) }, { is: null, why: "default", stored: null });
    assert.deepEqual(reads(), { jevKeyInForce: { is: null, why: "default", stored: null }, readJevKey: null, "GET /api/settings/decisions": { present: false, source: null, last4Of: null } });
    mkdirSync(dirname(jevKeyFile()), { recursive: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/decide-secret.ts";
const OWNER_MODULE = "server/decide-secret";
const READ_POINT = ["jevKeyInForce", "readJevKey"];
/** What any module may take from the owner beside the read point: rules over a key it was given, the limits, the variable's name, types. */
const ANY = ["cleanKey", "last4", "KEY_MIN", "KEY_MAX", "JEV_KEY_ENV", "StoredKey", "JevKeyInForce"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/decide-routes.ts": { names: ["writeJevKey", "deleteJevKey"], why: "the row's own PUT and DELETE" },
};
/** Product modules that name the key's file outside the owner, and why none of them acts on the key. */
const NAMES_FILE: Record<string, string> = {
  "server/decide-availability.ts": "hashes the file's text to hear a key saved, replaced or removed (who can answer changed), never uses the key",
  "server/overseer-redact.ts": "the Overseer's redactor reads every secret file to scrub it from what the Overseer reads; it never uses the key",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show the key's standing or save it, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/decide-routes.ts": "the row's PUT and DELETE refuse while the variable overrides the file",
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));

describe("the Jev key has one read point", () => {
  test("only the owner reaches the owner's readers, opens the file or reads the variable", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the Jev key through server/decide-secret.ts jevKeyInForce or readJevKey");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const naming = sources.filter((f) => f.path !== OWNER && /["'`/]jev-key["'`]/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens secrets/jev-key");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    const env = /\benv\s*(?:\.\s*SOVA_JEV_KEY\b|\[\s*(?:JEV_KEY_ENV|["'`]SOVA_JEV_KEY["'`])\s*\])/;
    assert.deepEqual(sources.filter((f) => f.path !== OWNER && env.test(f.text)).map((f) => f.path), [], "only the owner reads SOVA_JEV_KEY: it is the read point's override");
    assert.ok(env.test(sources.find((f) => f.path === OWNER)!.text), "the variable scan finds the owner's own read");
  });

  test("every caller of the read point is a place the declaration names, or the row's writes", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the Jev key is one of its places: add it to the follower's by");
    for (const m of ["server/decide-runtime.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(found.includes(m), `${m} calls the read point`);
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
    assert.deepEqual(stray, [], "a module that reads the Jev key is one of its places");
  });
});
