// Read from its one place under the scratch state dir: absent is on, anything unreadable asks first.
import { allowWithoutAsking, contextApprovalPath, mkdirSync, rmSync, stateRoot, writeFileSync } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      mkdirSync(stateRoot(), { recursive: true });
      if (doc === undefined) rmSync(contextApprovalPath(), { force: true });
      else writeFileSync(contextApprovalPath(), JSON.stringify(doc));
      return { allowWithoutAsking: allowWithoutAsking() };
    },
    base: {},
  };
