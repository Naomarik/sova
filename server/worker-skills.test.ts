// Run: npx tsx --test server/worker-skills.test.ts
// Creates real files in the temp dir (the reader stats and reads them) and removes them afterwards.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { WorkerInfo } from "../shared/protocol";
import { appendedBytesRead, appendedFileOpens } from "./appended-file";
import { clearWorkerSkillsCacheForTests, forgetWorkerSkills, itemsMaxForTests, workerSkills, workerSkillsKeptItems, workerSkillsParses } from "./worker-skills";

const dir = mkdtempSync(join(tmpdir(), "worker-skills-"));
function tmpSession(name: string, lines: unknown[]): string {
  const p = join(dir, `${name}-${randomUUID().slice(0, 8)}.jsonl`);
  writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  forgetWorkerSkills(p); // a reused path would otherwise serve the previous file's parse
  return p;
}
after(() => rmSync(dir, { recursive: true, force: true }));

const header = (cwd = "/home/u/project") => ({ type: "session", version: 3, id: "01a0", timestamp: "2026-01-01T00:00:00.000Z", cwd });
const system = (id: string, at: string, names: string[], parent: string | null = null) => ({
  type: "message",
  id,
  parentId: parent,
  timestamp: at,
  message: { role: "system", content: "", sections: { preamble: "…", skills: `<skills><available_skills>${names.map((n) => `<skill><name>${n}</name><description>d</description><location>/s/${n}/SKILL.md</location></skill>`).join("")}</available_skills></skills>` } },
});
/** A pi assistant turn with one read tool call. `parent` links the branch, as a real file does. */
const readCall = (id: string, at: string, path: string, parent: string | null = null) => ({
  type: "message",
  id,
  parentId: parent,
  timestamp: at,
  message: { role: "assistant", content: [{ type: "toolCall", id: "tc", name: "read", arguments: { path } }] },
});

/** A file holding exactly this text (the incremental rule compares every split of one). */
function tmpText(name: string, text: string): string {
  const p = join(dir, `${name}-${randomUUID().slice(0, 8)}.jsonl`);
  writeFileSync(p, text);
  forgetWorkerSkills(p);
  return p;
}
const textOf = (...lines: unknown[]): string => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

const worker = (id: string, file: string | null): WorkerInfo => ({ id, name: id, status: "waiting", working: false, ...(file ? { sessionFile: file } : {}) });
/** Where a worker's transcript is: injectable, so a test never needs the live registry or ~/.claude. */
const at = (file: string | null) => () => file;

