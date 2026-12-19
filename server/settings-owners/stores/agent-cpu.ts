// The saved ceiling only (no cgroup, no command: what it reads from its file).
import { AgentCpu, dir, join, nextN, writeFileSync } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const file = join(dir, `cpu${nextN()}.json`);
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return { maxCores: new AgentCpu({ file: () => file, tree: {} as never, legacyBusy: () => false }).saved() };
    },
    base: {},
  };
