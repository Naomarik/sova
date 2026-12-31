// Orientation: every area on one page (`map`), one namespace (`map <namespace>`), or one area (`map '<area §id>'`).
// Node stdlib only; reads the parsed graph only and never writes.
import { whatOf, titleOf, fingerprintOf, boundedRefusal, emit, notOwnedOf as notOwnedTitledOf, notOwnedText } from "./toc.mjs";
import { marksOf } from "./checks.mjs";
import { lookArgs, idArg, openSpec, refuse, indexOf, depsOf, namespaceOf, labelsOf, labelSpot, isInterface, paged, pageFields,
  agreedCounts, agreedText, agreementOf, agreementText } from "./graph.mjs";
import { openOf, openText } from "./fields.mjs";
import { checkMarkOf } from "./checks.mjs";
import { freshnessText } from "./freshness.mjs";

const MAP_NOTICE = "Computed from declared records and claim text; counts are declarations, never proof. agreed records who made the decision and when, never that anyone read the current words.";
const HUBS = 10;

// What an area says it does not own (its notOwned field) → {notOwned} | {} when absent. The overview keeps the
// owners' § ids, so every area still fits one page; the one-area view adds each owner's heading title.
const notOwnedOf = (rec) => (Array.isArray(rec?.notOwned) ? { notOwned: [...rec.notOwned] } : {});
// How many areas in view carry notOwned: {written, areas} | null when none does, so an absent count never reads as zero.
function notOwnedCounts(ctx, areas) {
  const written = areas.filter((a) => Array.isArray(ctx.claims.get(a).notOwned)).length;
  return written ? { written, areas: areas.length } : null;
}
// How many claims in view have a difference open: {differing} | {} when none does, and then no view says anything of it.
const differingOf = (ctx, ids) => { const n = ids.filter((id) => openOf(ctx.claims.get(id)).open).length; return n ? { differing: n } : {}; };
const notOwnedSummary = (c) => (c ? `doesn't own: written for ${c.written} of ${c.areas} area(s)` : "doesn't own: no area here carries notOwned");
// The area's own line, or null when no area in view carries the field.
const notOwnedLine = (e, c) => (!c ? null : !e.notOwned ? "doesn't own: (not written)"
  : notOwnedText(e.notOwned));

// Counts by declared label over ids, flat: {accepted: n, …, verified: n, unlabelled?: n}. Authority values come
// first, then evidence values, each sorted; no authority value is also an evidence value, so nothing is lost.
// `unlabelled` (neither label) only when non-zero: the overview's JSON must fit one page.
function labelCounts(ctx, ids) {
  const c = { authority: {}, evidence: {} };
  let unlabelled = 0;
  for (const id of ids) {
    const r = ctx.claims.get(id);
    for (const k of ["authority", "evidence"]) if (r[k] !== undefined) c[k][r[k]] = (c[k][r[k]] ?? 0) + 1;
    if (r.authority === undefined && r.evidence === undefined) unlabelled++;
  }
  const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries([...sorted(c.authority), ...sorted(c.evidence), ...(unlabelled ? [["unlabelled", unlabelled]] : [])]);
}
const countsText = (c) => Object.entries(c).map(([k, n]) => `${k} ${n}`).join(" · ") || "no labels";

// requires and embeds edges from ids to claims outside them, and from outside into them. → {out: [{from, to, kind}], in: [...]}
function crossing(ix, ids) {
  const inside = new Set(ids), out = [], into = [];
  for (const id of ids) for (const { to, kind } of depsOf(ix.ctx.claims.get(id))) if (!inside.has(to)) out.push({ from: id, to, kind });
  for (const id of ids) for (const from of ix.rev.get(id) ?? []) if (!inside.has(from)) for (const kind of ix.kindsOf(from, id)) into.push({ from, to: id, kind });
  into.sort((a, b) => (a.from + a.to + a.kind < b.from + b.to + b.kind ? -1 : 1));
  return { out, in: into };
}

