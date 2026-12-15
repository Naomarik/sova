// A design's status as an agent is told it (design_status, the lookbook tool's read), in the card's own terms:
// queued while its request waits for its provider's At once limit, at any point in its turn; starting until its
// model's first reply; else its kept status. A finished design being changed stays ready, with its wait beside it.
import type { DesignRecord, DesignStatus } from "../../shared/design";
import { waitingSentence } from "../../shared/provider-limits";
import { providerWaiting } from "../provider-limits";

export interface DesignStatusWords {
  status: DesignStatus | "starting";
  /** "Waiting for zai · 5 of 5 in use", while it waits. */
  waiting?: string;
}

export function designStatusWords(d: DesignRecord): DesignStatusWords {
  const atWork = !d.removed && !d.sessionEnded && (d.status === "queued" || d.status === "writing" || d.status === "fixing" || (d.status === "ready" && d.workerState === "working"));
  const wait = atWork && d.sessionId ? providerWaiting().sessions[d.sessionId] : undefined;
  if (wait) return { status: d.status === "ready" ? "ready" : "queued", waiting: waitingSentence(wait) };
  return { status: d.status === "queued" ? "starting" : d.status };
}
