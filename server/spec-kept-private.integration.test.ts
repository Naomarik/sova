// What is kept of a draft, in an older chat's own file or in its work's record, is this chat's and nobody else's: no transcript, list or share answer has a word of it, and
// a relayed request (another computer asking for this chat) gets none of it either (§app.subagents-pane/spec-tab-kept).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { scratchRoot } from './test-scratch';

const root = scratchRoot('spec-kept-private-');
after(() => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(root, 'agent');
process.env.SOVA_CHAT_HOMES = join(root, 'homes');
process.env.SOVA_SHARE_DIST = join(root, 'dist-share');
for (const dir of ['agent/sessions/--p--', 'agent/sessions/live', 'dist-share', 'p']) mkdirSync(join(root, dir), { recursive: true });
writeFileSync(join(root, 'dist-share/index.html'), '<!doctype html><title>Shared</title>');

const SID = '019a0000-0000-7000-8000-00000000abcd', SECRET = 'PLUMWORD', SAID = 'What did we agree on?';
const FILE = join(root, 'agent/sessions/--p--', `2026-12-01T00-00-00-000Z_${SID}.jsonl`);
const T = '2026-12-01T00:00:00.000Z';
const kept = { v: 1, root: join(root, 'gone'), draft: 'views', at: Date.parse(T), list: { hash: 'a'.repeat(64), text: `- A1. You said (ab12cd34): "${SECRET}".` }, beside: { firstWording: true, division: true, reports: 2, check: true },
  // The titles of its promises are words of the draft's too.
  rows: [{ id: '§page/plumword', title: `${SECRET} in a title`, change: 'added', words: 'b'.repeat(64) }] };
const lines = (keeps: boolean) => [
  { type: 'session', version: 3, id: SID, timestamp: T, cwd: join(root, 'p') },
  { type: 'message', id: 'u1', parentId: null, timestamp: T, message: { role: 'user', content: [{ type: 'text', text: SAID }] } },
  ...(keeps ? [{ type: 'custom', id: 'k1', parentId: 'u1', timestamp: T, customType: 'sova-spec-kept', data: kept }] : []),
  { type: 'message', id: 'a1', parentId: keeps ? 'k1' : 'u1', timestamp: T, message: { role: 'assistant', content: [{ type: 'text', text: 'Blue paper.' }], stopReason: 'stop' } },
].map(l => JSON.stringify(l)).join('\n') + '\n';
const write = (keeps: boolean) => writeFileSync(FILE, lines(keeps));
write(true);

const { buildApp } = await import('./app');
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { registerSessionSpecRoutes } = await import('./session-spec-routes');
const { RELAYED_HEADER } = await import('./mesh/proxy');
const { pageHeaders } = await import('./testing/page');
const { createShareApp } = await import('./share/routes');
const { stopSessionShareLive } = await import('./share/session-live');
after(() => stopSessionShareLive());
const { SPEC_KEPT } = await import('./harness/state-kinds');
const { readBranch } = await import('./harness/pi/reader');
const { stateView } = await import('./harness/state-view');
// The same words in the record of a piece of work of this chat, which the server keeps apart from the chat's file.
const { store } = await import('./spec-work/works');
const { keptDraft, worksOf } = await import('./spec-work');
const by = { role: 'chat' as const, session: SID, chat: SID, name: 'Chat' }, place = { draft: 'views', made: T };
await store.locked(['wk_private'], () => {
  store.append('wk_private', { kind: 'snapshot', root: kept.root, list: { hash: 'a'.repeat(64), text: kept.list.text } }, by, place);
  return store.append('wk_private', { kind: 'result', root: kept.root, items: [{ said: 'stopped', line: 'A1', question: `${SECRET}?` }] }, by, place);
});
assert.deepEqual((await worksOf(SID, [])).map(w => w.work), ['wk_private']);
assert.match(JSON.stringify(await keptDraft('wk_private', kept.root)), new RegExp(SECRET));
assert.equal(stateView(await readBranch(FILE)).list(SPEC_KEPT)[0]?.data.rows?.length, 1, 'the record these tests look for is there');

test('no route that answers about a chat or its transcript says a word of it, to this page or to a relayed one', async () => {
  const ask = new URLSearchParams({ path: FILE, session: SID, sessionId: SID, id: SID, ids: 'k1', entry: 'k1', q: SECRET, query: SECRET });
  const urls = [...new Set(app.routes.filter(r => r.method === 'GET' && !r.path.includes('*') && /^\/api\/(sessions?|transcript|search|session-)/.test(r.path)).map(r => r.path.replace(/:\w+/g, SID)))];
  for (const more of ['', '&tail=1', '&view=light', '&wire=2', '&wire=2&view=light', '&from=k1', '&before=a1']) urls.push(`/api/transcript?path=${encodeURIComponent(FILE)}${more}`);
  assert.ok(urls.includes('/api/sessions') && urls.includes('/api/transcript/tool') && urls.length > 20, `${urls.length} routes`);
  let heard = 0;
  for (const relayed of [false, true]) for (const url of urls) {
    if (!relayed && url === '/api/sessions/spec') continue; // the Spec tab itself, on this device
    const headers = { ...pageHeaders(), ...(relayed ? { [RELAYED_HEADER]: '1' } : {}) };
    const r = await Promise.race([app.request(url.includes('?') ? url : `${url}?${ask}`, { headers }), new Promise<undefined>(done => setTimeout(done, 5000))]);
    if (!r || r.headers.get('content-type')?.includes('event-stream')) { void r?.body?.cancel(); continue; }
    const body = await r.text();
    assert.ok(!body.replaceAll(encodeURIComponent(SECRET), '').includes(SECRET) && !body.includes('plumword'), `${relayed ? 'relayed ' : ''}${url}`);
    if (body.includes(SAID)) heard++;
  }
  assert.ok(heard >= 10, `the chat's own words did come back (${heard})`);
});

test('its transcript is the same, byte for byte, as without the record: no row, no unrecognized entry', async () => {
  const read = async () => (await app.request(`/api/transcript?path=${encodeURIComponent(FILE)}&wire=2`)).text();
  const with_ = await read();
  write(false);
  const without = await read();
  write(true);
  assert.equal(with_, without);
});

test('a public share of the chat, snapshot or live, has none of it', async () => {
  const op = async (path: string, body?: unknown) => (await app.request(path, { method: body ? 'POST' : 'GET', headers: { ...pageHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
  const preview = await op(`/api/session-shares/preview?session=${SID}`);
  assert.ok(JSON.stringify(preview).includes(SAID) && !JSON.stringify(preview).includes(SECRET));
  const shared = createShareApp();
  for (const mode of ['snapshot', 'live']) {
    const minted = await op('/api/session-shares', { sessionId: SID, title: 'Review', mode, ...(mode === 'snapshot' ? { cut: preview.cut } : {}), expiresInDays: 30, recipients: ['Ana'], anyone: false });
    const token = minted.links[0].link.split('/s/')[1];
    const seen = await (await shared.request(`/api/s/${token}`)).text();
    assert.ok(seen.includes(SAID) && !seen.includes(SECRET) && !seen.includes('plumword'), mode);
  }
});

test('the tab reads it on this device only, and reading writes nothing', async () => {
  const { Hono } = await import('hono');
  const own = new Hono();
  registerSessionSpecRoutes(own);
  const before = readFileSync(FILE);
  const url = `/api/sessions/spec?path=${encodeURIComponent(FILE)}`;
  const here = await (await own.request(url)).json() as { read: string; needs: { text?: string }[] };
  assert.deepEqual([here.read, here.needs.map(n => n.text)], ['ok', [`${SECRET}?`]], 'what the record holds is shown here');
  assert.ok(readFileSync(FILE).equals(before));
  const relayed = await (await own.request(url, { headers: { [RELAYED_HEADER]: '1' } })).text();
  assert.ok(!relayed.includes('views') && !relayed.includes(SECRET) && !relayed.includes('plumword'));
});
