// Run: pnpm test:int -- server/extension-program-rules.integration.test.ts
// What an approval does to a program, in this process: on both drivers where the host has both, a version with no
// program stops the old one and the pass keeps it stopped, and Choose Folder gives a new program a port as Install and
// Approve do; a running program is started again when Sova's note of its start doesn't match (no note, once), never one
// that reads Changed, you stopped or a Chats folder move holds, at most 5 starts a minute, and a note it can't write
// restarts nothing. On the detached driver, whose paths they read: an id reaches no file outside what the list and
// units name.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { Hono } from "hono";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-rules-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
delete process.env.SOVA_EXTENSIONS_FILE;
mkdirSync(join(root, "agent", "sessions", "live"), { recursive: true });
mkdirSync(join(root, "agent", "sova"), { recursive: true });

const loader = await import("./extension-loader");
const program = await import("./extension-program");
const ext = await import("./extensions");
const gate = await import("./extension-gate");
const { registerExtensionRoutes } = await import("./extension-routes");
const { ExtensionKeys, keyFileName } = await import("./extension-keys");
gate.migrateTrust(() => ({}));

const DRIVERS = ["detached", "systemd"] as const;
type DriverName = (typeof DRIVERS)[number];
let driverNow: DriverName = "detached";
function use(driver: DriverName): void {
  driverNow = driver;
  if (driver === "detached") process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
  else delete process.env.SOVA_PROJECT_NO_SYSTEMD;
  program.resetProgramDriverForTest();
}
// The driver this host really selects, not whether systemctl answers: a fallback must never pass as a systemd run.
use("systemd");
const hasSystemd = !(await program.noServiceManager());
use("detached");
// Each test says its driver; those that don't are the detached driver's, whose paths they read.
beforeEach(() => use("detached"));

const started = new Map<string, DriverName>();
after(async () => {
  for (const [id, driver] of started) {
    use(driver);
    await program.stopProgram(id).catch(() => {});
  }
  rmSync(root, { recursive: true, force: true });
});

const PROGRAM = `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify({ pid: process.pid }))).listen(Number(process.env.PORT), "127.0.0.1");
`;
let n = 0;
function folder(id: string, kind: "program" | "page"): string {
  const d = join(root, `f${++n}`);
  mkdirSync(d, { recursive: true });
  const desc: Record<string, unknown> = { version: 1, id, title: id, needsContract: "1.20" };
  if (kind === "program") {
    desc.backend = { run: ["node", "s.mjs"] };
    writeFileSync(join(d, "s.mjs"), PROGRAM);
  } else {
    desc.page = "dist";
    mkdirSync(join(d, "dist"));
    writeFileSync(join(d, "dist", "index.html"), "<p>");
  }
  writeFileSync(join(d, "sova-extension.json"), JSON.stringify(desc));
  started.set(id, driverNow);
  return d;
}
const install = async (d: string): Promise<string> => {
  const r = await loader.reviewFolder(d);
  assert.ok(r.ok, JSON.stringify(r));
  return loader.installFolder(d, r.review.version);
};
const state = async (id: string): Promise<string> => (await program.programStatus(id)).state;
const up = (s: string) => s === "active" || s === "activating";
const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`${what}: never`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const pageOnly = (d: string, id: string) => {
  rmSync(join(d, "s.mjs"), { force: true });
  mkdirSync(join(d, "dist"), { recursive: true });
  writeFileSync(join(d, "dist", "index.html"), "<p>");
  writeFileSync(join(d, "sova-extension.json"), JSON.stringify({ version: 1, id, title: id, needsContract: "1.20", page: "dist" }));
};

