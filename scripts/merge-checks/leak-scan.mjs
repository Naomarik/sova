#!/usr/bin/env node
// Merge check and the check before a push: scans the commits about to be published (diff lines they
// add, their messages, the names of files they add) for secrets and for the private names listed in
// `privateNames` of a JSON file: --names <file>, else SOVA_LEAK_NAMES (the merge queue sets the project's own,
// <state>/merge-queue/<project>/names.json; Sova's stays <state root>/merge-round.json), else
// `<state root>/merge-round.json`. As a merge check (SOVA_VERB=merge), a missing file scans for
// secrets alone and notes that the push is held; otherwise it fails closed (exit 2). An empty list is an answer (no
// private names): secrets only, nothing held.
// SOVA_LEAK_SCAN (set by the merge queue for each check: the project's "Scan for private names and secrets" setting on
// this computer): "off" skips the scan (exit 0, reported skipped); "secrets-only" scans for secrets alone, no names
// file read and nothing held; absent or "names-and-secrets" is the scan above.
// Node builtins only.
//
//   node scripts/merge-checks/leak-scan.mjs [--range <a>..<b>] [--repo <dir>] [--names <file>]
//
// The range defaults to origin/<target>..HEAD (SOVA_MERGE_TARGET, else master); with no such origin
// ref nothing would be published, so the scan is skipped (exit 0). SOVA_OUT gets the report.
//
// Exit 0: clean. Exit 1: hits, one line each: commit, file and line, and which private name (the
// list's line number) or which secret pattern. The matched text is never printed: a transcript can
// be shared. Exit 2: can't check (no settings file, no private names, or git failed), so push
// nothing: it fails closed.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const target = process.env.SOVA_MERGE_TARGET || "master";
const repo = opt("--repo", process.cwd());
let range = opt("--range", null);
const out = process.env.SOVA_OUT;
const report = (rep) => {
  if (!out) return;
  try { writeFileSync(out, `${JSON.stringify(rep)}\n`); } catch { /* best effort */ }
};
const level = process.env.SOVA_LEAK_SCAN || "names-and-secrets";
if (level === "off") {
  console.log("skipped: the private names and secrets scan is turned off for this project on this computer.");
  report({ passed: 0, failed: 0, skipped: "the private names and secrets scan is turned off for this project" });
  process.exit(0);
}
const secretsOnly = level === "secrets-only";
if (!range) {
  try {
    execFileSync("git", ["rev-parse", "--verify", "-q", `refs/remotes/origin/${target}^{commit}`], { cwd: repo, stdio: "ignore" });
  } catch {
    console.log(`skipped: no origin/${target} here, so nothing would be published.`);
    report({ passed: 0, failed: 0, skipped: `no origin/${target}: nothing would be published` });
    process.exit(0);
  }
  range = `origin/${target}..HEAD`;
}

function agentDir() {
  const env = process.env.PI_CODING_AGENT_DIR;
  if (!env) return join(homedir(), ".pi", "agent");
  return env === "~" ? homedir() : env.startsWith("~/") ? join(homedir(), env.slice(2)) : env;
}
const settingsFile = opt("--names", null) || process.env.SOVA_LEAK_NAMES || join(agentDir(), "sova", "merge-round.json");

function stop(why) {
  console.error(`leak-scan: ${why} Push nothing and ask the user.`);
  report({ passed: 0, failed: 1, failures: [{ name: "leak scan couldn't run", message: why }] });
  process.exit(2);
}

