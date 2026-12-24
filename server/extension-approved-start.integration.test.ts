// Run: pnpm test:int server/extension-approved-start.integration.test.ts
// Outside development mode a program only ever starts as you approved it (§app.extensions/program), in this process on
// the detached driver: an edit that comes while the old program stops starts nothing, whichever way it was started. One
// that comes while the new one reads its files stops nothing, and the row says it may run it. Each version writes its
// name to a file when it runs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-approved-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
delete process.env.SOVA_EXTENSIONS_FILE;
mkdirSync(join(root, "agent", "sessions", "live"), { recursive: true });
mkdirSync(join(root, "agent", "sova"), { recursive: true });

const loader = await import("./extension-loader");
const program = await import("./extension-program");
const ext = await import("./extensions");
const gate = await import("./extension-gate");
const { rowOf } = await import("./extension-routes");
gate.migrateTrust(() => ({}));

const ids: string[] = [];
after(async () => {
  for (const id of ids) await program.stopProgram(id).catch(() => {});
  rmSync(root, { recursive: true, force: true });
});
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const until = async (what: string, ok: () => Promise<boolean> | boolean): Promise<void> => {
  for (const end = Date.now() + 15_000; !(await ok()); await wait(10)) if (Date.now() > end) assert.fail(`${what}: never`);
};

/** An extension whose program takes `stopMs` to stop and `readMs` to come to the file that matters; `pidFile`: it keeps one beside its code while it runs; `silent`: it never answers; `busy`: it listens at once and answers 503 until it has come to that file. */
function make({ stopMs = 0, readMs = 0, pidFile = false, silent = false, busy = false }: { stopMs?: number; readMs?: number; pidFile?: boolean; silent?: boolean; busy?: boolean } = {}) {
  const id = `kit${ids.length + 1}`;
  ids.push(id);
  const ran = join(root, `${id}.ran`);
  const write = (version: string, dir = join(root, id)): string => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sova-extension.json"), JSON.stringify({ version: 1, id, title: id, needsContract: "1.20", backend: { run: ["node", "boot.mjs"] } }));
    const listen = (status: string) => `createServer((q, r) => r.writeHead(${status}).end("{}")).listen(Number(process.env.PORT), "127.0.0.1");`;
    writeFileSync(join(dir, "boot.mjs"), `${busy ? `import { createServer } from "node:http";\nglobalThis.status = 503;\n${listen("globalThis.status")}\n` : ""}await new Promise((r) => setTimeout(r, ${readMs}));\nawait import("./s.mjs");\n`);
    writeFileSync(
      join(dir, "s.mjs"),
      `import { appendFileSync } from "node:fs";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
${pidFile ? 'writeFileSync("app.pid", String(process.pid));\nprocess.on("exit", () => rmSync("app.pid"));\n' : ""}appendFileSync(${JSON.stringify(ran)}, ${JSON.stringify(`${version}\n`)});
process.on("SIGTERM", () => setTimeout(() => process.exit(0), ${stopMs}));
${silent ? "setInterval(() => {}, 1000);" : busy ? "globalThis.status = 200;" : listen("200")}
`,
    );
    return dir;
  };
  const up = async () => ["active", "activating"].includes((await program.programStatus(id)).state);
  return {
    id,
    write,
    up,
    ran: () => (existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n") : []),
    /** Sova has looked, and its files stood as they were while it started. */
    settled: () => until(`${id} looked at after its start`, () => program.startNoteOf(id)?.untouched === true),
    /** Its line, after a pass. */
    line: async () => (await loader.loaderPass(), (await rowOf(ext.listedExtension(id)!)).line),
    install: async (dev = false, runs = true) => {
      write("v1");
      // Past the moment in which a file could change again under the same time.
      await wait(80);
      const r = await loader.reviewFolder(join(root, id));
      assert.ok(r.ok);
      await loader.installFolder(join(root, id), r.review.version, dev);
      if (runs) await until("v1 runs", () => existsSync(ran));
    },
    shown: async (folder?: string) => {
      const r = await (folder ? loader.reviewFolder(folder, id) : loader.reviewEntry(id));
      assert.ok(r.ok);
      return r.review.version;
    },
    row: () => rowOf(ext.listedExtension(id)!),
  };
}
type Kit = ReturnType<typeof make>;
const OWN = "A file it writes itself belongs in the data folder Sova gives it (SOVA_EXTENSION_DATA_DIR).";
const notStarted = (files: string) => `Changed while the old program stopped: ${files}. So the program wasn't started. Review it again. ${OWN}`;

