// Capture only. The caller serializes by checkout and owns the lifetime of its
// temporary store (including cleanup on crash). A baseline holds hashes only.
import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { setImmediate as yieldToHost } from 'node:timers/promises';
import { blobs, commit, common, currentBranch, inGit, list } from './capture-git.mjs';
import { recordsIn } from './layout.mjs';

const DRAFTS = '.sova/spec/drafts';
const limit = 128 * 1024 * 1024;
const hash = data => createHash('sha256').update(data).digest('hex');
const digest = data => hash(JSON.stringify(data));
const inventory = () => Object.create(null);
const below = (path, parent) => path === parent || path.startsWith(`${parent}/`);
const busy = () => new Error('The project changed during capture. Wait for writes to finish and retry.');
const unsafe = path => new Error(`Unsafe review input: ${path}. Use readable regular files, without links or credentials.`);
const secrets = /^(?:\.env(?:\..*)?|\.envrc|auth\.json|credentials(?:\.json)?|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|\.htpasswd|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|secrets?(?:(?:[.-][a-z0-9_-]+)*\.(?:json|ya?ml|toml|ini|conf|cfg|env|txt|properties|xml|enc|age|asc))?|.*\.(?:pem|key|p12|pfx|jks|keystore|kdbx|gpg))$/i;
const privatePath = path => path.split('/').some(x => secrets.test(x) || /^\.(ssh|gnupg|aws|azure|kube|docker|pi|claude|claude\.json|codex|local)$/i.test(x));

// A chat folder can be the user's home. Even explicit activation is not
// authorization to inventory that tree, its ancestors or credential stores.
export function reviewRootAllowed(path) {
  if (!isAbsolute(path)) return false;
  const root = resolve(path), home = resolve(homedir());
  if (dirname(root) === root || privatePath(root) || below(home,root)) return false;
  try { return !below(realpathSync(home),root); } catch { return false; }
}
function checkPath(path) {
  const parts = path.split('/');
  if (/[\\\x00-\x1f\x7f]/.test(path) || parts.some(x => !x || x === '.' || x === '..' || /^\.(git|hg|svn)$/i.test(x))) throw unsafe(path);
}

function directory(path) {
  if (!isAbsolute(path) || realpathSync(path) !== resolve(path) || !lstatSync(path).isDirectory()) throw unsafe('review folder');
  return resolve(path);
}

function file(path, label) {
  const st = lstatSync(path);
  if (!st.isFile() || st.nlink !== 1 || realpathSync(path) !== path) throw unsafe(label);
  if (st.size > limit) throw new Error(`${label} exceeds 128 MiB. Split the file before review.`);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const held = fstatSync(fd);
    if (held.dev !== st.dev || held.ino !== st.ino || !held.isFile() || held.nlink !== 1 || realpathSync(path) !== path) throw unsafe(label);
    const data = Buffer.allocUnsafe(st.size);
    for (let at=0; at<data.length;) {
      const n = readSync(fd,data,at,data.length-at,null);
      if (!n) throw busy();
      at += n;
    }
    const end = fstatSync(fd);
    if (st.size !== end.size || st.ctimeMs !== end.ctimeMs || st.mode !== end.mode) throw busy();
    return {data,mode:end.mode};
  } finally { closeSync(fd); }
}

export function readBlob(store, pin) {
  if (!/^[0-9a-f]{64}$/.test(pin.hash)) throw unsafe('blob name');
  const {data} = file(join(directory(store),pin.hash),'review copy');
  if (pin.size !== data.length || hash(data) !== pin.hash) throw new Error('Damaged review copy. Capture a fresh snapshot.');
  return data;
}

function put(store,pin,data) {
  try { writeFileSync(join(store,pin.hash),data,{flag:'wx',mode:0o400}); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    readBlob(store,pin); // never trust a pre-existing copy by name
  }
}

export function restoreBlob(root,store,pin) {
  if (!pin.oid) return false;
  try {
    blobs(directory(root), [pin.oid], (_,data) => {
      if (data.length !== pin.size || hash(data) !== pin.hash) throw unsafe('previous copy');
      put(directory(store),pin,data);
    });
    return true;
  } catch { return false; }
}

export function materialize(store,files,dest) {
  directory(dirname(dest));
  mkdirSync(dest,{mode:0o700});
  for (const [path,pin] of Object.entries(files)) {
    checkPath(path);
    if (privatePath(path)) throw unsafe(path);
    const out = join(dest,path);
    mkdirSync(dirname(out),{recursive:true,mode:0o700});
    writeFileSync(out, readBlob(store,pin), {flag:'wx',mode:pin.mode & 0o100 ? 0o500 : 0o400});
  }
}

// Fixed host policy only. Never learn exclusions from changed ignore files.
// Tracked or explicitly mapped paths under generated folders are read below.
const generated = path => !below(path,'.sova') && path.split('/').some(x => ['.agent','node_modules','.cache','.venv','__pycache__'].includes(x));
const excluded = path => generated(path) || ['.git','.hg','.svn','.sova/spec/reviews','.sova/spec/.cache'].includes(path);

