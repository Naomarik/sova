import type { FireworksCheckStatus } from "../../shared/protocol";

/** After a key is saved the check may not have begun yet: how long the page still reads that as checking. */
export const CHECK_START_MS = 15_000;

/** A key in use that no check has said anything about yet: its first one is about to start, or checks can't run. */
export const awaitingFirstCheck = (s: FireworksCheckStatus | undefined): boolean =>
  !!s && s.enabled && s.hasKey && !s.commandKey && s.checkedAt === undefined && s.last === undefined;