describe("an edit that comes while the old program stops starts nothing", () => {
  const ways: [string, boolean, (x: Kit) => Promise<{ go: () => Promise<void>; dir?: string }>][] = [
    ["development mode switched off", true, async (x) => (x.write("v2"), await loader.loaderPass(), { go: () => loader.setDevMode(x.id, false) })],
    [
      "Approve",
      false,
      async (x) => {
        x.write("v2");
        const version = await x.shown();
        return { go: () => loader.approveExtension(x.id, version) };
      },
    ],
    [
      "Choose Folder",
      false,
      async (x) => {
        const dir = x.write("v2", join(root, `${x.id}-moved`));
        const version = await x.shown(dir);
        return { go: () => loader.chooseFolder(x.id, dir, version), dir };
      },
    ],
    ["Restart Program", false, async (x) => ({ go: () => loader.programAction(x.id, "restart") })],
  ];
  for (const [name, dev, set] of ways)
    test(name, { timeout: 60_000 }, async () => {
      const x = make({ stopMs: 1500 });
      await x.install(dev);
      const { go, dir } = await set(x);
      const going = go();
      await wait(700);
      assert.deepEqual([await x.up(), x.ran()], [true, ["v1"]], "the old one is still stopping");
      x.write("v3", dir);
      await going;
      for (let i = 0; i < 2; i++) await loader.loaderPass();
      assert.deepEqual([x.ran(), await x.up()], [["v1"], false]);
      const row = await x.row();
      assert.equal(row.state, "changed");
      assert.equal(row.line, notStarted('"s.mjs"'));
      // Approved in its turn, it runs.
      await loader.approveExtension(x.id, await x.shown());
      await until("v3 runs once approved", () => x.ran().includes("v3"));
    });
});

const mayRun = (file = "s.mjs") => `Changed since you approved it. What changed: "${file}". Its program may already be running the changed code. Turn the extension off, or review the change. ${OWN}`;
const runsOld = (files = '"s.mjs"') => `Changed since you approved it. What changed: ${files}. Its program is still running the old code. ${OWN}`;

describe("an edit that comes while the new program reads its files leaves it running, and the row says it may run it", () => {
  const ways: [string, boolean, (x: Kit) => Promise<() => Promise<unknown>>][] = [
    [
      "Install",
      false,
      async (x) => {
        await loader.removeExtension(x.id, false);
        const r = await loader.reviewFolder(x.write("v2"));
        assert.ok(r.ok);
        return () => loader.installFolder(join(root, x.id), r.review.version);
      },
    ],
    ["Turn On", false, async (x) => (await loader.turnOff(x.id), () => loader.turnOn(x.id))],
    ["Start", false, async (x) => (await loader.programAction(x.id, "stop"), () => loader.programAction(x.id, "start"))],
    ["Sova's own start after a crash", false, async (x) => (await program.stopProgram(x.id), () => loader.loaderPass())],
    [
      "a reload just before development mode is switched off",
      true,
      async (x) => {
        x.write("v2");
        await loader.programAction(x.id, "stop");
        return async () => {
          await loader.programAction(x.id, "start");
          await loader.setDevMode(x.id, false);
        };
      },
    ],
  ];
  for (const [name, dev, set] of ways)
    test(name, { timeout: 60_000 }, async () => {
      const x = make({ readMs: 900 });
      await x.install(dev);
      const go = await set(x);
      await go();
      assert.deepEqual([x.ran(), await x.up()], [["v1"], true], "started, and hasn't read its file yet");
      x.write("v3");
      assert.equal(await x.line(), mayRun());
      await until("it read the edit", () => x.ran().includes("v3"));
      const pid = (await program.programStatus(x.id)).pid;
      await wait(400);
      for (let i = 0; i < 3; i++) await loader.loaderPass();
      assert.deepEqual([x.ran(), (await program.programStatus(x.id)).pid], [["v1", "v3"], pid], "left running, once");
      // A later edit is no news of what it started with.
      x.write("v4");
      assert.equal(await x.line(), mayRun());
    });
});

