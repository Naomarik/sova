// Per-session selection, after direct accounting. Delivery must always use the
// actual candidate's entire selection, never this narrower interactive view.
import { draftKeys, type Accounting } from '../pi-config/extensions/spec/core/accounting.mjs';
import { readEntry, readIndex, sameCheckout, saveEntry, type Marker } from './spec-proof';
import { observedOwner } from './spec-writer-provenance';

type Keys = ReturnType<typeof draftKeys>;
export function saveSessionBaseline(marker: Marker) {
  if (marker.sessionId && !marker.delivery) marker.sessionBaseline = saveEntry(draftKeys(marker.root));
}

const at = (keys: Keys, name: string, id: string) => Object.hasOwn(keys, name) ? keys[name]?.[id] : undefined;

/** Only new net versions since activation are attributable by subtraction.
 * In a shared checkout a second observer can see the same delta. Require an
 * exact edit receipt then, unless all peers already had it on opening. */
export async function applySessionScope(marker: Marker, scope: Accounting) {
  if (!marker.sessionId || marker.delivery) return;
  const baseline = marker.sessionBaseline && readEntry<Keys>(marker.sessionBaseline);
  const peers = readIndex().active.filter(m => sameCheckout(m, marker) && !m.delivery && m.sessionId && m.epoch !== marker.epoch);
  const other = peers.map(m => m.sessionBaseline && readEntry<Keys>(m.sessionBaseline));
  const kept = new Set<string>();
  const unknown = new Set<string>();
  const excluded = new Set<string>();
  for (const draft of scope.drafts) {
    const include = (id: string, required = true) => {
      const key = draft.keys?.[id];
      if (!key) { if (required) unknown.add(id); return false; }
      if (baseline && at(baseline, draft.name, id) === key) return false;
      const owner = observedOwner(marker.root, draft.name, key);
      if (owner?.epoch === marker.epoch) return true;
      if (owner && peers.some(m => m.epoch === owner.epoch)) return false;
      if (baseline && other.every(keys => keys && at(keys, draft.name, id) === key)) return true;
      if (required) unknown.add(id);
      return false;
    };
    draft.ids = draft.ids.filter(id => {
      if (include(id)) { kept.add(id); return true; }
      for (const issue of draft.blockers?.[id] ?? []) excluded.add(issue);
      return false;
    });
    if (draft.proposals) draft.proposals = draft.proposals.filter(id => include(id, false));
  }
  const current = new Set(scope.drafts.flatMap(d => d.ids.flatMap(id => d.blockers?.[id] ?? [])));
  scope.blockers = scope.blockers.filter(issue => !excluded.has(issue) || current.has(issue));
  scope.ids = scope.ids.filter(row => kept.has(row.id));
  if (unknown.size) scope.blockers.push(`Spec coverage unknown for ${[...unknown].join(', ')}. Record intent for your exact draft changes with spec_review and retry.`);
}
