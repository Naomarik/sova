#!/usr/bin/env node
// sova-spec-draft: isolated proposal drafts of a project's .sova/spec, and guarded promotion. Node stdlib only.
//   new NAME [--purpose TEXT] [--write]                  literal copy of manifest + whole claims tree (in the main checkout on
//                                                        the default branch, drafts are kept out of git there: keepDraftsLocal)
//   status NAME | diff NAME [--against base|current]      never write
//   check NAME [--base REV]                              the sibling core's `check` over the draft graph, plus drift checks
//   evidence NAME --id §x... --by WHO --verification TEXT (--commit REV | --snapshot | --doc-only)
//            [--path P]... [--log FILE] [--write]        record implementation + verification evidence
//   decision NAME --id §x (--decision JSON | --from-align JSON) [--write]
//   first-wording NAME [--write]                         save the promises as first written, once (first-wording/ in the draft)
//   reworded NAME                                        never writes: each promise against its first wording, and the
//                                                        user's real reply behind each line of the agreed list (agreed.md)
//   agree NAME --id §x... --by WHO --verification TEXT [--at ISO] [--write]
//                                                        stamp agreed {by, at}; with no code, doc-only evidence + a clean promote
//   promote NAME (--id §x... | --all) [--meta KEY]... [--file PATH]... [--plan SHA] [--write]
//   land --commit REV --by WHO --verification TEXT [--draft NAME]... [--write]
//                                                        every draft (or only the named ones) made official at REV, all or nothing
//   recover [--write]                                    roll back an interrupted promotion
//   drafts [--days N] [--worktrees]                      never writes: each draft's age, state and suggested action
//   prune --approved FILE [--write]                      delete only the drafts FILE names (the user's approved list)
//   prune --official [--from DIR] [--write]              delete only drafts the tool confirms are already official
//   merge-manifest [--base F --ours F --theirs F] [--write]  record-level 3-way merge of manifest.json (a Git conflict)
//   merge-claims --base F --ours F --theirs F [--path P] [--write]  per-declaration 3-way merge of a claim file (a Git merge driver)
//   migrate [--reverse] [--drafts | --draft NAME] [--write]  convert the records between one list in manifest.json (format 1)
//            and one list beside each claim file (format 2); previews unless --write, and checks it reads back the same
// All take --root DIR (required) and [--json]. Writes happen only with --write, only under
// .sova/spec/drafts/ (`prune --write` deletes there, only drafts its list names or it confirms official; `prune --official --from DIR` deletes in DIR), except `promote --write`/`recover --write`
// (and `agree --write`, through promote), which also write .sova/spec/manifest.json
// and files in the claims tree, and the merge drivers, which write only the --ours file Git hands them. It runs
// only the sibling core (`sova-spec.mjs`) and, in a Git project, read-only `git` plumbing (rev-parse, cat-file,
// merge-base, and merge-file to stdout for a claim file the driver can't merge per declaration), always without a shell. It never runs a
// project script and never implements anything.
// Exit: 0 done / nothing outstanding; 1 refused or outstanding (conflict, evidence missing or stale,
//       selection incomplete, lock held, pending transaction, race); 2 cannot (usage, corrupt draft,
//       symlink, core contract, Git unusable).
// Limits, stated honestly: the machine checks bytes, revisions and graph structure, never that code
// implements prose; evidence text is the recorder's claim. Prose is merged per declaration (H1 lede or H2
// span): one changed on both sides, differently, is a conflict, never merged as text. The lock and the before-hash checks keep COOPERATING
// writers apart; a writer racing between a check and a rename, or a parent directory swapped for a
// symlink, is not fully prevented with portable fs calls.
import { chmod, open, lstat, mkdir, writeFile, rename, link, unlink, rm, readdir, rmdir, mkdtemp } from "node:fs/promises";
import { constants } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve, join, dirname, posix, relative, isAbsolute, basename } from "node:path";
import { realpathSync, existsSync, mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync, openSync, readSync, closeSync } from "node:fs";
import { tmpdir, hostname, homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { createInspection, declarationSpans } from "./sova-spec.mjs";
import { AGREED_FILE, FIRST_WORDING_DIR, changedPromises, readAgreed, rewordedPromises, takenWords } from "./agreed.mjs";
import { uncommittedEntries } from "./porcelain.mjs";
import { repliesOf, repliesOfSections } from "./replies.mjs";
import { blocksOf, claimTexts, claimUnits, draftOfficial, landedOpenOf, promotionClaims, receiptClaims } from "./official.mjs";
import { assemble, serialize, isRecordFile, gitBlobs, landsOn, readSpecGit, readSpecFs, fixFor, mixedFix, layoutOf, withNewRecords as placeNewRecords, CLAIMS_POINTER, canonBehavior, openIdsOf, recordsIn, withOpenIds, mergeOpenIds, dirKindsOf, onlyKeptBeside, REPORTS_DIR, ROOT_FILE } from "./layout.mjs";
import { decisionTextProblem, decisionsProblem } from "./fields.mjs";
import { checkFileOf, groupChecks, mergeCheckFile, readCheckData, withRecordTests, nameTestsInCheckFile, testNameOf, readCheckFile, writeCheckFile,
  resultProblems, recordResultsInCheckFile, observationsOf } from "./checks.mjs";

const CORE = join(dirname(fileURLToPath(import.meta.url)), "sova-spec.mjs");
const FORMAT = "sova-spec-draft/1";
const SPEC = ".sova/spec", DRAFTS = `${SPEC}/drafts`, LOCK = `${DRAFTS}/.lock`, TXN = `${DRAFTS}/.txn`, LAND = `${DRAFTS}/.land`;
const MAX_FILE_BYTES = 2 * 1024 * 1024, MAX_TOTAL_BYTES = 64 * 1024 * 1024, MAX_CORE_STDOUT = 64 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ID_RE = /^§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*$/;
const HEX = /^[0-9a-f]{64}$/;
// Kinds that carry no implementation: their prose may be promoted on --doc-only evidence.
const DOC_ONLY_KINDS = new Set(["note", "section"]);
// Kinds whose record may say who decided it, when and where, before it is built (`agreed: {by, at, source?}`); with no `code`
// such a record may land on --doc-only evidence too. Built = `code` plus one of BUILT_LABELS as its `evidence`.
const AGREED_KINDS = new Set(["behavior", "surface"]), BUILT_LABELS = new Set(["reviewed", "verified"]);
// Record fields that only route reading (§ edges, the frame flag, what an area does not own): a change to them alone may land on --doc-only.
const FIELD_KEYS = ["about", "core", "embeds", "notOwned"];
const AGREED_AT = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
// A project with no spec starts in format 2: settings here, each area's records beside its claim file.
const STARTER = JSON.stringify({ formatVersion: 2, claims: CLAIMS_POINTER }, null, 2) + "\n";
const SECRET_DIRS = new Set([".git", ".hg", ".svn", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker"]);
// Credential data by name (secrets.json, .env, id_rsa…), not source or docs named after secrets (secrets.ts, secrets.md).
const SECRET_NAME = /^(?:\.env(?:\..*)?|\.envrc|auth\.json|credentials(?:\.json)?|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|secrets?(?:(?:[.-][a-z0-9_-]+)*\.(?:json|ya?ml|toml|ini|conf|cfg|env|txt|properties|xml|enc|age|asc))?)$/i;
const SECRET_EXT = /\.(?:pem|key|p12|pfx|jks|keystore|kdbx|gpg)$/i;
const NOTICE = "A draft is a proposal: nothing in it is current until promoted. Evidence is bytes, revisions and the " +
  "recorder's claim; no tool here verifies that code implements prose. Prose conflicts are refused, never merged.";

class Fail extends Error { constructor(exit, code, message, out) { super(message); this.exit = exit; this.code = code; this.out = out; } }
const sha = (b) => createHash("sha256").update(b).digest("hex");
const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : obj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
const canon = (v) => (v === undefined ? null : JSON.stringify(sortKeys(v)));
const uniqSorted = (a) => [...new Set(a)].sort();

// ---------------------------------------------------------------- args
const FLAGS = { new: ["purpose", "write", "all"], status: [], diff: ["against"], check: ["base", "all"],
  evidence: ["id", "by", "verification", "commit", "snapshot", "doc-only", "note", "path", "log", "test", "write"],
  land: ["commit", "by", "verification", "draft", "share-results", "prior", "write"], refresh: ["write"],
  decision: ["id", "decision", "from-align", "write"], "first-wording": ["write"], reworded: [],
  agree: ["id", "by", "verification", "at", "source", "write"],
  promote: ["id", "all", "meta", "file", "plan", "write", "own-base", "days"], recover: ["write"],
  drafts: ["days", "worktrees"], prune: ["approved", "official", "from", "write"], "merge-manifest": ["base", "ours", "theirs", "write"],
  "merge-claims": ["base", "ours", "theirs", "path", "write"], migrate: ["reverse", "drafts", "draft", "write"] };
const BOOL = new Set(["json", "write", "snapshot", "doc-only", "note", "all", "worktrees", "official", "reverse", "drafts"]), MULTI = new Set(["id", "test", "path", "meta", "file", "own-base"]);
function parseArgs(argv) {
  const o = { pos: [], id: [], test: [], path: [], meta: [], file: [], "own-base": [], draftList: [], seen: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { o.pos.push(a); continue; }
    const k = a.slice(2);
    if (BOOL.has(k)) { o[k] = true; o.seen.add(k); continue; }
    if (["decision", "from-align", "share-results", "prior"].includes(k) && o.seen.has(k)) throw new Fail(2, "usage", `pass ${a} only once`);
    if (!["root", "decision", "from-align", "share-results", "prior", "purpose", "against", "by", "verification", "at", "source", "commit", "log", "plan", "base", "ours", "theirs", "days", "approved", "from", "draft", ...MULTI].includes(k)) throw new Fail(2, "usage", `unknown flag ${a}`);
    if (i + 1 >= argv.length) throw new Fail(2, "usage", `${a} needs a value`);
    if (MULTI.has(k)) o[k].push(argv[++i]); else o[k] = argv[++i];
    if (k === "draft") o.draftList.push(o.draft);
    o.seen.add(k);
  }
  const [cmd, name, ...rest] = o.pos;
  o.cmd = cmd;
  if (!FLAGS[cmd]) throw new Fail(2, "usage", cmd ? `unknown command ${cmd}` : "missing command");
  if (o.root === undefined) throw new Fail(2, "usage", "--root PROJECT is required");
  for (const k of o.seen) if (k !== "root" && k !== "json" && !FLAGS[cmd].includes(k)) throw new Fail(2, "usage", `--${k} does not apply to ${cmd}`);
  if (o.days !== undefined && !/^[1-9][0-9]{0,3}$/.test(o.days)) throw new Fail(2, "usage", "--days takes a whole number of days, 1-9999");
  if (cmd === "drafts" || cmd === "prune") {
    if (name !== undefined) throw new Fail(2, "usage", `${cmd} takes no arguments`);
    if (cmd === "prune" && o.official && o.approved !== undefined) throw new Fail(2, "usage", "prune takes --approved FILE or --official, not both");
    if (cmd === "prune" && !o.official && (typeof o.approved !== "string" || !o.approved)) throw new Fail(2, "usage", "prune needs --approved FILE (the drafts the user approved for deletion, one per line) or --official (only drafts the tool confirms are already official)");
    if (cmd === "prune" && o.from !== undefined && (!o.official || !o.from)) throw new Fail(2, "usage", "--from DIR goes with --official: a folder of draft copies kept outside the project");
    return o;
  }
  if (cmd === "recover" || cmd === "merge-manifest") {
    if (name !== undefined) throw new Fail(2, "usage", `${cmd} takes no arguments`);
    const sides = ["base", "ours", "theirs"].filter((k) => o[k] !== undefined).length;
    if (sides !== 0 && sides !== 3) throw new Fail(2, "usage", "merge-manifest takes all of --base, --ours and --theirs (a merge driver's %O %A %B), or none (the index stages)");
    return o;
  }
  if (cmd === "migrate") {
    if (name !== undefined) throw new Fail(2, "usage", "migrate takes no arguments (name a draft with --draft NAME)");
    if (o.drafts && o.draft !== undefined) throw new Fail(2, "usage", "migrate takes --drafts (every draft) or --draft NAME, not both");
    if (o.draftList.length > 1) throw new Fail(2, "usage", "migrate takes one --draft NAME");
    if (o.draft !== undefined && !NAME_RE.test(o.draft)) throw new Fail(2, "usage", `draft name must match ${NAME_RE}`);
    return o;
  }
  if (cmd === "land") {
    if (name !== undefined) throw new Fail(2, "usage", "land takes no draft NAME: it lands every draft of the project, or the ones each --draft NAME names");
    for (const n of o.draftList) if (!NAME_RE.test(n)) throw new Fail(2, "usage", `draft name must match ${NAME_RE}`);
    if (o.commit === undefined || !/^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,199}$/.test(o.commit)) throw new Fail(2, "usage", "land needs --commit REV, a plain revision name: the commit that lands");
    for (const [k, max] of [["by", 128], ["verification", 8000]])
      if (typeof o[k] !== "string" || !o[k].trim() || o[k].length > max || /[\0-\x08\x0b-\x1f\x7f]/.test(o[k])) throw new Fail(2, "usage", `--${k} needs 1-${max} characters of text`);
    return o;
  }
  if (cmd === "merge-claims") {
    if (name !== undefined) throw new Fail(2, "usage", `${cmd} takes no arguments`);
    if (o.path.length > 1 || o.path.some((p) => !p || p.length > 4096 || /[\0-\x1f\x7f]/.test(p))) throw new Fail(2, "usage", "merge-claims takes at most one --path (the driver's %P)");
    return o;
  }
  if (name === undefined || rest.length) throw new Fail(2, "usage", `${cmd} takes exactly one draft NAME`);
  if (!NAME_RE.test(name)) throw new Fail(2, "usage", `draft name must match ${NAME_RE}`);
  o.name = name;
  for (const id of o.id) if (!ID_RE.test(id)) throw new Fail(2, "usage", `not a § identifier: ${id}`);
  const text = (k, max) => { if (typeof o[k] !== "string" || !o[k].trim() || o[k].length > max || /[\0-\x08\x0b-\x1f\x7f]/.test(o[k])) throw new Fail(2, "usage", `--${k} needs 1-${max} characters of text`); };
  if (o.purpose !== undefined) text("purpose", 4000);
  if (o.base !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,199}$/.test(o.base)) throw new Fail(2, "usage", "--base is not a plain revision name");
  if (o.against !== undefined && !["base", "current"].includes(o.against)) throw new Fail(2, "usage", "--against must be base or current");
  if (cmd === "evidence") {
    if (!o.id.length) throw new Fail(2, "usage", "evidence needs at least one --id");
    if (o.test.some((name) => testNameOf(name) !== name)) throw new Fail(2, "usage", "--test needs a non-empty, unpadded runner test name");
    text("by", 128); text("verification", 8000);
    const modes = [o.commit !== undefined, !!o.snapshot, !!o["doc-only"], !!o.note].filter(Boolean).length;
    if (modes !== 1) throw new Fail(2, "usage", "evidence needs exactly one of --commit REV, --snapshot, --doc-only, --note");
    if (o.note && (o.path.length || o.log !== undefined)) throw new Fail(2, "usage", "--note records the chat's verification note alone: no --path or --log");
    if (o.commit !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,199}$/.test(o.commit)) throw new Fail(2, "usage", "--commit is not a plain revision name");
    if (o["doc-only"] && o.path.length) throw new Fail(2, "usage", "--doc-only takes no --path");
  }
  if (cmd === "decision" && (o.id.length !== 1 || o.seen.has("decision") === o.seen.has("from-align")))
    throw new Fail(2, "usage", "decision needs one --id and exactly one of --decision JSON or --from-align JSON");
  if (cmd === "agree") {
    if (!o.id.length) throw new Fail(2, "usage", "agree needs at least one --id");
    text("by", 128); text("verification", 8000);
    if (o.at !== undefined && agreedProblem({ kind: "behavior", agreed: { by: o.by, at: o.at } })) throw new Fail(2, "usage", "--at takes an ISO date, optionally with a time (2026-10-05 or 2026-10-05T14:30Z)");
    if (o.source !== undefined && sourceProblem(o.source)) throw new Fail(2, "usage", `--source ${sourceProblem(o.source)}`);
  }
  if (cmd === "promote") {
    if (!o.id.length && !o.all && !o.meta.length && !o.file.length) throw new Fail(2, "usage", "promote needs --id, --meta, --file or --all");
    if (o.all && (o.id.length || o.meta.length || o.file.length)) throw new Fail(2, "usage", "--all selects everything; do not combine it with --id/--meta/--file");
    if (o.plan !== undefined && !HEX.test(o.plan)) throw new Fail(2, "usage", "--plan takes the 64-hex plan printed by the preview");
    for (const k of o.meta) if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(k) || k === "claims") throw new Fail(2, "usage", `--meta ${k}: a top-level manifest key other than claims`);
    for (const r of o["own-base"]) if (!/^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]{0,199}$/.test(r)) throw new Fail(2, "usage", "--own-base is not a plain revision name");
  }
  return o;
}
const USAGE = "usage: sova-spec-draft <new NAME [--purpose T] | status NAME | diff NAME [--against base|current] | check NAME | " +
  "evidence NAME --id §x --by WHO --verification T (--commit REV|--snapshot|--doc-only|--note) [--path P] [--log FILE] [--test NAME]... | " +
  "land --commit REV --by WHO --verification T [--draft NAME]... [--share-results FILE --prior SHA] | refresh NAME | " +
  "decision NAME --id §x (--decision JSON|--from-align JSON) | first-wording NAME | reworded NAME | " +
  "agree NAME --id §x --by WHO --verification T [--source REF] [--at ISO] | " +
  "promote NAME (--id §x|--all) [--meta K] [--file P] [--plan SHA] [--own-base REV]... [--days N] | check NAME [--base REV] | recover | " +
  "drafts [--days N] [--worktrees] | prune (--approved FILE | --official [--from DIR]) | " +
  "merge-manifest [--base F --ours F --theirs F] | merge-claims --base F --ours F --theirs F [--path P] | migrate [--reverse] [--drafts | --draft NAME]> --root DIR [--write] [--json]";

// ---------------------------------------------------------------- paths and bytes
function normRel(raw) {
  if (typeof raw !== "string" || !raw || raw.includes("\0")) return null;
  const s = raw.split("\\").join("/");
  if (s.startsWith("/") || /^[a-zA-Z]:/.test(s) || s.split("/").includes("..")) return null;
  const n = posix.normalize(s).replace(/\/+$/, "");
  return !n || n === "." ? null : n;
}
function secretOf(rel) {
  const segs = rel.split("/");
  if (segs.some((s) => SECRET_DIRS.has(s.toLowerCase()))) return "secret, config or runtime-state directory";
  if (SECRET_EXT.test(segs.at(-1)) || SECRET_NAME.test(segs.at(-1))) return "secret or credential file";
  return null;
}
// A project-relative file: every component lstat'ed, no symlinks, regular, single link, bounded.
// → {state: present|absent|refused, buf?, sha256?, bytes?, why?}
async function readFileSafe(root, rel, { secrets = true } = {}) {
  const why = secrets && secretOf(rel);
  if (why) return { state: "refused", why };
  const segs = rel.split("/");
  let cur = root;
  for (let i = 0; i < segs.length; i++) {
    cur = join(cur, segs[i]);
    let st;
    try { st = await lstat(cur); } catch (e) {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") return { state: "absent" };
      return { state: "refused", why: `unreadable (${e.code})` };
    }
    if (st.isSymbolicLink()) return { state: "refused", why: "symlink" };
    if (i < segs.length - 1 && !st.isDirectory()) return { state: "absent" };
    if (i === segs.length - 1 && !st.isFile()) return { state: "refused", why: "not a regular file" };
  }
  return readOpen(cur);
}
async function readOpen(abs) {
  let fh;
  try { fh = await open(abs, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); } catch (e) {
    return e.code === "ENOENT" ? { state: "absent" } : { state: "refused", why: e.code === "ELOOP" ? "symlink" : `unreadable (${e.code})` };
  }
  try {
    const st = await fh.stat();
    if (!st.isFile()) return { state: "refused", why: "not a regular file" };
    if (st.nlink > 1) return { state: "refused", why: `hard-linked file (${st.nlink} links)` };
    if (st.size > MAX_FILE_BYTES) return { state: "refused", why: `oversize (${st.size} > ${MAX_FILE_BYTES} bytes)` };
    const buf = await fh.readFile();
    if (buf.length > MAX_FILE_BYTES) return { state: "refused", why: "oversize" };
    return { state: "present", buf, sha256: sha(buf), bytes: buf.length };
  } finally { await fh.close(); }
}
// One file of a spec tree, through the safe reader.
async function readSource(root, path, { recordPair = false } = {}) {
  // A record file beside its claim file is read whatever its name (an area may be called `secrets`); its directory is still checked.
  return recordPair && secretOf(dirname(path) + "/x") ? { state: "refused", why: secretOf(dirname(path) + "/x") }
    : await readFileSafe(root, path, { secrets: !recordPair });
}
// Every component of a project-relative directory must be a plain directory; created only if asked.
async function ownDir(root, rel, create, made) {
  let cur = root;
  for (const seg of rel.split("/")) {
    cur = join(cur, seg);
    let st;
    try { st = await lstat(cur); } catch (e) {
      if (e.code !== "ENOENT" || !create) return null;
      await mkdir(cur); made?.push(cur); st = await lstat(cur);
    }
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Fail(2, "storage-refused", `${rel}: ${seg} is not a plain directory`);
  }
  return cur;
}
const exists = async (p) => { try { await lstat(p); return true; } catch { return false; } };
// Replace or create `name` in `dir` atomically (temp file + rename in the same directory).
async function writeAtomic(dir, name, data) {
  const tmp = join(dir, `.tmp-draft-${randomBytes(8).toString("hex")}`);
  await writeFile(tmp, data, { flag: "wx" });
  try { await rename(tmp, join(dir, name)); } catch (e) { await unlink(tmp).catch(() => {}); throw e; }
}
// Create `name` in `dir` or return false; never overwrites.
async function writeNew(dir, name, data) {
  const tmp = join(dir, `.tmp-draft-${randomBytes(8).toString("hex")}`);
  await writeFile(tmp, data, { flag: "wx" });
  try { await link(tmp, join(dir, name)); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } finally { await unlink(tmp); }
}

// ---------------------------------------------------------------- spec trees
// One spec tree at project-relative `rel`: manifest.json plus every file under its claimsRoot.
// Files are keyed relative to `rel`. A symlink, special file or unreadable file anywhere is exit 2.
async function readTree(root, rel, optional, { raw = false } = {}) {
  const where = (p) => `${rel}/${p}`;
  if ((await ownDir(root, rel, false)) === null) {
    if (optional) {
      return { exists: false, claimsRoot: null, manifest: null, files: new Map(), total: 0 };
    }
    throw new Fail(2, "spec-missing", `${rel} does not exist`);
  }
  const m = await readSource(root, where("manifest.json"));
  if (m.state === "absent") {
    if (await exists(join(root, rel, "claims")))
      throw new Fail(2, "orphaned-spec", `${rel}/claims exists but ${rel}/manifest.json does not; nothing was changed — restore the manifest (or move the tree aside) before using drafts`);
    if (optional) return { exists: false, claimsRoot: null, manifest: null, files: new Map(), total: 0 };
    throw new Fail(2, "manifest-missing", `${where("manifest.json")} does not exist`);
  }
  if (m.state !== "present") throw new Fail(2, "file-refused", `${where("manifest.json")}: ${m.why}`);
  let manifest;
  try { manifest = JSON.parse(m.buf.toString("utf8")); } catch (e) { throw new Fail(2, "manifest-unreadable", `${where("manifest.json")}: ${e.message}`); }
  if (!obj(manifest) || (layoutOf(manifest) === 1 && manifest.claims !== undefined && !obj(manifest.claims))) throw new Fail(2, "manifest-unreadable", `${where("manifest.json")}: not an object with an object claims`);
  const claimsRoot = normRel(manifest.grammar?.claimsRoot ?? "claims/");
  if (!claimsRoot || claimsRoot === "manifest.json" || /^(drafts|reviews|tools|\.txn)(\/|$)/.test(claimsRoot))
    throw new Fail(2, "claims-root-invalid", `${where("manifest.json")}: grammar.claimsRoot must be a plain directory inside the spec`);
  const files = new Map([["manifest.json", m]]);
  let total = m.bytes;
  const walk = async (sub) => {
    const abs = join(root, rel, sub);
    let names;
    try { names = (await readdir(abs)).sort(); } catch (e) { throw new Fail(2, "claims-unreadable", `${where(sub)}: ${e.code}`); }
    for (const n of names) {
      const p = `${sub}/${n}`, st = await lstat(join(root, rel, p));
      if (st.isSymbolicLink()) throw new Fail(2, "symlink-refused", `${where(p)} is a symlink; drafts never copy or follow links`);
      if (st.isDirectory()) { await walk(p); continue; }
      const recordPair = n.endsWith(".json") && names.includes(n.replace(/\.json$/, ".md"));
      const r = st.isFile() ? await readSource(root, where(p), { recordPair }) : { state: "refused", why: "not a regular file" };
      if (r.state !== "present") throw new Fail(2, "file-refused", `${where(p)}: ${r.why ?? r.state}`);
      files.set(p, r); total += r.bytes;
    }
  };
  const cst = await lstat(join(root, rel, claimsRoot)).catch(() => null);
  if (cst?.isSymbolicLink()) throw new Fail(2, "symlink-refused", `${where(claimsRoot)} is a symlink`);
  if (cst?.isDirectory()) { await ownDir(root, `${rel}/${claimsRoot}`, false); await walk(claimsRoot); }
  if (total > MAX_TOTAL_BYTES) throw new Fail(1, "oversize", `${rel} holds ${total} bytes > ${MAX_TOTAL_BYTES}`);
  if (raw) return { exists: true, claimsRoot, manifest, files, total, raw: true };
  // Records through the shared layout module: `manifest` holds every record under `claims` in either layout.
  const inClaims = (p) => p.slice(claimsRoot.length + 1);
  const recTexts = new Map([...files].filter(([p]) => isRecordFile(p, claimsRoot)).map(([p, f]) => [inClaims(p), f.buf.toString("utf8")]));
  const mds = new Set([...files.keys()].filter((p) => p.startsWith(`${claimsRoot}/`) && p.endsWith(".md")).map(inClaims));
  const a = assemble(manifest, recTexts, mds, { fix: fixFor(root, rel), specRel: rel });
  const mixed = a.problems.find((p) => p.code === "layout-mixed");
  if (mixed || !a.manifest) throw new Fail(2, "layout-mixed", mixed?.message ?? `${where("manifest.json")}: records unreadable`);
  return { exists: true, claimsRoot, layout: a.layout, manifest: a.manifest, records: a.records, files, recordFiles: a.layout === 2 ? a.recordFiles : [], total };
}
// A file of the tree that is prose or support, not the records (manifest.json, or a layout-2 record file).
const isProseOf = (...trees) => (p) => p !== "manifest.json" && !trees.some((t) => t.layout === 2 && t.claimsRoot && isRecordFile(p, t.claimsRoot));
// The files a tree is written as after its records or settings change, in `layout`: Map(rel → Buffer | null).
const recordWrites = (layout, m, tree) => new Map([...serialize(layout, m, { prevRecordFiles: tree?.recordFiles ?? [] })].map(([p, t]) => [p, t === null ? null : Buffer.from(t)]));
// Write `writes` (Map rel → Buffer | null) into the tree at `rel`, only the files whose bytes change; null deletes.
async function writeTreeFiles(root, rel, tree, writes) {
  for (const [p, b] of writes) {
    if (b === null) { if (tree.files.has(p)) await unlink(join(await ownDir(root, `${rel}/${dirname(p)}`.replace(/\/\.$/, ""), false), posix.basename(p))); continue; }
    if (tree.files.get(p)?.sha256 === sha(b)) continue;
    const dir = await ownDir(root, dirname(p) === "." ? rel : `${rel}/${dirname(p)}`, true);
    await writeAtomic(dir, posix.basename(p), b);
  }
}
const treePrint = (t) => [...t.files].map(([p, f]) => `${p} ${f.sha256}`).join("\n");

