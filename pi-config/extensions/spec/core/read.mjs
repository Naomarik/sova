// One passage, exact, at its own size: no closure. Node stdlib only; never writes.
import { pullArgs, openGraph, titleOf, childrenInOrder, sizeOf, namedIn, kb, fingerprintOf, tokenFor, decodeToken,
  boundedRefusal, emit, sizeIn, agreedOf, agreedText, notOwnedOf, notOwnedText } from "./toc.mjs";
import { marksOf, marksText } from "./checks.mjs";
import { openOf, openText, decisionView, decisionText, historyOf, embedsOf, aboutNotes, frameOf, frameSummary, frameLine } from "./fields.mjs";
import { splitOf } from "./parts.mjs";

const READ_NOTICE = "One passage, exact scope text; nothing it requires, contains or mentions is delivered. The footer names those links. Finish fragments at end == total.";

const boundary = (bytes, n) => n === 0 || n === bytes.length || (bytes[n] & 0xc0) !== 0x80;
const floorBoundary = (bytes, n) => { while (n > 0 && !boundary(bytes, n)) n--; return n; };

// A record's own code files: the first CODE_SHOWN with their state, then how many more.
const CODE_SHOWN = 12;
function codeOf(ctx, rec, codeState) {
  const all = Array.isArray(rec.code) ? rec.code : [];
  if (!all.length || !codeState) return {};
  return { code: all.slice(0, CODE_SHOWN).map((path) => ({ path, state: codeState(ctx.root, path) })), ...(all.length > CODE_SHOWN ? { codeMore: all.length - CODE_SHOWN } : {}) };
}

const labelsOf = (rec) => {
  const labels = {};
  if (rec.authority !== undefined) labels.authority = rec.authority;
  if (rec.evidence !== undefined) labels.evidence = rec.evidence;
  return Object.keys(labels).length ? { labels } : {};
};
// A split topic's passage names its parts (with their labels), so a reader that cannot follow the summary's § ids
// still reaches them, a candidate part marked as one.
const DECISIONS_SHOWN = 4096;
function passage(ctx, id, embeddedIn, codeState, reading) {
  const d = ctx.decls.get(id), rec = ctx.claims.get(id), parts = splitOf(ctx).down.get(id);
  const view = decisionView(rec, id);
  return { id, kind: rec.kind, ...labelsOf(rec), ...agreedOf(rec), ...openOf(rec), ...(view ? view.take(view.within(DECISIONS_SHOWN)) : {}), marks: marksOf(ctx, id, reading), ...codeOf(ctx, rec, codeState), ...notOwnedOf(ctx, id), title: titleOf(d), file: d.file, lines: d.lines,
    ...(embeddedIn ? { embeddedIn } : {}), ...(parts ? { parts: parts.map((p) => ({ id: p, title: titleOf(ctx.decls.get(p)), ...labelsOf(ctx.claims.get(p)) })) } : {}), text: d.text };
}

// What a read delivers: the asked passages, then each surface they embed, whole (lede and H2s), transitively.
function withEmbeds(ctx, ids) {
  const out = ids.map((id) => [id, null]), seen = new Set(ids);
  for (let i = 0; i < out.length; i++) for (const t of embedsOf(ctx, out[i][0])) {
    if (seen.has(t)) continue;
    for (const k of [t, ...childrenInOrder(ctx, t)]) if (!seen.has(k)) { seen.add(k); out.push([k, out[i][0]]); }
  }
  return out;
}

// Notes about the delivered passages, or about an H2's H1, that this read does not deliver.
function aboutNotDelivered(ctx, ids, delivered, parentOf) {
  const targets = [...new Set(ids.flatMap((id) => [id, parentOf(id, ctx.dirKinds)].filter(Boolean)))];
  return [...new Set(aboutNotes(ctx, targets).map((n) => n.id))].filter((n) => !delivered.has(n));
}

// The § a passage links to (declared requires, then prose mentions) that the whole read does not deliver.
function namedNotRead(ctx, ids, delivered) {
  const out = [];
  for (const id of ids) {
    const rec = ctx.claims.get(id);
    for (const to of [...(rec.requires ?? []), ...namedIn(ctx.decls.get(id), id)])
      if (!delivered.has(to) && !out.includes(to)) out.push(to);
  }
  return out;
}