// As a merge check (SOVA_VERB=merge) a project whose private names aren't set up yet is scanned for secrets alone and
// says so: the queue holds its push until they are. Run by hand, or before a push, it fails closed.
const asCheck = process.env.SOVA_VERB === "merge";
const notes = [];
let raw = "";
let names = [];
if (secretsOnly) notes.push("private names aren't matched for this project: scanned for secrets only");
else try {
  raw = readFileSync(settingsFile, "utf8");
} catch {
  if (!asCheck) stop(`${settingsFile} is missing, so the private names can't be checked.`);
  notes.push("private names not set up yet: scanned for secrets only, and the push is held");
}
if (raw) {
  let settings;
  try {
    settings = JSON.parse(raw);
  } catch {
    stop(`${settingsFile} isn't valid JSON.`);
  }
  // An empty list is an answer (the project has no private names): secrets only, nothing held.
  if (!Array.isArray(settings?.privateNames)) stop(`${settingsFile} has no privateNames list.`);
  names = settings.privateNames.filter((x) => typeof x === "string" && x.trim());
}
for (const n of notes) console.log(`leak-scan: ${n}.`);
// Each name's line in the settings file, so a hit can point at it without repeating it.
const rawLines = raw.split("\n");
const listLine = (term) => {
  const i = rawLines.findIndex((l) => l.includes(JSON.stringify(term)));
  return i >= 0 ? i + 1 : null;
};
const terms = names.map((t) => ({ lower: t.trim().toLowerCase(), line: listLine(t) }));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A path as printed: every private name in it masked, so a file named after one never repeats it. */
const shown = (path) => terms.reduce((p, t, i) => p.replace(new RegExp(escape(t.lower), "gi"), `[private name #${i + 1}]`), path);

const SECRETS = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["AWS access key", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["API key", /\bsk-[A-Za-z0-9]{32,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["assigned secret", /\b(?:api[_-]?key|secret|token|password)\b\s*[:=]\s*["'][^"'\s]{16,}["']/i],
];

let log;
try {
  log = execFileSync("git", ["log", "-p", "--no-color", "--no-ext-diff", "--format=@@commit %H%n%B%n@@end-message", range], {
    cwd: repo,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
} catch (err) {
  stop(`git log ${range} failed in ${repo} (${String(err.stderr ?? err.message).trim().split("\n")[0]}).`);
}

const hits = [];
let commit = "";
let commits = 0;
let inMessage = false;
let messageLine = 0;
let file = null;
let newLine = 0;
function check(text, where) {
  const lower = text.toLowerCase();
  for (const [i, t] of terms.entries()) if (lower.includes(t.lower)) hits.push(`${where} · private name #${i + 1}${t.line ? ` (names file line ${t.line})` : ""}`);
  for (const [label, re] of SECRETS) if (re.test(text)) hits.push(`${where} · looks like a ${label}`);
}
for (const line of log.split("\n")) {
  if (line.startsWith("@@commit ")) {
    commit = line.slice(9, 16);
    commits++;
    inMessage = true;
    messageLine = 0;
    file = null;
    continue;
  }
  if (inMessage) {
    if (line === "@@end-message") inMessage = false;
    else check(line, `commit ${commit} · message line ${++messageLine}`);
    continue;
  }
  if (line.startsWith("diff --git ")) {
    file = null;
    continue;
  }
  if (line.startsWith("+++ ")) {
    file = line === "+++ /dev/null" ? null : line.slice(6);
    if (file) check(file, `commit ${commit} · ${shown(file)} · its name`);
    continue;
  }
  const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
  if (hunk) {
    newLine = Number(hunk[1]);
    continue;
  }
  if (!file) continue;
  if (line.startsWith("+")) {
    check(line.slice(1), `commit ${commit} · ${shown(file)}:${newLine}`);
    newLine++;
  } else if (line.startsWith(" ")) newLine++;
}

// A file's name is checked once per commit that adds or changes it; keep each hit once.
const unique = [...new Set(hits)];
if (unique.length) {
  console.log(`leak-scan: ${unique.length} hit${unique.length === 1 ? "" : "s"} in ${range}. Push nothing; fix these first.`);
  for (const h of unique) console.log(`- ${h}`);
  report({ passed: 0, failed: unique.length, failures: unique.slice(0, 50).map((h) => ({ name: h })), notes });
  process.exit(1);
}
report({ passed: commits, failed: 0, failures: [], notes });
console.log(`leak-scan: no private names or secrets in ${range} (${commits} commit${commits === 1 ? "" : "s"}).`);
