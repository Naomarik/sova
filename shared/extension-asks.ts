/**
 * The moments at which Sova asks an extension something (`"asks": ["edit"]`, extension contract v1.32): one closed
 * list, one parser, read alike from a folder's description, from the installed list and by the review. Pure; no I/O.
 */
import { contractTooNew, parseContract } from "./extension-loader.ts";

/** Every moment, in the order the review words them. `edit`: before an agent's edit (§app.extensions/edit-ask).
    `ready`: when a chat marks a branch done (§app.extensions/ready-ask), asked since contract v1.34. */
export const ASK_MOMENTS = ["edit", "ready"] as const;
export type AskMoment = (typeof ASK_MOMENTS)[number];

/** The extension rules the key came with. */
export const ASKS_CONTRACT: [number, number] = [1, 32];

/** Who is asking an extension's program (§app.extensions/asker): the one header Sova sets on every request it makes or
    passes on. What Sova asks by itself says SOVA_ASKS; server/extension-asker.ts works out the rest. */
export const ASKER_HEADER = "x-sova-asker";
export const SOVA_ASKS = { [ASKER_HEADER]: "sova" } as const;

/** Names past this many are never read. */
const ASKS_READ_MAX = 16;

export interface AskMoments {
  /** The moments it validly asks for, in ASK_MOMENTS order, each once. */
  moments: AskMoment[];
  /** What was left out and why, for the review and the log. */
  dropped: string[];
}

/**
 * An entry's raw `asks` → the moments Sova asks it at. Never throws, never drops the entry. An older Sova refuses a
 * description whole for a key it doesn't know, so one that names a lower `needsContract` is told so and isn't asked:
 * its author finds out here and not from someone else's computer. A hand-written entry that names none is taken.
 */
export function askMomentsOf(raw: { asks?: unknown; needsContract?: unknown; run?: unknown; api?: unknown }): AskMoments {
  if (raw.asks === undefined) return { moments: [], dropped: [] };
  if (!Array.isArray(raw.asks)) return { moments: [], dropped: ["asks is not an array"] };
  const named = new Set<unknown>(raw.asks.slice(0, ASKS_READ_MAX));
  const moments = ASK_MOMENTS.filter((m) => named.has(m));
  const dropped: string[] = [];
  if (moments.length < raw.asks.length) dropped.push(`${raw.asks.length - moments.length} of its asks: each is ${ASK_MOMENTS.join(" or ")}, once`);
  if (!moments.length) return { moments, dropped };
  if (raw.run === undefined && raw.api === undefined) return { moments: [], dropped: [...dropped, "its asks: it has no program to answer them"] };
  const needs = parseContract(raw.needsContract);
  if (needs && contractTooNew(ASKS_CONTRACT, needs)) return { moments: [], dropped: [...dropped, `its asks: they need "needsContract": "${ASKS_CONTRACT.join(".")}" or later`] };
  return { moments, dropped };
}
