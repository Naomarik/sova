import { dir, join, mkdirSync, nextN, readProfilesDefault, writeFileSync } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const agentDir = join(dir, `agent${nextN()}`);
      mkdirSync(agentDir, { recursive: true });
      if (doc !== undefined) writeFileSync(join(agentDir, "subagent-profiles-default.json"), JSON.stringify(doc));
      const r = readProfilesDefault(agentDir);
      return r.state === "ok" ? r.value : {};
    },
    base: { version: 1, default: "mine" },
  };
