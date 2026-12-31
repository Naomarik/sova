// When a promise reads Landed (§app.subagents-pane/spec-tab): the queue's own receipt for the version that landed, though
// only its record moved on after the last recorded change. Real drafts, the real comparison, real receipt files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { SessionSummary } from '../shared/protocol';
import { blockSentence, rowWords } from '../src/lib/session-spec';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'session-spec-landed-')));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(tmp, 'agent');
const folder = join(tmp, 'agent/sessions/proj');
mkdirSync(folder, { recursive: true });
const { liveSessionSpec, readSessionSpec } = await import('./session-spec');
const { compareVersion, wordsOnly } = await import('./spec-comparison');
const { draftRows } = await import('./spec-draft-rows');
const { createLandingReader } = await import('./spec-landing');
const { landedWords, LANDED_DRAFTS_FILE } = await import('./merge-queue/landed-drafts');
const { MergeHistory } = await import('./merge-queue/history');
const { projectKey } = await import('./merge-queue/store');

const P = '§app.cart/total', DRAFT = 'cart', SHA = 'a'.repeat(40);
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
type Row = Record<string, unknown>;
let n = 0;

/** A worktree of a project with one draft of one promise, and the chat that works on it. */
function work(o: { listed?: boolean; /** A folder whose name says nothing of its project. */ byHand?: boolean; status?: 'active' | 'dropped' | 'merged'; endReview?: boolean } = {}) {
  const project = join(tmp, `shop-${++n}`), root = o.byHand ? join(tmp, `elsewhere-${n}`, 'x') : join(tmp, '.worktrees', `shop-${n}-x`), state = join(tmp, `state-${n}`), session = `01a2b3c4-aaaa-7bbb-8ccc-${String(n).padStart(12, '0')}`;
  mkdirSync(project, { recursive: true });
  const dir = join(root, '.sova/spec/drafts', DRAFT);
  const put = (file: string, body: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); return body; };
  // A linked worktree as git lays it out: how its project is known.
  const gitDir = join(project, '.git/worktrees/x');
  put(join(root, '.git'), `gitdir: ${gitDir}\n`);
  put(join(gitDir, 'commondir'), '../..');
  put(join(gitDir, 'HEAD'), 'ref: refs/heads/feat/x\n');
  const files: Record<string, string> = {
    'manifest.json': JSON.stringify({ formatVersion: 2, grammar: { claimsRoot: 'claims/', directoryKinds: ['section'] } }),
    'claims/app/cart.md': `# §app/cart — Cart\n\n## ${P} — Total\n\nOld words.\n`,
    'claims/app/cart.json': `${JSON.stringify({ [P]: { kind: 'behavior', code: ['src/a.ts'] } }, null, 2)}\n`,
  };
  for (const [rel, body] of Object.entries(files)) for (const at of ['base', 'spec']) put(join(dir, at, rel), body);
  put(join(dir, 'draft.json'), JSON.stringify({ createdAt: '1970-01-01T00:00:00.001Z', base: { files: Object.fromEntries(Object.entries(files).map(([rel, body]) => [rel, sha(body)])) } }));
  for (const [rel, body] of Object.entries(files)) put(join(root, '.sova/spec', rel), body);
  if (o.listed) put(join(dir, 'agreed.md'), '- A1. You said (aaaa1111): "total".\n');
  const prose = join(dir, 'spec/claims/app/cart.md'), record = join(dir, 'spec/claims/app/cart.json');
  const now = () => compareVersion(root, DRAFT, P)!;
  const entries: Row[] = [];
  let at = 1000;
  const save = (data: Row) => {
    const callId = `c${entries.length}`;
    entries.push({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: callId, name: 'edit', arguments: {} }] } },
      { type: 'custom', customType: 'sova-spec-history', data: { root, draft: DRAFT, id: P, title: 'Total', revision: now().revision, callId, at: at++, ...data } });
  };
  const recordChange = (change?: string) => { const { before, after, pin, change: is } = now(); save({ kind: 'change', change: change ?? is, before, after, pin }); };
  const it = {
    root, dir, project, session, now, entries,
    history: join(state, 'merge-queue', projectKey(project), 'history'),
    /** Words written by the chat's own edit, which the capture records. */
    edits(words: string) { writeFileSync(prose, readFileSync(prose, 'utf8').replace(/\n\n[^\n]*\n$/, `\n\n${words}\n`)); recordChange(); return it; },
    /** Words written by anyone else, or by a shell: nothing records them. */
    someoneWrites(words: string) { writeFileSync(prose, readFileSync(prose, 'utf8').replace(/\n\n[^\n]*\n$/, `\n\n${words}\n`)); return it; },
    /** What `decision --from-align` and `agree` do by shell: the promise's record alone. */
    shellRecord(field: 'decisions' | 'agreed', recorded = false) {
      const all = JSON.parse(readFileSync(record, 'utf8'));
      all[P] = { ...all[P], [field]: field === 'agreed' ? { by: 'user', at: '2026-12-30T10:00Z' } : [...(all[P].decisions ?? []), { id: `dec_${n}_${at}`, statement: 'Keep it as built.' }] };
      writeFileSync(record, `${JSON.stringify(all, null, 2)}\n`);
      if (recorded) recordChange('details');
      return it;
    },
    /** What `refresh` does: the draft's baseline follows the official words. */
    rebases(words: string) {
      const rel = 'claims/app/cart.md', body = files[rel]!.replace('Old words.', words), json = JSON.parse(readFileSync(join(dir, 'draft.json'), 'utf8'));
      writeFileSync(join(dir, 'base', rel), body);
      writeFileSync(join(dir, 'draft.json'), JSON.stringify({ createdAt: '1970-01-01T00:00:00.001Z', base: { files: { ...json.base.files, [rel]: sha(body) } } }));
      return it;
    },
    /** When the draft says it was made. */
    made(when: string) { const file = join(dir, 'draft.json'); writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), createdAt: when })); return it; },
    reviews(outcome = 'updated', more: Row = {}) { save({ kind: 'review', outcome, reason: 'matches', files: ['src/a.ts'], digest: '1'.repeat(64), ...more }); return it; },
    reasons() { save({ kind: 'intent', reason: 'why' }); return it; },
    /** What the chat keeps at a turn's end: the list, and each promise the draft changes, without its wording. */
    keeps(o: { more?: number; list?: string } = {}) {
      const { rows } = draftRows(root, DRAFT);
      entries.push({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root, draft: DRAFT, at: at++, list: { hash: 'a'.repeat(64), text: o.list ?? '- A1. You said (aaaa1111): "total".\n' },
        beside: { firstWording: false, division: false, reports: 0, check: false }, rows: rows.map(({ id, title, change, words }) => ({ id, title, change, words })), ...(o.more ? { moreRows: o.more } : {}) } });
      return it;
    },
    /** What the queue's docs step keeps of the version it landed. `old`: a receipt from before `words`. */
    lands(over: { session?: string; worktree?: string; withoutSpecs?: true; old?: true; commit?: string; id?: string; tip?: string; at?: string; target?: string; /** A run of the entry before the one that landed. */ earlier?: string; approved?: string; /** The drafts its receipt names, for this one. */ names?: string[] } = {}) {
      const base = join(state, 'merge-queue', projectKey(project)), v = now(), run = `mr_${over.id ?? 1}`, tip = over.tip ?? SHA;
      new MergeHistory(base).upsert([{ id: `mq_${over.id ?? 1}`, finalAt: '2026-12-30T10:00:00.000Z', state: 'landed', entry: { branch: 'feat/x', target: over.target ?? 'master', session: over.session ?? session, worktree: over.worktree ?? root,
        approval: { ...(over.withoutSpecs ? { withoutSpecs: true } : {}), ...(over.approved ? { at: over.approved } : {}) }, runs: [...(over.earlier ? [over.earlier] : []), run], landed: { sha: tip, at: over.at ?? '2026-12-30T10:00:00.000Z' } } }] as never);
      put(join(base, 'runs', run, LANDED_DRAFTS_FILE), JSON.stringify({ commit: over.commit ?? tip, drafts: Object.fromEntries((over.names ?? [DRAFT]).map(name => [name, { hash: 'h', promotions: [], pins: { [P]: v.pin }, ...(over.old ? {} : landedWords(new Map([[P, v]]))) }])) }));
      return it;
    },
    /** What the tab says, with the draft as it stands or once its worktree is gone. */
    async tab(gone: boolean, more: Row[] = []) {
      const { path, sources, data } = await it.view(gone, more);
      const row = data.groups[0]!.rows[0]!, opened = await readSessionSpec(path, sources, row.key);
      assert.ok(opened.read === 'ok');
      return { sentence: blockSentence(data.groups[0]!.rows), words: rowWords(row), draft: opened.drafts[0]!, title: row.title, events: opened.events.length, works: data.groups[0]!.works, group: data.groups[0]!, needs: data.needs.length };
    },
    async view(gone: boolean, more: Row[] = []) {
      if (gone) rmSync(root, { recursive: true, force: true });
      const path = join(folder, `${session}.jsonl`);
      const tracks = { type: 'custom', customType: 'worktrees', data: { version: 1, trees: [{ path: root, branch: 'feat/x', base: SHA, status: o.status ?? 'active', ...(o.status === 'merged' ? { merge: { target: 'master', sha: SHA, at: 2, how: 'detected' } } : {}), session, how: 'created', at: 1 }] } };
      writeFileSync(path, [{ type: 'session', version: 3, id: session, cwd: project }, ...[tracks, ...more, ...entries].map((e, i) => ({ id: `e${i}`, parentId: i ? `e${i - 1}` : null, ...e }))].map(l => JSON.stringify(l)).join('\n') + '\n');
      const sources = { ...liveSessionSpec, listSessions: async () => [] as SessionSummary[], projects: () => [{ id: 'prj', root: project, name: 'Shop' }], titles: async () => new Map<string, string>(),
        review: async () => 'current' as const, endReview: () => o.endReview ?? false, landings: () => createLandingReader(state) };
      const data = await readSessionSpec(path, sources);
      assert.ok(data.read === 'ok');
      return { path, sources, data };
    },
  };
  return it;
}
const LANDED = '1 promise changed and landed.';
const both = async (name: string, make: () => ReturnType<typeof work>, check: (said: Awaited<ReturnType<ReturnType<typeof work>['tab']>>, name: string, gone: boolean) => void) => {
  for (const gone of [false, true]) check(await make().tab(gone), `${name}, ${gone ? 'the draft gone' : 'the draft there'}`, gone);
};

