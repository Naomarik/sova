// Types for places.mjs (scripts/extension-check.test.ts and extension-check.integration.test.ts import it).
export interface Look { files: number; bytes: number; ms: number }
export const LOOK: Look;
/** What `mayStart` looked through, for `checkProgram` and `checkLanding` to copy. */
export interface Looked { folder: string; names: string[]; entries: { rel: string; kind: "file" | "folder" | "link" | "closed"; size?: number; sig?: string; to?: string }[] }
export function mayStart(folder: string, limits?: Look, project?: boolean): Promise<{ copy: Looked | null; reasons: string[] }>;
