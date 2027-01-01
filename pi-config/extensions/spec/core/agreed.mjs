// What a chat with spec on keeps beside a feature's draft: the agreed list (agreed.md) read and cut into its lines, the
// promises a draft changes with their words, and which drafts of a work tree hold a list (the reports beside them are
// kept by the chat and its workers, never read here). For the hand-out to workers and the draft tool's `reworded`;
// nothing that lands a draft reads this module or these files.
// Node builtins and this directory only; reads files alone (no Git, no process), writes nothing, never throws.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { claimTexts, claimUnits, draftOfficial } from "./official.mjs";
import { AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR, canonRecord, isRecordFile, withOpenIds, readSpecFs, recordsIn, ROOT_FILE } from "./layout.mjs";
import { decisionsOf } from "./fields.mjs";
import { titleOf } from "./toc.mjs";

export { AGREED_FILE, FIRST_WORDING_DIR, REPORTS_DIR };
const DRAFTS = ".sova/spec/drafts", NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/, MAX_BYTES = 2 * 1024 * 1024;

const sha = (b) => createHash("sha256").update(b).digest("hex");
const obj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isDir = (p) => { try { return lstatSync(p).isDirectory(); } catch { return false; } };

// One plain file. → {buf} | {none: true} | {why}
function readPlain(path) {
  try {
    const st = lstatSync(path);
    if (st.isSymbolicLink()) return { why: "it is a link" };
    if (st.isDirectory()) return { why: "it is a folder" };
    if (!st.isFile()) return { why: "it is not a plain file" };
    if (st.size > MAX_BYTES) return { why: `it is too big (${st.size} bytes)` };
    return { buf: readFileSync(path) };
  } catch (e) {
    return e?.code === "ENOENT" || e?.code === "ENOTDIR" ? { none: true } : { why: `it can't be read (${e?.code ?? "error"})` };
  }
}
const utf8 = (buf) => { try { const t = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buf); return t.includes("\0") ? null : t; } catch { return null; } };

