// Sova's id-keyed state files read and written through server/state-file.ts: seen marks, web-started chats, archive
// marks, titles, groups, tags, aliases, Sova's chat names and profile approvals. One table, every store over the same
// edges: missing, not JSON, the wrong shape, a newer Sova's file (where the store is versioned), and a good file with
// entries it can't use. A throwaway PI_CODING_AGENT_DIR; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-state-stores-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
after(() => rmSync(agentDir, { recursive: true, force: true }));
const root = join(agentDir, "sova");
mkdirSync(root, { recursive: true });

const { StoreBlockedError, resetStateFileForTest } = await import("./state-file");
const { markSeen, readSeen } = await import("./seen");
const { addWebSession, isWebSession } = await import("./web-sessions");
const { forgetArchived, isArchived, setArchived } = await import("./archived-sessions");
const { memoSessionTitles, setSessionTitle, titleNewChat } = await import("./session-titles");
const { createGroup } = await import("./session-groups");
const { setUserTags } = await import("./session-tags");
const { setAlias } = await import("./session-names");
const { memoSovaChatNames, nameSovaChat, setSovaChatName } = await import("./sova-chat-names");
const { approvalOf, approve, readTrust } = await import("./profile-trust");

type Json = Record<string, unknown>;
interface Row {
  name: string;
  file: string;
  /** One change for `id`; throws when the store refuses it. */
  write: (id: string) => void;
  /** The ids the file on disk holds. */
  onDisk: (j: unknown) => string[];
  /** JSON that parses but is not this store's shape. */
  wrongShape: unknown;
  /** A newer Sova's file, for a versioned store. */
  newer?: unknown;
  /** A good file holding `keep` and one entry this store can't use. */
  mixed?: unknown;
  /** Whether this process's memory shows `id` (where the store keeps one). */
  remembers?: (id: string) => boolean;
}

const at = "2026-01-01T00:00:00.000Z";
const rows: Row[] = [
  {
    name: "seen marks",
    file: join(root, "seen.json"),
    write: (id) => markSeen(id, Date.now(), join(root, "seen.json")),
    onDisk: (j) => Object.keys(j as Json),
    wrongShape: [1, 2],
    mixed: { keep: 1, bad: "x" },
  },
  {
    name: "web-started chats",
    file: join(root, "web-sessions.json"),
    write: (id) => addWebSession(id),
    onDisk: (j) => j as string[],
    wrongShape: { a: 1 },
    mixed: ["keep", 7],
    remembers: (id) => isWebSession(id),
  },
  {
    name: "archive marks",
    file: join(root, "archived-sessions.json"),
    write: (id) => setArchived(id, true),
    onDisk: (j) => j as string[],
    wrongShape: { a: 1 },
    mixed: ["keep", null],
    remembers: (id) => isArchived(id),
  },
  {
    name: "session titles",
    file: join(root, "session-titles.json"),
    write: (id) => void setSessionTitle(id, `Title ${id}`),
    onDisk: (j) => Object.keys((j as { titles: Json }).titles),
    wrongShape: { version: 2, titles: ["x"] },
    newer: { version: 3, titles: { old: "Kept" } },
    mixed: { version: 2, titles: { keep: "Keep", bad: 5 } },
    remembers: (id) => id in memoSessionTitles(),
  },
  {
    name: "session groups",
    file: join(root, "session-groups.json"),
    write: (id) => void createGroup(id),
    onDisk: (j) => (j as { groups: { name: string }[] }).groups.map((g) => g.name),
    wrongShape: { version: 1, groups: { g1: {} } },
    mixed: { version: 1, groups: [{ id: "g1", name: "keep", createdAt: at }, { id: 5 }], assignments: {} },
  },
  {
    name: "session tags",
    file: join(root, "session-tags.json"),
    write: (id) => void setUserTags(id, ["x"]),
    onDisk: (j) => Object.keys((j as { sessions: Json }).sessions),
    wrongShape: { version: 1, sessions: [] },
    newer: { version: 2, sessions: {} },
    mixed: { version: 1, sessions: { keep: { user: ["y"] }, bad: 5 } },
  },
  {
    name: "session aliases",
    file: join(root, "session-aliases.json"),
    write: (id) => assert.equal(setAlias(id, `alias ${id}`), null),
    onDisk: (j) => Object.keys((j as { aliases: Json }).aliases),
    wrongShape: { version: 1, aliases: "x" },
    newer: { version: 2, aliases: {} },
    mixed: { version: 1, aliases: { keep: "keep", bad: "" } },
  },
  {
    name: "Sova's chat names",
    file: join(root, "sova-chat-names.json"),
    write: (id) => assert.equal(setSovaChatName(id, "release", `Release ${id}`), true),
    onDisk: (j) => Object.keys((j as { names: Json }).names),
    wrongShape: { version: 1, names: [] },
    newer: { version: 2, names: {} },
    mixed: { version: 1, names: { keep: { kind: "release", name: "Keep" }, bad: { kind: "nope", name: "x" } } },
    remembers: (id) => id in memoSovaChatNames(),
  },
  {
    name: "profile approvals",
    file: join(root, "profile-trust.json"),
    write: (id) => approve({ key: id, grant: ["sessions.read"], overseerMayStart: false }, { grant: ["sessions.read"], overseerMayStart: false }),
    onDisk: (j) => Object.keys((j as { approved: Json }).approved),
    wrongShape: { version: 1, approved: [] },
    newer: { version: 2, approved: { old: { grant: [], overseerMayStart: false, at } } },
    remembers: (id) => id in readTrust(),
  },
];