describe("workerSkills", () => {
  test("reads a pi worker's own session file: what it loaded and what it was offered", async () => {
    const file = tmpSession("w", [header(), system("s1", "2026-01-01T00:01:00.000Z", ["playwright", "omarchy"]), readCall("e1", "2026-01-01T00:02:00.000Z", "/s/playwright/SKILL.md", "s1")]);
    const out = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(Object.keys(out ?? {}), ["ag_1"]);
    assert.deepEqual(out!.ag_1!.used.map((u) => [u.name, u.how, u.entryId]), [["playwright", "read", "e1:0"]]);
    assert.deepEqual(out!.ag_1!.offered.map((o) => o.name), ["omarchy", "playwright"]);
  });

  test("omits a worker that loaded nothing, and one whose file is missing", async () => {
    // A plain read is not a skill load, and nothing offered one either.
    const quiet = tmpSession("q", [header(), readCall("e1", "t1", "/home/u/notes.md")]);
    assert.equal(await workerSkills([worker("ag_1", quiet)], at(quiet)), undefined);
    assert.equal(await workerSkills([worker("ag_2", "/tmp/does-not-exist-whatsoever.jsonl")], at("/tmp/does-not-exist-whatsoever.jsonl")), undefined);
  });

  test("omits a worker whose transcript cannot be located at all", async () => {
    assert.equal(await workerSkills([worker("ag_3", null)], at(null)), undefined);
  });

  test("reports every worker that has something, keyed by worker id", async () => {
    const a = tmpSession("a", [header(), readCall("e1", "t1", "/s/alpha/SKILL.md")]);
    const b = tmpSession("b", [header(), readCall("e2", "t2", "/s/beta/SKILL.md")]);
    const out = await workerSkills([worker("ag_1", a), worker("ag_2", b)], (w) => (w.id === "ag_1" ? a : b));
    assert.deepEqual(Object.keys(out ?? {}).sort(), ["ag_1", "ag_2"]);
    assert.equal(out!.ag_2!.used[0]!.name, "beta");
  });

  test("parses a file once per change: a new load is picked up after the file moves", async () => {
    const file = tmpSession("c", [header(), readCall("e1", "t1", "/s/alpha/SKILL.md")]);
    const first = await workerSkills([worker("ag_1", file)], at(file));
    assert.equal(first!.ag_1!.used.length, 1);

    const grown = [header(), readCall("e1", "t1", "/s/alpha/SKILL.md"), readCall("e2", "t2", "/s/beta/SKILL.md", "e1")];
    writeFileSync(file, grown.map((l) => JSON.stringify(l)).join("\n") + "\n");
    // mtime resolution can be coarse on some filesystems; the key includes size, which changed.
    const second = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(second!.ag_1!.used.map((u) => u.name), ["alpha", "beta"]);
  });

  test("a poll over more workers than the old 64-file cache re-reads none of their unchanged files", async () => {
    // Under a clear-on-overflow cache of 64 the 65th parse emptied it, so every poll re-read them all.
    const files = Array.from({ length: 70 }, (_, i) => tmpSession(`m${i}`, [header(), readCall("e1", "t1", `/s/s${i}/SKILL.md`)]));
    const ws = files.map((f, i) => worker(`ag_${i}`, f));
    const fileOf = (w: WorkerInfo) => w.sessionFile ?? null;
    const before = workerSkillsParses();
    const first = await workerSkills(ws, fileOf);
    assert.equal(workerSkillsParses() - before, 70);
    assert.equal(Object.keys(first ?? {}).length, 70);
    const again = workerSkillsParses();
    const second = await workerSkills(ws, fileOf);
    assert.equal(workerSkillsParses() - again, 0);
    assert.deepEqual(second, first);
  });

  test("does not attribute a nested agent's load to the worker that hosts the file", async () => {
    const file = tmpSession("d", [
      header(),
      readCall("e1", "t1", "/s/alpha/SKILL.md"),
      // A nested Claude Code Task agent's lines sit in the parent's file with isSidechain: true.
      { type: "assistant", uuid: "n1", parentUuid: "e1", isSidechain: true, timestamp: "t2", message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "team" } }] } },
    ]);
    const out = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(out!.ag_1!.used.map((u) => u.name), ["alpha"]);
  });

  test("a Claude Code worker's file is read the same way, with no offered set", async () => {
    const file = tmpSession("e", [
      { type: "assistant", uuid: "c1", parentUuid: null, isSidechain: false, timestamp: "t1", message: { role: "assistant", content: [{ type: "tool_use", name: "Skill", input: { skill: "re-frame", args: "the sidebar" } }] } },
      { type: "assistant", uuid: "c2", parentUuid: "c1", isSidechain: false, timestamp: "t2", message: { role: "assistant", content: [{ type: "text", text: "…" }, { type: "tool_use", name: "Read", input: { file_path: "/s/playwright/SKILL.md" } }] } },
    ]);
    const out = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(out!.ag_1!.used.map((u) => [u.name, u.how, u.entryId]), [
      ["re-frame", "invoked", "c1:0"],
      ["playwright", "read", "c2:1"],
    ]);
    assert.deepEqual(out!.ag_1!.offered, []);
  });
});

/** A pi fixture with an offer, an invoked read, a shell read and a settled turn. */
const piFixture = () =>
  textOf(
    header(),
    system("s1", "2026-01-01T00:01:00.000Z", ["playwright", "omarchy"]),
    readCall("e1", "2026-01-01T00:02:00.000Z", "/s/playwright/SKILL.md", "s1"),
    { type: "message", id: "u1", parentId: "e1", timestamp: "2026-01-01T00:03:00.000Z", message: { role: "user", content: "hi" } },
    { type: "message", id: "a1", parentId: "u1", timestamp: "2026-01-01T00:04:00.000Z", message: { role: "assistant", content: [{ type: "toolCall", id: "tc", name: "bash", arguments: { command: "sed -n 1,20p /s/omarchy/SKILL.md" } }] } },
  );