// ---------------------------------------------------------------- the agreed list
const ITEM = /^ {0,3}(?:[-*+]|[0-9]+[.)])[ \t]+(?:~~|\*\*|__)*(A[0-9]+)(?![0-9A-Za-z])/;
// The same with a citation: a whole decision, as a list has it.
const CITED_ITEM = new RegExp(`${ITEM.source}[^\\p{L}\\p{N}]*you (?:said|accepted)[^\\p{L}\\p{N}]*\\([\\s\`]*[0-9a-f]{6}`, "iu");
// What ends a line's wrapped text without a blank line before it.
const ENDS = /^(?: ?(?:[-*+]|[0-9]+[.)])[ \t]|#{1,6}\s|(?:left to us|needs you)\b|added \d{4}-)/i;
// A message id as pi writes it (hex, a prefix of 6 or more, or a whole uuid).
const MESSAGE_ID = /^[0-9a-f]{6,}(?:-[0-9a-f]+)*$/i;
// A header line, whole and at the margin: the reply message ids below it are in this chat until the next such line. A
// chat's id holds a digit, so a sentence about "chat titles" names none.
const HEADER = /^Replies are message ids in chat[ \t]+(`?)((?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9][A-Za-z0-9_-]{4,}[A-Za-z0-9])\1\.?[ \t]*$/i;

// ---- what is quoted or code, told before any structure is read
const FENCE = /^\s*(?:(?:[-*+]|[0-9]+[.)])[ \t]+)?(?:(`{3,})(?!\s*["”])[^`]*|(~{3,})(?!\s*["”]).*)$/;
// Closes a block; pasted into a quote, the quote's own end may follow on the line.
const FENCE_END = /^\s*(`{3,}|~{3,})[ \t]*(?=$|["”])/;
/** Each line in a code block: 1 its first, 2 the rest. A fence nothing closes is no block, so it can hide nothing. */
function codeOf(rows) {
  const code = new Uint8Array(rows.length), open = {}; // open: by its character, the shortest fence nothing below closes
  for (let i = 0; i < rows.length; i++) {
    const m = FENCE.exec(rows[i]), mark = m && (m[1] ?? m[2]);
    if (!mark || mark.length >= open[mark[0]]) continue;
    const end = rows.findIndex((l, j) => { const e = j > i && FENCE_END.exec(l)?.[1]; return e && e[0] === mark[0] && e.length >= mark.length; });
    if (end < 0) { open[mark[0]] = mark.length; continue; }
    code.fill(2, i + 1, end + 1); code[i] = 1;
    i = end;
  }
  return code;
}
const BEFORE = /[\s([{<:;,/*_~—–-]/, AFTER = /[\s.,:;!?)\]}>/*_~—–…-]/;
/** A straight mark: does it open a quote, close one, or can't it be told (null)? */
function turns(l, at) {
  const p = l[at - 1] ?? " ", n = l[at + 1] ?? " ";
  const opens = BEFORE.test(p) && !/[\s,;:)\]}]/.test(n), closes = /\S/.test(p) && AFTER.test(n);
  return opens === closes ? null : opens;
}
/**
 * The list's rows with what isn't the list's own told apart: `inert[i]`, row i starts inside a quote or a code block, so
 * nothing in it is structure; `plain[i]`, the row with quoted words and code blanked. Marks pair as brackets do, each closing
 * one with the nearest open one of its kind, so a quote may hold another, and one that is never closed pairs with nothing and
 * hides nothing. No quote runs past a header line. `alone`: the marks that pair with nothing, {row, opens}.
 */
function readRows(rows) {
  const code = codeOf(rows), inert = [...code].map((c) => c === 2), plain = rows.map((l, i) => (code[i] ? "" : l));
  const header = rows.map((l, i) => (code[i] ? null : HEADER.exec(l)?.[2] ?? null));
  let open = [];
  const alone = [], leave = () => { for (const o of open) alone.push({ row: o.row, opens: true }); open = []; };
  const blank = (i, from, to) => { plain[i] = plain[i].slice(0, from) + '"'.repeat(Math.max(0, to - from)) + plain[i].slice(to); };
  const close = (kind, row, at) => {
    const k = open.findLastIndex((o) => o.kind === kind);
    if (k < 0) { alone.push({ row, opens: false }); return; }
    const { row: r, at: a } = open[k];
    for (const o of open.slice(k + 1)) alone.push({ row: o.row, opens: true });
    open.length = k;
    for (let i = r; i <= row; i++) {
      if (i > r) inert[i] = true;
      if (!code[i]) blank(i, i === r ? a : 0, i === row ? at + 1 : rows[i].length);
    }
  };
  rows.forEach((l, i) => {
    if (header[i]) { leave(); return; }
    const end = code[i] === 2 ? FENCE_END.exec(l) : null;
    if (code[i] && !end) return;
    // Inline code and an escaped mark hold no quote's end.
    const text = l.replace(/(`+)(?!`)[^`\n]+\1(?!`)|\\["“”]/g, (m) => "x".repeat(m.length));
    for (let at = end ? end[0].length : 0; at < text.length; at++) {
      const c = text[at];
      if (c === "“") open.push({ kind: "”", row: i, at });
      else if (c === "”") close("”", i, at);
      else if (c === '"') {
        if (turns(text, at) ?? !open.some((o) => o.kind === '"')) open.push({ kind: '"', row: i, at });
        else close('"', i, at);
      }
    }
  });
  leave();
  return { inert, plain, header, alone };
}

/** The ids cited: groups in parentheses that open with ids. `plain`: the line with the user's quoted words blanked. */
function sourcesOf(plain) {
  const out = [];
  for (const m of plain.matchAll(/\(([^()]*)/g))
    for (const part of m[1].split(",")) {
      const id = part.replace(/[`\s]/g, "");
      if (!MESSAGE_ID.test(id)) break;
      out.push(id.toLowerCase());
    }
  return [...new Set(out)];
}
/** Whether all of a line is struck through: nothing is left but its number and the mark that says what replaced it. */
function struckWhole(text) {
  if (!/~~[^]*?~~/.test(text)) return false;
  const left = text.replace(/~~[^]*?~~/g, "").replace(/\(\s*replaced\b[^()]*\)/gi, "").replace(/^\s*(?:[-*+]|[0-9]+[.)])\s+/, "").replace(/^(?:\*\*|__)*A[0-9]+\b/, "");
  return !/[\p{L}\p{N}]/u.test(left);
}
// What opens a part of its own outside the numbered lines, as a paragraph, a heading, a list item or struck through.
const OPENS = /^ {0,3}(?:#{1,6}[ \t]+)?(?:(?:[-*+]|[0-9]+[.)])[ \t]+)?(?:~~|\*\*|__)*(?:(left to us|needs you)\b|added \d{4}-)/i;
const partOf = (l) => { const m = OPENS.exec(l); return !m ? "text" : !m[1] ? "added" : m[1][0].toLowerCase() === "l" ? "left" : "needs"; };
// The text without the words its head says ("Needs you:").
const HEAD_WORDS = /^ {0,3}(?:#{1,6}[ \t]+)?(?:(?:[-*+]|[0-9]+[.)])[ \t]+)?((?:~~|\*\*|__)*)(?:left to us|needs you)\b((?:~~|\*\*|__)*)[ \t]*[:.–—-]?((?:~~|\*\*|__)*)[ \t]*/i;
// A mark opened before the words and closed later still opens what is left.
const bodyOf = (text) => text.replace(HEAD_WORDS, (_, before, a, b) => (before.match(/~~|\*\*|__/g) ?? []).filter((m) => !`${a}${b}`.includes(m)).join("")).trim();
/**
 * agreed.md's lines. → {chat, lines, sections, blocks}; text that holds none gives none. Each header line,
 * "Replies are message ids in chat <id>.", applies to every line below it until the next such header:
 * `chat` is the first header's chat, each line carries its own `chat`, and `sections` cuts the list at
 * each header (a header with no lines is a section of its own; lines before any header have chat null).
 * `blocks` is the whole file in its order, every line that isn't blank in exactly one of them. Quotes and code blocks are told
 * apart first (readRows): a line inside one goes with the words around it, whatever it opens with. Only a header line copied
 * whole into a quote is still taken for one. `loose` on a line: its quote marks don't pair up on one row, so where it ends is a
 * guess (one mark alone and the text wraps, or two marks alone took in the decision below).
 */
export function parseAgreed(text) {
  const all = typeof text === "string" ? text.split(/\r?\n/) : [], found = [], sections = [];
  const { inert, plain, header, alone } = readRows(all), parts = [];
  let open = null, blanks = 0, chat = null, firstChat = null, sec = null, part = null;
  // A line outside the numbered ones: it opens a part, or goes on with the one above it.
  const beside = (l) => {
    const kind = partOf(l), list = /^(?:\s+|(?:[-*+]|[0-9]+[.)])[ \t])/.test(l);
    const goesOn = part && kind === "text" && !/^#{1,6}\s/.test(l) && (part.kind === "text" || !blanks || (part.kind !== "added" && (list || !bodyOf(part.rows.join("\n")))));
    if (goesOn) part.rows.push(...new Array(blanks).fill(""), l);
    else parts.push(part = { kind, rows: [l] });
    blanks = 0;
  };
  all.forEach((l, at) => {
    if (header[at]) {
      chat = header[at]; firstChat ??= chat;
      sec = { chat, items: [] }; sections.push(sec);
      open = part = null; blanks = 0;
      parts.push({ kind: "chat", chat, rows: [l] });
      return;
    }
    const within = open ?? part;
    if (inert[at] && within && l.trim()) {
      if (open && CITED_ITEM.test(l) && plain[at] !== "") open.loose = true;
      within.rows.push(...new Array(blanks).fill(""), l);
      open?.plain.push(plain[at]);
      blanks = 0;
      return;
    }
    const m = ITEM.exec(l), indent = /^ */.exec(l)[0].length;
    if (m && (!open || indent <= open.indent + 1)) {
      if (!sec) { sec = { chat: null, items: [] }; sections.push(sec); }
      const index = found.length;
      found.push(open = { id: m[1], indent, rows: [l], plain: [plain[at]], chat, at });
      sec.items.push(index);
      parts.push({ kind: "line", index }); part = null;
      blanks = 0;
      return;
    }
    if (!l.trim()) { blanks++; return; }
    if (!open) { beside(l); return; }
    // Its wrapped text: indented under it, or right below it and not the start of something else.
    if (!/^(?: {2,}|\t)/.test(l) && (blanks || ENDS.test(l))) { open = null; beside(l); return; }
    open.rows.push(...new Array(blanks).fill(""), l);
    open.plain.push(plain[at]);
    blanks = 0;
  });
  for (const { row, opens } of alone) {
    let k = found.findLastIndex((f) => f.at <= row);
    // A row that only looks like a decision (it cites nothing) may be the rest of the quote above it.
    if (k > 0 && !opens && found[k].at === row && !CITED_ITEM.test(all[row])) k--;
    const f = found[k], next = f && all[f.at + 1];
    if (!f || all.slice(f.at, row).some((l) => !l.trim())) continue;
    if (row > f.at || f.rows.length > 1 || (next?.trim() && !ITEM.test(next) && !header[f.at + 1])) f.loose = true;
  }
  const lines = found.map(({ id, rows, plain, chat, loose }) => {
    const t = rows.join("\n"), kind = /^\s*(?:[0-9]+[.)])?\W*A[0-9]+[\W_]*you (said|accepted)\b/i.exec(t)?.[1].toLowerCase() ?? null;
    return { id, kind, text: t, replaced: struckWhole(t), sources: sourcesOf(plain.join("\n")), chat, ...(loose ? { loose } : {}) };
  });
  const blocks = parts.map(({ kind, index, rows, chat }) => {
    if (kind === "line") return { kind, line: lines[index], text: lines[index].text };
    const t = rows.join("\n");
    return { kind, ...(kind === "chat" ? { chat } : {}), text: t, ...(kind === "left" || kind === "needs" ? { body: bodyOf(t) } : {}) };
  });
  return { chat: firstChat, lines, sections: sections.map((s) => ({ chat: s.chat, lines: s.items.map((i) => lines[i]) })), blocks };
}
/** The Needs you entries that ask something, as written: not one that is empty, struck through or only says none. */
export function needsYou(blocks) {
  return blocks.filter((b) => b.kind === "needs").map((b) => b.body).filter((t) => {
    const left = t.replace(/~~[^]*?(?:~~|$)(?:[ \t]*\([^()]*\))?/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    return left && !/^(?:none|nothing|n a)(?: (?:yet|now|left|open|so far|for now|at the moment|right now))?$/i.test(left);
  });
}
/** A draft's agreed list. → {state: "none"} | {state: "unreadable", why} | {state: "ok", text, hash, chat, lines, sections, blocks} */
export function readAgreed(draftDir) {
  const r = readPlain(join(String(draftDir), AGREED_FILE));
  if (r.none) return { state: "none" };
  if (r.why) return { state: "unreadable", why: r.why };
  const text = utf8(r.buf);
  return text === null ? { state: "unreadable", why: "it is not text" } : { state: "ok", text, hash: sha(r.buf), ...parseAgreed(text) };
}

// ---------------------------------------------------------------- the promises a draft changes
const sizeOf = (p) => { try { const st = lstatSync(p); return st.isFile() ? st.size : -1; } catch { return null; } };
// Every file under a spec tree, relative; a folder or entry that can't be read is a problem, never silently nothing.
function filesOf(dir, problems, rel = "") {
  let list;
  try { list = readdirSync(join(dir, rel), { withFileTypes: true }); } catch (e) {
    if (e?.code !== "ENOENT") problems.push({ file: rel || ".", why: `it can't be read (${e?.code ?? "error"})` });
    return [];
  }
  return list.flatMap((e) => { const r = rel ? `${rel}/${e.name}` : e.name; return e.isDirectory() ? filesOf(dir, problems, r) : [r]; });
}
const readableRecords = (buf) => { try { return obj(JSON.parse(buf.toString("utf8"))); } catch { return false; } };
/**
 * Spec trees cut into promises by claim (official.mjs cuts them), wherever each one's file is. Files the same in every
 * tree are skipped with `skipSame`; one broken in any tree is left out of them all, or its promises would read as added
 * or removed. `only`: the files to read, and beside them those whose size or presence differs between the trees (a promise
 * moved to another file is in one), so a few changed files never cost a read of every tree. → {sides: [{text: id → words, rec: id → {h, file}, at: id → {file, n}, raw: id → record, files}], problems}
 */
export function promisesIn(dirs, { skipSame = false, only } = {}) {
  const wanted = only && new Set(only), problems = [], sides = dirs.map((d) => ({ text: new Map(), rec: new Map(), at: new Map(), raw: new Map(), files: new Set(filesOf(d, problems)) }));
  for (const rel of new Set(sides.flatMap((s) => [...s.files]))) {
    const record = rel === ROOT_FILE || isRecordFile(rel);
    if (!record && !rel.endsWith(".md")) continue;
    if (wanted && !wanted.has(rel) && new Set(dirs.slice(0, 2).map((d) => sizeOf(join(d, rel)))).size === 1) continue;
    const read = dirs.map((d) => readPlain(join(d, rel)));
    if (skipSame && read.every((r) => r.buf && r.buf.equals(read[0].buf ?? Buffer.alloc(0)))) continue;
    const bad = read.map((r) => r.why ?? (!r.buf ? null : utf8(r.buf) === null ? "it is not text" : record && !readableRecords(r.buf) ? "it is not readable JSON" : null)).find(Boolean);
    if (bad) { problems.push({ file: rel, why: bad }); continue; }
    read.forEach((r, i) => {
      if (!r.buf) return;
      let n = 0;
      for (const [k, t] of claimTexts(rel, r.buf)) { sides[i].text.set(k.slice(2), t); sides[i].at.set(k.slice(2), { file: rel, n: n++ }); }
      if (!record) return;
      for (const [k, h] of claimUnits(rel, r.buf)) if (k.startsWith("r:")) sides[i].rec.set(k.slice(2), { h, file: rel });
      for (const [id, v] of Object.entries(recordsIn(JSON.parse(r.buf.toString("utf8"))))) if (id.startsWith("§")) sides[i].raw.set(id, v);
    });
  }
  return { sides, problems };
}
// The same record but for the differences open on it: Sova keeps that list, so it is no change of the draft's to the promise.
const onlyOpenMoved = (b, p) => !!b && !!p && canonRecord(withOpenIds(b, [])) === canonRecord(withOpenIds(p, []));
/** Each promise the draft tree `p` changes from `b` (promisesIn's sides). One whose list of open differences alone moved isn't. */
export function promisesBetween(b, p, problems = []) {
  const out = [], mdBroken = problems.some((x) => x.file.endsWith(".md"));
  for (const id of new Set([...b.text.keys(), ...p.text.keys(), ...b.rec.keys(), ...p.rec.keys()])) {
    const was = b.text.get(id) ?? "", text = p.text.get(id) ?? "";
    if (was === text && (b.rec.get(id)?.h === p.rec.get(id)?.h || onlyOpenMoved(b.raw.get(id), p.raw.get(id)))) continue;
    const at = p.at.get(id) ?? b.at.get(id), file = at?.file ?? (p.rec.get(id) ?? b.rec.get(id)).file;
    // By its words: a record left behind without them is no promise. Only a promise with none on either side goes by its record.
    const before = was !== "" || (text === "" && b.rec.has(id)), after = text !== "" || (was === "" && p.rec.has(id));
    // Known only by its record while a prose file is broken: what it says can't be told, so it isn't called new or gone.
    const half = !at && mdBroken;
    out.push({ id, title: at ? titleOf({ text: text || was }) : "", state: !before && !half ? "added" : !after && !half ? "removed" : "changed",
      file, text, hash: sha(text), prose: was !== text, n: at?.n ?? 1e9 });
  }
  out.sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.n - y.n || (x.id < y.id ? -1 : 1)));
  return out.map(({ n, ...x }) => x);
}
/** Each promise the draft adds, changes or removes against its base, with its words now. */
export function changedPromises(draftDir) {
  try {
    const d = String(draftDir);
    if (!isDir(join(d, "spec"))) return { promises: [], problems: [{ file: "spec", why: "it can't be read as a folder" }] };
    const { sides: [b, p], problems } = promisesIn([join(d, "base"), join(d, "spec")], { skipSame: true });
    return { promises: promisesBetween(b, p, problems), problems };
  } catch (e) { return { promises: [], problems: [{ file: "spec", why: `it can't be read (${e?.code ?? e?.message ?? "error"})` }] }; }
}