test('a promise is Landed though a shell command wrote its record after the last recorded change, with a list or without, draft there or gone', async () => {
  for (const listed of [false, true]) {
    const of = () => work({ listed }).edits('New words.');
    const cases: [string, () => ReturnType<typeof work>][] = [
      ['as recorded', () => of()], ['an accepted answer', () => of().shellRecord('decisions')], ['an agreement', () => of().reviews().reasons().shellRecord('agreed')],
      ['an answer, then a review', () => of().shellRecord('decisions').reviews()], ['an answer, then a reason not attested', () => of().shellRecord('decisions').reasons()],
      ['a reviewed answer, then another', () => of().shellRecord('decisions').reviews().shellRecord('decisions')],
      ['an answer written into the record by the chat’s own edit', () => of().shellRecord('decisions', true).shellRecord('agreed')],
    ];
    for (const [name, make] of cases) await both(`${name}${listed ? ' (listed)' : ''}`, () => make().lands(), (said, at) => {
      assert.deepEqual([said.sentence, said.words], [LANDED, 'Landed'], at);
      assert.deepEqual([said.draft.change, said.draft.after?.includes('New words.')], ['rewritten', true], `${at}: its own wording change shows`);
      assert.equal(!!said.works, listed && !at.includes('gone'));
    });
  }
});

test('before a landing a later review or reason doesn’t take the recorded change away', async () => {
  for (const act of ['reviews', 'reasons'] as const) await both(act, () => work().edits('New words.').shellRecord('decisions')[act](), (said, at) => {
    assert.match(said.sentence, /^1 promise changed/, at);
    assert.equal(said.draft.landing, 'unknown', at);
  });
});

/** Each with the recorded change overtaken by one nobody recorded, then landed by this chat. */
const overtaken = (of: () => ReturnType<typeof work>): [string, () => ReturnType<typeof work>][] => [
  ['someone else changed the words', () => of().someoneWrites('Their words.').lands()],
  ['someone else changed the words, then the chat reviewed them', () => of().someoneWrites('Their words.').reviews().lands()],
  ['someone else changed the words, then the chat put an answer on record', () => of().someoneWrites('Their words.').shellRecord('decisions').lands()],
  ['someone else changed the words, then the chat edited the record, which saves the words it found', () => of().someoneWrites('Their words.').shellRecord('decisions', true).shellRecord('agreed').lands()],
  ['landed from another baseline than the one on record', () => of().rebases('Official words, moved on.').lands()],
];
const refused = (of: () => ReturnType<typeof work>): [string, () => ReturnType<typeof work>][] => [
  ['edited after it landed', () => of().shellRecord('decisions').lands().edits('Later words.')],
  ['another session’s landing', () => of().shellRecord('decisions').lands({ session: 'someone-else' })],
  ['another worktree’s landing', () => of().shellRecord('decisions').lands({ worktree: '/elsewhere/x' })],
  ['landed without its specs', () => of().shellRecord('decisions').lands({ withoutSpecs: true })],
  ['a receipt for another commit', () => of().shellRecord('decisions').lands({ commit: 'b'.repeat(40) })],
  ['never landed', () => of().shellRecord('decisions')],
  ['put back to the baseline', () => of().shellRecord('decisions').lands().edits('Old words.')],
  ['only reviewed: its draft doesn’t change it', () => work({ listed: true }).reviews().lands()],
];

test('what doesn’t make a promise Landed in work without a list, with the draft there and gone', async () => {
  const of = () => work().edits('New words.');
  const cases = [...overtaken(of), ...refused(of), ['only reviewed', () => work().someoneWrites('Their words.').reviews().lands()] as const];
  for (const [name, make] of cases) await both(name, make, (said, at) => {
    assert.notEqual(said.draft.landing, 'landed', at);
    assert.doesNotMatch(said.sentence, /landed/, at);
    // An edit of the record alone shows the words it found, and says it changed only details.
    assert.ok(!said.draft.after?.includes('Their words.') || said.draft.change === 'details', `${at}: nobody else’s words shown as this chat’s change`);
  });
});

test('with a list this chat’s landing of the version the draft has now is Landed, whoever wrote it; the same refusals stay', async () => {
  const of = () => work({ listed: true }).edits('New words.');
  const unrecorded: [string, () => ReturnType<typeof work>][] = [
    ['nobody’s change on record', () => work({ listed: true }).someoneWrites('Their words.').lands()],
    ['nobody’s change on record, reviewed', () => work({ listed: true }).someoneWrites('Their words.').reviews().lands()],
  ];
  for (const [name, make] of [...overtaken(of), ...unrecorded]) {
    const said = await make().tab(false);
    assert.deepEqual([said.sentence, said.words, said.draft.change], [LANDED, 'Landed', 'rewritten'], name);
    assert.ok(said.draft.after?.includes(name.startsWith('landed from') ? 'New words.' : 'Their words.'), `${name}: the draft's own words`);
    assert.equal(said.draft.workers, undefined);
  }
  for (const [name, make] of [...refused(of), ['edited by a shell after it landed', () => of().lands().someoneWrites('Later words.')] as const]) {
    const said = await make().tab(false);
    assert.notEqual(said.draft.landing, 'landed', name);
    assert.doesNotMatch(said.sentence, /landed/, name);
  }
});

