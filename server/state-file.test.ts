// The state-file helper (server/state-file.ts): reading tells missing, ok, damaged, newer and
// unreadable apart and decides what a later write may do; writes are atomic; createFileExclusive
// links a whole file into place. Plus the parity cases shared with pi-config's copy of the writer.
// Each test works in a throwaway folder.
import assert from "node:assert/strict";
import { chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import { parityCases, runParityCase } from "../pi-config/extensions/state-file/parity.ts";
import * as stateFile from "./state-file";
import { createFileExclusive, readStore, resetStateFileForTest, setStateFileIoForTest, StoreBlockedError, storeBlocked, writeJsonStore, writeStoreAtomic, type StoreParse } from "./state-file";

const root = mkdtempSync(join(realpathSync(tmpdir()), "sova-state-file-test-"));
after(() => rmSync(root, { recursive: true, force: true }));

let dir = "";
let n = 0;
let warnings: string[] = [];
const warn = console.warn;
beforeEach(() => {
  dir = join(root, String(n++));
  mkdirSync(dir);
  warnings = [];
  console.warn = (...a: unknown[]) => void warnings.push(a.map(String).join(" "));
});
afterEach(() => {
  console.warn = warn;
  setStateFileIoForTest(null);
  resetStateFileForTest();
});

type List = { version: 1; items: string[] };
/** A versioned list: version 1 known, higher = newer, anything else damaged; non-string items dropped. */
function parseList(raw: unknown): StoreParse<List> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, why: "not an object" };
  const r = raw as { version?: unknown; items?: unknown };
  if (typeof r.version === "number" && r.version > 1) return { ok: false, why: `version ${r.version}`, newer: true };
  if (r.version !== 1 || !Array.isArray(r.items)) return { ok: false, why: "wrong shape" };
  const items = r.items.filter((i): i is string => typeof i === "string");
  return { ok: true, value: { version: 1, items }, dropped: r.items.length - items.length };
}

const asides = (file: string): string[] => readdirSync(dir).filter((f) => f.startsWith(`${file.split("/").pop()}.damaged-`));
const leftovers = (): string[] => readdirSync(dir).filter((f) => f.endsWith(".tmp"));

