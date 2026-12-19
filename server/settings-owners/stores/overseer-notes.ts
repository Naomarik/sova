// A file of one value, read as its owner reads it: its raw text, never JSON.
import { dir, join, nextN, readNotes, writeFileSync } from "../helpers";
import type { StoreOwner } from "../helpers";

export const STORE_OWNER: StoreOwner = {
    read: (doc) => {
      const file = join(dir, `${nextN()}.md`);
      if (typeof doc === "string") writeFileSync(file, doc);
      return readNotes(file);
    },
    base: {},
  };