test('with a list, once the draft is gone, the kept fingerprint is what a landing proves, and an older recorded text never stands for the landed one', async () => {
  const gone = (it: ReturnType<typeof work>) => it.tab(true);
  const of = () => work({ listed: true }).edits('New words.');
  const same = await gone(of().keeps().lands());
  assert.deepEqual([same.words, same.draft.change, same.draft.after?.includes('New words.'), same.draft.before?.includes('Old words.')], ['Landed', 'rewritten', true, true]);
  const moved = await gone(of().someoneWrites('Their words.').keeps().lands());
  assert.deepEqual([moved.sentence, moved.words, moved.draft.change, moved.draft.after, moved.draft.before], [LANDED, 'Landed', 'rewritten', undefined, undefined], 'the text on record isn’t what landed');
  const never = await gone(work({ listed: true }).someoneWrites('Their words.').keeps().lands());
  assert.deepEqual([never.words, never.draft.workers, never.events, never.title], ['Landed', undefined, 0, 'Total'], 'nobody is named');
  // Nothing but the queue's record names the project of a folder named by hand, once it is gone.
  const byHand = await gone(work({ listed: true, byHand: true }).someoneWrites('Their words.').keeps().lands());
  assert.deepEqual([byHand.group.project, byHand.words], ['Shop', 'Landed']);
  for (const [name, it] of [
    ['the chat had no turn after the last edit', () => of().keeps().someoneWrites('Their words.').lands()], ['edited after it landed, then kept', () => of().lands().someoneWrites('Later words.').keeps()],
    ['put back, then kept', () => of().lands().someoneWrites('Old words.').keeps()], ['another session’s landing', () => of().keeps().lands({ session: 'someone-else' })],
    ['landed without its specs', () => of().keeps().lands({ withoutSpecs: true })], ['only its details changed, by a shell', () => work({ listed: true }).shellRecord('decisions').keeps().lands()],
  ] as [string, () => ReturnType<typeof work>][]) {
    const said = await gone(it());
    assert.notEqual(said.draft.landing, 'landed', name);
    assert.doesNotMatch(said.sentence, /landed/, name);
  }
  assert.equal((await gone(of().someoneWrites('Old words.').keeps())).draft.change, 'reverted');
  assert.equal((await gone(work({ listed: true }).keeps().edits('New words.'))).draft.change, 'rewritten', 'recorded after the copy, which had no row for it');
  assert.equal((await gone(of().reasons().keeps())).draft.reason, 'why');
  assert.equal((await gone(of().reasons().someoneWrites('Their words.').keeps())).draft.reason, undefined, 'a reason for other words');
  const asks = '- A1. You said (aaaa1111): "total".\n\nNeeds you: which size?\n';
  assert.deepEqual([(await gone(of().keeps({ list: asks }).lands())).needs, (await gone(of().keeps({ list: asks, more: 3 }).lands())).needs], [0, 1], 'not all landed while some weren’t kept');
  assert.equal((await gone(of().keeps().edits('Old words.').edits('Newer words.'))).draft.change, 'rewritten', 'a copy older than the last change');
});

test('someone else’s words after a recorded change, once reviewed: the change still counts, and no words are shown as its own', async () => {
  const said = await work().edits('New words.').someoneWrites('Their words.').reviews().lands().tab(false);
  assert.deepEqual([said.sentence, said.draft.change, said.draft.after, said.draft.before], ['1 promise changed and checked.', 'rewritten', undefined, undefined]);
});

test('a draft that is there but no longer the chat’s to read isn’t gone: its words may have moved on since', async () => {
  const make = () => work({ status: 'dropped' }).edits('New words.').shellRecord('decisions').lands();
  assert.equal((await make().tab(false)).draft.landing, 'unknown');
  assert.equal((await make().tab(true)).draft.landing, 'landed');
});

test('edited after it landed by someone nobody recorded: the draft there says so; once it is gone the words on record did land', async () => {
  const make = () => work().edits('New words.').lands().someoneWrites('Later words.');
  assert.notEqual((await make().tab(false)).words, 'Landed');
  assert.equal((await make().tab(true)).words, 'Landed');
});

test('a change of the record alone has no words to prove it by once its draft is gone', async () => {
  const make = () => work().shellRecord('decisions', true).shellRecord('agreed').lands();
  assert.equal((await make().tab(false)).draft.landing, 'landed');
  assert.equal((await make().tab(true)).draft.landing, 'unknown');
});

test('an old receipt, with no words, still proves the version it names, and nothing once the draft that moved on is gone', async () => {
  await both('as recorded', () => work().edits('New words.').lands({ old: true }), (said, at) => assert.equal(said.words, 'Landed', at));
  await both('its record moved', () => work().edits('New words.').shellRecord('decisions').lands({ old: true }), (said, at, gone) => assert.equal(said.draft.landing, gone ? 'unknown' : 'landed', at));
});

// ---------------------------------------------------------------- where and when it landed

test('with a list, an edit on record after the copy was kept: not Landed, and neither text stands as the wording now', async () => {
  const of = () => work({ listed: true }).edits('New words.').keeps().lands();
  const unreadable = async (it: ReturnType<typeof work>) => { rmSync(join(it.dir, 'spec/manifest.json')); return it.tab(false); };
  for (const [name, read] of [['gone', it => it.tab(true)], ['there, unreadable', unreadable]] as [string, (it: ReturnType<typeof work>) => ReturnType<ReturnType<typeof work>['tab']>][]) {
    const later = await read(of().reasons().edits('Later words.'));
    assert.deepEqual([later.draft.landing, later.draft.change, later.draft.after, later.draft.before, later.draft.reason], ['unknown', 'rewritten', undefined, undefined, undefined], name);
    assert.doesNotMatch(later.sentence, /landed/, name);
    const back = await read(of().edits('Old words.'));
    assert.deepEqual([back.draft.landing, back.draft.change], ['unknown', 'reverted'], `${name}: put back`);
    const again = await read(of().edits('Later words.').edits('New words.'));
    assert.deepEqual([again.draft.landing, again.draft.after?.includes('New words.')], ['landed', true], `${name}: back to what landed`);
    assert.equal((await read(of().shellRecord('decisions', true))).draft.landing, 'landed', `${name}: only its record moved`);
  }
  const kept = await unreadable(work({ listed: true }).edits('New words.').someoneWrites('Their words.').keeps().lands());
  assert.deepEqual([kept.draft.landing, kept.draft.after], ['landed', undefined], 'a copy newer than the last change on record still proves it');
  assert.equal((await of().edits('Later words.').keeps().tab(true)).draft.after?.includes('Later words.'), true, 'kept again since');
});

test('with a list, a change to details alone has no proof once the draft is gone, moved on since or not; with the draft there it has', async () => {
  const of = () => work({ listed: true }).shellRecord('decisions', true).lands();
  assert.deepEqual([(await of().keeps().tab(false)).draft.landing, (await of().shellRecord('agreed').keeps().tab(false)).draft.landing], ['landed', 'unknown']);
  for (const it of [of().keeps(), of().shellRecord('agreed').keeps()]) {
    const said = await it.tab(true);
    assert.deepEqual([said.draft.landing, said.draft.change], ['unknown', 'details']);
    assert.doesNotMatch(said.sentence, /landed/);
  }
});

