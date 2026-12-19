// Run: pnpm test:int -- server/extension-program-named.integration.test.ts
// A server started with its own list of extensions (SOVA_EXTENSIONS_FILE: no approval step), on both drivers where the
// host has both: when the list names another folder or command for a running program, the next pass starts it again
// there (§app.extensions/program), and a command it can't find stops the old one; the same entry keeps its process
// across passes and across a fresh loader, which reads Sova's note of the start back from its file. Its own file: a
// named list and approvals don't share a process.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-ext-named-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
process.env.SOVA_EXTENSIONS_FILE = join(root, "extensions.json");
mkdirSync(join(root, "agent", "sessions", "live"), { recursive: true });
mkdirSync(join(root, "agent", "sova"), { recursive: true });

const loader = await import("./extension-loader");
const program = await import("./extension-program");
const ext = await import("./extensions");

const DRIVERS = ["detached", "systemd"] as const;
type DriverName = (typeof DRIVERS)[number];
function use(driver: DriverName): void {
  if (driver === "detached") process.env.SOVA_PROJECT_NO_SYSTEMD = "1";
  else delete process.env.SOVA_PROJECT_NO_SYSTEMD;
  program.resetProgramDriverForTest();
}
use("systemd");
const hasSystemd = !(await program.noServiceManager());

const ran: [string, DriverName][] = [];
after(async () => {
  for (const [id, driver] of ran) {
    use(driver);
    await program.stopProgram(id).catch(() => {});
  }
  rmSync(root, { recursive: true, force: true });
});

const PROGRAM = `import { createServer } from "node:http";
createServer((q, r) => r.end(JSON.stringify({ pid: process.pid, cwd: process.cwd(), script: process.argv[1] }))).listen(Number(process.env.PORT), "127.0.0.1");
`;
const until = async (what: string, ok: () => Promise<boolean> | boolean, ms = 15_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) assert.fail(`${what}: never`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const list = (entries: object[]) => writeFileSync(process.env.SOVA_EXTENSIONS_FILE!, JSON.stringify({ version: 1, extensions: entries }));
const programFolder = (name: string, files: string[]): string => {
  const d = join(root, name);
  mkdirSync(d, { recursive: true });
  for (const f of files) writeFileSync(join(d, f), PROGRAM);
  return d;
};

for (const driver of DRIVERS) {
  test(`a named list's new folder or command starts its running program again there, and nothing else does, on ${driver}`, { timeout: 90_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    loader.resetLoaderForTest();
    const id = `web-shop-${driver}`;
    ran.push([id, driver]);
    const api = `http://127.0.0.1:${await program.freePort()}`;
    const answer = async (): Promise<{ pid: number; cwd: string; script: string } | null> => {
      try {
        return (await (await fetch(`${api}/`)).json()) as { pid: number; cwd: string; script: string };
      } catch {
        return null;
      }
    };
    /** The process answering, once it is one other than `not`. */
    const serving = async (not?: number): Promise<{ pid: number; cwd: string; script: string }> => {
      let got: { pid: number; cwd: string; script: string } | null = null;
      await until("the program answers", async () => {
        got = await answer();
        return !!got && got.pid !== not;
      });
      return got!;
    };
    const one = programFolder(`one-${driver}`, ["s.mjs"]);
    const two = programFolder(`two-${driver}`, ["s.mjs", "t.mjs"]);
    list([{ id, title: id, folder: one, run: ["node", "s.mjs"], api }]);
    assert.equal(ext.listedExtension(id)?.state, "on", "a named list's entry counts as approved as it appears");

    await loader.loaderPass();
    const first = await serving();
    assert.equal(first.cwd, one);
    for (let i = 0; i < 2; i++) await loader.loaderPass();
    assert.equal((await serving()).pid, first.pid, "the same entry: the same process, pass after pass");

    // A fresh loader, as after a Sova restart: the note is read back from its file.
    loader.resetLoaderForTest();
    const stop = loader.startExtensionLoader();
    try {
      for (let i = 0; i < 2; i++) await loader.loaderPass();
    } finally {
      stop();
    }
    assert.equal((await serving()).pid, first.pid, "a fresh loader leaves it running");

    list([{ id, title: id, folder: two, run: ["node", "s.mjs"], api }]);
    await loader.loaderPass();
    const moved = await serving(first.pid);
    assert.equal(moved.cwd, two, "another folder: started again there");

    list([{ id, title: id, folder: two, run: ["node", "t.mjs"], api }]);
    await loader.loaderPass();
    const rerun = await serving(moved.pid);
    assert.equal(rerun.script, join(two, "t.mjs"), "another command: started again");

    for (let i = 0; i < 2; i++) await loader.loaderPass();
    assert.equal((await serving()).pid, rerun.pid, "then left running");
  });

  test(`a named list's command that can't be found stops the old program, and the list put right starts it, on ${driver}`, { timeout: 60_000, skip: driver === "systemd" && !hasSystemd ? "no systemd user manager" : false }, async () => {
    use(driver);
    loader.resetLoaderForTest();
    const id = `lost-${driver}`;
    ran.push([id, driver]);
    const api = `http://127.0.0.1:${await program.freePort()}`;
    const d = programFolder(`lost-${driver}`, ["s.mjs"]);
    const up = async () => ["active", "activating"].includes((await program.programStatus(id)).state);
    list([{ id, title: id, folder: d, run: ["node", "s.mjs"], api }]);
    await loader.loaderPass();
    await until("it runs", up);

    list([{ id, title: id, folder: d, run: ["sova-test-no-such-program", "s.mjs"], api }]);
    await loader.loaderPass();
    assert.equal(await up(), false, "the old command stopped");
    assert.match(loader.programNotFound(id) ?? "", /sova-test-no-such-program/, "the row says what wasn't found");
    await loader.loaderPass();
    assert.equal(await up(), false, "and nothing starts it while the list stays so");

    list([{ id, title: id, folder: d, run: ["node", "s.mjs"], api }]);
    await loader.loaderPass();
    await until("the list put right starts it", up);
    assert.equal(loader.programNotFound(id), undefined);
  });
}
