import { createHash } from "node:crypto";

/** Which API key something belongs to, never the key: what Sova keeps beside a check of one. */
export const keyFingerprint = (key: string): string => createHash("sha256").update(key).digest("hex").slice(0, 16);
