// No absolute path and no session id reaches the Spec tab in any text of the card of differences, the done mark or the
// items that need the user, wherever it was quoted: a canary of each kind in every one of them, through the real reader.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { LedgerFact } from '../shared/spec-ledger';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('session-spec-canary-');
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(root, 'agent');
const folder = join(root, 'agent/sessions/--p--'), project = join(root, 'work/shop');
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { store } = await import('./spec-work/works');

const HERE = '019a0000-0000-7000-8000-00000000abcd', WORKER = '019a0000-0000-7000-8000-00000000beef', FOREIGN = '01a2b3c4-dddd-7bbb-8ccc-0123456789ab';
const FOREIGN_FILE = `/home/someone/.pi/agent/sessions/--x--/2026-12-30T09-33-07-057Z_${FOREIGN}.jsonl`;
/** Text with a word of its own, so the test sees that it did arrive, and each canary. */
const leaky = (word: string) => `${word} in "${project}/src/a.ts" and /srv/private/notes.md, said in ${FOREIGN} (${FOREIGN_FILE}) by ${HERE}`;
const CANARIES = [root, '/srv/private', '/home/someone', FOREIGN, HERE, WORKER, '.jsonl'];
const P = '§app.page/export', T = (m: number) => new Date(Date.UTC(2026, 11, 1, 9, m)).toISOString();

let n = 0;
const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
function session(id: string, entries: Record<string, unknown>[]) {
  const file = join(folder, `2026-12-01T09-00-00-000Z_${id}.jsonl`);
  put(file, [{ type: 'session', version: 3, id, timestamp: T(0), cwd: project }, ...entries.map((e, i) => ({ id: `${id.slice(-4)}${i}`, parentId: i ? `${id.slice(-4)}${i - 1}` : null, timestamp: T(++n), ...e }))].map(l => JSON.stringify(l)).join('\n') + '\n');
  return file;
}
const says = (text: string) => ({ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text }], stopReason: 'stop' } });
const result = (toolName: string, details: unknown) => ({ type: 'message', message: { role: 'toolResult', toolCallId: `c${n}`, toolName, content: [], details } });