function gaps(ix, ids) {
  const { ctx } = ix;
  return {
    uninvestigated: ids.filter((id) => ctx.claims.get(id).kind === "behavior" && ctx.claims.get(id).requires === undefined).length,
    noCode: ids.filter((id) => !(ctx.claims.get(id).code ?? []).length).length,
    noProse: ids.filter((id) => whatOf(ctx.decls.get(id)).whatSource === "none").length,
    noInterfaceToken: ids.filter((id) => !ix.ifaceOf(id).length).length,
    // The debt the kept check makes visible without pretending it was paid (§tools.spec/kept-check): a promise that
    // says "verified" with no check behind it.
    unbackedChecks: ids.filter((id) => ctx.claims.get(id).evidence === "verified" && checkMarkOf(ctx.checks, id, ctx.claims.get(id), ctx.decls.get(id)?.text).check !== "checked").length,
  };
}
const gapsText = (g) => `gaps: ${g.uninvestigated} behavior(s) with no requires key · ${g.noCode} record(s) with no code · ${g.noProse} passage(s) with no prose sentence · ${g.noInterfaceToken} record(s) with no interface token · ${g.unbackedChecks} promise(s) labelled verified with no kept check`;
// The reading over the promises in view (§tools.spec/freshness): counted once, never per area, and ranked worst first.
const freshnessOf = (reading) => ({ counts: reading.counts, worst: reading.worst });
const freshnessLines = (f) => [`${freshnessText(f.counts)}${f.counts.outOfDate ? ", worst first:" : ""}`, ...f.worst.map((w) => `  ${w.id} ${w.reason}, ${w.commits} commit(s) since its words changed`)];

function hubs(ix, ids) {
  const inside = new Set(ids);
  return [...ix.code].map(([path, by]) => ({ path, records: by.filter((x) => inside.has(x)).length })).filter((h) => h.records)
    .sort((a, b) => b.records - a.records || (a.path < b.path ? -1 : 1)).slice(0, HUBS);
}

// The overview: one line per area, then the hubs.
function overview(ix, namespace, json, reading) {
  const { ctx } = ix;
  const areas = ix.areas.filter((a) => !namespace || namespaceOf(a) === namespace);
  const ids = areas.flatMap((a) => ix.members.get(a));
  const namespaces = {};
  for (const a of areas) {
    const n = (namespaces[namespaceOf(a)] ??= { areas: 0, claims: 0 });
    n.areas++; n.claims += ix.members.get(a).length;
  }
  const list = areas.map((a) => {
    const d = ctx.decls.get(a), m = ix.members.get(a), x = crossing(ix, m);
    // No namespace (the id names it) and whatSource only when not prose: the overview's JSON must fit one page.
    const { what, whatSource } = whatOf(d);
    return { type: "area", id: a, title: titleOf(d), what, ...(whatSource !== "prose" ? { whatSource } : {}), claims: m.length, labels: labelCounts(ctx, m),
      requiresOut: x.out.length, requiresIn: x.in.length, ...(json ? {} : notOwnedOf(ctx.claims.get(a))) };
  });
  for (const h of hubs(ix, ids)) list.push({ type: "hub", ...h });
  const agreed = agreedCounts(ctx, ids), no = notOwnedCounts(ctx, areas);
  return { list, counts: { namespaces, areas: areas.length, claims: ids.length, labels: labelCounts(ctx, ids), ...(agreed ? { agreedNotBuilt: agreed } : {}), ...differingOf(ctx, ids),
    ...(no ? { notOwned: no } : {}), freshness: freshnessOf(reading), gaps: gaps(ix, ids) } };
}

