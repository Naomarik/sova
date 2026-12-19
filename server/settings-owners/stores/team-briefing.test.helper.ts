import { parseTeamBriefing, strictOr } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => strictOr(parseTeamBriefing, doc, { version: 1, on: false, mode: "all" }), base: { version: 1, on: false } };