test('every text of a card, a mark and an item that needs the user arrives without a path or a session id', async () => {
  const draft = join(project, '.sova/spec/drafts/views');
  put(join(draft, 'agreed.md'), `Replies are message ids in chat ${HERE}.\n\n- A3. You said (ab12cd34): "blue paper".\n\nNeeds you: ${leaky('PAPER')}\n`);
  put(join(draft, 'reports/check.md'), 'All looked at.\n');
  put(join(draft, 'draft.json'), JSON.stringify({ work: 'wk_canary', createdAt: T(0), base: {} }));
  const by = { role: 'worker' as const, session: 'w-9', chat: 'its-chat', name: leaky('ROLE') }, add = (fact: LedgerFact) => store.locked(['wk_canary'], () => store.append('wk_canary', fact, by, { draft: 'views', made: T(0) }));
  await add({ kind: 'nobody', root: project, promise: P, why: leaky('WINDOWS') });
  await add({ kind: 'result', root: project, items: [{ said: 'stopped', line: 'A3', question: leaky('STOPPED') }] });
  const worker = session(WORKER, [{ type: 'custom', customType: 'subagents-worker-session', data: {} }, says('Stopped: A3\n\nIt can\'t be done.')]);
  const chosen = { ask: 'x', basis: 'stated', recordedBy: 'agent', at: T(5) };
  const q = (id: string, more: Record<string, unknown>) => ({ id, topic: leaky('TOPIC'), ask: leaky('ASK'), context: leaky('CONTEXT'), spec: P,
    options: [{ label: leaky('LABEL'), tradeoff: leaky('TRADEOFF') }], recommendation: { choice: leaky('LABEL'), why: leaky('WHY') }, ...more });
  const entries = (at: string) => [
    { type: 'custom', customType: 'sova-spec-history', data: { kind: 'change', id: P, root: project, title: leaky('TITLE'), callId: 'e1', draft: 'views', at: Date.parse(T(1)), revision: 'v1', change: 'rewritten', before: 'Old.', after: 'New.' } },
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'e1', name: 'edit', arguments: {} }] } },
    { type: 'custom_message', customType: 'subagent-complete', display: true, content: `### ag_01 (Builder) — waiting · task success\nSession: ${worker}\nModel: m\n\nStopped: A3` },
    { type: 'custom_message', customType: 'team-question', display: true, content: `[Team question from ${leaky('ROLE')} (ag_02), team_01 — shop]\nStopped: ${P}\n${leaky('BODY')}` },
    ...(at === 'before' ? [] : [result('align', { v: 1, changes: [], line: '', doc: { id: 'al_1', title: leaky('HEADING'), summary: leaky('SUMMARY'), findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 3 }, rev: 1, createdAt: T(1), updatedAt: T(1), differences: { draft: 'views' },
      questions: [q('q1', { decision: { id: 'dec_1', text: leaky('ANSWER'), chosenOption: leaky('LABEL'), ...chosen },
        fix: { decision: 'dec_1', step: 'matches', at: T(8), fixedAt: T(7), worker: leaky('FIXER'), checker: `${project}/x` } }), q('q2', { dropped: { why: leaky('DROPPED'), at: T(6) } }), q('q3', {})] } })]),
    ...(at === 'marked' ? [result('worktree', { mark: { action: 'done', branch: 'feat/x', commit: '3f2a9c1d5e', state: 'marked', unchecked: leaky('UNCHECKED') }, trees: [{ path: project, branch: 'feat/x' }] })] : []),
  ];
  const deps = { ...liveSessionSpec, listSessions: async () => [], projects: () => [{ id: 'p', root: project, name: 'Shop' }], titles: async () => new Map<string, string>(), endReview: () => true };
  put(join(project, '.git/HEAD'), 'ref: refs/heads/feat/x\n');
  put(join(project, '.git/config'), '[core]\n');
  const clean = (what: string, answer: unknown, words: string[]) => {
    const text = JSON.stringify(answer);
    for (const word of words) assert.ok(text.includes(word), `${what}: ${word} arrived\n${text.slice(0, 3000)}`);
    for (const canary of CANARIES) assert.ok(!text.includes(canary), `${what} leaks ${canary}: …${text.slice(Math.max(0, text.indexOf(canary) - 160), text.indexOf(canary) + 60)}…`);
  };
  for (const at of ['before', 'card', 'marked']) {
    const file = session(HERE, entries(at));
    const view = await readSessionSpec(file, deps as typeof liveSessionSpec);
    assert.ok(view.read === 'ok');
    const kinds = view.needs.map(need => need.kind).sort();
    assert.deepEqual(kinds, { before: ['nobody', 'stopped', 'waiting'], card: ['nobody', 'stopped'], marked: ['nobody', 'stopped'] }[at]);
    clean('the view', view, { before: ['PAPER', 'WINDOWS', 'ROLE', 'STOPPED', 'TITLE'], card: ['WINDOWS', 'ROLE', 'TITLE'], marked: ['UNCHECKED', 'ROLE', 'STOPPED', 'TITLE'] }[at]!);
    if (at === 'before') continue;
    const work = view.groups[0]!.works![0]!;
    assert.deepEqual(work.differing!.list.map(x => [x.state, x.worker]), [['not-known', undefined], ['dropped', undefined], ['asked', undefined]], 'a name no worker here has is left out whole');
    clean('the card', await readSessionSpec(file, deps as typeof liveSessionSpec, { part: 'differing', work: work.key }), ['TOPIC', 'ASK', 'CONTEXT', 'LABEL', 'TRADEOFF', 'ANSWER', 'DROPPED']);
  }
});

const claims = (words: string, title = 'Export') => `# §app/page — Pages\n\n## ${P} — ${title}\n\n${words}\n`;
const MANIFEST = '{"formatVersion":2,"claimsRoot":"claims"}\n', RECORD = JSON.stringify({ [P]: { kind: 'behavior' } });
const REST = { id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], next: { f: 0, a: 0, x: 0, q: 2 }, rev: 1, createdAt: T(1), updatedAt: T(1) };
const { SPEC_KEPT } = await import('./harness/state-kinds');
const reads = { ...liveSessionSpec, listSessions: async () => [], titles: async () => new Map<string, string>(), endReview: () => true };

