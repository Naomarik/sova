// Settings → Search's file (the `search-settings` store, <state root>/search-settings.json), one read point (rule R3,
// the template of server/settings-proof/read-point-align.test.ts): the Local search service switch's value in force
// comes from server/web/local-service.ts searchInForce, read afresh at every call, and the server's service
// (LocalService.on: every search and read, through server/web/tools.ts) and the row's GET (searchSettingsInfo) answer
// through it. Generated from the declaration: for every ordered pair of its values, save A through the owner's writer
// (the switch, LocalService.setOn), read; save B, read; rewrite the file by hand, in place, keeping its time, size and
// inode, read. Each step reads the read point, the service that saved, another service made before the saves (as
// another server's would be) and the GET over each: a service that keeps its first read fails at the second save or
// the hand edit. A change the service sees in the file acts as the switch does: off stops using it and removes Sova's
// container, on is ready to start at the next call. Then what is stored and why, and a scan over every form of
// import: only the owner opens the file, and only a place the declaration names, or the row's routes, call the read
// point.
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { EngineRunner, RunResult } from "../web/local-engine";
import { CONTAINER_NAME, LocalService, searchInForce } from "../web/local-service";
import { searchSettingsInfo } from "../web/search-settings-routes";
import { handEdit, importersOf, pairs, productSources, reachBeyond, still } from "./read-point.test.helper";

after(dropScratchAgentDir);

const ID = "search.local-service";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "search-settings");
let fileNo = 0;
const freshFile = () => {
  mkdirSync(join(scratchAgentDir, "sova"), { recursive: true });
  return join(scratchAgentDir, "sova", `search-settings-rp-${++fileNo}.json`);
};

/** A stand-in container engine: docker answers, the image is there, a container is removed when asked. No process runs. */
function engine() {
  const calls: string[] = [];
  const ok = (stdout = ""): RunResult => ({ code: 0, stdout, stderr: "" });
  const runner: EngineRunner = async (_bin, args) => {
    calls.push(args.join(" "));
    if (args[0] === "version") return ok("27.1.0\n");
    if (args[0] === "info") return { code: null, stdout: "", stderr: "", missing: true };
    if (args[0] === "image") return ok("sha256:abc\n");
    if (args[0] === "rm") return ok();
    return { code: 1, stdout: "", stderr: "Error: no such container" };
  };
  return { calls, runner };
}
const service = (file: string, runner: EngineRunner) =>
  new LocalService({ engines: [{ kind: "docker", bin: "docker" }, { kind: "podman", bin: "podman" }], runner, rpc: async () => ({}), settingsFile: () => file, healthWaitMs: 0 });
const FOUND = async () => ({ pdftotext: false, "yt-dlp": false, gh: false, claude: false, openai: false });

/** Each way the value is read: the read point, the service that saved, another made before the saves, the GET over each. */
async function reads(file: string, svc: LocalService, other: LocalService): Promise<Record<string, unknown>> {
  return {
    searchInForce: searchInForce(file)[ID].value,
    "the service (searches, reads)": svc.on(),
    "another service": other.on(),
    "GET /api/settings/search": (await searchSettingsInfo({ service: () => svc, found: FOUND, file: () => file })).settings.localService,
    "GET, another service": (await searchSettingsInfo({ service: () => other, found: FOUND, file: () => file })).settings.localService,
  };
}
const all = (v: unknown) => ({ searchInForce: v, "the service (searches, reads)": v, "another service": v, "GET /api/settings/search": v, "GET, another service": v });

/** Wait for the service's background work to settle (a switch's build check or removal), by turns of the event loop. */
async function settle(until: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !until(); i++) await new Promise((r) => setImmediate(r));
}

describe("search's read point follows every write", () => {
  test("the store is the one the declaration names, its owner the read point's module", () => {
    assert.equal((STORES["search-settings"] as Store).owner, "server/web/local-service.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID], "a new setting of the file needs its field in searchInForce");
  });

  for (const [a, b] of pairs([false, true]))
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, async () => {
      const file = freshFile();
      const { runner } = engine();
      const svc = service(file, runner);
      const other = service(file, runner);
      // Both services have read the file once before the saves, as the server's has by its first search.
      svc.on();
      other.on();
      await svc.setOn(a);
      assert.deepEqual(await reads(file, svc, other), all(a), "after the first save");
      await svc.setOn(b);
      still(file);
      assert.deepEqual(await reads(file, svc, other), all(b), "after the second save");
      handEdit(file, (doc) => ({ ...doc, localService: a }));
      assert.deepEqual(await reads(file, svc, other), all(a), "after the hand edit");
      assert.deepEqual(searchInForce(file)[ID], { value: a, why: "stored", stored: a });
      for (const s of [svc, other]) assert.equal(s.stateNow().phase === "off", !a, "the service's standing follows the file");
    });

  test("a change seen in the file acts as the switch: off removes Sova's container", async () => {
    const file = freshFile();
    const { calls, runner } = engine();
    const svc = service(file, runner);
    await svc.setOn(true);
    await settle(() => calls.some((c) => c.startsWith("image")));
    const before = calls.length;
    still(file);
    handEdit(file, (doc) => ({ ...doc, localService: false }));
    assert.equal(svc.on(), false);
    await settle(() => calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
    assert.ok(calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), `removed: ${calls.slice(before).join("; ")}`);
    assert.equal(svc.stateNow().phase, "off");
  });
});

describe("search's read point says what is stored and why", () => {
  test("a value that isn't a switch, another version, or no file, is off by default", () => {
    const file = freshFile();
    writeFileSync(file, JSON.stringify({ version: 1, localService: "yes" }));
    assert.deepEqual(searchInForce(file)[ID], { value: false, why: "default", stored: undefined });
    writeFileSync(file, JSON.stringify({ version: 1, localService: false }));
    assert.deepEqual(searchInForce(file)[ID], { value: false, why: "stored", stored: false });
    assert.deepEqual(searchInForce(freshFile())[ID], { value: false, why: "default", stored: undefined });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "server/web/local-service.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
/** The read point, and the service whose `on` answers through it. */
const READ_POINT = ["searchInForce", "readSearchSettings", "localWebService", "localServiceState"];
/** What any module may take: the service's class and types, the body parse, the engine's parts, constants. */
const ANY = [
  "LocalService",
  "LocalWebService",
  "LocalServiceOptions",
  "SearchInForce",
  "parseSearchSettingsBody",
  "searchSettingsDefaults",
  "searchSettingsFile",
  "setLocalWebServiceForTests",
  "CONTAINER_NAME",
  "SHARP_SEARCH_COMMIT",
  "SOURCE_FILES",
  "DEFAULT_SOURCE_DIR",
  "sourceHash",
  "FETCH_MAX",
  "parseFetchPart",
  "parseSearchText",
  "Rpc",
];
const SHOW_ONLY: Record<string, string> = { "server/web/search-settings-routes.ts": "Settings → Search's own GET and PUT, and its Try Again" };
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "shared/settings/search.ts": "the screen's declarations, in their header",
  "shared/protocol.ts": "the wire type's comments",
  "src/lib/settings-forms/search.ts": "the screen's form header comment (the store's path)",
  "src/lib/search-states.ts": "the R1 named-state fixtures' sample path",
};

describe("search has one read point", () => {
  test("only the owner reaches the owner's readers and opens its file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: {} }), [], "read Settings → Search's file through searchInForce");
    const naming = sources.filter((f) => f.path !== OWNER && /search-settings\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens search-settings.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place the declaration names, or the row's routes", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the switch is one of its places: add it to the follower's by");
    for (const m of ["server/web/tools.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });
});
