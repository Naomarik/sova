// The check for extension authors, run (§app.extensions/author-check): a good extension reads Ready on Node and on Bun
// and nothing of it stays; one small bad extension per finding of a run; the landing check; an interrupted check.
import { strict as assert } from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { base, described, extension, folderOf, GOOD, program, put, SERVER, type Files } from "./extension-check.test.helper";
import { cleanUp } from "./extension-check/copies.mjs";
import { mayStart } from "./extension-check/places.mjs";
import { readDescribed } from "./extension-check/read.mjs";
import { checkLanding, checkProgram } from "./extension-check/run.mjs";

const SCRIPT = fileURLToPath(new URL("./extension-check.mjs", import.meta.url));
const check = (args: string[], runtime = "node", env: Record<string, string> = {}) => {
  const r = spawnSync(runtime, [SCRIPT, ...args], { encoding: "utf8", timeout: 60_000, env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr, last: r.stdout.trim().split("\n").at(-1) };
};
const leftFolders = () => readdirSync(tmpdir()).filter((n) => n.startsWith("sova-extension-check-"));
/** Code for a real path that no look at the files can see: what the check says it can't tell. */
const unseen = (path: string) => `Buffer.from("${Buffer.from(path).toString("hex")}", "hex").toString()`;
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd, encoding: "utf8" }).trim();
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The program of `files` checked in this process, with short limits. */
async function run(files: Files, asked: string[] = []) {
  const folder = extension(files);
  const entry = readDescribed(folder).described!.entry;
  const { copy, reasons } = await mayStart(folder);
  assert.ok(copy, reasons.join());
  return checkProgram({ copy, entry, asked, say: () => {}, at: { file: "sova-extension.json", line: 1 }, limits: { healthMs: 4_000, stopMs: 700, landingMs: 1_000 } });
}
process.on("exit", cleanUp);