/** A Claude Code fixture: its own cwd on the user line, and a relative SKILL.md read after it. */
const claudeFixture = () =>
  textOf(
    { type: "user", uuid: "c1", parentUuid: null, cwd: "/home/u/project", timestamp: "t1", message: { role: "user", content: "go" } },
    { type: "assistant", uuid: "c2", parentUuid: "c1", timestamp: "t2", message: { role: "assistant", content: [{ type: "tool_use", name: "Read", input: { file_path: "skills/pdf/SKILL.md" } }] } },
  );

describe("workerSkills reads only what a transcript appended", () => {
  test("a rule: for every split, read(prefix) then read(whole) equals a fresh read for both backends", async () => {
    for (const fixture of [piFixture(), claudeFixture()]) {
      const want = await (async () => {
        const file = tmpText("fresh", fixture);
        const out = await workerSkills([worker("ag_1", file)], at(file));
        return out;
      })();
      for (let i = 0; i <= fixture.length; i++) {
        const file = tmpText("split", fixture.slice(0, i));
        await workerSkills([worker("ag_1", file)], at(file));
        writeFileSync(file, fixture);
        const got = await workerSkills([worker("ag_1", file)], at(file));
        forgetWorkerSkills(file);
        const fresh = await workerSkills([worker("ag_1", file)], at(file));
        assert.deepEqual(got, fresh, `split at ${i}`);
        assert.deepEqual(got, want, `split at ${i} against the first fresh read`);
      }
    }
  });

  test("a poll after an append reads and parses only the appended bytes; unchanged reads nothing", async () => {
    const file = tmpText("bytes", piFixture());
    await workerSkills([worker("ag_1", file)], at(file));
    const extra = textOf(readCall("e2", "2026-01-01T00:05:00.000Z", "/s/omarchy/SKILL.md", "a1"));
    const bytesBefore = appendedBytesRead();
    const opensBefore = appendedFileOpens();
    const parsesBefore = workerSkillsParses();
    appendFileSync(file, extra);
    const grown = await workerSkills([worker("ag_1", file)], at(file));
    assert.equal(appendedBytesRead() - bytesBefore, Buffer.byteLength(extra), "only the appended bytes");
    assert.equal(appendedFileOpens() - opensBefore, 1, "opened once for the append");
    assert.equal(workerSkillsParses() - parsesBefore, 1);
    assert.deepEqual(grown!.ag_1!.used.map((u) => u.name), ["playwright", "omarchy", "omarchy"]);

    const againBytes = appendedBytesRead();
    const againOpens = appendedFileOpens();
    const againParses = workerSkillsParses();
    const again = await workerSkills([worker("ag_1", file)], at(file));
    assert.equal(appendedBytesRead(), againBytes, "an unchanged file reads no content");
    assert.equal(appendedFileOpens(), againOpens, "and is not even opened");
    assert.equal(workerSkillsParses(), againParses, "and parses nothing");
    assert.deepEqual(again, grown);
  });

  test("a torn last line counts for this read alone, and is not folded twice when it ends", async () => {
    const whole = textOf(header(), readCall("e1", "t1", "/s/alpha/SKILL.md"));
    const torn = whole.slice(0, whole.length - 12);
    const file = tmpText("torn", torn);
    assert.equal(await workerSkills([worker("ag_1", file)], at(file)), undefined, "a torn line is not an entry");
    appendFileSync(file, whole.slice(torn.length));
    const two = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(two!.ag_1!.used.map((u) => u.name), ["alpha"], "once when it ends");
    assert.deepEqual(two!.ag_1!.offered, []);
  });

  test("a rewind appended to the file changes the branch the skills are counted on", async () => {
    const file = tmpText("rewind", textOf(header(), readCall("e1", "t1", "/s/alpha/SKILL.md"), readCall("e2", "t2", "/s/beta/SKILL.md", "e1")));
    assert.deepEqual((await workerSkills([worker("ag_1", file)], at(file)))!.ag_1!.used.map((u) => u.name), ["alpha", "beta"]);
    // A new leaf off e1 is a sibling of e2: e2 is off the branch now, so beta goes.
    appendFileSync(file, textOf(readCall("e3", "t3", "/s/gamma/SKILL.md", "e1")));
    const out = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(out!.ag_1!.used.map((u) => u.name), ["alpha", "gamma"]);
    // And a leaf off e3 keeps both.
    appendFileSync(file, textOf(readCall("e4", "t4", "/s/delta/SKILL.md", "e3")));
    const out2 = await workerSkills([worker("ag_1", file)], at(file));
    assert.deepEqual(out2!.ag_1!.used.map((u) => u.name), ["alpha", "gamma", "delta"]);
  });

  test("a shrink, a same-size rewrite and a new inode are read whole and give the fresh answer", async () => {
    const whole = piFixture();
    const file = tmpText("rewrites", whole);
    await workerSkills([worker("ag_1", file)], at(file));
    const fresh = async (): Promise<unknown> => {
      forgetWorkerSkills(file);
      return workerSkills([worker("ag_1", file)], at(file));
    };

    writeFileSync(file, whole.slice(0, whole.length - 40));
    assert.deepEqual(await workerSkills([worker("ag_1", file)], at(file)), await fresh(), "shrank");

    // Put it back, then rewrite the same number of bytes with another skill name.
    writeFileSync(file, whole);
    await workerSkills([worker("ag_1", file)], at(file));
    const sameSize = whole.replace("/s/playwright/SKILL.md", "/s/playwrigth/SKILL.md");
    assert.equal(Buffer.byteLength(sameSize), Buffer.byteLength(whole));
    writeFileSync(file, sameSize);
    assert.deepEqual(await workerSkills([worker("ag_1", file)], at(file)), await fresh(), "same size, rewritten");

    const replacement = join(dir, `replacement-${randomUUID().slice(0, 8)}.jsonl`);
    writeFileSync(replacement, whole);
    renameSync(replacement, file);
    assert.deepEqual(await workerSkills([worker("ag_1", file)], at(file)), await fresh(), "a new inode");
  });
});