// ---------------------------------------------------------------- the promises against their first wording
const headingTitle = (text) => text.split("\n", 1)[0].replace(/^#+\s+\S+\s*(?:[—–:-]+\s*)?/, "").trim();
const decisionsSince = (was, now) => {
  const had = new Set((decisionsOf(was).decisions ?? []).map((d) => d.id));
  return (decisionsOf(now).decisions ?? []).filter((d) => !had.has(d.id));
};
/**
 * Each promise the draft or its first wording changes from the draft's base, against that first wording: what the draft
 * tool's `reworded` and Sova's Spec tab both say. `saved`: whether first-wording/ holds one. `only`: as promisesIn takes it.
 */
export function rewordedPromises(dir, saved, { only } = {}) {
  const { sides: [b, p, f], problems } = promisesIn([join(dir, "base"), join(dir, "spec"), ...(saved ? [join(dir, FIRST_WORDING_DIR)] : [])], { only });
  const rows = new Map(promisesBetween(b, p, problems).map((x) => [x.id, x]));
  // By its words; only a promise with none anywhere goes by its record.
  const has = (s, id) => s.text.has(id) || (s.rec.has(id) && ![b, p, f].some((x) => x?.text.has(id))), txt = (s, id) => s.text.get(id) ?? "";
  const recordMoved = (id) => f.rec.has(id) && f.rec.get(id).h !== b.rec.get(id)?.h && !onlyOpenMoved(b.raw.get(id), f.raw.get(id));
  // What the first wording itself changed from the base, read in the files it kept.
  const wordsMoved = (id) => (f.text.has(id) || f.files.has(b.at.get(id)?.file)) && txt(f, id) !== txt(b, id);
  if (f) for (const id of new Set([...f.text.keys(), ...f.rec.keys(), ...b.text.keys()])) if (!rows.has(id) && (wordsMoved(id) || recordMoved(id))) {
    const at = f.at.get(id) ?? b.at.get(id);
    rows.set(id, { id, title: headingTitle(txt(f, id) || txt(b, id)), file: at?.file ?? f.rec.get(id).file });
  }
  const promises = [...rows.values()].map(({ id, title, file }) => {
    const row = { id, title, file }, now = txt(p, id), base = txt(b, id);
    if (!f) return { ...row, state: "unknown" };
    const decisions = decisionsSince(f.raw.get(id) ?? b.raw.get(id), p.raw.get(id));
    const out = (state, from, to, why) => ({ ...row, state, ...(why ? { why } : {}), from, to, ...(decisions.length ? { decisions } : {}) });
    const kept = f.files.has(file), first = txt(f, id), changedFirst = has(f, id) ? first !== base || recordMoved(id) : kept && has(b, id);
    if (!has(p, id)) {
      if (has(f, id)) return out("removed", first, "");
      return kept ? out("same", "", "") : out("unknown", base, "", "the draft deletes it, and its file isn't in the first wording: whether it was deleted before or after that was saved can't be told");
    }
    if (changedFirst) return first === now ? out("same", now, now) : out("reworded", first, now);
    // In no first wording as a change. Its record alone changed since: it reads as it did then.
    return now === base ? out("same", now, now) : out("added", base, now);
  });
  return { promises, problems };
}

// ---------------------------------------------------------------- the drafts of a work tree that hold a list
const draftsOf = (root) => {
  const dir = join(String(root), DRAFTS);
  try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && NAME_RE.test(e.name)).map((e) => ({ name: e.name, dir: join(dir, e.name) })).sort((a, b) => (a.name < b.name ? -1 : 1)); } catch { return []; }
};
const holdsList = (dir) => { try { lstatSync(join(dir, AGREED_FILE)); return true; } catch (e) { return e?.code !== "ENOENT" && e?.code !== "ENOTDIR"; } };
// Where a merge keeps landing receipts outside the tracked tree: `<git dir>/sova/landed-drafts.json`, found by the
// `.git` entry alone. → path | null
function receiptStore(root) {
  for (let d = resolve(String(root)); ; d = dirname(d)) {
    const git = join(d, ".git");
    let st = null;
    try { st = lstatSync(git); } catch { /* look above */ }
    if (st) try { return join(st.isFile() ? resolve(d, /^gitdir: *(.+?)\s*$/m.exec(readFileSync(git, "utf8"))[1]) : git, "sova", "landed-drafts.json"); } catch { return null; }
    if (dirname(d) === d) return null;
  }
}
// → {NAME: {promotions?, landed?}}
function storedReceipts(root) {
  const file = receiptStore(root);
  try { const j = file && JSON.parse(readFileSync(file, "utf8")); return obj(j?.drafts) ? j.drafts : {}; } catch { return {}; }
}
// Landed by the merge queue and unchanged since: the receipt's hash is the draft's own spec/ now, as the queue takes it.
function landedAsIs(dir, receipt) {
  if (!obj(receipt) || typeof receipt.hash !== "string" || typeof receipt.commit !== "string") return false;
  const files = filesOf(join(dir, "spec"), []).map((r) => [r, readPlain(join(dir, "spec", r)).buf]).filter(([, b]) => b);
  return sha(files.map(([r, b]) => `${basename(dir)}/${r} ${sha(b)}`).sort().join("\n")) === receipt.hash;
}
const present = (p) => { try { lstatSync(p); return true; } catch { return false; } };
/**
 * The drafts of the work tree at `root` that hold an agreed list, readable or not, and aren't official yet. One whose
 * draft.json can't be read is never official (official.mjs), so it is listed; a folder with no draft.json is no draft.
 */