const asides = (file: string) => readdirSync(dirname(file)).filter((n) => n.startsWith(`${basename(file)}.damaged-`));
const temps = (file: string) => readdirSync(dirname(file)).filter((n) => n.startsWith(basename(file)) && n.endsWith(".tmp"));
const ids = (r: Row) => [...r.onDisk(JSON.parse(readFileSync(r.file, "utf8")))].sort();
let n = 0;
const fresh = () => `s${++n}`;

beforeEach(() => {
  for (const r of rows) {
    rmSync(r.file, { force: true });
    for (const a of asides(r.file)) rmSync(join(dirname(r.file), a), { force: true });
  }
  resetStateFileForTest();
});

for (const r of rows) {
  describe(r.name, () => {
    test("missing: starts empty, and the first change writes only itself", () => {
      const id = fresh();
      r.write(id);
      assert.deepEqual(ids(r), [id]);
      assert.deepEqual(asides(r.file), []);
      assert.deepEqual(temps(r.file), []);
    });

    for (const [what, bytes] of [
      ["not JSON", '{"version": 1, "trunc'],
      ["the wrong shape", JSON.stringify(r.wrongShape)],
    ] as const) {
      test(`${what}: kept aside byte for byte, the store starts fresh, the copy is never written over`, () => {
        writeFileSync(r.file, bytes);
        const id = fresh();
        r.write(id);
        const [aside, ...more] = asides(r.file);
        assert.ok(aside, "the damaged file is kept aside");
        assert.deepEqual(more, []);
        assert.equal(readFileSync(join(dirname(r.file), aside), "utf8"), bytes);
        assert.deepEqual(ids(r), [id]);
        r.write(fresh());
        assert.equal(readFileSync(join(dirname(r.file), aside), "utf8"), bytes);
        assert.deepEqual(asides(r.file), [aside]);
      });
    }

    if (r.newer !== undefined) {
      test("a newer Sova's file: left as it is, the change refused and not remembered", () => {
        const bytes = JSON.stringify(r.newer);
        writeFileSync(r.file, bytes);
        const id = fresh();
        assert.throws(() => r.write(id), StoreBlockedError);
        assert.equal(readFileSync(r.file, "utf8"), bytes);
        assert.deepEqual(asides(r.file), []);
        assert.deepEqual(temps(r.file), []);
        if (r.remembers) assert.equal(r.remembers(id), false);
      });
    }

    if (r.mixed !== undefined) {
      test("entries it can't use: the file is copied aside once before the first write, the good ones kept", () => {
        const bytes = JSON.stringify(r.mixed);
        writeFileSync(r.file, bytes);
        const id = fresh();
        r.write(id);
        const [aside, ...more] = asides(r.file);
        assert.ok(aside, "a copy of the file as it was");
        assert.deepEqual(more, []);
        assert.equal(readFileSync(join(dirname(r.file), aside), "utf8"), bytes);
        assert.deepEqual(ids(r), [id, "keep"].sort());
        r.write(fresh());
        assert.deepEqual(asides(r.file), [aside], "copied once");
      });
    }
  });
}

test("seen marks: a refused write is logged, never thrown, and the stamp isn't remembered", () => {
  const file = join(root, "seen.json");
  mkdirSync(file); // a directory at the path: unreadable now
  try {
    const id = fresh();
    markSeen(id, Date.now(), file);
    assert.equal(readSeen(file)[id], undefined);
    assert.ok(existsSync(file));
  } finally {
    rmSync(file, { recursive: true, force: true });
  }
});

test("profile approvals: a damaged file means every project profile asks again, its approvals kept in the copy", () => {
  const file = join(root, "profile-trust.json");
  const p = { source: "project" as const, key: "proj:reviewer", grant: ["sessions.read" as const], overseerMayStart: false };
  approve(p, p);
  assert.equal(approvalOf(p), "approved");
  const bytes = readFileSync(file, "utf8").slice(0, -5); // cut off: no longer JSON
  writeFileSync(file, bytes);
  assert.equal(approvalOf(p), "needed");
  const [aside] = asides(file);
  assert.ok(aside);
  assert.equal(readFileSync(join(root, aside), "utf8"), bytes);
  assert.ok(readFileSync(join(root, aside), "utf8").includes("proj:reviewer"));
  assert.ok(!existsSync(file), "nothing written over it by a read");
});

test("naming a chat Sova just made never fails the start over a file it may not write: logged, the file left as it is", () => {
  for (const [file, newer, name] of [
    [join(root, "session-titles.json"), { version: 3, titles: {} }, (id: string) => titleNewChat(id, "A name")],
    [join(root, "sova-chat-names.json"), { version: 2, names: {} }, (id: string) => nameSovaChat(id, "release", "A name")],
  ] as const) {
    const bytes = JSON.stringify(newer);
    writeFileSync(file, bytes);
    const id = fresh();
    assert.doesNotThrow(() => name(id));
    assert.equal(readFileSync(file, "utf8"), bytes);
    assert.equal(id in memoSessionTitles() || id in memoSovaChatNames(), false);
  }
});

test("marking a just-made chat web-started and clearing a deleted chat's archive mark never throw over a file they may not write", () => {
  for (const [file, mark] of [
    [join(root, "web-sessions.json"), (id: string) => addWebSession(id)],
    [join(root, "archived-sessions.json"), (id: string) => forgetArchived(id)],
  ] as const) {
    mkdirSync(file); // a directory at the path: unreadable now, writes refused
    try {
      const id = fresh();
      assert.doesNotThrow(() => mark(id));
      assert.ok(existsSync(file));
    } finally {
      rmSync(file, { recursive: true, force: true });
    }
  }
});
