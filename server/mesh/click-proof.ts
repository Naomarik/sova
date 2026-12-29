import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { notPage } from "../page-only";
import { judgedPath } from "./paths";
import { CLICK_PROOF_HEADER, PROXIED_HEADER } from "./proxy";

/**
 * A click on this page that approves something on another of your computers (§app.access/your-click: a schedule,
 * Apply, and the merge queue's acts: Land, answers, Remove from Queue and the other merge verbs only the page takes,
 * the Overseer's Merge Branch, Merge Branch on a proposed run). The other computer can't see this page, and being a peer proves nothing: any program on this machine
 * reaches its peer listener under this machine's identity. So the page's request is judged HERE, by the same test as
 * a local click, as it passes this host's proxy. Only then does this host mint a random one-time id, kept in memory,
 * bound to that peer and to the exact request body. The other computer asks this host about the id over the peer
 * link, under the identity the request came with, and it is burnt by the asking. So a chat on this machine must get
 * past the local test to have one, the same bar as a local click; a header it invents names nothing here; another
 * peer can't spend it; and it can't be replayed or moved to another schedule or pin. No keys, no clocks between hosts.
 */

const PROVEN_DOORS = [
  /^\/api\/schedules\/approve$/,
  /^\/api\/project-services\/apply$/,
  /^\/api\/projects\/[^/]+\/services\/apply$/,
  // The merge queue's other acts a page click may take (§app.access/your-click): the Overseer's Merge Branch on a coding
  // worktree and Merge Branch on a proposed run (a Setup proposal's route still takes this machine's page only).
  /^\/api\/projects\/[^/]+\/overseer\/worktrees\/merge$/,
  /^\/api\/projects\/[^/]+\/runtime\/merge$/,
  // A new chat's switch turning on a row its folder keeps off, and Approve on a chat's "wasn't loaded" line
  // (§chat.context-approval/who).
  /^\/api\/sessions\/loadout$/,
  /^\/api\/sessions\/approval$/,
  // A transcript card's answer (§chat.transcript-cards/answering): taken from anyone, the user's only when
  // proven, and refused when a proof it carries isn't.
  /^\/api\/session-cards\/answer$/,
  // Sharing a chat that another computer holds, or widening its links: a new share, Update to Now, a new recipient,
  // a new link for one, a later end (§app.session-share/link); a change to its mode, slice or title is PATCH_DOORS'.
  // Turning one off takes no proof: it stays open to all.
  /^\/api\/session-shares$/,
  /^\/api\/session-shares\/[^/]+\/(?:update|recipients|extend)$/,
  /^\/api\/session-shares\/[^/]+\/recipients\/[^/]+\/relink$/,
];
/**
 * The approval list's doors (server/approvals-routes.ts): approving context files and skills, turning a disallowed
 * one back on, and letting them load without asking again. Saves are a PUT, so these are the doors a PUT's proof is
 * minted for; every other door but a share's PATCH (below) takes a POST alone.
 */
const PUT_DOORS = [/^\/api\/projects\/[^/]+\/skills$/, /^\/api\/projects\/[^/]+\/context-files$/, /^\/api\/folder-approvals$/, /^\/api\/settings\/context-approval$/];
/**
 * A share's PATCH (server/session-shares-routes.ts): Follow live, a later end, a wider start, new designs or a title,
 * pushed to links already sent (§app.session-share/link). Its proof is minted for a PATCH alone.
 */
const PATCH_DOORS = [/^\/api\/session-shares\/[^/]+$/];
/** A merge verb's door: proven only for the verbs only the user's page takes (Land, answers, Remove, …), never a read. */
const MERGE_VERB_DOOR = /^\/api\/(?:project-services|projects\/[^/]+\/services)\/(merge\.[a-z.-]+)$/;

