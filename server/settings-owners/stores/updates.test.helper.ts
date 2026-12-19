import { dir, join, nextN, readUpdatesFile, writeFileSync } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const file = join(dir, `u${nextN()}.json`);
      if (doc !== undefined) writeFileSync(file, JSON.stringify(doc));
      return readUpdatesFile(file);
    },
    base: {},
  };
