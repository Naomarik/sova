import type { Reader } from "../reader.test.helper";

// This store has no owner reader in this scan: it moved to one read point (src/lib/theme.ts typographyInForce).
export const READER: Reader[] | undefined = undefined;
