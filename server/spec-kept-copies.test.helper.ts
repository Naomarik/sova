// What a chat saved of its drafts at a turn's end before a piece of work had a record of its own, for tests of such chats.
// Only what the reader needs (migrations/spec-kept-copies): the rows always whole, no second look at a half-deleted folder.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { keptWorks } from '../migrations/spec-kept-copies/index';
import { canonical } from '../pi-config/extensions/worktrees/state.ts';
import type { StateView } from '../shared/harness';
import { SPEC_HISTORY, WORKTREES, type SpecKeptData } from './harness/state-kinds';
import { listChats } from './session-spec-work';
import { draftRows } from './spec-draft-rows';
import { copyOf, draftMade, ownDraft, trackedRoot } from './spec-kept';

const names = (dir: string) => (existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir) : []);
const filled = (file: string) => existsSync(file) && statSync(file).size > 0;
export function copiesToSave(chat: { session: string; cwd: string; state: StateView }): SpecKeptData[] {
  const set = chat.state.latest(WORKTREES)?.data, history = chat.state.list(SPEC_HISTORY).map(r => r.data), out: SpecKeptData[] = [];
  const roots = new Set([chat.cwd, ...(set?.trees ?? []).filter(t => t.status !== 'dropped').map(t => t.path), ...history.map(e => e.root)].map(canonical));
  for (const root of roots) for (const draft of names(join(root, '.sova/spec/drafts'))) {
    const dir = join(root, '.sova/spec/drafts', draft), file = join(dir, 'agreed.md');
    if (!filled(file) || !readFileSync(file, 'utf8').trim()) continue;
    const text = readFileSync(file, 'utf8'), made = draftMade(dir), copies = keptWorks(chat.state).filter(k => k.root === root && k.draft === draft);
    const had = made === undefined ? copies.at(-1) : copyOf(copies, made), hash = createHash('sha256').update(text).digest('hex');
    if (!ownDraft({ tracked: trackedRoot(set, root), chats: listChats(text), session: chat.session, made, copy: !!had, touches: history.flatMap(e => e.root === root && e.draft === draft ? [e.at] : []) })) continue;
    const reports = names(join(dir, 'reports')), check = join(dir, 'reports/check.md');
    const beside = { firstWording: names(join(dir, 'first-wording')).length > 0, division: filled(join(dir, 'reports/division.md')), reports: reports.filter(n => n.endsWith('.md') && n !== 'division.md' && n !== 'check.md').length,
      check: filled(check), ...(filled(check) ? { checkAt: Math.floor(statSync(check).mtimeMs) } : {}) };
    const read = draftRows(root, draft), rows = read.rows.map(({ id, title, change, words }) => ({ id, title, change, words })) as NonNullable<SpecKeptData['rows']>;
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), moved = !read.problems.length && !same(rows, had?.rows);
    if (had?.list.hash === hash && same(beside, had.beside) && !moved) continue;
    out.push({ v: 1, root, draft, ...(made === undefined ? {} : { made }), at: Date.now(), ...(had?.list.hash === hash ? {} : { list: { hash, text } }), beside, ...(moved ? { rows } : {}) });
  }
  return out;
}