/** A piece of work nobody recorded a change of: its files, written as a shell command would. */
function byShell(name: string, now: string, title?: string) {
  const at = join(root, 'work', name), draft = join(at, '.sova/spec/drafts/views'), base = { 'manifest.json': MANIFEST, 'claims/app/page.md': claims('It exports.'), 'claims/app/page.json': RECORD };
  for (const [file, text] of Object.entries(base)) { put(join(draft, 'base', file), text); put(join(draft, 'spec', file), text); }
  put(join(draft, 'draft.json'), JSON.stringify({ format: 'sova-spec-draft/1', name: 'views', base: { specExisted: true, claimsRoot: 'claims', files: Object.fromEntries(Object.entries(base).map(([k, v]) => [k, createHash('sha256').update(v).digest('hex')])) } }));
  put(join(draft, 'agreed.md'), `Replies are message ids in chat ${HERE}.\n\n- A1. You said (ab12cd34): "blue paper".\n`);
  put(join(draft, 'reports/check.md'), 'All looked at.\n');
  const says = (words: string, title?: string) => put(join(draft, 'spec/claims/app/page.md'), claims(words, title));
  says(now, title);
  return { at, says, deps: { ...reads, projects: () => [{ id: 'p', root: at, name: 'Shop' }] } as typeof liveSessionSpec };
}
/** The chat of it, in its folder: `session` writes the header for the first test's project. */
function chatIn(at: string, entries: Record<string, unknown>[]) {
  const file = join(folder, `2026-12-01T09-00-00-000Z_${HERE}.jsonl`);
  put(file, [{ type: 'session', version: 3, id: HERE, timestamp: T(0), cwd: at }, ...entries.map((e, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: T(++n), ...e }))].map(l => JSON.stringify(l)).join('\n') + '\n');
  return file;
}

test('the title of a promise nobody recorded, from its draft and from the kept copy, arrives without a path or a session id', async () => {
  const w = byShell('shell-title', 'It exports a file.', leaky('SHELLED'));
  const rows = [{ id: P, title: leaky('SHELLED'), change: 'rewritten' as const, words: 'a'.repeat(64) }];
  const kept = { v: 1, root: w.at, draft: 'views', at: Date.parse(T(3)), list: { hash: 'a'.repeat(64), text: '- A1. x' }, beside: { firstWording: false, division: false, reports: 0, check: true }, rows };
  assert.ok(SPEC_KEPT.parse(kept));
  const file = chatIn(w.at, [{ type: 'custom', customType: SPEC_KEPT.type, data: kept }]);
  for (const source of ['files', 'kept']) {
    if (source === 'kept') rmSync(join(w.at, '.sova'), { recursive: true });
    const view = await readSessionSpec(file, w.deps), text = JSON.stringify(view);
    assert.ok(view.read === 'ok');
    assert.deepEqual([view.groups[0]!.works![0]!.source, view.groups[0]!.rows.length], [source, 1]);
    assert.match(text, /SHELLED/);
    for (const canary of CANARIES) assert.ok(!text.includes(canary), `${source}: ${canary} in ${text}`);
  }
});