test('without a list, a change to details alone reads Landed once the draft is gone only when that very version landed', async () => {
  const of = () => work().shellRecord('decisions', true);
  assert.equal((await of().lands().tab(true)).draft.landing, 'landed', 'the version on record is in the receipt');
  assert.equal((await of().tab(true)).draft.landing, 'unknown', 'it never landed');
  assert.equal((await of().shellRecord('agreed').lands().tab(true)).draft.landing, 'unknown', 'another version did');
});

test('with a list and the draft there, the version must be the one that landed: the same words alone prove nothing', async () => {
  const it = work({ listed: true }).edits('New words.').lands().shellRecord('agreed');
  assert.equal((await it.tab(false)).draft.landing, 'unknown');
});

test('a landing history that can’t be read is said, not taken for no landing; the last run of a landing is the one that counts', async () => {
  for (const listed of [false, true]) {
    const damaged = work({ listed }).edits('New words.').lands();
    writeFileSync(join(damaged.history, '2026-12.jsonl'), '{\n');
    assert.equal((await damaged.tab(false)).draft.landing, 'unreadable');
    assert.equal((await work({ listed }).edits('New words.').lands({ earlier: 'mr_0' }).tab(false)).draft.landing, 'landed');
  }
});

test('with a list, the block says itself that the landing history can’t be read, though no row of it asks for a proof', async () => {
  const spoil = (it: ReturnType<typeof work>) => { mkdirSync(it.history, { recursive: true }); writeFileSync(join(it.history, '2026-12.jsonl'), '{\n'); return it; };
  const said = async (it: ReturnType<typeof work>, gone: boolean) => { const { groups: [group] } = (await it.view(gone)).data; return [group!.rows.map(r => r.drafts[0]!.landing), group!.landing, group!.landingUnread]; };
  for (const gone of [false, true]) {
    assert.deepEqual(await said(spoil(work({ listed: true }).keeps()), gone), [[], undefined, true], 'a list alone');
    assert.deepEqual(await said(work({ listed: true }).keeps(), gone), [[], undefined, undefined], 'nothing landed, and that is known');
  }
  assert.deepEqual(await said(spoil(work({ listed: true }).shellRecord('decisions').keeps()), true), [['unknown'], undefined, true], 'details alone');
  assert.equal((await said(spoil(work().edits('New words.')), false))[2], undefined, 'work without a list reads as it did');
  assert.deepEqual((await said(work({ listed: true }).edits('New words.').keeps().lands(), true)).slice(1), [{ target: 'master', commit: 'aaaaaaa', at: '2026-12-30T10:00:00.000Z' }, undefined]);
});

test('with a list, a promise whose record can’t be read is told by its prose and by what the chat kept last', async () => {
  const of = () => work({ listed: true }).edits('New words.').keeps().lands();
  const spoilt = async (it: ReturnType<typeof work>) => { writeFileSync(join(it.dir, 'spec/claims/app/cart.json'), '{'); return (await it.tab(false)).draft; };
  const as = await spoilt(of());
  assert.deepEqual([as.landing, as.after?.includes('New words.'), as.before?.includes('Old words.')], ['landed', true, true]);
  const later = await spoilt(of().someoneWrites('Later words.'));
  assert.deepEqual([later.landing, later.after?.includes('Later words.'), later.before, later.status], ['unknown', true, undefined, 'unavailable']);
  const recorded = await spoilt(of().edits('Later words.').reasons());
  assert.deepEqual([recorded.landing, recorded.after?.includes('Later words.'), recorded.reason], ['unknown', true, 'why']);
});

/** The list as the chat keeps it, for once the folder is gone. */
const kept = (root: string): Row => ({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root, draft: DRAFT, at: 1_800_000_000_000, list: { hash: 'a'.repeat(64), text: '- A1. You said (aaaa1111): "total".\n' },
  beside: { firstWording: false, division: false, reports: 0, check: false } } });
const landingOf = async (it: ReturnType<typeof work>, gone: boolean) => (await it.tab(gone, [kept(it.root)])).group.landing;
const [FIRST, SECOND] = ['1'.repeat(40), '2'.repeat(40)];

test('where and when this chat’s work here landed comes from the queue’s history, with the folder there and once it is gone', async () => {
  const at = '2026-12-30T09:00:00.000Z';
  for (const gone of [false, true]) {
    assert.deepEqual(await landingOf(work({ listed: true }).edits('New words.').lands({ tip: FIRST, at }), gone), { target: 'master', commit: '1111111', at });
    // The chat's own record says merged by then, and the folder may stand on.
    assert.equal((await landingOf(work({ listed: true, status: 'merged' }).edits('New words.').lands({ tip: FIRST, at }), gone))?.commit, '1111111');
    // The newest by its time, wherever it stands in the file.
    const twice = () => work({ listed: true }).edits('New words.');
    const [older, newer] = [{ id: '2', tip: FIRST, at }, { id: '3', tip: SECOND, at: '2026-12-30T11:00:00.000Z', target: 'main' }];
    for (const order of [[older, newer], [newer, older]]) assert.deepEqual(await landingOf(order.reduce((it, l) => it.lands(l), twice()), gone), { target: 'main', commit: '2222222', at: newer.at });
    assert.equal((await landingOf(twice().lands({ withoutSpecs: true, tip: FIRST }), gone))?.commit, '1111111', 'without its specs the branch still landed');
    assert.equal((await landingOf(twice().lands({ target: '/home/zoe/x' }), gone))?.target, '[private]');
  }
});

test('no such record says nothing: a hand merge, another chat’s landing, another worktree’s, a history that can’t be read', async () => {
  for (const gone of [false, true]) {
    const of = () => work({ listed: true, status: 'merged' }).edits('New words.');
    // A merge by hand leaves the worktree merged and the queue knowing nothing.
    assert.equal(await landingOf(of(), gone), undefined, 'a hand merge');
    // Both entries name this branch.
    assert.equal(await landingOf(of().lands({ session: 'someone-else' }), gone), undefined, 'another chat’s, of the same branch');
    assert.equal(await landingOf(of().lands({ worktree: '/elsewhere/x' }), gone), undefined, 'another worktree’s, of the same branch');
    const damaged = of().lands();
    writeFileSync(join(damaged.history, '2026-12.jsonl'), '{\n');
    assert.equal(await landingOf(damaged, gone), undefined, 'damaged');
  }
});

test('work without a list has no such fact, landed or not', async () => {
  for (const gone of [false, true]) {
    const { group } = await work().edits('New words.').lands().tab(gone);
    assert.equal(group.rows[0]!.drafts[0]!.landing, 'landed');
    assert.deepEqual(Object.keys(group).filter(k => !['key', 'projectKey', 'project', 'worktree', 'rows', 'branch', 'gone'].includes(k)), []);
  }
});

test('nor has a card of differences whose list was never saved: only its differences show', async () => {
  const at = '2026-12-30T10:00:00.000Z';
  const doc = { v: 1, id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's', findings: [], approach: [], rejected: [], differences: { draft: DRAFT }, phase: 'open', next: { f: 1, a: 1, x: 1, q: 2 }, rev: 1,
    questions: [{ id: 'q1', topic: 't', ask: 'a?', spec: P, recommendation: { choice: 'c', why: 'w' } }], createdAt: at, updatedAt: at };
  const card = { type: 'message', message: { role: 'toolResult', toolCallId: 'a', toolName: 'align', content: [], details: { v: 1, changes: [], line: '', doc } } };
  for (const gone of [false, true]) {
    const { group } = await work().edits('New words.').lands().tab(gone, [card]);
    assert.deepEqual([group.works?.map(w => [w.agreed.state, w.differences?.card]), group.landing], [[['none', 'al_1']], undefined]);
  }
});

