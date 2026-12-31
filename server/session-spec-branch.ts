// Which branch a spec root has checked out, read from its HEAD without running git: the tab only looks.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { SessionSpecGroup } from '../shared/session-spec';
import { gitDirOfTree } from './worktrees';

/** `recorded`: the branch the chat's worktree record names, which is all that is left once the folder is gone. */
export function branchFacts(root: string, recorded?: string): Pick<SessionSpecGroup, 'branch' | 'detached' | 'gone'> {
  if (!existsSync(root)) return { gone: true, ...(recorded ? { branch: recorded } : {}) };
  for (let dir = root; ; dir = dirname(dir)) {
    const gitDir = gitDirOfTree(dir);
    if (gitDir) {
      let head = '';
      try { head = readFileSync(join(gitDir, 'HEAD'), 'utf8').trim(); } catch { return {}; }
      if (/^[0-9a-f]{40,64}$/.test(head)) return { detached: true };
      const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1];
      // A reftable repository keeps this placeholder here and its real HEAD elsewhere.
      return branch && branch !== '.invalid' ? { branch } : {};
    }
    if (dirname(dir) === dir) return {};
  }
}