test("the list's own Needs you leads until its draft has a card of differences, and only that one item goes", async () => {
  const w = byShell('own-needs', 'It exports a file.'), dir = (draft: string) => join(w.at, '.sova/spec/drafts', draft), check = join(dir('views'), 'reports/check.md');
  const asks = (draft: string, words: string) => put(join(dir(draft), 'agreed.md'), `Replies are message ids in chat ${HERE}.\n\n- A1. You said (ab12cd34): "blue paper".\n\nNeeds you: ${words}\n`);
  asks('views', 'which date goes first?');
  asks('other', 'which ink?');
  rmSync(check);
  const decision = { id: 'dec_1', ask: 'Add it?', basis: 'stated', recordedBy: 'agent', at: T(5), text: 'Add it', chosenOption: 'Add it' }, dropped = { why: 'gone', at: T(6) };
  const q = (id: string, more: object = {}) => ({ id, topic: 'Date', ask: 'Add it?', spec: P, options: [{ label: 'Add it', tradeoff: 't' }, { label: 'Leave it', tradeoff: 't' }], recommendation: { choice: 'Add it', why: 'w' }, ...more });
  const doc = (more: object, questions = [q('q1'), q('q2')]) => result('align', { v: 1, changes: [], line: '', doc: { ...REST, next: { ...REST.next, q: 3 }, title: '2 places where this work differs from what you agreed', phase: 'open', differences: { draft: 'views' }, questions, ...more } });
  const mode = (...minorModes: string[]) => ({ type: 'custom', customType: 'mode', data: { active: { version: 1, mode: 'normal', strict: false, minorModes } } });
  const read = async (...entries: Record<string, unknown>[]) => { const view = await readSessionSpec(chatIn(w.at, entries), w.deps); assert.ok(view.read === 'ok'); return view; };
  const waits = async (...entries: Record<string, unknown>[]) => (await read(...entries)).needs.flatMap(need => need.kind === 'waiting' ? [need.text] : []).sort();
  const BOTH = ['which date goes first?', 'which ink?'], OTHER = ['which ink?'];

  assert.deepEqual(await waits(), BOTH, 'no check and no card');
  put(check, 'All looked at.\n');
  assert.deepEqual(await waits(), BOTH, 'a check alone');
  assert.deepEqual(await waits(mode('spec')), BOTH, 'align off: there is no card');
  const ordinary = doc({ title: 'How the export looks', differences: undefined });
  assert.deepEqual(await waits(ordinary), BOTH, 'an ordinary alignment on the same promise is no card');

  for (const [what, card] of Object.entries({
    open: doc({}), 'one answered': doc({}, [q('q1', { decision }), q('q2')]), 'all answered': doc({}, [q('q1', { decision }), q('q2', { decision: { ...decision, id: 'dec_2' } })]),
    'a question dropped': doc({}, [q('q1', { dropped }), q('q2')]), done: doc({ phase: 'done' }),
    'dropped as a whole': doc({ phase: 'dropped', droppedWhy: 'gone' }),
  })) {
    const view = await read(card);
    assert.deepEqual(await waits(card), OTHER, `${what}: the other draft has no card`);
    assert.equal(view.groups[0]!.works!.find(x => x.draft === 'views')!.differing!.list.length, 2, `${what}: its Differences section is there`);
  }
  // An older chat can have two cards of one draft: every question of both, the older card's first.
  const two = await read(doc({}), doc({ id: 'al_9' }));
  assert.deepEqual([two.loose, two.groups[0]!.works!.find(x => x.draft === 'views')!.differing!.cards.map(c => c.card), two.groups[0]!.works!.find(x => x.draft === 'views')!.differing!.list.length], [undefined, ['al_1', 'al_9'], 4]);
  // As written under What you agreed, all the while.
  const file = chatIn(w.at, [doc({})]), view = await readSessionSpec(file, w.deps);
  assert.ok(view.read === 'ok');
  assert.match(JSON.stringify(await readSessionSpec(file, w.deps, { part: 'agreed', work: view.groups[0]!.works!.find(x => x.draft === 'views')!.key })), /which date goes first\?/);

  // The rest of what needs the user stays: an ordinary question.
  const all = (await read(doc({}), doc({ id: 'al_2', title: 'How the export looks', differences: undefined }))).needs.map(need => [need.kind, need.card]);
  assert.deepEqual(all.sort(), [['question', 'al_2'], ['question', 'al_2'], ['waiting', undefined]]);
  // Taken back to before the card: another branch of the chat's file, from what stood there.
  assert.deepEqual(await waits({ ...says('Working.'), id: 'a' }, { ...doc({}), id: 'b' }, { ...says('Without it.'), id: 'c', parentId: 'a' }), BOTH);
});