// ---------------------------------------------------------------- the first landing of one draft
const DAY = (h: number) => new Date(Date.UTC(2026, 11, 30, h)).toISOString();
/** What a draft made at 08:00 says of its own first landing, there and once it is gone. */
const firstOf = async (lands: (it: ReturnType<typeof work>) => ReturnType<typeof work>) => (await firstIn(lands)).landed;
const firstIn = async (lands: (it: ReturnType<typeof work>) => ReturnType<typeof work>) => {
  const said = [];
  for (const gone of [false, true]) {
    const it = lands(work({ listed: true }).edits('New words.').made(DAY(8)));
    const { data: { groups: [group] } } = await it.view(gone, [{ ...kept(it.root), data: { ...kept(it.root).data as Row, made: Date.parse(DAY(8)) } }]);
    const { made, landed } = group!.works![0]!;
    assert.equal(made, DAY(8));
    said.push({ landed, newest: group!.landing?.commit, unread: group!.landingUnread });
  }
  assert.deepEqual(said[0], said[1], 'the same once the folder is gone');
  return said[0]!;
};

test('a draft\u2019s own landing is its first, with when it was approved, and whatever is done after it stays', async () => {
  const one = { target: 'master', commit: '1111111', at: DAY(10), approvedAt: DAY(9) }, first = { id: '2', tip: FIRST, at: DAY(10), approved: DAY(9) };
  assert.equal(await firstOf(it => it), undefined);
  assert.deepEqual(await firstOf(it => it.lands(first)), one);
  assert.deepEqual(await firstOf(it => it.lands(first).edits('Fixed words.')), one, 'follow-up work');
  assert.deepEqual(await firstOf(it => it.lands(first).shellRecord('decisions')), one, 'an accepted answer alone');
  // Landed again, in whichever order the file has them.
  const again = { id: '3', tip: SECOND, at: DAY(12), approved: DAY(11) };
  for (const order of [[first, again], [again, first]]) assert.deepEqual(await firstOf(it => order.reduce((at, l) => at.lands(l), it)), one);
  assert.deepEqual(await firstOf(it => it.lands({ ...first, approved: undefined })), { target: one.target, commit: one.commit, at: one.at });
  assert.equal((await firstOf(it => it.lands({ ...first, target: '/home/zoe/x' })))?.target, '[private]');
});

test('one worktree used again: a landing of an earlier draft, or of others, is never this draft\u2019s', async () => {
  const commit = async (...lands: Parameters<ReturnType<typeof work>['lands']>[0][]) => (await firstOf(it => lands.reduce((at, l) => at.lands(l), it)))?.commit;
  const early = { id: '2', tip: FIRST, at: DAY(7), approved: DAY(6) }, late = { id: '3', tip: SECOND, at: DAY(12), approved: DAY(11) };
  assert.equal(await commit({ ...early, names: ['basket'] }), undefined, 'another draft landed before this one was made');
  assert.equal(await commit(early), undefined, 'an earlier draft of the same name');
  assert.equal(await commit(early, late), '2222222');
  assert.equal(await commit({ ...late, names: ['basket'] }), undefined, 'one that names another draft and not this one');
  // Naming none: by its approval, else by when it landed.
  for (const none of [{ withoutSpecs: true as const }, { names: [] }]) {
    assert.equal(await commit({ ...late, ...none }), '2222222');
    assert.equal(await commit({ ...late, ...none, approved: DAY(7) }), undefined, 'approved before the draft was made');
    assert.equal(await commit({ ...late, ...none, approved: undefined }), '2222222');
    assert.equal(await commit({ ...early, ...none, approved: undefined }), undefined);
    assert.equal(await commit({ ...late, ...none, id: '4', tip: FIRST, at: DAY(9), approved: DAY(9) }, late), '2222222', 'one that names it comes first, though it landed later');
  }
  // Land pressed for another draft, this one made while it was queued, and then that landed.
  const queued = { id: '2', tip: FIRST, at: DAY(9), approved: DAY(7) };
  assert.equal(await commit({ ...queued, names: ['basket'] }), undefined);
  assert.equal(await commit({ ...queued, withoutSpecs: true }), undefined);
  // The page falls back to the worktree's own merge only where the history has no landing here: it is told of each of these.
  for (const other of [{ ...queued, names: ['basket'] }, { ...late, names: ['basket'] }, { ...queued, withoutSpecs: true as const }])
    assert.deepEqual(await firstIn(it => it.lands(other)), { landed: undefined, newest: other.tip.slice(0, 7), unread: undefined });
  assert.equal(await commit({ ...late, session: 'someone-else' }), undefined);
  assert.equal(await commit({ ...late, worktree: '/elsewhere/x' }), undefined);
  assert.equal(await commit({ ...late, at: '2026-12-30T08:30:00.000+01:00' }), undefined, 'half past seven, written another way');
});

test('the landing of an earlier draft of the name is from before the next one was made: each landing is one draft\u2019s', async () => {
  // Two drafts of one name in one worktree, made at 08:00 and at 11:00.
  const both = async (...lands: Parameters<ReturnType<typeof work>['lands']>[0][]) => {
    const it = lands.reduce((at, l) => at.lands(l), work({ listed: true }).edits('New words.')), { first } = createLandingReader(join(it.history, '../../..'));
    const commit = async (made?: number, before?: number) => (await first!(it.project, it.session, it.root, DRAFT, made, before))?.commit.slice(0, 1);
    const [one, two] = [Date.parse(DAY(8)), Date.parse(DAY(11))];
    assert.equal(await commit(undefined, two), await commit(one, two), 'an earlier one whose time nobody knows');
    return [await commit(one, two), await commit(two)];
  };
  const early = { id: '2', tip: FIRST, at: DAY(10), approved: DAY(9) }, late = { id: '3', tip: SECOND, at: DAY(12), approved: DAY(12) };
  assert.deepEqual(await both(), [undefined, undefined]);
  assert.deepEqual(await both(early), ['1', undefined]);
  assert.deepEqual(await both(late), [undefined, '2']);
  assert.deepEqual(await both(late, early), ['1', '2']);
  assert.deepEqual(await both({ ...early, at: DAY(11) }), [undefined, '1'], 'in the moment the next was made');
  for (const none of [{ withoutSpecs: true as const }, { names: [] }]) assert.deepEqual(await both({ ...early, ...none }, { ...late, ...none }), ['1', '2']);
  assert.deepEqual(await both({ ...early, names: ['basket'] }), [undefined, undefined]);
  // One that doesn\u2019t say when it landed is never put down to a draft that has one after it.
  assert.equal((await both({ ...early, at: 'x', approved: undefined }))[0], undefined);
});

test('a removed folder that says nothing of its project: an earlier work\u2019s own landing finds it where the last copy\u2019s rows prove none, and never against them', async () => {
  // Two drafts of one name, written by a shell alone; the first landed, the second was removed before it did.
  const it = work({ listed: true, byHand: true }).someoneWrites('New words.').keeps().lands({ at: DAY(10) }), row = () => it.entries.at(-1)!.data as { made?: number; rows: { words: string }[] };
  const first = row(); first.made = Date.parse(DAY(8));
  const second = it.someoneWrites('Newer words.').keeps() && row(); second.made = Date.parse(DAY(11));
  const { path, sources, data } = await it.view(true), [group] = data.groups, [shown] = group!.works!;
  assert.deepEqual([group!.project, shown!.landed, shown!.earlier!.map(e => e.landed?.commit)], ['Shop', undefined, [SHA.slice(0, 7)]]);
  // Which projects the proof of each copy's words names.
  const found = async (by: Record<string, string[]>) => {
    const view = await readSessionSpec(path, { ...sources, projects: () => ['A', 'B'].map(name => ({ id: name, root: join(tmp, `none-${name}`), name })),
      landings: () => async (root: string, _: string, __: object, words?: string) => words && by[words]?.includes(root.slice(-1)) ? 'landed' : 'unknown' });
    assert.ok(view.read === 'ok');
    return view.groups[0]!.project;
  };
  const [one, two] = [first.rows[0]!.words, second.rows[0]!.words];
  assert.equal(await found({ [one]: ['B'] }), 'B');
  assert.equal(await found({ [one]: ['A'], [two]: ['B'] }), 'B', 'the last copy says another');
  assert.equal(await found({ [one]: ['A', 'B'] }), 'Outside a project', 'the earlier ones don\u2019t agree');
  assert.equal(await found({}), 'Outside a project');
});