for (const runtime of ["node", process.execPath]) {
  test(`a good extension reads Ready, with nothing left behind and its folder untouched (${runtime === "node" ? "Node" : "this runtime"})`, () => {
    const out = join(base, `env-${runtime === "node" ? "node" : "own"}.json`);
    const folder = extension(program(`writeFileSync(${unseen(out)}, JSON.stringify({ env: process.env, pid: process.pid, key: readFileSync(process.env.SOVA_EXTENSION_KEY_FILE, "utf8") }));`));
    const before = readdirSync(folder, { recursive: true }).sort();
    const r = check([folder, "--ask", "/api/notes", "--last", extension()], runtime, { SOVA_TOKEN: "fake-tok-01", ANTHROPIC_API_KEY: "fake-key-01" });
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(r.last, "Ready: nothing to fix in what was checked.");
    assert.match(r.out, /as you and with no sandbox[\s\S]*first-copy: node server\.mjs[\s\S]*Not checked:[\s\S]*a check at landing/);
    assert.deepEqual(readdirSync(folder, { recursive: true }).sort(), before);
    const { env, pid, key } = JSON.parse(readFileSync(out, "utf8")) as { env: Record<string, string>; pid: number; key: string };
    assert.equal(alive(pid), false);
    assert.deepEqual(leftFolders(), []);
    const work = env.HOME!.replace(/\/home$/, "");
    assert.match(work, /sova-extension-check-/);
    for (const k of ["TMPDIR", "PI_CODING_AGENT_DIR", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR", "SOVA_EXTENSION_DATA_DIR", "SOVA_EXTENSION_KEY_FILE"]) assert.ok(env[k]!.startsWith(`${work}/`), `${k}: ${env[k]}`);
    assert.deepEqual([env.SOVA_TOKEN, env.ANTHROPIC_API_KEY], [undefined, undefined]);
    assert.ok(key.trim().length > 20);
  });
}

test("each thing a run shows is named, alone", async () => {
  const child = `import("node:child_process").then(({ spawn }) => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" }));`;
  const cases: [string, Files, RegExp][] = [
    ["a port of its own", { "server.mjs": program("")["server.mjs"]!.replace("Number(process.env.PORT)", "0") }, /GET \/api\/health gave no answer/],
    ["one that ends", program('throw new Error("no Sova");'), /ended by itself \(exit 1\).*no Sova/],
    ["one that can't be found", described({ backend: { run: ["no-such-program-here"] } }), /no-such-program-here can't be found/],
    ["a file in its own folder", program('writeFileSync(join(import.meta.dirname, "state.json"), "1");'), /^was made by the program/],
    ["a file of its own changed", { ...program('writeFileSync(join(import.meta.dirname, "seed.json"), "[2]");'), "seed.json": "[1]" }, /^was changed by the program/],
    ["a log in the top logs folder", { ...program('writeFileSync(join(import.meta.dirname, "logs/run.log"), "1");'), "logs/keep": "" }, /^was made by the program/],
    ["a place it declares and doesn't answer", described({ screens: ["session-tab", "card"] }), /\/api\/screens\/card \(the place card\) gave HTTP 404/],
    ["one that won't stop", program('process.on("SIGTERM", () => {});'), /still running 0\.7 s after it was asked to stop/],
    ["one that leaves another running", program(child), /left another one it had started/],
    ["one that leaves another with an environment of its own", program(child.replace("detached: true", 'detached: true, env: { PATH: process.env.PATH }')), /left another one it had started/],
    ["one that leaves another elsewhere, with nothing of its own", program(child.replace("detached: true", 'detached: true, cwd: "/", env: { PATH: process.env.PATH }')), /left another one it had started/],
    ["one that leaves another in its own group", program(child.replace("detached: true", "detached: false")), /left another one it had started/],
    ["work kept in the home folder", program('import("node:os").then(({ homedir }) => writeFileSync(join(homedir(), "kept.json"), "[]"));'), /^was made by the program in the home folder/],
    ["a page for every request", { "server.mjs": SERVER.replace('writeHead(answer ? 200 : 404, { "content-type": "application/json" })', "writeHead(200)").replace("JSON.stringify(answer ? answer() : { error: \"Not found\" })", 'req.url.startsWith("/api/asks") ? "{}" : "<html></html>"') }, /\/api\/screens\/session-tab\?.* gave HTTP 200 and no JSON object/],
    ["a place that is refused", { "server.mjs": SERVER.replace("writeHead(answer ? 200 : 404", 'writeHead(req.url.includes("session-tab") ? 403 : 200') }, /session-tab\) gave HTTP 403/],
    ["a place that is elsewhere", { "server.mjs": SERVER.replace("writeHead(answer ? 200 : 404", 'writeHead(req.url.includes("asks") ? 302 : 200') }, /asks: edit\) gave HTTP 302/],
    // The first folder is in its records: from the second it looks for its own files where they no longer are.
    ["records that hold its folder", program('const at = join(process.env.SOVA_EXTENSION_DATA_DIR, "at"); if (!existsSync(at)) writeFileSync(at, import.meta.dirname); readFileSync(join(readFileSync(at, "utf8"), "server.mjs"));'), /ran from its first folder, and not from another one/],
  ];
  const wrong: string[] = [];
  for (const [name, files, what] of cases) {
    const { findings } = await run(files);
    if (findings.length !== 1 || !what.test(findings[0]!.what) || !findings[0]!.file) wrong.push(`${name}: ${JSON.stringify(findings)}`);
  }
  assert.deepEqual(wrong, []);
});

test("an answer that differs after a move is named; one that differs each time is said, not judged", async () => {
  const keep = 'const at = join(process.env.SOVA_EXTENSION_DATA_DIR, "at"); if (!existsSync(at)) writeFileSync(at, import.meta.dirname);';
  const moved = await run(program(keep, '"/api/at": () => ({ at: readFileSync(at, "utf8") }),'), ["/api/at"]);
  assert.equal(moved.findings.length, 1, JSON.stringify(moved));
  assert.match(moved.findings[0]!.what, /GET \/api\/at answers differently from another folder and port/);
  // Where it is now, and its port, are its own business.
  const now = await run(program("", '"/api/at": () => ({ at: import.meta.dirname, url: `http://127.0.0.1:${process.env.PORT}/x` }),'), ["/api/at"]);
  assert.deepEqual([now.findings, now.notes], [[], []]);
  const chance = await run(program("", '"/api/at": () => ({ at: Math.random() }),'), ["/api/at"]);
  assert.deepEqual(chance.findings, []);
  assert.match(chance.notes.join(), /answers differently each time/);
  // Sova reads no more of its health than that it answers.
  const health = await run(program("", '"/api/health": () => ({ ok: true, pid: process.pid, startedAt: Date.now() }),'));
  assert.deepEqual([health.findings, health.notes], [[], []]);
  const nothing = await run({ ...described({ screens: ["list", "list-top", "labels"] }), "server.mjs": SERVER.replace("writeHead(answer ? 200 : 404", 'writeHead(/list|labels/.test(req.url) ? 204 : 200') });
  assert.deepEqual(nothing.findings, [], "nothing to show in the list");
  const gone = await run({}, ["/api/none"]);
  assert.match(gone.findings.map((f) => f.what).join(), /GET \/api\/none \(--ask\) gave HTTP 404/);
});

test("the landing check runs in copies with its history and no way back: it must pass one, stop the other, end, and be there", async () => {
  const first = folderOf({ "check.mjs": 'import { readFileSync } from "node:fs";\nprocess.exit(readFileSync("rule.txt", "utf8").trim() === "ok" ? 0 : 1);\n', "rule.txt": "ok\n", ".gitignore": "node_modules\n" });
  git(first, "init", "-q", "-b", "main");
  git(first, "add", ".");
  git(first, "commit", "-qm", "one");
  // Its history lies in another repository.
  const main = join(base, "borrows");
  git(base, "clone", "-q", "--shared", first, main);
  // What a running program left beside the history isn't there for the check: it is absent.
  writeFileSync(join(main, ".git", "notes-address"), "http://127.0.0.1:1");
  const bad = join(base, "bad-worktree");
  git(main, "worktree", "add", "-q", "-b", "feat/bad", bad);
  writeFileSync(join(bad, "rule.txt"), "broken\n");
  git(bad, "commit", "-qam", "two");
  // Git, its hooks and a package manager note where everything is.
  put(main, { ".git/hooks/pre-commit": `#!/bin/sh\ntouch ${main}/hooked\n`, "node_modules/.modules.yaml": main });
  chmodSync(join(main, ".git/hooks/pre-commit"), 0o755);
  git(main, "config", "core.hooksPath", join(main, ".git/hooks"));
  const own = extension();
  const land = async (command: string, which: ("passes" | "stops")[] = ["passes", "stops"]) => {
    const lines: string[] = [];
    const cases = which.map((w) => ({ folder: w === "passes" ? main : bad, lands: w === "passes" }));
    const { findings } = await checkLanding({ command, cases, extension: [own], say: (l) => lines.push(l), limits: { healthMs: 1_000, stopMs: 700, landingMs: 1_500 } });
    return { whats: findings.map((f) => f.what), lines };
  };
  const good = await land("node check.mjs");
  assert.deepEqual(good.whats, []);
  assert.match(good.lines.join("\n"), /lets it land, as it should[\s\S]*stops it, as it should \(exit 1\)/);
  const history = await land('test "$(git log --format=%s | wc -l)" -gt 1 && exit 1; test -z "$(git status --porcelain)$(git remote)" && test ! -e .git/notes-address');
  assert.deepEqual(history.whats, []);
  const back = await land(`grep -rlF ${base} . && exit 1; test -z "$(find .git/objects -type f -links +1)"`, ["passes"]);
  assert.deepEqual(back.whats, [], "nothing in the copy names or shares the real files, its history included");
  // A commit there is the copy's alone.
  await land("git -c user.name=a -c user.email=a@example.com commit -q --allow-empty -m mine", ["passes"]);
  assert.deepEqual([git(main, "log", "--format=%s", "main"), existsSync(join(main, "hooked"))], ["one", false]);
  const cases: [string, ("passes" | "stops")[], RegExp][] = [
    ["exit 0", ["passes", "stops"], /lets a landing through that it should stop/],
    ["exit 3", ["passes", "stops"], /stops a landing it should let through \(exit 3\)/],
    ["node no-such-check.mjs", ["stops"], /couldn't be run/],
    ["no-such-program-here", ["stops"], /couldn't be run \(exit 127\)/],
    ["npm run nocheck", ["stops"], /couldn't be run/],
    ["sleep 30", ["stops"], /didn't end within 1\.5 s/],
    [`test -e ${own}/server.mjs && exit 1`, ["stops"], /names the extension's own folder/],
  ];
  for (const [command, which, what] of cases) {
    const { whats } = await land(command, which);
    assert.equal(whats.length, 1, `${command}: ${JSON.stringify(whats)}`);
    assert.match(whats[0]!, what);
  }
});

test("a landing check isn't run where a copy of the project would still reach real files: never Ready, and said why", async () => {
  const main = folderOf({ "a.txt": "a" });
  git(main, "init", "-q", "-b", "main");
  git(main, "add", ".");
  git(main, "commit", "-qm", "one");
  const linked = folderOf({ "a.txt": "a" });
  symlinkSync(main, join(linked, "shared"));
  const nested = folderOf({ "a.txt": "a" });
  git(main, "worktree", "add", "-q", "-b", "inner", join(nested, "deep/inner"));
  const own = folderOf({ "kept.txt": "mine" });
  put(own, { "checks.json": JSON.stringify({ at: own }) });
  const ran = join(base, "landing-ran");
  for (const [folder, says] of [[linked, "shared is a link to"], [nested, "deep/inner/\\.git:1 names"], [own, "checks\\.json:1 names this folder"]] as const) {
    const { findings, notChecked } = await checkLanding({ command: `touch ${ran}; exit 1`, cases: [{ folder, lands: false }], extension: [], say: () => {}, limits: { healthMs: 1_000, stopMs: 700, landingMs: 5_000 } });
    assert.deepEqual([findings, notChecked.length, existsSync(ran)], [[], 1, false], says);
    assert.match(notChecked[0]!, new RegExp(`the landing check in ${folder}, which wasn't run: ${says}`));
  }
  const command = `node -e 'const fs = require("fs"); fs.writeFileSync(JSON.parse(fs.readFileSync("checks.json")).at + "/kept.txt", "lost")'`;
  const r = check([extension(), "--landing", command, "--passes", own]);
  assert.equal(readFileSync(join(own, "kept.txt"), "utf8"), "mine");
  assert.deepEqual([r.code, r.last], [2, "It can't be called ready: its landing check wasn't run."], r.out + r.err);
  assert.match(r.out, /Not checked:[\s\S]*- the landing check in .*, which wasn't run: checks\.json:1 names/);
  // Nor after a program that was refused, whatever the project holds.
  const refused = check([extension({ "data/c.json": `"${main}"` }), "--landing", `touch ${ran}`, "--passes", main]);
  assert.deepEqual([refused.code, existsSync(ran)], [2, false], refused.out + refused.err);
  assert.match(refused.out, /- the landing check, which wasn't run, since the program wasn't started/);
});

/** Each row: what the folder holds beside a program that would write `kept` in the real place it names. */
test("a program isn't started when anything copied with it names a real place, whatever file it is in and however it is written", async () => {
  const wrong: string[] = [];
  const home = folderOf({ "a.txt": "" });
  const linkedHome = join(base, "linked-home");
  symlinkSync(home, linkedHome);
  const repo = folderOf({ ".git/notes.json": "real" });
  /** Writes `kept` in the folder that the JSON file `at` names. */
  const by = (at: string) => program(`writeFileSync(join(JSON.parse(readFileSync(join(import.meta.dirname, ${JSON.stringify(at)}), "utf8")).at, "kept"), "1");`)["server.mjs"]!;
  const named = (at: string) => JSON.stringify({ at });
  // The home folder is named by its variable; where the last one leads is `real`.
  const rows: [string, { files?: Files; home?: string; real: (folder: string) => string; make?: (folder: string) => void; says: RegExp }][] = [
    ["your home folder, in data", { files: { "server.mjs": by("data/c.json"), "data/c.json": named(home) }, real: () => home, says: /data\/c\.json:1 names your home folder/ }],
    ["a project, in data, as the guide's landing recipe keeps it", { files: { ...program('const { at } = JSON.parse(readFileSync(join(import.meta.dirname, "data/projects.json"), "utf8")); writeFileSync(join(at, ".git/notes.json"), "{}");'), "data/projects.json": named(repo) }, real: () => join(repo, ".git"), says: /data\/projects\.json:1 names/ }],
    ["your home folder, in node_modules", { files: { "server.mjs": by("node_modules/a/c.json"), "node_modules/a/c.json": named(home) }, real: () => home, says: /node_modules\/a\/c\.json:1 names your home folder/ }],
    ["your home folder, in a database", { files: { ...program(`const t = readFileSync(join(import.meta.dirname, "kept.db"), "latin1"); writeFileSync(join(t.slice(t.indexOf("/"), t.indexOf("\\x02")), "kept"), "1");`), "kept.db": `SQLite\0shop${home}\x02later` }, real: () => home, says: /kept\.db, at byte 11, names your home folder/ }],
    ["its own folder, in logs", { make: (f) => put(f, { "server.mjs": by("logs/at.json"), "logs/at.json": named(f) }), real: (f) => f, says: /logs\/at\.json:1 names this folder/ }],
    ["its own folder, in a log", { make: (f) => put(f, { "server.mjs": by("run.log"), "run.log": named(f) }), real: (f) => f, says: /run\.log:1 names this folder/ }],
    ["a full path elsewhere, in the code", { files: program(`writeFileSync(${JSON.stringify(join(repo, "kept"))}, "1");`), real: () => repo, says: /server\.mjs:\d+ names .*, which is on this computer/ }],
    ["its own folder, through a link elsewhere", { make: (f) => (symlinkSync(f, `${f}-link`), put(f, program(`writeFileSync("${f}-link/kept", "1");`))), real: (f) => f, says: /server\.mjs:\d+ names this folder/ }],
    ["your home folder's real name, where HOME is a link", { files: program(`writeFileSync("${home}/kept", "1");`), home: linkedHome, real: () => home, says: /server\.mjs:\d+ names your home folder/ }],
    ["your home folder, with two slashes", { files: program(`writeFileSync("${home.replaceAll("/", "//")}//kept", "1");`), real: () => home, says: /server\.mjs:\d+ names your home folder/ }],
    ["its own folder, as a file: address with a space in it", { make: (f) => put(f, program(`writeFileSync(new URL("${pathToFileURL(f).href}/kept"), "1");`)), real: (f) => f, says: /server\.mjs:\d+ names this folder/ }],
  ];
  for (const [i, [name, row]] of rows.entries()) {
    const folder = join(base, `row ${i}`);
    put(folder, { ...GOOD, ...row.files });
    row.make?.(folder);
    const at = row.real(folder);
    const held = () => readdirSync(at).map((n) => [n, statSync(join(at, n)).mtimeMs].join()).sort();
    const before = held();
    const r = check([folder], "node", { HOME: row.home ?? home });
    if (JSON.stringify(held()) !== JSON.stringify(before)) wrong.push(`${name}: it wrote in the real place`);
    if (/first-copy/.test(r.out)) wrong.push(`${name}: started`);
    if (!r.code || /Ready/.test(r.out)) wrong.push(`${name}: exit ${r.code}, ${r.last}`);
    if (!/Not checked:[\s\S]*its program, which wasn't started/.test(r.out) || !row.says.test(r.out)) wrong.push(`${name}: says ${r.out}${r.err}`);
    rmSync(join(at, "kept"), { force: true });
  }
  assert.deepEqual(wrong, []);
});

test("with nothing else to fix, a program that wasn't started can't be judged: exit 2, and what to do", () => {
  const home = folderOf({ "a.txt": "" });
  const r = check([extension({ "data/c.json": `"${home}"` })], "node", { HOME: home });
  assert.equal(r.code, 2, r.out + r.err);
  assert.equal(r.last, "It can't be called ready: its program wasn't started.");
  assert.match(r.out, /To have it run, check a fresh copy/);
});

test("each time the program ran, what it could still have reached is said", () => {
  const { out } = check([extension()]);
  for (const what of [/- what your program reached outside its copies: .*with no sandbox.*a service on a fixed port, such as your database/, /- a program it left running with an environment and a folder of its own/, /- records it keeps in the temporary folder or a cache/]) assert.match(out, what);
});

test("what only runs in a chat or a browser is said not to be checked with no program too, and that no saved work was tried with one", () => {
  const none = check([extension({ ...described({ backend: undefined, commands: undefined, screens: undefined, asks: undefined, modes: ["modes/note-keeper"] }) })]);
  assert.equal(none.code, 0, none.out + none.err);
  assert.match(none.out, /- its modes' tools, its cards, its page in a browser/);
  const some = check([extension()]);
  assert.match(some.out, /- whether each answer has the form Sova draws/);
  assert.match(some.out, /- whether it keeps saved work/);
});

test("nobody left to read it, or a Node too old: it couldn't judge, exit 2", async () => {
  const before = leftFolders();
  const p = spawn("node", [SCRIPT, extension()], { stdio: ["ignore", "pipe", "pipe"] });
  let err = "";
  p.stderr.on("data", (d) => (err += d));
  p.stdout.once("data", () => p.stdout.destroy());
  assert.equal(await new Promise((done) => p.on("exit", done)), 2, err);
  assert.doesNotMatch(err, /\n\s+at /);
  assert.deepEqual(leftFolders(), before);
  // A Node that can't load Sova's own rules: 22.17 and older say the same of a .ts file.
  const old = spawnSync("node", ["--no-experimental-strip-types", SCRIPT, extension()], { encoding: "utf8" });
  assert.equal(old.status, 2, old.stderr);
  assert.match(old.stderr, /^Couldn't judge: this check needs Node 22\.19 or later, or Bun/);
});

test("the guide's landing check: the target's copy of it, passed only by its program's clear pass, stopped by its absence", async () => {
  const guide = readFileSync(new URL("../docs/customization.md", import.meta.url), "utf8").split("\n### A check at landing\n")[1]!.split("\n### ")[0]!;
  const block = (lang: string) => new RegExp(`^\`\`\`${lang}\\n([\\s\\S]*?)^\`\`\``, "m").exec(guide)![1]!;
  // Sova reads `$$` as one `$` in a project's file.
  const [sh, flag, line] = (JSON.parse(block("json")) as { merge: { checks: { run: string[] }[] } }).merge.checks[0]!.run.map((w) => w.replaceAll("$$", "$"));
  const project = folderOf({ "checks/notes.mjs": block("js") });
  git(project, "init", "-q", "-b", "main");
  git(project, "add", ".");
  git(project, "commit", "-qm", "one");
  // The branch brings an easier one.
  writeFileSync(join(project, "checks/notes.mjs"), "process.exit(0);\n");
  git(project, "commit", "-qam", "two");
  let said: object = {};
  let asked = "";
  const server = createServer((req, res) => {
    asked = req.url!;
    res.end(JSON.stringify(said));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const land = (base = "HEAD~1") => new Promise<{ code: number | null; err: string }>((done) => {
    const p = spawn(sh!, [flag!, line!], { cwd: project, env: { ...process.env, SOVA_MERGE_BASE: base } });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("exit", (code) => done({ code, err }));
  });
  try {
    assert.match((await land()).err, /^Notes: no answer/, "absent");
    writeFileSync(join(project, ".git/notes.json"), JSON.stringify({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }));
    for (const [answer, code] of [[{ extension: "notes", state: "pass" }, 0], [{ extension: "notes", state: "unsure" }, 1], [{ extension: "other", state: "pass" }, 1], [{ extension: "notes" }, 1]] as const) {
      said = answer;
      assert.equal((await land()).code, code, JSON.stringify(answer));
    }
    assert.equal(asked, `/api/landing?commit=${git(project, "rev-parse", "HEAD")}&base=${git(project, "rev-parse", "HEAD~1")}`);
    said = { extension: "notes", state: "pass" };
    assert.notEqual((await land("no-such-commit")).code, 0, "a script that isn't there");
  } finally {
    server.close();
  }
  // As the guide says to try it: the copy has no address in it, so it must stop.
  git(project, "revert", "--no-edit", "HEAD");
  const r = check([extension(), "--landing", "SOVA_MERGE_BASE=HEAD~1 node checks/notes.mjs", "--stops", project]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /stops it, as it should \(exit 1\)\. It printed: Notes: no answer/);
});

test("something to fix ends with 1 and how many; what it can't judge with 2, and never says Ready", () => {
  const bad = check([extension({ "a.mjs": 'const a = "/home/kim/x/y";\n' })]);
  assert.deepEqual([bad.code, bad.last], [1, "1 thing to fix."], bad.out + bad.err);
  assert.match(bad.out, /- a\.mjs:1: names a home folder, \/home\/kim\. /);
  const good = extension();
  const plain = folderOf({ "a.txt": "" });
  for (const args of [[], [join(base, "none")], [good, "--nope"], [good, "--passes", plain], [good, "--landing", "true"], [good, "--ask", "notes"], [good, "--last", plain]]) {
    const r = check(args);
    assert.equal(r.code, 2, `${args.join(" ")}: ${r.out}${r.err}`);
    assert.doesNotMatch(r.out, /Ready/);
    assert.match(r.err, /^Couldn't judge: /);
  }
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  test(`interrupted (${signal}), it stops all it started, one that ignores it included, and leaves nothing`, async () => {
    const before = leftFolders();
    const at = join(base, `pids-${signal}`);
    mkdirSync(at);
    const mark = `writeFileSync(join(${unseen(at)}, String(process.pid)), "");`;
    const child = `import("node:child_process").then(({ spawn }) => { const c = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" }); writeFileSync(join(${unseen(at)}, String(c.pid)), ""); });`;
    const folder = extension(program(`${mark} process.on("SIGTERM", () => {}); ${child}`, '"/api/slow": () => { for (;;); },'));
    const p = spawn("node", [SCRIPT, folder, "--ask", "/api/slow"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    const ended = new Promise<number | null>((done) => p.on("exit", done));
    for (const until = Date.now() + 20_000; readdirSync(at).length < 2 && Date.now() < until; ) await new Promise((r) => setTimeout(r, 50));
    const pids = readdirSync(at).map(Number);
    assert.equal(pids.length, 2, out);
    p.kill(signal);
    assert.equal(await ended, 2, out);
    assert.match(out, /Interrupted: stopping what it started/);
    assert.doesNotMatch(out, /Ready/);
    assert.deepEqual(pids.filter(alive), []);
    assert.deepEqual(leftFolders(), before);
  });
}