describe("readStore", () => {
  test("a missing file reads as missing, and writes go ahead", () => {
    const file = join(dir, "list.json");
    assert.deepEqual(readStore(file, parseList), { state: "missing" });
    writeJsonStore(file, { version: 1, items: [] });
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":[]}');
    assert.deepEqual(warnings, []);
  });

  test("a good file reads ok, with nothing dropped", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, '{"version":1,"items":["a"]}');
    assert.deepEqual(readStore(file, parseList), { state: "ok", value: { version: 1, items: ["a"] }, dropped: 0 });
  });

  for (const [what, bytes] of [
    ["garbage", "{not json"],
    ["a truncated file", '{"version":1,"items":["a'],
    ["an empty file", ""],
    ["the wrong shape", '{"version":1,"items":"a"}'],
    ["the wrong version", '{"version":0,"items":[]}'],
  ] as const) {
    test(`${what}: kept aside with its bytes, logged once with the label, the store starts fresh`, () => {
      const file = join(dir, "list.json");
      writeFileSync(file, bytes);
      const read = readStore(file, parseList, { label: "test list" });
      assert.equal(read.state, "damaged");
      assert.ok(read.state === "damaged" && read.aside, "an aside path");
      const aside = read.aside;
      assert.match(aside, /\/list\.json\.damaged-\d{13}$/);
      assert.equal(readFileSync(aside, "utf8"), bytes);
      assert.equal(existsSync(file), false, "the damaged file left its place");
      assert.equal(warnings.length, 1);
      assert.match(warnings[0] ?? "", /test list/);
      assert.ok(warnings[0]?.includes(aside), "the log names the kept copy");
      assert.equal(storeBlocked(file), null);
      // The fresh store's write lands beside the kept copy, never over it.
      writeJsonStore(file, { version: 1, items: [] });
      assert.equal(readFileSync(aside, "utf8"), bytes);
      assert.deepEqual(readStore(file, parseList).state, "ok");
    });
  }

  test("a parser that throws counts as damaged", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, "{}");
    const read = readStore(file, () => {
      throw new Error("boom");
    });
    assert.equal(read.state, "damaged");
    assert.match(read.state === "damaged" ? read.why : "", /^its reader threw: boom$/);
  });

  test("two kept copies in one millisecond get two names", () => {
    const file = join(dir, "list.json");
    const realNow = Date.now;
    Date.now = () => 1_700_000_000_000;
    try {
      writeFileSync(file, "one");
      const a = readStore(file, parseList);
      writeFileSync(file, "two");
      const b = readStore(file, parseList);
      assert.ok(a.state === "damaged" && b.state === "damaged" && a.aside && b.aside);
      assert.notEqual(a.aside, b.aside);
      assert.equal(readFileSync(a.aside, "utf8"), "one");
      assert.equal(readFileSync(b.aside, "utf8"), "two");
    } finally {
      Date.now = realNow;
    }
  });

  test("when keeping it aside fails, the damaged file stays and writes are refused", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, "{not json");
    setStateFileIoForTest({
      renameSync: () => {
        throw Object.assign(new Error("injected"), { code: "EACCES" });
      },
    });
    const read = readStore(file, parseList);
    setStateFileIoForTest(null);
    assert.equal(read.state, "damaged");
    assert.equal(read.state === "damaged" && read.aside, undefined);
    assert.match(read.state === "damaged" ? read.why : "", /EACCES/);
    assert.throws(() => writeJsonStore(file, { version: 1, items: [] }), (e: unknown) => e instanceof StoreBlockedError && e.state === "damaged");
    assert.equal(readFileSync(file, "utf8"), "{not json", "never written over");
    assert.deepEqual(asides(file), []);
    assert.deepEqual(leftovers(), []);
  });

  test("when another process moved the file first, it reads as missing", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, "{not json");
    setStateFileIoForTest({
      renameSync: () => {
        throw Object.assign(new Error("injected"), { code: "ENOENT" });
      },
    });
    assert.deepEqual(readStore(file, parseList), { state: "missing" });
    setStateFileIoForTest(null);
    assert.equal(storeBlocked(file), null);
  });

  test("quarantine:false leaves a damaged file in place, refuses writes, logs once", () => {
    const file = join(dir, "pointer.json");
    writeFileSync(file, '{"dir":');
    for (let i = 0; i < 3; i++) {
      const read = readStore(file, parseList, { quarantine: false, label: "pointer" });
      assert.equal(read.state, "damaged");
      assert.equal(read.state === "damaged" && read.aside, undefined);
    }
    assert.equal(warnings.length, 1, warnings.join("\n"));
    assert.deepEqual(storeBlocked(file)?.state, "damaged");
    assert.throws(() => writeStoreAtomic(file, "{}"), StoreBlockedError);
    assert.equal(readFileSync(file, "utf8"), '{"dir":');
    assert.deepEqual(asides(file), []);
    // Mended by hand: the next read is ok and writes go ahead.
    writeFileSync(file, '{"version":1,"items":[]}');
    assert.equal(readStore(file, parseList, { quarantine: false }).state, "ok");
    writeStoreAtomic(file, '{"version":1,"items":["b"]}');
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":["b"]}');
  });

  test("saved by a newer version: left untouched, writes refused until a later read is ok", () => {
    const file = join(dir, "list.json");
    const newer = '{"version":2,"items":["x"],"more":true}';
    writeFileSync(file, newer);
    const read = readStore(file, parseList, { label: "test list" });
    assert.deepEqual(read, { state: "newer", why: "version 2" });
    assert.throws(
      () => writeJsonStore(file, { version: 1, items: [] }),
      (e: unknown) => e instanceof StoreBlockedError && e.state === "newer" && e.file === file && /newer/.test(e.message),
    );
    assert.equal(readFileSync(file, "utf8"), newer);
    assert.deepEqual(asides(file), []);
    assert.deepEqual(leftovers(), []);
    assert.equal(warnings.length, 1);
    readStore(file, parseList);
    assert.equal(warnings.length, 1, "a second read of the same problem logs nothing");
    // Sova updated (here: the file written back to a known version): writes go ahead.
    writeFileSync(file, '{"version":1,"items":[]}');
    assert.equal(readStore(file, parseList).state, "ok");
    writeJsonStore(file, { version: 1, items: ["y"] });
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":["y"]}');
  });

  test("unreadable now (a folder at the path): left as it is, writes refused, then allowed once readable", () => {
    const file = join(dir, "list.json");
    mkdirSync(file);
    const read = readStore(file, parseList);
    assert.equal(read.state, "unreadable");
    assert.match(read.state === "unreadable" ? read.why : "", /EISDIR/);
    assert.throws(() => writeJsonStore(file, { version: 1, items: [] }), (e: unknown) => e instanceof StoreBlockedError && e.state === "unreadable");
    assert.equal(statSync(file).isDirectory(), true);
    assert.deepEqual(leftovers(), [], "a refused write makes no temp");
    rmSync(file, { recursive: true });
    assert.equal(readStore(file, parseList).state, "missing");
    writeJsonStore(file, { version: 1, items: [] });
    assert.equal(readStore(file, parseList).state, "ok");
  });

  test("unreadable now (no permission): writes refused", { skip: process.getuid?.() === 0 }, () => {
    const file = join(dir, "list.json");
    writeFileSync(file, '{"version":1,"items":[]}');
    chmodSync(file, 0o000);
    try {
      const read = readStore(file, parseList);
      assert.equal(read.state, "unreadable");
      assert.throws(() => writeStoreAtomic(file, "{}"), StoreBlockedError);
    } finally {
      chmodSync(file, 0o644);
    }
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":[]}');
  });

  test("the refusal is keyed by the resolved path", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, '{"version":9}');
    readStore(file, parseList);
    assert.throws(() => writeStoreAtomic(join(dir, ".", "x", "..", "list.json"), "{}"), StoreBlockedError);
  });

  test("entries dropped from a good file: the file is copied aside once, before the first write over it", () => {
    const file = join(dir, "list.json");
    const original = '{"version":1,"items":["a",7,"b",null]}';
    writeFileSync(file, original);
    assert.deepEqual(readStore(file, parseList, { label: "test list" }), { state: "ok", value: { version: 1, items: ["a", "b"] }, dropped: 2 });
    assert.deepEqual(asides(file), [], "nothing copied by the read alone");
    writeJsonStore(file, { version: 1, items: ["a", "b"] });
    const [kept, ...more] = asides(file);
    assert.ok(kept !== undefined && more.length === 0, "one kept copy");
    assert.equal(readFileSync(join(dir, kept), "utf8"), original);
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":["a","b"]}');
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0]?.includes(kept));
    writeJsonStore(file, { version: 1, items: ["c"] });
    assert.equal(asides(file).length, 1, "only once");
  });

  test("entries dropped, then the file vanished before the write: the write goes ahead", () => {
    const file = join(dir, "list.json");
    writeFileSync(file, '{"version":1,"items":[1]}');
    assert.equal(readStore(file, parseList).state, "ok");
    rmSync(file);
    writeJsonStore(file, { version: 1, items: [] });
    assert.deepEqual(asides(file), []);
    assert.equal(readFileSync(file, "utf8"), '{"version":1,"items":[]}');
  });
});