for (const driver of DRIVERS) {
  test(`approving a version with no program stops the old one, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    const d = folder(`dropapprove-${driver}`, "program");
    await install(d);
    await until("started", async () => up(await state(`dropapprove-${driver}`)));
    pageOnly(d, `dropapprove-${driver}`);
    const r = await loader.reviewEntry(`dropapprove-${driver}`);
    assert.ok(r.ok, JSON.stringify(r));
    await loader.approveExtension(`dropapprove-${driver}`, r.review.version);
    assert.ok(!up(await state(`dropapprove-${driver}`)), "the approve stopped it");
  });

  test(`approving an extension that is off does not start its program, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    const id = `offapprove-${driver}`;
    const d = folder(id, "program");
    await install(d);
    await until("started", async () => up(await state(id)));
    await loader.turnOff(id);
    await until("turned off", async () => !up(await state(id)));
    assert.equal(ext.listedExtension(id)?.raw.off, true, "the extension is off");
    // The folder changes, so it needs approval again; it stays off through the approval.
    writeFileSync(join(d, "s.mjs"), `${PROGRAM}// changed\n`);
    const r = await loader.reviewEntry(id);
    assert.ok(r.ok, JSON.stringify(r));
    await loader.approveExtension(id, r.review.version);
    assert.equal(await state(id).then(up), false, "approving an extension that is off did not start its program");
    assert.equal(ext.listedExtension(id)?.raw.off, true, "it stays off");
  });

  test(`choosing a folder with no program stops the old one, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    const d = folder(`dropchoose-${driver}`, "program");
    await install(d);
    await until("started", async () => up(await state(`dropchoose-${driver}`)));
    const to = folder(`dropchoose-${driver}`, "page");
    const r = await loader.reviewFolder(to, `dropchoose-${driver}`);
    assert.ok(r.ok, JSON.stringify(r));
    await loader.chooseFolder(`dropchoose-${driver}`, to, r.review.version);
    assert.ok(!up(await state(`dropchoose-${driver}`)), "the choice stopped it");
  });

  test(`a pass, and a restart of the pass, stop a unit whose active entry has no program, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    const d = folder(`leftover-${driver}`, "page");
    await install(d);
    const spec = { id: `leftover-${driver}`, run: [process.execPath, join(d, "left.mjs")], folder: d, api: `http://127.0.0.1:${await program.freePort()}` };
    writeFileSync(spec.run[1]!, PROGRAM);
    await program.startProgram(spec);
    assert.ok(up(await state(`leftover-${driver}`)), "a leftover unit runs");
    assert.equal(ext.listedExtension(`leftover-${driver}`)?.state, "on");
    await loader.loaderPass();
    assert.ok(!up(await state(`leftover-${driver}`)), "the pass stopped it");

    await program.startProgram(spec);
    assert.ok(up(await state(`leftover-${driver}`)), "a leftover unit runs again");
    loader.resetLoaderForTest();
    const stop = loader.startExtensionLoader();
    try {
      await until("a restart of the pass stops it", async () => !up(await state(`leftover-${driver}`)));
    } finally {
      stop();
    }
  });

  test(`Choose Folder gives a new program a port; Start and Restart Program work, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    const d = folder(`gainsprogram-${driver}`, "page");
    await install(d);
    assert.equal(await state(`gainsprogram-${driver}`).then(up), false);
    const to = folder(`gainsprogram-${driver}`, "program");
    const r = await loader.reviewFolder(to, `gainsprogram-${driver}`);
    assert.ok(r.ok, JSON.stringify(r));
    await loader.chooseFolder(`gainsprogram-${driver}`, to, r.review.version);
    const api = ext.listedExtension(`gainsprogram-${driver}`)?.raw.api;
    assert.equal(typeof api, "string", "the entry has an address");
    assert.ok(up(await state(`gainsprogram-${driver}`)), "the unit runs");
    const pid = async () => ((await (await fetch(`${api}/api/health`)).json()) as { pid: number }).pid;
    let first = 0;
    await until("it answers", async () => {
      first = await pid().catch(() => 0);
      return first > 0;
    });
    await loader.programAction(`gainsprogram-${driver}`, "restart");
    let second = 0;
    await until("Restart Program runs a new process", async () => {
      second = await pid().catch(() => 0);
      return second > 0 && second !== first;
    });
    await loader.programAction(`gainsprogram-${driver}`, "stop");
    await until("stopped", async () => !up(await state(`gainsprogram-${driver}`)));
    await loader.programAction(`gainsprogram-${driver}`, "start");
    await until("Start runs it", async () => (await pid().catch(() => 0)) > 0);
  });
}

// ---- a running program checked against Sova's note of its start (§app.extensions/program) ----------------------

const notePath = (id: string) => join(root, "agent", "sova", "extension-programs", "started", `${id}.json`);
/** A program started before Sova kept notes: its note gone, from the file and from this process's memory. */
const dropNote = (id: string) => {
  rmSync(notePath(id), { force: true });
  program.forgetStartNotesForTest();
};
const pidOf = async (id: string): Promise<number | null> => (await program.programStatus(id)).pid;
/** One that reads chats, so the chats folder Sova hands it is part of what it was started with. The case that
    installs one removes it when it ends: a Chats folder move holds every chats reader on the list, whichever driver
    started it, and the other driver's cases share this list. */
function chatsReader(id: string): string {
  const d = folder(id, "program");
  const desc = JSON.parse(readFileSync(join(d, "sova-extension.json"), "utf8"));
  writeFileSync(join(d, "sova-extension.json"), JSON.stringify({ ...desc, needsContract: "1.21", reads: ["chats"] }));
  return d;
}
const running = async (id: string): Promise<number> => {
  await until(`${id} runs`, async () => up(await state(id)) && (await pidOf(id)) !== null);
  return (await pidOf(id))!;
};

for (const driver of DRIVERS) {
  const skip = driver === "systemd" && !hasSystemd ? "no systemd user manager" : false;

  test(`a running program with no note of its start is started again once, then left running, on ${driver}`, { timeout: 60_000, skip }, async () => {
    use(driver);
    const id = `nonote-${driver}`;
    await install(folder(id, "program"));
    const first = await running(id);
    for (let i = 0; i < 2; i++) await loader.loaderPass();
    assert.equal(await pidOf(id), first, "a program with its note is left as it is");
    dropNote(id);
    await loader.loaderPass();
    const second = await running(id);
    assert.notEqual(second, first, "no note: started again");
    assert.ok(existsSync(notePath(id)), "and noted");
    for (let i = 0; i < 3; i++) await loader.loaderPass();
    assert.equal(await pidOf(id), second, "once only");
  });

  test(`a program that reads Changed, or that you stopped, is never started again for its note, on ${driver}`, { timeout: 60_000, skip }, async () => {
    use(driver);
    const id = `changednote-${driver}`;
    const d = folder(id, "program");
    await install(d);
    const first = await running(id);
    writeFileSync(join(d, "s.mjs"), `${PROGRAM}// changed in place\n`);
    dropNote(id);
    await loader.loaderPass();
    assert.equal(ext.listedExtension(id)?.state, "changed");
    for (let i = 0; i < 2; i++) await loader.loaderPass();
    assert.equal(await pidOf(id), first, "Changed: the old program keeps running, untouched");

    const sid = `stoppednote-${driver}`;
    await install(folder(sid, "program"));
    await running(sid);
    await loader.programAction(sid, "stop");
    dropNote(sid);
    for (let i = 0; i < 2; i++) await loader.loaderPass();
    assert.ok(!up(await state(sid)), "a program you stopped stays stopped");
  });

  test(`a program held for a Chats folder move is not started again before the release, on ${driver}`, { timeout: 60_000, skip }, async () => {
    use(driver);
    const id = `heldnote-${driver}`;
    await install(chatsReader(id));
    try {
      await running(id);
      // The hold takes every program on the list that reads chats: here only this case's own, since every case that
      // installs one removes it when it ends.
      assert.deepEqual(await loader.holdChatReaders(), [id]);
      assert.ok(!up(await state(id)), "the hold stopped it");
      // As if its stop had failed: it runs during the hold, with no note matching what Sova would hand it now.
      const l = ext.listedExtension(id)!;
      await program.startProgram({ id, run: l.raw.run as string[], folder: l.raw.folder as string, api: l.raw.api as string });
      const during = await running(id);
      dropNote(id);
      for (let i = 0; i < 2; i++) await loader.loaderPass();
      assert.equal(await pidOf(id), during, "held: left as it is");
      await loader.releaseChatReaders();
      const after = await running(id);
      assert.notEqual(after, during, "released: started again with the chats folder in force");
    } finally {
      await loader.releaseChatReaders();
      // A removal that failed shows as the next driver's hold taking this id too.
      await loader.removeExtension(id, true).catch(() => {});
    }
  });

  test(`a note that never matches restarts a program at most 5 times a minute, on ${driver}`, { timeout: 90_000, skip }, async () => {
    use(driver);
    const id = `burst-${driver}`;
    const homes = [join(root, `homes-a-${driver}`), join(root, `homes-b-${driver}`)];
    for (const h of homes) mkdirSync(h, { recursive: true });
    const was = process.env.SOVA_CHAT_HOMES_ROOT;
    process.env.SOVA_CHAT_HOMES_ROOT = homes[0]!;
    try {
      await install(chatsReader(id));
      const pids = new Set([await running(id)]);
      // Each pass hands it the other chats folder: every pass finds it running with something else.
      for (let i = 1; i <= 8; i++) {
        process.env.SOVA_CHAT_HOMES_ROOT = homes[i % 2]!;
        await loader.loaderPass();
        pids.add(await running(id));
      }
      assert.equal(pids.size, 5, "the install's start and 4 restarts: the limit of 5 starts in 60 s holds");
    } finally {
      if (was === undefined) delete process.env.SOVA_CHAT_HOMES_ROOT;
      else process.env.SOVA_CHAT_HOMES_ROOT = was;
      // A removal that failed shows as the next driver's hold taking this id too.
      await loader.removeExtension(id, true).catch(() => {});
    }
  });

  test(`a note that can't be written is kept in memory and restarts nothing, on ${driver}`, { timeout: 60_000, skip }, async () => {
    use(driver);
    const id = `unwritable-${driver}`;
    const dir = dirname(notePath(id));
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dirname(dir), { recursive: true });
    writeFileSync(dir, "a file where the notes' folder goes");
    try {
      await install(folder(id, "program"));
      const first = await running(id);
      for (let i = 0; i < 3; i++) await loader.loaderPass();
      assert.equal(await pidOf(id), first, "no restart for the note it couldn't write");
      assert.ok(!existsSync(notePath(id)));
    } finally {
      rmSync(dir, { force: true });
    }
  });
}

