// Only the initial writer attribution reads the checkout. Accounting and
// advisory reads below use the frozen snapshot, never the live project.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { materialize } from './capture.mjs';
import { graphAt } from './sova-spec.mjs';
import { projectDraft } from './sova-spec-draft.mjs';
import { canonRecord, DEFAULT_SPEC as SPEC } from './layout.mjs';

const DRAFTS = `${SPEC}/drafts/`;
const draftName = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const digest = value => createHash('sha256').update(canonRecord(value)).digest('hex');
const uniq = a => [...new Set(a)].sort();
const pin = p => p ? [p.hash, p.mode] : null;
const at = (inventory, path) => Object.hasOwn(inventory, path) ? pin(inventory[path]) : null;
const equal = (a,b) => canonRecord(a) === canonRecord(b);
const pathsOf = promise => (promise?.record.code ?? []).map(p => posix.normalize(p.replaceAll('\\', '/')));
const changes = (before, after) => uniq([...before.keys(), ...after.keys()]).filter(id => !equal(before.get(id), after.get(id)));

function graph(root, rel = SPEC) {
  if (!existsSync(join(root, rel, 'manifest.json'))) {
    if (existsSync(join(root, rel, 'claims'))) throw Error(`Missing ${rel} spec manifest; recover it and retry`);
    return new Map();
  }
  const g = graphAt(root, rel);
  if (!g) throw Error('Cannot load the spec graph. Repair the manifest and retry.');
  const errors = g.findings.filter(x => x.severity === 'error');
  if (errors.length) throw Error(`Repair the spec graph: ${errors.map(x => x.message).join('; ')}`);
  const rows = new Map();
  for (const [id, record] of g.ctx.claims) rows.set(id, { text: g.ctx.decls.get(id).text, record });
  return rows;
}

// A removal is itself a version. A free-form writer name is not proof.
export function writerKey(id, after) {
  return digest(['writer-v1', id, after]);
}

export function draftWriterKey(root, draft, id) {
  if (!draftName.test(draft)) return null;
  try {
    const dir = DRAFTS + draft;
    const row = graph(root, `${dir}/spec`).get(id);
    return row || graph(root, `${dir}/base`).has(id) ? writerKey(id, row ?? null) : null;
  } catch { return null; }
}

// Retain only hashes of net authored versions, not the private working copy.
export function draftKeys(root) {
  const keys = Object.create(null);
  if (!existsSync(join(root,DRAFTS))) return keys;
  for (const name of readdirSync(join(root,DRAFTS))) {
    if (name === '.gitignore') continue;
    if (!draftName.test(name)) throw Error(`Inspect and repair invalid draft ${name}`);
    const dir = DRAFTS + name;
    const base = graph(root, `${dir}/base`), proposal = graph(root, `${dir}/spec`);
    keys[name] = Object.fromEntries(changes(base, proposal).map(id => [id, writerKey(id, proposal.get(id) ?? null)]));
  }
  return keys;
}

function draftNames(files) {
  return Object.keys(files).filter(p => p.startsWith(DRAFTS)).map(p => p.slice(DRAFTS.length).split('/')[0]);
}

function draftPin(files, name) {
  const dir = `${DRAFTS}${name}/`;
  return digest(Object.keys(files).filter(p => p.startsWith(dir)).sort().map(p => [p, pin(files[p])]));
}

async function compose(root, snapshot, selected, source, blockers) {
  const { files, targetFiles } = snapshot;
  const names = uniq([...draftNames(files), ...snapshot.drafts]);
  const drafts = [], versions = new Map(), blocked = new Map();
  for (const name of selected ?? []) if (!names.includes(name)) blockers.push(`Restore selected draft ${name}`);
  const inherited = new Set(draftNames(targetFiles));
  for (const name of names) {
    if (name === '.gitignore' && Object.hasOwn(files, DRAFTS + name)) continue;
    if (['.lock', '.txn', '.land'].includes(name)) throw Error(`Draft ${name} is active. Wait or run recover and retry.`);
    if (!draftName.test(name)) throw Error(`Inspect and repair invalid draft ${name}`);
    const hash = draftPin(files, name);
    const same = snapshot.git && inherited.has(name) && hash === draftPin(targetFiles, name);
    const take = selected ? selected.includes(name) : !same;
    const entry = { name, pin: hash, selected: take, ids: [], reason: same ? 'inherited target' : 'excluded', keys: {}, blockers: {} };
    drafts.push(entry);
    if (!take) continue;
    if (source) {
      const original = source.drafts.find(d => d.selected && d.name === name && d.pin === hash);
      if (!original) blockers.push(`Reconcile selected draft ${name} with its source pin`);
      else Object.assign(entry, original);
      continue;
    }
    const result = await projectDraft(root, name, files);
    const { ids, current, proposals, verification } = result;
    const reason = [ids.length ? 'pending' : current.length ? 'official' : 'retained',
      proposals.length && `proposals: ${proposals.join(', ')}`, current.length && `current: ${current.join(', ')}`].filter(Boolean).join('; ');
    const proposal = graph(root, `${DRAFTS}${name}/spec`);
    const keys = Object.fromEntries([...ids,...proposals].map(id => [id, writerKey(id, proposal.get(id) ?? null)]));
    Object.assign(entry, { ids, reason, proposals, verification, keys });
    blockers.push(...result.blockers, ...result.issues.values());
    for (const [id, version] of result.versions) {
      if (versions.has(id) && versions.get(id) !== version) blockers.push(`Resolve competing drafts for ${id}`);
      versions.set(id, version);
      entry.blockers[id] = result.issues.has(id) ? [result.issues.get(id)] : [];
    }
    if (!result.candidate) {
      // Refused promotion (for example, missing evidence) is still visible
      // work. Preserve the proposed versions for progress, not as a candidate.
      for (const id of ids) blocked.set(id, proposal.get(id));
      continue;
    }
    // Compose promotions in order, replacing only the disposable projection.
    const spec = join(root, SPEC);
    const { claimsRel } = graphAt(root)?.ctx ?? { claimsRel: `${SPEC}/claims` };
    rmSync(join(root, claimsRel), { recursive: true, force: true });
    rmSync(join(spec, 'manifest.json'), { force: true });
    for (const [path, buf] of result.candidate) {
      const dest = join(spec, path);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, buf);
    }
  }
  return { drafts, blocked };
}

