import { join } from "node:path";
import { GRANTABLE, powersText, powersToApprove, type Grantable, type ListedProfile, type Profile } from "../shared/profiles";
import { readStore, writeJsonStore, type StoreParse } from "./state-file";
import { stateRoot } from "./state-root";

/**
 * Approvals of what a project's profile may do (§chat.profiles/trust), `<state root>/profile-trust.json`
 * `{version: 1, approved: {<identity>: {grant, overseerMayStart, at}}}`: outside every repo, so no
 * branch or clone can approve itself. An approval covers the powers it recorded and anything less;
 * a wider file needs approving again. Read and written through server/state-file.ts: a damaged file is kept aside
 * (every profile asks again, the old approvals kept in the copy), one a newer Sova saved is never written over.
 */

export const trustFile = () => join(stateRoot(), "profile-trust.json");

export interface Approved {
  grant: Grantable[];
  overseerMayStart: boolean;
  at: string;
}

const TRUST_VERSION = 1;

/** The file's raw `approved` map and the approvals read from it. */
type TrustFile = { raw: Record<string, unknown>; approved: Record<string, Approved> };

/** `{version: 1, approved}`: a higher version is a newer Sova's (writes refused), another shape damaged. An approval
    that isn't one is skipped by reads but written back as it was (approve keeps the raw map), so nothing is lost. */
export function parseTrust(v: unknown): StoreParse<TrustFile> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, why: "not an object" };
  const r = v as Record<string, unknown>;
  if (typeof r.version === "number" && r.version > TRUST_VERSION) return { ok: false, newer: true, why: `version ${r.version}; this Sova reads ${TRUST_VERSION}` };
  if (r.version !== TRUST_VERSION) return { ok: false, why: "its version is not one this Sova wrote" };
  if (!r.approved || typeof r.approved !== "object" || Array.isArray(r.approved)) return { ok: false, why: "approved is not an object" };
  const raw = r.approved as Record<string, unknown>;
  const approved: Record<string, Approved> = {};
  for (const [key, a] of Object.entries(raw)) {
    const v = a as Record<string, unknown> | null;
    if (!v || typeof v !== "object" || !Array.isArray(v.grant)) continue;
    approved[key] = {
      grant: GRANTABLE.filter((g) => (v.grant as unknown[]).includes(g)),
      overseerMayStart: v.overseerMayStart === true,
      at: typeof v.at === "string" ? v.at : "",
    };
  }
  return { ok: true, value: { raw, approved } };
}

/** Missing: nothing approved. Damaged: kept aside, nothing approved. Newer or unreadable: nothing approved here, and
    approving refused until it reads. */
function readTrustFile(file: string): TrustFile {
  const r = readStore(file, parseTrust, { label: "profile approvals" });
  return r.state === "ok" ? r.value : { raw: {}, approved: {} };
}

export function readTrust(file = trustFile()): Record<string, Approved> {
  return readTrustFile(file).approved;
}

/** Whether `p` (a project profile) needs approving, is approved, or needs nothing (undefined). */
export function approvalOf(p: Pick<ListedProfile, "source" | "key" | "grant" | "overseerMayStart">, trust: Record<string, Approved> = readTrust()): "needed" | "approved" | undefined {
  if (p.source !== "project" || !powersToApprove(p)) return undefined;
  const a = trust[p.key];
  if (!a) return "needed";
  const covered = p.grant.every((g) => a.grant.includes(g)) && (!p.overseerMayStart || a.overseerMayStart);
  return covered ? "approved" : "needed";
}

/** The refusal sentence for an unapproved project profile. */
export function approvalRefusal(p: Pick<ListedProfile, "label" | "projectName" | "grant" | "overseerMayStart">): string {
  return `${p.label} is a profile from ${p.projectName ?? "this project"}'s files that can ${powersText(p)}. Approve it in Settings → Profiles or on the picker first.`;
}

/**
 * Record `p`'s powers as approved. `seen`: the powers the person approving was shown; refused when
 * the file has other powers now, so what is approved is what was seen.
 */
export function approve(p: Pick<ListedProfile, "key" | "grant" | "overseerMayStart">, seen: Pick<Profile, "grant" | "overseerMayStart">, file = trustFile()): void {
  const same = seen.grant.length === p.grant.length && p.grant.every((g) => seen.grant.includes(g)) && seen.overseerMayStart === p.overseerMayStart;
  if (!same) throw new Error("The profile's file changed since it was shown: it now asks for other powers. Look at it again, then approve.");
  // A fresh read: another approval written meanwhile stays; a file this Sova can't use refuses the write (it throws).
  const all = { ...readTrustFile(file).raw };
  all[p.key] = { grant: [...p.grant], overseerMayStart: p.overseerMayStart, at: new Date().toISOString() };
  writeJsonStore(file, { version: TRUST_VERSION, approved: all }, { pretty: true });
}
