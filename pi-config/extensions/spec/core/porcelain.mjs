// Reading `git status --porcelain` while keeping what a chat keeps beside a draft out of every uncommitted count
// (§tools.spec-agreed/never-lands): `agreed.md`, `first-wording/**` and `reports/**` in any draft folder never count
// as uncommitted files, tracked, staged, modified or untracked, with or without an ignore file. Node stdlib only.
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

const KEPT_PATH = /^\.sova\/spec\/drafts\/[^/]+\/(?:\.gitignore|agreed\.md|first-wording(?:\/.*)?|reports(?:\/.*)?)$/;
const DRAFTS_PREFIX = ".sova/spec/drafts/";

/** Whether a repo-relative path is one a chat keeps beside a draft. Trailing slashes, `./` and backslashes are tolerated. */
export function isKeptBesideRepoPath(rel) {
  let p = String(rel ?? "").split("\\").join("/");
  while (p.startsWith("./")) p = p.slice(2);
  return KEPT_PATH.test(p.replace(/\/+$/, ""));
}

/** Decode git's C-style quoted pathname (core.quotePath): quotes, escapes and octal bytes (UTF-8). */
function unquote(raw) {
  if (!(raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2)) return raw;
  const body = raw.slice(1, -1);
  const bytes = [];
  const simple = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, "\\": 92, '"': 34 };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== "\\") {
      for (const b of new TextEncoder().encode(ch)) bytes.push(b);
      continue;
    }
    const nx = body[++i];
    if (nx === undefined) break;
    if (/[0-7]/.test(nx)) {
      let oct = nx;
      while (oct.length < 3 && /[0-7]/.test(body[i + 1] ?? "")) oct += body[++i];
      bytes.push(parseInt(oct, 8));
    } else if (simple[nx] !== undefined) bytes.push(simple[nx]);
    else for (const b of new TextEncoder().encode(nx)) bytes.push(b);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/**
 * `git status --porcelain` (v1) as entries `{status, path, from?}`: newline form or `-z` (zero: true). For a rename or
 * copy, `path` is the new name and `from` the old one (newline prints `OLD -> NEW`, -z prints `NEW\0OLD`).
 */
export function parsePorcelain(stdout, opts = {}) {
  const out = [];
  const text = String(stdout ?? "");
  if (opts.zero) {
    const parts = text.split("\0");
    for (let i = 0; i < parts.length; i++) {
      const e = parts[i];
      if (!e || e.length < 4) continue;
      const status = e.slice(0, 2);
      const entry = { status, path: e.slice(3) };
      if (/[RC]/.test(`${status[0]}${status[1] ?? ""}`)) {
        const from = parts[++i];
        if (from) entry.from = from;
      }
      out.push(entry);
    }
    return out;
  }
  for (const raw of text.split("\n")) {
    if (!raw || raw.length < 4) continue;
    const status = raw.slice(0, 2);
    const rest = raw.slice(3);
    let arrow = -1, quoted = false;
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i];
      if (ch === '"' && rest[i - 1] !== "\\") quoted = !quoted;
      else if (!quoted && ch === " " && rest.startsWith("->", i + 1)) {
        arrow = i;
        break;
      }
    }
    if (arrow >= 0) out.push({ status, from: unquote(rest.slice(0, arrow).trim()), path: unquote(rest.slice(arrow + 4).trim()) });
    else out.push({ status, path: unquote(rest) });
  }
  return out;
}

/** A folded untracked directory holds only what is kept beside a draft (and ignore files): never uncommitted. */
function keptDirOnly(cwd, rel) {
  const stack = [{ abs: join(cwd, rel), rel }];
  let any = false;
  while (stack.length) {
    const { abs, rel: r } = stack.pop();
    let names;
    try {
      const st = lstatSync(abs);
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
      names = readdirSync(abs);
    } catch {
      return false;
    }
    for (const name of names) {
      const childRel = `${r}/${name}`, childAbs = join(abs, name);
      let st;
      try {
        st = lstatSync(childAbs);
      } catch {
        return false;
      }
      if (st.isSymbolicLink()) {
        if (!isKeptBesideRepoPath(childRel)) return false;
        any = true;
      } else if (st.isDirectory()) {
        stack.push({ abs: childAbs, rel: childRel });
      } else if (isKeptBesideRepoPath(childRel)) {
        any = true;
      } else if (name !== ".gitignore" || !r.startsWith(DRAFTS_PREFIX.slice(0, -1))) {
        return false;
      }
    }
  }
  return any;
}

/** Whether one porcelain entry is only kept-beside files (a rename counts only when both sides are kept). */
export function entryIsKeptBeside(entry, opts = {}) {
  const cwd = opts.cwd;
  const kept = (p) => {
    const clean = String(p).replace(/\/+$/, "");
    if (isKeptBesideRepoPath(clean)) return true;
    return !!cwd && (clean.startsWith(DRAFTS_PREFIX) || clean === DRAFTS_PREFIX.slice(0, -1)) && keptDirOnly(cwd, clean);
  };
  return entry.from !== undefined ? kept(entry.path) && kept(entry.from) : kept(entry.path);
}

/** The porcelain entries that still count as uncommitted: every kept-beside path (and kept-only folded directory) left out. */
export function uncommittedEntries(stdout, opts = {}) {
  return parsePorcelain(stdout, opts).filter((e) => !entryIsKeptBeside(e, opts));
}

/** How many uncommitted entries there are, kept-beside files never counted. */
export function countUncommitted(stdout, opts = {}) {
  return uncommittedEntries(stdout, opts).length;
}
