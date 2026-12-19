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
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { EngineRunner, RunResult } from "../web/local-engine";
import { CONTAINER_NAME, LocalService, readSearchSettings, searchInForce } from "../web/local-service";
import { searchSettingsInfo } from "../web/search-settings-routes";
import { StoreBlockedError } from "../state-file";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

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
      const edited = await handEdit(file, (doc) => ({ ...doc, localService: a }), () => reads(file, svc, other));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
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
    const edited = handEdit(file, (doc) => ({ ...doc, localService: false }), () => svc.on());
    assert.deepEqual(edited, { before: true, after: false });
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

describe("a settings file that can't be used keeps the service's standing (desk D1's guard)", () => {
  /** A service turned on, with its build checked through, and its engine calls so far. */
  async function running() {
    const file = freshFile();
    const { calls, runner } = engine();
    const svc = service(file, runner);
    await svc.setOn(true);
    await settle(() => calls.some((c) => c.startsWith("image")));
    return { file, calls, svc };
  }
  const aside = (file: string) => readdirSync(dirname(file)).filter((n) => n.startsWith(`${file.split("/").pop()!}.damaged-`));

  test("a half-written file during a hand edit: the read point and the GET leave it in place, and the service's next use keeps its standing", async () => {
    const { file, calls, svc } = await running();
    const before = calls.length;
    writeFileSync(file, '{"version": 1, "localService": ');
    const point = searchInForce(file)[ID];
    assert.equal(point.value, false, "the read point answers the default for a file it can't use");
    assert.equal(point.why, "default");
    assert.match(point.from ?? "", /unreadable/, "the answer says why it can't be read");
    assert.equal(readSearchSettings(file).localService, false, "the stored shape reads as off, through the same read");
    assert.ok(existsSync(file), "the read point leaves the half-written file in place");
    assert.deepEqual(aside(file), [], "the read point sets nothing aside");
    const info = await searchSettingsInfo({ service: () => svc, found: FOUND, file: () => file });
    assert.equal(info.settings.localService, true, "the GET shows the standing");
    assert.equal(info.local.on, true);
    assert.equal(svc.on(), true, "the service's next use keeps its standing");
    assert.equal(svc.usable(), true, "searches and reads still use it");
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
    assert.ok(!calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), "no container was removed");
    assert.ok(existsSync(file), "the half-written file is still in place");
    assert.equal(readFileSync(file, "utf8"), '{"version": 1, "localService": ');
    assert.deepEqual(aside(file), [], "nothing was set aside");
    // The save finishes saying off: that turns it off and removes Sova's container.
    writeFileSync(file, JSON.stringify({ version: 1, localService: false }));
    assert.equal(svc.on(), false, "a file that says off turns it off");
    await settle(() => calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
    assert.ok(calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), `removed: ${calls.slice(before).join("; ")}`);
  });

  test("only the service's first read may set a damaged file aside; the read point and later reads never move it", () => {
    const file = freshFile();
    writeFileSync(file, "not json at all");
    const point = searchInForce(file)[ID];
    assert.deepEqual([point.value, point.why], [false, "default"]);
    assert.match(point.from ?? "", /unreadable/);
    assert.ok(existsSync(file), "the read point leaves the damaged file in place");
    assert.deepEqual(aside(file), [], "the read point sets nothing aside");
    const { runner } = engine();
    const svc = service(file, runner);
    assert.equal(svc.on(), false, "a fresh service's first read answers off");
    assert.equal(existsSync(file), false, "the first read sets the damaged file aside, as the store does");
    assert.equal(aside(file).length, 1);
  });

  test("a Settings save while the file is unusable sets the damaged file aside and writes the new one; reads never move it (Q1)", async () => {
    for (const damaged of ['{"version": 1, "localService": ', "not json", "", JSON.stringify({ localService: true })]) {
      const { file, calls, svc } = await running();
      const before = calls.length;
      writeFileSync(file, damaged);
      assert.equal(searchInForce(file)[ID].value, false, "the read point answers the default");
      assert.equal(svc.on(), true, "the service keeps its standing");
      assert.equal(svc.usable(), true);
      assert.ok(existsSync(file), "reads never move the damaged file");
      assert.deepEqual(aside(file), [], "reads set nothing aside");
      await svc.setOn(false);
      await settle(() => calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { version: 1, localService: false }, `the Settings save wrote the new file over ${JSON.stringify(damaged)}`);
      const kept = aside(file);
      assert.equal(kept.length, 1, `the damaged file is kept aside for ${JSON.stringify(damaged)}`);
      assert.equal(readFileSync(join(dirname(file), kept[0]!), "utf8"), damaged, "its bytes are kept");
      assert.equal(svc.on(), false);
      assert.ok(calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), "turning off removed the container");
    }
  });

  test("a half-written file during a hand edit changes nothing, removes no container and is left where it is", async () => {
    const { file, calls, svc } = await running();
    const before = calls.length;
    // An editor saving in place: the file is empty for a moment, then half-written.
    writeFileSync(file, "");
    assert.equal(svc.on(), true, "an empty, half-saved file changes nothing");
    assert.equal(svc.usable(), true, "the standing is kept");
    writeFileSync(file, '{"version": 1, "localService": ');
    assert.equal(svc.on(), true, "a half-written file changes nothing");
    assert.deepEqual([svc.stateNow().on, svc.stateNow().phase], [true, "ready"], "the standing stands");
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
    assert.ok(!calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), "no container was removed");
    assert.ok(existsSync(file), "the half-written file was left where it was");
    assert.deepEqual(aside(file), [], "nothing was set aside");
    // The save finishes saying off: that turns it off and removes Sova's container.
    writeFileSync(file, JSON.stringify({ version: 1, localService: false }));
    assert.equal(svc.on(), false, "a file that says off turns it off");
    await settle(() => calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
    assert.ok(calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), `removed: ${calls.slice(before).join("; ")}`);
    assert.equal(svc.stateNow().phase, "off");
  });

  test("non-JSON keeps the standing and is not set aside", async () => {
    const { file, calls, svc } = await running();
    const before = calls.length;
    writeFileSync(file, "not json at all");
    assert.equal(svc.on(), true);
    assert.equal(svc.usable(), true);
    await new Promise((r) => setImmediate(r));
    assert.ok(!calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
    assert.equal(readFileSync(file, "utf8"), "not json at all", "the file is left as it is");
    assert.deepEqual(aside(file), [], "nothing was set aside");
  });

  test("a deleted file turns the service off", async () => {
    const { file, calls, svc } = await running();
    const before = calls.length;
    rmSync(file, { force: true });
    assert.equal(svc.on(), false, "no file is off");
    await settle(() => calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`));
    assert.ok(calls.slice(before).includes(`rm -f ${CONTAINER_NAME}`), `removed: ${calls.slice(before).join("; ")}`);
    assert.equal(svc.stateNow().phase, "off");
  });

  test("a newer Sova's file keeps the standing and is still refused for writes", async () => {
    const { file, svc } = await running();
    const newer = JSON.stringify({ version: 2, localService: false });
    writeFileSync(file, newer);
    assert.equal(svc.on(), true, "a newer file changes nothing");
    assert.deepEqual(aside(file), [], "a newer file is left as it is");
    await assert.rejects(() => svc.setOn(false), (err: unknown) => err instanceof StoreBlockedError && err.state === "newer" && /newer version of Sova/.test(err.message));
    assert.equal(readFileSync(file, "utf8"), newer, "the newer file was not overwritten");
    // A readable file again: the block lifts and the switch saves.
    writeFileSync(file, JSON.stringify({ version: 1, localService: true }));
    assert.equal(svc.on(), true);
    await svc.setOn(false);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { version: 1, localService: false });
    assert.equal(svc.on(), false);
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
