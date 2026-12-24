// Run: pnpm test:int -- server/extension-dev-program.integration.test.ts
// Development mode and an extension's program, on both drivers where the host has both, in this process: accepting an
// edit starts, restarts and stops nothing; a pass and a Sova start bring back only the code last started; a reload
// restarts exactly for that program's code or command; Stop and Turn Off hold; a program its description dropped runs on
// until a reload; your own start runs the files as they are.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import type { ExtensionReloadResult } from "../shared/extension-loader";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-dev-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
delete process.env.SOVA_EXTENSIONS_FILE;
mkdirSync(join(root, "agent", "sessions", "live"), { recursive: true });
mkdirSync(join(root, "agent", "sova"), { recursive: true });

const loader = await import("./extension-loader");
const program = await import("./extension-program");
const ext = await import("./extensions");
const gate = await import("./extension-gate");
const dev = await import("./extension-dev");
const { rowOf } = await import("./extension-routes");
gate.migrateTrust(() => ({}));

const DRIVERS = ["detached", "systemd"] as const;
type DriverName = (typeof DRIVERS)[number];
function use(driver: DriverName): void {
  if (driver === "detached") process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
  else delete process.env.SOVA_PROJECT_NO_SYSTEMD;
  program.resetProgramDriverForTest();
}
use("systemd");
const hasSystemd = !(await program.noServiceManager());

const made: [string, DriverName][] = [];
after(async () => {
  for (const [id, driver] of made) {
    use(driver);
    await program.stopProgram(id).catch(() => {});
  }
  rmSync(root, { recursive: true, force: true });
});

/** Answers its health with its pid, the version its file says, its arguments and whether it was handed the chats folder. */
const source = (version: string) => `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify({ pid: process.pid, version: ${JSON.stringify(version)}, args: process.argv.slice(2), chats: !!process.env.SOVA_CHATS_DIR }))).listen(Number(process.env.PORT), "127.0.0.1");
`;
const put = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const describeAs = (folder: string, id: string, over: object = {}) =>
  put(join(folder, "sova-extension.json"), JSON.stringify({ version: 1, id, title: id, needsContract: "1.21", page: "web", backend: { run: ["node", "s.mjs"] }, ...over }));
interface Answer {
  pid: number;
  version: string;
  args: string[];
  chats: boolean;
}
const asked = async (api: unknown): Promise<Answer | null> => {
  try {
    return (await (await fetch(`${api as string}/api/health`)).json()) as Answer;
  } catch {
    return null;
  }
};
const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`${what}: never`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const passes = async (n = 2) => {
  for (let i = 0; i < n; i++) await loader.loaderPass();
};
/** As a Sova restart: nothing remembered but the files, and the loader's own start. */
async function sovaRestart(): Promise<void> {
  loader.resetLoaderForTest();
  gate.resetGateForTest();
  const stop = loader.startExtensionLoader();
  stop();
  await passes();
}

