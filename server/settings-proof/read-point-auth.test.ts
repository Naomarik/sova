// Settings → Accounts' API keys (`auth` store, <agent dir>/auth.json, pi's own credential store), one read point
// (rule R3, the template of read-point-decisions-key.test.ts): the API-key map in force comes from
// server/harness/pi/sign-in.ts authInForce, and apiKeyInForce (one provider's key with its inherited value) and
// piAuthFacts (the usage view's numbers, flags and email label) answer through the same owner. The owner's writer is
// piProviderKeys (pi's own api-key login and logout under pi's lock). Generated over sample keys, all one length: save
// A through the owner's writer, read; save B, read; rewrite the file by hand, in place, keeping its time, size and
// inode, read; through authInForce, apiKeyInForce, ProviderKeysService's row and reveal. A cached answer fails at the
// second save or the hand edit. Then the edges: no file, unreadable text and another shape hold none; an oauth entry
// is no API key and blocks no variable's inheritance; a stored key wins over the environment; the environment's
// variable and models.json's key are inherited with their source; a `!command` key's text is stored and reading it
// (authInForce, apiKeyInForce, the row, the list, reveal) runs nothing and puts no command text on the wire; the
// usage facts. Then the scans over every form of import: only the owner opens pi's auth.json (named readers with why),
// and only a place a declaration of the store names calls the read point.
// The keys are secrets: no assertion compares or prints one — every read is reduced to which sample it is (its index),
// why, from, and flags — and a failing run's output is checked to hold no sample.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { apiKeyInForce, authInForce, piAuthFacts, piAuthPath, piProviderKeys } from "../harness/pi/sign-in";
import { ProviderKeysService } from "../provider-keys";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "auth");
const ID = "accounts.api-keys";
const PROVIDER = "deepseek";
/** Sample keys, all one length, so a hand edit to any of them fits the file another wrote. */
const KEYS = ["sample-auth-key-aaaaaaaaaaaa", "sample-auth-key-bbbbbbbbbbbb", "sample-auth-key-cccccccccccc"] as const;
/** Which sample a key is (-1: another; null: none). Never the key itself. */
const which = (v: unknown): number | null => (typeof v === "string" && v ? KEYS.indexOf(v as (typeof KEYS)[number]) : null);
const authFile = () => piAuthPath();
const modelsFile = () => join(scratchAgentDir, "models.json");
const writer = () => piProviderKeys(piAuthPath, modelsFile);

/** A ProviderKeysService over the scratch auth file, offline: whatever its provider checks would say is never asked by a read. */
function service(env: Record<string, string | undefined> = {}) {
  return new ProviderKeysService({
    keys: writer(),
    checkers: {},
    env: () => env,
    statePath: () => join(scratchAgentDir, "provider-keys.json"),
    policy: () => ({ disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }),
    meshSharesLogins: () => false,
    signIns: async () => ({ claude: false, openai: false }),
  });
}

/** Each way the key is read, reduced to which sample, why and flags. */
async function reads() {
  const force = authInForce()[ID];
  const one = apiKeyInForce(PROVIDER, { env: {} })[ID];
  const svc = service();
  const row = svc.row(PROVIDER, "DeepSeek", "deepseek");
  const revealed = await svc.reveal(PROVIDER);
  return {
    authInForce: { why: force.why, stored: which((force.stored ?? {})[PROVIDER]), value: which((force.value as Record<string, string>)[PROVIDER]) },
    "apiKeyInForce (one provider)": { why: one.why, is: which(one.value[PROVIDER] as string), stored: which((one.stored ?? {})[PROVIDER]) },
    "the row's read (ProviderKeysService.row)": { saved: row.saved, last4Of: row.last4 === undefined ? null : KEYS.findIndex((k) => k.slice(-4) === row.last4), source: row.source },
    "the reveal route (ProviderKeysService.reveal)": revealed.status === 200 && revealed.body && "key" in revealed.body ? { status: revealed.status, is: which((revealed.body as { key: string }).key) } : { status: revealed.status },
  };
}
const saved = (i: number) => ({
  authInForce: { why: "stored", stored: i, value: i },
  "apiKeyInForce (one provider)": { why: "stored", is: i, stored: i },
  "the row's read (ProviderKeysService.row)": { saved: true, last4Of: i, source: "saved" },
  "the reveal route (ProviderKeysService.reveal)": { status: 200, is: i },
});

