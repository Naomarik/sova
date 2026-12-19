import { QueueSwitch, currentN, dir, join, mkdirSync, nextN, projectKey, servedKey, writeFileSync } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const base = join(dir, `q${nextN()}`);
      const root = join(dir, `root${currentN()}`);
      mkdirSync(root, { recursive: true });
      const file = join(base, projectKey(servedKey(root)), "switch.json");
      mkdirSync(join(file, ".."), { recursive: true });
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return { v: 1, on: new QueueSwitch(base).isOn(root) };
    },
    base: { v: 1 },
  };
