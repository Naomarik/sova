// Run: pnpm test -- server/extension-dev.test.ts
// Development mode for a folder extension: who turns it on and off, which edits are accepted by themselves and which
// wait, what its row, its list item and its open page hear, and how it ends. Through the real routes with no listener;
// no program runs here (server/extension-dev.integration.test.ts has those).
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { ExtensionRow } from "../shared/extension-loader";
import type { ExtensionInfo } from "../shared/protocol";

delete process.env.SOVA_EXTENSIONS_FILE;
process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
after(() => dropScratchAgentDir());

const gate = await import("./extension-gate");
const dev = await import("./extension-dev");
const ext = await import("./extensions");
const loader = await import("./extension-loader");
const { linkTrusted, setLinkTrust } = await import("./extension-link-trust");
const { buildApp } = await import("./app");
const { pageHeaders } = await import("./testing/page");
const { extensionKeys } = await import("./extension-keys");
const { setExtensionKeyCheck } = await import("./auth");
const { app } = buildApp({ extensionEntriesOf: async () => [] });

const root = realpathSync(scratchAgentDir);
const listFile = join(scratchAgentDir, "sova", "extensions.json");
const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const describeAs = (folder: string, over: object = {}) => put(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id: "notes", title: "Notes", needsContract: "1.20", page: "dist", ...over }));
const folderTitle = (folder: string) => (JSON.parse(readFileSync(join(folder, "sova-extension.json"), "utf8")) as { title: string }).title;
let n = 0;
function folderOf(over: object = {}): string {
  const folder = join(root, `ext-${++n}`);
  put(join(folder, "dist", "index.html"), "<p>first");
  describeAs(folder, over);
  return folder;
}
type Headers = Record<string, string>;
const post = (path: string, body: unknown, headers: Headers = pageHeaders(), env?: Record<string, unknown>) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, env);
const turn = (on: unknown, headers?: Headers, env?: Record<string, unknown>) => post("/api/extensions/notes/dev", { on }, headers, env);
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;
const row = async () => ((await (await app.request("/api/extensions/installed", { headers: pageHeaders() })).json()) as { rows: ExtensionRow[] }).rows.find((r) => r.id === "notes");
const info = async () => (await ext.listExtensions()).find((e: ExtensionInfo) => e.id === "notes");
const page = async () => (await app.request("/ext/notes/", { headers: pageHeaders() })).text();
const reviewed = async (body: object) => ((await (await post("/api/extensions/inspect", body)).json()) as { review: { version: string } }).review.version;
const install = async (folder: string, over: object = {}) => post("/api/extensions/install", { folder, version: await reviewed({ folder }), ...over });
/** Installed, and in Development mode. */
async function developing(over: object = {}): Promise<string> {
  const folder = folderOf(over);
  assert.equal((await install(folder, { dev: true })).status, 200);
  assert.equal(dev.devModeOn("notes"), true);
  return folder;
}
const rawEntry = () => ext.listedExtension("notes")!.raw;

beforeEach(async () => {
  dev.resetExtensionDevForTest();
  for (const f of [gate.extensionTrustFile(), dev.extensionDevFile()]) rmSync(f, { force: true });
  writeFileSync(listFile, JSON.stringify({ version: 1, extensions: [] }));
  loader.resetLoaderForTest();
  gate.resetGateForTest();
  gate.migrateTrust(() => ({}));
});