describe("writeStoreAtomic", () => {
  test("temps are unique, and gone after a failed write", () => {
    const file = join(dir, "s.json");
    const seen: string[] = [];
    setStateFileIoForTest({
      renameSync: (from) => {
        seen.push(from);
        throw Object.assign(new Error("injected"), { code: "EIO" });
      },
    });
    for (let i = 0; i < 5; i++) assert.throws(() => writeStoreAtomic(file, "x"), /injected/);
    assert.equal(new Set(seen).size, 5);
    assert.deepEqual(readdirSync(dir), []);
  });
});

describe("createFileExclusive", () => {
  test("creates the file whole, with the mode asked for, and leaves no temp", () => {
    const file = join(dir, "s.jsonl");
    const temps: string[] = [];
    setStateFileIoForTest({
      linkSync: (from, to) => {
        temps.push(from);
        linkSync(from, to);
      },
    });
    createFileExclusive(file, '{"type":"session"}\n', { mode: 0o600 });
    assert.equal(readFileSync(file, "utf8"), '{"type":"session"}\n');
    assert.equal((statSync(file).mode & 0o777).toString(8), "600");
    assert.equal(temps.length, 1);
    assert.match(temps[0] ?? "", new RegExp(`/\\.s\\.jsonl\\.${process.pid}\\.[0-9a-f]{8}\\.tmp$`));
    assert.deepEqual(readdirSync(dir), ["s.jsonl"]);
  });

  test("an existing target: EEXIST, its bytes unchanged, no temp left", () => {
    const file = join(dir, "s.jsonl");
    writeFileSync(file, "theirs");
    assert.throws(() => createFileExclusive(file, "ours"), (e: unknown) => (e as NodeJS.ErrnoException).code === "EEXIST");
    assert.equal(readFileSync(file, "utf8"), "theirs");
    assert.deepEqual(readdirSync(dir), ["s.jsonl"]);
  });

  test("a failure before the link leaves no target and no *.jsonl at all", () => {
    const file = join(dir, "s.jsonl");
    let wrote = 0;
    setStateFileIoForTest({
      writeSync: () => {
        if (wrote++ === 0) throw Object.assign(new Error("injected"), { code: "ENOSPC" });
        return 0;
      },
    });
    assert.throws(() => createFileExclusive(file, "x".repeat(1000)), /injected/);
    assert.deepEqual(readdirSync(dir), []);
  });

  test("a non-refusal link failure is thrown, with nothing left", () => {
    const file = join(dir, "s.jsonl");
    setStateFileIoForTest({
      linkSync: () => {
        throw Object.assign(new Error("injected"), { code: "EIO" });
      },
    });
    assert.throws(() => createFileExclusive(file, "x"), /injected/);
    assert.deepEqual(readdirSync(dir), []);
  });

  for (const code of ["EPERM", "EACCES", "ENOTSUP", "EOPNOTSUPP", "EXDEV", "ENOSYS"]) {
    test(`a refused link (${code}) falls back to an exclusive create`, () => {
      const file = join(dir, "s.jsonl");
      const refuse = () => {
        throw Object.assign(new Error("refused"), { code });
      };
      setStateFileIoForTest({ linkSync: refuse });
      createFileExclusive(file, "ours", { mode: 0o600 });
      assert.equal(readFileSync(file, "utf8"), "ours");
      assert.equal((statSync(file).mode & 0o777).toString(8), "600");
      assert.deepEqual(readdirSync(dir), ["s.jsonl"]);
      // Still exclusive.
      assert.throws(() => createFileExclusive(file, "again"), (e: unknown) => (e as NodeJS.ErrnoException).code === "EEXIST");
      assert.equal(readFileSync(file, "utf8"), "ours");
      assert.deepEqual(readdirSync(dir), ["s.jsonl"]);
    });
  }

  for (const closeFails of [false, true]) test(`the fallback's failed write removes the half-made target${closeFails ? ", its close failing too" : ""}`, () => {
    const file = join(dir, "s.jsonl");
    let writes = 0;
    setStateFileIoForTest({
      linkSync: () => {
        throw Object.assign(new Error("refused"), { code: "EPERM" });
      },
      writeSync: (fd, buffer, offset, length) => {
        // The temp's write succeeds; the fallback's (second) one fails.
        if (writes++ === 1) throw Object.assign(new Error("injected"), { code: "EIO" });
        return writeSync(fd, buffer, offset, length);
      },
      closeSync: (fd) => {
        closeSync(fd);
        if (closeFails && writes > 1) throw Object.assign(new Error("close injected"), { code: "EIO" });
      },
    });
    assert.throws(() => createFileExclusive(file, "ours"), /injected/);
    assert.deepEqual(readdirSync(dir), []);
  });
});

describe("parity with pi-config's copy (parity-cases.json)", () => {
  for (const c of parityCases()) test(c.name, () => runParityCase(stateFile, c, dir));
});
