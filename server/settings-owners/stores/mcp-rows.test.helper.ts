// A row as its owner reads it from its place under the scratch state dir: a field it can't use reads as its default.
import { createHash, join, mkdirSync, readRow, rmSync, stateRoot, writeFileSync } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const file = join(stateRoot(), "mcp", `${createHash("sha256").update("computer\0owners-row").digest("hex").slice(0, 32)}.json`);
      mkdirSync(join(stateRoot(), "mcp"), { recursive: true });
      if (doc === undefined) rmSync(file, { force: true });
      else writeFileSync(file, JSON.stringify(doc));
      return readRow({ kind: "computer" }, "owners-row");
    },
    base: { settings: { newChats: true, offTools: [] }, versions: [] },
  };
