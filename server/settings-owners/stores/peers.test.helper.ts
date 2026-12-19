// The mesh's file as its owner reads it, whole and strictly: one it refuses is the runtime's empty config (the host named
// by its host name, every category syncs, no front door).
import { defaultSelfId, peersOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

export const STORE_OWNER: StoreOwner = { read: (doc) => peersOf(doc) ?? { self: { id: defaultSelfId(), label: defaultSelfId() }, sync: {}, frontDoor: null, peers: [] }, base: { version: 1, self: { id: "box", label: "Box" }, peers: [], sync: {}, frontDoor: null } };
