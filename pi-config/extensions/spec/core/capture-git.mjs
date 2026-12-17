// Read-only plumbing. No status, diff, checkout, attributes or protocol helpers.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join, relative } from 'node:path';

const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const limit = 128 * 1024 * 1024;
const decode = buf => new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(buf);

function run(root, args, input, allowMissing = false) {
  const {status, error, stdout} = spawnSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args], {
    cwd:root, input, maxBuffer:limit + 1024, timeout:30000,
    env:{PATH:process.env.PATH, GIT_CEILING_DIRECTORIES:process.env.GIT_CEILING_DIRECTORIES, LC_ALL:'C', GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null',
      GIT_OPTIONAL_LOCKS:'0', GIT_NO_LAZY_FETCH:'1', GIT_ALLOW_PROTOCOL:'', GIT_TERMINAL_PROMPT:'0'},
  });
  if (allowMissing && status === 1) return null;
  if (error || status !== 0) throw new Error(`Git ${args[0]} could not read the project completely. Check the checkout and its history, then retry.`);
  return stdout;
}

// An enclosing repo (even one ignoring this entire project) must never narrow
// the filesystem walk. Missing Git is normal only outside a Git checkout.
export function inGit(root) {
  let dir = root;
  while (true) {
    const marker = lstatSync(join(dir,'.git'), {throwIfNoEntry:false});
    if (marker) {
      if (marker.isSymbolicLink()) throw new Error('Unsafe .git link. Use a regular checkout.');
      const top = realpathSync(decode(run(root,['rev-parse','--show-toplevel'])).replace(/\n$/, ''));
      if (top !== dir || relative(top,root).split('/').includes('..')) throw new Error('Git checkout mismatch. Reattach this project.');
      return true;
    }
    if (dir === dirname(dir) || process.env.GIT_CEILING_DIRECTORIES?.split(delimiter).includes(dirname(dir))) return false;
    dir = dirname(dir);
  }
}

export function commit(root, ref, exact = false) {
  if (!ref || (exact && !oidPattern.test(ref))) throw new Error('Pin a complete commit ID and retry.');
  const out = run(root, ['rev-parse','--quiet','--verify','--end-of-options',`${ref}^{commit}`], undefined, ref === 'HEAD' && !exact);
  if (!out) {
    const sym = decode(run(root,['symbolic-ref','HEAD'])).trim();
    if (run(root,['show-ref','--verify','--quiet',sym],undefined,true) === null) return null;
    throw new Error('Cannot resolve HEAD. Restore the repository history.');
  }
  const sha = decode(out).trim();
  if (!oidPattern.test(sha) || (exact && sha !== ref)) throw new Error('The commit does not match the pinned revision. Refresh the candidate.');
  return sha;
}

export function currentBranch(root) {
  const out = run(root, ['symbolic-ref','--quiet','HEAD'], undefined, true);
  return out ? decode(out).trim() : null;
}

export function common(root, head, target) {
  if (!head || !target) return null;
  if (target === head) return head;
  const bases = run(root, ['merge-base','--all',head,target], undefined, true);
  const sha = bases && decode(bases).trim();
  return sha && oidPattern.test(sha) ? sha : null;
}

// Pathnames are relative to the authorized subtree, not repository root.
export function list(root, revision, checkPath) {
  const output = decode(run(root, revision ? ['ls-tree','-rz',revision,'--','.'] : ['ls-files','--stage','-z','--','.']));
  const entries = output.split('\0');
  if (entries.pop() !== '') throw new Error('Incomplete Git file listing. Refresh the checkout.');
  const result = new Map();
  for (const line of entries) {
    const split = line.indexOf('\t'), path = line.slice(split+1);
    const [mode, kind, stage] = line.slice(0, split).split(' ');
    const oid = revision ? stage : kind;
    checkPath(path);
    if (!revision && stage !== '0') throw new Error(`Unmerged index at ${path}. Resolve conflicts and retry.`);
    if (split < 1 || !oidPattern.test(oid) || (revision && kind !== 'blob') || !['100644','100755','120000'].includes(mode) || result.has(path)) {
      throw new Error(`Unsupported Git entry: ${path}. Resolve gitlinks or malformed paths and retry.`);
    }
    result.set(path, {mode:parseInt(mode,8),oid});
  }
  return result;
}

// Split at both a count and byte bound. Unlike a series of `git show`s, this
// scales with bytes, not processes per path. Verify the blob framing and ID.
export function blobs(root, pending, accept) {
  for (let i=0; i<pending.length; i+=512) {
    const ids = pending.slice(i,i+512);
    if (ids.some(id => !oidPattern.test(id))) throw new Error('Invalid Git object ID. Refresh the snapshot.');
    const sizes = decode(run(root, ['cat-file','--batch-check'], ids.join('\n')+'\n')).split('\n');
    if (sizes.pop() !== '' || sizes.length !== ids.length) throw new Error('Incomplete Git object listing. Restore the checkout.');
    let start = 0;
    while (start < ids.length) {
      let end = start, length = 0;
      while (end < ids.length) {
        const [oid,type,count] = sizes[end].split(' '), size = Number(count);
        if (oid !== ids[end] || type !== 'blob' || !Number.isSafeInteger(size) || size < 0 || size > limit) {
          throw new Error(`Missing or oversized Git object ${ids[end]}. Restore it or split files over 128 MiB.`);
        }
        if (end > start && length + size > 16*1024*1024) break;
        length += size;
        end++;
      }
      const buf = run(root,['cat-file','--batch'], ids.slice(start,end).join('\n')+'\n');
      let offset = 0;
      for (let j=start;j<end;j++) {
        const oid = ids[j], header = sizes[j]+'\n', size = Number(sizes[j].split(' ')[2]);
        if (buf.toString('ascii',offset,offset+header.length) !== header) throw new Error(`Invalid blob ${oid}. Restore the checkout.`);
        offset += header.length;
        const data = buf.subarray(offset,offset+size);
        offset += size;
        const hash = createHash(oid.length === 40 ? 'sha1' : 'sha256').update(`blob ${size}\0`).update(data).digest('hex');
        if (buf[offset++] !== 10 || hash !== oid) throw new Error(`Corrupt blob ${oid}. Restore the checkout.`);
        accept(oid,data);
      }
      if (offset !== buf.length) throw new Error('Unexpected Git object data. Restore the checkout.');
      start = end;
    }
  }
}
