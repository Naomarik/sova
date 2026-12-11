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
  /** Plain chats not archived (up to 20), for startHeartbeats. */
  liveCandidates: { id: string; file: string; cwd: string }[];
  worktrees: number;
  mergedUnpushed: number;
  sessions: number;
  homed: number;
  legacy: number;
  transcriptBytes: number;
  jobs: number;
  /** Tour jobs whose chat has no owner record and no transcript (the deleted-chat tour sweep's stuck case). */
  tourOrphans: number;
  /** Chats with a recorded tour owner (each a transcript the sweep's pass reads the record of). */
  tourOwners: number;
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

export function startHeartbeats(o: { agentDir: string; sessions: { id: string; file: string; cwd: string }[]; everyMs?: number }): { stop(): void };
