// The POSTs that only read, so they start no session listing afresh (§app.session-list/listing-reuse): the middleware
// in server/app.ts bumps the list generation before and after every other non-GET request. Imports nothing heavy.

import { TIME_SPENT_REPORT_ROUTE } from "../shared/time-spent";

/**
 * The project verbs that only read (a page's status polls: the Merge Queue, Releases and Deploy tabs, a project's
 * Running Copies), all through POST /api/project-services/:verb. What one of them still changes it says in its
 * result's `changed`, and its route bumps the list once it answered then (release.status reconciles a release).
 */
export const READ_ONLY_VERBS: ReadonlySet<string> = new Set([
  "status",
  "logs",
  "doctor",
  "merge.status",
  "merge.logs",
  "merge.events",
  "merge.history",
  "merge.live",
  "release.status",
  "release.logs",
  "deploy.status",
  "deploy.logs",
  "deploy.check",
]);

/**
 * A POST that only reads: a project verb in READ_ONLY_VERBS, by the verb itself, never the path's prefix (up, apply and
 * merge.add go through the same route), and a window's Time Spent report (no row reads time spent).
 */
export function readOnlyRequest(method: string, path: string): boolean {
  if (method !== "POST") return false;
  if (path === TIME_SPENT_REPORT_ROUTE) return true;
  const prefix = "/api/project-services/";
  if (!path.startsWith(prefix)) return false;
  const verb = path.slice(prefix.length);
  if (verb.includes("/")) return false;
  try {
    return READ_ONLY_VERBS.has(decodeURIComponent(verb));
  } catch {
    return false;
  }
}
