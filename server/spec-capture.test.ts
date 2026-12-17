import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { captureBaseline, captureSnapshot, materialize, readBlob, restoreBlob } from '../pi-config/extensions/spec/core/capture.mjs';
import { scratchRoot } from './test-scratch';

function setup(t: TestContext) {
  const scratch = scratchRoot('spec-capture-');
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const root = join(scratch,'project'), store = join(scratch,'store');
  mkdirSync(root);
  function write(path:string, body:string) {
    const file = join(root,path);
    mkdirSync(dirname(file), {recursive:true});
    writeFileSync(file,body);
    return file;
  }
  const git = (...args:string[]) => execFileSync('git', ['-c','user.name=Example','-c','user.email=example@example.test',...args], {cwd:root,encoding:'utf8'}).trim();
  function commit() {
    git('add','-A');
    git('commit','-qm','change');
    return git('rev-parse','HEAD');
  }
  return { root, store, scratch, write, git, commit };
}

test('No Git, no anchor: inventory ignored drafts and malformed names without manufacturing deltas', async t => {
  const f = setup(t);
  f.write('.sova/project.json','{}');
  f.write('.sova/spec/drafts/My.Draft/spec/manifest.json','{}');
  f.write('.sova/spec/drafts/.gitignore','*');
  mkdirSync(join(f.root,'.sova/spec/drafts/orphan'));
  const s = await captureSnapshot(f);
  assert.equal(s.hasOrigin,false);
  assert.deepEqual(s.drafts,['.gitignore','My.Draft','orphan']);
  assert.deepEqual(s.deltas,[]);
  assert.deepEqual(Object.keys(s.files),['.sova/project.json','.sova/spec/drafts/.gitignore','.sova/spec/drafts/My.Draft/spec/manifest.json']);
  assert.ok(s.bytesHashed >= 10);
});

test('No Git: pins mode, content and absence; the reviewer can read only the frozen version through ABA', async t => {
  const f = setup(t);
  const src = f.write('src','aaa');
  f.write('old','old');
  const baseline = await captureBaseline(f);
  assert.ok(!existsSync(f.store),'starting inventory must not retain project copies');
  const before = statSync(src);
  f.write('src','bbb');
  utimesSync(src,before.atime,before.mtime);
  renameSync(join(f.root,'old'),join(f.root,'new'));
  const s = await captureSnapshot({...f,baseline});
  assert.equal(s.hasOrigin,true);
  assert.deepEqual(s.deltas.map(x=>x.path),['new','old','src']);
  assert.equal(s.deltas[1]?.after,null);
  f.write('src','ccc');
  const dest = join(f.scratch,'private');
  materialize(f.store,s.files,dest);
  assert.equal(readFileSync(join(dest,'src'),'utf8'),'bbb');
  f.write('src','bbb');
  assert.equal((await captureSnapshot({...f,baseline})).digest,s.digest);
  chmodSync(src,0o755);
  assert.notEqual((await captureSnapshot({...f,baseline})).digest,s.digest);
  const srcPin = s.files.src;
  assert.ok(srcPin);
  const blob = join(f.store,srcPin.hash);
  chmodSync(blob,0o600);
  writeFileSync(blob,'ccc');
  assert.throws(()=>readBlob(f.store,srcPin),/Damaged/);
});