// Reuse is by exact authored content and its own mapped implementation.
// A competing target matters, a promotion of the reviewed result does not.
function obligation(snapshot, id, before, target, after, changed) {
  const files = uniq([before, target, after].flatMap(pathsOf));
  const competing = (base, other, result) => equal(other, base) || equal(other, result) ? null : [other];
  const pins = files.map(p => {
    const current = at(snapshot.files, p);
    return [p, current, changed && snapshot.target ? competing(at(snapshot.old,p), at(snapshot.targetFiles,p), current) : null];
  });
  const key = digest(['direct-v1', id, after, !after && before, competing(before,target,after), pins]);
  const comparisonKey = digest([key, before, target, files.map(p => [p, at(snapshot.old,p), at(snapshot.targetFiles,p)])]);
  const reason = !changed ? 'potentially stale' : !before ? 'added' : !after ? 'removed' : 'promise changed';
  return { id, before, target, after, files, changed, reasons: [reason], key, comparisonKey };
}

function load(store, root, inventory, includeDrafts = false) {
  const files = Object.fromEntries(Object.entries(inventory).filter(([p]) => p.startsWith(`${SPEC}/`) && (includeDrafts || !p.startsWith(DRAFTS))));
  materialize(store, files, root);
  return graph(root);
}

export function advisory({ store, snapshot, ids }) {
  const tmp = mkdtempSync(join(tmpdir(), 'spec-advisory-'));
  try {
    const official = load(store, join(tmp, 'current'), snapshot.files);
    const items = [];
    for (const id of ids ?? official.keys()) {
      const row = official.get(id);
      if (row) items.push(obligation(snapshot, id, row, row, row, false));
    }
    return items;
  } finally { rmSync(tmp, { force: true, recursive: true }); }
}

export async function account({ store, snapshot, selected, source }) {
  const tmp = mkdtempSync(join(tmpdir(), 'spec-account-'));
  const blockers = [...(source?.blockers ?? [])];
  try {
    const root = join(tmp, 'current');
    const current = load(store, root, snapshot.files, true);
    const old = snapshot.hasOrigin ? load(store, join(tmp, 'baseline'), snapshot.old) : current;
    const target = snapshot.target ? load(store, join(tmp, 'target'), snapshot.targetFiles) : old;
    if (old.size && !current.size) blockers.push('Official spec disappeared. Recover it before finishing.');
    const { drafts, blocked } = await compose(root, snapshot, selected, source, blockers);
    const after = source ? current : graph(root);
    for (const [id, row] of blocked) row ? after.set(id, row) : after.delete(id);
    const expected = new Map(source?.ids.map(row => [row.id, row.after]));
    if (source) for (const draft of source.drafts.filter(d => d.selected)) {
      if (!drafts.some(d => d.name === draft.name && d.pin === draft.pin && d.selected)) blockers.push(`Reconcile selected draft ${draft.name} with its source pin`);
      for (const id of draft.ids) if (!expected.has(id) || !equal(after.get(id) ?? null, expected.get(id))) blockers.push(`Reconcile the promoted text and record for ${id}`);
    }
    // A final candidate is measured against the actual destination. Before
    // promotion the branch is compared to its own base, never target-only edits.
    const origin = source ? target : old;
    const ids = [];
    for (const id of changes(origin, after)) {
      const result = after.get(id) ?? null;
      const other = target.get(id) ?? null;
      if (!source && snapshot.target && equal(result, other)) continue;
      const now = current.get(id) ?? null;
      if (!equal(now, origin.get(id) ?? null) && !equal(now,other) && !(expected.has(id) && equal(now, expected.get(id)))) {
        blockers.push(`Move the direct official edit for ${id} into a draft and record a verification note`);
      }
      const item = obligation(snapshot, id, origin.get(id) ?? null, other, result, true);
      ids.push(item);
      for (const path of pathsOf(result)) if (!Object.hasOwn(snapshot.files,path)) {
        const issue = `Restore missing implementation ${path} for ${id} or correct its mapping`;
        blockers.push(issue);
        for (const draft of drafts) draft.blockers[id]?.push(issue);
      }
    }
    return { ids, drafts, blockers: uniq(blockers) };
  } finally { rmSync(tmp, { force: true, recursive: true }); }
}