test("the log route answers only for an id on the list or among the units", async () => {
  const app = new Hono();
  registerExtensionRoutes(app);
  const log = (id: string) => app.request(`/api/extensions/${encodeURIComponent(id)}/log`);
  // The unit's name is `<prefix>../../../secret`: the prefix's segment and two more above the driver's log folder.
  const secret = join(root, "agent", "sova", "extension-programs", "secret.log");
  mkdirSync(dirname(secret), { recursive: true });
  writeFileSync(secret, "SECRET LINE\n");
  const res = await log("../../../secret");
  const text = await res.text();
  assert.equal(res.status, 404, `an encoded ../ answered ${res.status}: ${text}`);
  assert.ok(!text.includes("SECRET"), text);
  assert.equal((await log("nobody")).status, 404);

  const d = folder("logged", "page");
  await install(d);
  assert.equal((await log("logged")).status, 200, "one on the list");
  const orphan = folder("orphan", "program");
  await program.startProgram({ id: "orphan", run: ["node", "s.mjs"], folder: orphan, api: `http://127.0.0.1:${await program.freePort()}` });
  assert.equal(ext.listedExtension("orphan"), undefined);
  assert.equal((await log("orphan")).status, 200, "one among the units");
});

test("removing a broken entry named with a path deletes nothing outside its data", async () => {
  const victim = join(root, "agent", "victim");
  mkdirSync(victim, { recursive: true });
  writeFileSync(join(victim, "keep"), "1");
  const listFile = join(root, "agent", "sova", "extensions.json");
  const list = JSON.parse(readFileSync(listFile, "utf8"));
  list.extensions.push({ id: "../../victim", title: "Broken" });
  writeFileSync(listFile, JSON.stringify(list));
  await loader.removeExtension("../../victim", true);
  assert.ok(existsSync(join(victim, "keep")), "what lies outside extension-data is untouched");
  assert.ok(!JSON.parse(readFileSync(listFile, "utf8")).extensions.some((e: { id: string }) => e.id === "../../victim"), "the entry left the list");
});