test("an edit after it answered: it still runs the old code, also once Sova restarted", { timeout: 60_000 }, async () => {
  const x = make();
  await x.install();
  await x.settled();
  x.write("v2");
  assert.equal(await x.line(), runsOld());
  loader.resetLoaderForTest();
  assert.equal(await x.line(), runsOld());
});

test("a program still loading, after 5 s too or answering that it isn't ready, may run an edit; it runs the old code only once it answered with its files untouched", { timeout: 60_000 }, async () => {
  const [busy, slow, untouched, dead] = [make({ readMs: 1200, busy: true }), make({ readMs: 7000 }), make({ readMs: 7000 }), make({ silent: true })];
  const asked: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((url: string, init?: RequestInit) => (asked.push(String(url)), real(url, init))) as typeof fetch;
  try {
    const at = Date.now();
    await dead.install();
    process.kill((await program.programStatus(dead.id)).pid!, "SIGKILL");
    for (const x of [slow, untouched, busy]) await x.install(false, false);
    await wait(800);
    busy.write("v3");
    await until("the busy one read", () => busy.ran().includes("v3"));
    await wait(at + 5900 - Date.now());
    assert.deepEqual([slow.ran(), untouched.ran()], [[], []], "neither has come to its file yet");
    slow.write("v3");
    const before = asked.length;
    await until("the slow one read", () => slow.ran().includes("v3"));
    await untouched.settled();
    await wait(1200);
    const gone = String(ext.listedExtension(dead.id)!.raw.api);
    assert.equal(asked.slice(before).some((url) => url.startsWith(gone)), false, "one that is down isn't asked any more");
    assert.deepEqual([await busy.line(), await slow.line()], [mayRun(), mayRun()]);
    untouched.write("v3");
    assert.equal(await untouched.line(), runsOld());
  } finally {
    globalThis.fetch = real;
  }
});

test("a file put back, or replaced under its old time, while it starts isn't taken for untouched", { timeout: 60_000 }, async () => {
  const other = join(root, "swapped.mjs");
  const ways: [string, (x: Kit, file: string) => void][] = [
    ["put back", (x) => (x.write("v3"), void x.write("v1"))],
    [
      "renamed into place, its size and modified time as they were",
      (_x, file) => {
        const was = statSync(file);
        writeFileSync(other, readFileSync(file, "utf8").replace('"v1\\n"', '"v3\\n"'));
        utimesSync(other, was.atime, was.mtime);
        renameSync(other, file);
        assert.equal(statSync(file).size, was.size);
      },
    ],
  ];
  for (const [name, change] of ways) {
    const x = make({ readMs: 700 });
    await x.install();
    await loader.programAction(x.id, "restart");
    change(x, join(root, x.id, "s.mjs"));
    await until(`${name}: read`, () => x.ran().length === 2);
    await wait(500);
    writeFileSync(join(root, x.id, "more.mjs"), "// later\n");
    assert.match((await x.line())!, /Its program may already be running the changed code\./, name);
  }
});

test("Sova restarted while a program starts: an edit in between is told as one it may run; with none, or a start an older Sova made, a later one isn't", { timeout: 60_000 }, async () => {
  for (const how of ["edited", "untouched", "older"]) {
    const edited = how === "edited";
    const x = make({ readMs: 700 });
    await x.install();
    await loader.programAction(x.id, "restart");
    loader.resetLoaderForTest();
    if (how === "older") {
      const file = join(root, "agent", "sova", "extension-programs", "started", `${x.id}.json`);
      const { version, stamp, pid } = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      writeFileSync(file, JSON.stringify({ version, stamp, pid }));
    }
    if (edited) x.write("v3");
    const stop = loader.startExtensionLoader();
    try {
      await until("read", () => x.ran().length === 2);
      if (!edited) await x.settled();
      else await wait(500);
      x.write("v4");
      await until("Changed", async () => (await x.row()).state === "changed");
      assert.equal((await x.row()).line, edited ? mayRun() : runsOld(), how);
    } finally {
      stop();
    }
  }
});

