// Pure proof check. The host supplies a newly enumerated scope and authenticated journal
// entries, never a client-provided receipt. This checks coverage, not comprehension.
import { createHash } from 'node:crypto';

export const policy = 'independent-spec/2';
export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
const text = value => typeof value === 'string' && !!value.trim();
const hash = value => text(value) && /^[0-9a-f]{64}$/.test(value);
const distinct = list => Array.isArray(list) && list.every(text) && new Set(list).size === list.length;

export function exact(expected, actual) {
  if (!distinct(expected) || !distinct(actual) || expected.length !== actual.length) return false;
  const set = new Set(expected);
  return actual.every(id => set.has(id));
}

export function verifyReceipt(scope, proofs) {
  const refuse = why => { throw new Error(`Spec review incomplete: ${why}.`); };
  if (scope.policy !== policy || scope.enumerated !== true || !text(scope.epoch) || !hash(scope.snapshot) ||
      !hash(scope.project) || !hash(scope.generation) || !hash(scope.notes) || !hash(scope.decisions) ||
      !Array.isArray(scope.blockers) || scope.blockers.length !== 0) refuse('resolve outstanding checks');
  if (!exact(scope.ids.map(i => i.id), proofs.map(p => p.id))) refuse('missing or unexpected results');
  const byId = new Map(scope.ids.map(item => [item.id, item]));
  function authentic(p) {
    return p.policy === policy && p.project === scope.project && p.role === 'independent' &&
      text(p.job) && text(p.session) && text(p.route) && hash(p.packet) && hash(p.generation) &&
      text(p.reason) && Array.isArray(p.evidence) && p.evidence.length > 0 && p.evidence.every(text);
  }
  for (const p of proofs) {
    const item = byId.get(p.id);
    if (!authentic(p) || !hash(p.key) || item.key !== p.key || p.outcome !== 'pass' ||
        !text(p.code) || !(p.depth === 'full' || (p.depth === 'focused' && item.full === false && hash(p.prior)))) refuse(p.id);
  }
  return digest([scope, proofs]);
}