// One area: its claims, the edges crossing its boundary, the tokens it defines.
function area(ix, id, reading) {
  const { ctx } = ix, m = ix.members.get(id), x = crossing(ix, m), inside = new Set(m);
  const list = m.map((c) => {
    const rec = ctx.claims.get(c);
    return { type: "claim", id: c, title: titleOf(ctx.decls.get(c)), kind: rec.kind, ...labelsOf(rec), marks: marksOf(ctx, c, reading), code: (rec.code ?? []).length,
      requires: rec.requires === undefined ? null : rec.requires.length, requiredBy: (ix.rev.get(c) ?? []).length, ...agreementOf(rec), ...openOf(rec) };
  });
  for (const e of x.out) list.push({ type: "out", ...e });
  for (const e of x.in) list.push({ type: "in", ...e });
  // Defined: an interface token in a claim's heading or first sentence, the claims elsewhere that use it counted.
  const defs = new Map();
  for (const c of m) {
    const what = whatOf(ctx.decls.get(c)).what;
    for (const s of ix.tokens.get(c)) if (isInterface(s.token) && (s.head || what.includes("`" + s.token)))
      defs.set(s.token, [...(defs.get(s.token) ?? []), c]);
  }
  for (const [token, by] of [...defs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const elsewhere = ix.ids.filter((o) => !inside.has(o) && ix.tokens.get(o).some((s) => s.token === token)).length;
    list.push({ type: "token", token, definedBy: by, usedElsewhere: elsewhere });
  }
  const counts = { claims: m.length, labels: labelCounts(ctx, m), code: new Set(m.flatMap((c) => ctx.claims.get(c).code ?? [])).size,
    requiresOut: x.out.length, requiresIn: x.in.length, tokens: defs.size, ...(agreedCounts(ctx, m) ? { agreedNotBuilt: agreedCounts(ctx, m) } : {}), ...differingOf(ctx, m),
    ...(notOwnedCounts(ctx, [id]) ? { notOwned: notOwnedCounts(ctx, [id]) } : {}), freshness: freshnessOf(reading), gaps: gaps(ix, m) };
  return { list, counts };
}

const HEADS = { claim: "claims", out: "requires or embeds out of the area", in: "required or embedded from other areas", token: "interface tokens it defines (heading or first sentence)", hub: "hubs: the code files the most records list" };
export function renderMap(out) {
  const L = [], c = out.counts;
  if (out.area) {
    const a = out.area;
    L.push(`${a.id} — ${a.title}  ${c.claims} claim(s) · ${countsText(c.labels)} · ${c.code} code file(s) · requires/embeds out ${c.requiresOut} · in ${c.requiresIn}`, `  what: ${a.what}`);
    const n = notOwnedLine(a, c.notOwned);
    if (n) L.push(`  ${n}`);
  } else L.push(`map${out.namespace ? ` ${out.namespace}` : ""}: ${c.claims} claim(s) in ${c.areas} area(s), ${Object.keys(c.namespaces).length} namespace(s) · ${countsText(c.labels)}`);
  L.push(agreedText(c.agreedNotBuilt));
  if (c.differing) L.push(`differs from what was agreed: ${c.differing} claim(s) with a difference open`);
  L.push(...freshnessLines(c.freshness));
  L.push(notOwnedSummary(c.notOwned));
  for (const n of out.notes) L.push(`note ${n.code}: ${n.message}`);
  let head = null, ns = null;
  for (const e of out.lines) {
    if (e.type === "area") {
      if (namespaceOf(e.id) !== ns) { ns = namespaceOf(e.id); L.push(`${ns} (${c.namespaces[ns].areas} area(s), ${c.namespaces[ns].claims} claim(s))`); }
      L.push(`  ${e.id} — ${e.title}  ${e.claims} claim(s) · ${countsText(e.labels)} · requires/embeds out ${e.requiresOut} · in ${e.requiresIn}`, `    what: ${e.what}`);
      const n = notOwnedLine(e, c.notOwned);
      if (n) L.push(`    ${n}`);
      continue;
    }
    if (e.type !== head) { head = e.type; L.push(`${HEADS[head]}${out.area && head !== "claim" ? ` (${c[{ out: "requiresOut", in: "requiresIn", token: "tokens" }[head]]})` : ""}`); }
    if (e.type === "hub") L.push(`  ${e.path}  ${e.records}`);
    else if (e.type === "claim") L.push(`  ${e.id} — ${e.title}  ${e.kind} · ${labelSpot(e.labels, e.marks)} · code ${e.code} · requires ${e.requires === null ? "uninvestigated" : e.requires} · required or embedded by ${e.requiredBy}${agreementText(e)}${openText(e)}`);
    else if (e.type === "out" || e.type === "in") L.push(`  ${e.from} → ${e.to}${e.kind === "embeds" ? " (embeds)" : ""}`);
    else if (e.type === "token") L.push(`  \`${e.token}\` — ${e.definedBy.join(", ")}${e.usedElsewhere ? ` · used by ${e.usedElsewhere} claim(s) elsewhere` : ""}`);
  }
  L.push(gapsText(c.gaps));
  L.push(`listed ${out.lines.length} · not listed ${out.remaining}`);
  if (out.next) L.push(`more: map${out.arg ? ` '${out.arg}'` : ""} --cursor ${out.next}`);
  L.push(`exit ${out.exit}`);
  return L.join("\n") + "\n";
}

export function mapMain(argv, core) {
  const o = lookArgs(argv, "map", { defaultBudget: 32768 });
  const done = (out) => emit(out, o.json, renderMap);
  const budget = o.budget ?? 1024;
  if (o.help) return done({ tool: "sova-spec", command: "map", exit: 0, status: "done", budget,
    help: "map [namespace | '<area §id>'] [--json] [--budget BYTES] [--cursor TOKEN] [--root DIR] [--spec DIR]; default budget 32768, supported 1024..32768" });
  if (o.usage || o.pos.length > 1) return done(boundedRefusal("map", budget, "usage", { message: o.usage ?? "map takes at most one namespace or §id" }));
  const raw = o.pos[0], id = raw?.startsWith("§") ? idArg(raw) : null;
  if (raw !== undefined && !id && !/^[a-z][a-z-]*$/.test(raw)) return done(boundedRefusal("map", budget, "usage", { message: `not a namespace or § identifier: ${raw}` }));
  const g = openSpec(o, core);
  if (g.refused) return done(refuse("map", budget, g));
  const ix = indexOf(g.ctx, core.parentOf), notes = [];
  if (id?.alias) notes.push({ code: "id-alias", message: `${id.alias} is not a § identifier; read as ${id.id}` });
  let r, areaId = null;
  const viewIds = (areaId2) => (areaId2 ? ix.members.get(areaId2) ?? [] : ix.areas.filter((a) => !raw || namespaceOf(a) === raw).flatMap((a) => ix.members.get(a)));
  if (id) {
    if (!g.ctx.claims.has(id.id) || !g.ctx.decls.has(id.id)) return done(boundedRefusal("map", budget, "unknown-id", { message: `${id.id} has no manifest record` }));
    areaId = ix.areaOf(id.id);
    if (areaId !== id.id) notes.push({ code: "area-of", message: `${id.id} is an H2: showing its area ${areaId}` });
    r = area(ix, areaId, core.freshness(g.ctx, viewIds(areaId)));
  } else {
    if (raw !== undefined && !ix.areas.some((a) => namespaceOf(a) === raw)) return done(boundedRefusal("map", budget, "unknown-namespace", { message: `no area in namespace ${raw}` }));
    r = overview(ix, raw, o.json, core.freshness(g.ctx, viewIds(null)));
    // The overview JSON leaves each area's owners out so the whole map keeps fitting one page; the count stays.
    if (o.json && r.counts.notOwned) notes.push({ code: "not-owned-per-area", message: "what each area does not own: map '<area §id>'" });
  }
  const d = areaId && g.ctx.decls.get(areaId);
  const head = { tool: "sova-spec", command: "map", budget, ...(raw !== undefined ? { arg: raw } : {}), ...(raw !== undefined && !id ? { namespace: raw } : {}),
    ...(areaId ? { area: { id: areaId, title: titleOf(d), ...whatOf(d), ...notOwnedTitledOf(g.ctx, areaId) } } : {}), counts: r.counts, notes };
  const fp = fingerprintOf({ root: g.root, spec: o.spec, head, list: r.list });
  return paged({ command: "map", o, fp, list: r.list, render: renderMap,
    build: (lines, at, next) => ({ ...head, exit: at < r.list.length ? 1 : 0, ...pageFields(r.list, lines, at, next), notice: MAP_NOTICE }) });
}