test('a receipt that can\u2019t be read names nothing, and a history that can\u2019t be read is no landing of the draft', async () => {
  const spoil = (it: ReturnType<typeof work>, file: string) => { writeFileSync(join(it.history, '..', file), '{'); return it; };
  assert.deepEqual(await firstIn(it => spoil(it.lands({ id: '2', approved: DAY(9) }), `runs/mr_2/${LANDED_DRAFTS_FILE}`)), { landed: undefined, newest: 'aaaaaaa', unread: undefined });
  assert.deepEqual(await firstIn(it => spoil(it.lands({ id: '2' }), 'history/2026-12.jsonl')), { landed: undefined, newest: undefined, unread: true });
});

// ---------------------------------------------------------------- a difference already open as an optional one
const LEFT = 'New words. It was agreed that the total has tax; this is not settled yet.';
/** A card of this draft's differences with one question on its promise, as the chat has it now. */
const cardRow = (q: Row = {}, doc: Row = {}): Row => ({ type: 'message', message: { role: 'toolResult', toolCallId: 'al', toolName: 'align', isError: false, content: [], details: { v: 1, changes: [], line: '', doc: { id: 'al_1', title: '1 place where this work differs from what you agreed', summary: 's',
  findings: [], approach: [], rejected: [], phase: 'open', next: { f: 0, a: 0, x: 0, q: 1 }, rev: 1, createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z', differences: { draft: DRAFT },
  questions: [{ id: 'q1', topic: 'Tax', ask: 'Keep it?', spec: P, options: [{ label: 'Keep', tradeoff: 'x' }, { label: 'Change', tradeoff: 'y' }], recommendation: { choice: 'Keep', why: 'z' }, ...q }], ...doc } } } });
/** The official words in the worktree itself. */
const officially = (it: ReturnType<typeof work>, from: string, to: string) => { const file = join(it.root, '.sova/spec/claims/app/cart.md'); writeFileSync(file, readFileSync(file, 'utf8').replace(from, to)); return it; };
const ANSWERED = { decision: { id: 'dec_1', text: 'Keep', ask: 'Keep it?', basis: 'stated', recordedBy: 'agent', at: '2026-12-30T11:00:00.000Z', chosenOption: 'Keep' } }, DROPPED = { dropped: { why: 'x', at: '2026-12-30T11:00:00.000Z' } };

test('a review that says the implementation differs asks for nothing while that difference is open as an optional one', async () => {
  const of = (words: string, outcome = 'disagreement', listed = true, more?: Row) => work({ listed }).edits(words).reviews(outcome, more);
  const says = async (it: ReturnType<typeof work>, ...cards: Row[]) => {
    const { draft, needs, group } = await it.tab(false, cards), closed = group.rows[0]!.drafts[0]!;
    assert.deepEqual([closed.optional, closed.outcome, closed.check], [draft.optional, draft.outcome, draft.check], 'the opened row says the same');
    return [closed.optional, closed.outcome, needs];
  };
  const optional = [true, 'disagreement', 0], asks = [undefined, 'disagreement', 1];
  assert.deepEqual(await says(of('New words.')), asks, 'neither');
  assert.deepEqual(await says(of(LEFT)), optional, 'the sentence alone: cards off, or before the card is made');
  assert.deepEqual(await says(of('New words.'), cardRow()), optional, 'the card alone, not answered');
  assert.deepEqual(await says(of('New words.'), cardRow(ANSWERED)), optional, 'answered');
  assert.deepEqual(await says(of(LEFT), cardRow()), optional, 'both');
  // Dropped: with the sentence gone too the review, still current, asks again.
  assert.deepEqual(await says(of('New words.'), cardRow(DROPPED)), asks);
  assert.deepEqual(await says(of('New words.'), cardRow({}, { phase: 'dropped', droppedWhy: 'x' })), asks, 'the whole card');
  assert.deepEqual(await says(of(LEFT), cardRow(DROPPED)), optional, 'the sentence still stands');
  const two = cardRow({}, { next: { f: 0, a: 0, x: 0, q: 2 } }), asked = ((two.message as { details: { doc: { questions: Row[] } } }).details.doc.questions);
  asked.push({ ...asked[0], id: 'q2', ...DROPPED });
  assert.deepEqual(await says(of('New words.'), two), optional, 'one of two dropped');
  // The newest card made for the draft counts, and an older one's question that is still open, as it is at the top too.
  assert.deepEqual(await says(of('New words.'), cardRow(), cardRow(DROPPED, { id: 'al_2' })), optional);
  assert.deepEqual(await says(of('New words.'), cardRow({}), cardRow({ spec: '§app.cart/items' }, { id: 'al_2' })), optional);
  // Another promise's question, another draft's card, an ordinary alignment.
  assert.deepEqual(await says(of('New words.'), cardRow({ spec: '§app.cart/items' })), asks);
  assert.deepEqual(await says(of('New words.'), cardRow({}, { differences: { draft: 'other' } })), asks);
  assert.deepEqual((await says(of('New words.'), cardRow({}, { title: 'Plan', differences: undefined })))[0], undefined);
  // Stale wording: by the sentence alone, never by a question.
  assert.deepEqual(await says(of(LEFT, 'stale')), [true, 'stale', 0]);
  assert.deepEqual(await says(of('New words.', 'stale'), cardRow()), [undefined, 'stale', 1]);
  assert.deepEqual(await says(of(LEFT, 'stale', false)), [undefined, 'stale', 1]);
  assert.deepEqual(await says(of(LEFT, 'updated'), cardRow()), [undefined, 'updated', 0]);
  assert.deepEqual(await says(of(LEFT, 'disagreement', false)), asks, 'no agreed list');
  assert.deepEqual(await says(of(LEFT, 'disagreement', false), cardRow()), asks, 'nor with a card');
});

test('that holds once it landed and once its draft is gone; a review of the official promise goes by the official words', async () => {
  const landed = await work({ listed: true }).edits(LEFT).reviews('disagreement').lands().tab(false);
  assert.deepEqual([landed.words, landed.needs, landed.draft.optional], ['Landed', 0, true]);
  const gone = await work({ listed: true }).edits(LEFT).reviews('disagreement').keeps().lands().tab(true);
  assert.deepEqual([gone.words, gone.needs], ['Landed', 0]);
  // The official promise, which this draft doesn't change, and a follow-up draft with no list: a chat with a list counts the sentence there too.
  for (const outcome of ['disagreement', 'stale']) for (const [words, listed, needs] of [['Old words.', true, 1], [LEFT, true, 0], [LEFT, false, 1]] as const) {
    const it = officially(work({ listed }), 'Old words.', words).reviews(outcome, { draft: undefined });
    it.entries.at(-1)!.data = { ...it.entries.at(-1)!.data as Row, revision: compareVersion(it.root, undefined, P)!.revision };
    const { data } = await it.view(false);
    assert.deepEqual([data.needs.length, data.groups[0]!.rows[0]!.drafts.map(d => [d.draft, d.optional])], [needs, [[undefined, needs ? undefined : true]]], `${outcome} ${words} ${listed}`);
    const next = work({ listed }).edits(words), follow = join(next.root, '.sova/spec/drafts/follow');
    cpSync(next.dir, follow, { recursive: true });
    rmSync(join(follow, 'agreed.md'), { force: true });
    for (const e of next.entries) if (e.data) e.data = { ...e.data as Row, draft: 'follow' };
    rmSync(join(next.dir, 'spec'), { recursive: true }); cpSync(join(next.dir, 'base'), join(next.dir, 'spec'), { recursive: true });
    next.reviews(outcome, { draft: 'follow', revision: compareVersion(next.root, 'follow', P)!.revision });
    const said = (await next.view(false)).data;
    assert.deepEqual([said.needs.length, said.groups[0]!.rows[0]!.drafts.map(d => [d.draft, d.optional])], [needs, [['follow', needs ? undefined : true]]], `follow-up: ${outcome} ${words} ${listed}`);
  }
});