describe("an API key's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the API keys", () => {
    assert.equal((STORES.auth as Store).owner, "server/harness/pi/sign-in.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
    assert.ok(SETTINGS[0]!.secret, "the keys are declared a secret");
  });

  for (const [a, b] of pairs(KEYS.map((_, i) => i)))
    test(`save key ${a}, save key ${b}, edit by hand back to key ${a}`, async () => {
      await writer().setApiKey(PROVIDER, KEYS[a]!);
      assert.deepEqual(await reads(), saved(a), "after the first save");
      await writer().setApiKey(PROVIDER, KEYS[b]!);
      const edited = await handEdit(authFile(), (doc) => ({ ...doc, [PROVIDER]: { type: "api_key", key: KEYS[a]! } }), () => reads());
      assert.deepEqual(edited.before, saved(b), "after the second save");
      assert.deepEqual(edited.after, saved(a), "after the hand edit");
    });
});

describe("an API key's read point says what is stored, what is in force and why", () => {
  const reduced = (p: ReturnType<typeof apiKeyInForce>) => {
    const a = p[ID];
    return { why: a.why, is: which(a.value[PROVIDER] as string), stored: which((a.stored ?? {})[PROVIDER]), from: a.from ?? null };
  };

  test("no file, unreadable text and another shape hold none; an empty object is stored as none", () => {
    rmSync(authFile(), { force: true });
    assert.deepEqual(authInForce()[ID], { value: {}, why: "default", stored: undefined });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: {} })), { why: "default", is: null, stored: null, from: null });
    assert.deepEqual(readReduced(authFile()), { why: "default", stored: null, value: null });
    for (const text of ["not json", "null", "[]", '"x"']) {
      writeFileSync(authFile(), text);
      assert.deepEqual(authInForce()[ID], { value: {}, why: "default", stored: undefined }, text);
    }
    writeFileSync(authFile(), "{}");
    assert.deepEqual(authInForce()[ID], { value: {}, why: "stored", stored: {} });
  });

  test("the environment's variable and models.json's key are inherited with their source; a stored key wins over both", async () => {
    rmSync(authFile(), { force: true });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: { DEEPSEEK_API_KEY: KEYS[1] } })), { why: "inherited", is: 1, stored: null, from: "DEEPSEEK_API_KEY" });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: {}, modelsApiKey: KEYS[2], modelsFrom: "models.json" })), { why: "inherited", is: 2, stored: null, from: "models.json" });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: { DEEPSEEK_API_KEY: KEYS[0] }, modelsApiKey: KEYS[2], modelsFrom: "models.json" })), { why: "inherited", is: 0, stored: null, from: "DEEPSEEK_API_KEY" }, "the variable serves before models.json when both are handed in");
    await writer().setApiKey(PROVIDER, KEYS[0]!);
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: { DEEPSEEK_API_KEY: KEYS[1] }, modelsApiKey: KEYS[2], modelsFrom: "models.json" })), { why: "stored", is: 0, stored: 0, from: null });
    const svc = service({ DEEPSEEK_API_KEY: KEYS[1] });
    assert.equal(svc.row(PROVIDER, "DeepSeek", "deepseek").source, "saved", "the row reads the stored key over the variable");
    writeFileSync(authFile(), "{}");
    assert.equal(svc.row(PROVIDER, "DeepSeek", "deepseek").source, "env", "with no stored key the row reads the variable");
  });

  test("an oauth sign-in is no API key and blocks inheritance; a stored file with no api_key entry is stored as none", () => {
    writeFileSync(authFile(), JSON.stringify({ "openai-codex": { type: "oauth", access: "a-token" }, anthropic: { type: "oauth", access: "anthropic-token" } }));
    assert.deepEqual(authInForce()[ID], { value: {}, why: "stored", stored: {} });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: { DEEPSEEK_API_KEY: KEYS[0] } })), { why: "inherited", is: 0, stored: null, from: "DEEPSEEK_API_KEY" });
    const other = apiKeyInForce("openai-codex", { env: { OPENAI_API_KEY: KEYS[1] } })[ID];
    assert.deepEqual({ why: other.why, is: which(other.value["openai-codex"] as string), from: other.from ?? null }, { why: "default", is: null, from: null }, "an oauth sign-in keeps a provider from taking an API key");
    const oauth = reduced(apiKeyInForce("anthropic", { env: { ANTHROPIC_API_KEY: KEYS[0] }, modelsApiKey: KEYS[1], modelsFrom: "models.json" }));
    assert.deepEqual(oauth, { why: "default", is: null, stored: null, from: null }, "a provider that has an environment variable (anthropic) takes neither it nor a models file key while an oauth sign-in is stored");
  });

  test("a byte-order mark is stripped before parsing, as pi does", () => {
    writeFileSync(authFile(), `\uFEFF${JSON.stringify({ [PROVIDER]: { type: "api_key", key: KEYS[0] } })}`);
    const force = authInForce()[ID];
    assert.equal(force.why, "stored");
    assert.equal(which((force.stored ?? {})[PROVIDER]), 0);
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { env: {} })), { why: "stored", is: 0, stored: 0, from: null });
    const svc = service();
    assert.equal(svc.row(PROVIDER, "DeepSeek", "deepseek").source, "saved", "the row reads a key from a file that starts with a byte-order mark");
  });

  test("a !command key's text is stored and read, and reading it runs nothing and puts no command text on the wire", async () => {
    const marker = join(scratchAgentDir, "auth-command-ran");
    rmSync(marker, { force: true });
    const command = `!touch ${marker}`;
    writeFileSync(authFile(), JSON.stringify({ [PROVIDER]: { type: "api_key", key: command } }));
    const force = authInForce()[ID];
    assert.equal(force.why, "stored");
    const storedText = (force.stored ?? {})[PROVIDER];
    assert.ok(typeof storedText === "string" && storedText === command, "the stored map keeps the command's text");
    assert.equal(existsSync(marker), false, "authInForce ran nothing");
    const one = apiKeyInForce(PROVIDER, { env: {} })[ID];
    assert.equal(one.why, "stored");
    assert.ok(typeof one.value[PROVIDER] === "string" && one.value[PROVIDER] === command, "apiKeyInForce keeps the command's text");
    assert.equal(existsSync(marker), false, "apiKeyInForce ran nothing");
    const svc = service();
    const row = svc.row(PROVIDER, "DeepSeek", "deepseek");
    assert.deepEqual([row.saved, row.command, row.last4, row.source, row.status], [true, true, undefined, "saved", "saved"]);
    const rowJson = JSON.stringify(row);
    assert.ok(!rowJson.includes(command), "the row carries no command text");
    assert.equal(existsSync(marker), false, "the row's read ran nothing");
    const listed = JSON.stringify(await svc.info(true));
    assert.ok(!listed.includes(command), "the keys list carries no command text");
    assert.equal(existsSync(marker), false, "the list's read ran nothing");
    const revealed = await svc.reveal(PROVIDER);
    assert.equal(revealed.status, 404, "a command key is not revealed");
    assert.ok(!JSON.stringify(revealed).includes(command), "the refusal carries no command text");
    assert.equal(existsSync(marker), false, "reveal ran nothing");
    const facts = piAuthFacts();
    assert.deepEqual(facts?.apiKeys, ["deepseek"]);
    assert.ok(!JSON.stringify(facts).includes(command), "the usage facts carry no command text");
    assert.equal(existsSync(marker), false, "no read ran the command");
    rmSync(authFile(), { force: true });
  });

  test("the usage facts read the sign-in's numbers and email label and the keys stored, never a key", () => {
    rmSync(authFile(), { force: true });
    assert.equal(piAuthFacts(), undefined);
    writeFileSync(authFile(), "not json");
    assert.equal(piAuthFacts(), undefined);
    const profile = Buffer.from(JSON.stringify({ "https://api.openai.com/profile": { email: "facts@example.com" } })).toString("base64url");
    writeFileSync(authFile(), JSON.stringify({ "openai-codex": { type: "oauth", access: `h.${profile}.s`, expires: 4242 }, [PROVIDER]: { type: "api_key", key: KEYS[0] }, "ollama-cloud": { type: "api_key", key: KEYS[1] }, zai: { type: "api_key", key: "" } }));
    const facts = piAuthFacts();
    assert.deepEqual(facts, { openai: { expiresAt: 4242, email: "facts@example.com" }, apiKeys: ["ollama", "deepseek"] });
    assert.ok(!JSON.stringify(facts).includes(KEYS[0]) && !JSON.stringify(facts).includes(KEYS[1]), "the facts carry no key");
    assert.ok(!JSON.stringify(facts).includes("h."), "the facts carry no token");
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "auth-read-point-other.json");
    writeFileSync(other, JSON.stringify({ [PROVIDER]: { type: "api_key", key: KEYS[2] } }));
    assert.deepEqual(readReduced(other), { why: "stored", stored: 2, value: 2 });
    assert.deepEqual(reduced(apiKeyInForce(PROVIDER, { file: other, env: {} })), { why: "stored", is: 2, stored: 2, from: null });
    writeFileSync(other, JSON.stringify({ [PROVIDER]: { type: "api_key", key: KEYS[1] } }));
    assert.deepEqual(readReduced(other), { why: "stored", stored: 1, value: 1 });
    rmSync(other, { force: true });
  });
});