test('Git: preexisting dirt, staged reversal, hidden work bytes, rename with edit, ignored paths and pinned start on main', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  for (const path of ['dirty','a','b','rename']) f.write(path,path);
  const base = f.commit();
  f.write('dirty','before');
  const baseline = await captureBaseline(f);
  f.write('dirty','dirty');
  renameSync(join(f.root,'rename'), join(f.root,'renamed'));
  f.write('renamed','edited');
  f.commit();
  f.write('a','staged');
  f.git('add','a');
  f.write('a','a');
  f.git('update-index','--assume-unchanged','b');
  f.write('b','edited');
  f.write('.gitignore','hidden\n');
  f.write('hidden','still here');
  const s = await captureSnapshot({...f,baseline,target:'main'});
  assert.equal(s.base,base);
  const paths = (kind:string) => s.deltas.filter(x=>x.kind === kind).map(x=>x.path);
  assert.deepEqual(paths('initial-work'),['dirty']);
  assert.deepEqual(paths('staged'),['a']);
  assert.deepEqual(paths('unstaged'),['.gitignore','a','b','hidden']);
  assert.deepEqual(paths('net'),['.gitignore','b','hidden','rename','renamed']);
  const old = s.old.rename;
  assert.ok(old);
  assert.equal(readBlob(f.store,old).toString(),'rename');
  rmSync(join(f.store,old.hash));
  assert.ok(restoreBlob(f.root,f.store,old));
  assert.equal(readBlob(f.store,old).toString(),'rename');
});

test('Candidate reads the immutable tip against both parents, never the live work files', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('file','target');
  const target = f.commit(), baseline = await captureBaseline(f);
  f.write('file','branch');
  const head = f.commit();
  f.write('file','resolved');
  const tip = f.commit();
  f.write('file','not approved');
  const s = await captureSnapshot({...f,baseline,candidate:{target,head,tip}});
  assert.ok(s.files.file);
  assert.equal(readBlob(f.store,s.files.file).toString(),'resolved');
  for (const [kind,text] of [['target','target'],['resolution','branch']]) {
    const delta = s.deltas.find(x=>x.kind === kind)!;
    assert.equal(readBlob(f.store,delta.before!).toString(),text);
  }
  await assert.rejects(captureSnapshot({...f,baseline,candidate:{target,head,tip:'HEAD'}}),/commit ID/);
});

test('Target-only changes remain distinguishable from branch work', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('shared','first');
  const head = f.commit(), baseline = await captureBaseline(f);
  f.write('shared','target edit');
  const target = f.commit();
  const s = await captureSnapshot({...f,baseline,candidate:{target,head,tip:head}});
  assert.deepEqual(s.deltas.filter(x=>x.kind === 'target-change').map(x=>x.path),['shared']);
  assert.equal(s.deltas.some(x=>x.kind === 'branch'),false);
});

test('A missing merge base records only known changes', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('unknown','same');
  f.write('changed','old');
  f.commit();
  const target = f.git('commit-tree','HEAD^{tree}','-m','independent');
  f.write('changed','new');
  const s = await captureSnapshot({...f,target});
  assert.equal(s.hasOrigin,false);
  assert.equal(s.base,null);
  assert.deepEqual(s.deltas.map(x=>x.path),['changed']);
});

test('An enclosing ignore cannot hide the project or pull sibling work into scope', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('.gitignore','sub/\n');
  f.write('sibling','not relevant');
  f.commit();
  const root = join(f.root,'sub');
  f.write('sub/entry','ignored');
  const s = await captureSnapshot({...f,root});
  assert.deepEqual(Object.keys(s.files),['entry']);
  assert.deepEqual(Object.keys(s.index),[]);
  assert.deepEqual(Object.keys(s.old),[]);
});

test('Refuse an unmerged index or a gitlink rather than reading only the working file', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('file','root');
  const head = f.commit();
  const oid = f.git('rev-parse','HEAD:file');
  f.git('update-index','--force-remove','file');
  execFileSync('git',['update-index','--index-info'], {cwd:f.root,input:`100644 ${oid} 1\tfile\n`});
  await assert.rejects(captureSnapshot(f),/Unmerged index.*file/);
  f.git('add','file');
  f.git('update-index','--add','--cacheinfo',`160000,${head},linked`);
  await assert.rejects(captureSnapshot(f),/Unsupported Git entry.*linked/);
});

