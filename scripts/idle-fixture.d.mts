export interface IdleFixtureOptions {
  agentDir: string;
  chatHomes: string;
  work: string;
  sessions?: number;
  legacyShare?: number;
  archivedShare?: number;
  jobs?: number;
  jobChats?: number;
  repos?: number;
  worktrees?: number;
  mergedUnpushed?: number;
  bigSessions?: number;
  bigBytes?: number;
  seed?: number;
  now?: number;
}

export interface IdleFixture {
  /** The repositories' roots, to register as projects (POST /api/projects {root}). */
  repos: string[];
  worktrees: number;
  mergedUnpushed: number;
  sessions: number;
  homed: number;
  legacy: number;
  transcriptBytes: number;
  jobs: number;
  /** Tour jobs whose chat has no owner record and no transcript (the deleted-chat tour sweep's stuck case). */
  tourOrphans: number;
  chatHomes: string;
  stateRoot: string;
}

export function buildIdleFixture(opts: IdleFixtureOptions): IdleFixture;
