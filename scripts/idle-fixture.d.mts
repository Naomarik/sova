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
  chatHomes: string;
  stateRoot: string;
}

export function buildIdleFixture(opts: IdleFixtureOptions): IdleFixture;

export function seedAdoptedBuilds(o: {
  api: (method: string, path: string, body?: unknown) => Promise<any>;
  root: string;
  projectId: string;
  count?: number;
  padBytes?: number;
  seed?: number;
}): Promise<{ started: number; adopted: number }>;