async function provenDoor(method: string, path: string): Promise<boolean> {
  if (method === "PUT") return PUT_DOORS.some((d) => d.test(path));
  if (method === "PATCH") return PATCH_DOORS.some((d) => d.test(path));
  if (method !== "POST") return false;
  if (PROVEN_DOORS.some((d) => d.test(path))) return true;
  const verb = MERGE_VERB_DOOR.exec(path)?.[1];
  if (!verb) return false;
  // Imported here: the merge queue's routes reach the engine.
  return (await import("../merge-queue/routes")).pageOnlyMergeVerb(verb);
}
const TTL_MS = 60_000;

interface Minted {
  peer: string;
  digest: string;
  until: number;
}
const minted = new Map<string, Minted>();

const digestOf = (body: string): string => createHash("sha256").update(body).digest("hex");

function forget(now: number): void {
  for (const [id, m] of minted) if (m.until <= now) minted.delete(id);
}

/** A proof for this relayed request: only for a door that takes one, and only from this host's own page. */
export async function clickProofFor(c: Context, peerId: string, tail: string, now = Date.now()): Promise<string | undefined> {
  if (notPage(c) !== null || !(await provenDoor(c.req.method, judgedPath(tail) ?? ""))) return undefined;
  forget(now);
  const id = randomBytes(32).toString("base64url");
  minted.set(id, { peer: peerId, digest: digestOf(await c.req.raw.clone().text()), until: now + TTL_MS });
  return id;
}

/**
 * A proof for a request this host sends on its own because a click on its page started it (a transport's offer,
 * §app.transport/start): the caller has already judged the click (pageOnlyRefusal). Bound to `peerId` and to the
 * exact body; the peer asks it back once over /api/peer/click-proof, as for a relayed click.
 */
export function mintClickProof(peerId: string, body: string, now = Date.now()): string {
  forget(now);
  const id = randomBytes(32).toString("base64url");
  minted.set(id, { peer: peerId, digest: digestOf(body), until: now + TTL_MS });
  return id;
}

/** The peer's question: true once, for the peer it was minted for and the body it was minted over. Any asking burns it. */
export function takeClick(proof: unknown, peerId: string, digest: unknown, now = Date.now()): boolean {
  if (typeof proof !== "string" || typeof digest !== "string") return false;
  const m = minted.get(proof);
  if (!m) return false;
  minted.delete(proof);
  const a = Buffer.from(m.digest);
  const b = Buffer.from(digest);
  return m.until > now && m.peer === peerId && a.length === b.length && timingSafeEqual(a, b);
}

type PeerFetch = (peerId: string, path: string, init?: RequestInit) => Promise<Response>;

/** On the computer the schedule is on: whether this request is a click its sender's own page made. Any doubt is no. */
export async function peerClickProven(c: Context, body: string, peerFetch: PeerFetch): Promise<boolean> {
  const peer = (c.env as { meshPeer?: { id?: string } } | undefined)?.meshPeer?.id;
  const proof = c.req.header(CLICK_PROOF_HEADER);
  if (!peer || !proof || !c.req.header(PROXIED_HEADER)) return false;
  try {
    const res = await peerFetch(peer, "/api/peer/click-proof", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ proof, digest: digestOf(body) }),
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok && ((await res.json()) as { ok?: unknown }).ok === true;
  } catch {
    return false;
  }
}

/** Whether a linked computer's request says it is a click there: it carries a proof, good or not. Its own page's always
    does, a program's never, so one that isn't proven may still be a person's click whose check failed. */
export const saysPeerClick = (c: Context): boolean => !!(c.env as { meshPeer?: unknown } | undefined)?.meshPeer && !!c.req.header(CLICK_PROOF_HEADER);

let askForTest: PeerFetch | null = null;
/** Tests: stand in for the peer link; null restores it. */
export function setClickAskForTest(ask: PeerFetch | null): void {
  askForTest = ask;
}

/** Whether this request is neither the page here nor a proven click from another of your computers' page. */
export async function notPageNorProven(c: Context, body: string): Promise<boolean> {
  if (notPage(c) === null) return false;
  // Imported here: the mesh's own routes reach the engine.
  return !(await peerClickProven(c, body, askForTest ?? (await import("./index")).peerFetch));
}