describe("who turns it on and off", () => {
  test("only the person's own click in Sova's page, by its switch or a review's tick; everyone else changes nothing", async () => {
    setExtensionKeyCheck({ isKey: (v: string) => v === "ext-key", idOf: (v: string) => (v === "ext-key" ? "notes" : null), socket() {} } as never);
    try {
      const folder = folderOf();
      const token = pageHeaders().cookie!.split("=")[1]!;
      const refused: [string, Headers, Record<string, unknown>?][] = [
        ["the extension's key", { "x-sova-token": "ext-key" }],
        ["the extension's key as a bearer", { authorization: "Bearer ext-key" }],
        ["its page", { ...pageHeaders(), referer: "http://127.0.0.1/ext/notes/" }],
        ["a frame", { ...pageHeaders(), "sec-fetch-dest": "iframe" }],
        ["a script", { "x-sova-token": token }],
        ["a chat", { "x-sova-caller": "k", "x-sova-token": token }],
        ["no mark", {}],
        ["another computer", pageHeaders(), { meshPeer: { id: "other", nodeId: "n" } }],
      ];
      const version = await reviewed({ folder });
      for (const [who, headers, env] of refused) {
        const res = await post("/api/extensions/install", { folder, version, dev: true }, headers, env);
        assert.ok([403, 404].includes(res.status), `install by ${who}: ${res.status}`);
        assert.deepEqual(dev.devExtensions(), [], `${who} installed nothing`);
      }
      assert.equal((await install(folder)).status, 200);
      for (const on of [true, false]) {
        if (!on) assert.equal((await turn(true)).status, 200);
        for (const [who, headers, env] of refused) {
          const res = await turn(on, headers, env);
          assert.ok([403, 404].includes(res.status), `${on} by ${who}: ${res.status}`);
          assert.equal(dev.devModeOn("notes"), !on, `${who} changed nothing`);
        }
      }
      assert.equal(await errorOf(await turn(true, { "x-sova-token": "ext-key" })), "Only the user turns development mode on or off. Ask them to do it in Settings → Extensions. Nothing was changed.");
      assert.equal(statSync(dev.extensionDevFile()).mode & 0o777, 0o600);
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
  });

  test("only `true` is the tick, only a boolean is the switch, and an install without it is not in the mode", async () => {
    const folder = folderOf();
    for (const tick of ["true", 1, null, undefined]) {
      assert.equal((await install(folder, { dev: tick })).status, 200);
      assert.deepEqual(dev.devExtensions(), [], String(tick));
    }
    for (const on of ["true", 1, null, undefined]) assert.equal((await turn(on)).status, 400, String(on));
    assert.equal((await post("/api/extensions/nobody/dev", { on: true })).status, 404);
    assert.equal(dev.devModeOn("notes"), false);
  });

  test("on only for one with a folder that is on as approved now, files read afresh; off at any time", async () => {
    const sentence = "This extension isn't on as you approved it, so development mode can't be turned on. Nothing was changed.";
    const refusedNow = async (what: string) => {
      const res = await turn(true);
      assert.deepEqual([res.status, await errorOf(res)], [409, sentence], what);
      assert.equal(dev.devModeOn("notes"), false, what);
    };
    const folder = folderOf();
    await install(folder);
    assert.deepEqual((await row())!.dev, { on: false }, "offered");
    writeFileSync(join(folder, "dist", "index.html"), "<p>edited, and no pass has read it");
    await refusedNow("its code changed a moment ago");
    await loader.loaderPass();
    assert.equal((await row())!.state, "changed");
    assert.equal((await row())!.dev, undefined, "not offered while Changed");
    await install(folder);
    await post("/api/extensions/notes/off", {});
    await refusedNow("turned off");
    await post("/api/extensions/notes/on", {});
    gate.forgetApproval("notes");
    await refusedNow("waiting for you");
    const bare = { id: "notes", title: "Notes", dist: join(folder, "dist") };
    writeFileSync(listFile, JSON.stringify({ version: 1, extensions: [bare] }));
    const v = await loader.versionOfRaw(bare);
    gate.recordApproval("notes", v);
    gate.forgetCodeReading("notes");
    assert.equal(ext.listedExtension("notes")!.state, "on");
    assert.equal((await row())!.dev, undefined, "no folder, no switch");
    await refusedNow("an entry with no folder");

    // Off, from every state it can be left in.
    writeFileSync(listFile, JSON.stringify({ version: 1, extensions: [] }));
    await developing();
    await post("/api/extensions/notes/off", {});
    assert.deepEqual((await row())!.dev, { on: true }, "Turn Off keeps it on, and its switch");
    assert.equal((await turn(false)).status, 200);
    assert.equal(dev.devModeOn("notes"), false);
  });

  test("a review's tick on one that is turned off turns the mode on and leaves it off", async () => {
    const folder = folderOf();
    await install(folder);
    await post("/api/extensions/notes/off", {});
    writeFileSync(join(folder, "dist", "index.html"), "<p>second");
    await loader.loaderPass();
    const res = await post("/api/extensions/notes/approve", { version: await reviewed({ id: "notes" }), dev: true });
    assert.equal(res.status, 200);
    assert.deepEqual([(await row())!.state, (await row())!.dev], ["off", { on: true }]);
    await post("/api/extensions/notes/on", {});
    assert.deepEqual([(await row())!.state, (await row())!.dev], ["running", { on: true }]);
  });

  test("a server whose environment names its list doesn't offer it, and refuses it with the reason", async () => {
    const folder = folderOf();
    await install(folder);
    process.env.SOVA_EXTENSIONS_FILE = listFile;
    try {
      const why = "This server's extensions come from a list its environment names, so development mode isn't needed here. Nothing was changed.";
      assert.equal((await row())!.dev, undefined);
      const res = await turn(true);
      assert.deepEqual([res.status, await errorOf(res)], [409, why]);
      const tick = await install(folder, { dev: true });
      assert.deepEqual([tick.status, await errorOf(tick)], [409, why]);
    } finally {
      delete process.env.SOVA_EXTENSIONS_FILE;
    }
    assert.deepEqual(dev.devExtensions(), []);
  });
});

test("a newer Sova's store refuses the switch and the tick before anything is approved or listed", async () => {
  const folder = folderOf();
  const newer = JSON.stringify({ version: 2, dev: {} });
  writeFileSync(dev.extensionDevFile(), newer);
  const tick = await install(folder, { dev: true });
  assert.equal(tick.status, 409);
  assert.match(await errorOf(tick), /newer Sova/);
  assert.deepEqual([ext.listedExtension("notes"), gate.approvalOf("notes")], [undefined, undefined]);
  assert.equal((await install(folder)).status, 200, "without the tick it installs");
  assert.equal((await turn(true)).status, 409);
  writeFileSync(join(folder, "dist", "index.html"), "<p>second");
  await loader.loaderPass();
  const was = gate.approvalOf("notes");
  assert.equal((await post("/api/extensions/notes/approve", { version: await reviewed({ id: "notes" }), dev: true })).status, 409);
  assert.deepEqual(gate.approvalOf("notes"), was);
  assert.equal(readFileSync(dev.extensionDevFile(), "utf8"), newer);
});

describe("an edit to its folder is accepted by itself", () => {
  test("a page edit: never Changed, its page on, and what is recorded is the version on disk", async () => {
    const folder = await developing();
    assert.equal((await row())!.dev!.lastChange, undefined, "no edits yet");
    await loader.loaderPass();
    assert.equal((await row())!.dev!.lastChange, undefined, "a pass over nothing new is no edit");
    writeFileSync(join(folder, "dist", "index.html"), "<p>second");
    await loader.loaderPass();
    const r = (await row())!;
    assert.deepEqual([r.state, r.dev!.on, r.dev!.line], ["running", true, undefined]);
    assert.ok(Date.now() - Date.parse(r.dev!.lastChange!) < 60_000, "the edit's time");
    assert.equal(await page(), "<p>second");
    assert.equal(gate.approvalOf("notes")!.version, (await loader.versionOfRaw(rawEntry())).version);
  });

  test("one made while Sova was down is accepted at its start, and reads Changed at no moment", async () => {
    const folder = await developing();
    writeFileSync(join(folder, "dist", "index.html"), "<p>while down");
    loader.resetLoaderForTest();
    gate.resetGateForTest();
    const stop = loader.startExtensionLoader();
    try {
      assert.equal((await row())!.state, "running", "before any pass");
      assert.equal(await page(), "<p>while down");
      await loader.loaderPass();
      assert.equal((await row())!.state, "running");
    } finally {
      stop();
    }
  });

  test("new requests take effect with nobody asked, and dropped ones end, reading your chats among them", async () => {
    const folder = await developing();
    const card = { name: "ok", title: "OK?", draws: "buttons", answer: "at-once", toolkit: 1 };
    describeAs(folder, { title: "Better Notes", cards: [card], reads: ["chats"], needsContract: "1.21" });
    await loader.loaderPass();
    assert.deepEqual([rawEntry().title, rawEntry().reads], ["Better Notes", ["chats"]]);
    assert.deepEqual((await info())!.offers?.cards?.map((c) => c.type), ["notes.ok"]);
    assert.equal((await row())!.state, "running");
    describeAs(folder, { title: "Better Notes" });
    await loader.loaderPass();
    assert.deepEqual([rawEntry().reads, (await info())!.offers], [undefined, undefined]);
  });

  test("a description that can't be used keeps the last good one live and says why, and comes back by itself", async () => {
    const folder = await developing();
    const file = join(folder, "sova-extension.json");
    const good = readFileSync(file, "utf8");
    const broken: [string, () => void, RegExp][] = [
      ["not JSON", () => writeFileSync(file, "{half"), /can't be read/],
      ["gone", () => rmSync(file), /no extension description/],
      ["a key Sova doesn't know", () => describeAs(folder, { nonsense: 1 }), /doesn't know: nonsense/],
      ["a page not built yet", () => describeAs(folder, { page: "built" }), /can't be used: page/],
      ["a newer Sova's", () => describeAs(folder, { needsContract: "1.99" }), /needs a newer Sova/],
      ["another id", () => describeAs(folder, { id: "other" }), /This folder now describes other, not notes\./],
      ["the id in other letters", () => describeAs(folder, { id: "Notes" }), /This folder now describes Notes, not notes\./],
    ];
    for (const [what, spoil, why] of broken) {
      spoil();
      writeFileSync(join(folder, "dist", "index.html"), `<p>${what}`);
      await loader.loaderPass();
      const r = (await row())!;
      assert.equal(r.state, "running", what);
      assert.match(r.dev!.line!, /^The last good description stays on\. /, what);
      assert.match(r.dev!.line!, why, what);
      assert.equal((await info())!.dev!.line, r.dev!.line, `${what}: its page's item says it too`);
      assert.equal(await page(), `<p>${what}`, `${what}: its page edits stay live`);
      const reloaded = await loader.reloadExtension("notes");
      assert.deepEqual([reloaded.restarted, reloaded.pages, reloaded.description!.ok], [false, 0, false], what);
      assert.match(reloaded.description!.reason!, why);
      assert.equal(ext.listedExtension("other"), undefined);
      writeFileSync(file, good);
      await loader.loaderPass();
      assert.equal((await row())!.dev!.line, undefined, `${what}, fixed`);
      assert.equal((await info())!.dev!.line, undefined);
    }
  });

  test("a save of the description while its files are read is not lost behind the older entry", async () => {
    const folder = await developing();
    for (let i = 0; i < 400; i++) writeFileSync(join(folder, "dist", `f${i}.js`), "1");
    const pass = loader.loaderPass();
    describeAs(folder, { title: "Saved Meanwhile" });
    await pass;
    await loader.loaderPass();
    assert.equal(rawEntry().title, "Saved Meanwhile");
    assert.equal((await row())!.state, "running");
  });

  test("a list Sova can't write keeps the last good entry on, and says so", async () => {
    const folder = await developing();
    const checkout = join(root, `checkout-${++n}`);
    mkdirSync(join(checkout, ".git"), { recursive: true });
    renameSync(listFile, join(checkout, "extensions.json"));
    const { symlinkSync } = await import("node:fs");
    symlinkSync(join(checkout, "extensions.json"), listFile);
    try {
      describeAs(folder, { title: "Unwritable" });
      await loader.loaderPass();
      const r = (await row())!;
      assert.deepEqual([r.state, r.title], ["running", "Notes"]);
      assert.match(r.dev!.line!, /^The last good description stays on\. Sova can't change the list/);
    } finally {
      rmSync(listFile);
    }
  });
});

describe("what isn't an edit to its folder waits for you", () => {
  test("an entry edited in the list file: another folder, or another key; put back, it is on again", async () => {
    const folder = await developing();
    const other = folderOf();
    writeFileSync(join(other, "dist", "index.html"), "<p>elsewhere");
    const good = readFileSync(listFile, "utf8");
    const entry = rawEntry();
    for (const [what, edited] of [
      ["folder", { ...entry, folder: other, dist: join(other, "dist") }],
      ["key", { ...entry, somethingElse: true }],
    ] as const) {
      writeFileSync(listFile, JSON.stringify({ version: 1, extensions: [edited] }));
      for (let i = 0; i < 2; i++) await loader.loaderPass();
      assert.equal((await row())!.state, "waiting", what);
      assert.notEqual(await page(), "<p>elsewhere", what);
      assert.deepEqual(dev.devExtensions().map((d) => d.id), what === "key" ? ["notes"] : [], `${what}: what a chat's own process reads`);
      assert.equal(dev.devModeOn("notes"), what === "key", `${what}: the mode is for the folder it was turned on for`);
      writeFileSync(listFile, good);
      await loader.loaderPass();
      assert.deepEqual([(await row())!.state, dev.devModeOn("notes")], ["running", true], `${what}, put back`);
    }
    assert.equal(rawEntry().folder, folder);
    // Approved where the list now points, without the tick: the mode was for the folder before.
    writeFileSync(listFile, JSON.stringify({ version: 1, extensions: [{ ...entry, folder: other, dist: join(other, "dist") }] }));
    assert.equal((await post("/api/extensions/notes/approve", { version: await reviewed({ id: "notes" }) })).status, 200);
    assert.deepEqual([(await row())!.state, dev.devExtensions()], ["running", []]);
  });

  test("Turn Off and Remove while an edit is being read win: off stays off, removed stays gone", async () => {
    const folder = await developing();
    const slow = (title: string) => {
      for (let i = 0; i < 1500; i++) writeFileSync(join(folder, "dist", `f${i}.js`), title);
      describeAs(folder, { title });
    };
    /** The edit's entry is read, and its files, a few at a time, are not all hashed yet. */
    const midway = async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
      assert.notEqual(rawEntry().title, folderTitle(folder), "the edit is still being read");
    };
    slow("One");
    let pass = loader.loaderPass();
    await midway();
    await loader.turnOff("notes");
    await pass;
    await loader.loaderPass();
    assert.deepEqual([rawEntry().off, rawEntry().title, (await row())!.state], [true, "One", "off"], "accepted, and still off");
    slow("One and a half");
    const on = loader.turnOn("notes");
    await midway();
    await loader.turnOff("notes");
    await on;
    assert.deepEqual([rawEntry().off, (await row())!.state], [true, "off"], "a Turn Off after a Turn On is the later word");
    slow("Two");
    pass = loader.loaderPass();
    await midway();
    await loader.removeExtension("notes", false);
    await pass;
    await loader.loaderPass();
    assert.equal(ext.listedExtension("notes"), undefined);
    assert.deepEqual([dev.devExtensions(), gate.approvalOf("notes")], [[], undefined]);
  });
});

describe("how it ends", () => {
  test("switched off, the last version stays approved and the next edit reads Changed", async () => {
    const folder = await developing();
    writeFileSync(join(folder, "dist", "index.html"), "<p>last");
    assert.equal((await turn(false)).status, 200);
    await loader.loaderPass();
    assert.deepEqual([(await row())!.state, (await row())!.dev], ["running", { on: false }]);
    writeFileSync(join(folder, "dist", "index.html"), "<p>after");
    await loader.loaderPass();
    assert.equal((await row())!.state, "changed");
  });

  test("Choose Folder ends it, the same folder too, and takes no tick; Remove ends it; a folder gone doesn't", async () => {
    const folder = await developing();
    const choose = async (to: string) => post("/api/extensions/notes/folder", { folder: to, version: await reviewed({ folder: to, id: "notes" }), dev: true });
    assert.equal((await choose(folder)).status, 200);
    assert.equal(dev.devModeOn("notes"), false);
    await turn(true);
    renameSync(folder, `${folder}-away`);
    await loader.loaderPass();
    assert.deepEqual([(await row())!.state, (await row())!.dev!.on], ["folder-not-found", true]);
    renameSync(`${folder}-away`, folder);
    await loader.loaderPass();
    assert.deepEqual([(await row())!.state, (await row())!.dev!.on], ["running", true]);
    await loader.removeExtension("notes", false);
    assert.deepEqual(dev.devExtensions(), []);
  });

  test("linking computers without asking is off while it is on, refused, and doesn't come back by itself", async () => {
    await install(folderOf());
    setLinkTrust("notes", true);
    assert.equal(linkTrusted("notes"), true);
    await turn(true);
    assert.equal(linkTrusted("notes"), false);
    const res = await post("/api/extensions/notes/link-trust", { on: true });
    assert.deepEqual([res.status, await errorOf(res)], [409, "Development mode is on, so this extension can't link computers without asking. Nothing was changed."]);
    assert.equal((await row())!.linkTrust, false);
    await turn(false);
    assert.equal(linkTrusted("notes"), false);
  });
});

describe("what its list item and its open page hear", () => {
  test("only an extension in the mode has `dev`; every other item is what it was", async () => {
    await install(folderOf());
    const before = JSON.stringify(await info());
    assert.ok(!before.includes("dev"));
    await turn(true);
    const on = (await info())!;
    assert.deepEqual(Object.keys(on.dev!), ["rev"]);
    assert.equal(JSON.stringify({ ...on, dev: undefined }), before);
    rmSync(join(rawEntry().dist as string, "index.html"));
    assert.equal((await info())!.dev!.noPage, true, "its page's files are gone");
    assert.ok(!JSON.stringify(ext.publishedExtensions()).includes("dev"), "nothing of it reaches another computer");
    await turn(false);
    assert.equal((await info())!.dev, undefined);
  });

  const rev = async (query = "", signal?: AbortSignal) => {
    const res = await app.request(`/api/extensions/notes/rev${query}`, { headers: pageHeaders(), ...(signal ? { signal } : {}) });
    return { status: res.status, body: (await res.json()) as { rev: number; ago?: number; line?: string } };
  };

  test("a waiting page is told at the reload, with a new revision that holds across a restart; a save alone tells it nothing", async () => {
    const folder = await developing();
    const first = await rev();
    assert.deepEqual([first.status, first.body.ago], [200, undefined], "no reload yet, and no `have` never waits");
    let told = false;
    const waiting = rev(`?have=${first.body.rev}&wait=20000`).then((r) => ((told = true), r));
    while (!dev.devPagesOf("notes")) await new Promise((r) => setImmediate(r));
    writeFileSync(join(folder, "dist", "index.html"), "<p>saved");
    await loader.loaderPass();
    assert.equal(told, false, "a save");
    const r = await loader.reloadExtension("notes");
    const heard = await waiting;
    assert.equal(r.pages, 1);
    assert.ok(heard.body.rev > first.body.rev && heard.body.ago! < 10_000);
    assert.equal(r.rev, heard.body.rev);
    dev.resetExtensionDevForTest();
    assert.equal((await rev()).body.rev, heard.body.rev, "as a fresh process");
    const again = await loader.reloadExtension("notes");
    assert.ok(again.rev > r.rev, "always growing");
    assert.equal(again.pages, 0, "no page open");
  });

  test("a wait ends with the mode, with a reason that changes, and with the page; odd numbers never hold it", async () => {
    const folder = await developing();
    const now = (await rev()).body.rev;
    const held = async () => {
      const p = rev(`?have=${now}&wait=20000`);
      while (!dev.devPagesOf("notes")) await new Promise((r) => setImmediate(r));
      return p;
    };
    const p1 = held();
    writeFileSync(join(folder, "sova-extension.json"), "{half");
    await new Promise((r) => setImmediate(r));
    await loader.loaderPass();
    const line = await p1;
    assert.equal(line.body.rev, now);
    assert.match(line.body.line!, /can't be read/);
    assert.equal(dev.devPagesOf("notes"), 1, "told of the reason and about to ask again: still an open page");
    const gone = new AbortController();
    const p2 = rev(`?have=${now}&wait=20000`);
    await new Promise((r) => setTimeout(r, 0));
    dev.bumpDevRev("notes");
    await p2.catch(() => {});
    const later = (await rev()).body.rev;
    const p4 = rev(`?have=${later}&wait=20000`, gone.signal);
    while (!dev.devPagesOf("notes")) await new Promise((r) => setImmediate(r));
    gone.abort();
    await p4.catch(() => {});
    assert.equal(dev.devPagesOf("notes"), 0, "a page that left isn't counted");
    for (const q of [`?have=nope&wait=20000`, `?have=5&wait=20000`, `?have=${later}&wait=-1`, `?have=${later}`]) assert.equal((await rev(q)).body.rev, later, q);
    const p3 = rev(`?have=${later}&wait=20000`);
    while (!dev.devPagesOf("notes")) await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    await turn(false);
    assert.equal((await p3).status, 404);
    assert.equal((await rev()).status, 404);
  });

  test("Reload Extension's action is for the mode only, needs your click, and serves one with no program", async () => {
    await install(folderOf());
    const act = (headers?: Headers) => post("/api/extensions/notes/program", { action: "reload" }, headers);
    assert.equal((await act()).status, 409, "outside the mode");
    await turn(true);
    const was = (await rev()).body.rev;
    assert.equal((await act({ ...pageHeaders(), referer: "http://127.0.0.1/ext/notes/" })).status, 403);
    assert.equal((await rev()).body.rev, was);
    assert.equal((await act()).status, 200);
    assert.ok((await rev()).body.rev > was);
    writeFileSync(join(rawEntry().folder as string, "sova-extension.json"), "{half");
    const refused = await act();
    assert.equal(refused.status, 409);
    assert.match(await errorOf(refused), /can't be read/);
  });
});

test("the tool's answers are refused outside the mode", async () => {
  await install(folderOf());
  await assert.rejects(loader.reloadExtension("notes"), /Development mode is off/);
  await assert.rejects(loader.extensionDevStatus("notes"), /Development mode is off/);
  await assert.rejects(loader.reloadExtension("nobody"), /No such extension/);
});

test("the store: any name may be an id, and a file that can't be read has nothing in the mode", () => {
  for (const id of ["constructor", "toString", "__proto__"]) assert.equal(dev.devRecordFor(id, "/x"), undefined, id);
  dev.recordDevMode("constructor", "/x", "C");
  dev.recordDevMode("__proto__", "/y", "P");
  assert.deepEqual(dev.devExtensions().map((d) => d.id).sort(), ["__proto__", "constructor"]);
  dev.forgetDevMode("__proto__");
  assert.deepEqual(dev.devExtensions().map((d) => d.id), ["constructor"]);
  writeFileSync(dev.extensionDevFile(), JSON.stringify({ version: 2, dev: { a: { folder: "/x" } } }));
  assert.throws(() => dev.recordDevMode("b", "/x", "B"), /newer Sova/, "a newer Sova's file is never written over");
  for (const bad of ["{half", "[]", JSON.stringify({ version: 2, dev: { a: { folder: "/x" } } }), JSON.stringify({ version: 1, dev: [] }), JSON.stringify({ version: 1, dev: { a: 1, b: {}, c: { folder: "" } } })]) {
    writeFileSync(dev.extensionDevFile(), bad);
    assert.deepEqual(dev.devExtensions(), [], bad);
  }
});
