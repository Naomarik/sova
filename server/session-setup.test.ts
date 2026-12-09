// Run: npx tsx --test server/session-setup.test.ts
// A throwaway PI_CODING_AGENT_DIR and a throwaway folder tree in the OS temp dir: ~/.pi is never
// read or written, and no chat is opened — the runtime seam is the test's own. The target case
// builds its placeholder with targets.targetDir, so the shape under test is the one Sova writes,
// not a string that happens to look like it.
//
// The assertions name the sentence or the behaviour, never a substring that a wrong state would
// also produce: "the loader was never asked" is a call count, "an unreadable file is dropped" is
// the row list, and the byte count is checked against a file whose characters and bytes differ.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { Loadout, SetupDeps } from "./session-setup";

const agentDir = mkdtempSync(join(tmpdir(), "sova-setup-test-agent-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const scratch = mkdtempSync(join(tmpdir(), "sova-setup-test-"));
after(() => {
  rmSync(agentDir, { recursive: true, force: true });
  rmSync(scratch, { recursive: true, force: true });
});

const S = await import("./session-setup");
const T = await import("./targets");
const A = await import("./approvals");

beforeEach(() => S.clearSetupCache());

let n = 0;
/** A fresh folder under scratch, with the given files written into it. */
const fresh = (files: Record<string, string> = {}): string => {
  const dir = join(scratch, `d${++n}`);
  mkdirSync(dir, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
};

/** A session file whose header carries `cwd` — the real reader is what reads it in most tests. */
const sessionFile = (cwd: string): string => {
  const p = join(scratch, `s${++n}.jsonl`);
  writeFileSync(p, `${JSON.stringify({ type: "session", version: 3, id: `id${n}`, timestamp: new Date().toISOString(), cwd })}\n`);
  return p;
};

const loadout = (over: Partial<Loadout> = {}): Loadout => ({ context: [], skills: [], appendSystemPrompt: [], ...over });

// ---------------------------------------------------------------------------
// the size rules (pure)

test("countLines counts the way wc -l does", () => {
  assert.equal(S.countLines(Buffer.from("")), 0);
  assert.equal(S.countLines(Buffer.from("a")), 1);
  assert.equal(S.countLines(Buffer.from("a\n")), 1);
  assert.equal(S.countLines(Buffer.from("a\nb")), 2);
  assert.equal(S.countLines(Buffer.from("a\nb\n")), 2);
  assert.equal(S.countLines(Buffer.from("\n\n")), 2);
});

test("bytes are bytes on disk, not characters — and tokens are the characters, not the bytes", () => {
  // 4 × (0xc3 0xa9) + 0x0a: five characters, nine bytes. The estimate counts the DECODED text
  // (5 characters → 2 tokens); an estimate taken from the byte count would say 3 here.
  const dir = fresh({ "A.md": "éééé\n" });
  assert.deepEqual(S.measureFile(join(dir, "A.md")), { bytes: 9, lines: 1, tokens: 2 });
  const five = fresh({ "B.md": "abcd\n" }); // 5 bytes, 5 characters, 2 tokens: rounded up, never down
  assert.deepEqual(S.measureFile(join(five, "B.md")), { bytes: 5, lines: 1, tokens: 2 });
  const empty = fresh({ "C.md": "" });
  assert.deepEqual(S.measureFile(join(empty, "C.md")), { bytes: 0, lines: 0, tokens: 0 });
});

test("a file that cannot be read has no size at all", () => {
  const dir = fresh();
  assert.equal(S.measureFile(join(dir, "gone.md")), null);
  assert.equal(S.measureFile(dir), null); // a directory is not a file with 0 lines
});

// ---------------------------------------------------------------------------
// the loadout

test("an open chat's own loader is the answer, and the fallback is never asked", async () => {
  const dir = fresh({ "AGENTS.md": "ctx\n", "a/SKILL.md": "one\ntwo\n" });
  const cwd = join(dir, "a");
  let loaderCalls = 0;
  const runtime: Loadout = loadout({ context: [{ path: join(dir, "AGENTS.md") }], skills: [{ name: "a", filePath: join(cwd, "SKILL.md"), description: "does a" }] });
  const setup = await S.getSessionSetup(sessionFile(cwd), {}, {
    approvals: () => null,
    runtime: () => runtime,
    loader: () => {
      loaderCalls++;
      return Promise.resolve(loadout());
    },
  });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.equal(setup.fromRuntime, true);
  assert.equal(loaderCalls, 0);
  assert.deepEqual(setup.context, [{ path: join(dir, "AGENTS.md"), bytes: 4, lines: 1, tokens: 1 }]);
  // bytes, lines and tokens are the whole SKILL.md; listingTokens what pi offers the model (name, description, location).
  const listing = `  <skill>\n    <name>a</name>\n    <description>does a</description>\n    <location>${join(cwd, "SKILL.md")}</location>\n  </skill>`;
  assert.deepEqual(setup.skills, [{ name: "a", path: join(cwd, "SKILL.md"), description: "does a", bytes: 8, lines: 2, tokens: 2, listingTokens: Math.ceil(listing.length / 4) }]);
  assert.equal(setup.cwd, cwd);
});

test("a skill's listing is far smaller than its file; a manual-only skill is never listed, so it has no listing size", async () => {
  const dir = fresh({ "big/SKILL.md": "x\n".repeat(4000), "hand/SKILL.md": "y\n".repeat(400) });
  const runtime: Loadout = loadout({
    skills: [
      { name: "big", filePath: join(dir, "big", "SKILL.md"), description: "Big." },
      { name: "hand", filePath: join(dir, "hand", "SKILL.md"), description: "By hand.", manualOnly: true },
    ],
  });
  const setup = await S.getSessionSetup(sessionFile(dir), {}, { approvals: () => null, runtime: () => runtime, loader: () => Promise.resolve(loadout()) });
  assert.ok(setup.state === "ok");
  if (setup.state !== "ok") return;
  const [big, hand] = setup.skills;
  assert.equal(big?.tokens, 2000);
  assert.ok(big?.listingTokens && big.listingTokens < 100, `listing ${big?.listingTokens}`);
  assert.equal(hand?.manualOnly, true);
  assert.equal(hand?.listingTokens, undefined);
  assert.equal(hand?.tokens, 200);
});

test("with nothing open, pi's loader answers — and says it is the lower bound", async () => {
  const dir = fresh();
  const setup = await S.getSessionSetup(sessionFile(dir), {}, { runtime: () => null, loader: () => Promise.resolve(loadout({ context: [{ path: join(dir, "X.md") }] })), exists: () => true });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.equal(setup.fromRuntime, false);
  assert.deepEqual(setup.context, []); // listed but not on disk: the row is dropped, not shown as 0 lines
});

test("a listed file is sized from disk, a project prompt source is reported when there is one", async () => {
  const dir = fresh({ "AGENTS.md": "one\ntwo\n", "SYSTEM.md": "sys\n", "APPEND.md": "app\n" });
  const setup = await S.getSessionSetup(sessionFile(dir), {}, {
    approvals: () => null,
    runtime: () => null,
    loader: () => Promise.resolve(loadout({ context: [{ path: join(dir, "AGENTS.md") }], systemPrompt: join(dir, "SYSTEM.md"), appendSystemPrompt: [join(dir, "APPEND.md")] })),
    exists: () => true,
  });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.deepEqual(setup.context, [{ path: join(dir, "AGENTS.md"), bytes: 8, lines: 2, tokens: 2 }]);
  assert.deepEqual(setup.systemPrompt, { path: join(dir, "SYSTEM.md"), bytes: 4, lines: 1, tokens: 1 });
  assert.deepEqual(setup.appendSystemPrompt, [{ path: join(dir, "APPEND.md"), bytes: 4, lines: 1, tokens: 1 }]);
});

test("no prompt sources: the fields are absent, not empty", async () => {
  const dir = fresh();
  const setup = await S.getSessionSetup(sessionFile(dir), {}, { runtime: () => null, loader: () => Promise.resolve(loadout()) });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.equal("systemPrompt" in setup, false);
  assert.equal("appendSystemPrompt" in setup, false);
});

test("a skill's description is trimmed, and a blank one is absent rather than empty", async () => {
  const dir = fresh({ "a/SKILL.md": "x\n", "b/SKILL.md": "y\n" });
  const setup = await S.getSessionSetup(sessionFile(dir), {}, {
    runtime: () => null,
    loader: () =>
      Promise.resolve(
        loadout({
          skills: [
            { name: "a", filePath: join(dir, "a/SKILL.md"), description: "does a\n" },
            { name: "b", filePath: join(dir, "b/SKILL.md"), description: "  " },
          ],
        }),
      ),
  });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.deepEqual(setup.skills.map((s) => s.description), ["does a", undefined]);
  assert.equal("description" in setup.skills[1]!, false);
});

test("a loader that threw is a sentence, not a throw", async () => {
  const dir = fresh();
  const setup = await S.getSessionSetup(sessionFile(dir), {}, {
    runtime: () => null,
    loader: () => Promise.reject(new Error("settings.json is not readable")),
  });
  assert.equal(setup.state, "unavailable");
  if (setup.state !== "unavailable") return;
  assert.match(setup.reason, /settings\.json is not readable/);
  assert.match(setup.reason, /setup/);
});

// ---------------------------------------------------------------------------
// which folder

test("a target session is remote, and nothing local is read for it", async () => {
  const placeholder = T.targetDir("box", "/srv/app");
  let loaderCalls = 0;
  const setup = await S.getSessionSetup(sessionFile(placeholder), {}, {
    runtime: () => {
      throw new Error("a remote session's runtime must not be asked for a local loadout");
    },
    loader: () => {
      loaderCalls++;
      return Promise.resolve(loadout());
    },
  });
  assert.deepEqual(setup, { state: "remote", where: { kind: "remote", target: "box" }, cwd: "/srv/app", checkedAt: setup.checkedAt });
  assert.equal(loaderCalls, 0);
});

test("a relative stored cwd is never resolved against the server's own folder", async () => {
  const setup = await S.getSessionSetup(sessionFile("webapps/sova"), {});
  assert.equal(setup.state, "unavailable");
  if (setup.state !== "unavailable") return;
  assert.match(setup.reason, /isn't an absolute path/);
});

test("a session file with no readable header says so", async () => {
  const p = join(scratch, "notjson.jsonl");
  writeFileSync(p, "not a session header\n");
  const setup = await S.getSessionSetup(p, {});
  assert.equal(setup.state, "unavailable");
  if (setup.state !== "unavailable") return;
  assert.equal(setup.reason, "This session file has no header to read its folder from.");
});

test("a folder that is gone says which one", async () => {
  const gone = await S.getSessionSetup(sessionFile(join(scratch, "never-existed")), {});
  assert.equal(gone.state, "unavailable");
  if (gone.state !== "unavailable") return;
  assert.match(gone.reason, /no longer exists/);
});

// ---------------------------------------------------------------------------
// the cache

test("one folder is one read, and fresh=1 is the way past it", async () => {
  const dir = fresh({ "A.md": "a\n" });
  let loaderCalls = 0;
  const deps: SetupDeps = {
    runtime: () => null,
    loader: () => {
      loaderCalls++;
      return Promise.resolve(loadout({ context: [{ path: join(dir, "A.md") }] }));
    },
  };
  const first = await S.getSessionSetup(sessionFile(dir), {}, deps);
  const second = await S.getSessionSetup(sessionFile(dir), {}, deps);
  assert.equal(loaderCalls, 1);
  assert.deepEqual(second, first);
  await S.getSessionSetup(sessionFile(dir), { fresh: true }, deps);
  assert.equal(loaderCalls, 2);
});

test("two cards open at once in one folder share one scan", async () => {
  const dir = fresh({ ".git/HEAD": "ref: refs/heads/main\n", "a/AGENTS.md": "# a\n", "b/AGENTS.md": "# b\n", "a/deep/AGENTS.md": "# deep a\n" });
  let atMcp = 0;
  let both!: () => void;
  const bothAt = new Promise<void>((go) => (both = go));
  let release!: () => void;
  const gate = new Promise<void>((go) => (release = go));
  const deps: SetupDeps = {
    runtime: () => null,
    mcp: async () => {
      if (++atMcp === 2) both();
      await gate;
      return undefined;
    },
  };
  const before = A.scanIo.scans;
  const first = S.getSessionSetup(sessionFile(dir), {}, deps);
  const second = S.getSessionSetup(sessionFile(dir), {}, deps);
  await bothAt; // both are past the per-session reads, ready to scan the folder
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(A.scanIo.scans - before, 1, "one folder's scan, not one per card");
  assert.deepEqual(b, a);
  // This folder has one checkout, so the card's scan read everything and became the folder's full scan: a save on it
  // is answered from that scan with no second read, and no project-wide scan starts behind it.
  const f = A.folderForCwd(dir);
  assert.ok(A.keptScanOf(f), "the one-checkout card scan is the folder's full scan");
  await A.writeFolderApprovals(f, { context: { "a/AGENTS.md": "disallowed" }, skills: {} });
  assert.equal(A.scanIo.scans - before, 1, "the save read no checkout again");
});

test("a card in one worktree never takes another worktree's scan; the folder's full scan runs behind the first card", async () => {
  const main = join(scratch, "wt-main");
  mkdirSync(join(main, ".git"), { recursive: true });
  writeFileSync(join(main, "AGENTS.md"), "# main\n");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", main, ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("add", "AGENTS.md");
  git("commit", "-q", "-m", "one");
  const one = join(scratch, "wt-one");
  const two = join(scratch, "wt-two");
  git("worktree", "add", "-q", "-b", "one", one);
  git("worktree", "add", "-q", "-b", "two", two);
  for (const [dir, name] of [[one, "one"], [two, "two"]] as const) {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "AGENTS.md"), `# ${name}\n`);
  }
  const scanRows = (s: Awaited<ReturnType<typeof S.getSessionSetup>>) => (s.state === "ok" ? [...s.context, ...s.skills].filter((row) => row.scanOnly).map((row) => row.path) : []);
  const before = A.scanIo.scans;
  const a = await S.getSessionSetup(sessionFile(one), {}, { runtime: () => null });
  const b = await S.getSessionSetup(sessionFile(two), {}, { runtime: () => null });
  assert.deepEqual(scanRows(a), [join(one, "one", "AGENTS.md")]);
  assert.deepEqual(scanRows(b), [join(two, "two", "AGENTS.md")], "the second card's own scan, not the first worktree's");
  assert.equal(A.scanIo.scans - before, 3, "each card's own scan, and the folder's full scan started behind the first");
  const f = A.folderForCwd(main);
  for (let i = 0; i < 500 && !A.keptScanOf(f); i++) await new Promise((go) => setTimeout(go, 10));
  const kept = A.keptScanOf(f);
  assert.ok(kept, "the folder's full scan finished in the background");
  assert.equal(kept.complete, true);
  assert.ok(kept.items.some((i) => i.key === "one/AGENTS.md") && kept.items.some((i) => i.key === "two/AGENTS.md"));
});

test("a failure is never served from the cache", async () => {
  const dir = fresh({ "A.md": "a\n" });
  let exists = false;
  let loaderCalls = 0;
  const deps: SetupDeps = {
    runtime: () => null,
    exists: () => exists,
    loader: () => {
      loaderCalls++;
      return Promise.resolve(loadout({ context: [{ path: join(dir, "A.md") }] }));
    },
  };
  const missing = await S.getSessionSetup(sessionFile(dir), {}, deps);
  assert.equal(missing.state, "unavailable");
  exists = true;
  const found = await S.getSessionSetup(sessionFile(dir), {}, deps);
  assert.equal(found.state, "ok");
  assert.equal(loaderCalls, 1);
});

test("two sessions in one folder share one read, and each gets only its own off rows and switches", async () => {
  const dir = fresh({ "AGENTS.md": "ctx\n", "s/SKILL.md": "skill\n" });
  let loaderCalls = 0;
  const a = sessionFile(dir);
  const b = sessionFile(dir);
  const deps: SetupDeps = {
    runtime: () => null,
    loader: () => {
      loaderCalls++;
      return Promise.resolve(loadout({ context: [{ path: join(dir, "AGENTS.md") }], skills: [{ name: "s", filePath: join(dir, "s", "SKILL.md") }] }));
    },
    switches: (path) =>
      path === a ? { off: { v: 1, offContext: [join(dir, "AGENTS.md")], offSkills: ["s"] }, toggleable: true } : { off: null, toggleable: false },
  };
  const sa = await S.getSessionSetup(a, {}, deps);
  const sb = await S.getSessionSetup(b, {}, deps);
  const again = await S.getSessionSetup(a, {}, deps);
  assert.equal(loaderCalls, 1, "the folder's lists are read once");
  assert.ok(sa.state === "ok" && sb.state === "ok" && again.state === "ok");
  if (sa.state !== "ok" || sb.state !== "ok" || again.state !== "ok") return;
  assert.deepEqual([sa.context[0]!.off, sa.skills[0]!.off, sa.toggleable], [true, true, true]);
  assert.deepEqual([sb.context[0]!.off, sb.skills[0]!.off, sb.toggleable], [undefined, undefined, false]);
  // The overlay never leaked into the cached answer: a reads off again, b still reads on.
  assert.deepEqual(again, sa);
  const sb2 = await S.getSessionSetup(b, {}, deps);
  assert.deepEqual(sb2, sb);
});

// ---------------------------------------------------------------------------
// reading one listed file (§chat.transcript/setup-card-open-file)

test("a listed file's text is served, from every group the setup lists", async () => {
  const dir = fresh({ "AGENTS.md": "# ctx\n", "s/SKILL.md": "skill\n", "SYS.md": "sys\n", "APP.md": "app\n" });
  const lo = loadout({ context: [{ path: join(dir, "AGENTS.md") }], skills: [{ name: "s", filePath: join(dir, "s/SKILL.md") }], systemPrompt: join(dir, "SYS.md"), appendSystemPrompt: [join(dir, "APP.md")] });
  const deps: SetupDeps = { runtime: () => lo };
  const session = sessionFile(dir);
  for (const [rel, text] of [["AGENTS.md", "# ctx\n"], ["s/SKILL.md", "skill\n"], ["SYS.md", "sys\n"], ["APP.md", "app\n"]] as const) {
    assert.deepEqual(await S.readSetupFile(session, join(dir, rel), deps), { ok: true, file: { path: join(dir, rel), text } }, rel);
  }
});

test("a path the setup doesn't list is refused before it is read, even one that exists beside them", async () => {
  const dir = fresh({ "AGENTS.md": "ctx\n", "secret.txt": "no\n" });
  const deps: SetupDeps = { runtime: () => loadout({ context: [{ path: join(dir, "AGENTS.md") }] }) };
  const session = sessionFile(dir);
  for (const file of [join(dir, "secret.txt"), `${dir}/./AGENTS.md`, `${dir}/x/../AGENTS.md`, "/etc/passwd"]) {
    assert.deepEqual(await S.readSetupFile(session, file, deps), { ok: false, status: 404, error: "That file isn't in this session's system context." }, file);
  }
});

test("a file over the cap is refused with the size in words", async () => {
  const dir = fresh({ "AGENTS.md": "x".repeat(1024 * 1024 + 1) });
  const r = await S.readSetupFile(sessionFile(dir), join(dir, "AGENTS.md"), { runtime: () => loadout({ context: [{ path: join(dir, "AGENTS.md") }] }) });
  assert.deepEqual(r, { ok: false, status: 413, error: "That file is over 1 MB, too big to show here." });
});

test("a remote session's files are never read", async () => {
  const placeholder = T.targetDir("box", "/home/user/proj");
  mkdirSync(placeholder, { recursive: true });
  const r = await S.readSetupFile(sessionFile(placeholder), join(placeholder, "AGENTS.md"), { runtime: () => { throw new Error("must not be asked"); } });
  assert.deepEqual(r, { ok: false, status: 409, error: "This session's files are on another machine." });
});

// ---------------------------------------------------------------------------
// the home folder (server/skill-descent.ts)

test("home as a project: a new chat in home lists no subfolder's rows, its file or its skill", async () => {
  const { realpathSync } = await import("node:fs");
  const { homedir } = await import("node:os");
  const home = realpathSync(homedir()); // the runner's throwaway home
  const made = [join(home, "AGENTS.md"), join(home, "sub")];
  after(() => made.forEach((p) => rmSync(p, { recursive: true, force: true })));
  writeFileSync(join(home, "AGENTS.md"), "# home\n");
  mkdirSync(join(home, "sub", ".agents", "skills", "foo"), { recursive: true });
  writeFileSync(join(home, "sub", "AGENTS.md"), "# sub\n");
  writeFileSync(join(home, "sub", ".agents", "skills", "foo", "SKILL.md"), "---\nname: foo\ndescription: Foo things.\n---\nBody.\n");
  const { registerProjectIn } = await import("./projects/spaces");
  const { projectFolder } = await import("./approvals");
  const p = await registerProjectIn("standalone", home, { name: "Home", origin: "folder" });
  const setup = await S.getSessionSetup(sessionFile(home), { fresh: true }, { runtime: () => null, loader: () => Promise.resolve(loadout()) });
  assert.equal(setup.state, "ok");
  if (setup.state !== "ok") return;
  assert.deepEqual(setup.approvals?.folder, { kind: "project", id: p.project.id, name: "Home" }, "the project's list, read for real");
  assert.deepEqual([...setup.context, ...setup.skills].filter((r) => r.approval?.group === "subfolder").map((r) => r.path), []);
  assert.ok(!setup.skills.some((k) => k.name === "foo"));
  assert.ok(!setup.context.some((f) => f.path === join(home, "sub", "AGENTS.md")));
  // The project's own card: home is the home folder, so no subfolder walk there either.
  const { folderQuickScan } = await import("./approvals");
  const scan = await folderQuickScan(projectFolder(p.project.id), { checkouts: async (root) => ({ dirs: [realpathSync(root)], complete: true }) });
  assert.deepEqual(scan.items.filter((i) => i.group === "subfolder"), []);
});