test("in the history a finding that is, or was, open as an optional difference says so, whatever came after it", async () => {
  const lines = async (it: ReturnType<typeof work>, cards: Row[] = [], gone = false) => {
    const { path, sources, data } = await it.view(gone, cards), opened = await readSessionSpec(path, sources, data.groups[0]!.rows[0]!.key);
    assert.ok(opened.read === 'ok');
    assert.ok(opened.events.every(e => !e.optional || (e.kind === 'review' && (e.outcome === 'disagreement' || e.outcome === 'stale'))));
    return opened.events.filter(e => e.kind === 'review').map(e => `${e.outcome}${e.optional ? ' optional' : ''}`);
  };
  /** As the tool saves it, with the words it was of. */
  const found = (it: ReturnType<typeof work>, draft: string | null = DRAFT) => { const v = compareVersion(it.root, draft ?? undefined, P)!; return it.reviews('disagreement', { draft: draft ?? undefined, revision: v.revision, words: wordsOnly(P, v.after) }); };
  const make = (listed = true) => work({ listed }), TAXED = 'New words with tax.', DIFFERS = 'disagreement optional';
  assert.deepEqual(await lines(found(make().edits('New words.'))), ['disagreement']);
  // The words reviewed had the sentence, whatever they say now and wherever they are known from.
  assert.deepEqual(await lines(found(make().edits(LEFT))), [DIFFERS]);
  assert.deepEqual(await lines(found(make().edits(LEFT)).edits(TAXED).reviews()), [DIFFERS, 'updated']);
  assert.deepEqual(await lines(found(make().edits(LEFT)).edits(TAXED).keeps().lands(), [], true), [DIFFERS], 'cards off, landed, cleaned up');
  assert.deepEqual(await lines(found(make().someoneWrites(LEFT))), [DIFFERS], 'written by a shell, and there');
  assert.deepEqual(await lines(found(make().edits(LEFT).shellRecord('decisions')).edits(TAXED)), [DIFFERS], 'its record changed by a shell: known by its words alone');
  assert.deepEqual(await lines(make().edits(LEFT).reviews('disagreement').edits(TAXED)), [DIFFERS], 'an older review, which has only its version');
  assert.deepEqual(await lines(found(make().edits('New words.')).edits(LEFT)), ['disagreement'], 'the sentence of a later version is not what it was about');
  // By the card, for each of them.
  assert.deepEqual(await lines(found(make().edits('New words.')).edits(TAXED), [cardRow(ANSWERED)]), [DIFFERS]);
  assert.deepEqual(await lines(found(make().edits('New words.')).edits(LEFT).edits(TAXED).keeps().lands(), [cardRow(ANSWERED)], true), [DIFFERS]);
  assert.deepEqual(await lines(found(make().edits('New words.')).edits(TAXED), [cardRow(DROPPED)]), ['disagreement']);
  assert.deepEqual(await lines(found(make(false).edits(LEFT))), ['disagreement'], 'no agreed list');
  assert.deepEqual(await lines(make().edits(LEFT).reviews('stale').edits(TAXED)), ['stale optional']);
  assert.deepEqual(await lines(make().edits('New words.').reviews('stale').edits(LEFT), [cardRow()]), ['stale']);
  // The official promise, as this chat's draft had left it.
  assert.deepEqual(await lines(found(officially(make().edits(LEFT), 'Old words.', LEFT), null).edits(TAXED)), [DIFFERS]);
  // Known only as what a later draft began from, once that one is official.
  assert.deepEqual(await lines(officially(found(officially(make().rebases(LEFT), 'Old words.', LEFT), null).edits(TAXED), LEFT, TAXED)), [DIFFERS]);
});

/** The chat's done mark of the worktree, at a time of the clock the records run on. */
const markRow = (it: ReturnType<typeof work>, at: number, action = 'done'): Row => ({ type: 'message', timestamp: new Date(at).toISOString(), message: { role: 'toolResult', toolCallId: `m${at}`, toolName: 'worktree', isError: false, content: [], details: { mark: { action, branch: 'feat/x', commit: SHA, state: 'ready' }, trees: [{ path: it.root, branch: 'feat/x' }] } } });
const reviewsIn = async (it: ReturnType<typeof work>, rows: Row[] = []) => {
  const { path, sources, data } = await it.view(false, rows), row = data.groups[0]!.rows[0]!, opened = await readSessionSpec(path, sources, row.key);
  assert.ok(opened.read === 'ok');
  assert.deepEqual(opened.drafts.map(d => [d.draft, d.check, d.optional]), row.drafts.map(d => [d.draft, d.check, d.optional]));
  return { needs: data.needs.length, words: rowWords(row).replace(', Already current', ''), drafts: row.drafts.map(d => [d.draft, d.check]), history: opened.events.filter(e => e.kind === 'review').map(e => `${e.outcome}${e.optional ? ' optional' : ''}`) };
};

test('until its draft is marked done a review that says the implementation differs asks for nothing: the end check and its card come first', async () => {
  const of = (outcome = 'disagreement', o: { listed?: boolean; endReview?: boolean } = {}) => work({ listed: true, endReview: true, ...o }).edits('New words.').reviews(outcome);
  const quiet = { needs: 0, history: ['disagreement optional'] }, asks = { needs: 1, history: ['disagreement'] };
  const seen = async (it: ReturnType<typeof work>, ...rows: Row[]) => { const { needs, history } = await reviewsIn(it, rows); return { needs, history }; };
  let it = of();
  assert.deepEqual(await seen(it), quiet);
  assert.equal((await reviewsIn(it)).words, 'Checked');
  assert.deepEqual(await seen(it, markRow(it, 9000)), asks, 'marked, with neither the sentence nor a question');
  assert.deepEqual(await seen(it, markRow(it, 9000), markRow(it, 9100, 'undone')), quiet, 'and taken back');
  assert.deepEqual(await seen(it, markRow(it, 9000), cardRow()), quiet);
  assert.deepEqual(await seen(it, cardRow(DROPPED)), asks, 'every question on it dropped');
  assert.deepEqual(await seen(it, cardRow(DROPPED, { questions: undefined })), quiet, 'no card that can be read');
  assert.deepEqual(await seen(it, cardRow({ spec: '§app.cart/items', ...DROPPED })), quiet, 'another promise\'s question');
  assert.deepEqual(await seen(of('disagreement', { endReview: false })), asks, 'End review off');
  assert.deepEqual(await seen(of('disagreement', { listed: false })), asks, 'no agreed list');
  assert.deepEqual(await seen(of('stale')), { needs: 1, history: ['stale'] });
  assert.deepEqual(await seen(of().lands()), asks, 'landed without ever being marked');
  assert.deepEqual(await seen(of().edits('New words with tax.').reviews().lands()), { needs: 0, history: ['disagreement optional', 'updated'] });
  it = of(); it.made('1970-01-01T00:00:00.900Z');
  assert.deepEqual(await seen(it, markRow(it, 500)), quiet, 'an earlier draft\'s mark');
  // One put right before the mark was never the user's; one made since the mark is.
  it = of(); it.edits('New words with tax.').reviews();
  assert.deepEqual(await seen(it, markRow(it, 9000)), { needs: 0, history: ['disagreement optional', 'updated'] });
  assert.deepEqual(await seen(it, markRow(it, 1000)), { needs: 0, history: ['disagreement', 'updated'] });
  assert.deepEqual(await seen(it, cardRow(DROPPED)), { needs: 0, history: ['disagreement', 'updated'] });
});