export const listedDrafts = (root) => listedOr(root, () => false);
/** The same, and those whose list was there before though it is gone now: `had(name)`. */
function listedOr(root, had) {
  const held = draftsOf(root).filter((d) => (holdsList(d.dir) || had(d.name)) && present(join(d.dir, "draft.json")));
  if (!held.length) return [];
  const spec = join(String(root), ".sova/spec"), stored = storedReceipts(root), receipts = (dir) => (Object.hasOwn(stored, basename(dir)) && obj(stored[basename(dir)]) ? stored[basename(dir)] : {});
  const json = (dir, read) => {
    const d = read(dir), more = receipts(dir).promotions;
    return d && Array.isArray(more) ? { ...d, promotions: [...(Array.isArray(d.promotions) ? d.promotions : []), ...more] } : d;
  };
  return held.flatMap(({ name, dir }) => {
    try {
      let own = null;
      const o = draftOfficial(spec, dir, join(String(root), DRAFTS), { json: (x, read) => { const d = json(x, read); if (x === dir) own = d; return d; } });
      if ((o?.official && (o.changed || own?.promotions?.length)) || landedAsIs(dir, receipts(dir).landed ?? own?.landed)) return [];
      const agreed = readAgreed(dir);
      return agreed.state === "none" && !had(name) ? [] : [{ name, dir, agreed }];
    } catch { return [{ name, dir, agreed: readAgreed(dir) }]; } // nobody can say that it is official
  });
}
/** A draft whose changes are documentation alone: every changed declaration is a note or section, or a changed behavior/
 *  surface changed only its record (no prose). Unreadable sides are never called documentation-only. */
