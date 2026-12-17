// Settings → Models' and the key tab's view of the Fireworks check (§app.fireworks-provider/settings-group,
// /check-line): the saved list of the key in use, as the page reads it. Pure: the routes hand in what they read.
import type { FireworksCheckStatus, FireworksModelState } from "../../shared/protocol";
import { FIREWORKS_PROVIDER } from "../../shared/fireworks";
import type { FireworksListFile } from "./list-file";

export interface FireworksStatusInput {
  enabled: boolean;
  checking: boolean;
  hasKey: boolean;
  /** The key's chip reads Key refused. */
  keyRefused: boolean;
  /** The saved list, only when it is the key in use's. */
  list: FireworksListFile | null;
}

export function fireworksCheckStatus({ enabled, checking, hasKey, keyRefused, list }: FireworksStatusInput): FireworksCheckStatus {
  const { at, ok, error, retryAt } = list?.last ?? {};
  return {
    provider: "fireworks",
    enabled,
    checking,
    hasKey,
    ...(list?.checkedAt ? { checkedAt: list.checkedAt } : {}),
    ...(at !== undefined && ok !== undefined ? { last: { at, ok, ...(error ? { error } : {}), ...(retryAt ? { retryAt } : {}) } } : {}),
    ...(hasKey && keyRefused ? { keyRefused: true as const } : {}),
    ...(list?.checkedAt && list.host === "us" ? { usOnly: true as const } : {}),
    // A US version behind its usable standard one is neither offered nor refused: it is named and counted nowhere.
    models: (list?.checkedAt ? list.models : [])
      .filter((m) => !m.twin)
      .map(
        (m): FireworksModelState => ({
          ref: `${FIREWORKS_PROVIDER}/${m.id}`,
          name: m.name,
          state: m.state,
          ...(m.reason ? { reason: m.reason } : {}),
          ...(m.kept ? { kept: true as const } : {}),
          ...(m.state === "usable" && m.firstSeenAt ? { firstSeenAt: m.firstSeenAt } : {}),
        }),
      ),
  };
}
