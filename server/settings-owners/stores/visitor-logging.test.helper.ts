// The two switches read whole; each write gets a time of its own, as the owner re-reads by size and time.
import { inStateStamped, readVisitorLogging } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => inStateStamped("visitor-logging.json", doc, readVisitorLogging), base: { version: 1, logVisitors: false, forwardIp: false } };
