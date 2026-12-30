import { parseTeamBriefingMode, strictOr } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseTeamBriefingMode, doc, { version: 1, mode: "all" }), base: { version: 1 } };