const codeLine = (p) => `   code: ${p.code.map((c) => c.state === "present" ? c.path : `${c.path} (${c.state})`).join(", ")}${p.codeMore ? `, and ${p.codeMore} more in its record` : ""}`;

const decisionLines = (p) => !p.decisions ? [] : [...p.decisions.flatMap(decisionText),
  ...(p.decisionsOmitted ? [`   ${p.decisionsOmitted}`] : []),
  ...(p.decisionsNext ? [`   ${p.decisionsReplaced ? `${p.decisionsReplaced} replaced by these, not shown` : "more"}: ${p.decisionsNext}`] : [])];

export function renderRead(out) {
  const L = [];
  for (const p of out.items) {
    if (p.history) { L.push(`── ${p.id} — ${p.title} · its decisions, ${p.decisions.length} of ${p.total}, oldest of these first`, ...p.decisions.flatMap(decisionText), ...(p.decisionsOmitted ? [`   ${p.decisionsOmitted}`] : [])); continue; }
    const f = p.fragment, lb = (p.labels ? `; ${[p.labels.authority ?? "-", p.labels.evidence ?? "-"].join("/")}` : "") + marksText(p.marks);
    const part = f.complete ? kb(f.total) : `bytes ${f.start}-${f.end} of ${f.total}`;
    L.push(`── ${p.id} — ${p.title} [${p.kind}${lb}] ${p.file}:${p.lines[0]}-${p.lines[1]} (${part})${p.embeddedIn ? ` · embedded in ${p.embeddedIn}` : ""}${agreedText(p)}${openText(p)}`, ...(p.code && p.fragment.start === 0 ? [codeLine(p)] : []), ...(p.notOwned && p.fragment.start === 0 ? [`   ${notOwnedText(p.notOwned)}`] : []), ...decisionLines(p), p.text.replace(/\n$/, ""));
  }
  L.push(`named here, not delivered by this read: ${out.footer.named.join(", ") || "none"}`);
  if (out.footer.about?.length) L.push(`notes about it, not delivered by this read: ${out.footer.about.join(", ")}`);
  if (out.footer.children) L.push(`its ${out.footer.children} H2 are not delivered (whole file ${kb(out.footer.wholeBytes)}): read '${out.id}' --whole, or toc '${out.id}' --dir down`);
  if (out.frame?.items) {
    L.push(`── frame: always applies, delivered once on this first page (${out.frame.passages} passage(s), ${out.frame.bytes} B of the ${out.frame.cap} B cap${out.frame.overCap ? ", OVER the cap" : ""}; --no-frame drops it)`);
    for (const p of out.frame.items) L.push(`── ${p.id} — ${p.title} [${p.kind}] ${p.file}:${p.lines[0]}-${p.lines[1]} (${kb(Buffer.byteLength(p.text))}) · frame`, p.text.replace(/\n$/, ""));
  } else if (out.frame?.empty) L.push("frame: no core records in this spec (empty)");
  else if (out.frame && !out.frameRead) L.push(frameLine(out.frame));
  if (out.next) L.push(`${out.remaining} passage(s) not finished: read ${out.frameRead ? "--frame" : `'${out.id}'`}${out.whole ? " --whole" : ""}${out.history ? " --history" : ""} --cursor ${out.next}`);
  L.push(`exit ${out.exit}`);
  return L.join("\n") + "\n";
}