test('a review that names no draft is that of the one draft in its folder that changes the promise, until something it was about moves on', async () => {
  /** As the tool saves it: of the official promise. */
  const plain = (it: ReturnType<typeof work>, outcome = 'disagreement') => { const v = compareVersion(it.root, undefined, P)!; return it.reviews(outcome, { draft: undefined, revision: v.revision, words: wordsOnly(P, v.after) }); };
  const of = (words = 'New words.', o: { listed?: boolean; endReview?: boolean } = {}) => work({ listed: true, ...o }).edits(words);
  const same = () => officially(of(), 'Old words.', 'New words.'), one = [[DRAFT, 'current']];
  // As if the draft had been named, whether or not the official words are the draft's.
  for (const make of [of, same]) {
    assert.deepEqual(await reviewsIn(plain(make())), { needs: 1, words: 'Decision needed', drafts: one, history: ['disagreement'] });
    assert.deepEqual(await reviewsIn(plain(make()), [cardRow()]), { needs: 0, words: 'Checked', drafts: one, history: ['disagreement optional'] }, 'the card takes it back');
    assert.deepEqual(await reviewsIn(plain(make(), 'stale')), { needs: 1, words: 'Decision needed', drafts: one, history: ['stale'] });
    assert.deepEqual(await reviewsIn(plain(make(), 'updated')), { needs: 0, words: 'Checked', drafts: one, history: ['updated'] });
  }
  assert.deepEqual(await reviewsIn(plain(of('New words.', { endReview: true }))), { needs: 0, words: 'Checked', drafts: one, history: ['disagreement optional'] }, 'before the mark');
  // The draft's sentence is what counts, though the official words have none; by an edit, or by a shell.
  for (const outcome of ['disagreement', 'stale']) for (const it of [of(LEFT), work({ listed: true }).someoneWrites(LEFT), of().someoneWrites(LEFT)]) {
    assert.deepEqual(await reviewsIn(plain(it, outcome)), { needs: 0, words: 'Checked', drafts: one, history: [`${outcome} optional`] });
  }
  assert.deepEqual((await reviewsIn(plain(of(LEFT)).edits('New words with tax.'))).history, ['disagreement optional'], 'and the draft moved on');
  assert.deepEqual((await reviewsIn(plain(of()).edits(LEFT))).history, ['disagreement'], 'a sentence written after it');
  // Out of date once something it was about changes.
  const checks = async (it: ReturnType<typeof work>) => (await reviewsIn(it)).drafts;
  assert.deepEqual(await checks(plain(of()).edits('New words with tax.')), [[DRAFT, 'words']], "the draft's words");
  assert.deepEqual(await checks(plain(work({ listed: true }).someoneWrites('New words.')).edits('New words with tax.')), [[DRAFT, 'words']], 'its first recorded change');
  assert.deepEqual(await checks(plain(of()).shellRecord('decisions', true)), [[DRAFT, 'unknown']], "the draft's record alone");
  assert.deepEqual(await checks(plain(work({ listed: true })).shellRecord('decisions', true)), [[DRAFT, 'unknown']], 'the same as its first recorded change');
  assert.deepEqual(await checks(officially(plain(of()), 'Old words.', 'Newer words.')), [[DRAFT, 'words']], 'the official words');
  assert.deepEqual(await checks(plain(of()).someoneWrites('New words with tax.')), one, 'a shell alone: nothing says so');
  const moved = plain(of()), record = join(moved.root, '.sova/spec/claims/app/cart.json');
  writeFileSync(record, readFileSync(record, 'utf8').replace('"behavior"', '"design"'));
  assert.deepEqual(await checks(moved), [[DRAFT, 'unknown']], "the official promise's record alone");
  // The newest speaks, whichever it names.
  assert.deepEqual((await reviewsIn(plain(same()).reviews())).words, 'Checked');
  assert.deepEqual((await reviewsIn(plain(same().reviews()))).words, 'Decision needed');
  // Its draft gone and the folder still there: a review of the official promise. With the folder gone nothing of it is current.
  const gone = async (all: boolean) => { const it = plain(officially(of().reviews().keeps().lands(), 'Old words.', 'New words.')); rmSync(all ? it.root : it.dir, { recursive: true }); return reviewsIn(it); };
  assert.deepEqual([(await gone(false)).needs, (await gone(false)).drafts], [1, [[DRAFT, 'unknown'], [undefined, 'current']]]);
  assert.deepEqual([(await gone(true)).words, (await gone(true)).drafts], ['Landed', [[DRAFT, 'unknown']]]);
  // As before: no list, made before the draft was, a draft that doesn't change it, or two that do.
  const apart = [[DRAFT, 'never'], [undefined, 'current']], drafts = async (it: ReturnType<typeof work>) => (await reviewsIn(it)).drafts;
  assert.deepEqual(await drafts(plain(of('New words.', { listed: false }))), apart);
  assert.deepEqual(await drafts(plain(of()).made('2026-12-30T00:00:00.000Z')), [...apart].reverse());
  assert.deepEqual(await drafts(plain(work({ listed: true }))), [[undefined, 'current']]);
  const two = plain(of()), other = join(two.root, '.sova/spec/drafts/other');
  cpSync(two.dir, other, { recursive: true });
  two.entries.push(...two.entries.slice(0, 2).map(e => e.data ? { ...e, data: { ...e.data as Row, draft: 'other' } } : e));
  assert.deepEqual((await drafts(two)).filter(([draft]) => draft === undefined), [[undefined, 'current']]);
  // A follow-up draft with no list of its own, in a chat that has one.
  const follow = plain(of()), at = join(follow.root, '.sova/spec/drafts/follow');
  cpSync(follow.dir, at, { recursive: true }); rmSync(join(at, 'agreed.md'));
  rmSync(join(follow.dir, 'spec'), { recursive: true }); cpSync(join(follow.dir, 'base'), join(follow.dir, 'spec'), { recursive: true });
  for (const e of follow.entries) if ((e.data as Row | undefined)?.draft) e.data = { ...e.data as Row, draft: 'follow' };
  assert.deepEqual(await drafts(follow), [['follow', 'current']]);
  const prose = join(at, 'spec/claims/app/cart.md'), written = readFileSync(prose, 'utf8');
  writeFileSync(prose, written.replace('New words.', 'Old words.'));
  const back = compareVersion(follow.root, 'follow', P)!;
  follow.entries.push(follow.entries[0]!, { ...follow.entries[1]!, data: { ...follow.entries[1]!.data as Row, at: 9000, change: 'reverted', before: back.before, after: back.after, revision: back.revision } });
  assert.deepEqual((await drafts(follow)).at(-1), [undefined, 'current'], 'put back');
  follow.entries.splice(-2); rmSync(at, { recursive: true });
  assert.deepEqual((await drafts(follow)).filter(([draft]) => !draft), [[undefined, 'current']], 'and gone');
});