describe("the cache's bound", () => {
  test("counts what each read appended, not the whole array again, and evicts the least recently used file", async () => {
    const a = tmpSession("cap-a", [header(), readCall("e1", "t1", "/s/alpha/SKILL.md")]);
    const b = tmpSession("cap-b", [header(), readCall("e2", "t2", "/s/beta/SKILL.md")]);
    itemsMaxForTests(250_000);
    clearWorkerSkillsCacheForTests();
    try {
      await workerSkills([worker("ag_1", a)], at(a));
      await workerSkills([worker("ag_2", b)], at(b));
      assert.equal(workerSkillsKeptItems(), 2, "one entry each");

      appendFileSync(a, textOf(readCall("e2", "t2", "/s/omega/SKILL.md", "e1")));
      await workerSkills([worker("ag_1", a)], at(a));
      assert.equal(workerSkillsKeptItems(), 3, "the appended entry is counted once");

      forgetWorkerSkills(b);
      assert.equal(workerSkillsKeptItems(), 2, "forget subtracts what was counted for that file");

      // A one-entry cap: reading a file the cache holds keeps only this call's own file, then another read
      // evicts the least recently used one.
      itemsMaxForTests(1);
      const c = tmpSession("cap-c", [header()]);
      await workerSkills([worker("ag_3", c)], at(c));
      const before = workerSkillsParses();
      await workerSkills([worker("ag_1", a)], at(a));
      assert.equal(workerSkillsParses() - before, 1, "a was evicted past the entry bound");
      assert.equal(workerSkillsKeptItems(), 2, "and is counted again when it is read");
    } finally {
      itemsMaxForTests(250_000);
    }
  });
});