test('An unsafe destination or missing private copy cannot yield a complete snapshot', async t => {
  const f = setup(t);
  f.write('file','safe');
  const s = await captureSnapshot(f);
  const pin = s.files.file;
  assert.ok(pin);
  assert.throws(()=>materialize(f.store,{'../escape':pin},join(f.scratch,'review')),/Unsafe/);
  rmSync(join(f.store,pin.hash));
  assert.throws(()=>readBlob(f.store,pin));
  await assert.rejects(captureSnapshot({...f,store:join(f.root,'private')}),/Unsafe/);
});

test('No Git: a skipped file cannot pass as absent for an old or a new mapping', async t => {
  const f = setup(t);
  const path = f.write('src','safe');
  const declare = () => f.write('.sova/spec/claims/a.json',JSON.stringify({a:{code:['src']}}));
  const claim = declare();
  const mapped = await captureBaseline(f);
  rmSync(claim);
  rmSync(path);
  symlinkSync('missing',path);
  await assert.rejects(captureSnapshot({...f,baseline:mapped}),/Unsafe.*src/);
  const skipped = await captureBaseline(f);
  rmSync(path);
  f.write('src','new');
  declare();
  await assert.rejects(captureSnapshot({...f,baseline:skipped}),/Unsafe.*src/);
});

test('Private folders stop traversal at their name even inside an explicit no-Git project', async t => {
  const f = setup(t);
  const dirs = ['.claude', '.codex', '.local', '.pi', '.ssh'];
  for (const dir of dirs) f.write(`${dir}/agent/private`, 'not for review');
  f.write('.claude.json', 'not for review');
  f.write('project', 'public');
  const baseline = await captureBaseline(f);
  assert.deepEqual(baseline.skipped, [...dirs, '.claude.json'].sort());
  assert.deepEqual(Object.keys(baseline.files), ['project']);
  await assert.rejects(captureBaseline({ ...f, root: join(f.root, '.pi/agent') }), /Unsafe/);
  f.write('.sova/spec/claims/a.json', JSON.stringify({ a: { code: ['.claude/rules'] } }));
  await assert.rejects(captureSnapshot({ ...f, baseline }), /Unsafe.*\.claude/);
});

test('Private files and links are listed but never copied; mappings cannot rely on skipped inputs', async t => {
  const f = setup(t);
  f.git('init','-q','-b','main');
  f.write('.gitignore','.env\n');
  f.write('.env','ignored');
  f.write('.env.example','example');
  f.write('.npmrc','tracked');
  symlinkSync('missing',join(f.root,'link'));
  const head = f.commit();
  const candidate = {head,tip:head,target:head};
  const baseline = await captureBaseline(f);
  assert.deepEqual(baseline.skipped,['.env','.env.example','.npmrc','link']);
  const live = await captureSnapshot({...f,baseline});
  const delivery = await captureSnapshot({...f,baseline,candidate});
  assert.deepEqual(live.skipped,baseline.skipped);
  assert.deepEqual(delivery.skipped,['.env.example','.npmrc','link']);
  for (const s of [live,delivery]) {
    for (const files of [s.files,s.old,s.targetFiles]) assert.deepEqual(Object.keys(files),['.gitignore']);
    assert.deepEqual(s.deltas,[]);
  }
  for (const path of ['.env','.env.example','.npmrc','link','link/file']) {
    f.write('.sova/spec/drafts/change/spec/claims/a.json',JSON.stringify({claims:{a:{code:[path]}}}));
    for (const attempt of [() => captureBaseline(f), () => captureSnapshot({...f,candidate})]) {
      await assert.rejects(attempt(),(e: Error) => e.message.includes(`Unsafe review input: ${path}.`));
    }
  }
  rmSync(join(f.root,'.sova'),{recursive:true});
  f.write('.sova/spec/claims/a.json',JSON.stringify({a:{code:['link/child']}}));
  const tip = f.commit();
  await assert.rejects(captureSnapshot({...f,candidate:{...candidate,tip}}),/Unsafe.*link\/child/);
});