test("removing a broken entry named .. deletes no state", async () => {
  const listFile = join(root, "agent", "sova", "extensions.json");
  const list = JSON.parse(readFileSync(listFile, "utf8"));
  list.extensions.push({ id: "..", title: "Broken" });
  writeFileSync(listFile, JSON.stringify(list));
  await loader.removeExtension("..", true);
  assert.ok(existsSync(listFile), "the state folder is still there");
  assert.ok(!JSON.parse(readFileSync(listFile, "utf8")).extensions.some((e: { id: string }) => e.id === ".."), "the entry left the list");
});

test("a ../ id in the trust file stops and deletes nothing, and its approval is forgotten", async () => {
  // A real unit's record, copied where the bad id's unit name would lead: stopping that name would kill this process.
  const d = folder("bystander", "program");
  await program.startProgram({ id: "bystander", run: ["node", "s.mjs"], folder: d, api: `http://127.0.0.1:${await program.freePort()}` });
  assert.ok(up(await state("bystander")));
  const programs = join(root, "agent", "sova", "extension-programs");
  const record = join(programs, "procs", `${program.unitPrefix()}bystander.json`);
  const planted = join(programs, "victim.json");
  writeFileSync(planted, readFileSync(record));
  const bad = "../../../victim";
  gate.recordApproval(bad, { version: "v", entry: "e", code: "c", sig: "s" });
  for (let i = 0; i < 4; i++) await loader.loaderPass();
  assert.ok(existsSync(planted), "the file the id leads to is still there");
  assert.ok(up(await state("bystander")), "the process its record names still runs");
  assert.equal(gate.approvedIds().includes(bad), false, "the approval is forgotten");
});

