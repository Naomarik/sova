// The merge queue settings routes, shared by the writes and actions chunks (loaded after a click) only.
export const mqPath = (projectId: string, tail: string): string => `/api/merge-queue/projects/${encodeURIComponent(projectId)}/${tail}`;