// Keep skipped names, never bytes or link destinations. A skipped ancestor
// must not turn a mapped file into an apparent deletion. Spec metadata itself
// is mandatory: omitting a link there could hide the mapping or an entire draft.
function coverage() {
  const skipped = new Set(), mapped = new Set();
  function skip(path,link) {
    if (!link && !privatePath(path)) return false;
    if (below(path,'.sova/spec') || path === '.sova') throw unsafe(path);
    skipped.add(path);
    return true;
  }
  function mappings(data) {
    let json;
    try { json = JSON.parse(data); } catch { return; } // graph validation owns malformed declarations
    for (const record of Object.values(recordsIn(json))) {
      if (Array.isArray(record?.code)) for (const p of record.code) if (typeof p === 'string') mapped.add(p);
    }
  }
  function validate(baseline) {
    const omitted = new Set([...skipped,...(baseline?.skipped ?? [])]);
    for (const path of [...mapped,...(baseline?.mapped ?? [])]) {
      if (privatePath(path)) throw unsafe(path);
      let prefix = '';
      for (const part of path.split('/')) {
        prefix = prefix ? `${prefix}/${part}` : part;
        if (omitted.has(prefix)) throw unsafe(path);
      }
    }
    return [...skipped].sort();
  }
  return {mapped,skip,mappings,validate};
}

async function scan(root, prefix, freeze, tracked, seen) {
  const files = inventory(), drafts = [];
  let n = 0;
  function take(abs,path) {
    const {data,mode} = file(abs,path);
    files[path] = {...freeze(data),mode};
    if (below(path,'.sova/spec') && path.endsWith('.json')) seen.mappings(data);
  }
  async function walk(abs,rel) {
    directory(abs);
    const names = readdirSync(abs,{encoding:'buffer'}).map(buf => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf)).sort();
    if (rel === DRAFTS) drafts.push(...names);
    for (const name of names) {
      const path = rel ? `${rel}/${name}` : name;
      if (excluded(path)) continue;
      checkPath(path);
      if (++n % 128 === 0) await yieldToHost();
      const child = join(abs,name);
      const st = lstatSync(child);
      if (seen.skip(path,st.isSymbolicLink())) continue;
      if (st.isDirectory()) await walk(child,path);
      else take(child,path);
    }
  }
  await walk(root,prefix);
  if (!prefix) for (const path of [...new Set([...tracked,...seen.mapped])].sort()) {
    if (!generated(path) || files[path]) continue;
    checkPath(path);
    if (seen.skip(path,false)) continue;
    let abs = root, missing = false;
    for (const part of path.split('/')) {
      abs = join(abs,part);
      const st = lstatSync(abs,{throwIfNoEntry:false});
      if (!st) { missing = true; break; }
      if (st.isSymbolicLink()) { seen.skip(path,true); missing = true; break; }
    }
    if (!missing) take(abs,path);
  }
  return {files,drafts};
}

// Record intermediate reversions separately from the net deliverable. Include
// explicit nulls so that deletion and absence cannot alias an empty file.
function compare(deltas,kind,left,right) {
  if (left === right) return;
  for (const path of [...new Set([...Object.keys(left),...Object.keys(right)])].sort()) {
    const before = Object.hasOwn(left,path) ? left[path] : null;
    const after = Object.hasOwn(right,path) ? right[path] : null;
    if (before?.mode !== after?.mode || before?.hash !== after?.hash) deltas.push({kind,path,before,after});
  }
}

// Starting work files are not retained. Recoverable pins get real bytes from
// the captured trees; never silently present a vanished copy as an empty file.
function historical(files, views) {
  const available = new Set(views.flatMap(view => Object.values(view).map(p => p.hash)));
  const result = inventory();
  for (const [path,pin] of Object.entries(files)) result[path] = available.has(pin.hash) ? pin : {...pin, unavailable:true};
  return result;
}

function context(store) {
  const seen = new Set(), objects = new Map(), trees = new Map(), declarations = new Map();
  let bytes = 0;
  function freeze(data) {
    bytes += data.length;
    const pin = {hash:hash(data),size:data.length};
    if (store && !seen.has(pin.hash)) put(store,pin,data);
    seen.add(pin.hash);
    return pin;
  }
  function tree(inputs,root,sha,index = false) {
    if (!index && !sha) return inventory();
    const listing = trees.get(sha) ?? list(root,sha,checkPath);
    if (sha) trees.set(sha,listing);
    const needed = new Set(), records = new Set(), result = inventory();
    for (const [path,{oid,mode}] of listing) {
      if (inputs.skip(path,mode === 0o120000)) continue;
      if (below(path,'.sova/spec') && path.endsWith('.json')) records.add(oid);
      if (!objects.has(oid) || (records.has(oid) && !declarations.has(oid))) needed.add(oid);
      result[path] = {mode,oid};
    }
    blobs(root,[...needed],(oid,data) => {
      objects.set(oid,freeze(data));
      if (records.has(oid)) declarations.set(oid,data);
    });
    for (const oid of records) inputs.mappings(declarations.get(oid));
    for (const pin of Object.values(result)) Object.assign(pin,objects.get(pin.oid));
    return result;
  }
  return {freeze,tree,bytes:()=>bytes};
}

