// When a promise reads Landed (§app.subagents-pane/spec-tab): the queue's own receipt for the version that landed, though
// only its record moved on after the last recorded change. Real drafts, the real comparison, real receipt files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
const { compareVersion } = await import('./spec-comparison');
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
function work(o: { listed?: boolean; /** A folder whose name says nothing of its project. */ byHand?: boolean; status?: 'active' | 'dropped' | 'merged' } = {}) {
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
    root, dir, project, session, now,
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
    reviews() { save({ kind: 'review', outcome: 'updated', reason: 'matches', files: ['src/a.ts'], digest: '1'.repeat(64) }); return it; },
    reasons() { save({ kind: 'intent', reason: 'why' }); return it; },
    /** What the chat keeps at a turn's end: the list, and each promise the draft changes, without its wording. */
    keeps(o: { more?: number; list?: string } = {}) {
      const { rows } = draftRows(root, DRAFT);
      entries.push({ type: 'custom', customType: 'sova-spec-kept', data: { v: 1, root, draft: DRAFT, at: at++, list: { hash: 'a'.repeat(64), text: o.list ?? '- A1. You said (aaaa1111): "total".\n' },
        beside: { firstWording: false, division: false, reports: 0, check: false }, rows: rows.map(({ id, title, change, words }) => ({ id, title, change, words })), ...(o.more ? { moreRows: o.more } : {}) } });
      return it;
    },
    /** What the queue's docs step keeps of the version it landed. `old`: a receipt from before `words`. */
    lands(over: { session?: string; worktree?: string; withoutSpecs?: true; old?: true; commit?: string; id?: string; tip?: string; at?: string; target?: string; /** A run of the entry before the one that landed. */ earlier?: string } = {}) {
      const base = join(state, 'merge-queue', projectKey(project)), v = now(), run = `mr_${over.id ?? 1}`, tip = over.tip ?? SHA;
      new MergeHistory(base).upsert([{ id: `mq_${over.id ?? 1}`, finalAt: '2026-12-30T10:00:00.000Z', state: 'landed', entry: { branch: 'feat/x', target: over.target ?? 'master', session: over.session ?? session, worktree: over.worktree ?? root,
        approval: over.withoutSpecs ? { withoutSpecs: true } : {}, runs: [...(over.earlier ? [over.earlier] : []), run], landed: { sha: tip, at: over.at ?? '2026-12-30T10:00:00.000Z' } } }] as never);
      put(join(base, 'runs', run, LANDED_DRAFTS_FILE), JSON.stringify({ commit: over.commit ?? tip, drafts: { [DRAFT]: { hash: 'h', promotions: [], pins: { [P]: v.pin }, ...(over.old ? {} : landedWords(new Map([[P, v]]))) } } }));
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
        review: async () => 'current' as const, landings: () => createLandingReader(state) };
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