export function readMain(argv, core) {
  const o = pullArgs(argv, "read"), budget = o.budget ?? 1024;
  const done = (out) => emit(out, o.json, renderRead);
  if (o.help) return done({ tool: "sova-spec", command: "read", exit: 0, status: "done", budget,
    help: "read §id [--whole] [--history] [--no-frame] | read --frame; [--json] [--budget BYTES] [--cursor TOKEN] [--root DIR] [--spec DIR]; an H1 gives its lede unless --whole; current decisions only, --history gives every one of the § asked for, the replaced ones marked, paged when long; surfaces it embeds follow whole; the first page carries the frame (core records) outside the budget unless --no-frame; --frame reads it alone; default budget 32768, supported 1024..32768" });
  if (o.usage) return done(boundedRefusal("read", budget, "usage", { message: o.usage }));
  const g = openGraph(o, core);
  if (g.refused) return done(boundedRefusal("read", budget, g.refused, { ...(g.cause ? { cause: g.cause } : {}), ...(g.message ? { message: g.message } : {}) }));
  const { ctx, root } = g;
  const frameAll = frameOf(ctx), frame = frameSummary(frameAll);
  const kids = !o.frame && ctx.decls.get(o.id).level === 1 ? childrenInOrder(ctx, o.id) : [];
  const whole = !o.frame && !!o.whole && ctx.decls.get(o.id).level === 1;
  // The asked §'s replaced decisions too, bringing no other passage; what --whole or an embed adds keeps to current ones.
  const history = !!o.history;
  const ids = o.frame ? (frameAll?.passages ?? []).map((p) => p.id) : whole ? [o.id, ...kids] : [o.id];
  const all = o.frame ? ids.map((id) => [id, null]) : withEmbeds(ctx, ids);
  const reading = core.freshness(ctx, all.map(([id]) => id));
  const records = all.map(([id, via]) => passage(ctx, id, via, core.codeState, reading)), delivered = new Set(all.map(([id]) => id));
  const past = history ? historyOf(ctx.claims.get(o.id)) : [];
  const about = o.frame ? [] : aboutNotDelivered(ctx, [...delivered], delivered, core.parentOf);
  const fp = fingerprintOf({ root, spec: o.spec, id: o.frame ? null : o.id, whole, ...(history ? { history, budget, json: !!o.json, decisions: past } : {}), records, ...(frame ? { frame } : {}) });
  // The frame rides on the first page only, outside the page budget; never on a continuation.
  const rides = frameAll && !o.frame && !o.noFrame && o.cursor === undefined ? frameAll.passages.filter((p) => !delivered.has(p.id)).map((p) => passage(ctx, p.id, null, undefined, reading)) : null;
  const envelope = (items, at, byteOffset) => {
    const more = at < records.length;
    const shown = [...new Set(items.map((p) => p.id))];
    return { tool: "sova-spec", command: "read", exit: more ? 1 : 0, status: more ? "more" : "done", budget, id: o.frame ? null : o.id, whole, ...(history ? { history } : {}),
      ...(o.frame ? { frameRead: true } : {}), ...(o.alias ? { alias: o.alias } : {}), counts: { passages: all.length }, remaining: records.length - at, items,
      footer: { named: namedNotRead(ctx, shown, delivered), ...(about.length ? { about } : {}), ...(kids.length && !whole ? { children: kids.length, wholeBytes: sizeOf(ctx, o.id).whole } : {}) },
      ...(frame ? { frame: rides ? { ...frame, items: rides } : frame } : o.frame ? { frame: { passages: 0, empty: true } } : {}), next: more ? tokenFor(fp, "read", at, byteOffset) : null, notice: READ_NOTICE };
  };
  const size = (out) => sizeIn(out.frame?.items ? { ...out, frame } : out, o.json, renderRead);
  const itemOf = (index, r, offset, end) => {
    const { text, decisions, decisionsOmitted, decisionsReplaced, decisionsNext, ...meta } = r, bytes = Buffer.from(text), total = bytes.length;
    // On the first fragment only, beside the rule they shaped.
    if (!offset && decisions) Object.assign(meta, { decisions }, decisionsOmitted && { decisionsOmitted }, decisionsReplaced && { decisionsReplaced }, decisionsNext && { decisionsNext });
    return { index, ...meta, text: bytes.subarray(offset, end).toString("utf8"), fragment: { start: offset, end, total, complete: offset === 0 && end === total } };
  };
  // The whole list rides on its passage when both fit one page. Otherwise the passage keeps its current decisions and
  // the list follows the last passage on pages of its own, the newest entries first, so every one can be reached. Each
  // page works out the same answer, for a history's cursor holds only for the budget and form it was made with.
  const follows = (r) => (history && r.id === o.id && r.decisions && past.length ? { decisionsNext: "all of them follow this read's last passage" } : {});
  if (past.length) {
    const { decisionsOmitted, decisionsReplaced, decisionsNext, ...r } = records[0], own = { ...r, decisions: past };
    if (size(envelope([itemOf(0, own, 0, Buffer.byteLength(own.text))], 1, 0)) <= budget) records[0] = own;
    else { Object.assign(records[0], follows(records[0])); records.push({ id: o.id, title: r.title, history: true }); }
  }
  let index = 0, offset = 0;
  if (o.cursor !== undefined) {
    const t = decodeToken(o.cursor, fp, "read");
    if (t.code) return done(boundedRefusal("read", budget, t.code));
    ({ index, offset } = t);
    const at = index >= 0 && index < records.length ? records[index] : null, bytes = at && !at.history ? Buffer.from(at.text) : null;
    if (!at || offset < 0 || offset >= (bytes ?? past).length || (bytes && !boundary(bytes, offset))) return done(boundedRefusal("read", budget, "token-range"));
  }
  const items = [];
  if (size(envelope(items, index, offset)) > budget) return done(boundedRefusal("read", budget, "budget-refused"));
  while (index < records.length) {
    const r = records[index];
    if (r.history) {
      const newest = [...past].reverse(), left = newest.length - offset;
      const page = (list) => ({ index, ...r, total: newest.length, decisions: list, ...(left > list.length ? { decisionsOmitted: `${left - list.length} earlier decisions on the next pages` } : {}) });
      const some = (n) => page(newest.slice(offset, offset + n).reverse());
      const after = (n) => (n === left ? [index + 1, 0] : [index, offset + n]);
      let n = 0;
      for (let low = 1, high = left; low <= high;) {
        const mid = (low + high) >> 1;
        if (size(envelope([...items, some(mid)], ...after(mid))) <= budget) { n = mid; low = mid + 1; } else high = mid - 1;
      }
      if (!n && items.length) break;
      if (n) items.push(some(n));
      else {
        // One entry longer than a page is named with its size, and the pages go on.
        const { id, basis, at, replacedBy } = newest[offset];
        items.push(page([{ id, basis, at, ...(replacedBy ? { replacedBy } : {}), tooLong: Buffer.byteLength(JSON.stringify(newest[offset])) }]));
        n = 1;
      }
      [index, offset] = after(n);
      if (index < records.length) break;
      continue;
    }
    const bytes = Buffer.from(r.text), total = bytes.length;
    const item = (end) => itemOf(index, r, offset, end);
    const fits = (it, end) => size(envelope([...items, it], end === total ? index + 1 : index, end === total ? 0 : end)) <= budget;
    const full = item(total);
    if (fits(full, total)) { items.push(full); index++; offset = 0; continue; }
    // Decisions cannot force fragmentation of a passage that would otherwise fit: the oldest shown go first.
    if (full.decisions && !items.length) {
      const view = decisionView(ctx.claims.get(r.id), r.id), shown = full.decisions.length;
      const keep = (n) => { for (const k of ["decisionsOmitted", "decisionsReplaced", "decisionsNext"]) delete r[k]; Object.assign(r, view.take(n), follows(r)); return item(total); };
      let n = shown - 1, less = null;
      while (n >= 0 && !fits(less = keep(n), total)) n--;
      if (n >= 0) { items.push(less); index++; offset = 0; continue; }
      keep(Math.min(shown, view.within(Math.floor(budget / 4), 0)));
    }
    let low = offset + 1, high = total - 1, best = offset;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2), end = floorBoundary(bytes, mid);
      if (end <= offset) { low = mid + 1; continue; }
      if (fits(item(end), end)) { best = end; low = mid + 1; } else high = mid - 1;
    }
    if (best > offset) { items.push(item(best)); offset = best; }
    break;
  }
  if (!items.length && index < records.length) return done(boundedRefusal("read", budget, "budget-refused"));
  return done(envelope(items, index, offset));
}