test("a program that keeps a pid file beside its code starts once and stays up", { timeout: 60_000 }, async () => {
  const x = make({ pidFile: true });
  await x.install();
  const pid = (await program.programStatus(x.id)).pid;
  for (let i = 0; i < 8; i++) (await loader.loaderPass(), await wait(100));
  assert.deepEqual([x.ran(), (await program.programStatus(x.id)).pid], [["v1"], pid]);
  assert.equal((await x.row()).line, mayRun("app.pid"));
});

test("a program that removes its pid file as it stops: Approve starts nothing, and the row says why and which file; the next one starts it", { timeout: 60_000 }, async () => {
  const x = make({ pidFile: true });
  await x.install();
  const approve = async () => loader.approveExtension(x.id, await x.shown());
  await approve();
  assert.equal(await x.line(), notStarted('"app.pid"'));
  assert.deepEqual([x.ran(), await x.up()], [["v1"], false]);
  // Said of that code only: edited since, it is an ordinary change.
  x.write("v2");
  assert.equal(await x.line(), `Changed since you approved it. What changed: "app.pid" and 1 more file. Its program won't start until you approve it. ${OWN}`);
  await approve();
  await until("v2 runs", () => x.ran().includes("v2"));
});

test("programs that never answer hold up no click, no pass and no other program", { timeout: 60_000 }, async () => {
  const silent = [make({ silent: true }), make({ silent: true }), make({ silent: true })];
  const last = make();
  const quick = async (what: string, fn: () => Promise<unknown>) => {
    const at = Date.now();
    await fn();
    assert.ok(Date.now() - at < 2500, `${what}: ${Date.now() - at} ms`);
  };
  for (const x of silent) await quick("Install", () => x.install());
  await last.install();
  const all = [...silent, last];
  for (const how of ["a pass", "Sova's start"]) {
    for (const x of all) await program.stopProgram(x.id);
    let stop = () => {};
    await quick(how, async () => {
      if (how === "a pass") await loader.loaderPass();
      else stop = loader.startExtensionLoader();
      await until(`${how} started the last`, last.up);
    });
    stop();
  }
});

test("Approve, Install and Choose Folder with a list that can't be written change nothing of what is approved", { timeout: 60_000 }, async () => {
  const x = make();
  await x.install();
  const was = gate.approvalOf(x.id);
  x.write("v2");
  const moved = x.write("v3", join(root, `${x.id}-moved`));
  await loader.loaderPass();
  const list = ext.extensionsFile();
  const text = readFileSync(list);
  const checkout = join(root, "checkout");
  mkdirSync(checkout);
  execFileSync("git", ["init", "-q", checkout]);
  rmSync(list);
  writeFileSync(join(checkout, "list.json"), text);
  symlinkSync(join(checkout, "list.json"), list);
  try {
    const refused = /Sova can't change the list: .* Nothing was changed\.$/;
    await assert.rejects(loader.approveExtension(x.id, await x.shown()), refused);
    assert.deepEqual([gate.approvalOf(x.id), (await x.row()).state], [was, "changed"], "Approve");
    const r = await loader.reviewFolder(join(root, x.id));
    assert.ok(r.ok);
    await assert.rejects(loader.installFolder(join(root, x.id), r.review.version), refused);
    assert.deepEqual([gate.approvalOf(x.id), (await x.row()).state], [was, "changed"], "Install");
    await assert.rejects(loader.chooseFolder(x.id, moved, await x.shown(moved)), refused);
    assert.deepEqual([gate.approvalOf(x.id), (await x.row()).state], [was, "changed"], "Choose Folder");
    // One never approved stays so.
    const y = make();
    const seen = await loader.reviewFolder(y.write("v1"));
    assert.ok(seen.ok);
    await assert.rejects(loader.installFolder(join(root, y.id), seen.review.version), refused);
    assert.equal(gate.approvalOf(y.id), undefined);
  } finally {
    rmSync(list);
    writeFileSync(list, text);
  }
  assert.deepEqual([x.ran(), await x.up()], [["v1"], true]);
});
