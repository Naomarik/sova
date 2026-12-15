import type { Accessor } from "solid-js";
import type { DesignRecord } from "../../shared/design";
import type { ProviderWait } from "../../shared/provider-limits";
import { designMayWait, designWait } from "./design-ui";
import { providerWait, watchProviderWaits } from "./provider-waiting";

/** Each design's wait on its provider's At once limit, read while any of these designs is at work (in a component's owner). */
export function createDesignWaits(designs: Accessor<readonly DesignRecord[]>): (d: DesignRecord) => ProviderWait | undefined {
  watchProviderWaits(() => designs().some(designMayWait));
  return (d) => designWait(d, providerWait);
}
