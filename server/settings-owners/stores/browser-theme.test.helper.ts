// This browser's look: each record the stored text its owner parses (src/lib/theme.ts, src/lib/typography.ts).
import { themesOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => themesOf(doc), base: { v: 2 } };