test("a program's unit name and data folder refuse an id that isn't one", () => {
  for (const bad of ["..", ".", "../x", "a/b", ""]) {
    assert.throws(() => program.unitOf(bad), /Not an extension.s id/, `unitOf(${bad})`);
    assert.throws(() => program.extensionDataDir(bad), /Not an extension.s id/, `extensionDataDir(${bad})`);
  }
  assert.ok(program.unitOf("a.b_c-D").endsWith("a.b_c-D"));
  assert.ok(program.extensionDataDir("a.b").endsWith(join("extension-data", "a.b")));
});

test("a ../ id in the key hashes loses its record and deletes no file", () => {
  const hashFile = join(root, "agent", "sova", "bad-key-hashes.json");
  const dir = join(root, "agent", "sova", "bad-keys", "inner");
  mkdirSync(dir, { recursive: true });
  const bad = "../outside";
  const leads = join(dir, keyFileName(bad));
  writeFileSync(leads, "keep\n");
  writeFileSync(hashFile, JSON.stringify({ version: 1, keys: { [bad]: { hash: "a".repeat(64), issuedAt: "2026-01-01T00:00:00.000Z" } } }));
  const keys = new ExtensionKeys({ dir: () => dir, hashFile: () => hashFile, installed: () => [] });
  for (let i = 0; i < 4; i++) keys.sync();
  assert.ok(existsSync(leads), "the file the id leads to is still there");
  assert.ok(!readFileSync(hashFile, "utf8").includes("outside"), "its record is gone");
});
