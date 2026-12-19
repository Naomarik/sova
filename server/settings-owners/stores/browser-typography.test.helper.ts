// This browser's look: each record the stored text its owner parses (src/lib/theme.ts, src/lib/typography.ts).
// A browser store's raw document is the localStorage string; a caller that already parsed it hands the object.
import { parseTypography } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

const parsed = (doc: unknown): unknown => {
  if (typeof doc !== "string") return doc;
  try {
    return JSON.parse(doc);
  } catch {
    return undefined;
  }
};

export const STORE_OWNER: StoreOwner = { read: (doc) => parseTypography(parsed(doc) === undefined ? null : JSON.stringify(parsed(doc))), base: {} };