function documentationOnly(dir) {
  try {
    const base = readSpecFs(dir, "base"), prop = readSpecFs(dir, "spec");
    if (base.state !== "present" || prop.state !== "present" || base.problems?.length || prop.problems?.length) return false;
    const { promises, problems } = changedPromises(dir);
    if (problems.length) return false;
    for (const p of promises) {
      const rec = prop.records[p.id] ?? base.records[p.id];
      const kind = rec?.kind;
      if (kind === "note" || kind === "section") continue;
      if ((kind === "behavior" || kind === "surface") && p.state === "changed" && !p.prose) continue;
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The listed drafts (holding `agreed.md`, not official) that also hold their first wording (`first-wording/` as a
 * folder) and are not documentation-only: those whose work needs its review before the done mark, while End review and
 * spec mode are on (§tools.spec-agreed/check). Reads file presence and kinds alone. `had`: by draft, which of the two
 * were there before, by a record of the caller's; one gone missing since counts as held.
 */
export function checkRequiredDrafts(root, had = {}) {
  const out = [], before = (name) => (Object.hasOwn(had, name) ? had[name] : {});
  for (const d of listedOr(root, (name) => !!before(name).list)) {
    let st = null;
    try { st = lstatSync(join(d.dir, FIRST_WORDING_DIR)); } catch { /* absent */ }
    if (!st?.isDirectory() && !before(d.name).firstWording) continue;
    if (documentationOnly(d.dir)) continue;
    out.push(d.name);
  }
  return out;
}

/** Changes when a list, a draft that holds one or its landing receipt does (stat alone). "" when no draft holds one. */
export function agreedStamp(root) {
  const rows = [], add = (p) => { try { const s = lstatSync(p, { bigint: true }); rows.push(`${p} ${s.ino} ${s.size} ${s.mtimeNs} ${s.ctimeNs}`); } catch (e) { rows.push(`${p} ${e?.code}`); } };
  for (const { dir } of draftsOf(root).filter((d) => holdsList(d.dir) && present(join(d.dir, "draft.json")))) {
    add(join(dir, AGREED_FILE)); add(join(dir, "draft.json"));
    for (const r of filesOf(join(dir, "spec"), [])) add(join(dir, "spec", r));
  }
  if (!rows.length) return "";
  const store = receiptStore(root);
  if (store) add(store); // a landing recorded there touches nothing in the draft
  return sha(rows.join("\n"));
}