for (const driver of DRIVERS) {
  describe(`on ${driver}`, { skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, () => {
    let n = 0;
    /** An extension with a page and a program in one folder, installed with the review's tick, answering. */
    async function developing(over: object = {}, tick = true) {
      use(driver);
      const id = `dev-${driver}-${++n}`;
      const folder = join(root, id);
      put(join(folder, "web", "index.html"), "<p>");
      put(join(folder, "s.mjs"), source("one"));
      describeAs(folder, id, over);
      made.push([id, driver]);
      const r = await loader.reviewFolder(folder);
      assert.ok(r.ok, JSON.stringify(r));
      await loader.installFolder(folder, r.review.version, tick);
      const raw = () => ext.listedExtension(id)!.raw;
      const api = raw().api;
      const now = () => asked(api);
      await until("it answers", async () => !!(await now()));
      const up = async () => ["active", "activating"].includes((await program.programStatus(id)).state);
      return {
        id,
        folder,
        raw,
        api,
        now,
        up,
        pid: async () => (await now())?.pid,
        edit: (version: string) => put(join(folder, "s.mjs"), source(version)),
        describe: (o: object = {}) => describeAs(folder, id, { ...over, ...o }),
        reload: (opts?: { restart?: boolean }): Promise<ExtensionReloadResult> => loader.reloadExtension(id, opts),
        row: async () => rowOf(ext.listedExtension(id)!),
        crash: async () => {
          process.kill((await now())!.pid, "SIGKILL");
          await until("it died", async () => !(await up()));
        },
        remove: () => loader.removeExtension(id, true),
      };
    }

    test("an accepted edit to its code, its command or what it reads leaves it running as it was; a reload runs it", { timeout: 90_000 }, async () => {
      const x = await developing();
      const first = await x.pid();
      for (const [what, edit] of [
        ["its code", () => x.edit("two")],
        ["its command", () => x.describe({ backend: { run: ["node", "s.mjs", "--more"] }, reads: ["chats"] })],
      ] as const) {
        edit();
        await passes(3);
        assert.equal(await x.pid(), first, what);
        const row = await x.row();
        assert.deepEqual([row.state, row.dev!.line], ["running", "Its program's code changed. It runs at the next reload."], what);
        const st = await loader.extensionDevStatus(x.id);
        assert.deepEqual([st.waiting, st.restarted], [true, false], "the AI is told what runs is older");
      }
      const r = await x.reload();
      assert.deepEqual([r.state, r.restarted, r.waiting, r.line], ["running", true, undefined, undefined]);
      const second = (await x.now())!;
      assert.deepEqual([second.version, second.args, second.chats], ["two", ["--more"], true]);
      assert.notEqual(second.pid, first);
      assert.equal((await x.row()).dev!.line, undefined);

      // What it reads, dropped: gone from the entry at once, and from the program at its next start.
      x.describe({ backend: { run: ["node", "s.mjs", "--more"] } });
      await passes();
      assert.deepEqual([x.raw().reads, (await x.now())!.pid], [undefined, second.pid]);
      // It still holds the chats folder it was started with, so a move of that folder stops it, and it waits after.
      assert.deepEqual(await loader.holdChatReaders(), [x.id]);
      assert.equal(await x.up(), false);
      await loader.releaseChatReaders();
      await passes();
      assert.equal(await x.up(), false);
      assert.equal((await x.reload()).state, "running");
      assert.equal((await x.now())!.chats, false);
      await x.remove();
    });

    test("a reload restarts for the program's code only: not for the page or the description's words, once for one edit asked twice, and when told to", { timeout: 90_000 }, async () => {
      const x = await developing();
      const first = await x.pid();
      put(join(x.folder, "web", "index.html"), "<p>two");
      x.describe({ title: "Better" });
      const page = await x.reload();
      assert.deepEqual([page.restarted, page.state, await x.pid()], [false, "running", first], "a page edit in a separate folder");
      assert.equal(x.raw().title, "Better");
      x.edit("two");
      const both = await Promise.all([x.reload(), x.reload()]);
      assert.deepEqual([both.filter((r) => r.restarted).length, both.map((r) => r.state)], [1, ["running", "running"]]);
      const second = await x.pid();
      // The code a program was started with is kept across a Sova restart.
      await sovaRestart();
      assert.equal((await x.reload()).restarted, false);
      assert.equal(await x.pid(), second);
      assert.equal((await x.reload({ restart: true })).restarted, true);
      assert.notEqual(await x.pid(), second);
      await x.remove();
    });

    test("a save while the program starts isn't taken for the code that runs: the next reload runs it", { timeout: 90_000 }, async () => {
      const x = await developing();
      for (let i = 0; i < 3000; i++) writeFileSync(join(x.folder, `a${i}.txt`), "1");
      x.edit("two");
      const note = join(root, "agent", "sova", "extension-programs", "started", `${x.id}.json`);
      const before = readFileSync(note, "utf8");
      const noted = () => (existsSync(note) ? readFileSync(note, "utf8") : before);
      const reloading = x.reload();
      while (noted() === before) await new Promise((r) => setImmediate(r));
      x.edit("saved during the start");
      const r = await reloading;
      assert.deepEqual([r.restarted, r.waiting], [true, true]);
      assert.equal((await x.reload()).restarted, true);
      assert.equal((await x.now())!.version, "saved during the start");
      await x.remove();
    });

    test("with edits waiting, a program that exits, or a Sova start, brings nothing back; the code last started comes back by itself", { timeout: 90_000 }, async () => {
      const x = await developing();
      x.edit("two");
      await x.crash();
      await passes();
      assert.equal(await x.up(), false, "the pass");
      const row = await x.row();
      assert.deepEqual([row.state, row.line, row.dev!.line], ["stopped", undefined, "Its program is stopped, waiting for a reload."]);
      await sovaRestart();
      assert.equal(await x.up(), false, "a Sova start");
      x.edit("one");
      await passes();
      await until("the code it last ran, put back", async () => (await x.now())?.version === "one");
      await x.crash();
      await passes();
      await until("a crash alone", async () => (await x.now())?.version === "one");
      await x.remove();
    });

    test("a Chats folder move holds it; after it, unchanged code comes back and edited code waits", { timeout: 90_000 }, async () => {
      const x = await developing({ reads: ["chats"] });
      for (const edited of [false, true]) {
        if (edited) x.edit("two");
        assert.deepEqual(await loader.holdChatReaders(), [x.id]);
        assert.equal(await x.up(), false);
        await loader.releaseChatReaders();
        await passes();
        if (edited) assert.equal(await x.up(), false, "edited: it waits");
        else await until("unchanged: it comes back", async () => !!(await x.now()));
      }
      await x.remove();
    });

    test("your Stop holds through edits, reloads and the page's own reload; Turn Off too; your Start and Restart run the files as they are", { timeout: 120_000 }, async () => {
      const x = await developing();
      await loader.programAction(x.id, "stop");
      x.edit("two");
      const r = await x.reload({ restart: true });
      assert.deepEqual([r.state, r.held, r.restarted], ["stopped", "stop", false]);
      const was = dev.devRecordOf(x.id)!.rev;
      await loader.programAction(x.id, "reload");
      assert.ok(dev.devRecordOf(x.id)!.rev > was, "the page is told all the same");
      await passes();
      assert.equal(await x.up(), false);
      await loader.programAction(x.id, "start");
      await until("your Start runs the edit", async () => (await x.now())?.version === "two");

      await loader.programAction(x.id, "stop");
      x.edit("three");
      await loader.programAction(x.id, "restart");
      assert.equal((await x.now())!.version, "three", "Restart Program clears the stop and runs the edit");

      await loader.turnOff(x.id);
      x.edit("four");
      const off = await x.reload({ restart: true });
      assert.deepEqual([off.state, off.restarted, off.pages], ["off", false, 0]);
      await assert.rejects(loader.programAction(x.id, "reload"), /isn't on/);
      await passes();
      assert.equal(await x.up(), false);
      await loader.turnOn(x.id);
      await until("Turn On runs the edit", async () => (await x.now())?.version === "four");
      await Promise.all([loader.turnOff(x.id), loader.turnOn(x.id), loader.turnOff(x.id)]);
      await passes();
      assert.deepEqual([await x.up(), x.raw().off], [false, true], "the last of them holds");
      await loader.turnOn(x.id);
      await until("on again", async () => !!(await x.now()));

      // A stop while a reload waits for an answer isn't undone by it.
      put(join(x.folder, "s.mjs"), "setInterval(() => {}, 1000);\n");
      const reloading = x.reload();
      await until("it started again", async () => (await x.up()) && !(await x.now()));
      await loader.programAction(x.id, "stop");
      assert.equal((await reloading).state, "stopped");
      await passes();
      assert.equal(await x.up(), false);
      await x.remove();
    });

    for (const tick of [true, false])
      test(`${tick ? "in" : "outside"} the mode, a Stop or a Turn Off that comes while your Start or Restart Program still reads the folder is the later word`, { timeout: 90_000 }, async () => {
        const x = await developing({}, tick);
        for (let i = 0; i < 3000; i++) writeFileSync(join(x.folder, "web", `f${i}.js`), "1");
        if (!tick) {
          const r = await loader.reviewEntry(x.id);
          assert.ok(r.ok);
          await loader.approveExtension(x.id, r.review.version);
        }
        for (const action of ["start", "restart"])
          for (const later of [() => loader.programAction(x.id, "stop"), () => loader.turnOff(x.id)]) {
            await loader.programAction(x.id, "stop");
            // Its files' times move, so they are read again, whole.
            for (let i = 0; i < 3000; i++) writeFileSync(join(x.folder, "web", `f${i}.js`), "1");
            const mine = loader.programAction(x.id, action).catch(() => {});
            for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
            assert.equal(await x.up(), false, "still reading");
            await later();
            await mine;
            assert.equal(await x.up(), false, `${action}, then ${later}`);
            await passes();
            assert.equal(await x.up(), false, `${action}, then ${later}, and after passes`);
            if (x.raw().off) await loader.turnOn(x.id);
            else await loader.programAction(x.id, "start");
            await until("your next word starts it", async () => !!(await x.now()));
          }
        await x.remove();
      });

    test("while its description can't be used a reload restarts nothing; your Restart runs the files with the last good command", { timeout: 90_000 }, async () => {
      const x = await developing({ backend: { run: ["node", "s.mjs", "--good"] } });
      const first = await x.pid();
      put(join(x.folder, "sova-extension.json"), "{half");
      x.edit("two");
      const r = await x.reload({ restart: true });
      assert.deepEqual([r.restarted, r.description!.ok, await x.pid()], [false, false, first]);
      await assert.rejects(loader.programAction(x.id, "reload"), /can't be read/);
      assert.equal(await x.pid(), first);
      await loader.programAction(x.id, "restart");
      const now = (await x.now())!;
      assert.deepEqual([now.version, now.args], ["two", ["--good"]]);
      await x.remove();
    });

    test("a program its description no longer names runs on at its address until a reload stops it; a new one waits for a reload", { timeout: 90_000 }, async () => {
      const x = await developing();
      const first = await x.pid();
      x.describe({ backend: undefined });
      await passes(3);
      assert.equal(await x.pid(), first);
      assert.equal(x.raw().api, x.api);
      // Even with nothing noted of how it was started, which starts any other program again.
      rmSync(join(root, "agent", "sova", "extension-programs", "started", `${x.id}.json`), { force: true });
      await sovaRestart();
      assert.equal(await x.pid(), first, "a Sova start leaves it too");
      const r = await x.reload();
      assert.deepEqual([r.state, r.restarted, await x.up(), x.raw().run, x.raw().api], ["running", false, false, undefined, undefined]);
      x.describe({ backend: { run: ["node", "s.mjs", "--again"] } });
      await passes();
      assert.equal(typeof x.raw().api, "string", "it has an address");
      assert.equal(await x.up(), false, "and hasn't started");
      assert.equal((await x.reload()).state, "running");
      assert.deepEqual((await asked(x.raw().api))!.args, ["--again"]);
      await x.remove();
    });

    test("a program that can't start: the reload says why without waiting it out, and nothing starts it over and over", { timeout: 90_000 }, async () => {
      const x = await developing();
      put(join(x.folder, "s.mjs"), 'console.log("about to fail"); throw new Error("broken on purpose");\n');
      const at = Date.now();
      const r = await x.reload();
      assert.ok(Date.now() - at < 15_000, "no 20 s wait on a dead program");
      assert.deepEqual([r.state, r.restarted], ["stopped", true]);
      await until("its log says why", async () => (await loader.extensionDevStatus(x.id)).log.some((l) => l.text.includes("broken on purpose")));
      const starts = async () => (await program.programLog(x.id, 200)).filter((l) => l.text.includes("about to fail")).length;
      const before = await starts();
      await passes(3);
      await sovaRestart();
      assert.deepEqual([await starts(), await x.up()], [before, false]);

      x.describe({ backend: { run: ["sova-test-no-such-program"] } });
      const lost = await x.reload();
      assert.deepEqual([lost.state, lost.restarted, lost.line], ["stopped", false, "Couldn't find sova-test-no-such-program."]);
      await passes();
      assert.equal(await x.up(), false);
      x.describe();
      x.edit("fixed");
      assert.equal((await x.reload()).state, "running");
      assert.equal((await x.now())!.version, "fixed");
      await x.remove();
    });

    test("the AI's restarts of unchanged code stop at 5 starts in 60 s; changed code or a changed command starts all the same, and your Stop and Turn Off still win", { timeout: 120_000 }, async () => {
      const x = await developing();
      for (let i = 2; i <= 5; i++) assert.equal((await x.reload({ restart: true })).restarted, true, `start ${i}`);
      const fifth = await x.pid();
      const r = await x.reload({ restart: true });
      assert.deepEqual([r.restarted, r.held, await x.pid()], [false, "limit", fifth]);
      x.edit("two");
      const fixed = await x.reload();
      assert.deepEqual([fixed.restarted, fixed.held, fixed.state, (await x.now())!.version], [true, undefined, "running", "two"]);
      assert.equal((await x.reload({ restart: true })).held, "limit", "that code has started now");
      x.describe({ backend: { run: ["node", "s.mjs", "--more"] } });
      assert.deepEqual([(await x.reload()).restarted, (await x.now())!.args], [true, ["--more"]]);
      await loader.programAction(x.id, "reload");
      assert.equal((await x.reload({ restart: true })).held, "limit", "your own button isn't held to it, and counts");

      await loader.programAction(x.id, "stop");
      x.edit("three");
      const stopped = await x.reload();
      assert.deepEqual([stopped.restarted, stopped.held, await x.up()], [false, "stop", false]);
      await loader.turnOff(x.id);
      x.edit("four");
      const off = await x.reload();
      assert.deepEqual([off.state, off.restarted, await x.up()], ["off", false, false]);
      await x.remove();
    });

    test("a program Sova started over and over until the limit: its error shows, and the fix starts at the first reload with only its own log", { timeout: 120_000 }, async () => {
      const x = await developing();
      const broken = 'console.log("about to fail");\nthrow new Error("broken on purpose");\n';
      put(join(x.folder, "s.mjs"), broken);
      const said = async () => (await loader.extensionDevStatus(x.id)).log.map((l) => l.text).join("\n");
      const starts = async () => (await program.programLog(x.id, 200)).filter((l) => l.text.includes("about to fail")).length;
      await loader.programAction(x.id, "restart");
      // As after an install, which waits for no answer: the pass brings it back each time it exits.
      program.keepRanCode(x.id, { code: program.ranCodeOf(x.id)!.code });
      for (let i = 2; i <= 5; i++) {
        await until(`it exited ${i}`, async () => !(await x.up()));
        await loader.loaderPass();
        await until(`start ${i}`, async () => (await starts()) >= i);
      }
      await until("it exited", async () => !(await x.up()));
      await passes(3);
      assert.equal(await starts(), 5, "the pass stops at the limit");
      await until("its latest error shows", async () => (await said()).includes("broken on purpose"));
      assert.equal((await said()).split("about to fail").length, 2, "of one run");
      assert.equal((await x.reload({ restart: true })).held, "limit");

      put(join(x.folder, "s.mjs"), `console.log("fixed now");\n${source("fixed")}`);
      const r = await x.reload();
      assert.deepEqual([r.restarted, r.held, r.state, r.logOf], [true, undefined, "running", undefined]);
      await until("its own words", async () => (await said()).includes("fixed now"));
      assert.doesNotMatch(await said(), /about to fail|broken on purpose/);
      assert.doesNotMatch(r.log.map((l) => l.text).join("\n"), /about to fail|broken on purpose/);
      const whole = await program.programRunLog(x.id, 200);
      const at = whole.log.findIndex((l) => l.text === "fixed now");
      assert.ok(whole.from !== null && whole.from > 0 && whole.from <= at, "the log verb still has the earlier runs, and knows where this one starts");
      assert.match(whole.log.slice(0, whole.from!).map((l) => l.text).join("\n"), /broken on purpose/);
      await x.remove();
    });

    test("the same code just started again and silent shows the run before's error, said to be that; a fix that is slow to answer never does", { timeout: 90_000 }, async () => {
      const x = await developing();
      const flag = join(root, `${x.id}.fail`);
      const code = `import { existsSync } from "node:fs";\nif (existsSync(${JSON.stringify(flag)})) throw new Error("broken on purpose");\nsetInterval(() => {}, 1000);\n`;
      put(flag, "");
      put(join(x.folder, "s.mjs"), code);
      await loader.programAction(x.id, "restart");
      await until("its error", async () => (await loader.extensionDevStatus(x.id)).log.some((l) => l.text.includes("broken on purpose")));
      rmSync(flag);
      await loader.programAction(x.id, "start");
      const again = await loader.extensionDevStatus(x.id);
      assert.deepEqual([again.state, again.logOf], ["starting", "before"]);
      assert.match(again.log.map((l) => l.text).join("\n"), /broken on purpose/);
      put(join(x.folder, "s.mjs"), `${code}// fixed\n`);
      await loader.programAction(x.id, "start");
      const reloading = x.reload();
      await until("the fix started", async () => program.ranCodeOf(x.id) !== null && (await loader.extensionDevStatus(x.id)).waiting === undefined);
      const fixed = await loader.extensionDevStatus(x.id);
      assert.equal(fixed.logOf, undefined);
      assert.doesNotMatch(fixed.log.map((l) => l.text).join("\n"), /broken on purpose/);
      await loader.programAction(x.id, "stop");
      await reloading;
      await x.remove();
    });

    test("switched off: with edits waiting the last version runs, whether the old one ran or had stopped; with none nothing restarts, and one you stopped stays stopped", { timeout: 90_000 }, async () => {
      const x = await developing();
      const first = await x.pid();
      await loader.setDevMode(x.id, false);
      await passes();
      assert.equal(await x.pid(), first, "nothing was waiting");
      await loader.setDevMode(x.id, true);
      x.edit("stopped and waiting");
      await x.crash();
      await passes();
      assert.equal(await x.up(), false);
      await loader.setDevMode(x.id, false);
      await until("it starts, as approved code does", async () => (await x.now())?.version === "stopped and waiting");
      await loader.setDevMode(x.id, true);
      x.edit("two");
      await loader.setDevMode(x.id, false);
      await until("the approved version runs", async () => (await x.now())?.version === "two");
      assert.equal((await x.row()).state, "running");
      await loader.setDevMode(x.id, true);
      await loader.programAction(x.id, "stop");
      x.edit("three");
      await loader.setDevMode(x.id, false);
      await passes();
      assert.equal(await x.up(), false);
      await x.remove();
    });

    test("a program started before Sova noted its code: nothing restarts, and turning the mode on takes what runs as approved", { timeout: 90_000 }, async () => {
      const x = await developing({}, false);
      const first = await x.pid();
      program.forgetRanCode(x.id);
      await sovaRestart();
      assert.equal(await x.pid(), first, "outside the mode an upgrade restarts nothing");
      const note = JSON.parse(readFileSync(join(root, "agent", "sova", "extension-programs", "started", `${x.id}.json`), "utf8")) as Record<string, unknown>;
      assert.deepEqual([note.version, typeof note.stamp, note.pid], [1, "string", first], "an older Sova reads these three and passes over the rest");
      await loader.setDevMode(x.id, true);
      await passes();
      assert.deepEqual([(await x.reload()).restarted, await x.pid()], [false, first]);
      x.edit("two");
      assert.equal((await x.reload()).restarted, true);
      await x.remove();
    });

    test("outside the mode, a description that drops what it reads ends it at your approval", { timeout: 90_000 }, async () => {
      const x = await developing({ reads: ["chats"] }, false);
      assert.equal((await x.now())!.chats, true);
      x.describe({ reads: undefined });
      const r = await loader.reviewEntry(x.id);
      assert.ok(r.ok && !r.review.asks.readsChats, "the review doesn't say it reads them");
      await loader.approveExtension(x.id, r.review.version);
      assert.equal(x.raw().reads, undefined);
      await until("its next start has no chats folder", async () => (await x.now())?.chats === false);
      await x.remove();
    });
  });
}