function baselineDigest(b) {
  return digest([b.root,b.git,b.head,b.target,b.base,b.files,b.index,b.drafts,b.ref,...(b.mapped ? [b.skipped,b.mapped] : [])]);
}

async function capture({root,store,baseline:b,target,candidate:c}, starting) {
  root = directory(root);
  if (b && (b.root !== root || b.digest !== baselineDigest(b))) throw new Error('The starting inventory is damaged or belongs to another checkout. Recover it before review.');
  const repo = c?.root ? directory(c.root) : root;
  if (!reviewRootAllowed(root) || (repo !== root && !reviewRootAllowed(repo))) throw unsafe('project folder');
  if (!starting) {
    if (!isAbsolute(store) || below(resolve(store),root) || below(resolve(store),repo)) throw unsafe('private review storage');
    mkdirSync(store,{recursive:true,mode:0o700});
    store = directory(store);
  }
  const ctx = context(starting ? null : store);
  async function pass() {
    const inputs = coverage();
    const tree = (sha,index) => ctx.tree(inputs,repo,sha,index);
    const git = inGit(repo);
    if (!git && (c || b?.git)) throw new Error('Git history disappeared. Restore the project checkout.');
    const source = git ? commit(repo,c?.head ?? 'HEAD',!!c) : null;
    const head = c ? commit(repo,c.tip,true) : source;
    const ref = git && !c ? currentBranch(repo) : null;
    const onTarget = ref && (ref === target || ref === `refs/heads/${target}`);
    const to = c ? commit(repo,c.target,true) : git && target && !onTarget ? commit(repo,target) : b ? b.target : head;
    const base = common(repo,source,to);
    const index = git && !c ? tree(null,true) : inventory();
    const branch = tree(source), tip = head === source ? branch : tree(head);
    const tracked = new Set([...Object.keys(branch),...Object.keys(index),...Object.keys(b?.files ?? {})]);
    let files, drafts;
    if (c) {
      files = Object.assign(inventory(),tip);
      const dir = c.draftsDir ?? join(root,DRAFTS);
      if (lstatSync(dir,{throwIfNoEntry:false})) {
        const overlay = await scan(directory(dir),DRAFTS,ctx.freeze,[],inputs);
        for (const path of Object.keys(files)) if (below(path,DRAFTS)) delete files[path];
        Object.assign(files,overlay.files);
        drafts = overlay.drafts;
      } else {
        if (c.draftsDir) throw new Error('Missing pinned drafts. Restore the approved copy.');
        for (const path of Object.keys(branch)) if (below(path,DRAFTS)) files[path] = branch[path];
        drafts = [...new Set(Object.keys(files).filter(p => below(p,DRAFTS)).map(p => p.split('/')[3]))].sort();
      }
    } else ({files,drafts} = await scan(root,'',ctx.freeze,tracked,inputs));
    for (const [path,pin] of Object.entries(files)) {
      if (index[path]?.hash === pin.hash) pin.oid = index[path].oid;
    }
    const boundary = {root,git,head,target:to,base,index,files,drafts,ref};
    if (starting) {
      const start = {...boundary,skipped:inputs.validate(),mapped:[...inputs.mapped].sort()};
      return {...start,digest:baselineDigest(start)};
    }
    // Missing history is not a delta from an empty project.
    const hasOrigin = git ? !!(base || b?.head) : !!b;
    const old = git ? tree(base ?? b?.head) : historical(b?.files ?? {},[files]);
    const targetFiles = git ? tree(to) : old;
    const deltas = [];
    if (git) {
      if (b?.git) {
        const start = tree(b.head);
        const views = [files,index,branch,tip,start,old,targetFiles];
        const initial = historical(b.index,views);
        compare(deltas,'initial-index',start,initial);
        compare(deltas,'initial-work',initial,historical(b.files,views));
        compare(deltas,'committed',start,branch);
        if (b.base) compare(deltas,'lineage',tree(b.base),old);
      }
      if (hasOrigin) compare(deltas,'branch',old,branch);
      if (base && to) compare(deltas,'target-change',old,targetFiles);
      if (c) {
        compare(deltas,'target',targetFiles,tip);
        compare(deltas,'resolution',branch,tip);
      } else {
        compare(deltas,'staged',branch,index);
        compare(deltas,'unstaged',index,files);
      }
    }
    if (hasOrigin) compare(deltas,'net',old,c ? tip : files);
    const skipped = inputs.validate(b);
    return {...boundary,skipped,old,targetFiles,hasOrigin,deltas,digest:digest([baselineDigest(boundary),b?.digest,source,hasOrigin,deltas,skipped])};
  }
  let last;
  for (let i=0;i<4;i++) {
    try {
      const next = await pass();
      if (last === next.digest) return starting ? next : {...next,bytesHashed:ctx.bytes()};
      last = next.digest;
    } catch (error) {
      if (error.code !== 'ENOENT' && error.message !== busy().message) throw error;
      last = null;
    }
    await yieldToHost();
  }
  throw busy();
}

export const captureBaseline = options => capture(options,true);
export const captureSnapshot = options => capture(options,false);