// ---------------------------------------------------------------- core
function coreContract(j, status) {
  return !j || j.tool !== "sova-spec" ? "tool is not sova-spec"
    : ![0, 1, 2].includes(j.exit) || j.exit !== status ? "exit missing or differs from process status"
    : !Array.isArray(j.findings) ? "findings is not an array"
    : j.exit !== 2 && !(Array.isArray(j.declarations) && j.declarations.every((d) => obj(d) && ID_RE.test(d.id) && typeof d.file === "string" && HEX.test(d.textSha256 ?? ""))) ? "declarations[] with id/file/textSha256 missing (this tool needs a core with --spec and check declarations)"
    : null;
}
function runCore(root, specRel, readPolicy) {
  if (readPolicy !== undefined) {
    const j = createInspection(root, { spec: specRel, readPolicy }).check();
    const why = coreContract(j, j.exit);
    if (why || Buffer.byteLength(JSON.stringify(j, null, 2) + "\n") > MAX_CORE_STDOUT) throw new Fail(2, "core-contract", `core check does not match the expected contract: ${why ?? "output exceeds capture limit"}`);
    return Promise.resolve(j);
  }
  return new Promise((ok, bad) => {
    const ch = spawn(process.execPath, [CORE, "check", "--root", root, "--spec", specRel, "--json"], { cwd: root, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = []; let n = 0;
    ch.stdout.on("data", (c) => { n += c.length; if (n > MAX_CORE_STDOUT) ch.kill(); else chunks.push(c); });
    ch.stderr.resume();
    ch.on("error", (e) => bad(new Fail(2, "core-unavailable", `cannot run ${CORE}: ${e.message}`)));
    ch.on("close", (status) => {
      let j;
      try { j = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return bad(new Fail(2, "core-contract", `core printed no JSON (status ${status})`)); }
      const why = coreContract(j, status);
      if (why) return bad(new Fail(2, "core-contract", `core check does not match the expected contract: ${why}`));
      ok(j);
    });
  });
}
// Declarations keyed by id, with files made relative to the spec directory.
async function declsOf(root, specRel, readPolicy) {
  const j = await runCore(root, specRel, readPolicy);
  const decls = new Map();
  for (const d of j.declarations ?? []) decls.set(d.id, { file: d.file.startsWith(`${specRel}/`) ? d.file.slice(specRel.length + 1) : d.file, textSha256: d.textSha256, lines: d.lines, bytes: d.bytes });
  return { exit: j.exit, findings: j.findings, frontier: j.frontier ?? [], decls, counts: j.counts };
}

// ---------------------------------------------------------------- git (read-only plumbing, no shell)
function git(root, args, binary = false, input) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const r = spawnSync("git", ["-c", "core.fsmonitor=false", "-C", root, ...args], {
    shell: false, encoding: binary ? "buffer" : "utf8", maxBuffer: 4 * MAX_FILE_BYTES, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], input,
    env: { ...env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
  });
  return r.error ? { status: null, error: r.error.code } : { status: r.status, out: r.stdout, err: String(r.stderr ?? "") };
}
// Work-tree diff can execute configured filters even with --no-ext-diff/--no-textconv.
function refuseGitFilters(root, base) {
  const tracked = git(root, ["ls-files", "--cached", "-z", "--", "."]);
  const prior = git(root, ["ls-tree", "--name-only", "-r", "-z", base, "--", "."]);
  if (tracked.status !== 0 || prior.status !== 0) throw new Fail(2, "git-failed", "cannot enumerate paths for Git filter inspection");
  const paths = uniqSorted([...tracked.out.split("\0"), ...prior.out.split("\0")].filter(Boolean));
  if (!paths.length) return;
  const attrs = git(root, ["check-attr", "--all", "-z", "--stdin"], false, paths.join("\0") + "\0");
  if (attrs.status !== 0) throw new Fail(2, "git-failed", "cannot inspect Git filter attributes");
  const fields = attrs.out.split("\0");
  if (fields.pop() !== "" || fields.length % 3 !== 0) throw new Fail(2, "git-failed", "unexpected Git filter attribute output");
  const drivers = new Set();
  for (let i = 0; i < fields.length; i += 3) {
    // --all omits absent/reset attributes, distinguishing them from literal filter=unspecified.
    // Boolean set/unset still collide with literal driver names and must fail closed.
    if (fields[i + 1] === "filter") drivers.add(fields[i + 2]);
  }
  for (const driver of drivers) for (const kind of ["clean", "process"]) {
    const r = git(root, ["config", "--get", `filter.${driver}.${kind}`]);
    if (r.status !== 0 && r.status !== 1) throw new Fail(2, "git-failed", "cannot inspect selected Git filter configuration");
    if (r.status === 0 && r.out.trim()) throw new Fail(2, "git-filter-refused", "a tracked path's filter attribute names or is ambiguous with a configured Git clean/process filter; read-only work-tree inspection is unsupported and no diff was run");
  }
}
async function dotGitAbove(root) {
  for (let d = root; ; d = dirname(d)) { if (await exists(join(d, ".git"))) return true; if (dirname(d) === d) return false; }
}
// {git:false} | {git:true, prefix}: prefix is the project root relative to the work tree top.
async function gitInfo(root) {
  const r = git(root, ["rev-parse", "--show-toplevel"]);
  if (r.status === 0) {
    const top = realpathSync(r.out.trim()), here = realpathSync(root);
    const prefix = relative(top, here).split("\\").join("/");
    if (prefix.startsWith("..")) throw new Fail(2, "git-unusable", "the project root is outside the Git work tree git reports");
    // An enclosing repository that ignores this project (a home-directory dotfiles repo, say) and tracks
    // nothing in it is not this project's Git: the project is treated as having none.
    if (prefix && git(root, ["-C", top, "check-ignore", "-q", "--", `${prefix}/`]).status === 0 &&
        git(root, ["-C", top, "ls-files", "--", `${prefix}/`]).out === "")
      return { git: false, ignoredBy: top };
    return { git: true, prefix };
  }
  if (await dotGitAbove(root)) throw new Fail(2, "git-unusable", `a .git exists but git ${r.error ? `cannot run (${r.error})` : `fails: ${r.err.trim()}`}; refusing to treat this as a no-Git project`);
  return { git: false };
}
function resolveCommit(root, rev) {
  const r = git(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${rev}^{commit}`]);
  return r.status === 0 ? r.out.trim() : null;
}
const isAncestor = (root, oid) => git(root, ["merge-base", "--is-ancestor", oid, "HEAD"]).status === 0;
function blobAt(root, g, oid, path) {
  const spec = `${oid}:${g.prefix ? `${g.prefix}/` : ""}${path}`;
  if (git(root, ["cat-file", "-e", spec]).status !== 0) return { state: "absent" };
  if (git(root, ["cat-file", "-t", spec]).out?.trim() !== "blob") return { state: "refused", why: "not a file at that commit" };
  const r = git(root, ["cat-file", "blob", spec], true);
  if (r.status !== 0) return { state: "refused", why: "unreadable at that commit" };
  // The object id too: a kept check says which bytes it saw, and a reader compares ids without reading them again.
  const blob = git(root, ["rev-parse", "--verify", "--quiet", spec]);
  return { state: "present", sha256: sha(r.out), bytes: r.out.length, ...(blob.status === 0 && blob.out.trim() ? { oid: blob.out.trim() } : {}) };
}

// ---------------------------------------------------------------- draft storage
const draftRel = (name) => `${DRAFTS}/${name}`;
// A draft's folder, or null: none there, or one where what is kept beside a draft is all there is.
async function draftDir(root, name) {
  const dir = await ownDir(root, draftRel(name), false);
  return dir && !onlyKeptBeside(dir) ? dir : null;
}
async function loadDraft(root, name) {
  const rel = draftRel(name);
  if (!(await draftDir(root, name))) throw new Fail(2, "draft-missing", `no draft ${rel}`);
  const raw = await readSource(root, `${rel}/draft.json`);
  if (raw.state !== "present") throw new Fail(2, "draft-corrupt", `${rel}/draft.json: ${raw.why ?? raw.state}`);
  let d;
  try { d = JSON.parse(raw.buf.toString("utf8")); } catch (e) { throw new Fail(2, "draft-corrupt", `draft.json: ${e.message}`); }
  const why = draftSchema(d, name);
  if (why) throw new Fail(2, "draft-corrupt", `draft.json is not a valid ${FORMAT} draft named ${name}: ${why}`);
  // The baseline is immutable: exactly the recorded files with exactly the recorded bytes.
  const base = await readTree(root, `${rel}/base`, true);
  const want = Object.entries(d.base.files).map(([p, h]) => `${p} ${h}`).sort().join("\n");
  const got = [...base.files].map(([p, f]) => `${p} ${f.sha256}`).sort().join("\n");
  if (want !== got || base.exists !== d.base.specExisted) throw new Fail(2, "base-tampered", `${rel}/base no longer matches the baseline recorded in draft.json; a draft's baseline is never edited — start a new draft`);
  return { d, rel, base, sha: raw.sha256 };
}
const strs = (x) => Array.isArray(x) && x.every((s) => typeof s === "string");
function draftSchema(d, name) {
  if (!obj(d) || d.format !== FORMAT || d.name !== name) return "format/name";
  if (!obj(d.base) || typeof d.base.specExisted !== "boolean" || !obj(d.base.files)) return "base";
  for (const [p, h] of Object.entries(d.base.files)) if (!normRel(p) || !HEX.test(h)) return `base file ${p}`;
  if (d.base.commit !== undefined && !/^[0-9a-f]{40,64}$/.test(d.base.commit)) return "base commit";
  if (!Array.isArray(d.evidence) || !Array.isArray(d.promotions)) return "evidence/promotions";
  for (const e of d.evidence) {
    if (!obj(e) || !["commit", "snapshot", "doc-only", "note"].includes(e.mode) || typeof e.by !== "string" || typeof e.verification !== "string") return "evidence entry";
    if (!Array.isArray(e.ids) || !e.ids.length || !e.ids.every((x) => obj(x) && ID_RE.test(x.id) && (x.recordSha === null || HEX.test(x.recordSha)) && (x.textSha256 === null || HEX.test(x.textSha256)))) return "evidence ids";
    if (!Array.isArray(e.inputs) || !e.inputs.every((i) => obj(i) && normRel(i.path) === i.path && (i.state === "absent" ? i.sha256 === undefined : i.state === "present" && HEX.test(i.sha256 ?? "")))) return "evidence inputs";
    if (e.mode === "commit" ? !/^[0-9a-f]{40,64}$/.test(e.commit ?? "") : e.commit !== undefined) return "evidence commit";
    if (e.tests !== undefined && (!Array.isArray(e.tests) || e.tests.some((t) => typeof t !== "string" || testNameOf(t) !== t))) return "evidence tests";
    if (e.log !== undefined && !(obj(e.log) && HEX.test(e.log.sha256 ?? ""))) return "evidence log";
  }
  return null;
}
async function saveDraft(root, rel, d) { await writeAtomic(await ownDir(root, rel, false), "draft.json", JSON.stringify(d, null, 2) + "\n"); }

// ---------------------------------------------------------------- lock and pending transaction
async function withLock(root, fn, { takeOverDead = false } = {}) {
  const dir = await ownDir(root, DRAFTS, true);
  const lock = join(dir, ".lock"), token = `${process.pid} ${hostname()} ${randomBytes(8).toString("hex")} ${new Date().toISOString()}`;
  const take = () => writeFile(lock, token, { flag: "wx" });
  try { await take(); } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const held = ((await readOpen(lock)).buf ?? Buffer.from("?")).toString("utf8").trim();
    const [pid, host] = held.split(" ");
    if (!(takeOverDead && host === hostname() && /^\d+$/.test(pid) && !alive(Number(pid))))
      throw new Fail(1, "lock-occupied", `${LOCK} is held (${held}); another writer may be active. It was not removed.`);
    // recover only: the holder on this host is gone. A competitor that takes the lock at any point
    // here wins; we fail closed with lock-occupied and never remove a lock whose contents changed.
    const busy = () => new Fail(1, "lock-occupied", `${LOCK} was taken by another writer during takeover; it was not removed.`);
    if ((await readOpen(lock)).buf?.toString("utf8").trim() !== held) throw busy();
    await unlink(lock).catch((u) => { if (u.code !== "ENOENT") throw u; });
    try { await take(); } catch (t) { throw t.code === "EEXIST" ? busy() : t; }
  }
  try { return await fn(); } finally {
    if ((await readOpen(lock)).buf?.toString("utf8") === token) await unlink(lock);
  }
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
async function refusePending(root) {
  if (await exists(join(root, LAND))) throw new Fail(1, "pending-transaction", `${LAND} exists: a land was interrupted. Run \`recover\` (preview) then \`recover --write\` before anything else writes`);
  if (await exists(join(root, TXN))) throw new Fail(1, "pending-transaction", `${TXN} exists: a promotion was interrupted. Run \`recover\` (preview) then \`recover --write\` before anything else writes`);
}

// ---------------------------------------------------------------- analysis: three trees, three-way units
function merge3(b, c, p) {
  if (p === b) return "unchanged";    // the draft did not change this unit
  if (c === p) return "same";         // current already says what the draft proposes
  if (c === b) return "apply";        // only the draft changed it
  return "conflict";                  // both changed it, differently
}
// One claim file cut at its declarations' spans (the core's lines): the bytes before the first one, then each
// declaration's span and the gap after it (the blank lines up to the next one, or the file's tail). The pieces
// concatenate back to the file exactly. → {pre, spans: [{id, text, gap}]} | null (not cut: CR, no or overlapping spans)
function cutFile(buf, decls, path) {
  const s = buf.toString("utf8");
  if (s.includes("\r") || !Buffer.from(s, "utf8").equals(buf)) return null;
  const ds = [...decls].filter(([, d]) => d.file === path && Array.isArray(d.lines)).map(([id, d]) => ({ id, a: d.lines[0], b: d.lines[1] })).sort((x, y) => x.a - y.a);
  if (!ds.length || ds.some((d, k) => !(d.a >= 1 && d.b >= d.a && (k === 0 || ds[k - 1].b < d.a)))) return null;
  const off = [0];
  for (const l of s.split("\n")) off.push(Math.min(off.at(-1) + l.length + 1, s.length));
  if (ds.at(-1).b >= off.length) return null;
  const spans = ds.map((d, k) => ({ id: d.id, text: s.slice(off[d.a - 1], off[d.b]), gap: s.slice(off[d.b], k + 1 < ds.length ? off[ds[k + 1].a - 1] : s.length) }));
  const pre = s.slice(0, off[ds[0].a - 1]);
  return pre + spans.map((x) => x.text + x.gap).join("") === s ? { pre, spans } : null;
}
// Three-way merge of one claim file per declaration. Each declaration's span and the gap after it merge as their
// own units; the bytes before the lede are one more. Declarations new on either side hang off the nearest kept
// declaration before them; when both sides add after the same one, each side's run stays whole and the run whose
// first id sorts first goes first. → {text, ids: Map id→span text} | {conflicts: [what]} | null (whole-file conflict)
// `within(b, c, p)`, when given, merges one declaration both sides changed → {text, conflict?} | null (unmergeable);
// a declaration it merged with conflict markers is listed in `marked` and the text is still built.
function mergeSpans(B, C, P, within = null) {
  const conflicts = [], marked = [];
  const m3 = (b, c, p, what) => { if (p === b || c === p) return c; if (c === b) return p; conflicts.push(what); return c; };
  const m3d = (b, c, p, id) => {
    if (p === b || c === p || c === b || !within) return m3(b, c, p, id);
    const r = within(b, c, p, id);
    if (!r) return m3(b, c, p, id);
    if (r.conflict) marked.push(id);
    return r.text;
  };
  const byId = (x) => new Map(x.spans.map((s, k) => [s.id, { ...s, next: x.spans[k + 1]?.id ?? null }]));
  const b = byId(B), c = byId(C), p = byId(P);
  const pre = m3(B.pre, C.pre, P.pre, "the bytes before the lede");
  const kept = new Map(); // base id → merged {text, gap}
  for (const { id } of B.spans) {
    const x = b.get(id), y = c.get(id), z = p.get(id);
    if (y && z) kept.set(id, { text: m3d(x.text, y.text, z.text, id), gap: m3(x.gap, y.gap, z.gap, `the blank lines after ${id}`) });
    else if (y && y.text !== x.text) conflicts.push(`${id} (changed in current, deleted in the draft)`);
    else if (z && z.text !== x.text) conflicts.push(`${id} (deleted in current, changed in the draft)`);
  }
  // Kept declarations must keep base order on both sides; a reorder is merged as a whole file.
  const order = (x) => x.spans.map((s) => s.id).filter((id) => kept.has(id)).join("\n");
  if (order(C) !== order(B) || order(P) !== order(B)) return null;
  // Runs of new declarations, keyed by the kept (base) declaration they follow ("" = file start).
  const runs = (x, side) => {
    const out = new Map(); let anchor = "";
    for (const s of x.spans) {
      if (b.has(s.id)) { anchor = s.id; continue; }
      if (anchor && !kept.has(anchor)) conflicts.push(`${s.id} (added after ${anchor}, which the other side deleted)`);
      out.set(anchor, [...(out.get(anchor) ?? []), { ...s, side }]);
    }
    return out;
  };
  const rc = runs(C, "c"), rp = runs(P, "p");
  const same = (u, v) => u.length === v.length && u.every((s, k) => s.id === v[k].id && s.text === v[k].text && s.gap === v[k].gap);
  const both = new Set([...rc.values()].flat().map((s) => s.id).filter((id) => p.has(id) && !b.has(id)));
  for (const id of both) {
    const anchor = [...rc].find(([, r]) => r.some((s) => s.id === id))[0];
    if (!rp.has(anchor) || !same(rc.get(anchor), rp.get(anchor))) conflicts.push(`${id} (added on both sides, differently)`);
  }
  if (conflicts.length) return { conflicts: uniqSorted(conflicts) };
  const out = [];
  for (const anchor of ["", ...B.spans.map((s) => s.id).filter((id) => kept.has(id))]) {
    if (anchor) out.push({ id: anchor, ...kept.get(anchor), side: "k" });
    const u = rc.get(anchor) ?? [], v = rp.get(anchor) ?? [];
    if (same(u, v)) out.push(...u);
    else out.push(...[u, v].filter((r) => r.length).sort((r1, r2) => (r1[0].id < r2[0].id ? -1 : 1)).flat());
  }
  // A declaration followed by one it was not followed by on any side gets a blank line before it.
  const followed = (s, nextId) => s.side === "k" ? [b, c, p].some((m) => m.get(s.id)?.next === nextId) : (s.side === "c" ? c : p).get(s.id).next === nextId;
  let text = pre;
  out.forEach((s, k) => {
    let piece = s.text + s.gap;
    if (k + 1 < out.length && !followed(s, out[k + 1].id) && !piece.endsWith("\n\n")) piece += piece.endsWith("\n") ? "\n" : "\n\n";
    text += piece;
  });
  return { text, ids: new Map(out.map((s) => [s.id, s.text])), marked };
}
// The base of a per-declaration merge with each declaration current says as the draft's own landing wrote it
// (`isOwn(id, current's span text)`) taken from current: its span replaced, or, absent from base, put in after the
// nearest declaration before it that base has (the file's start: none), with the gap after it the draft has. With no base file (the draft created it) the
// base is current's own declarations alone, after current's bytes before the lede. → a cut, as cutFile's
function ownBase(B, C, P, isOwn) {
  const mine = C.spans.filter((s) => isOwn(s.id, s.text));
  if (!mine.length) return B;
  const ids = new Set(mine.map((s) => s.id));
  const base = B ?? { pre: C.pre, spans: [] };
  const byId = new Map(mine.map((s) => [s.id, s]));
  const spans = base.spans.map((s) => (byId.has(s.id) ? { ...s, text: byId.get(s.id).text } : s));
  const have = new Set(spans.map((s) => s.id));
  let anchor = null;
  for (const s of C.spans) {
    if (have.has(s.id) && !ids.has(s.id)) { anchor = s.id; continue; }
    if (!ids.has(s.id)) continue;
    if (!have.has(s.id)) {
      const at = anchor === null ? 0 : spans.findIndex((x) => x.id === anchor) + 1;
      spans.splice(at, 0, { id: s.id, text: s.text, gap: P?.spans.find((x) => x.id === s.id)?.gap ?? s.gap });
      have.add(s.id);
    }
    anchor = s.id;
  }
  return { pre: base.pre, spans };
}
const BLOCK_SEP = "\uE000", BLOCK_GAP = "\uE001"; // blocksOf (official.mjs) refuses text holding either
// Git's line merge run over blocks instead of lines: changes to blocks that are neither the same nor neighbours merge;
// anything else conflicts, with Git's markers around whole blocks. → {text, conflict} | null
function mergeBlocks(root, b, c, p) {
  const sides = [c, b, p].map(blocksOf);
  if (!sides.every(Boolean)) return null;
  const tmp = mkdtempSync(join(tmpdir(), "sova-spec-merge-blocks-"));
  try {
    const f = ["ours", "base", "theirs"].map((n, k) => { const x = join(tmp, n); writeFileSync(x, sides[k].map((s) => s.split("\n").join(BLOCK_SEP)).join(`\n${BLOCK_GAP}\n`) + "\n"); return x; });
    const r = git(root, ["merge-file", "-p", "-L", "ours", "-L", "base", "-L", "theirs", ...f]);
    if (r.status === null || r.status < 0 || r.status > 127) return null;
    return { text: r.out.split("\n").filter((l) => l !== BLOCK_GAP).join("\n").split(BLOCK_SEP).join("\n"), conflict: r.status !== 0 };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
const recOf = (t, id) => (t.manifest?.claims ?? {})[id];
// Where a go-ahead can be found (`agreed.source`): a reference no tool resolves. → null | what is wrong
const SOURCE_MAX = 200;
function sourceProblem(v) {
  if (typeof v !== "string" || !v.trim() || v.length > SOURCE_MAX || /[\0-\x1f\x7f]/.test(v)) return `must be 1-${SOURCE_MAX} characters on one line: where the go-ahead can be found`;
  return null;
}
// A source is a reference, never a description: scheme:locator with no spaces, as the pi relay writes
// (`pi-session:<session id>#<entry id>`, both ids required), a URL, or a project's own `chat:c1#m3`. → null | what is wrong
const REF_RE = /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/, PI_REF_RE = /^pi-session:[^\s#]+#[^\s#]+$/;
function refProblem(v) {
  if (typeof v === "string" && REF_RE.test(v) && (!v.startsWith("pi-session:") || PI_REF_RE.test(v))) return null;
  return `${JSON.stringify(v)} is not a reference: a source is scheme:locator with no spaces (pi-session:<session id>#<entry id>, a URL, chat:c1#m3), never a description of where the go-ahead was given`;
}
// A `pi-session:<session id>#<entry id>` source must point back at a real user message: a session file in a Sova chat
// home's flat `sessions/` (the homes root as Sova resolves it, see chatHomesRoot) or under
// ${PI_CODING_AGENT_DIR:-~/.pi/agent}/sessions, at any depth, named `…_<session id>.jsonl` or whose header line carries
// that id, holding an entry with that id of type `message` and role `user`. Only this scheme is resolved: every other
// one (a URL, chat:…) is checked for its form alone, for projects whose go-ahead lives outside pi. → null | what is wrong
const resolvedSources = new Map();
function piSourceProblem(v) {
  const m = /^pi-session:([^\s#]+)#([^\s#]+)$/.exec(v);
  if (!m) return null;
  if (!resolvedSources.has(v)) resolvedSources.set(v, resolvePiSource(m[1], m[2]));
  return resolvedSources.get(v);
}
function piAgentDir() {
  const raw = process.env.PI_CODING_AGENT_DIR?.trim(), home = homedir();
  return !raw ? join(home, ".pi", "agent") : raw === "~" ? home : raw.startsWith("~/") ? join(home, raw.slice(2)) : raw;
}
const piSessionsDir = () => join(piAgentDir(), "sessions");
// A path made canonical through its nearest existing ancestor (a root not made yet keeps one spelling).
function canonicalDeep(p) {
  const rest = [];
  for (let at = resolve(p); ;) {
    try { return join(realpathSync(at), ...rest.reverse()); } catch {
      const up = dirname(at);
      if (up === at) return resolve(p);
      rest.push(basename(at)); at = up;
    }
  }
}
// Where Sova keeps its chats' homes (`<root>/<chat id>/sessions/*.jsonl`), resolved as Sova does, for a project that
// isn't Sova too: $SOVA_CHAT_HOMES_ROOT (what Sova hands each chat process), else $SOVA_CHAT_HOMES, when absolute;
// else the folder the state root's `chat-homes.json` names (the state root: $SOVA_CHAT_STATE_ROOT, else
// <agent dir>/sova); else ~/.local/state/sova/chats/<12 hex of sha256(canonical state root)>. A marker that is there
// but can't be used (not JSON, the wrong shape, a newer Sova's, unreadable) is reported, `{ problem }`, never read as
// none: the default folder may hold a stale copy of the chats after a Chats folder move.
function chatHomesRoot() {
  for (const k of ["SOVA_CHAT_HOMES_ROOT", "SOVA_CHAT_HOMES"]) { const v = process.env[k]; if (v && isAbsolute(v)) return { root: v }; }
  const state = canonicalDeep(process.env.SOVA_CHAT_STATE_ROOT || join(piAgentDir(), "sova"));
  const marker = join(state, "chat-homes.json");
  let text = null;
  try { text = readFileSync(marker, "utf8"); } catch (e) { if (e?.code !== "ENOENT") return { problem: `Sova's ${marker} can't be read (${e?.code ?? e})` }; }
  if (text !== null) {
    let m;
    try { m = JSON.parse(text); } catch { m = undefined; }
    if (m && typeof m === "object" && !Array.isArray(m) && (m.v === undefined || m.v === 1) && typeof m.homes === "string" && isAbsolute(m.homes)) return { root: m.homes };
    return { problem: `Sova's ${marker}, which says where its chats are, can't be used (${typeof m?.v === "number" && m.v > 1 ? "a newer Sova saved it" : "damaged"})` };
  }
  return { root: join(homedir(), ".local", "state", "sova", "chats", createHash("sha256").update(state).digest("hex").slice(0, 12)) };
}
// The saved conversation of one session. → {file | undefined, where: the folders searched, at: chatHomesRoot's}
function findSession(sessionId) {
  const dir = piSessionsDir(), at = chatHomesRoot(), homes = at.root ?? null;
  const jsonl = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".jsonl")).map((e) => join(d, e.name)); } catch { return []; } };
  // The chat's own home first (its id names it), then every other home's (a helper's file is in its top chat's home),
  // then pi's agent dir, walked to depth 8.
  const own = homes && /^[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?$/.test(sessionId) ? join(homes, sessionId) : null;
  const files = own ? jsonl(join(own, "sessions")) : [];
  let homeNames = [];
  if (homes) try { homeNames = readdirSync(homes, { withFileTypes: true }).filter((e) => e.isDirectory() && join(homes, e.name) !== own).map((e) => e.name); } catch { /* no homes */ }
  for (const n of homeNames) files.push(...jsonl(join(homes, n, "sessions")));
  const walk = (d, depth) => {
    let list;
    try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.isDirectory() && depth < 8) walk(join(d, e.name), depth + 1);
      else if (e.isFile() && e.name.endsWith(".jsonl")) files.push(join(d, e.name));
    }
  };
  walk(dir, 0);
  const headerId = (f) => {
    let fd;
    try {
      fd = openSync(f, "r");
      const buf = Buffer.alloc(4096), n = readSync(fd, buf, 0, buf.length, 0);
      const h = JSON.parse(buf.subarray(0, n).toString("utf8").split("\n")[0]);
      return h?.type === "session" ? h.id : undefined;
    } catch { return undefined; } finally { if (fd !== undefined) closeSync(fd); }
  };
  const file = files.find((f) => f.endsWith(`_${sessionId}.jsonl`)) ?? files.find((f) => headerId(f) === sessionId);
  return { file, at, where: homes ? `${join(homes, "<chat id>", "sessions")} or ${dir}` : dir };
}
function resolvePiSource(sessionId, entryId) {
  const { file, at, where } = findSession(sessionId);
  const need = `it needs pi-session:<session id>#<entry id> of a user message in a session under ${where}`;
  if (!file) return `pi-session:${sessionId}#${entryId} does not resolve: no session ${sessionId} under ${where}${at.problem ? ` (${at.problem}, so Sova chats' homes were not searched)` : ""}; ${need}`;
  let text;
  try { text = readFileSync(file, "utf8"); } catch { return `pi-session:${sessionId}#${entryId} does not resolve: its session file can't be read; ${need}`; }
  for (const line of text.split("\n")) {
    if (!line.includes(`"${entryId}"`)) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e?.id !== entryId) continue;
    if (e.type === "message" && e.message?.role === "user") return null;
    return `pi-session:${sessionId}#${entryId} does not resolve: entry ${entryId} is ${e.type === "message" ? `a message by ${e.message?.role ?? "no role"}` : `a ${e.type} entry`}, not a user message; ${need}`;
  }
  return `pi-session:${sessionId}#${entryId} does not resolve: session ${sessionId} has no entry ${entryId}; ${need}`;
}
// A record's `agreed: {by, at, source?}`: who made the decision, when, and where. → null (absent or well-formed) | what is wrong
function agreedProblem(rec) {
  if (rec?.agreed === undefined) return null;
  const x = rec.agreed, day = obj(x) && typeof x.at === "string" ? AGREED_AT.exec(x.at)?.[1] : undefined;
  if (!AGREED_KINDS.has(rec.kind)) return `agreed sits on a ${rec.kind}; only behavior and surface records are agreed before they are built`;
  if (!obj(x) || Object.keys(x).some((k) => k !== "by" && k !== "at" && k !== "source") || typeof x.by !== "string" || !x.by.trim() || !day ||
      Number.isNaN(Date.parse(x.at)) || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day || (x.source !== undefined && sourceProblem(x.source)))
    return `agreed must be {"by": "<who agreed>", "at": "<ISO date, optionally with a time>", "source": "<where the go-ahead can be found>"}`;
  return null;
}
// Why a changed ID cannot take --doc-only evidence → null when it can: notes and sections carry no implementation;
// an agreed behavior or surface may land before it is built, while nothing in its record says it was.
// A behavior or surface without `agreed` whose only change is to its embeds/about/core fields rewires what a
// reader is handed, not what the code does: doc-only too. Anything else changed on it as well is bundled.
// Judged by both kinds: a behavior or surface the draft turns into a note or section is not thereby doc-only.
function docOnlyRefusal(c) {
  if (c.factsOnly) return null;
  if (c.baseKind && !DOC_ONLY_KINDS.has(c.baseKind) && DOC_ONLY_KINDS.has(c.kind))
    return `kind changed from ${c.baseKind} to ${c.kind}: doc-only is judged by the kind current has too`;
  if (DOC_ONLY_KINDS.has(c.kind)) return null;
  if (c.agreed === undefined && c.fieldChange) return bundledOf(c);
  if (c.agreed === undefined) return `kind ${c.kind} without agreed`;
  if (c.agreedProblem) return `${c.kind}: ${c.agreedProblem}`;
  if (c.code.length) return `${c.kind} that maps code: an agreed record that is built takes commit or snapshot evidence`;
  if (BUILT_LABELS.has(c.evidenceLabel)) return `${c.kind} labelled evidence "${c.evidenceLabel}", which says it was built and checked`;
  return null;
}
const bundledOf = (c) => c.fieldChange?.others.length
  ? `${c.kind} whose ${c.fieldChange.fields.join("/")} change is bundled with ${c.fieldChange.others.join(", ")}: only a field-only change takes --doc-only`
  : null;
// What changed on a behavior or surface record besides FIELD_KEYS, when any of those changed. → {fields, others} | null
function fieldChangeOf(c, b, p) {
  if (!AGREED_KINDS.has(c.kind)) return null;
  const keys = uniqSorted([...Object.keys(b ?? {}), ...Object.keys(p ?? {})]), differs = (k) => canon(b?.[k]) !== canon(p?.[k]);
  const fields = FIELD_KEYS.filter(differs);
  if (!fields.length) return null;
  const others = [...(!b ? ["a new record"] : !p ? ["a deletion"] : []), ...(c.text || c.files.length ? ["prose"] : []),
    ...keys.filter((k) => !FIELD_KEYS.includes(k) && k !== "openFindings" && differs(k)).map((k) => (k === "code" ? "the code list" : ["authority", "evidence"].includes(k) ? `the ${k} label` : k))];
  return { fields, others };
}
// Landing receipts kept outside the tracked tree: for a draft whose draft.json Git tracks, Sova's merge queue and the
// worktree tool's merge keep its receipt (`promotions`, `landed`) in the worktree's own Git dir,
// `<git-dir>/sova/landed-drafts.json` = {drafts: {NAME: {promotions?, landed?}}}, never in a commit. Every reader of a
// draft's promotions takes them with the file's own (each once); nothing here writes the store or copies it into draft.json.
const storeCache = new Map();
function storedPromotions(top) {
  if (storeCache.has(top)) return storeCache.get(top);
  const out = new Map(), r = git(top, ["rev-parse", "--absolute-git-dir"]);
  if (r.status === 0) {
    try {
      const j = JSON.parse(readFileSync(join(r.out.trim(), "sova", "landed-drafts.json"), "utf8"));
      if (obj(j?.drafts)) for (const [n, v] of Object.entries(j.drafts)) if (obj(v)) out.set(n, v);
    } catch { /* no store */ }
  }
  storeCache.set(top, out);
  return out;
}
// A draft's parsed draft.json with the store's promotions for it after its own. `draftDir`: <root>/.sova/spec/drafts/NAME.
function withStored(draftDir, d) {
  if (!obj(d) || !existsSync(draftDir)) return d;
  const kept = storedPromotions(resolve(draftDir, "..", "..", "..", "..")).get(basename(draftDir));
  const more = Array.isArray(kept?.promotions) ? kept.promotions : [];
  const had = Array.isArray(d.promotions) ? d.promotions : [], seen = new Set(had.map((x) => JSON.stringify(x)));
  const add = more.filter((x) => !seen.has(JSON.stringify(x)));
  return add.length ? { ...d, promotions: [...had, ...add] } : d;
}
const STORED_IO = { json: (dir, read) => withStored(dir, read(dir)) };
// The landing a draft went out with, as Sova's merge queue records it (`landed` {commit, target, hash, …}: the store's
// first, else draft.json's own), when it still holds: its hash is the draft's own spec hash now (draftsHashOf), so
// the draft is unchanged since. The branch folder's own spec never got that landing's docs commit. → receipt | null
async function landedAsIs(root, name, d) {
  const kept = storedPromotions(root).get(name)?.landed, l = obj(kept) ? kept : obj(d?.landed) ? d.landed : null;
  if (!l || typeof l.hash !== "string" || typeof l.commit !== "string") return null;
  return (await draftsHashOf(root, [name]))?.hash === l.hash ? l : null;
}
async function analyze(root, name, readPolicy) {
  const draft = await loadDraft(root, name);
  const { d, rel, base } = draft;
  const prop = await readTree(root, `${rel}/spec`, false);
  const cur = await readTree(root, SPEC, true);
  const roots = [base, cur, prop].filter((t) => t.exists).map((t) => t.claimsRoot);
  if (new Set(roots).size > 1) throw new Fail(1, "claims-root-changed", `claimsRoot differs between base, current and draft (${uniqSorted(roots).join(", ")}); drafts do not move the claims tree`);
  const pc = await declsOf(root, `${rel}/spec`, readPolicy);
  const bc = base.exists ? await declsOf(root, `${rel}/base`, readPolicy) : { exit: 0, findings: [], decls: new Map() };

  const fileSha = (t, p) => t.files.get(p)?.sha256 ?? null;
  // What this draft's own promotions last wrote, unit by unit (`promotions[].claims`: unit -> [said, wrote]). A unit
  // current says exactly as the draft wrote it was moved by the draft itself (a landed draft, edited since): its base
  // is current, so an edit after landing applies instead of clashing with the draft's own landing. Only where the
  // draft proposes something current doesn't say: a promoted, unedited unit stays "same".
  const wrote = new Map();
  const receipts = withStored(join(root, rel), d).promotions;
  for (const pr of receipts) { const units = pr?.claims; if (obj(units)) for (const [k, v] of Object.entries(units)) if (Array.isArray(v)) wrote.set(k, v[1] ?? null); } // the receipt's units, not spec records
  const own = (k, c) => wrote.has(k) && wrote.get(k) === (c ?? null);
  // A file current changed only in units the draft wrote, as it wrote them: its base is current.
  const ownFile = (path) => {
    if (!wrote.size || !cur.files.has(path)) return false;
    const bu = claimUnits(path, base.files.get(path)?.buf ?? null), cu = claimUnits(path, cur.files.get(path).buf);
    return [...new Set([...bu.keys(), ...cu.keys()])].every((k) => (cu.get(k) ?? null) === (bu.get(k) ?? null) || own(k, cu.get(k)));
  };
  const files = uniqSorted([...base.files.keys(), ...cur.files.keys(), ...prop.files.keys()]).filter(isProseOf(base, cur, prop)).map((path) => {
    const c = fileSha(cur, path), p = fileSha(prop, path);
    let b = fileSha(base, path);
    if (b !== c && b !== p && c !== p && ownFile(path)) b = c;
    const ids = uniqSorted([...bc.decls, ...pc.decls].filter(([, x]) => x.file === path).map(([id]) => id));
    let changedIds = ids.filter((id) => bc.decls.get(id)?.textSha256 !== pc.decls.get(id)?.textSha256);
    if (b !== p && !changedIds.length) changedIds = ids; // bytes moved outside any span: every declaration in the file owns it
    return { path, base: b, current: c, proposed: p, merge: merge3(b, c, p), ids: b === p ? [] : changedIds };
  });
  // A file both sides changed merges per declaration when all three graphs load and every side cuts cleanly. A
  // declaration current says exactly as this draft's own landing wrote it takes current's text as its base, one by
  // one (also in a file the draft created): another landing's change to a different § of the same file never makes
  // the draft's edit of its own landed § a clash.
  const ownSpanIn = (path) => wrote.size > 0 && [...claimTexts(path, cur.files.get(path)?.buf ?? null)].some(([k, t]) => own(k, sha(t)));
  const both = files.filter((f) => f.merge === "conflict" && f.current && f.proposed && (f.base || ownSpanIn(f.path)));
  const cc = both.length && bc.exit !== 2 && pc.exit !== 2 ? await declsOf(root, SPEC, readPolicy) : null;
  for (const f of both) {
    if (!cc || cc.exit === 2) continue;
    const cuts = [[base, bc], [cur, cc], [prop, pc]].map(([t, x]) => (t.files.has(f.path) ? cutFile(t.files.get(f.path).buf, x.decls, f.path) : null));
    if (cuts[1] && wrote.size && (cuts[0] || !base.files.has(f.path))) cuts[0] = ownBase(cuts[0], cuts[1], cuts[2], (id, text) => own(`t:${id}`, sha(text.endsWith("\n") ? text : `${text}\n`)));
    const m = cuts.every(Boolean) ? mergeSpans(...cuts) : null;
    if (!m) continue;
    if (m.conflicts) { f.spanConflicts = m.conflicts; continue; }
    const buf = Buffer.from(m.text, "utf8");
    if (sha(buf) === f.current) { f.merge = "same"; continue; }
    Object.assign(f, { merge: "merge", merged: { buf, sha256: sha(buf), ids: m.ids } });
  }
  const landedOpen = landedOpenOf(d, receipts);
  const defaulted = new Set(receipts.flatMap((x) => (Array.isArray(x?.landing?.authority) ? x.landing.authority : [])));
  const records = uniqSorted([base, cur, prop].flatMap((t) => Object.keys(t.manifest?.claims ?? {}))).map((id) => {
    // A record the landing gave `authority: "accepted"` (it had none) reads as the draft's record with that label.
    const p0 = recOf(prop, id), p = canon(p0 && defaulted.has(id) && p0.authority === undefined ? { ...p0, authority: "accepted" } : p0);
    const c0 = recOf(cur, id), c = canon(c0);
    let b = canon(recOf(base, id));
    const listed = landedOpen.get(id) ?? [openIdsOf(recOf(base, id)), []];
    if ((b !== p || landedOpen.get(id)?.[0].length) && p0 && c0 && [p0, c0, recOf(base, id)].some((r) => openIdsOf(r).length)) {
      // The list merges apart from the rest of the record, by its ids; `rec` is the record as promoting writes it.
      const rest = (r) => (r === undefined ? null : canon(withOpenIds(r, [])));
      const pRest = rest(p === canon(p0) ? p0 : { ...p0, authority: "accepted" }), cRest = rest(c0);
      const mine = own(`r:${id}`, sha(canon(withOpenIds(c0, listed[1]))));
      const m = merge3(mine ? cRest : rest(recOf(base, id)), cRest, pRest);
      const rec = withOpenIds(m === "apply" || m === "conflict" ? JSON.parse(pRest) : c0, mergeOpenIds(listed[0], openIdsOf(c0), openIdsOf(p0)));
      const merge = m === "conflict" ? m : canon(rec) === c ? "same" : "apply";
      return { id, merge, rec, base: b && sha(b), current: sha(c), proposed: sha(p) };
    }
    if (b !== c && b !== p && c !== p && own(`r:${id}`, c && sha(c))) b = c;
    return { id, merge: merge3(b, c, p), base: b && sha(b), current: c && sha(c), proposed: p && sha(p) };
  });
  const meta = uniqSorted([base, cur, prop].flatMap((t) => Object.keys(t.manifest ?? {}))).filter((k) => k !== "claims").map((key) => {
    const c = canon(cur.manifest?.[key]), p = canon(prop.manifest?.[key]);
    let b = canon(base.manifest?.[key]);
    if (b !== c && b !== p && c !== p && own(`m:${key}`, c && sha(c))) b = c;
    return { key, merge: merge3(b, c, p) };
  });
  const changed = new Map(); // id → {record, text, files}
  const touch = (id) => changed.get(id) ?? changed.set(id, { id, record: false, text: false, files: [] }).get(id);
  for (const r of records) if (r.merge !== "unchanged") touch(r.id).record = true;
  for (const f of files) for (const id of f.ids) { const t = touch(id); t.files.push(f.path); if (bc.decls.get(id)?.textSha256 !== pc.decls.get(id)?.textSha256) t.text = true; }
  let currentGraph = cc;
  for (const c of changed.values()) {
    const rec = recOf(prop, c.id) ?? recOf(base, c.id);
    c.kind = rec?.kind ?? null; c.baseKind = recOf(base, c.id)?.kind ?? null;
    c.deleted = recOf(prop, c.id) === undefined && !pc.decls.has(c.id);
    c.binding = { recordSha: recOf(prop, c.id) === undefined ? null : sha(canon(recOf(prop, c.id))), textSha256: pc.decls.get(c.id)?.textSha256 ?? null };
    c.code = uniqSorted((rec?.code ?? []).filter((p) => typeof p === "string"));
    c.agreed = rec?.agreed; c.agreedProblem = agreedProblem(rec); c.evidenceLabel = rec?.evidence;
    c.fieldChange = fieldChangeOf(c, recOf(base, c.id), recOf(prop, c.id));
    // A kept draft can have landed before. Compare against what the promotion will replace, not
    // just the original base: an already-landed wording isn't a new behavior change this time.
    const before = recOf(cur, c.id), after = recOf(prop, c.id);
    if (before && after && canonBehavior(before) === canonBehavior(after)) {
      if (c.text) currentGraph ??= await declsOf(root, SPEC, readPolicy);
      c.behaviorUnchanged = !c.text || currentGraph.decls.get(c.id)?.textSha256 === c.binding.textSha256;
      const testsChanged = canon(before.tests) !== canon(after.tests);
      // Who decided what, and which differences are open: facts beside the behavior, with nothing to verify in code.
      c.factsOnly = c.behaviorUnchanged && !testsChanged && canon(before) !== canon(after);
    }
  }
  return { ...draft, prop, cur, pc, bc, files, records, meta, changed };
}

// ---------------------------------------------------------------- evidence
// Recheck one evidence entry against the bytes and revisions now. → [] (valid) or reasons.
async function evidenceProblems(root, g, e, draftRelDir) {
  const out = [];
  if (e.log) {
    const log = await readFileSafe(root, `${draftRelDir}/evidence/objects/${e.log.sha256}`, { secrets: false });
    if (log.state !== "present" || log.sha256 !== e.log.sha256) out.push("retained verification log is missing or corrupt");
  }
  if (e.mode === "doc-only") {
    if (e.inputs.length) out.push("--doc-only evidence takes no implementation inputs");
    return out;
  }
  for (const i of e.inputs) if (i.path === SPEC || i.path.startsWith(`${SPEC}/`) || i.path === ".sova" || secretOf(i.path))
    out.push(`${i.path} is not an allowed implementation evidence path`);
  if (e.mode === "snapshot") {
    if (g.git) out.push("snapshot evidence, but this is now a Git project: record --commit evidence");
    for (const i of e.inputs) if (i.state === "present") {
      const o = await readFileSafe(root, `${draftRelDir}/evidence/objects/${i.sha256}`, { secrets: false });
      if (o.state !== "present" || o.sha256 !== i.sha256) out.push(`retained snapshot of ${i.path} is missing or corrupt`);
    }
  } else {
    if (!g.git) out.push("commit evidence, but this is not a Git project");
    else if (resolveCommit(root, e.commit) !== e.commit) out.push(`commit ${e.commit} no longer exists`);
    else if (!isAncestor(root, e.commit)) out.push(`commit ${e.commit} is not an ancestor of HEAD`);
    else for (const i of e.inputs) {
      const b = blobAt(root, g, e.commit, i.path);
      if (b.state !== i.state || b.sha256 !== i.sha256) out.push(`${i.path} at ${e.commit.slice(0, 12)} is not the recorded bytes`);
    }
  }
  for (const i of e.inputs) {
    const w = await readFileSafe(root, i.path);
    if (w.state !== i.state || w.sha256 !== i.sha256) out.push(`${i.path} in the working tree differs from the verified ${e.mode === "commit" ? "commit" : "snapshot"}`);
  }
  return out;
}
// Latest evidence entry naming the id, and whether it still applies to what the draft now proposes. A chat's
// verification note (`--note`) is never evidence: it binds no implementation.
async function evidenceState(root, a, g, c) {
  const e = [...a.d.evidence].reverse().find((x) => x.mode !== "note" && x.ids.some((y) => y.id === c.id));
  if (!e) return { state: "none", reasons: ["no evidence recorded"] };
  const bound = e.ids.find((y) => y.id === c.id);
  const reasons = [];
  if (bound.recordSha !== c.binding.recordSha) reasons.push("the proposed record changed after evidence was recorded");
  if (bound.textSha256 !== c.binding.textSha256) reasons.push("the proposed prose changed after evidence was recorded");
  const docOnly = e.mode === "doc-only" && docOnlyRefusal(c);
  if (docOnly) reasons.push(`--doc-only evidence does not cover ${docOnly}`);
  if (e.mode !== "doc-only" && !c.deleted && !e.inputs.some((i) => i.state === "present"))
    reasons.push("evidence has no present implementation file");
  for (const p of c.code) if (e.mode !== "doc-only" && !e.inputs.some((i) => i.path === p && (c.deleted || i.state === "present")))
    reasons.push(`mapped code ${p} is not among the evidence inputs as a present file`);
  reasons.push(...(await evidenceProblems(root, g, e, a.rel)));
  return { state: reasons.length ? "stale" : "valid", reasons, recordedAt: e.recordedAt, by: e.by, mode: e.mode, ...(e.commit ? { commit: e.commit } : {}) };
}

// ---------------------------------------------------------------- commands
// Work straight on the default branch in the repository's main checkout: drafts made there stay uncommitted on this
// machine. The drafts folder gets an untracked `.gitignore` of `*`, which ignores itself too, so `git add -A` there
// never stages a draft and the rule is never committed; no Git config changes and no project file is added. A linked
// worktree has its own drafts folder, so its drafts stay ordinary files of its branch. Once written, the rule stays
// if that checkout later moves to another branch. Nothing is written where Git already ignores the drafts. Draft
// folders already tracked there (old drafts) are excepted, so Git never calls them ignored.
// → the rule's path, when written now
async function keepDraftsLocal(root, name) {
  const g = await gitInfo(root);
  if (!g.git) return null;
  const dirs = git(root, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"]);
  const [gitDir, commonDir] = dirs.status === 0 ? dirs.out.trim().split("\n") : [];
  if (!gitDir || !commonDir || realpathSync(gitDir) !== realpathSync(commonDir)) return null;
  const head = git(root, ["symbolic-ref", "-q", "--short", "HEAD"]);
  if (head.status !== 0) return null;
  const has = (b) => git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`]).status === 0;
  const remote = git(root, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"]);
  const fromRemote = remote.status === 0 ? remote.out.trim().replace(/^origin\//, "") : "";
  const main = fromRemote && has(fromRemote) ? fromRemote : has("master") ? "master" : has("main") ? "main" : null;
  if (!main || head.out.trim() !== main) return null;
  const rule = `${DRAFTS}/.gitignore`;
  if (await exists(join(root, rule))) return null;
  if (git(root, ["check-ignore", "-q", "--no-index", "--", `${DRAFTS}/${name}/draft.json`]).status === 0) return null;
  // Draft folders the branch already tracks (old drafts) are let through, so a plain `git add` of one still works.
  const ls = git(root, ["ls-files", "-z", "--", DRAFTS]);
  const tracked = uniqSorted((ls.status === 0 ? ls.out.split("\0") : []).map((f) => f.slice(DRAFTS.length + 1).split("/")[0]).filter((n) => n && NAME_RE.test(n)));
  await writeFile(join(root, rule), "# Drafts made on the default branch in the main checkout stay uncommitted (this file ignores itself too).\n*\n" +
    tracked.map((n) => `!/${n}/\n!/${n}/**\n`).join(""), { flag: "wx" });
  return rule;
}
// The keep-local ignore file of draft `name` (exactly `*`) removed when Git tracks files of that draft again
// (a chat's deliberate `git add -f`). → whether it was removed
async function unkeepTracked(root, name) {
  if (!NAME_RE.test(name)) return false;
  const rule = join(root, DRAFTS, name, ".gitignore");
  let text = null;
  try { text = readFileSync(rule, "utf8"); } catch { return false; }
  if (text !== "*\n") return false;
  if (!(await gitInfo(root)).git) return false;
  const ls = git(root, ["ls-files", "-z", "--", `${DRAFTS}/${name}`]);
  const files = ls.status === 0 ? ls.out.split("\0").filter(Boolean) : [];
  // `git add -f` of the folder stages the ignore file too: it goes from disk all the same (the tool writes no Git
  // state), and Git shows it deleted for the chat's next commit.
  if (!files.some((f) => f !== `${DRAFTS}/${name}/.gitignore`)) return false;
  await rm(rule, { force: true });
  return true;
}
async function cmdNew(root, o) {
  const rel = draftRel(o.name);
  const capture = async () => { const t = await readTree(root, SPEC, true); return { t, print: treePrint(t) }; };
  const a = await capture();
  const summary = (t) => ({ name: o.name, draft: rel, specExisted: t.exists, claimsRoot: t.claimsRoot ?? "claims",
    fileCount: t.files.size, bytes: t.total, treeSha256: sha(treePrint(t)),
    ...(o.all ? { files: [...t.files].map(([path, f]) => ({ path, bytes: f.bytes, sha256: f.sha256 })) } : {}) }); // the per-file list only on request
  if (await exists(join(root, rel))) throw new Fail(1, "name-taken", `${rel} already exists; drafts are never overwritten`, summary(a.t));
  if (!o.write) return { exit: 0, written: false, ...summary(a.t) };
  return withLock(root, async () => {
    await refusePending(root);
    const b = await capture();
    if (a.print !== b.print) throw new Fail(1, "race", "the current spec changed while it was being copied; retry when it is quiet");
    const drafts = await ownDir(root, DRAFTS, true);
    if (await exists(join(drafts, o.name))) throw new Fail(1, "name-taken", `${rel} already exists`);
    const tmpRel = `${DRAFTS}/.new-${randomBytes(6).toString("hex")}`;
    await mkdir(join(root, tmpRel));
    try {
      for (const side of ["base", "spec"]) {
        await mkdir(join(root, tmpRel, side));
        for (const [p, f] of b.t.files) {
          await mkdir(join(root, tmpRel, side, dirname(p)), { recursive: true });
          await writeFile(join(root, tmpRel, side, p), f.buf, { flag: "wx" });
        }
      }
      if (!b.t.exists) { // no current spec: an empty baseline and a starter manifest to author into
        await writeFile(join(root, tmpRel, "spec/manifest.json"), STARTER, { flag: "wx" });
        await mkdir(join(root, tmpRel, "spec/claims"));
      } else await mkdir(join(root, tmpRel, "spec", b.t.claimsRoot), { recursive: true });
      // The code the draft starts from, so `check` can tell code changed since then from prose that did not follow.
      const g = await gitInfo(root), commit = g.git ? resolveCommit(root, "HEAD") : null;
      const d = { format: FORMAT, name: o.name, work: `wk_${randomUUID()}`, createdAt: new Date().toISOString(), ...(o.purpose ? { purpose: o.purpose } : {}),
        base: { specExisted: b.t.exists, claimsRoot: b.t.claimsRoot ?? "claims", files: Object.fromEntries([...b.t.files].map(([p, f]) => [p, f.sha256])), ...(commit ? { commit } : {}) },
        evidence: [], promotions: [] };
      await writeFile(join(root, tmpRel, "draft.json"), JSON.stringify(d, null, 2) + "\n", { flag: "wx" });
      if (await exists(join(drafts, o.name))) throw new Fail(1, "name-taken", `${rel} already exists`);
      await rename(join(root, tmpRel), join(drafts, o.name));
    } catch (e) { await rm(join(root, tmpRel), { recursive: true, force: true }); throw e; }
    const local = await keepDraftsLocal(root, o.name).catch(() => null);
    return { exit: 0, written: true, ...summary(b.t), edit: `${rel}/spec`, ...(local ? { localRule: local } : {}) };
  });
}

async function statusOut(root, a) {
  const g = await gitInfo(root);
  const ids = [];
  for (const c of [...a.changed.values()].sort((x, y) => (x.id < y.id ? -1 : 1))) {
    const rec = a.records.find((r) => r.id === c.id);
    const conflict = (rec && rec.merge === "conflict") || a.files.some((f) => c.files.includes(f.path) && f.merge === "conflict");
    const promoted = (!rec || ["same", "unchanged"].includes(rec.merge)) && a.files.filter((f) => c.files.includes(f.path)).every((f) => f.merge === "same");
    ids.push({ id: c.id, kind: c.kind, change: c.deleted ? "deleted" : !a.bc.decls.has(c.id) && !recOf(a.base, c.id) ? "added" : "modified",
      record: c.record, prose: c.text, files: c.files, current: promoted ? "already-current" : conflict ? "conflict" : "pending",
      evidence: await evidenceState(root, a, g, c) });
  }
  const undeclared = a.files.filter((f) => f.merge !== "unchanged" && !f.ids.length).map((f) => f.path);
  return {
    name: a.d.name, draft: a.rel, purpose: a.d.purpose ?? null, createdAt: a.d.createdAt, git: g.git,
    proposedGraph: { exit: a.pc.exit, errors: a.pc.findings.filter((f) => f.severity === "error") },
    ids, undeclaredFiles: undeclared,
    meta: a.meta.filter((m) => m.merge !== "unchanged"),
    files: a.files.filter((f) => f.merge !== "unchanged" || f.base !== f.current).map(({ merged, ...f }) => (merged ? { ...f, merged: merged.sha256 } : f)),
    currentMoved: a.files.filter((f) => f.base !== f.current).map((f) => f.path).concat(a.records.filter((r) => r.base !== r.current).map((r) => r.id)),
    promotions: a.d.promotions,
  };
}
async function cmdStatus(root, o) {
  const s = await statusOut(root, await analyze(root, o.name));
  // Landed by Sova's merge queue and unchanged since (landedAsIs, as `drafts` reads it): every id is current where it
  // landed, whatever this folder's own spec says.
  const landedAt = await landedAsIs(root, o.name, (await loadDraft(root, o.name)).d);
  if (landedAt) {
    for (const i of s.ids) i.current = "already-current";
    s.landed = { target: typeof landedAt.target === "string" ? landedAt.target : null, commit: landedAt.commit };
  }
  const conflicts = s.ids.filter((i) => i.current === "conflict").length + s.files.filter((f) => f.merge === "conflict").length;
  return { exit: conflicts || s.proposedGraph.exit === 2 ? 1 : 0, ...s };
}

// Line diff (LCS) for review; big files fall back to "differ".
function lineDiff(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  if (x.length * y.length > 4e6) return ["(files differ; too large for an inline diff)"];
  const n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) { out.push(`  ${x[i]}`); i++; j++; }
    else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) out.push(`- ${x[i++]}`);
    else out.push(`+ ${y[j++]}`);
  }
  // keep 2 lines of context around changes
  const keep = out.map((l, k) => out.slice(Math.max(0, k - 2), k + 3).some((z) => z[0] !== " "));
  return out.flatMap((l, k) => (keep[k] ? [l] : k > 0 && keep[k - 1] ? ["  …"] : []));
}
async function cmdDiff(root, o) {
  const a = await analyze(root, o.name);
  const against = o.against ?? "base", left = against === "base" ? a.base : a.cur;
  const text = (t, p) => t.files.get(p)?.buf.toString("utf8") ?? "";
  const files = a.files.filter((f) => f[against] !== f.proposed).map((f) => ({ path: f.path, [against]: f[against], proposed: f.proposed, ids: f.ids, diff: lineDiff(text(left, f.path), text(a.prop, f.path)) }));
  const records = a.records.filter((r) => r[against] !== r.proposed).map((r) => ({ id: r.id, diff: lineDiff(JSON.stringify(recOf(left, r.id) ?? null, null, 2), JSON.stringify(recOf(a.prop, r.id) ?? null, null, 2)) }));
  const meta = a.meta.map((m) => m.key).filter((k) => canon(left.manifest?.[k]) !== canon(a.prop.manifest?.[k]))
    .map((key) => ({ key, diff: lineDiff(JSON.stringify(left.manifest?.[key] ?? null, null, 2), JSON.stringify(a.prop.manifest?.[key] ?? null, null, 2)) }));
  return { exit: 0, name: o.name, against, files, records, meta };
}

// ---------------------------------------------------------------- the first wording, and what changed since
// The agreed list, the first wording and the worker reports kept out of Git (never committed, never uncommitted files):
// an untracked `.gitignore` in the draft's folder that ignores itself too. Nothing where Git ignores them already; an
// ignore file that is there is left as it is. → {localRule: path} | {localRuleLeft: path} (there, and it doesn't ignore them) | {}
async function keepBesideLocal(root, name) {
  if (!(await gitInfo(root)).git) return {};
  const rel = draftRel(name), rule = `${rel}/.gitignore`;
  if ([AGREED_FILE, `${FIRST_WORDING_DIR}/x`, `${REPORTS_DIR}/x`].every((p) => git(root, ["check-ignore", "-q", "--no-index", "--", `${rel}/${p}`]).status === 0)) return {};
  try {
    await writeFile(join(root, rule), `# Kept beside the draft, never committed (this file ignores itself too).\n/.gitignore\n/${AGREED_FILE}\n/${FIRST_WORDING_DIR}/\n/${REPORTS_DIR}/\n`, { flag: "wx" });
    return { localRule: rule };
  } catch (e) { if (e.code === "EEXIST") return { localRuleLeft: rule }; throw e; }
}
async function cmdFirstWording(root, o) {
  const rel = draftRel(o.name), at = `${rel}/${FIRST_WORDING_DIR}`;
  // The claim and record files that hold a promise the draft adds or changes, as the draft has them now.
  const survey = async () => {
    await loadDraft(root, o.name);
    const tree = await readTree(root, `${rel}/spec`, false);
    const { promises, problems } = changedPromises(join(root, rel)), held = promises.filter((p) => p.state !== "removed"), files = new Set();
    for (const { file } of held) for (const f of [file, tree.layout === 2 ? file.replace(/\.md$/, ".json") : ROOT_FILE]) if (tree.files.has(f)) files.add(f);
    return { tree, ids: held.map((p) => p.id), files: uniqSorted([...files]), problems };
  };
  const show = (s) => ({ name: o.name, draft: rel, firstWording: at, ids: s.ids, files: s.files, ...(s.problems.length ? { problems: s.problems } : {}) });
  const refuse = async (s, extra) => {
    if (await exists(join(root, at))) throw new Fail(1, "first-wording-exists", `${at} is already there: the first wording is saved once, and never overwritten or added to`, { written: false, ...show(s), ...extra, ...listToShow(join(root, rel)) });
    if (!s.files.length) throw new Fail(1, "nothing-to-save", `draft ${o.name} adds or changes no promise yet: write its promises first`, { written: false, ...show(s), ...extra });
  };
  if (!o.write) { const s = await survey(); await refuse(s, {}); return { exit: 0, written: false, ...show(s) }; }
  await survey(); // a draft that can't be read is refused before anything is written
  return withLock(root, async () => {
    await refusePending(root);
    const s = await survey(), local = await keepBesideLocal(root, o.name).catch(() => ({}));
    await refuse(s, local);
    const tmp = join(root, DRAFTS, `.first-wording-${randomBytes(6).toString("hex")}`); // outside the draft: a crash leaves nothing in it
    try {
      for (const f of s.files) { await mkdir(join(tmp, dirname(f)), { recursive: true }); await writeFile(join(tmp, f), s.tree.files.get(f).buf, { flag: "wx" }); }
      await rename(tmp, join(root, at));
    } catch (e) { await rm(tmp, { recursive: true, force: true }); throw e; }
    return { exit: 0, written: true, ...show(s), ...local, ...listToShow(join(root, rel)) };
  });
}
// The agreed list whole, for the chat to show the user before any code. → {agreed} | {} (the draft has none)
const SHOW_LIST = "Show this list to the user in a message now, before any code.";
function listToShow(dir) {
  const a = readAgreed(dir);
  if (a.state === "ok" && !a.text.trim()) return { agreed: { state: "empty", message: `${AGREED_FILE} is empty: write the agreed list in it, then show it to the user.` } };
  return a.state === "none" ? {} : { agreed: a.state === "ok" ? { state: "ok", show: SHOW_LIST, text: a.text } : { state: "unreadable", message: `The agreed list can't be read: ${a.why}.` } };
}

const proseDiff = (from, to) => {
  const [a, b] = [from, to].map((t) => t.replace(/\n$/, ""));
  return a === b ? [] : !a ? b.split("\n").map((l) => `+ ${l}`) : !b ? a.split("\n").map((l) => `- ${l}`) : lineDiff(a, b);
};
async function cmdReworded(root, o) {
  await loadDraft(root, o.name);
  await readTree(root, `${draftRel(o.name)}/spec`, false);
  const dir = join(root, draftRel(o.name)), at = join(dir, FIRST_WORDING_DIR);
  const st = await lstat(at).catch((e) => (e.code === "ENOENT" ? null : { isDirectory: () => false }));
  let saved = false, message = "No first wording was saved for this draft, so what was reworded since can't be told.";
  if (st) try { if (!st.isDirectory()) throw new Error("it is not a folder"); saved = (await readdir(at)).length > 0; message = saved ? null : "The first wording holds no file, so what was reworded since can't be told."; }
    catch (e) { message = `The first wording can't be read (${e.code ?? e.message}), so what was reworded since can't be told.`; }
  const { promises: compared, problems } = rewordedPromises(dir, saved), counts = {}, replies = agreedReplies(dir);
  const promises = compared.map(({ from, to, decisions, ...p }) => ({ ...p, ...(from === undefined ? {} : { diff: proseDiff(from, to) }), ...(decisions ? { decisions } : {}) }));
  for (const p of promises) counts[p.state] = (counts[p.state] ?? 0) + 1;
  return { exit: 0, name: o.name, draft: draftRel(o.name), firstWording: saved ? "saved" : st ? "unreadable" : "none", ...(message ? { message } : {}), counts,
    // Before the promises: whoever keeps only the start of a long answer has the list and its replies, and whether they can be read.
    agreed: replies.agreed, promises, ...(problems.length ? { problems } : {}), findings: replies.findings };
}
// The agreed list with the chat's own words behind each line. It says what is there, never whether it agrees, except
// flagging a You accepted line its message was typed before the choice it cites was shown.
function agreedReplies(dir) {
  const a = readAgreed(dir);
  if (a.state === "none") {
    // Its chat is about to write one: what the user has said so far, when the runtime says which chat this is.
    const none = `This draft has no agreed list (${AGREED_FILE})`, chat = /^pi-session:([^\s#]+)#[^\s#]+$/.exec((process.env[SOURCE_ENV] ?? "").trim())?.[1];
    if (!chat) return { findings: [], agreed: { state: "none", message: `${none}, and I can't tell which chat this is (${SOURCE_ENV} names none), so the user's messages aren't listed.` } };
    const { chatState, why, unlisted, leftOut } = repliesOf([], chatFile(chat));
    return { findings: [], agreed: { state: "none", chat, chatState, message: `${none}${why ? `; ${why}` : ""}.`, unlisted, ...leftOutOf(leftOut) } };
  }
  if (a.state === "unreadable") return { findings: [], agreed: { state: "unreadable", message: `The agreed list can't be read: ${a.why}.` } };
  const parsed = a.sections?.length ? a.sections : [{ chat: a.chat, lines: a.lines }];
  const read = repliesOfSections(parsed, (chat) => (chat ? chatFile(chat) : { missing: "the list names no chat its message ids are in" }));
  const sections = read.map((r) => {
    const message = r.why ? `${r.why[0].toUpperCase()}${r.why.slice(1)}.` : r.lines.length ? undefined : "The list holds no numbered line (- A1. …).";
    return {
      chat: r.chat, chatState: r.chatState, ...(r.why ? { why: r.why } : {}), ...(message ? { message } : {}),
      lines: r.lines, unlisted: r.unlisted, ...leftOutOf(r.leftOut), early: r.early,
    };
  });
  const findings = sections.flatMap((s) => (s.early ?? []).map((x) => ({
    severity: "warn", code: "agreed-typed-before-shown", id: x.line, source: x.id,
    message: `${x.line} (${x.id}): typed before this was shown (typed ${x.typedAt}, ${x.what} shown ${x.shownAt})`,
  })));
  for (const { at } of a.lone) findings.push({ severity: "warn", code: "agreed-quote-unpaired", id: at,
    message: `${at}: a quote mark there pairs with none, so where a quote ends can't be told. Write the quote on one line and close it.` });
  if (a.taken.length) findings.push({ severity: "warn", code: "agreed-line-quoted", id: a.taken.join(", "), message: takenWords(a.taken) });
  const one = sections.length === 1, lines = sections.flatMap((s) => s.lines);
  const readable = sections.filter((s) => s.chatState === "found");
  const chatState = one ? sections[0].chatState : readable.length ? "found" : sections.some((s) => s.chatState === "unreadable") ? "unreadable" : "not-found";
  const unlisted = one ? sections[0].unlisted : sections.flatMap((s) => (s.chatState === "found" ? s.unlisted.map((u) => ({ chat: s.chat, ...u })) : []));
  return {
    findings,
    agreed: {
      state: "ok", chat: a.chat, chatState,
      ...(one && sections[0].message ? { message: sections[0].message } : {}),
      lines, unlisted,
      ...(one ? leftOutOf(read[0].leftOut) : {}),
      sections,
    },
  };
}
function chatFile(chat) {
  const { file, at } = findSession(chat);
  return file ? { file } : at.problem ? { unreadable: at.problem } : { missing: "no saved conversation of that chat was found" };
}
const leftOutOf = (x) => (x ? { unlistedLeftOut: { ...x, message: `${x.count} message${x.count === 1 ? " is" : "s are"} left out ${x.afterFirst ? "between the first and the newest ones" : "before these, the newest"}.` } } : {});

// Words that never make a phrase on their own ("the count", "is shown" say nothing about one claim).
const STOP = new Set(("a an and are as at be been but by can each for from has have if in into is it its no not of on or so such " +
  "than that the their them then there these they this those to was were when where which while who will with without you your " +
  "one two all any only also its it's own every more most other same does do done still").split(" "));
const words = (text) => text.split("\n").filter((l) => !/^#{1,2}\s+§/.test(l)).join("\n").toLowerCase()
  .replace(/§[^\s)]*/g, " ").match(/[a-z0-9][a-z0-9'-]*/g) ?? [];
// Two- and three-word phrases with no stopword and at least one word of four letters or more.
function phrases(text) {
  const w = words(text), out = new Set();
  for (let n = 2; n <= 3; n++) for (let i = 0; i + n <= w.length; i++) {
    const g = w.slice(i, i + n);
    if (g.every((x) => !STOP.has(x) && x.length > 1 && !x.includes("'") && !/^\d+$/.test(x)) && g.some((x) => x.length >= 4)) out.add(g.join(" "));
  }
  return out;
}
const MAX_ELSEWHERE = 5, MAX_REMOVED = 30;
// Quantities: a number with a comparator or a unit ("≥80%", "90%", "20s", "480px"). A bare number says too little.
const tokens = (text) => text.split("\n").filter((l) => !/^#{1,2}\s+§/.test(l)).join("\n").toLowerCase()
  .replace(/§[^\s)]*/g, " ").match(/[≥≤<>~±]?\d+(?:\.\d+)?(?:%|px|ms|s\b|min\b|kb\b|mb\b|x\b)?|[a-z][a-z0-9'-]*/g) ?? [];
const isQuantity = (t) => /\d/.test(t) && /^[≥≤<>~±]|[^\d.]$/.test(t);
const QTY_WINDOW = 8, RARE_SHARE = 0.1;
// The content words within QTY_WINDOW tokens of each occurrence of a quantity.
function nearWords(toks, qty) {
  const out = new Set();
  toks.forEach((t, i) => {
    if (t !== qty) return;
    for (const w of toks.slice(Math.max(0, i - QTY_WINDOW), i + QTY_WINDOW + 1)) if (w.length >= 4 && !STOP.has(w) && !/\d/.test(w)) out.add(w);
  });
  return out;
}
const declText = (tree, d) => d && tree.files.get(d.file) ? tree.files.get(d.file).buf.toString("utf8").split(/\r?\n/).slice(d.lines[0] - 1, d.lines[1]).join("\n") + "\n" : null;

// Drift a draft can carry unnoticed: (1) a phrase it removed from one § that other § still say (the same fact written
// twice, edited once); (2) code changed since the draft's base commit under a § whose prose the draft left as it was.
async function drift(root, a, g, baseRev) {
  const removedElsewhere = [], cited = new Map(); // § cited on a line the draft changed → the § whose text changed
  const texts = new Map([...a.pc.decls].map(([id, d]) => [id, declText(a.prop, d)]));
  const grams = new Map([...texts].map(([id, t]) => [id, phrases(t ?? "")]));
  const toks = new Map([...texts].map(([id, t]) => [id, tokens(t ?? "")]));
  // A word ties two quantities together only if it is rare in the spec (in at most RARE_SHARE of the §).
  const df = new Map();
  for (const ts of toks.values()) for (const w of new Set(ts)) df.set(w, (df.get(w) ?? 0) + 1);
  const rare = (w) => (df.get(w) ?? 0) <= Math.max(2, RARE_SHARE * toks.size);
  for (const [id, d] of [...a.pc.decls].sort(([x], [y]) => (x < y ? -1 : 1))) {
    const b = a.bc.decls.get(id);
    if (!b || b.textSha256 === d.textSha256) continue;
    const [was, now] = [declText(a.base, b) ?? "", texts.get(id) ?? ""].map((t) => t.split("\n"));
    const edited = [...was.filter((l) => !now.includes(l)), ...now.filter((l) => !was.includes(l))];
    for (const c of edited.join("\n").match(new RegExp(ID_RE.source.slice(1, -1), "g")) ?? []) if (c !== id) cited.set(c, uniqSorted([...(cited.get(c) ?? []), id]));
    const gone = [...phrases(declText(a.base, b) ?? "")].filter((p) => !grams.get(id).has(p));
    const kept = [];
    for (const phrase of gone.sort((x, y) => x.split(" ").length - y.split(" ").length || (x < y ? -1 : 1))) {
      if (kept.some((k) => phrase.includes(k.phrase))) continue; // a longer phrase around one already reported
      const alsoIn = [...grams].filter(([o, gs]) => o !== id && gs.has(phrase)).map(([o]) => o).sort();
      if (alsoIn.length && alsoIn.length <= MAX_ELSEWHERE) kept.push({ id, phrase, alsoIn });
    }
    // A quantity the draft removed ("≥80%" → "≥90%") that another § still states about the same thing: the same
    // quantity with a rare content word in common near it, one for a comparison ("≥80%"), two for a bare unit
    // ("80%"), so the context meter's "80%" never matches a usage meter's.
    const wasToks = tokens(declText(a.base, b) ?? ""), nowToks = new Set(toks.get(id));
    for (const qty of uniqSorted(wasToks.filter((t) => isQuantity(t) && !nowToks.has(t)))) {
      const near = nearWords(wasToks, qty);
      const hits = [...toks].filter(([o, ts]) => o !== id && ts.includes(qty))
        .map(([o, ts]) => ({ o, shared: [...nearWords(ts, qty)].filter((w) => near.has(w) && rare(w)) }))
        .filter((h) => h.shared.length >= (/^[≥≤<>]/.test(qty) ? 1 : 2));
      if (hits.length && hits.length <= MAX_ELSEWHERE)
        kept.push({ id, phrase: qty, alsoIn: hits.map((h) => h.o).sort(), near: uniqSorted(hits.flatMap((h) => h.shared)) });
    }
    removedElsewhere.push(...kept);
  }
  let base = null, proseUnchanged = [];
  const rev = baseRev ?? a.d.base.commit;
  if (g.git && rev) {
    base = resolveCommit(root, rev);
    if (!base) throw new Fail(1, "bad-rev", `--base ${rev} does not name a commit`);
    refuseGitFilters(root, base);
    const diff = git(root, ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", "--relative", base, "--", "."]);
    const others = git(root, ["ls-files", "-z", "--others", "--exclude-standard", "--", "."]);
    if (diff.status !== 0 || others.status !== 0) throw new Fail(2, "git-failed", `git diff/ls-files: ${(diff.err || others.err || "").trim()}`);
    const changed = new Set([...diff.out.split("\0"), ...others.out.split("\0")].filter((p) => p && !(p === SPEC || p.startsWith(`${SPEC}/`))));
    for (const [id, d] of [...a.pc.decls].sort(([x], [y]) => (x < y ? -1 : 1))) {
      const b = a.bc.decls.get(id);
      if (!b || b.textSha256 !== d.textSha256) continue;
      const files = uniqSorted((recOf(a.prop, id)?.code ?? []).filter((p) => typeof p === "string" && changed.has(normRel(p))));
      if (files.length) proseUnchanged.push({ id, files, ...(cited.has(id) ? { citedBy: cited.get(id) } : {}) });
    }
    proseUnchanged.sort((x, y) => (y.citedBy ? 1 : 0) - (x.citedBy ? 1 : 0));
  }
  return { base, removedElsewhere: removedElsewhere.slice(0, MAX_REMOVED), proseUnchanged };
}

// An agreed record's prose changed under the `agreed` current has: the numbers and backticked tokens that came or went,
// current's prose against the draft's (the words that `agreed` was kept for).
// A rewording that changes neither says nothing. → note | null
const bodyOf = (t) => (t ?? "").split("\n").filter((l) => !/^#{1,2}\s+§/.test(l)).join("\n");
const exactTokens = (t) => new Set([...tokens(t).filter((x) => /\d/.test(x)), ...(bodyOf(t).match(/`[^`\n]+`/g) ?? [])]);
function agreedKeptOnChange(a, id, was, curDecls) {
  const [before, after] = [declText(a.cur, curDecls.get(id)), declText(a.prop, a.pc.decls.get(id))].map((t) => exactTokens(t ?? ""));
  const removed = [...before].filter((x) => !after.has(x)), added = [...after].filter((x) => !before.has(x));
  if (!removed.length && !added.length) return null;
  const by = obj(was) ? `${was.by} at ${was.at}` : JSON.stringify(was);
  return { code: "agreed-kept-on-change", id, agreed: was, removed, added,
    message: `${id}'s prose changed (${[...removed.map((x) => `-${x}`), ...added.map((x) => `+${x}`)].join(", ")}) but it keeps agreed ${by}: if the meaning changed, that agreement doesn't cover it; stamp the go-ahead that did with \`agree\`` };
}
const removedText = (r) => `the draft removed "${r.phrase}" from ${r.id}, but ${r.alsoIn.join(", ")} still say${r.alsoIn.length === 1 ? "s" : ""} it${r.near ? ` (near ${r.near.join(", ")})` : ""}: read them; if the fact changed, change it there too (each is a foreign §)`;
// Declarations a draft takes over the size cap, or grows while over it: [{id, file, bytes, cap, was?}]. `base` is the
// core's check on the draft's base (null: none, so every over-cap declaration counts), `spec` on the draft. Sizes are
// claim-file prose only (check's `bytes`), so either record layout gives the same answer. `only`: just these ids.
function overCap(base, spec, only) {
  const cap = spec?.counts?.cap;
  if (!Number.isSafeInteger(cap)) return { introduced: [], preexisting: 0 };
  // base: the core's check JSON (declarations[]) or declsOf's (a decls Map), whichever the caller has.
  const was = new Map(base?.decls instanceof Map ? [...base.decls].map(([id, x]) => [id, x.bytes]) : (base?.declarations ?? []).map((x) => [x.id, x.bytes]));
  const introduced = [];
  let preexisting = 0;
  for (const x of spec.declarations ?? []) {
    if (!(x.bytes > cap) || (only && !only.has(x.id))) continue;
    const before = was.get(x.id);
    if (base && Number.isSafeInteger(before) && before > cap && x.bytes <= before) { preexisting++; continue; }
    introduced.push({ id: x.id, file: x.file, bytes: x.bytes, cap, ...(Number.isSafeInteger(before) ? { was: before } : {}) });
  }
  return { introduced, preexisting };
}
const overCapText = (x) => `${x.id} is ${x.bytes} B of prose${x.was === undefined ? "" : ` (was ${x.was} B)`}, over the ${x.cap} B cap: split it by topic into sibling H2s declared right after it, the old § keeping a short summary that requires them and ends in one line per part, "- §part — <its heading>"`;
const overCapFinding = (x) => ({ severity: "warn", code: "declaration-over-cap", id: x.id, file: x.file, bytes: x.bytes, cap: x.cap, ...(x.was === undefined ? {} : { was: x.was }), message: overCapText(x) });

const citedText = (r, base) => `the draft edited a line of ${r.citedBy.join(", ")} that cites ${r.id}, and ${r.files.join(", ")} changed since ${base.slice(0, 12)}, but ${r.id}'s prose is as it was: read it; if what it says changed, edit it in this draft (it is a foreign §)`;

async function cmdCheck(root, o) {
  const { rel, d } = await loadDraft(root, o.name), g = await gitInfo(root);
  const j = await runCore(root, `${rel}/spec`, o.readPolicy);
  const findings = [];
  let a = null;
  try { if (j.exit !== 2) a = await analyze(root, o.name, o.readPolicy); } catch (e) {
    if (!(e instanceof Fail) || e.exit === 2) throw e;
    findings.push({ severity: "note", code: "drift-skipped", message: `drift checks skipped: ${e.message}` });
  }
  const dr = a && a.bc.exit !== 2 ? await drift(root, a, g, o.base) : null;
  for (const r of dr?.removedElsewhere ?? [])
    findings.push({ severity: "warn", code: "removed-phrase-elsewhere", id: r.id, message: removedText(r) });
  for (const r of dr?.proseUnchanged ?? [])
    findings.push(r.citedBy
      ? { severity: "warn", code: "cited-prose-unchanged", id: r.id, message: citedText(r, dr.base) }
      : { severity: "note", code: "code-changed-prose-unchanged", id: r.id, message: `${r.files.join(", ")} changed since ${dr.base.slice(0, 12)} and the draft leaves ${r.id}'s prose as it was: read it; if what it says changed, edit it in this draft` });
  if (dr && !dr.base && g.git) findings.push({ severity: "note", code: "drift-base-unknown", message: "the draft records no base commit (made before drafts recorded one): pass --base REV to check code changed since then" });
  // Evidence that names a commit this line no longer has (a rebase after evidence): the record's claim is orphaned.
  const evidenceNotAncestor = [];
  const latest = new Map();
  for (const e of d.evidence) for (const i of e.ids) latest.set(i.id, e);
  if (g.git) for (const e of d.evidence) if (e.mode === "commit") {
    const activeIds = e.ids.filter((i) => latest.get(i.id) === e).map((i) => i.id);
    if (!activeIds.length) continue;
    const why = resolveCommit(root, e.commit) !== e.commit ? "missing" : !isAncestor(root, e.commit) ? "not-ancestor" : null;
    if (!why) continue;
    const x = evidenceNotAncestor.find((y) => y.commit === e.commit) ?? (evidenceNotAncestor.push({ commit: e.commit, reason: why, ids: [] }), evidenceNotAncestor.at(-1));
    x.ids = uniqSorted([...x.ids, ...activeIds]);
  }
  for (const x of evidenceNotAncestor)
    findings.push({ severity: "warn", code: "evidence-not-ancestor", message: `evidence commit ${x.commit.slice(0, 12)} (${x.ids.join(", ")}) is ${x.reason === "missing" ? "gone" : "not an ancestor of HEAD"}: a rebase after evidence orphans it; merge instead, and re-record evidence against the commit HEAD has` });
  const exit = Math.max(j.exit, findings.some((f) => f.severity === "warn") ? 1 : 0);
  // What the draft introduced, apart from what its base already had: the base's findings are counted by code, not repeated.
  const base = a ? (a.bc.exit !== 2 ? a.bc : null) : d.base.specExisted ? await runCore(root, `${rel}/base`, o.readPolicy).then((x) => (x.exit !== 2 ? x : null), () => null) : null;
  const local = (x) => String(x ?? "").split(`${rel}/base/`).join("").split(`${rel}/spec/`).join("");
  const fKey = (f) => [f.code, f.id, local(f.message)].map(local).join("\0"), tKey = (f) => [f.id, f.reason, f.of].join("\0");
  const had = new Set((base?.findings ?? []).map(fKey)), hadT = new Set((base?.frontier ?? []).map(tKey));
  const introduced = j.findings.filter((f) => !had.has(fKey(f))), old = j.findings.filter((f) => had.has(fKey(f)));
  const preexisting = {};
  for (const f of old) preexisting[f.code] = (preexisting[f.code] ?? 0) + 1;
  // The size cap warns, never changes the exit: only what the draft took over the cap or grew there is listed.
  const size = overCap(base, j);
  introduced.push(...size.introduced.map(overCapFinding));
  if (size.preexisting) preexisting["declaration-over-cap"] = size.preexisting;
  const frontier = j.frontier ?? [], newFrontier = frontier.filter((f) => !hadT.has(tKey(f)));
  return { exit, name: o.name, spec: `${rel}/spec`, counts: j.counts, introduced, preexisting,
    coreFindings: o.all ? [...j.findings, ...overCap(null, j).introduced.map(overCapFinding)] : introduced, frontier: o.all ? frontier : newFrontier,
    ...(o.all ? {} : { omitted: { coreFindings: old.length + size.preexisting, frontier: frontier.length - newFrontier.length, all: `check ${o.name} --all lists them` } }),
    drift: dr, evidenceNotAncestor, findings };
}

async function cmdEvidence(root, o) {
  const build = async () => {
    const a = await analyze(root, o.name), g = await gitInfo(root);
    const targets = uniqSorted(o.id).map((id) => {
      const c = a.changed.get(id);
      if (!c) throw new Fail(1, "not-changed", `${id} is not changed by draft ${o.name}; evidence binds to a proposed change`);
      return c;
    });
    // The chat's own note on what it verified: bound to the record and prose as they are, no implementation.
    if (o.note) return { a, targets, inputs: [], commit: undefined, log: undefined };
    if (o["doc-only"]) {
      const bad = targets.filter((c) => docOnlyRefusal(c)), bundled = bad.filter((c) => docOnlyRefusal(c) === bundledOf(c));
      if (bundled.length) throw new Fail(1, "doc-only-bundled", `--doc-only covers a change to ${FIELD_KEYS.join("/")} alone; ${bundled.map((c) => `${c.id} (${docOnlyRefusal(c)})`).join(", ")} — record --commit or --snapshot evidence, or split the field change into its own draft`);
      if (bad.length) throw new Fail(1, "doc-only-refused", `--doc-only covers only ${[...DOC_ONLY_KINDS].join("/")} kinds, agreed ${[...AGREED_KINDS].join("/")} records with no code, and ${FIELD_KEYS.join("/")}-only changes, not ${bad.map((c) => `${c.id} (${docOnlyRefusal(c)})`).join(", ")}`);
    }
    const malformed = targets.filter((c) => !c.deleted && c.agreedProblem);
    if (malformed.length) throw new Fail(1, "agreed-invalid", malformed.map((c) => `${c.id}: ${c.agreedProblem}`).join("; "));
    if (o.snapshot && g.git) throw new Fail(1, "git-requires-commit", "this is a Git project: name the implementation commit with --commit REV (commit the code first: the go-ahead covers it); only where the user said not to commit, leave evidence pending and say so");
    if (o.commit !== undefined && !g.git) throw new Fail(1, "not-git", "this is not a Git project: use --snapshot to retain the implementation bytes");
    const paths = o["doc-only"] ? [] : uniqSorted([...targets.flatMap((c) => c.code), ...o.path]);
    const inputs = [];
    for (const raw of paths) {
      const p = normRel(raw);
      if (!p || p !== raw) throw new Fail(2, "path-refused", `${raw}: evidence paths are plain project-relative paths`);
      if (p === SPEC || p.startsWith(`${SPEC}/`) || p === ".sova") throw new Fail(1, "path-refused", `${p}: spec files are documentation, not implementation evidence`);
      const r = await readFileSafe(root, p);
      if (r.state === "refused") throw new Fail(1, "path-refused", `${p}: ${r.why}`);
      inputs.push({ path: p, state: r.state, ...(r.state === "present" ? { sha256: r.sha256, bytes: r.bytes, buf: r.buf } : {}) });
    }
    for (const c of targets) if (!o["doc-only"] && !c.deleted) {
      const missing = c.code.filter((p) => !inputs.some((i) => i.path === p && i.state === "present"));
      if (missing.length) throw new Fail(1, "evidence-code-missing", `${c.id} maps ${missing.join(", ")}, which does not exist; every mapped code path must be present (--path cannot stand in for it)`);
      if (!inputs.some((i) => i.state === "present")) throw new Fail(1, "evidence-no-code", `${c.id} maps no present implementation file; map it in the draft record's code or pass --path`);
    }
    let commit;
    if (o.commit !== undefined) {
      commit = resolveCommit(root, o.commit);
      if (!commit) throw new Fail(1, "commit-missing", `${o.commit} is not an existing commit`);
      if (!isAncestor(root, commit)) throw new Fail(1, "commit-not-ancestor", `${commit} is not an ancestor of HEAD; promote only implementation that is committed on this line`);
      const bad = [];
      for (const i of inputs) { const b = blobAt(root, g, commit, i.path); if (b.state !== i.state || b.sha256 !== i.sha256) bad.push(i.path); }
      if (bad.length) throw new Fail(1, "input-uncommitted", `the working tree differs from ${commit.slice(0, 12)} for ${bad.join(", ")}: commit the implementation (only it) and name that commit`);
    }
    let log;
    if (o.log !== undefined) {
      const abs = resolve(o.log), rel = abs.split("\\").join("/").replace(/^\/+/, "");
      const r = await readFileSafe(resolve("/"), rel);
      if (r.state !== "present") throw new Fail(1, "log-refused", `--log ${o.log}: ${r.why}`);
      log = r;
    }
    return { a, targets, inputs, commit, log };
  };
  const show = ({ targets, inputs, commit, log }) => ({ name: o.name, mode: o.note ? "note" : o.commit !== undefined ? "commit" : o.snapshot ? "snapshot" : "doc-only",
    ids: targets.map((c) => ({ id: c.id, kind: c.kind, deleted: c.deleted, ...c.binding })), ...(commit ? { commit } : {}),
    ...(o.test?.length ? { tests: uniqSorted(o.test) } : {}),
    inputs: inputs.map(({ buf, ...i }) => i), ...(log ? { log: { sha256: log.sha256, bytes: log.bytes } } : {}) });
  const first = await build();
  if (!o.write) return { exit: 0, written: false, ...show(first) };
  return withLock(root, async () => {
    await refusePending(root);
    const now = await build();
    if (JSON.stringify(show(now)) !== JSON.stringify(show(first))) throw new Fail(1, "race", "the draft or inputs changed while evidence was prepared; retry");
    const entry = { recordedAt: new Date().toISOString(), by: o.by, verification: o.verification, ...show(now) };
    delete entry.name;
    if (o.snapshot || now.log) {
      const objs = await ownDir(root, `${now.a.rel}/evidence/objects`, true);
      for (const x of [...(o.snapshot ? now.inputs.filter((i) => i.state === "present") : []), ...(now.log ? [now.log] : [])])
        if (!(await writeNew(objs, x.sha256, x.buf)) && (await readOpen(join(objs, x.sha256))).sha256 !== x.sha256) throw new Fail(2, "object-corrupt", `evidence/objects/${x.sha256} exists with other bytes`);
    }
    const cur = await loadDraft(root, o.name);
    if (cur.sha !== now.a.sha) throw new Fail(1, "race", "draft.json changed concurrently; retry");
    cur.d.evidence.push(entry);
    await saveDraft(root, now.a.rel, cur.d);
    return { exit: 0, written: true, ...show(now), recordedAt: entry.recordedAt };
  });
}

// A decision attaches to one existing, unambiguous draft record, never a nearby declaration or an
// alias. An align export reuses the answer's identity and facts verbatim, and is safe to retry.
async function cmdDecision(root, o) {
  const id = o.id[0], align = o.seen.has("from-align");
  const refuse = (why) => { throw new Fail(1, "decision-unlinked", `${id}: decision unlinked: ${why}; nothing recorded`); };
  let data;
  try { data = JSON.parse(align ? o["from-align"] : o.decision); }
  catch { throw new Fail(2, "usage", "decision needs valid JSON"); }
  if (!obj(data)) refuse("expected a JSON object");
  let entry;
  const dropped = [];
  if (align) {
    if (!obj(data.decision) || Object.keys(data).some((k) => k !== "decision" && k !== "spec")) refuse("expected only spec and decision");
    const { target, ...facts } = data.decision;
    if (!data.spec || !target) refuse("missing question spec or decision target");
    if (data.spec !== id || target !== id) refuse(`question spec ${JSON.stringify(data.spec)} and decision target ${JSON.stringify(target)} must both equal --id`);
    if (!facts.ask || !facts.basis) refuse("the alignment decision needs its ask and basis");
    // One line each, before anything compares them: a saved answer may hold a wrapped ask, and a retry must read the same.
    entry = Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v]));
    // What was recommended, and whose model or reason it was, is beside the answer: what can't be kept is left
    // unknown and never costs the answer itself.
    const unsafe = (k) => entry[k] !== undefined && decisionTextProblem(k, entry[k]);
    const drop = (keys, why) => { for (const k of keys) delete entry[k]; dropped.push({ code: "decision-field-omitted", message: `${id}: ${why}; omitted ${keys.join(", ")}` }); };
    if (unsafe("recommendation")) drop(["recommendation", "rationale", "recommendedBy"].filter((k) => k in entry), unsafe("recommendation"));
    for (const k of ["rationale", "recommendedBy", "reasonBy", "decidedByModel", "recordedByModel"]) if (unsafe(k)) drop([k], unsafe(k));
  } else {
    if ("id" in data) refuse("a direct decision gets a new id");
    entry = { id: `dec_${randomUUID()}`, at: new Date().toISOString(), ...data };
  }
  if (!align && entry.basis === undefined) entry.basis = "unknown";
  const run = async () => {
    if (o.write) await refusePending(root);
    const { rel } = await loadDraft(root, o.name);
    const prop = await readTree(root, `${rel}/spec`, false);
    const pc = await declsOf(root, `${rel}/spec`);
    const rec = recOf(prop, id);
    if (pc.exit === 2) refuse(`ambiguous or invalid proposed spec (${pc.findings.find((f) => f.severity === "error")?.code ?? "check failed"})`);
    if (!rec || !pc.decls.has(id)) refuse("no matching record and declaration in the proposed spec");
    if (!AGREED_KINDS.has(rec.kind)) refuse("target is not a behavior or surface");
    const warnings = [...dropped];
    if (align && typeof entry.supersedes === "string" && entry.supersedes !== entry.id && !rec.decisions?.some((d) => d.id === entry.supersedes)) {
      delete entry.supersedes;
      warnings.push({ code: "decision-prior-unlinked", message: `${id}: prior decision not in this spec record; omitted supersedes` });
    }
    const existing = rec.decisions?.find((d) => d.id === entry.id);
    if (existing && (!align || canon(existing) !== canon(entry))) refuse("decision id already recorded with different facts");
    const out = { name: o.name, id, decision: entry, exit: 0, written: false, ...(warnings.length ? { warnings } : {}) };
    if (existing) return { ...out, unchanged: true };
    for (const r of Object.values(prop.records)) {
      if (r.decisions?.some((d) => d.id === entry.id)) refuse("decision id already belongs to another record");
    }
    const updated = { ...rec, decisions: [...(rec.decisions ?? []), entry] };
    // The new entry by today's rules; what the record already holds stays as it was kept.
    const problem = Object.entries(entry).map(([k, v]) => decisionTextProblem(k, v)).find(Boolean) ?? decisionsProblem(updated, { loaded: true });
    if (problem) refuse(problem);
    if (o.write) {
      prop.records[id] = updated;
      await writeTreeFiles(root, `${rel}/spec`, prop, recordWrites(prop.layout, prop.manifest, prop));
    }
    return { ...out, written: o.write === true };
  };
  return o.write ? withLock(root, run) : run();
}

// The Agree step in one call: stamp who agreed, and when, on draft records (creating the record of a declaration
// that has prose but none), and record doc-only evidence for those that map no code. It promotes nothing: the
// records become official when their branch lands (`land`), the doc-only evidence's verification counting as the
// chat's note. A record that maps code is only stamped: its build records the note.
const AGREE_NEXT = "record your verification note when it is built (evidence --note); it becomes official when its branch lands (land)";
const AGREE_LANDS = "it becomes official when its branch lands (land); where nothing lands branches, run land once before the last commit";
const SOURCE_ENV = "SPEC_AGREE_SOURCE";
// Set by the agent's runtime only in a process it started as a worker: the reference it was given, empty for none.
const GIVEN_ENV = "SPEC_AGREE_GIVEN";
async function cmdAgree(root, o) {
  const at = o.at ?? `${new Date().toISOString().slice(0, 16)}Z`;
  // Where the go-ahead was given: what the agent's runtime put in SPEC_AGREE_SOURCE, else --source; --source may only
  // repeat a set variable. A source is a reference, never a description. Without one nothing is stamped.
  const env = process.env[SOURCE_ENV]?.trim() || undefined;
  if (env !== undefined && o.source !== undefined && o.source !== env)
    throw new Fail(1, "agree-source-mismatch", `${SOURCE_ENV} is set to ${JSON.stringify(env)}, the go-ahead your runtime recorded, and --source ${JSON.stringify(o.source)} differs; omit --source: agree uses ${SOURCE_ENV}. Nothing was stamped`);
  if (process.env[GIVEN_ENV] !== undefined && env === undefined && o.source !== undefined)
    throw new Fail(1, "agree-source-not-given", `this process is a worker, and its runtime gave it no go-ahead reference (${GIVEN_ENV} is set, ${SOURCE_ENV} is not), so --source ${JSON.stringify(o.source)} is refused: a worker can't name the go-ahead itself. Nothing was stamped; report the records ready to agree to whoever holds the go-ahead`);
  const source = env ?? o.source;
  if (source === undefined) throw new Fail(1, "agree-unsourced", `agree needs where the go-ahead was given: ${SOURCE_ENV}, set by the agent's runtime, or --source <ref>, a reference to the message, comment or note the person's agreement is in; nothing was stamped. Without one, report the records ready to agree to whoever holds the go-ahead`);
  if (sourceProblem(source)) throw new Fail(1, "agree-unsourced", `${SOURCE_ENV} ${sourceProblem(source)}`);
  if (refProblem(source)) throw new Fail(1, "agree-source-not-reference", `${env !== undefined ? SOURCE_ENV : "--source"} ${refProblem(source)}; nothing was stamped. ${env !== undefined ? "Report the records ready to agree to whoever holds the go-ahead" : `Pass the go-ahead's reference, or omit --source when ${SOURCE_ENV} is set`}`);
  if (piSourceProblem(source)) throw new Fail(1, "agree-source-unresolved", `${env !== undefined ? SOURCE_ENV : "--source"} ${piSourceProblem(source)}. Nothing was stamped. ${env !== undefined ? "Report the records ready to agree to whoever holds the go-ahead" : "Pass the reference of the user message that holds the go-ahead, or report the records ready to agree"}`);
  const build = async () => {
    const a = await analyze(root, o.name);
    const ids = uniqSorted(o.id).map((id) => {
      if (!a.pc.decls.has(id)) throw new Fail(1, "agree-refused", `${id} has no prose in draft ${o.name}; write the promise in the draft first`);
      // A promise with prose but no record yet gets one: an H1 is a surface, an H2 a behavior.
      const rec = recOf(a.prop, id) ?? { kind: declText(a.prop, a.pc.decls.get(id))?.startsWith("# ") ? "surface" : "behavior", authority: "accepted" };
      if (!obj(rec) || !AGREED_KINDS.has(rec.kind)) throw new Fail(1, "agree-refused", `${id} is a ${rec?.kind}; only ${[...AGREED_KINDS].join(" and ")} records are agreed`);
      // Agreed in this draft already, by the same person: kept, so running it again changes nothing.
      const mine = obj(rec.agreed) && rec.agreed.by === o.by && rec.agreed.source === source && o.at === undefined && canon(rec.agreed) !== canon(recOf(a.base, id)?.agreed);
      const agreed = mine ? rec.agreed : { by: o.by, at, source }, was = recOf(a.cur, id)?.agreed;
      if (was !== undefined && canon(was) !== canon(agreed)) {
        if (a.bc.decls.get(id)?.textSha256 === a.pc.decls.get(id)?.textSha256)
          throw new Fail(1, "agreed-rewritten", `${id} was agreed ${JSON.stringify(was)} in current and this draft leaves its prose unchanged; a new agreement comes with the prose it changes`);
        if (obj(was) && typeof was.at === "string" && Date.parse(agreed.at) < Date.parse(was.at)) throw new Fail(1, "agreed-rewritten", `${id}: agreed at ${agreed.at} is earlier than current's ${was.at}`);
      }
      const record = { ...rec, authority: "accepted", agreed };
      const docOnly = !(rec.code ?? []).length && !BUILT_LABELS.has(rec.evidence);
      return { id, kind: rec.kind, agreed, record, created: !recOf(a.prop, id), stamped: canon(recOf(a.prop, id)) !== canon(record), docOnly };
    });
    return { a, ids };
  };
  const show = ({ ids }) => ({ name: o.name, ids: ids.map(({ record, ...x }) => x),
    notPromoted: ids.filter((x) => !x.docOnly).map((x) => ({ id: x.id, why: "it maps code or is labelled built: agree only stamps it", next: AGREE_NEXT })) });
  const first = await build();
  if (!o.write) return { exit: 0, written: false, ...show(first) };
  const now = await withLock(root, async () => {
    await refusePending(root);
    const now = await build();
    if (JSON.stringify(show(now)) !== JSON.stringify(show(first))) throw new Fail(1, "race", "the draft changed while the agreement was prepared; retry");
    if (now.ids.some((x) => x.stamped)) {
      const m = structuredClone(now.a.prop.manifest);
      m.claims ??= {};
      for (const x of now.ids) m.claims[x.id] = x.record;
      await writeTreeFiles(root, `${now.a.rel}/spec`, now.a.prop, recordWrites(now.a.prop.layout, m, now.a.prop));
    }
    return now;
  });
  const docOnly = now.ids.filter((x) => x.docOnly).map((x) => x.id);
  const out = { exit: 0, written: true, ...show(now), ...(docOnly.length ? { lands: docOnly.map((id) => ({ id, when: AGREE_LANDS })) } : {}) };
  if (!docOnly.length) return out;
  const stage = (what, e) => { if (e instanceof Fail) { e.message = `agreed is stamped in the draft, but ${what}: ${e.message}`; e.out = { ...out, ...(e.out ?? {}) }; } return e; };
  // Doc-only evidence, unless what is recorded already covers the record and prose as they are.
  const g = await gitInfo(root), a = await analyze(root, o.name);
  const needs = [];
  for (const id of docOnly) if ((await evidenceState(root, a, g, a.changed.get(id) ?? { id, binding: {}, code: [] })).state !== "valid") needs.push(id);
  if (needs.length) {
    try { out.evidenceRecordedAt = (await cmdEvidence(root, { ...o, id: needs, "doc-only": true, snapshot: false, commit: undefined, path: [], log: undefined, write: true })).recordedAt; }
    catch (e) { throw stage("its doc-only evidence was not recorded", e); }
  }
  // Nothing is promoted here: the branch's landing makes these records official with the rest of its drafts.
  return out;
}

// Build the promotion: selected units, conflicts, evidence, the full candidate tree, and the file plan.
// The one recovery for a spec conflict a Git merge leaves; PROMOTE.md says it in the same words, with `master` for the default branch.
// The recovery from a spec conflict a Git merge left. Layout 1 (one record list): the whole spec. Layout 2: only the
// areas that clashed, each claim file with its record file. paths: the conflicted spec files (repo-relative).
const mergeRecovery = (branch, layout = 1, paths = []) => layout === 2 ? areaRecovery(branch, paths) : wholeRecovery(branch);
function areaRecovery(branch, paths) {
  const areas = uniqSorted(paths.filter((p) => /\.(md|json)$/.test(p) && !p.endsWith("/manifest.json")).map((p) => p.replace(/\.(md|json)$/, "")));
  const files = areas.length ? areas.flatMap((a) => [`${a}.md`, `${a}.json`]).join(" ") : `${SPEC}/claims/<area>.md ${SPEC}/claims/<area>.json`;
  return `take ${branch}'s copy of only the areas that clashed, each claim file with its record file, with \`git checkout --no-overlay ${branch} -- ${files}\` ` +
    "(never `--ours`, and never a claim file without its record file), commit the merge, promote again only the branch's changes to those areas with the same `--id`s " +
    "(re-record evidence that `status` calls stale; re-apply a draft that is gone in a new draft from current), then commit the claims";
}
const wholeRecovery = (branch) => `take ${branch}'s whole spec with \`git checkout --no-overlay ${branch} -- ${SPEC}/manifest.json ${SPEC}/claims\` ` +
  "(never `--ours` and never one file at a time: the merge driver may already have merged the manifest, and the branch's other claim files would then lack their records), " +
  "commit the merge, promote the branch's drafts again with the same `--id`s (re-record evidence that `status` calls stale; re-apply a draft that is gone in a new draft from current), then commit the claims";
const IN_TREE_RECOVERY = "revert those declarations in the draft's spec/ to their base/ text and promote the rest, or start a new draft from current";

async function plan(root, o) {
  const a = await analyze(root, o.name), g = await gitInfo(root);
  // land's own plan: the evidence it would record at the landing commit, held in memory; ids already current need none.
  if (o.landing?.entries?.length) a.d = { ...a.d, evidence: [...a.d.evidence, ...o.landing.entries] };
  const landed = (id) => !!o.landing?.current?.has(id);
  const refusals = [];
  const refuse = (code, message) => refusals.push({ code, message });
  if (a.bc.exit === 2) refuse("base-untrusted", "the draft's baseline graph does not load (exit 2); changes cannot be attributed to identifiers");
  if (a.pc.exit === 2) refuse("draft-invalid", "the draft graph does not load (exit 2); run `check` and fix it first");
  // A Git merge left the spec conflicted, or left it not loading: one recovery, never a hand fix.
  const branch = (g.git && defaultBranch(root)) || "master";
  const unmerged = g.git ? uniqSorted((git(root, ["ls-files", "-u", "--", SPEC]).out ?? "").split("\n").filter(Boolean).map((l) => l.split("\t")[1])) : [];
  const lay = a.cur.exists ? a.cur.layout : 1, isIndex = (f) => f.endsWith("/manifest.json") || (lay === 2 && f.endsWith(".json"));
  if (unmerged.length) refuse("spec-merge-conflict", unmerged.every(isIndex)
    ? `${unmerged.join(", ")} ${lay === 2 && unmerged.length > 1 ? "are" : "is"} unmerged in Git's index: run merge-manifest, then --write, and stage it; if it refuses, ${mergeRecovery(branch, lay, unmerged)}`
    : `${unmerged.join(", ")} ${unmerged.length === 1 ? "is" : "are"} unmerged in Git's index: ${mergeRecovery(branch, lay, unmerged)}`);
  const curJ = a.cur.exists ? await runCore(root, SPEC) : null;
  const curDecls = new Map((curJ?.declarations ?? []).map((d) => [d.id, { ...d, file: d.file.startsWith(`${SPEC}/`) ? d.file.slice(SPEC.length + 1) : d.file }]));
  if (curJ?.exit === 2) refuse("current-invalid", `the current spec's graph does not load (exit 2: ${curJ.findings.filter((f) => f.severity === "error").slice(0, 3).map((f) => `${f.code} ${f.message}`).join("; ")}); if a Git merge left it so, ${mergeRecovery(branch, a.cur.exists ? a.cur.layout : 1, unmerged)}`);
  const undeclared = a.files.filter((f) => f.merge !== "unchanged" && !f.ids.length);
  const ids = new Set(o.all ? a.changed.keys() : o.id);
  const fileSel = new Set(o.all ? undeclared.map((f) => f.path) : o.file);
  const bootstrap = !a.cur.exists;
  const metaSel = new Set(o.all || bootstrap ? a.meta.filter((m) => m.merge !== "unchanged").map((m) => m.key) : o.meta);
  for (const id of ids) if (!a.changed.has(id)) refuse("not-changed", `${id} is not changed by this draft`);
  for (const p of fileSel) if (!undeclared.some((f) => f.path === p)) refuse("not-changed", `--file ${p} is not a changed file without declarations (declared prose is selected by --id)`);
  for (const k of metaSel) if (!a.meta.some((m) => m.key === k && m.merge !== "unchanged")) refuse("not-changed", `--meta ${k} is not changed by this draft`);

  // Whole files move: every changed identifier in a promoted file must be selected too.
  const files = a.files.filter((f) => f.merge !== "unchanged" && (f.ids.some((id) => ids.has(id)) || fileSel.has(f.path)));
  for (const f of files) { const missing = f.ids.filter((id) => !ids.has(id)); if (missing.length) refuse("selection-incomplete", `${f.path} also carries unselected changes to ${missing.join(", ")}; files move whole, so select them too (with their evidence) or revert them in the draft`); }
  // refresh takes the draft's record or setting where both sides changed it (its prose gets a marked block instead).
  const mine = (u) => (o.refresh && u.merge === "conflict" ? { ...u, merge: "apply" } : u);
  const records = a.records.filter((r) => r.merge !== "unchanged" && ids.has(r.id)).map(mine);
  const meta = a.meta.filter((m) => m.merge !== "unchanged" && metaSel.has(m.key)).map(mine);
  for (const u of [...files.map((f) => ({ what: f.spanConflicts ? `${f.path}: ${f.spanConflicts.join(", ")}` : f.path, merge: f.merge })), ...records.map((r) => ({ what: `record ${r.id}`, merge: r.merge })), ...meta.map((m) => ({ what: `manifest ${m.key}`, merge: m.merge }))])
    if (u.merge === "conflict") refuse("conflict", `${u.what} changed in current since the draft was made, differently; current and draft are left as they are: ${IN_TREE_RECOVERY}`);

  // Keep a decision attached to its original record even when this selection deletes that record.
  const owners = new Map();
  for (const [id, rec] of Object.entries(a.cur.records ?? {})) {
    if (Array.isArray(rec?.decisions)) for (const d of rec.decisions) owners.set(d?.id, id);
  }
  // Every selected ID that stays current must say, explicitly, that it is not a proposal.
  const notes = [];
  const listAlone = (id) => !a.changed.get(id).text && !!recOf(a.base, id) && canon(withOpenIds(recOf(a.base, id), [])) === canon(withOpenIds(recOf(a.prop, id), []));
  for (const id of [...ids].filter((x) => a.changed.has(x) && !a.changed.get(x).deleted && !landed(x)).sort()) {
    // The record as it would land: the draft's own, but where its list merged apart, with what current has gained since.
    const merged = a.records.find((x) => x.id === id)?.rec, next = merged ?? recOf(a.prop, id), auth = next?.authority;
    // New or rewritten prose with no label lands accepted: set on this plan's own reading, never in the draft.
    if (auth === undefined && o.landing && a.changed.get(id).text) { o.landing.accepted.add(id); for (const rec of [recOf(a.prop, id), merged]) if (rec) rec.authority = "accepted"; }
    else if (auth === "candidate") refuse("candidate-label", `${id} is still labelled authority "candidate" in the draft; a promoted record is current, so relabel it ("accepted" once the user adopted it) before recording evidence`);
    // Where its list of open differences alone moved, the draft claims nothing of the words, so it owes no label they never had.
    else if (auth !== "accepted" && auth !== "migrated" && !(auth === undefined && listAlone(id))) refuse("authority-missing", `${id} declares no authority label; set "authority": "accepted" (or keep "migrated" for ported text) in the draft record before recording evidence`);
    const prior = recOf(a.cur, id)?.decisions, proposed = next?.decisions;
    const rewritten = (entry, field) => refuse("decision-rewritten", `${id}: ${entry} changed ${field}; keep earlier entries in order and append a new decision that supersedes the old one`);
    if (Array.isArray(prior)) for (const [i, entry] of prior.entries()) {
      if (!obj(entry)) continue; // current-invalid reports it
      const same = proposed?.[i];
      if (entry.id !== same?.id) { rewritten(entry.id, "id or position"); break; }
      const key = [...new Set([...Object.keys(entry), ...Object.keys(same)])].find((k) => same[k] !== entry[k]);
      if (key) rewritten(entry.id, key);
    }
    if (Array.isArray(proposed)) for (const d of proposed) {
      const owner = owners.get(d?.id);
      if (owner && owner !== id) rewritten(d.id, `record (was ${owner})`);
      // An entry written by hand in the draft meets the same rule as one the decision command writes.
      const unsafe = !owner && obj(d) && Object.entries(d).map(([k, v]) => decisionTextProblem(k, v)).find(Boolean);
      if (unsafe) refuse("decision-unsafe", `${id}: ${d.id}: ${unsafe}`);
    }
    const bad = agreedProblem(next);
    if (bad) refuse("agreed-invalid", `${id}: ${bad}`);
    // `agreed` names who decided: the build and a rewording keep it; a new agreement replaces it only with reworded prose.
    const was = recOf(a.cur, id)?.agreed, now = next?.agreed, r = a.records.find((x) => x.id === id);
    if (was !== undefined && r?.merge === "apply" && canon(now) !== canon(was)) {
      if (now === undefined) refuse("agreed-rewritten", `${id} was agreed ${JSON.stringify(was)} in current; agreed is removed only by deleting the whole record`);
      else if (!a.changed.get(id).text) refuse("agreed-rewritten", `${id} was agreed ${JSON.stringify(was)} in current and its prose is unchanged; agreed is replaced only when the promotion rewords the prose it was given for`);
      else if (!bad && obj(was) && typeof was.at === "string" && Date.parse(now.at) < Date.parse(was.at)) refuse("agreed-rewritten", `${id}: the new agreed at ${now.at} is earlier than current's ${was.at}`);
    }
    // A new or replaced `agreed` says where its go-ahead was given; one current already has, kept as it is, needs nothing.
    if (!bad && obj(now) && (now.source === undefined || refProblem(now.source)) && canon(now) !== canon(was))
      refuse("agreed-unsourced", `${id}: the agreed this promotion gives (${JSON.stringify(now)}) has ${now.source === undefined ? "no source" : "a description, not a reference, as its source"}; stamp it with \`agree\`, whose ${SOURCE_ENV} (or --source <ref>) says where the go-ahead was given`);
    else if (!bad && obj(now) && canon(now) !== canon(was) && piSourceProblem(now.source))
      refuse("agreed-source-unresolved", `${id}: the agreed this promotion gives has a source that ${piSourceProblem(now.source)}; stamp it with \`agree\` from the session that holds the go-ahead`);
    // Reworded under the `agreed` current has: a number or code token that changed may be a new decision nobody agreed to.
    if (was !== undefined && canon(now) === canon(was) && a.changed.get(id).text) {
      const n = agreedKeptOnChange(a, id, was, curDecls);
      if (n) notes.push(n);
    }
  }
  // Conflict markers (refresh writes them around a declaration both sides changed) never land.
  for (const id of [...ids].filter((x) => a.changed.has(x) && !a.changed.get(x).deleted).sort()) {
    const t = declText(a.prop, a.pc.decls.get(id));
    if (t && /^(<<<<<<< |=======$|>>>>>>> )/m.test(t)) refuse("conflict-markers", `${id} still holds the conflict block refresh wrote: rewrite it as one text (current's change and yours), delete the marker lines, then land again`);
  }
  const evidence = [];
  for (const id of [...ids].filter((x) => a.changed.has(x) && !landed(x)).sort()) {
    const ev = await evidenceState(root, a, g, a.changed.get(id));
    evidence.push({ id, ...ev });
    const gone = ev.reasons.find((r) => /is not an ancestor of HEAD|no longer exists/.test(r));
    if (gone) refuse("evidence-not-ancestor", `${id}: evidence commit ${ev.commit.slice(0, 12)} was rewritten (rebase?) or is not on this line: never rebase after evidence; re-record evidence on the current commit, or merge master in instead`);
    else if (ev.state !== "valid") refuse(ev.state === "none" ? "evidence-missing" : "evidence-stale", `${id}: ${ev.reasons.join("; ")}`);
  }

  // Candidate = current tree with only the selected units replaced.
  const cand = new Map([...a.cur.files].filter(([p]) => isProseOf(a.cur)(p)).map(([p, f]) => [p, f.buf]));
  for (const f of files) if (f.merge === "apply") { if (f.proposed === null) cand.delete(f.path); else cand.set(f.path, a.prop.files.get(f.path).buf); }
    else if (f.merge === "merge") cand.set(f.path, f.merged.buf);
  // The records and settings are written in current's layout (a new spec takes the draft's).
  const layout = a.cur.exists ? a.cur.layout : a.prop.layout;
  let recordBufs = new Map([...a.cur.files].filter(([p]) => !isProseOf(a.cur)(p)).map(([p, f]) => [p, f.buf]));
  if (records.some((r) => r.merge === "apply") || meta.some((m) => m.merge === "apply")) {
    const m = structuredClone(a.cur.manifest ?? {});
    for (const x of meta) if (x.merge === "apply") { if (a.prop.manifest[x.key] === undefined) delete m[x.key]; else m[x.key] = a.prop.manifest[x.key]; }
    m.claims ??= {};
    const added = {};
    for (const r of records) if (r.merge === "apply") { const p = r.rec ?? recOf(a.prop, r.id); if (p === undefined) delete m.claims[r.id]; else if (r.id in m.claims) m.claims[r.id] = p; else added[r.id] = p; }
    m.claims = withNewRecords(m.claims, added);
    recordBufs = recordWrites(layout, m, a.cur);
  }
  for (const [p, b] of recordBufs) if (b !== null) cand.set(p, b);
  const targets = uniqSorted([...a.cur.files.keys(), ...cand.keys()]).map((path) => ({ path, before: a.cur.files.get(path)?.sha256 ?? null, after: cand.has(path) ? sha(cand.get(path)) : null }))
    .filter((t) => t.before !== t.after);

  // The whole merged graph must load, and must not dangle where current does not.
  let candidate = null, sizeWarnings = [];
  if (!refusals.length && targets.length) {
    const tmp = await mkdtemp(join(tmpdir(), "sova-spec-draft-"));
    try {
      for (const [p, b] of cand) { await mkdir(join(tmp, SPEC, dirname(p)), { recursive: true }); await writeFile(join(tmp, SPEC, p), b); }
      const cj = await runCore(tmp, SPEC);
      const nowDangling = curJ ? curJ.findings.filter((f) => f.code === "dangling-edge").map((f) => f.message) : [];
      const errors = cj.findings.filter((f) => f.severity === "error");
      const dangling = cj.findings.filter((f) => f.code === "dangling-edge" && !nowDangling.includes(f.message));
      const warns = (j) => (j?.findings ?? []).filter((f) => f.severity === "warn" && !/^code-|^provenance-/.test(f.code)), wKey = (f) => `${f.code}\0${f.id ?? ""}\0${f.message}`;
      const hadW = new Set(warns(curJ).map(wKey));
      candidate = { exit: cj.exit, errors, newDangling: dangling, warnings: warns(cj).length, warningsIntroduced: warns(cj).filter((f) => !hadW.has(wKey(f))).length };
      // The size cap, for the selected declarations only: a warning beside the plan, never a refusal or a drift warning.
      sizeWarnings = overCap(curJ, cj, ids).introduced.map(overCapText);
      if (errors.length) refuse("candidate-invalid", `the merged graph would not load: ${errors.slice(0, 5).map((f) => `${f.code} ${f.message}`).join("; ")}`);
      if (dangling.length) refuse("candidate-dangling", `the merged graph would gain dangling edges: ${dangling.map((f) => f.message).join("; ")}; select the targets too`);
      // A per-declaration merge must read back as exactly the declarations it was built from, byte for byte.
      const got = new Map((cj.declarations ?? []).map((d) => [d.id, d]));
      for (const f of files.filter((x) => x.merge === "merge")) {
        const back = [...got].filter(([, d]) => d.file === `${SPEC}/${f.path}`).map(([id]) => id).sort().join(",");
        const lost = [...f.merged.ids].filter(([id, t]) => got.get(id)?.textSha256 !== sha(t.endsWith("\n") ? t : `${t}\n`)).map(([id]) => id);
        if (lost.length || back !== [...f.merged.ids.keys()].sort().join(","))
          refuse("conflict", `${f.path}: the per-declaration merge does not read back as the declarations it was built from (${lost.join(", ") || "declarations differ"}); start a new draft from current and re-apply the change there`);
      }
    } finally { await rm(tmp, { recursive: true, force: true }); }
  }
  const planSha = sha(JSON.stringify({ draft: o.name, targets }));
  const bases = ownBases(root, g, o), own = ownPredicate(root, g, bases);
  const also = alsoChanges(a, [...ids].filter((x) => a.changed.has(x)), own);
  // Drift the draft carries, shown at promotion too (never a refusal): nobody has to have run `check`.
  const dr = a.bc.exit !== 2 && a.pc.exit !== 2 ? await drift(root, a, g, undefined) : null;
  const driftWarnings = dr ? [...dr.removedElsewhere.map(removedText), ...dr.proseUnchanged.filter((r) => r.citedBy).map((r) => citedText(r, dr.base))] : [];
  return { a, g, bases, cand, targets, planSha, refusals, out: {
    name: o.name, ids: [...ids].sort(), alsoChanges: also.map((x) => x.id), alsoChangesDetail: also, driftWarnings, sizeWarnings, notes, meta: meta.map((m) => m.key), files: files.map((f) => ({ path: f.path, merge: f.merge, ids: f.ids })),
    records: records.map((r) => ({ id: r.id, merge: r.merge })), evidence, candidate, bootstrap,
    targets: targets.map((t) => ({ ...t, action: t.before === null ? "create" : t.after === null ? "delete" : "replace" })), plan: planSha, refusals } };
}

const samePath = (x, y) => { try { return realpathSync(x) === realpathSync(y); } catch { return false; } };
// The default branch: origin/HEAD, else master, else main. → name | null
function defaultBranch(root) {
  const o = git(root, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
  if (o.status === 0 && o.out.trim()) return o.out.trim().replace(/^origin\//, "");
  for (const b of ["master", "main"]) if (git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${b}`]).status === 0) return b;
  return null;
}
// Where the task's own claims are judged from: the --own-base revisions given, else the fork point from the default
// branch and that branch's tip. A claim absent at every one is the task's own (created by it, in this promotion or an
// earlier one), never foreign; master's own new claims are on its tip, so they stay foreign. → [commit]
function ownBases(root, g, o) {
  if (!g.git) return [];
  if (o["own-base"].length) return o["own-base"].map((r) => { const c = resolveCommit(root, r); if (!c) throw new Fail(1, "bad-rev", `--own-base ${r} does not name a commit`); return c; });
  const target = defaultBranch(root), tip = target && resolveCommit(root, `refs/heads/${target}`);
  if (!tip) return [];
  const fork = git(root, ["merge-base", "HEAD", tip]);
  return uniqSorted([tip, ...(fork.status === 0 ? [fork.out.trim()] : [])]);
}
// The records committed at `rev`, in either layout, through the shared module. → object | null (no spec, or unreadable)
function recordsAt(root, g, rev) {
  const s = readSpecGit(root, rev, { prefix: g.prefix ?? "", specRel: SPEC });
  return s.state === "present" && s.manifest && !s.problems.some((p) => p.code !== "symlink-refused") ? s.records : null;
}
// The claim ids at each base, read from Git. → id => boolean (own)
function ownPredicate(root, g, bases) {
  if (!bases.length) return () => false;
  const sets = bases.map((c) => {
    const recs = recordsAt(root, g, c);
    return new Set(recs ? Object.keys(recs) : []);
  });
  return (id) => sets.every((k) => !k.has(id));
}
// What the promotion lands besides §, from the core's `foreign --landing` over the task's range (its fork point, else
// the draft's base commit, to the working tree) with the draft's graph as the head: unmapped changed files, § whose
// code changed under unchanged prose, and draft records left unpromoted. → {unmappedChanged, mappedUntouched, unpromotedDrafts} | {}
const MAPPED_SHOWN = 5;
function landingOf(root, g, a, bases) {
  if (!g.git) return {};
  const target = defaultBranch(root), tip = target && resolveCommit(root, `refs/heads/${target}`);
  const fork = tip && git(root, ["merge-base", "HEAD", tip]);
  const head = resolveCommit(root, "HEAD");
  const from = fork?.status === 0 && fork.out.trim() !== head ? fork.out.trim() : a.d.base.commit ?? head;
  if (!from) return {};
  const r = spawnSync(process.execPath, [CORE, "foreign", "--base", from, "--spec", `${a.rel}/spec`, "--landing", ...bases.flatMap((b) => ["--own-base", b]), "--root", root, "--json"],
    { cwd: root, encoding: "utf8", maxBuffer: MAX_CORE_STDOUT, stdio: ["ignore", "pipe", "pipe"] });
  let j;
  try { j = JSON.parse(r.stdout); } catch { return { landingError: `core foreign --landing printed no JSON (status ${r.status})` }; }
  if (!Array.isArray(j.unmappedChanged)) return { landingError: j.findings?.map((f) => f.message).join("; ") || "no landing data" };
  // Code changed under unchanged prose repeats what census already listed: five named, the rest counted with the command that lists them.
  const mu = j.mappedUntouched ?? [];
  return { unmappedChanged: j.unmappedChanged, mappedUntouched: mu.slice(0, MAPPED_SHOWN), mappedUntouchedCount: mu.length,
    ...(mu.length > MAPPED_SHOWN ? { mappedUntouchedMore: `${mu.length - MAPPED_SHOWN} more: sova-spec.mjs foreign --base ${from} --spec ${a.rel}/spec --landing --root ${root} --json lists every one` } : {}),
    unpromotedDrafts: j.unpromotedDrafts,
    complete: j.complete, incomplete: j.incomplete, draftScan: j.draftScan, findings: j.findings ?? [] };
}

// The foreign § a promotion of `ids` changes: each one current already has, and each current H1 that gains a new H2,
// never the task's own claims (`own`: absent at every own base). This, not memory, is what "Also updates" names.
function alsoChanges(a, ids, own = () => false) {
  const inCur = (id) => recOf(a.cur, id) !== undefined && !own(id), dirKinds = a.prop.manifest?.grammar?.directoryKinds ?? ["section"];
  const kinds = new Map(), mark = (id, k) => kinds.set(id, [...(kinds.get(id) ?? []), k]);
  const children = new Map();
  for (const id of uniqSorted(ids)) {
    const c = a.changed.get(id);
    if (inCur(id)) { if (c.deleted) mark(id, "deleted"); else { if (c.text) mark(id, "text"); if (c.record) mark(id, "record"); } continue; }
    const [ns] = id.slice(1).split("/"), parts = ns.split(".");
    const parent = parts.length > 1 && !dirKinds.includes(parts[0]) ? `§${parts[0]}/${parts[1]}` : null;
    if (own(id) && recOf(a.cur, id) !== undefined) continue; // an own claim promoted earlier: its parent gained it then
    if (parent && inCur(parent) && !c.deleted) children.set(parent, [...(children.get(parent) ?? []), id]);
  }
  for (const p of children.keys()) mark(p, "child-added");
  return [...kinds.keys()].sort().map((id) => ({ id, change: kinds.get(id).join("+") || "file", ...(children.has(id) ? { children: children.get(id) } : {}) }));
}

// The open differences a promotion wrote, for a receipt: {id: [as the draft said them, as written]}, only where there are any.
function openReceipt(p, ids) {
  const out = ids.flatMap((id) => {
    const said = openIdsOf(recOf(p.a.prop, id)), r = p.a.records.find((x) => x.id === id);
    const wrote = openIdsOf(r?.rec ?? recOf(r?.merge === "unchanged" ? p.a.cur : p.a.prop, id));
    return said.length || wrote.length ? [[id, [said, wrote]]] : [];
  });
  return out.length ? { openFindings: Object.fromEntries(out) } : {};
}

async function cmdPromote(root, o) {
  if (!o.write) {
    const p = await plan(root, o);
    // A preview: this promotion's own selected records are about to land, so they are not "left unpromoted".
    const l = landingOf(root, p.g, p.a, p.bases);
    if (l.unpromotedDrafts) l.unpromotedDrafts = l.unpromotedDrafts.map((d) => d.draft === o.name && samePath(d.worktree, root) ? { ...d, ids: d.ids.filter((id) => !p.out.ids.includes(id)) } : d).filter((d) => d.ids.length);
    return { exit: p.refusals.length ? 1 : 0, written: false, ...p.out, ...l, ...(await staleDraftsNote(root, o)) };
  }
  return withLock(root, async () => {
    await refusePending(root);
    const p = await plan(root, o);
    if (p.refusals.length) throw new Fail(1, p.refusals[0].code, `promotion refused (${p.refusals.length} reason(s)); nothing was written`, { written: false, ...p.out });
    if (o.plan !== undefined && o.plan !== p.planSha) throw new Fail(1, "plan-changed", "the plan differs from the previewed --plan; preview again", { written: false, ...p.out });
    if (!p.targets.length) throw new Fail(1, "nothing-to-write", "current already equals the selected proposal", { written: false, ...p.out });
    const d = structuredClone(p.a.d);
    d.promotions.push({ at: new Date().toISOString(), plan: p.planSha, ids: p.out.ids, meta: p.out.meta, files: p.targets.map((t) => t.path),
      // Each current-spec file's SHA-256 after the write (null: removed), so a hook can tell promoted bytes from a hand edit.
      after: Object.fromEntries(p.targets.filter((t) => t.storage !== "draft").map((t) => [t.path, t.after])),
      // Each claim it wrote, as the draft said it and as written, so the one rule (official.mjs) knows them.
      claims: Object.assign({}, ...p.targets.filter((t) => t.storage !== "draft").map((t) => promotionClaims(t.path, p.a.base.files.get(t.path)?.buf ?? null, p.a.prop.files.get(t.path)?.buf ?? null, p.cand.get(t.path) ?? null))),
      ...openReceipt(p, p.out.ids) });
    const receipt = Buffer.from(JSON.stringify(d, null, 2) + "\n");
    await applyTxn(root, o.name, p.targets, p.cand, { before: p.a.sha, buf: receipt });
    return { exit: 0, written: true, ...p.out, ...landingOf(root, p.g, p.a, p.bases), ...(await staleDraftsNote(root, o)) };
  });
}

// ---------------------------------------------------------------- land
// Landing makes every draft official in one go: each pending record with its chat's verification note, its evidence
// bound at the landing commit (doc-only where that applies), all drafts or none. It never commits; it says what it
// wrote and the message to commit it with.
const LAND_FIX = {
  "verification-missing": (d, id) => `record your note on what you verified: evidence ${d} --id '${id}' --by <you> --verification "<what you checked>" --note --write`,
  "verification-stale": (d, id) => `the promise changed after its note: record the note again (evidence ${d} --id '${id}' --by <you> --verification "<what you checked>" --note --write)`,
  conflict: () => `the current spec changed this promise since the draft was made: ${IN_TREE_RECOVERY}`,
  "candidate-label": (d, id) => `relabel ${id} "accepted" in draft ${d}, or label every record the draft changes "candidate" to keep the whole draft a proposal`,
  "authority-missing": (d, id) => `set "authority": "accepted" on ${id} in draft ${d}`,
  "drafts-overlap": () => "two drafts change the same file or record: move one draft's change into the other, or delete it",
};
const idOf = (message) => /^(§[^\s:,;]+)/.exec(message ?? "")?.[1] ?? null;
// One hash over every file under every draft's spec/ (draft.json apart: notes, evidence and receipts go there), so
// An approval can say which drafts it was given. server/spec-drafts-state.ts and the merge queue compute the same one.
// `only`: over those drafts alone (land --draft). → {hash, names} | null (no drafts)
async function draftsHashOf(root, only = null) {
  const names = only ?? await draftNames(root).catch(() => []);
  if (!names.length) return null;
  const lines = [];
  const walk = async (abs, rel) => {
    let list;
    try { list = await readdir(abs, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(join(abs, e.name), r);
      else if (e.isFile()) { const b = await readOpen(join(abs, e.name)); if (b.state === "present") lines.push(`${r} ${b.sha256}`); }
    }
  };
  for (const n of names) await walk(join(root, DRAFTS, n, "spec"), `${n}`);
  return { hash: sha(lines.sort().join("\n")), names };
}
// The trusted runner supplies this file, never a project record or note. Ancestry checks which
// revision is carried, not who ran the tests. Validate the entire input before any draft can land.
async function carriedResults(root, commit, file, prior) {
  if (file === undefined && prior === undefined) return [];
  const refuse = (why) => { throw new Fail(1, "results-not-carried", `--share-results: ${why}; nothing written`); };
  if (file === undefined) refuse("--prior requires --share-results FILE");
  if (!prior || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(prior)) refuse("expected --prior with the full target head commit id");
  if (prior === commit) refuse("--prior must not equal the landing commit");
  if (resolveCommit(root, prior) !== prior || git(root, ["merge-base", "--is-ancestor", prior, commit]).status !== 0)
    refuse("--prior must be an ancestor of the landing commit");
  if (!isAbsolute(file) || !relative(root, resolve(file)).startsWith("../")) refuse("expected an absolute path outside the project");
  const input = await readFileSafe(resolve("/"), resolve(file).slice(1));
  if (input.state !== "present") refuse(input.why ?? "file not found");
  let rows;
  try { rows = JSON.parse(input.buf.toString("utf8")); } catch { refuse("invalid JSON"); }
  if (!Array.isArray(rows) || !rows.length) refuse("expected a non-empty array of observations");
  const [problem] = resultProblems(rows);
  if (problem) refuse(`entry ${problem.index}: ${problem.reason}`);
  if (rows.some((r) => Object.keys(r).length !== 4)) refuse("expected only test, state, revision and day");
  if (rows.some((r) => r.revision !== prior)) refuse("every observed revision must equal --prior, the target head");
  return observationsOf(rows);
}

// Stage check data, separately from the checks themselves, for preview and for the undo journal.
// Match exact names, including those added here. An observation stays at the previous revision:
// even when this landing first names its test, it immediately reads stale at the new tip.
async function stageCheckData(root, landing, results) {
  const wanted = landing.flatMap((s) => s.checksWanted ?? []), files = new Map();
  const matched = new Set();
  let count = 0;
  if (wanted.length || results.length) {
    const t = await readTree(root, SPEC, true), dirKinds = dirKindsOf(t.manifest);
    const stage = (id) => {
      const file = `${SPEC}/${checkFileOf(id, dirKinds)}`;
      if (!files.has(file)) {
        let before;
        try { before = readCheckFile(root, file); }
        catch (e) { throw new Fail(1, e.code ?? "path-refused", e.message); }
        files.set(file, { before, text: before?.toString("utf8"), names: {}, observations: [] });
      }
      return files.get(file);
    };
    const { tests, problems } = readCheckData(root);
    if (problems.length) throw new Fail(1, problems[0].code, problems[0].message);
    const removed = new Set(landing.flatMap((s) => s.removed));
    for (const w of wanted) {
      const f = stage(w.id);
      if (!w.tests?.length) continue;
      const named = uniqSorted([...(tests.get(w.id)?.named ?? []), ...w.tests]);
      f.names[w.id] = named;
      tests.set(w.id, { named });
    }
    if (results.length) {
      const targets = new Map(), newIds = new Set(wanted.map((w) => w.id));
      for (const [id, { named }] of withRecordTests(tests, t.records)) {
        if (!ID_RE.test(id) || removed.has(id) || (!t.records?.[id] && !newIds.has(id))) continue;
        for (const name of named) {
          if (!targets.has(name)) targets.set(name, []);
          targets.get(name).push(id);
        }
      }
      for (const row of results) for (const id of targets.get(row.test) ?? []) {
        const f = stage(id);
        // An earlier landing may have left the name only on the record. Share it before the result.
        const names = f.names[id] ?? tests.get(id)?.named ?? [];
        if (!names.includes(row.test)) f.names[id] = [...names, row.test];
        f.observations.push({ ...row, id });
      }
    }
    for (const f of files.values()) {
      if (Object.keys(f.names).length) f.text = nameTestsInCheckFile(f.text, f.names);
      if (!f.observations.length) continue;
      const merged = recordResultsInCheckFile(f.text, f.observations);
      if (merged.refused.length) throw new Fail(1, "results-not-carried", merged.refused[0].reason);
      for (const name of merged.matched) matched.add(name);
      if (merged.recorded.length) f.text = merged.text;
      count += merged.recorded.length;
    }
  }
  const unmatchedTests = uniqSorted(results.filter((r) => !matched.has(r.test)).map((r) => r.test));
  return { files, wanted, summary: results.length ? { sharedResults: count, unmatchedTests } : {} };
}

// What a landing keeps beside each promise it made official: who checked it, when, at which commit, the record's and
// the words' fingerprints, each code file's state there and the note itself (§tools.spec/kept-check). It is read back
// from the spec as the landing wrote it, so the fingerprints bind what a reader finds. → the files it wrote.
async function writeLandingChecks(root, { commit, by, at, wanted, files }) {
  if (!files.size) return [];
  const t = await readTree(root, SPEC);
  const dirKinds = dirKindsOf(t.manifest);
  const { decls } = wanted.length ? await declsOf(root, SPEC, undefined) : {};
  const entries = [];
  for (const w of wanted) {
    const rec = recOf(t, w.id), words = decls.get(w.id)?.textSha256;
    if (!rec || !words) continue;
    entries.push({ id: w.id, dirKinds, check: { by, at, commit, recordSha: sha(canonBehavior(rec)), wordsSha256: words, files: w.files, note: w.note } });
  }
  const written = [];
  for (const [rel, updates] of groupChecks(entries)) {
    const f = files.get(`${SPEC}/${rel}`);
    if (!f) throw new Fail(1, "race", "check location changed while landing");
    f.text = mergeCheckFile(f.text, updates);
  }
  for (const [file, { before, text }] of files) {
    if (before?.toString("utf8") === text) continue;
    writeCheckFile(root, file, text);
    written.push(file);
  }
  return written;
}

// The files a land may write (manifest.json and the claims tree), as bytes. → Map(rel → Buffer)
async function specSnapshot(root) {
  const t = await readTree(root, SPEC, true, undefined, undefined, { raw: true });
  return new Map([...t.files].map(([p, f]) => [`${SPEC}/${p}`, f.buf]));
}
// Put the spec and the drafts' draft.json back as `files` says (rel → Buffer | null); spec files it doesn't list go.
async function restoreSnapshot(root, files) {
  for (const rel of (await specSnapshot(root)).keys()) if (!files.has(rel)) await unlink(join(root, rel)).catch((e) => { if (e.code !== "ENOENT") throw e; });
  for (const [rel, buf] of files) {
    const now = await readFileSafe(root, rel, { secrets: false });
    if (buf === null) { if (now.state === "present") await unlink(join(root, rel)); continue; }
    if (now.sha256 === sha(buf)) continue;
    await writeAtomic(await ownDir(root, dirname(rel), true), posix.basename(rel), buf);
  }
}
async function readLandJournal(root) {
  const dir = await ownDir(root, LAND, false);
  if (!dir) return null;
  const j = await readOpen(join(dir, "journal.json"));
  if (j.state === "absent") return { dir, files: null };
  let journal;
  try { journal = JSON.parse(j.buf.toString("utf8")); } catch { throw new Fail(2, "journal-corrupt", `${LAND}/journal.json is unreadable; inspect it by hand`); }
  if (!obj(journal) || journal.format !== FORMAT || !Array.isArray(journal.files)) throw new Fail(2, "journal-corrupt", `${LAND}/journal.json is not a ${FORMAT} land journal`);
  const files = new Map();
  for (const f of journal.files) {
    if (!obj(f) || typeof f.rel !== "string" || normRel(f.rel) !== f.rel || !f.rel.startsWith(`${SPEC}/`) || !Number.isInteger(f.i) || !(f.sha256 === null || HEX.test(f.sha256))) throw new Fail(2, "journal-corrupt", "land journal entry malformed");
    if (f.sha256 === null) { files.set(f.rel, null); continue; }
    const b = await readOpen(join(dir, `f-${f.i}`));
    if (b.state !== "present" || b.sha256 !== f.sha256) throw new Fail(2, "backup-corrupt", `${LAND}/f-${f.i} (${f.rel}) is missing or corrupt`);
    files.set(f.rel, b.buf);
  }
  return { dir, files, startedAt: journal.startedAt ?? null };
}

async function cmdLand(root, o) {
  const g = await gitInfo(root);
  if (!g.git) throw new Fail(1, "not-git", "land binds evidence at a commit, and this is not a Git project: promote each draft by hand (PROMOTE.md)");
  const commit = resolveCommit(root, o.commit);
  if (!commit) throw new Fail(1, "commit-missing", `${o.commit} is not an existing commit`);
  if (!isAncestor(root, commit)) throw new Fail(1, "commit-not-ancestor", `${commit} is not an ancestor of HEAD: land at the commit the branch is at`);
  const results = await carriedResults(root, commit, o["share-results"], o.prior);
  // --draft NAME...: only those drafts land (the branch's own); every other draft is left as it is, unread.
  const only = o.draftList?.length ? uniqSorted(o.draftList) : null;
  if (only) {
    const have = new Set(await draftNames(root));
    const missing = only.filter((n) => !have.has(n));
    if (missing.length) throw new Fail(1, "draft-missing", `no draft ${missing.join(", ")} under ${DRAFTS}`);
  }
  const namesOf = async () => only ?? await draftNames(root);
  const at = new Date().toISOString();
  // Everything one draft would land: its pending ids, the evidence it would record, and promote's own plan with it.
  const survey = async (name) => {
    const a = await analyze(root, name);
    const s = await statusOut(root, a);
    const current = new Set(s.ids.filter((i) => i.current === "already-current").map((i) => i.id));
    const ids = s.ids.filter((i) => !current.has(i.id)).map((i) => i.id);
    const meta = a.meta.some((m) => m.merge === "apply" || m.merge === "conflict"), files = a.files.some((f) => f.merge !== "unchanged" && f.merge !== "same" && !f.ids.length);
    if (!ids.length && !meta && !files) return { name, ids: [] };
    const auth = (id) => recOf(a.prop, id)?.authority;
    if (ids.length && ids.every((id) => !a.changed.get(id).deleted && auth(id) === "candidate")) return { name, ids, left: "proposals" };
    const problems = [], entries = [], checksWanted = [];
    for (const id of ids) {
      const c = a.changed.get(id);
      if (!c.deleted && auth(id) === "candidate") continue; // a proposal never lands, so it needs no note (promote's candidate-label says why it holds)
      // The chat's own word on what it verified: the newest entry naming the id, a note or evidence recorded the old way.
      const e = [...a.d.evidence].reverse().find((x) => x.ids.some((y) => y.id === id) && typeof x.verification === "string" && x.verification.trim() && !x.landing);
      const bound = e?.ids.find((y) => y.id === id);
      if (!e) { problems.push({ code: "verification-missing", id, message: `${id} has no verification note from its chat` }); continue; }
      if (bound.recordSha !== c.binding.recordSha || bound.textSha256 !== c.binding.textSha256) { problems.push({ code: "verification-stale", id, message: `${id} changed in the draft after its verification note (${e.recordedAt})` }); continue; }
      const docOnly = !docOnlyRefusal(c);
      const inputs = [];
      if (!docOnly) {
        for (const p of c.code) {
          if (p === SPEC || p.startsWith(`${SPEC}/`)) { problems.push({ code: "path-refused", id, message: `${id} maps ${p}, a spec file, as its code` }); continue; }
          const r = await readFileSafe(root, p), b = blobAt(root, g, commit, p);
          if (r.state === "refused") { problems.push({ code: "path-refused", id, message: `${id} maps ${p}: ${r.why}` }); continue; }
          if (b.state !== r.state || b.sha256 !== r.sha256) { problems.push({ code: "input-uncommitted", id, message: `${id}: ${p} in the working tree differs from ${commit.slice(0, 12)}: commit it first` }); continue; }
          inputs.push({ path: p, state: r.state, ...(r.state === "present" ? { sha256: r.sha256, bytes: r.bytes } : {}) });
        }
        const missing = c.deleted ? [] : c.code.filter((p) => !inputs.some((i) => i.path === p && i.state === "present"));
        if (missing.length) problems.push({ code: "evidence-code-missing", id, message: `${id} maps ${missing.join(", ")}, which does not exist at ${commit.slice(0, 12)}` });
        else if (!c.deleted && !inputs.some((i) => i.state === "present")) problems.push({ code: "evidence-no-code", id, message: `${id} maps no implementation file: map its code in the draft record, or make it a note` });
      }
      // The kept check keeps each code file's state at the commit, whether the evidence is commit or doc-only
      // (§tools.spec/kept-check). A deleted promise gets none: there is nothing left to read it against.
      const names = recOf(a.prop, id)?.tests;
      if (!c.deleted && !c.behaviorUnchanged) checksWanted.push({ id,
        tests: uniqSorted([...(Array.isArray(names) ? names : []), ...(e.tests ?? [])]), note: String(e.verification),
        files: (docOnly ? c.code.map((p) => ({ path: p, ...blobAt(root, g, commit, p) })) : inputs).map((f) => ({ path: f.path, state: f.state, ...(f.sha256 ? { sha256: f.sha256 } : {}), ...(f.oid ? { oid: f.oid } : {}) })) });
      entries.push({ recordedAt: at, by: o.by, verification: `${o.verification} | the chat's note (${e.by}, ${e.recordedAt}): ${e.verification}`.slice(0, 8000), mode: docOnly ? "doc-only" : "commit",
        ids: [{ id, kind: c.kind, deleted: c.deleted, ...c.binding }], ...(docOnly ? {} : { commit }), inputs, landing: true });
    }
    const p = await plan(root, { name, id: [], all: true, meta: [], file: [], "own-base": [], landing: { entries, current, accepted: new Set() } });
    // Each refusal named by its § where it has one: a file's refusal (a clash in a claim file) by the draft's ids in it.
    for (const r of p.refusals) {
      if (/^evidence-/.test(r.code) && problems.length) continue;
      const named = idOf(r.message.replace(/^record /, "")), file = !named && p.out.files.find((f) => r.message.startsWith(`${f.path}`));
      const rids = named ? [named] : file ? file.ids.filter((id) => ids.includes(id)) : [];
      if (!rids.length) problems.push({ code: r.code, id: null, message: r.message });
      for (const id of rids) problems.push({ code: r.code, id, message: r.message });
    }
    const isNew = (id) => recOf(a.cur, id) === undefined && !a.changed.get(id).deleted;
    return { name, ids, entries, checksWanted, problems, current, plan: p,
      added: ids.filter(isNew), changed: ids.filter((id) => !isNew(id) && !a.changed.get(id).deleted), removed: ids.filter((id) => a.changed.get(id).deleted),
      units: [...p.out.files.filter((f) => f.merge !== "unchanged" && f.merge !== "same").map((f) => `file ${f.path}`), ...p.out.records.filter((r) => r.merge !== "unchanged" && r.merge !== "same").map((r) => `record ${r.id}`)] };
  };
  const surveyAll = async () => {
    const out = [];
    for (const name of await namesOf()) {
      try { out.push(await survey(name)); }
      catch (e) { if (!(e instanceof Fail)) throw e; out.push({ name, ids: [], problems: [{ code: e.code, id: null, message: e.message }], unreadable: true }); }
    }
    // Two drafts landing the same unit would land one over the other: never silently.
    const seen = new Map();
    for (const s of out) for (const u of s.units ?? []) {
      if (seen.has(u) && seen.get(u) !== s.name) s.problems.push({ code: "drafts-overlap", id: u.startsWith("record ") ? u.slice(7) : null, message: `${u} is changed by drafts ${seen.get(u)} and ${s.name}` });
      else seen.set(u, s.name);
    }
    return out;
  };
  const report = (all, hashed) => {
    const landing = all.filter((s) => s.ids.length && !s.left && !s.unreadable);
    const findings = all.flatMap((s) => (s.problems ?? []).map((p) => ({ severity: "warn", draft: s.name, id: p.id, code: p.code, message: p.message,
      fix: (LAND_FIX[p.code] ?? (() => p.message))(s.name, p.id ?? "<§id>") })));
    const drafts = landing.map((s) => ({ name: s.name, ids: s.ids, added: s.added, changed: s.changed, removed: s.removed }));
    const counts = { drafts: drafts.length, added: drafts.reduce((n, d) => n + d.added.length, 0), changed: drafts.reduce((n, d) => n + d.changed.length, 0), removed: drafts.reduce((n, d) => n + d.removed.length, 0) };
    const list = (xs) => xs.length > 6 ? `${xs.slice(0, 6).join(", ")} and ${xs.length - 6} more` : xs.join(", ");
    const subject = `Spec: land ${counts.drafts === 1 ? `draft ${drafts[0]?.name}` : `${counts.drafts} drafts`} at ${commit.slice(0, 7)}` +
      ` (${[counts.added && `${counts.added} new`, counts.changed && `${counts.changed} changed`, counts.removed && `${counts.removed} removed`].filter(Boolean).join(", ") || "no promise"})`;
    const body = [...drafts.map((d) => `- ${d.name}: ${[d.added.length && `adds ${list(d.added)}`, d.changed.length && `changes ${list(d.changed)}`, d.removed.length && `removes ${list(d.removed)}`].filter(Boolean).join("; ") || "its files"}`),
      "", `Evidence at ${commit}, by ${o.by}: ${o.verification}`, "Each promise carries its chat's own verification note."].join("\n");
    // The size cap, report-only: each landing draft's plan gives it as promote does; it never refuses or moves the exit.
    const sizeWarnings = landing.flatMap((s) => s.plan?.out?.sizeWarnings ?? []);
    // Each kept check it would write, named (§tools.spec/kept-check): "checked <date> by <who> at <sha7>".
    const checks = landing.flatMap((s) => (s.checksWanted ?? []).map((w) => ({ draft: s.name, id: w.id, checked: `checked ${at.slice(0, 10)} by ${o.by} at ${commit.slice(0, 7)}` })));
    return { commit, drafts, left: all.filter((s) => s.left).map((s) => ({ draft: s.name, why: s.left, ids: s.ids })), findings, counts, sizeWarnings, checks,
      draftsHash: hashed?.hash ?? null, commitMessage: { subject, body } };
  };
  const first = await surveyAll(), hashed = await draftsHashOf(root, only);
  const active = (all) => all.filter((s) => s.ids.length && !s.left && !s.unreadable);
  const preview = async (all, hash) => {
    const out = report(all, hash);
    if (out.findings.length) return { out };
    const staged = await stageCheckData(root, active(all), results);
    Object.assign(out, staged.summary);
    if (!out.drafts.length && out.sharedResults) out.commitMessage = {
      subject: `Spec: share test results from ${results[0].revision.slice(0, 7)}`,
      body: `${out.sharedResults} observations at ${results[0].revision}. No promise or check changed.` };
    return { out, staged };
  };
  const { out: r0 } = await preview(first, hashed);
  const done = (r, extra) => ({ exit: r.findings.length ? 1 : 0, ...r, ...extra });
  if (!r0.drafts.length && !r0.findings.length && !r0.sharedResults) return { exit: 0, written: false, nothingToLand: true, ...r0, paths: [] };
  if (r0.findings.length || !o.write) return done(r0, { written: false, nothingToLand: false, paths: [] });
  return withLock(root, async () => {
    await refusePending(root);
    const all = await surveyAll(), { out: now, staged } = await preview(all, await draftsHashOf(root, only));
    if (now.findings.length) return done(now, { written: false, nothingToLand: false, paths: [] });
    if (JSON.stringify(now.drafts) !== JSON.stringify(r0.drafts) || now.draftsHash !== r0.draftsHash) throw new Fail(1, "race", "the drafts changed while the landing was prepared; nothing was written, retry");
    // The journal first: every byte this land may change, so a failure, or an interrupted land, puts it all back.
    const before = await specSnapshot(root);
    const landing = active(all);
    for (const s of landing) before.set(`${draftRel(s.name)}/draft.json`, (await readFileSafe(root, `${draftRel(s.name)}/draft.json`)).buf);
    // The check files the landing may write, with what they hold now, so a failure puts those back too.
    for (const [file, check] of staged.files) before.set(file, check.before);
    await mkdir(join(root, LAND));
    const listed = [...before].map(([rel, buf], i) => ({ rel, i, sha256: buf ? sha(buf) : null }));
    for (const f of listed) if (f.sha256) await writeFile(join(root, LAND, `f-${f.i}`), before.get(f.rel), { flag: "wx" });
    await writeAtomic(join(root, LAND), "journal.json", JSON.stringify({ format: FORMAT, kind: "land", startedAt: at, pid: process.pid, commit, files: listed }, null, 2) + "\n");
    let writeCheckRels = [];
    try {
      for (const s of landing) {
        const cur = await loadDraft(root, s.name);
        cur.d.evidence.push(...s.entries);
        await saveDraft(root, cur.rel, cur.d);
        const accepted = new Set();
        const p = await plan(root, { name: s.name, id: [], all: true, meta: [], file: [], "own-base": [], landing: { entries: [], current: s.current, accepted } });
        if (p.refusals.length) throw new Fail(1, p.refusals[0].code, `${s.name}: ${p.refusals.map((r) => r.message).join("; ")}`);
        if (!p.targets.length) continue;
        const d = structuredClone(p.a.d);
        d.promotions.push({ at: new Date().toISOString(), plan: p.planSha, ids: p.out.ids.filter((id) => !s.current.has(id)), meta: p.out.meta, files: p.targets.map((t) => t.path), landing: { commit, by: o.by, ...(accepted.size ? { authority: [...accepted].sort() } : {}) },
          after: Object.fromEntries(p.targets.filter((t) => t.storage !== "draft").map((t) => [t.path, t.after])),
          // Each claim it wrote, as the draft said it and as written, as promote records them (official.mjs reads them).
          claims: Object.assign({}, ...p.targets.filter((t) => t.storage !== "draft").map((t) => promotionClaims(t.path, p.a.base.files.get(t.path)?.buf ?? null, p.a.prop.files.get(t.path)?.buf ?? null, p.cand.get(t.path) ?? null))),
          ...openReceipt(p, p.out.ids.filter((id) => !s.current.has(id))) });
        await applyTxn(root, s.name, p.targets, p.cand, { before: p.a.sha, buf: Buffer.from(JSON.stringify(d, null, 2) + "\n") });
      }
      // The landing keeps its note as the promise's check, beside the record, in files no reader takes for records.
      writeCheckRels = await writeLandingChecks(root, { commit, by: o.by, at, ...staged });
    } catch (e) {
      try { await restoreSnapshot(root, before); await rm(join(root, TXN), { recursive: true, force: true }); }
      catch (r) { throw new Fail(2, "rollback-failed", `land failed (${e.message}) and putting it back failed (${r.message}); ${LAND} is kept: run recover --write`, { pending: true }); }
      await rm(join(root, LAND), { recursive: true, force: true });
      const f = e instanceof Fail ? e : new Fail(2, "write-failed", `${e.code ?? ""} ${e.message}`.trim());
      return done({ ...now, findings: [{ severity: "warn", draft: null, id: null, code: f.code, message: `${f.message}; everything it wrote was put back`, fix: "run land again; if it refuses the same way, fix what it names" }] }, { exit: f.exit, written: false, nothingToLand: false, paths: [] });
    }
    const after = await specSnapshot(root);
    // Every spec file the landing wrote, the kept checks among them (they are not part of the spec snapshot's walk).
    const paths = uniqSorted([...[...new Set([...before.keys(), ...after.keys()])].filter((rel) => rel.startsWith(`${SPEC}/`) && !rel.startsWith(`${DRAFTS}/`) && (before.get(rel) ? sha(before.get(rel)) : null) !== (after.get(rel) ? sha(after.get(rel)) : null)), ...writeCheckRels]);
    await rm(join(root, LAND), { recursive: true, force: true });
    return done(now, { written: true, nothingToLand: false, paths });
  });
}

// ---------------------------------------------------------------- refresh
// Move a draft onto the current spec: its base becomes current, and its spec/ is the per-declaration three-way merge
// promote computes. A declaration both sides changed is written into the draft as one marked block, current's text
// and the draft's, for the chat to rewrite (land and promote refuse it until then); a record both changed keeps the
// draft's. Notes and evidence stay bound to what the chat wrote.
const MARK_OPEN = (id) => `<<<<<<< current: ${id} changed here since the draft was made`, MARK_MID = "=======", MARK_CLOSE = ">>>>>>> draft";
const nl = (t) => (t === "" || t.endsWith("\n") ? t : `${t}\n`);
const markBlock = (id, c, p) => `${MARK_OPEN(id)}\n${nl(c)}${MARK_MID}\n${nl(p)}${MARK_CLOSE}\n`;
/** The spec committed at `commit`: its records, and of its claim files those in `paths`. → {files, manifest, decls} | null (unreadable) */
function committedSpec(root, g, commit, paths) {
  const s = readSpecGit(root, commit, { prefix: g.prefix ?? "", specRel: SPEC }), at = (p) => `${commit}:${g.prefix ? `${g.prefix}/` : ""}${SPEC}/${p}`;
  const blobs = s.state === "present" && s.manifest ? gitBlobs(root, [...paths].map(at)) : s.state === "absent" ? new Map() : null;
  if (!(blobs instanceof Map)) return null;
  const files = new Map([...paths].flatMap((p) => (blobs.get(at(p)) == null ? [] : [[p, { buf: Buffer.from(blobs.get(at(p))) }]])));
  return { files, manifest: { claims: s.records ?? {} }, decls: new Map([...files].filter(([p]) => p.endsWith(".md")).flatMap(([file, f]) => declarationSpans(f.buf.toString("utf8")).map((d) => [d.id, { file, lines: d.lines }]))) };
}
// The new base: current, but for what this draft's own receipts wrote and only this folder says now, whatever was merged
// into it since. That stays the draft's own change: its base is the default branch's text as far as this branch has
// merged it in, never a newer one, which would make of work that landed a proposal to undo what came after it. Where no
// default branch can be told, the base is current whole. → {files: Map path→{buf, sha256}, kept: [§ id]}
async function refreshedBase(root, rel, a, cc) {
  const g = await gitInfo(root), tip = g.git ? landsOn(root)?.commit : undefined;
  const wrote = new Set(), paths = new Set(), files = new Map([...a.cur.files].map(([p, f]) => [p, { buf: f.buf, sha256: f.sha256 }]));
  for (const pr of tip ? withStored(join(root, rel), a.d).promotions : []) if (receiptClaims(pr) && Array.isArray(pr.files)) {
    for (const p of pr.files) paths.add(p);
    for (const k of Object.keys(receiptClaims(pr))) if (/^[tr]:/.test(k)) wrote.add(k);
  }
  if (!wrote.size) return { files, kept: [] };
  const fork = git(root, ["merge-base", "HEAD", tip]), was = (fork.status === 0 && committedSpec(root, g, fork.out.trim(), paths)) || { ...a.base, decls: a.bc.decls }, main = committedSpec(root, g, tip, paths) ?? was;
  // What a side says of a unit, its open differences aside: they merge by themselves.
  const says = (t, k) => { const id = k.slice(2), file = t.decls.get(id)?.file; return k[0] === "t" ? (file && claimTexts(file, t.files.get(file)?.buf ?? null).get(k)) ?? null : recOf(t, id) ? canon(withOpenIds(recOf(t, id), [])) : null; };
  const here = { ...a.cur, decls: cc.decls }, keeps = new Set([...wrote].filter((k) => says(here, k) !== says(main, k) && says(here, k) !== says(was, k)));
  // A promise one side hasn't at all goes whole, its words and its record.
  const ids = uniqSorted([...keeps].map((k) => k.slice(2))), whole = (id) => !recOf(was, id) || !recOf(a.cur, id), has = (u, id) => keeps.has(`${u}:${id}`) || whole(id), kept = new Set(ids);
  const put = (p, text) => { if (text === null) files.delete(p); else { const buf = Buffer.from(text); files.set(p, { buf, sha256: sha(buf) }); } };
  for (const p of uniqSorted(ids.filter((id) => has("t", id)).flatMap((id) => [was.decls.get(id)?.file, cc.decls.get(id)?.file]).filter(Boolean))) {
    const [b, c] = [was, here].map((t) => (t.files.has(p) ? cutFile(t.files.get(p).buf, t.decls, p) : { pre: "", spans: [] }));
    const theirs = (id) => ids.includes(id) && has("t", id);
    if (!b || !c) { for (const [id, d] of [...was.decls, ...cc.decls]) if (d.file === p) kept.delete(id); continue; }
    const old = new Map(b.spans.map((s) => [s.id, s])), out = c.spans.flatMap((s) => (!theirs(s.id) ? [s] : old.has(s.id) ? [{ ...s, text: old.get(s.id).text }] : []));
    b.spans.forEach((s, i) => { if (theirs(s.id) && !c.spans.some((x) => x.id === s.id)) out.splice(out.findLastIndex((x) => b.spans.slice(0, i).some((y) => y.id === x.id)) + 1, 0, s); });
    const text = (c.spans.length ? c.pre : b.pre) + out.map((s) => s.text + s.gap).join("");
    put(p, text.trim() ? text : null);
  }
  const m = structuredClone(a.cur.manifest), records = recordsIn(m);
  for (const id of kept) if (has("r", id)) { const old = recOf(was, id); if (old) records[id] = withOpenIds(old, openIdsOf(recOf(a.cur, id))); else delete records[id]; }
  // Only the files whose records are others now: the rest keep their bytes.
  for (const [p, buf] of recordWrites(a.cur.layout, m, a.cur)) if (canon(Object.fromEntries(claimUnits(p, buf))) !== canon(Object.fromEntries(claimUnits(p, a.cur.files.get(p)?.buf ?? null)))) put(p, buf && buf.toString("utf8"));
  return { files, kept: [...kept] };
}
async function cmdRefresh(root, o) {
  const build = async () => {
    const a = await analyze(root, o.name);
    if (!a.cur.exists) throw new Fail(1, "no-current", "there is no current spec to move the draft onto");
    const cc = await declsOf(root, SPEC), base = await refreshedBase(root, draftRel(o.name), a, cc);
    const print = (files) => [...files].map(([p, f]) => `${p} ${f.sha256}`).sort().join("\n"), sameBase = print(a.base.files) === print(base.files);
    const conflicts = [], files = new Map();
    for (const f of a.files) {
      const cur = a.cur.files.get(f.path)?.buf ?? null, mine = a.prop.files.get(f.path)?.buf ?? null;
      if (f.merge === "unchanged" || f.merge === "same") { files.set(f.path, cur); continue; }
      if (f.merge === "apply") { files.set(f.path, mine); continue; }
      if (f.merge === "merge") { files.set(f.path, f.merged.buf); continue; }
      // Both changed the file: per declaration, a declaration both changed as one marked block.
      let m = null;
      if (f.base && f.current && f.proposed && cc.exit !== 2 && a.bc.exit !== 2 && a.pc.exit !== 2) {
        const cuts = [[a.base, a.bc], [a.cur, cc], [a.prop, a.pc]].map(([t, x]) => cutFile(t.files.get(f.path).buf, x.decls, f.path));
        m = cuts.every(Boolean) ? mergeSpans(...cuts, (b, c, p, id) => ({ text: markBlock(id, c, p), conflict: true })) : null;
      }
      if (m && !m.conflicts) {
        files.set(f.path, Buffer.from(m.text, "utf8"));
        for (const id of m.marked) conflicts.push({ id, file: f.path, kind: "prose" });
        continue;
      }
      const c = cur?.toString("utf8") ?? "", p = mine?.toString("utf8") ?? "";
      files.set(f.path, Buffer.from(markBlock(f.ids[0] ?? f.path, c, p), "utf8"));
      conflicts.push({ id: f.ids[0] ?? null, file: f.path, kind: "file" });
    }
    // Records and settings: promote's own candidate, the draft's record or setting where both changed it.
    const p = await plan(root, { name: o.name, id: [], all: true, meta: [], file: [], "own-base": [], refresh: true });
    for (const r of a.records) if (r.merge === "conflict") conflicts.push({ id: r.id, file: null, kind: "record" });
    for (const x of a.meta) if (x.merge === "conflict") conflicts.push({ id: x.key, file: null, kind: "record" });
    const spec = new Map(p.cand);
    for (const [path, buf] of files) { if (buf === null) spec.delete(path); else spec.set(path, buf); }
    const changedHere = [...cc.decls].filter(([id, d]) => a.bc.decls.get(id)?.textSha256 !== d.textSha256).map(([id]) => id);
    const merged = changedHere.filter((id) => !conflicts.some((c) => c.id === id) && !base.kept.includes(id)).sort();
    return { a, base, spec, conflicts: conflicts.sort((x, y) => String(x.id).localeCompare(String(y.id))), merged, sameBase };
  };
  const show = (b) => ({ name: o.name, rebased: !b.sameBase, merged: b.merged, conflicts: b.conflicts,
    ...(b.base.kept.length ? { kept: b.base.kept, keptWhy: "official in this folder only, by this draft's own landing: the default branch's spec doesn't have it yet, so it stays this draft's own change" } : {}) });
  const first = await build();
  if (first.sameBase) return { exit: 0, written: false, ...show(first) };
  if (!o.write) return { exit: first.conflicts.length ? 1 : 0, written: false, ...show(first) };
  return withLock(root, async () => {
    await refusePending(root);
    const b = await build();
    if (JSON.stringify(show(b)) !== JSON.stringify(show(first))) throw new Fail(1, "race", "the draft or the current spec changed while the refresh was prepared; retry");
    const rel = draftRel(o.name), tmpRel = `${DRAFTS}/.refresh-${randomBytes(6).toString("hex")}`;
    await mkdir(join(root, tmpRel));
    try {
      for (const [side, tree] of [["base", new Map([...b.base.files].map(([p, f]) => [p, f.buf]))], ["spec", b.spec]]) {
        await mkdir(join(root, tmpRel, side));
        for (const [p, buf] of tree) { await mkdir(join(root, tmpRel, side, dirname(p)), { recursive: true }); await writeFile(join(root, tmpRel, side, p), buf, { flag: "wx" }); }
      }
      const g = await gitInfo(root), commit = g.git ? resolveCommit(root, "HEAD") : null;
      const d = structuredClone(b.a.d);
      d.base = { specExisted: true, claimsRoot: b.a.cur.claimsRoot ?? "claims", files: Object.fromEntries([...b.base.files].map(([p, f]) => [p, f.sha256])), ...(commit ? { commit } : {}) };
      d.refreshes = [...(Array.isArray(d.refreshes) ? d.refreshes : []), { at: new Date().toISOString(), merged: b.merged, conflicts: b.conflicts.map((c) => c.id) }];
      await writeFile(join(root, tmpRel, "draft.json"), JSON.stringify(d, null, 2) + "\n", { flag: "wx" });
      // Swap in: the old base/ and spec/ go only once the new ones are whole.
      const old = `${DRAFTS}/.refresh-old-${randomBytes(6).toString("hex")}`;
      await mkdir(join(root, old));
      for (const x of ["base", "spec", "draft.json"]) if (await exists(join(root, rel, x))) await rename(join(root, rel, x), join(root, old, x));
      for (const x of ["base", "spec", "draft.json"]) await rename(join(root, tmpRel, x), join(root, rel, x));
      await rm(join(root, old), { recursive: true, force: true });
    } finally { await rm(join(root, tmpRel), { recursive: true, force: true }); }
    return { exit: b.conflicts.length ? 1 : 0, written: true, ...show(b), ...(b.conflicts.length ? { next: `rewrite each marked block in ${rel}/spec as one text (current's change and yours), delete the marker lines, then record your note again where you changed a promise` } : {}) };
  });
}

// ---------------------------------------------------------------- transaction
// Journal first (with old and new bytes), then each file by rename; any failure rolls back what was
// applied. A journal left behind (crash, failed rollback) blocks every write until `recover`.
const targetRel = (t) => `${t.storage === "draft" ? DRAFTS : SPEC}/${t.path}`;
async function applyTxn(root, name, targets, cand, receipt) {
  const drafts = await ownDir(root, DRAFTS, true);
  const txn = join(drafts, ".txn");
  await mkdir(txn);
  // receipt null: a write with no draft receipt (migrate's conversion of the current spec).
  const entries = [...targets, ...(receipt ? [{ storage: "draft", path: `${name}/draft.json`, before: receipt.before, after: sha(receipt.buf) }] : [])].map((t, i) => ({ ...t, i }));
  const before = new Map();
  for (const t of entries) before.set(t.i, await readFileSafe(root, targetRel(t)));
  for (const t of entries) if ((before.get(t.i).sha256 ?? null) !== t.before || !["present", "absent"].includes(before.get(t.i).state)) {
    await rm(txn, { recursive: true, force: true });
    throw new Fail(1, "race", `${targetRel(t)} changed after the plan was made; nothing was written`);
  }
  for (const t of entries) {
    if (t.before !== null) await writeFile(join(txn, `old-${t.i}`), before.get(t.i).buf, { flag: "wx" });
    if (t.after !== null) await writeFile(join(txn, `new-${t.i}`), t.storage === "draft" ? receipt.buf : cand.get(t.path), { flag: "wx" });
  }
  await writeAtomic(txn, "journal.json", JSON.stringify({ format: FORMAT, draft: name, startedAt: new Date().toISOString(), pid: process.pid, targets: entries }, null, 2) + "\n");
  const made = [];
  try {
    for (const t of entries) {
      const now = await readFileSafe(root, targetRel(t));
      if ((now.sha256 ?? null) !== t.before || (now.state !== "present" && now.state !== "absent")) throw new Fail(1, "race", `${targetRel(t)} changed during promotion`);
      const dir = await ownDir(root, dirname(targetRel(t)), true, made);
      if (t.after === null) await unlink(join(dir, posix.basename(t.path)));
      else await writeAtomic(dir, posix.basename(t.path), t.storage === "draft" ? receipt.buf : cand.get(t.path));
    }
    for (const t of entries) {
      const now = await readFileSafe(root, targetRel(t));
      if (now.state !== (t.after === null ? "absent" : "present") || (now.sha256 ?? null) !== t.after) throw new Fail(1, "race", `${targetRel(t)} changed right after it was written`);
    }
  } catch (e) {
    try {
      // Inspect actual bytes: a syscall may have applied a rename before reporting failure.
      const applied = [];
      for (const t of entries) {
        const now = await readFileSafe(root, targetRel(t)), h = now.sha256 ?? null;
        if (!["present", "absent"].includes(now.state) || (h !== t.before && h !== t.after)) throw new Fail(1, "race", `${targetRel(t)} matches neither transaction side`);
        if (h === t.after) applied.push(t);
      }
      for (const t of applied) await backupOf(txn, t);
      for (const t of applied.reverse()) await restore(root, txn, t);
      for (const d of made.reverse()) await rmdir(d).catch(() => {});
    } catch (r) { throw new Fail(2, "rollback-failed", `promotion failed (${e.message}) and rollback failed (${r.message}); ${TXN} is kept — run recover`, { pending: true }); }
    await rm(txn, { recursive: true, force: true });
    if (!(e instanceof Fail)) e = new Fail(2, "write-failed", `${e.code ?? ""} ${e.message}`.trim());
    throw Object.assign(e, { message: `${e.message}; every applied file was rolled back` });
  }
  // The receipt has been applied and checked before the journal is retired.
  await rm(txn, { recursive: true, force: true });
}
async function backupOf(txn, t) {
  if (t.before === null) return null;
  const old = await readOpen(join(txn, `old-${t.i}`));
  if (old.state !== "present" || old.sha256 !== t.before) throw new Fail(2, "backup-corrupt", `backup of ${t.path} is missing or corrupt`);
  return old.buf;
}
async function restore(root, txn, t) {
  const old = await backupOf(txn, t);
  const dir = await ownDir(root, dirname(targetRel(t)), true);
  if (t.before === null) { await unlink(join(dir, posix.basename(t.path))).catch((e) => { if (e.code !== "ENOENT") throw e; }); return; }
  await writeAtomic(dir, posix.basename(t.path), old);
}

async function cmdRecover(root, o) {
  const inspectTxn = async () => {
    if (!(await exists(join(root, TXN)))) return null;
    const txn = await ownDir(root, TXN, false);
    const j = await readOpen(join(txn, "journal.json"));
    if (j.state === "absent") return { txn, journal: null, targets: [] }; // crashed before any live write
    let journal;
    try { journal = JSON.parse(j.buf.toString("utf8")); } catch { throw new Fail(2, "journal-corrupt", `${TXN}/journal.json is unreadable; inspect it by hand`); }
    if (!obj(journal) || journal.format !== FORMAT || !Array.isArray(journal.targets)) throw new Fail(2, "journal-corrupt", `${TXN}/journal.json is not a ${FORMAT} journal`);
    const targets = [];
    for (const t of journal.targets) {
      if (!obj(t) || normRel(t.path) !== t.path || !Number.isInteger(t.i) || t.i < 0 || targets.some((x) => x.i === t.i || targetRel(x) === targetRel(t)) || ![t.before, t.after].every((h) => h === null || HEX.test(h)) ||
          (t.storage !== undefined && (t.storage !== "draft" || !NAME_RE.test(journal.draft ?? "") || t.path !== `${journal.draft}/draft.json`))) throw new Fail(2, "journal-corrupt", "journal target malformed");
      const now = await readFileSafe(root, targetRel(t));
      const h = now.sha256 ?? null;
      targets.push({ ...t, state: now.state === "refused" ? "foreign" : h === t.before ? "untouched" : h === t.after ? "applied" : "foreign" });
    }
    return { txn, journal, targets };
  };
  const view = (x) => x && { draft: x.journal?.draft ?? null, startedAt: x.journal?.startedAt ?? null, targets: x.targets.map(({ i, ...t }) => t) };
  const foreignFail = (x) => {
    const foreign = x.targets.filter((t) => t.state === "foreign");
    if (foreign.length) throw new Fail(1, "recover-conflict", `${foreign.map((t) => t.path).join(", ")} match neither the pre- nor post-promotion bytes; nothing restored — resolve by hand using ${TXN}/old-* and new-*`, { pending: true, ...view(x) });
  };
  // An interrupted land is put back whole, from its own journal: the spec and the drafts it touched as they were.
  const land = await readLandJournal(root);
  if (land && !o.write) return { exit: 0, pending: true, written: false, draft: null, startedAt: land.startedAt ?? null, targets: [...(land.files ?? new Map()).keys()].map((path) => ({ path, state: "journal" })), action: "put the spec and the drafts back as they were before the land" };
  if (land) return withLock(root, async () => {
    const again = await readLandJournal(root);
    if (again?.files) await restoreSnapshot(root, again.files);
    await rm(join(root, TXN), { recursive: true, force: true });
    await rm(join(root, LAND), { recursive: true, force: true });
    return { exit: 0, pending: false, written: true, draft: null, targets: [...(again?.files ?? new Map()).keys()].map((path) => ({ path, state: "restored" })), action: "rolled back the interrupted land" };
  }, { takeOverDead: true });
  if (!o.write) {
    const x = await inspectTxn();
    if (!x) return { exit: 0, pending: false, written: false };
    foreignFail(x);
    return { exit: 0, pending: true, written: false, ...view(x), action: "roll back every applied file to its pre-promotion bytes" };
  }
  // With --write, also clears a lock left by a writer that is no longer running on this host.
  return withLock(root, async () => {
    const x = await inspectTxn();
    if (!x) return { exit: 0, pending: false, written: true, action: "no pending promotion; lock is clear" };
    foreignFail(x);
    // Validate every needed backup before restoring anything, receipt included.
    for (const t of x.targets) if (t.state === "applied") await backupOf(x.txn, t);
    for (const t of x.targets) if (t.state === "applied") await restore(root, x.txn, t);
    await rm(x.txn, { recursive: true, force: true });
    return { exit: 0, pending: false, written: true, ...view(x), action: "rolled back" };
  }, { takeOverDead: true });
}

// ---------------------------------------------------------------- drafts left behind, and the approved prune
const DAY_MS = 86_400_000, STALE_DAYS = 7;
const daysOf = (o) => (o.days === undefined ? STALE_DAYS : Number(o.days));
// The draft names under one root's drafts directory (no lock, no .txn, no temp dirs). → [name]
async function draftNames(root) {
  const dir = await ownDir(root, DRAFTS, false);
  if (!dir) return [];
  return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && NAME_RE.test(e.name) && !onlyKeptBeside(join(dir, e.name))).map((e) => e.name).sort();
}
// Made, evidence recorded or promoted, whichever is latest. → ms | null
function lastActivity(d) {
  const t = [d?.createdAt, ...(Array.isArray(d?.evidence) ? d.evidence.map((e) => e?.recordedAt) : []), ...(Array.isArray(d?.promotions) ? d.promotions.map((p) => p?.at) : [])]
    .map((x) => (typeof x === "string" ? Date.parse(x) : NaN)).filter(Number.isFinite);
  return t.length ? Math.max(...t) : null;
}
// Every work tree of the root's repository, at the same project prefix, the root first. → [abs root]
function worktreeRoots(root, g) {
  const roots = [root];
  if (!g.git) return roots;
  const r = git(root, ["worktree", "list", "--porcelain", "-z"]);
  if (r.status !== 0) return roots;
  for (const f of r.out.split("\0")) if (f.startsWith("worktree ")) {
    const p = g.prefix ? join(f.slice(9), g.prefix) : f.slice(9);
    if (!roots.some((x) => samePath(x, p)) && existsSync(p)) roots.push(p);
  }
  return roots;
}
// One hash over draft.json and the proposal tree (spec/), so an approval names exactly what was reviewed. → hex | null
async function draftHash(root, name) {
  const raw = await readFileSafe(root, `${draftRel(name)}/draft.json`);
  if (raw.state !== "present") return null;
  try { return sha(`${raw.sha256}
${treePrint(await readTree(root, `${draftRel(name)}/spec`, true))}`); } catch (e) { if (e instanceof Fail) return null; throw e; }
}
async function draftReport(root, name, now, days, tip, branch) {
  const row = { name, worktree: root };
  let a;
  try { a = await analyze(root, name); } catch (e) {
    if (!(e instanceof Fail)) throw e;
    const raw = await readFileSafe(root, `${draftRel(name)}/draft.json`);
    let d = null; try { d = JSON.parse(raw.buf.toString("utf8")); } catch {}
    const last = lastActivity(d);
    return { ...row, createdAt: d?.createdAt ?? null, lastActivity: last && new Date(last).toISOString(), ageDays: last && Math.floor((now - last) / DAY_MS),
      state: "unreadable", reasons: [`${e.code}: ${e.message}`], suggest: "keep", official: false, pending: [], conflict: [], current: [], promotedConflict: [], draftSha256: await draftHash(root, name) };
  }
  const s = await statusOut(root, a);
  const promoted = new Set(withStored(join(root, draftRel(name)), a.d).promotions.flatMap((p) => p.ids ?? []));
  // The one verdict (official.mjs), `official`, is what a reader that holds a branch reads; the lists sort its ids.
  const off = draftOfficial(join(root, SPEC), join(root, draftRel(name)), join(root, DRAFTS), STORED_IO) ?? { official: false, notOfficial: [] };
  // Landed by Sova's merge queue and unchanged since: official where it landed, whatever this folder's own spec says.
  const landedAt = await landedAsIs(root, name, a.d);
  if (landedAt) Object.assign(off, { official: true, notOfficial: [] });
  const not = new Set(off.notOfficial), ids = (f) => s.ids.filter(f).map((i) => i.id);
  const pending = ids((i) => not.has(i.id) && i.current !== "conflict");
  const conflict = ids((i) => not.has(i.id) && i.current === "conflict" && !promoted.has(i.id));
  // Promoted by this draft before, and not official now: counted current here, so its state may read promoted.
  const promotedConflict = ids((i) => not.has(i.id) && i.current === "conflict" && promoted.has(i.id));
  const current = ids((i) => !not.has(i.id) || promotedConflict.includes(i.id));
  const last = lastActivity(a.d), age = last === null ? null : Math.floor((now - last) / DAY_MS), old = age !== null && age > days;
  const reasons = [];
  // Landed: a commit the evidence for a pending id names is on the default branch, or this work tree's own branch
  // was merged into it after the draft was made.
  if (pending.length && tip) {
    const onTip = (c) => git(root, ["merge-base", "--is-ancestor", c, tip]).status === 0;
    const by = new Map();
    for (const id of pending) {
      const e = [...a.d.evidence].reverse().find((x) => x.mode !== "note" && x.ids.some((y) => y.id === id));
      if (e?.mode === "commit" && resolveCommit(root, e.commit) === e.commit && onTip(e.commit)) by.set(e.commit, [...(by.get(e.commit) ?? []), id]);
    }
    for (const [c, ids] of by) reasons.push(`evidence commit ${c.slice(0, 12)} is on ${branch} (${ids.length === 1 ? ids[0] : `${ids.length} ids`})`);
    const head = resolveCommit(root, "HEAD"), own = git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).out?.trim();
    if (!reasons.length && head && own && own !== branch && a.d.base.commit && head !== a.d.base.commit && onTip(head) &&
        git(root, ["merge-base", "--is-ancestor", a.d.base.commit, head]).status === 0)
      reasons.push(`this work tree's branch ${own} was merged into ${branch} after the draft was made`);
  }
  const landed = reasons.length > 0;
  const state = pending.length ? (landed ? "landed" : old ? "old" : "active")
    : conflict.length ? "superseded" : !off.official && !promotedConflict.length ? "active" : current.length ? "promoted" : old ? "empty" : "active";
  if (!off.official && !off.notOfficial.length) reasons.push("not official yet: a manifest key or lines outside any §");
  if (landedAt) reasons.push(`landed on ${typeof landedAt.target === "string" ? landedAt.target : "its target"} at ${landedAt.commit.slice(0, 12)}, unchanged since`);
  if (state === "landed") {
    reasons.push(`pending: ${pending.join(", ")}`);
    const stale = s.ids.filter((i) => pending.includes(i.id) && i.evidence.state !== "valid").map((i) => `${i.id} (${i.evidence.state})`);
    if (stale.length) reasons.push(`evidence to re-record before promoting: ${stale.join(", ")}`);
  }
  if (state === "old") reasons.push(`pending: ${pending.join(", ")}`, `no activity for ${age} days (limit ${days})`);
  if (state === "superseded") reasons.push(`current changed differently: ${conflict.join(", ")}`, ...(current.length ? [`already current: ${current.join(", ")}`] : []));
  if (state === "promoted" && current.length) reasons.push(`already current: ${current.join(", ")}`);
  if (state === "empty") reasons.push(`changes nothing, and no activity for ${age} days (limit ${days})`);
  if (conflict.length && pending.length) reasons.push(`also in conflict: ${conflict.join(", ")}`);
  if (s.proposedGraph.exit === 2) reasons.push("the draft graph does not load (exit 2)");
  const suggest = state === "landed" ? "promote" : ["promoted", "superseded", "empty"].includes(state) ? "delete" : "keep";
  return { ...row, purpose: a.d.purpose ?? null, createdAt: a.d.createdAt, lastActivity: last && new Date(last).toISOString(), ageDays: age,
    state, reasons, suggest, official: off.official, pending, conflict, current, promotedConflict, draftSha256: await draftHash(root, name) };
}
async function cmdDrafts(root, o) {
  const g = await gitInfo(root), days = daysOf(o), now = Date.now();
  const branch = g.git ? defaultBranch(root) : null, tip = branch && resolveCommit(root, `refs/heads/${branch}`);
  const drafts = [];
  for (const r of o.worktrees ? worktreeRoots(root, g) : [root]) {
    let names;
    try { names = await draftNames(r); } catch (e) { drafts.push({ name: null, worktree: r, state: "unreadable", reasons: [e.message], suggest: "keep" }); continue; }
    for (const n of names) drafts.push(await draftReport(r, n, now, days, tip, branch));
  }
  const counts = {};
  for (const d of drafts) counts[d.state] = (counts[d.state] ?? 0) + 1;
  return { exit: drafts.some((d) => d.state !== "active") ? 1 : 0, defaultBranch: branch, days, counts, drafts };
}
// Other drafts in this root older than the age limit, from draft.json alone (cheap): `drafts` says which are left behind.
async function staleDraftsNote(root, o) {
  const days = daysOf(o), now = Date.now();
  let n = 0;
  for (const name of await draftNames(root).catch(() => [])) {
    if (name === o.name) continue;
    const raw = await readFileSafe(root, `${draftRel(name)}/draft.json`);
    let d = null; try { d = JSON.parse(raw.buf.toString("utf8")); } catch {}
    const last = lastActivity(d);
    if (last === null || now - last > days * DAY_MS) n++;
  }
  return n ? { staleDrafts: { count: n, days, command: `sova-spec-draft.mjs drafts --root ${root}${o.days === undefined ? "" : ` --days ${days}`}` } } : {};
}
// The approved list: one draft per line, NAME [draftSha256]; `#` starts a comment. → [{name, sha256?}]
async function approvedList(file) {
  const r = await readOpen(resolve(file));
  if (r.state !== "present") throw new Fail(2, "usage", `--approved ${file}: ${r.why ?? r.state}`);
  const list = new Map();
  for (const [i, raw] of r.buf.toString("utf8").split(/\r?\n/).entries()) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const [name, h, ...more] = line.split(/\s+/);
    if (!NAME_RE.test(name) || more.length || (h !== undefined && !HEX.test(h))) throw new Fail(2, "usage", `--approved ${file} line ${i + 1}: expected NAME [draftSha256], got "${line}"`);
    if (list.has(name) && list.get(name).sha256 !== h) throw new Fail(2, "usage", `--approved ${file}: ${name} is listed twice with different hashes`);
    list.set(name, { name, ...(h ? { sha256: h } : {}) });
  }
  return [...list.values()];
}
// A draft's folder deleted whole, what is kept beside it included: a folder of theirs that can't be listed is opened
// first (rm reports one while it is still deleting the rest, so it can't be tried again after).
async function rmDraft(dir) {
  const unlock = async (d) => {
    if (!(await lstat(d).catch(() => null))?.isDirectory()) return;
    await chmod(d, 0o700).catch(() => {});
    for (const x of await readdir(d).catch(() => [])) await unlock(join(d, x));
  };
  for (const x of [AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR]) await unlock(join(dir, x));
  await rm(dir, { recursive: true, force: true });
}
async function cmdPrune(root, o) {
  if (o.official) return pruneOfficial(root, o);
  const list = await approvedList(o.approved);
  const inspect = async () => {
    const refusals = [], targets = [];
    if (await exists(join(root, TXN))) refusals.push({ code: "pending-transaction", message: `${TXN} exists: a promotion was interrupted; run recover first` });
    for (const x of list) {
      const dir = await draftDir(root, x.name).catch((e) => { refusals.push({ code: "storage-refused", message: e.message }); return undefined; });
      if (dir === undefined) continue;
      if (dir === null) { refusals.push({ code: "draft-missing", message: `no draft ${draftRel(x.name)}` }); continue; }
      const h = await draftHash(root, x.name);
      if (x.sha256 && h !== x.sha256) { refusals.push({ code: "draft-changed", message: `${x.name}: draft.json and spec/ are not the ${x.sha256.slice(0, 12)} the list approved (changed since, or unreadable)` }); continue; }
      targets.push({ name: x.name, draft: draftRel(x.name), draftSha256: h });
    }
    return { refusals, targets };
  };
  if (!o.write) {
    const p = await inspect();
    return { exit: p.refusals.length ? 1 : 0, written: false, deleted: [], wouldDelete: p.targets, refusals: p.refusals };
  }
  return withLock(root, async () => {
    const p = await inspect();
    if (p.refusals.length) throw new Fail(1, p.refusals[0].code, `prune refused (${p.refusals.length} reason(s)); nothing was deleted`, { written: false, deleted: [], wouldDelete: p.targets, refusals: p.refusals });
    const dir = await ownDir(root, DRAFTS, false), deleted = [];
    for (const t of p.targets) {
      // Out of the name first, so a draft is either whole under its name or gone.
      const gone = join(dir, `.prune-${randomBytes(6).toString("hex")}`);
      await rename(join(dir, t.name), gone);
      await rmDraft(gone);
      deleted.push(t);
    }
    return { exit: 0, written: true, deleted, refusals: [] };
  });
}

// `prune --official [--from DIR]`: each draft folder in the project's own drafts folder, or in DIR (copies kept outside
// the project), read against the project's current spec by the one rule (official.mjs), with no Git: deleted only when
// it changes at least one claim and every one is official. Anything else, or anything unreadable, is kept. In the
// project it runs under the lock and refuses an interrupted promotion.
async function pruneOfficial(root, o) {
  const here = o.from === undefined, from = here ? join(root, DRAFTS) : resolve(o.from);
  if (!here && !(await lstat(from).catch(() => null))?.isDirectory()) throw new Fail(2, "usage", `--from ${o.from}: not a directory`);
  const specDir = await ownDir(root, SPEC, false);
  const inspect = async () => {
    const refusals = here && (await exists(join(root, TXN))) ? [{ code: "pending-transaction", message: `${TXN} exists: a promotion was interrupted; run recover first` }] : [];
    const targets = [], kept = [], dir = here ? await ownDir(root, DRAFTS, false) : from;
    for (const e of dir ? (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1)) : []) {
      if (!NAME_RE.test(e.name) || (e.isDirectory() && onlyKeptBeside(join(dir, e.name)))) continue;
      const where = join(dir, e.name), draft = here ? draftRel(e.name) : where, r = e.isDirectory() ? draftOfficial(specDir, where, dir, here ? STORED_IO : undefined) : undefined;
      if (!r) kept.push({ name: e.name, draft, state: "unreadable", reasons: [e.isDirectory() ? "draft.json is missing or unreadable" : "not a plain directory"] });
      else if (r.official && r.changed) targets.push({ name: e.name, draft });
      else kept.push({ name: e.name, draft, state: r.changed ? "pending" : "empty",
        reasons: r.changed ? [`not official yet: ${r.notOfficial.join(", ") || "a manifest key or lines outside any §"}`] : ["changes nothing, so nothing confirms it"] });
    }
    return { refusals, targets, kept, dir };
  };
  const out = (p, written, deleted) => ({ exit: p.refusals.length ? 1 : 0, mode: "official", ...(here ? {} : { from }), written, deleted, ...(written ? {} : { wouldDelete: p.targets }), kept: p.kept, refusals: p.refusals });
  if (!o.write) return out(await inspect(), false, []);
  const go = async () => {
    const p = await inspect();
    if (p.refusals.length) throw new Fail(1, p.refusals[0].code, `prune refused (${p.refusals.length} reason(s)); nothing was deleted`, out(p, false, []));
    const deleted = [];
    for (const t of p.targets) {
      // Out of the name first, so a draft is either whole under its name or gone.
      const gone = join(p.dir, `.prune-${randomBytes(6).toString("hex")}`);
      await rename(join(p.dir, t.name), gone);
      await rmDraft(gone);
      deleted.push(t);
    }
    return out(p, true, deleted);
  };
  return here ? withLock(root, go) : go();
}

// ---------------------------------------------------------------- merge-manifest
// Record-level three-way merge of manifest.json: each claim record and each top-level key merges on its own; the
// same key changed differently on both sides is a conflict, and a conflict writes nothing. Claim prose files are
// merge-claims' (below).
function mergeValue(b, o, t) {
  const [cb, co, ct] = [canon(b), canon(o), canon(t)];
  if (co === ct) return { v: o };
  if (co === cb) return { v: t, from: "theirs" };
  if (ct === cb) return { v: o };
  return { conflict: true };
}
// A record both sides changed: its list of open differences merges by its ids, the rest as any value.
function mergeRecord(b, o, t) {
  const r = mergeValue(b, o, t);
  if (!r.conflict || !obj(o) || !obj(t)) return r;
  const rest = mergeValue(obj(b) ? withOpenIds(b, []) : undefined, withOpenIds(o, []), withOpenIds(t, []));
  if (rest.conflict) return r;
  const v = withOpenIds(rest.v, mergeOpenIds(openIdsOf(b), openIdsOf(o), openIdsOf(t)));
  return { v, ...(canon(v) === canon(o) ? {} : { from: "theirs" }) };
}
function mergeObjects(b, o, t, kind, conflicts, taken) {
  const out = {};
  for (const k of uniqOrdered([...Object.keys(o), ...Object.keys(t)])) {
    const r = (kind === "claim" ? mergeRecord : mergeValue)(b[k], o[k], t[k]);
    if (r.conflict) { conflicts.push({ key: k, kind }); continue; }
    if (r.from === "theirs") taken.push({ key: k, kind, action: t[k] === undefined ? "delete" : o[k] === undefined ? "add" : "replace" });
    if (r.v !== undefined) out[k] = r.v;
  }
  return out;
}
const uniqOrdered = (a) => [...new Set(a)];
// Claim records with `added` (new to them) put in place, so the key order doesn't depend on landing order: right
// before the first record of the same area (the id up to "/") that sorts after it, else right after that area's
// last record; an area's first record goes right before the first record whose area sorts after its own, or last.
// Records already there keep their place.
const areaOf = (id) => id.slice(0, id.indexOf("/") >>> 0);
// (The one copy lives in the layout module.)
export const withNewRecords = placeNewRecords;
function mergeManifests(bText, oText, tText) {
  const parse = (text, side) => {
    if (text === null || !text.trim()) return {};
    let m;
    try { m = JSON.parse(text); } catch (e) { throw new Fail(2, "manifest-unreadable", `${side} manifest.json: ${e.message}`); }
    if (!obj(m) || (layoutOf(m) === 1 && m.claims !== undefined && !obj(m.claims))) throw new Fail(2, "manifest-unreadable", `${side} manifest.json is not an object with an object claims`);
    // Layout 2's root holds no records (its claims is a pointer): merge its settings, keep the pointer.
    return layoutOf(m) === 2 && !obj(m.claims) ? { ...m, claims: {} } : m;
  };
  const [b, o, t] = [parse(bText, "base"), parse(oText, "ours"), parse(tText, "theirs")];
  const v2 = layoutOf(o) === 2 && layoutOf(t) === 2;
  const conflicts = [], taken = [];
  const meta = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== "claims"));
  const top = mergeObjects(meta(b), meta(o), meta(t), "meta", conflicts, taken);
  const merged0 = mergeObjects(b.claims ?? {}, o.claims ?? {}, t.claims ?? {}, "claim", conflicts, taken);
  // Ours' records in ours' order; records only theirs has go where promotion would have put them.
  const claims = withNewRecords(Object.fromEntries(Object.entries(merged0).filter(([k]) => k in (o.claims ?? {}))),
    Object.fromEntries(Object.entries(merged0).filter(([k]) => !(k in (o.claims ?? {})))));
  // Ours' key order, with claims where ours had them (or last).
  const merged = {};
  for (const k of uniqOrdered([...Object.keys(o), ...Object.keys(top), "claims"])) if (k === "claims") merged.claims = v2 ? CLAIMS_POINTER : claims; else if (k in top) merged[k] = top[k];
  return { conflicts, taken, text: JSON.stringify(merged, null, 2) + "\n" };
}
const versionOf = (text) => { try { const m = JSON.parse(text); return obj(m) ? layoutOf(m) : null; } catch { return null; } };
// The layout a merge in progress happens in: 2 only when ours and theirs (MERGE_HEAD, when there is one) are both 2.
function mergeLayout(root) {
  const top = git(root, ["rev-parse", "--show-prefix"]), pre = top.status === 0 ? top.out.trim().replace(/\/$/, "") : "";
  const lay = (rev) => { const s = readSpecGit(root, rev, { prefix: pre, specRel: SPEC }); return s.state === "present" ? s.layout : 1; };
  return lay("HEAD") === 2 && (resolveCommit(root, "MERGE_HEAD") === null || lay("MERGE_HEAD") === 2) ? 2 : 1;
}
// Index mode across layouts, or over per-area record files: base, ours and theirs from the merge's commits, merged
// per record and per setting, written in the default branch tip's layout. → the merge-manifest result
async function mergeAcrossLayouts(root, g, o) {
  const mergeHead = resolveCommit(root, "MERGE_HEAD");
  if (!mergeHead) throw new Fail(2, "not-merging", "records in per-area files are merged from the merge's own commits, and no merge is in progress (MERGE_HEAD is missing: a rebase or cherry-pick?); abort it and merge instead");
  const mb = git(root, ["merge-base", "HEAD", mergeHead]), base = mb.status === 0 ? mb.out.trim() : null;
  const side = (rev, name) => {
    if (!rev) return { layout: null, meta: {}, records: {}, order: [] };
    const s = readSpecGit(root, rev, { prefix: g.prefix ?? "", specRel: SPEC });
    if (s.state === "error") throw new Fail(2, "git-failed", s.message);
    if (s.state === "absent") return { layout: null, meta: {}, records: {}, order: [] };
    const bad = s.problems.find((p) => p.code !== "symlink-refused");
    if (bad || !s.manifest) throw new Fail(2, bad?.code ?? "manifest-unreadable", `${name} (${rev.slice(0, 12)}): ${bad?.message ?? "records unreadable"}`);
    return { layout: s.layout, meta: Object.fromEntries(Object.entries(s.meta).filter(([k]) => k !== "formatVersion")), records: s.records, order: Object.keys(s.manifest) };
  };
  const [b, ours, theirs] = [side(base, "base"), side("HEAD", "ours"), side(mergeHead, "theirs")];
  const conflicts = [], taken = [];
  const top = mergeObjects(b.meta, ours.meta, theirs.meta, "meta", conflicts, taken);
  const merged0 = mergeObjects(b.records, ours.records, theirs.records, "claim", conflicts, taken);
  const records = withNewRecords(Object.fromEntries(Object.entries(merged0).filter(([k]) => k in ours.records)),
    Object.fromEntries(Object.entries(merged0).filter(([k]) => !(k in ours.records))));
  const tip = defaultBranch(root), tipSide = tip ? readSpecGit(root, tip, { prefix: g.prefix ?? "", specRel: SPEC }) : null;
  const layout = tipSide?.state === "present" ? tipSide.layout : theirs.layout ?? ours.layout ?? 1;
  const manifest = {};
  for (const k of uniqOrdered(["formatVersion", ...ours.order, ...Object.keys(top), "claims"])) if (k === "claims") manifest.claims = records; else if (k === "formatVersion") manifest.formatVersion = layout; else if (k in top) manifest[k] = top[k];
  const out = { mode: "index", layouts: { base: b.layout, ours: ours.layout, theirs: theirs.layout, written: layout }, conflicts, fromTheirs: taken, written: false };
  const branch = tip || "master";
  if (conflicts.length) {
    const dirKinds = manifest.grammar?.directoryKinds ?? ["section"];
    const areas = conflicts.filter((c) => c.kind === "claim").map((c) => `${SPEC}/${manifest.grammar?.claimsRoot?.replace(/\/+$/, "") || "claims"}/${claimFileOfId(c.key, dirKinds)}`);
    throw new Fail(1, "manifest-conflict", `${conflicts.length} key(s) changed differently on both sides (${conflicts.map((c) => `${c.kind} ${c.key}`).join(", ")}); nothing was written: ${mergeRecovery(branch, layout, areas)}`, out);
  }
  if (!o.write) return { exit: 0, ...out };
  const files = await withLock(root, async () => {
    await refusePending(root);
    const dir = await ownDir(root, SPEC, false);
    const croot = (manifest.grammar?.claimsRoot ?? "claims/").replace(/\/+$/, "");
    const prev = [];
    const walk = async (sub) => { for (const e of await readdir(join(dir, sub), { withFileTypes: true }).catch(() => [])) { const p = `${sub}/${e.name}`; if (e.isDirectory()) await walk(p); else if (e.isFile() && isRecordFile(p, croot)) prev.push(p); } };
    await walk(croot);
    const written = [];
    for (const [p, text] of serialize(layout, manifest, { prevRecordFiles: prev })) {
      if (text === null) { await unlink(join(dir, p)).catch((e) => { if (e.code !== "ENOENT") throw e; }); written.push(`${SPEC}/${p}`); continue; }
      await writeAtomic(await ownDir(root, `${SPEC}/${dirname(p)}`.replace(/\/\.$/, ""), true), posix.basename(p), text);
      written.push(`${SPEC}/${p}`);
    }
    return written;
  });
  return { exit: 0, ...out, written: true, files,
    next: `run sova-spec.mjs check, resolve any claim-file (*.md) conflicts, then git add ${SPEC}/manifest.json and the record files it wrote (never the claims folder whole while a claim file still has conflict markers)` };
}
const claimFileOfId = (id, dirKinds) => {
  const [ns, name] = id.slice(1).split("/"), parts = ns.split(".");
  return (dirKinds.includes(parts[0]) ? [...parts, name].join("/") : parts.length > 1 ? `${parts[0]}/${parts[1]}` : `${ns}/${name}`) + ".json";
};
async function cmdMergeManifest(root, o) {
  const driver = o.ours !== undefined;
  let texts, target;
  if (driver) {
    const read = async (p, side) => {
      const r = await readOpen(resolve(p));
      if (r.state === "absent" && side === "base") return null;
      if (r.state !== "present") throw new Fail(2, "file-refused", `--${side} ${p}: ${r.why ?? r.state}`);
      return r.buf.toString("utf8");
    };
    texts = [await read(o.base, "base"), await read(o.ours, "ours"), await read(o.theirs, "theirs")];
    target = resolve(o.ours);
    // Sides in different layouts: Git keeps its conflict, and the index mode finishes it once Git stops.
    const vs = texts.map((t) => (t === null || !t.trim() ? null : versionOf(t)));
    if (vs.includes(2) && vs.some((v) => v === 1))
      throw new Fail(1, "layout-mismatch", `the merge's sides keep records in different layouts (base ${vs[0] ?? "none"}, ours ${vs[1]}, theirs ${vs[2]}); nothing was written and Git keeps manifest.json conflicted: when the merge stops, run sova-spec-draft.mjs merge-manifest --root ${root} --write, which merges per record and writes the default branch's layout`,
        { mode: "driver", conflicts: [], fromTheirs: [], written: false });
  } else {
    const g = await gitInfo(root);
    if (!g.git) throw new Fail(2, "not-git", "merge-manifest without --base/--ours/--theirs reads Git's index stages; this is not a Git project");
    const path = `${g.prefix ? `${g.prefix}/` : ""}${SPEC}/manifest.json`;
    const stages = git(root, ["ls-files", "-u", "-z", "--full-name", "--", `${SPEC}/manifest.json`]);
    const have = new Set(stages.out?.split("\0").filter(Boolean).map((l) => l.split(/\s+/)[2]) ?? []);
    // Per-area record files in conflict, or a side in layout 2: merged from the commits, across layouts.
    const recs = (git(root, ["ls-files", "-u", "-z", "--", SPEC]).out ?? "").split("\0").filter(Boolean).map((l) => l.split("\t")[1]).filter((p) => p.endsWith(".json") && !p.endsWith("/manifest.json") && p !== "manifest.json");
    const stageV = (n) => { if (!have.has(n)) return null; const r = git(root, ["cat-file", "blob", `:${n}:${path}`]); return r.status === 0 ? versionOf(r.out) : null; };
    const mixedNow = () => resolveCommit(root, "MERGE_HEAD") !== null && readSpecFs(root, SPEC).problems?.some((p) => p.code === "layout-mixed");
    if (recs.length || ["1", "2", "3"].some((n) => stageV(n) === 2) || (!have.has("2") && mixedNow())) return mergeAcrossLayouts(root, g, o);
    if (!have.has("2") || !have.has("3")) throw new Fail(1, "not-conflicted", `${SPEC}/manifest.json is not in a merge conflict (no index stages 2 and 3); nothing to merge`);
    const stage = (n) => { if (!have.has(n)) return null; const r = git(root, ["cat-file", "blob", `:${n}:${path}`]); if (r.status !== 0) throw new Fail(2, "git-failed", `git cat-file :${n}:${path}: ${r.err.trim()}`); return r.out; };
    texts = [stage("1"), stage("2"), stage("3")];
  }
  const m = mergeManifests(...texts);
  const out = { mode: driver ? "driver" : "index", conflicts: m.conflicts, fromTheirs: m.taken, written: false };
  if (m.conflicts.length) throw new Fail(1, "manifest-conflict", `${m.conflicts.length} key(s) changed differently on both sides (${m.conflicts.map((c) => `${c.kind} ${c.key}`).join(", ")}); nothing was written: ${mergeRecovery((!driver && defaultBranch(root)) || "master")}`, out);
  if (!o.write) return { exit: 0, ...out };
  if (driver) await writeAtomic(dirname(target), posix.basename(target.split("\\").join("/")), m.text);
  else await withLock(root, async () => { await refusePending(root); await writeAtomic(await ownDir(root, SPEC, false), "manifest.json", m.text); });
  return { exit: 0, ...out, written: true, ...(driver ? {} : { next: `run sova-spec.mjs check, resolve any claims/ conflicts, then git add ${SPEC}/manifest.json` }) };
}

// ---------------------------------------------------------------- merge-claims
// A Git merge driver for one claim file: the promotion's per-declaration merge (mergeSpans) with the merge base,
// ours and theirs as base, current and draft. Declarations come from the file's own headings, as the core reads them,
// without loading a graph (mid-merge, the rest of the tree may not load). Anything it can't merge per declaration
// gets Git's own line merge, markers and all, so no side's prose is lost; a conflict exits 1 for Git to report.
function cutText(text) {
  const spans = declarationSpans(text);
  if (new Set(spans.map((d) => d.id)).size !== spans.length) return null;
  return cutFile(Buffer.from(text, "utf8"), new Map(spans.map((d) => [d.id, { file: "", lines: d.lines }])), "");
}
function mergeClaimTexts(root, bText, oText, tText) {
  const cuts = [bText, oText, tText].map(cutText);
  const m = cuts.every(Boolean) ? mergeSpans(...cuts, (b, c, p) => mergeBlocks(root, b, c, p)) : null;
  if (!m) return { why: "the file can't be merged per declaration (no declarations, a carriage return, or kept declarations reordered)" };
  if (m.conflicts) return { conflicts: m.conflicts };
  // A declaration both sides changed in the same or neighbouring blocks: the file keeps Git's markers around them.
  if (m.marked.length) return { conflicts: m.marked.map((id) => `${id} (the same or neighbouring blocks)`), marked: m.text };
  // Like promotion's read-back: the merged file must cut into exactly the declarations it was built from.
  const back = cutText(m.text);
  const same = back && back.spans.length === m.ids.size && back.spans.every((s) => m.ids.get(s.id) === s.text);
  return same ? { text: m.text } : { why: "the per-declaration merge does not read back as the declarations it was built from" };
}
async function cmdMergeClaims(root, o) {
  if ([o.base, o.ours, o.theirs].some((x) => x === undefined)) throw new Fail(2, "usage", "merge-claims takes all of --base, --ours and --theirs (a merge driver's %O %A %B)");
  const read = async (p, side) => {
    const r = await readOpen(resolve(p));
    if (r.state === "absent" && side === "base") return "";
    if (r.state !== "present") throw new Fail(2, "file-refused", `--${side} ${p}: ${r.why ?? r.state}`);
    return r.buf.toString("utf8");
  };
  const texts = [await read(o.base, "base"), await read(o.ours, "ours"), await read(o.theirs, "theirs")];
  const target = resolve(o.ours), path = o.path[0] ?? null;
  const save = (data) => writeAtomic(dirname(target), posix.basename(target.split("\\").join("/")), data);
  const m = mergeClaimTexts(root, ...texts);
  if (m.marked !== undefined) {
    if (o.write) await save(m.marked);
    throw new Fail(1, "claims-conflict", `${path ?? "the claim file"}: changed differently on both sides: ${m.conflicts.join(", ")}; ${o.write ? "Git's conflict markers are in the file, around both sides' blocks" : "nothing was written"}; then ${mergeRecovery(defaultBranch(root) || "master", mergeLayout(root), path ? [path] : [])}`,
      { mode: "driver", path, merge: "blocks", conflicts: m.conflicts, written: !!o.write });
  }
  if (m.text !== undefined) {
    if (o.write) await save(m.text);
    return { exit: 0, mode: "driver", path, merge: "declarations", conflicts: [], written: !!o.write };
  }
  // Git's line merge of the three sides, as Git would have done without this driver.
  const tmp = await mkdtemp(join(tmpdir(), "sova-spec-merge-claims-"));
  let r;
  try {
    const f = ["ours", "base", "theirs"].map((n) => join(tmp, n));
    await Promise.all([texts[1], texts[0], texts[2]].map((t, k) => writeFile(f[k], t)));
    r = git(root, ["merge-file", "-p", "-L", "ours", "-L", "base", "-L", "theirs", ...f], true);
  } finally { await rm(tmp, { recursive: true, force: true }); }
  if (r.status === null || r.status < 0 || r.status > 127) throw new Fail(2, "git-failed", `git merge-file: ${r.error ?? r.err.trim()}`);
  if (o.write) await save(r.out);
  const out = { mode: "driver", path, merge: "lines", conflicts: m.conflicts ?? [], ...(m.why ? { why: m.why } : {}), written: !!o.write };
  if (r.status === 0 && !m.conflicts) return { exit: 0, ...out };
  throw new Fail(1, "claims-conflict", `${path ?? "the claim file"}: ${m.conflicts ? `changed differently on both sides: ${m.conflicts.join(", ")}` : `${m.why}, and Git's line merge conflicts`}; ${o.write ? "Git's conflict markers are in the file, with both sides' prose" : "nothing was written"}; then ${mergeRecovery(defaultBranch(root) || "master", mergeLayout(root), path ? [path] : [])}`, out);
}

// ---------------------------------------------------------------- migrate
// Convert a spec tree between layout 1 (every record in manifest.json) and layout 2 (each area's records beside its
// claim file), or finish a mixed one. Records, settings and the core's check must be the same before and after.
const checkPrint = (j, root) => JSON.stringify({ declarations: j.declarations, counts: j.counts, frontier: j.frontier, code: j.code,
  findings: j.findings.map(({ file, ...f }) => ({ ...f, ...(file && !/manifest\.json$|\.json$/.test(file) ? { file } : {}) })) }).split(root).join("<root>");
const metaPrint = (m) => canon(Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => k !== "claims" && k !== "formatVersion")));
// A raw tree's records, in whatever layout (mixed included). → {layout: 1|2|"mixed", manifest (every record under claims), recordFiles}
function treeRecords(t, rel, root) {
  const croot = t.claimsRoot, inClaims = (p) => p.slice(croot.length + 1);
  const recordFiles = [...t.files.keys()].filter((p) => isRecordFile(p, croot));
  const texts = new Map(recordFiles.map((p) => [inClaims(p), t.files.get(p).buf.toString("utf8")]));
  const mds = new Set([...t.files.keys()].filter((p) => p.startsWith(`${croot}/`) && p.endsWith(".md")).map(inClaims));
  const m = t.manifest, rootRecs = obj(m.claims) ? m.claims : {};
  const as2 = assemble({ ...m, formatVersion: 2, claims: CLAIMS_POINTER }, texts, mds, { specRel: rel });
  const fileRecs = as2.records, nFile = Object.keys(fileRecs).length;
  const v = layoutOf(m), mixed = v === 2 ? obj(m.claims) : nFile > 0 && recordFiles.some((p) => /"§/.test(t.files.get(p).buf.toString("utf8")));
  if (v === 2 || mixed) {
    const bad = as2.problems.find((p) => p.code !== "records-orphaned" && p.code !== "manifest-unreadable");
    if (bad) throw new Fail(2, bad.code, `${bad.message}; nothing was converted`);
  }
  if (!mixed) return { layout: v, manifest: v === 2 ? as2.manifest : m, recordFiles: v === 2 ? recordFiles : [] };
  const differ = Object.keys(fileRecs).filter((id) => id in rootRecs && canon(rootRecs[id]) !== canon(fileRecs[id]));
  if (differ.length) throw new Fail(2, "record-duplicate", `${differ.slice(0, 5).join(", ")}${differ.length > 5 ? ", …" : ""}: a record in manifest.json "claims" differs from the one in its area's record file; settle which is right by hand (keep one), then run migrate again; nothing was converted`);
  const only = Object.fromEntries(Object.entries(fileRecs).filter(([id]) => !(id in rootRecs)));
  const manifest = { ...m, claims: withNewRecords(rootRecs, only) };
  return { layout: "mixed", manifest, recordFiles };
}
// The files tree `t` becomes in layout `to`, checked by reading them back: Map(rel → Buffer | null).
function convertTree(t, rel, root, to) {
  const r = treeRecords(t, rel, root);
  const writes = recordWrites(to, r.manifest, { recordFiles: r.recordFiles });
  // Read the written form back through the shared module: the same ids, records and settings.
  const after = new Map([...t.files].map(([p, f]) => [p, f.buf]));
  for (const [p, b] of writes) if (b === null) after.delete(p); else after.set(p, b);
  const rootObj = JSON.parse(after.get("manifest.json").toString("utf8")), croot = t.claimsRoot, inClaims = (p) => p.slice(croot.length + 1);
  const texts = new Map([...after].filter(([p]) => isRecordFile(p, croot)).map(([p, b]) => [inClaims(p), b.toString("utf8")]));
  const mds = new Set([...after.keys()].filter((p) => p.startsWith(`${croot}/`) && p.endsWith(".md")).map(inClaims));
  const back = assemble(rootObj, to === 2 ? texts : new Map(), mds, { specRel: rel });
  const want = r.manifest.claims ?? {}, got = back.manifest?.claims ?? {};
  const identity = {
    ids: canon(Object.keys(want).sort()) === canon(Object.keys(got).sort()),
    records: Object.keys(want).every((id) => canon(want[id]) === canon(got[id])),
    meta: metaPrint(r.manifest) === metaPrint(back.manifest),
    layout: back.layout === to && !back.problems.some((p) => p.code === "layout-mixed"),
  };
  return { from: r.layout, to, writes: new Map([...writes].filter(([p, b]) => (b === null ? t.files.has(p) : t.files.get(p)?.sha256 !== sha(b)))), identity, records: Object.keys(want).length,
    recordFiles: [...writes].filter(([p, b]) => b !== null && isRecordFile(p, croot)).length };
}
// The default branch tip's layout, for finishing a mixed tree. → 1 | 2 | null
function tipLayout(root, g) {
  const tip = g.git && defaultBranch(root);
  if (!tip) return null;
  const s = readSpecGit(root, tip, { prefix: g.prefix ?? "", specRel: SPEC });
  return s.state === "present" ? s.layout : null;
}
async function draftPrint(root, name) {
  const strip = (x) => JSON.parse(JSON.stringify(x));
  try { return canon({ status: strip(await cmdStatus(root, { name })), diff: strip(await cmdDiff(root, { name })) }); }
  catch (e) { if (e instanceof Fail) return `fail ${e.code}`; throw e; }
}
async function cmdMigrate(root, o) {
  const g = await gitInfo(root);
  const cur = await readTree(root, SPEC, true, { raw: true });
  const names = o.drafts ? await draftNames(root) : o.draft !== undefined ? [o.draft] : [];
  for (const n of names) if (!(await draftDir(root, n))) throw new Fail(2, "draft-missing", `no draft ${draftRel(n)}`);
  // What converts: the current spec (unless only --draft is named) and the named drafts' base/ and spec/.
  const onlyDraft = o.draft !== undefined;
  const pick = (r) => (o.reverse ? 1 : r.layout === "mixed" ? tipLayout(root, g) ?? 2 : 2);
  const plans = [];
  if (!onlyDraft) {
    if (!cur.exists) throw new Fail(2, "spec-missing", `${SPEC}/manifest.json does not exist; there is nothing to convert`);
    const r = treeRecords(cur, SPEC, root), to = pick(r);
    if (r.layout !== to) plans.push({ where: SPEC, tree: cur, ...convertTree(cur, SPEC, root, to) });
    else if (!o.drafts) throw new Fail(1, `already-v${to}`, `${SPEC} is already in format version ${to}; nothing to convert`, { from: r.layout, to, written: false });
  }
  const draftPlans = [];
  for (const n of names) {
    const parts = [];
    for (const side of ["base", "spec"]) {
      const rel = `${draftRel(n)}/${side}`, t = await readTree(root, rel, true, { raw: true });
      if (!t.exists) continue;
      const r = treeRecords(t, rel, root), to = pick(r);
      if (r.layout === to) continue;
      const part = { side, where: rel, tree: t, ...convertTree(t, rel, root, to) };
      // Back to a layout this draft was converted from: its kept bytes, when its records and settings still match them.
      const kept = await readFileSafe(root, `${draftRel(n)}/.layout-backup/v${to}/${side}/manifest.json`);
      if (kept.state === "present" && to === 1) {
        let k = null;
        try { k = JSON.parse(kept.buf.toString("utf8")); } catch { k = null; }
        const now = treeRecords(t, rel, root).manifest;
        if (obj(k) && layoutOf(k) === 1 && canon(k.claims ?? {}) === canon(now.claims ?? {}) && metaPrint(k) === metaPrint(now)) { part.writes.set("manifest.json", kept.buf); part.restored = true; }
      }
      parts.push(part);
    }
    draftPlans.push({ name: n, parts });
  }
  if (!plans.length && !draftPlans.some((d) => d.parts.length) && !onlyDraft) throw new Fail(1, `already-v${o.reverse ? 1 : 2}`, `${SPEC} and its drafts are already in format version ${o.reverse ? 1 : 2}; nothing to convert`, { written: false });
  if (onlyDraft && !draftPlans[0].parts.length) throw new Fail(1, `already-v${o.reverse ? 1 : 2}`, `draft ${o.draft} is already in format version ${o.reverse ? 1 : 2}; nothing to convert`, { written: false });
  const all = [...plans, ...draftPlans.flatMap((d) => d.parts)];
  const identity = { ids: all.every((p) => p.identity.ids), records: all.every((p) => p.identity.records), meta: all.every((p) => p.identity.meta), layout: all.every((p) => p.identity.layout) };
  const summary = () => ({ from: plans[0]?.from ?? draftPlans.find((d) => d.parts.length)?.parts[0].from, to: plans[0]?.to ?? (o.reverse ? 1 : 2),
    records: plans[0]?.records ?? null, recordFiles: plans[0]?.recordFiles ?? null,
    files: plans[0] ? [...plans[0].writes].map(([p, b]) => ({ path: `${SPEC}/${p}`, action: b === null ? "delete" : plans[0].tree.files.has(p) ? "replace" : "create" })) : [],
    drafts: draftPlans.map((d) => ({ name: d.name, parts: d.parts.map((p) => ({ side: p.side, from: p.from, to: p.to, files: p.writes.size, ...(p.restored ? { restored: true } : {}) })) })) });
  if (!Object.values(identity).every(Boolean)) throw new Fail(2, "identity-failed", `converting would not read back as the same records and settings (${Object.entries(identity).filter(([, v]) => !v).map(([k]) => k).join(", ")}); nothing was written`, { identity, written: false });
  // The core's own reading of the converted current spec, in a scratch copy, before anything is written.
  if (plans.length) {
    // Both sides in scratch copies of the same shape (the spec alone), so only the layout differs between them.
    const tmp = await mkdtemp(join(tmpdir(), "sova-spec-migrate-"));
    try {
      const now = new Map([...cur.files].map(([p, f]) => [p, f.buf])), after = new Map(now);
      for (const [p, b] of plans[0].writes) if (b === null) after.delete(p); else after.set(p, b);
      const put = async (dir, files) => { for (const [p, b] of files) { await mkdir(join(tmp, dir, SPEC, dirname(p)), { recursive: true }); await writeFile(join(tmp, dir, SPEC, p), b); } return join(tmp, dir); };
      const [a, b] = [await put("a", now), await put("b", after)];
      const j = await runCore(b, SPEC);
      identity.check = plans[0].from === "mixed" ? j.exit !== 2 : checkPrint(await runCore(a, SPEC), a) === checkPrint(j, b);
    } finally { await rm(tmp, { recursive: true, force: true }); }
    if (!identity.check) throw new Fail(2, "identity-failed", `the core's check of the converted spec differs from today's (declarations, counts, frontier, code or findings); nothing was written`, { identity, written: false });
  }
  if (!o.write) return { exit: 0, written: false, ...summary(), identity };
  return withLock(root, async () => {
    await refusePending(root);
    if (g.git && plans.length) {
      const st = git(root, ["status", "--porcelain", "-z", "--untracked-files=all", "--", SPEC]);
      if (st.status !== 0) throw new Fail(2, "git-failed", "git status failed");
      const dirty = uncommittedEntries(st.out, { zero: true, cwd: root });
      if (dirty.length) throw new Fail(1, "migrate-dirty", `${SPEC} has uncommitted changes (${dirty.slice(0, 3).map((e) => e.path).join(", ")}${dirty.length > 3 ? ", …" : ""}); commit or set them aside first, so the conversion is one commit of its own; nothing was written`, { written: false });
    }
    const printsBefore = new Map();
    for (const d of draftPlans) if (d.parts.length) printsBefore.set(d.name, await draftPrint(root, d.name));
    if (plans.length) {
      const p = plans[0], targets = [...p.writes].map(([path, b]) => ({ path, before: cur.files.get(path)?.sha256 ?? null, after: b === null ? null : sha(b) }));
      const before = p.from === "mixed" ? null : await runCore(root, SPEC);
      await applyTxn(root, "migrate", targets, new Map([...p.writes].filter(([, b]) => b !== null)), null);
      // Read back from disk through the core: the same check as before, or the conversion is undone.
      const j = await runCore(root, SPEC);
      if (before ? checkPrint(before, root) !== checkPrint(j, root) : j.exit === 2) {
        const back = targets.map((t) => ({ path: t.path, before: t.after, after: t.before }));
        await applyTxn(root, "migrate", back, new Map(back.filter((t) => t.after !== null).map((t) => [t.path, cur.files.get(t.path).buf])), null);
        throw new Fail(2, "identity-failed", "the converted spec, read back from disk, does not check the same as before; the conversion was undone", { identity: { ...identity, check: false }, written: false });
      }
    }
    const converted = [];
    for (const d of draftPlans) {
      if (!d.parts.length) continue;
      const backup = `${draftRel(d.name)}/.layout-backup`;
      for (const p of d.parts) {
        // The draft's files as they were, kept beside it (drafts are local) so --reverse or a hand restore can bring them back.
        for (const path of ["manifest.json", ...p.tree.files.keys()].filter((x, i, a) => a.indexOf(x) === i && (x === "manifest.json" || isRecordFile(x, p.tree.claimsRoot)))) {
          const f = p.tree.files.get(path);
          if (f) await writeAtomic(await ownDir(root, `${backup}/v${p.from === "mixed" ? "mixed" : p.from}/${p.side}/${dirname(path)}`.replace(/\/\.$/, ""), true), posix.basename(path), f.buf);
        }
        await writeTreeFiles(root, p.where, p.tree, p.writes);
      }
      if (d.parts.some((p) => p.side === "base")) {
        const ld = await (async () => { const raw = await readSource(root, `${draftRel(d.name)}/draft.json`); return JSON.parse(raw.buf.toString("utf8")); })();
        const base = await readTree(root, `${draftRel(d.name)}/base`, true, { raw: true });
        ld.base.files = Object.fromEntries([...base.files].map(([p, f]) => [p, f.sha256]));
        await saveDraft(root, draftRel(d.name), ld);
      }
      const after = await draftPrint(root, d.name), was = printsBefore.get(d.name);
      if (was !== "fail layout-mixed" && after !== was) throw new Fail(2, "identity-failed", `draft ${d.name}: status or diff changed in the conversion; its old files are in ${backup}/ (copy them back over base/ and spec/, and restore draft.json's base.files)`, { identity, written: true });
      converted.push(d.name);
    }
    // Record files Git would ignore never reach the commit: say so, with the one line that admits them.
    const recs = plans.length ? [...plans[0].writes].filter(([p, b]) => b !== null && isRecordFile(p, cur.claimsRoot)).map(([p]) => `${SPEC}/${p}`) : [];
    const ignored = g.git && recs.length ? (git(root, ["check-ignore", "--stdin"], false, recs.join("\n") + "\n").out ?? "").split("\n").filter(Boolean) : [];
    const next = plans.length ? `${ignored.length ? `Git ignores ${ignored.length} of the record files (${ignored[0]}${ignored.length > 1 ? ", …" : ""}): add \`!/${cur.claimsRoot}/**/*.json\` to ${SPEC}/.gitignore, then ` : ""}commit ${SPEC} (git add ${SPEC}/manifest.json ${SPEC}/${cur.claimsRoot}) as one commit of its own` : undefined;
    return { exit: 0, written: true, ...summary(), identity: { ...identity, drafts: converted.length === draftPlans.filter((d) => d.parts.length).length }, ...(ignored.length ? { ignored } : {}), next };
  });
}

// ---------------------------------------------------------------- output
function human(out) {
  const L = [];
  if (out.command === "new" && out.fileCount !== undefined) L.push(`new ${out.name} → ${out.draft} ${out.written ? `(written; edit ${out.edit})` : "(preview; nothing written — pass --write)"}`,
    `copies ${out.specExisted ? `${out.fileCount} files, ${out.bytes} bytes` : "nothing: no current spec (bootstrap draft with a starter manifest)"}`);
  if (out.command === "status" && out.ids) {
    L.push(`draft ${out.name}${out.purpose ? `: ${out.purpose}` : ""} (${out.git ? "Git" : "no Git"}; draft graph exit ${out.proposedGraph.exit})`);
    for (const i of out.ids) L.push(`  ${i.id} ${i.change}${i.record ? " record" : ""}${i.prose ? " prose" : ""} [${i.current}] evidence ${i.evidence.state}${i.evidence.reasons?.length && i.evidence.state !== "none" ? `: ${i.evidence.reasons.join("; ")}` : ""}`);
    for (const f of out.undeclaredFiles) L.push(`  file ${f} (no declarations; select with --file)`);
    for (const m of out.meta) L.push(`  manifest ${m.key} [${m.merge}]`);
    if (out.currentMoved.length) L.push(`current changed since the draft: ${out.currentMoved.join(", ")}`);
  }
  if (out.command === "diff" && out.files) {
    for (const f of out.files) L.push(`── ${f.path} (${out.against} → proposed)${f.ids.length ? ` ids ${f.ids.join(", ")}` : ""}`, ...f.diff);
    for (const r of out.records) L.push(`── record ${r.id}`, ...r.diff);
    for (const m of out.meta) L.push(`── manifest ${m.key}`, ...m.diff);
  }
  if (out.command === "first-wording" && out.files) L.push(`first-wording ${out.name}: ${out.ids.length} promise(s) in ${out.files.length} file(s) ${out.written ? `saved in ${out.firstWording}` : out.findings.length ? "(nothing written)" : "(nothing written — pass --write to save them)"}`,
    ...out.files.map((f) => `  ${f}`), ...(out.localRule ? [`kept out of Git by ${out.localRule}`] : []), ...(out.localRuleLeft ? [`${out.localRuleLeft} was already there and doesn't ignore them: left as it is`] : []),
    ...(out.agreed?.message ? [out.agreed.message] : out.agreed ? ["", out.agreed.show, "", ...out.agreed.text.replace(/\n$/, "").split("\n"), ""] : []));
  if (out.command === "reworded" && out.promises) {
    L.push(`reworded ${out.name}: ${Object.entries(out.counts).map(([k, n]) => `${n} ${k}`).join(", ") || "no promise changed"}`, ...(out.message ? [out.message] : []), ...agreedLines(out.agreed), "");
    for (const p of out.promises) L.push(`── ${p.id}${p.title ? ` — ${p.title}` : ""} [${p.state}]${p.why ? `: ${p.why}` : ""}`, ...(p.diff ?? []), ...(p.decisions ?? []).map((d) => `  decision since: ${d.statement} (${d.basis}${d.by ? `, by ${d.by}` : ""})`));
    for (const x of out.problems ?? []) L.push(`  not read: ${x.file}: ${x.why}`);
  }
  if (out.command === "check" && out.spec) {
    L.push(`check ${out.spec}`, ...(out.coreFindings ?? []).map((f) => `${f.severity} ${f.code}: ${f.message}`));
    const pre = Object.entries(out.preexisting ?? {});
    if (out.omitted && pre.length) L.push(`already in the draft's base, not introduced by it: ${pre.map(([k, n]) => `${k} ${n}`).join(", ")} (${out.omitted.all})`);
    if (!(out.introduced ?? []).length) L.push("introduced by this draft: none");
  }
  if (out.command === "evidence" && out.ids) L.push(`evidence ${out.mode}${out.commit ? ` ${out.commit}` : ""} for ${out.ids.map((i) => i.id).join(", ")} ${out.written ? "(recorded)" : "(preview; nothing written — pass --write)"}`,
    ...out.inputs.map((i) => `  ${i.path} ${i.state}${i.sha256 ? ` ${i.sha256.slice(0, 12)}` : ""}`));
  if (out.command === "decision" && out.decision) L.push(...(out.warnings ?? []).map((w) => w.message), `${out.id}: ${out.decision.id} ${out.unchanged ? "already recorded" : out.written ? "recorded" : "preview; nothing written — pass --write"}`);
  if (out.command === "agree" && out.ids) {
    L.push(`agree ${out.name}: ${out.written ? "stamped in the draft" : "preview; nothing written — pass --write"}`,
      ...out.ids.map((i) => `  ${i.id} agreed by ${i.agreed.by} at ${i.agreed.at}${i.agreed.source ? `, source ${i.agreed.source}` : ""}${i.created ? " (record created)" : ""}${i.stamped ? "" : " (already so)"}; ${i.docOnly ? "doc-only" : "maps code: stamped only"}`));
    for (const n of out.notPromoted ?? []) L.push(`  not promoted ${n.id}: ${n.why}; next: ${n.next}`);
    for (const l of out.lands ?? []) L.push(`  ${l.id}: doc-only evidence recorded; ${l.when}`);
  }
  if (out.command === "promote" && out.targets) {
    L.push(`promote ${out.name}: ${out.ids.join(", ") || "(no ids)"} ${out.written ? "(written)" : "(preview; nothing written)"}`);
    for (const e of out.evidence) L.push(`  evidence ${e.id} ${e.state}${e.state !== "valid" ? `: ${e.reasons.join("; ")}` : ""}`);
    for (const t of out.targets) L.push(`  ${t.action.padEnd(7)} ${SPEC}/${t.path}`);
    for (const r of out.refusals ?? []) L.push(`  refused ${r.code}: ${r.message}`);
    for (const w of out.driftWarnings ?? []) L.push(`  warn drift: ${w}`);
    for (const w of out.sizeWarnings ?? []) L.push(`  warn declaration-over-cap: ${w}`);
    for (const n of out.notes ?? []) L.push(`  note ${n.code}: ${n.message}`);
    if (out.alsoChanges) L.push(`Foreign § this promotion changes: ${out.alsoChanges.join(", ") || "none"}`);
    if (out.staleDrafts) L.push(`${out.staleDrafts.count} other draft(s) here had no activity for over ${out.staleDrafts.days} days: \`${out.staleDrafts.command}\` says which are left behind`);
    if (!out.written && !(out.refusals ?? []).length) L.push(`plan ${out.plan} — write with: promote ${out.name} … --plan ${out.plan} --write`);
  }
  if (out.command === "migrate" && out.to !== undefined) L.push(`migrate: format ${out.from} → ${out.to}, ${out.records ?? "?"} record(s) in ${out.recordFiles ?? 0} record file(s); ${out.files?.length ?? 0} file(s) ${out.written ? "written" : "to write (preview; --write applies it)"}${out.drafts?.length ? `; drafts: ${out.drafts.map((d) => `${d.name} (${d.parts.length ? d.parts.map((p) => p.side).join("+") : "already"})`).join(", ")}` : ""}`,
    `identity: ${Object.entries(out.identity ?? {}).map(([k, v]) => `${k} ${v ? "same" : "DIFFERS"}`).join(", ")}`);
  if (out.command === "merge-manifest" && out.mode) L.push(`merge-manifest (${out.mode}): ${out.conflicts.length ? `${out.conflicts.length} conflict(s): ${out.conflicts.map((c) => `${c.kind} ${c.key}`).join(", ")}` : `${out.fromTheirs.length} key(s) from theirs`} ${out.written ? "(written)" : "(nothing written)"}`);
  if (out.command === "merge-claims" && out.mode) L.push(`merge-claims${out.path ? ` ${out.path}` : ""}: merged per ${out.merge === "declarations" ? "declaration" : "line (Git's merge)"}${out.conflicts.length ? `; ${out.conflicts.length} conflict(s): ${out.conflicts.join(", ")}` : ""} ${out.written ? "(written)" : "(nothing written)"}`);
  if (out.command === "drafts" && out.drafts) {
    L.push(`drafts: ${out.drafts.length} (${Object.entries(out.counts).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}); default branch ${out.defaultBranch ?? "none"}, age limit ${out.days} days`);
    for (const d of out.drafts) L.push(`  ${d.suggest.padEnd(7)} ${d.state.padEnd(10)} ${String(d.ageDays ?? "?").padStart(4)}d  ${d.name}${d.worktree !== out.root ? ` (${d.worktree})` : ""}${d.reasons.length ? `: ${d.reasons.join("; ")}` : ""}`);
  }
  if (out.command === "prune" && out.deleted) {
    for (const t of out.written ? out.deleted : out.wouldDelete ?? []) L.push(`  ${out.written ? "deleted" : "would delete"} ${t.draft}`);
    for (const k of out.kept ?? []) L.push(`  kept ${k.draft} (${k.state}): ${k.reasons.join("; ")}`);
    for (const r of out.refusals ?? []) L.push(`  refused ${r.code}: ${r.message}`);
    if (!out.written && !(out.refusals ?? []).length) L.push("preview; nothing deleted — pass --write");
  }
  if (out.command === "land" && out.counts) {
    L.push(out.nothingToLand ? "land: nothing to land" : `land at ${out.commit.slice(0, 12)}: ${out.counts.drafts} draft(s), ${out.counts.added} new, ${out.counts.changed} changed, ${out.counts.removed} removed ${out.written ? "(written; commit the paths below)" : out.findings.length ? "(refused; nothing written)" : "(preview; nothing written: pass --write)"}`);
    if (out.unmatchedTests) L.push(`  ${out.sharedResults} observations${out.written ? " shared" : " to share"}`, ...out.unmatchedTests.map((test) => `  unmatched test: ${test}`));
    for (const d of out.drafts) L.push(`  ${d.name}: ${d.ids.join(", ")}`);
    for (const l of out.left ?? []) L.push(`  left ${l.draft} (${l.why}): ${l.ids.join(", ")}`);
    for (const w of out.sizeWarnings ?? []) L.push(`  warn declaration-over-cap: ${w}`);
    for (const f of out.findings) if (f.fix) L.push(`  fix ${f.draft ?? ""} ${f.id ?? ""}: ${f.fix}`);
    for (const p of out.paths ?? []) L.push(`  wrote ${p}`);
  }
  if (out.command === "recover") L.push(out.pending === false ? "no pending promotion" : `pending promotion of draft ${out.draft}: ${(out.targets ?? []).map((t) => `${t.path} ${t.state}`).join(", ")}${out.action ? ` → ${out.action}` : ""}`);
  for (const f of out.findings) L.push(`${f.severity} ${f.code}: ${f.message}`);
  L.push(`note: ${NOTICE}`, `exit ${out.exit}`);
  return L.join("\n") + "\n";
}

// `reworded`'s agreed list, for a reader: each line, then what each message it cites holds.
function agreedLines(a) {
  const block = (label, x) => [`     ${label}${x.cut ? ` (${x.cut})` : ""}:`, ...x.text.split("\n").map((l) => `     | ${l}`)];
  const addLines = (L, lines) => {
    const shown = new Map(); // each message whole once, under the first line that cites it
    for (const l of lines ?? []) {
      L.push("", `[${l.state}] ${l.text}`);
      if (l.state !== "replaced") for (const s of l.sources) {
        if (shown.has(s.id)) { L.push(`   ${s.id}: ${s.state}, shown under ${shown.get(s.id)}`); continue; }
        if (s.text !== undefined) shown.set(s.id, l.id);
        L.push(`   ${s.id}: ${s.state}${s.by ? `, sent by ${s.by}` : ""}${s.at ? `, ${s.at}` : ""}${s.undone ? ", undone later" : ""}${s.why ? ` (${s.why})` : ""}`);
        if (s.text !== undefined) L.push(...block(s.state === "user" ? "the user wrote" : "it says", s));
        if (s.before?.text) L.push(...block(`the agent had last said, ${s.before.at}`, s.before));
        for (const q of s.before?.questions ?? []) L.push(`     the alignment asked, ${s.before.questionsAt}: ${q.ask}`, ...q.options.map((x) => `     | ${x}`), ...(q.recommended ? [`     recommended: ${q.recommended}`] : []));
      }
    }
  };
  const addUnlisted = (L, list, leftOut, label) => {
    if (!list?.length) return;
    L.push("", label);
    const cutAt = leftOut ? (leftOut.afterFirst ? 1 : 0) : -1; // said where they were
    for (const [i, u] of list.entries()) L.push(...(i === cutAt ? [`     … ${leftOut.message}`] : []), ...block(`${u.id}, ${u.at}`, u));
  };
  const sections = a.state === "ok" && Array.isArray(a.sections) ? a.sections : null;
  const multi = sections && sections.length > 1;
  const L = ["", `${a.state === "none" ? "no agreed list" : "agreed list"}${multi ? ` (${sections.length} sections)` : a.chat ? ` (chat ${a.chat})` : ""}`, ...(!multi && a.message ? [a.message] : [])];
  if (multi) {
    for (const s of sections) {
      L.push("", `chat ${s.chat ?? "(none)"}: ${s.chatState}${s.why ? ` (${s.why})` : ""}`, ...(s.message ? [s.message] : []));
      addLines(L, s.lines);
      addUnlisted(L, s.unlisted, s.unlistedLeftOut, "the user's messages no line cites");
    }
    return L;
  }
  addLines(L, a.lines);
  addUnlisted(L, a.unlisted, a.unlistedLeftOut, a.state === "none" ? "the user's messages so far" : "the user's messages no line cites");
  return L;
}

async function evaluate(argv, readPolicy) {
  let out = { tool: "sova-spec-draft", command: null, findings: [] };
  try {
    const o = parseArgs(argv);
    out.command = o.cmd;
    if (readPolicy !== undefined) {
      if (o.cmd !== "check" || readPolicy !== "review") throw new Fail(2, "usage", "read policy applies only to internal draft inspection");
      o.readPolicy = readPolicy;
    }
    const root = resolve(o.root);
    if (!(await lstat(root).catch(() => null))?.isDirectory()) throw new Fail(2, "root-missing", `${root} is not a directory`);
    out.root = root;
    if (await ownDir(root, SPEC, false).catch(() => { throw new Fail(2, "symlink-refused", `${SPEC} or .sova is not a plain directory`); }) === null && o.cmd !== "new")
      throw new Fail(2, "draft-missing", `no ${SPEC} under ${root}`);
    // A kept draft (set aside at Land: untracked, its own `.gitignore` of `*`) the chat put back in Git (`git add -f`):
    // the ignore file goes at the draft's next write, so its new files show to Git; the next Land sets it aside again.
    const unkept = o.write && o.name && ["evidence", "agree", "promote", "refresh"].includes(o.cmd) && (await unkeepTracked(root, o.name));
    const cmds = { new: cmdNew, status: cmdStatus, diff: cmdDiff, check: cmdCheck, evidence: cmdEvidence, decision: cmdDecision, "first-wording": cmdFirstWording, reworded: cmdReworded, agree: cmdAgree, promote: cmdPromote, land: cmdLand, refresh: cmdRefresh, recover: cmdRecover, drafts: cmdDrafts, prune: cmdPrune, "merge-manifest": cmdMergeManifest, "merge-claims": cmdMergeClaims, migrate: cmdMigrate };
    out = { ...out, ...(await cmds[o.cmd](root, o)) };
    if (unkept) out.findings = [...(out.findings ?? []), { severity: "note", code: "kept-draft-tracked", message: `draft ${o.name} is in Git again, so its keep-local ${DRAFTS}/${o.name}/.gitignore was removed: its new files show to Git; the next Land sets it aside again` }];
  } catch (e) {
    if (!(e instanceof Fail)) e = new Fail(2, "internal", e.stack ?? String(e));
    out = { ...out, ...(e.out ?? {}), exit: e.exit };
    out.findings.push({ severity: e.exit === 2 ? "error" : "warn", code: e.code, message: e.code === "usage" ? `${e.message}. ${USAGE}` : e.message });
  }
  out.notice = NOTICE;
  return out;
}

// Read-only internal triage: explicit per-call policy, no environment/global selector or write API.
export async function inspectDraft(root, name, options = {}) {
  if (typeof root !== "string" || typeof name !== "string" || !obj(options) || Object.keys(options).some(k => !["base", "readPolicy"].includes(k)) ||
      (options.base !== undefined && typeof options.base !== "string") || (options.readPolicy !== undefined && typeof options.readPolicy !== "string"))
    return { tool: "sova-spec-draft", command: "check", findings: [{ severity: "error", code: "usage", message: "invalid internal draft inspection arguments" }], exit: 2, notice: NOTICE };
  const { base, readPolicy = "default" } = options;
  const argv = ["check", name, "--root", root, "--json", ...(base === undefined ? [] : ["--base", base])];
  const out = await evaluate(argv, readPolicy === "default" ? undefined : readPolicy);
  return JSON.parse(JSON.stringify(out));
}
async function main(argv) {
  const out = await evaluate(argv);
  process.stdout.write(argv.includes("--json") ? JSON.stringify(out, null, 2) + "\n" : human(out));
  return out.exit;
}
const direct = (() => {
  try { return !!process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
})();
if (direct) process.exitCode = await main(process.argv.slice(2));