/** authInForce reduced to which sample, why and stored, for one provider (never the key). */
function readReduced(file = authFile()) {
  const p = authInForce(file)[ID];
  return { why: p.why, stored: which((p.stored ?? {})[PROVIDER]), value: which((p.value as Record<string, string>)[PROVIDER]) };
}

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/harness/pi/sign-in.ts";
const OWNER_MODULE = "server/harness/pi/sign-in";
/** The read point, the owner's stored read, the usage facts reader and the store (its reader and writer). */
const READ_POINT = ["authInForce", "apiKeyInForce", "piAuthFacts", "storedKeyOf", "piProviderKeys", "piProviderSignIn"];
/** What any module may take from the owner beside the read point: types, the file's path helper and the variable names (names only, never a key). */
const ANY = ["ApiKeysInForce", "ApiKeyOptions", "PiAuthFacts", "ENV_KEYS", "piAuthPath", "PI_METHOD_IDS", "PI_CODE_REFUSED", "piInteraction", "emailOf"];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name auth.json outside the owner, and why none of them reads the API keys through a second path. */
const NAMES_FILE: Record<string, string> = {
  "server/auth-status.ts": "names the Codex CLI's own `.codex/auth.json`; pi's auth.json is read through the owner (piAuthFacts)",
  "server/decide-availability.ts": "watches the credential files' names and bytes for a change; never parses a key",
  "server/overseer-deny.ts": "denies the file to the Overseer's file tools; reads nothing",
  "server/overseer-file-tools-fixture.ts": "a test fixture that lays secret files down for the file-tools tests; it reads nothing",
  "server/overseer-redact.ts": "the Overseer's redactor reads the file to scrub its values from what the Overseer reads; never uses a key",
  "server/worktree-leftovers.ts": "recognises the file by name when deciding whether an ignored .agent folder can be rebuilt; reads nothing",
  "server/harness/pi/golden/faux/record.ts": "the golden pi recorder's throwaway runtime path; a test fixture inside the adapter",
  "server/project-services/tour-target.ts": "checks a tour target's agent dir holds no credential files; reads no key",
  "server/testing/hermetic-server.ts": "the hermetic test server writes a stand-in auth.json before any server starts; reads nothing",
  "src/lib/insights.ts": "the Usage view's sentence names the file's path as text; never opens it",
  "shared/settings/stores.ts": "the store's declaration",
  "pi-config/extensions/sandbox/backends/darwin-seatbelt.ts": "the sandbox denies a chat's commands the file; reads nothing",
  "pi-config/extensions/sandbox/backends/linux-bwrap.ts": "the sandbox denies a chat's commands the file; reads nothing",
  "pi-config/extensions/subagents/builtin-profiles.ts": "pi-config stays self-contained and reads pi's auth.json at a new chat's start; receiver-builtin-profiles proves it",
  "pi-config/extensions/usage-status/fetch.ts": "pi-config stays self-contained and reads pi's auth.json for the usage requests; receiver-usage-status-fetch proves it",
};

const sources = productSources();
/** A place of the store's declarations: the setting's followers and the auth actions' effects. */
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "auth");
const places = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly string[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID]]));
const uncommented = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

describe("an API key has one read point", () => {
  test("only the owner opens pi's auth.json (named readers with why)", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read Settings → Accounts' API keys through server/harness/pi/sign-in.ts authInForce or apiKeyInForce");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?auth\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(uncommented(f.text))).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens pi's auth.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(uncommented(sources.find((f) => f.path === OWNER)!.text)), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration of the store names", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !places.has(m)), [], "a module that follows Accounts' API keys is one of its places: add it to a follower's by or an action's effects");
    for (const m of ["server/provider-keys.ts", "server/harness/pi/fireworks.ts", "server/auth-status.ts", "server/openai-login.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers().flatMap((m) => {
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => !places.has(m))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads Accounts' API keys is one of its places");
  });
});
