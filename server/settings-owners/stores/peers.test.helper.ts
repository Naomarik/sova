// The mesh's file as its owner reads it, whole and strictly: one it refuses is the runtime's empty config (every
// category syncs, no front door). The host's name is what is stored only: the owner's parse names an unnamed host by its
// id, and that is the name inherited (server/mesh/peers.ts meshInForce), not one stored.
import { defaultSelfId, peersOf } from "../helpers.test.helper";
import type { StoreOwner } from "../helpers.test.helper";

/** The stored name: the document's self.label when the owner keeps it, else none. */
const storedLabel = (doc: unknown, parsed: string): string | undefined => {
  const self = doc !== null && typeof doc === "object" ? (doc as { self?: unknown }).self : undefined;
  return self !== null && typeof self === "object" && typeof (self as { label?: unknown }).label === "string" ? parsed : undefined;
};

export const STORE_OWNER: StoreOwner = {
  read: (doc) => {
    const c = peersOf(doc);
    if (!c) return { self: { id: defaultSelfId() }, sync: {}, frontDoor: null, peers: [] };
    const label = storedLabel(doc, c.self.label);
    const { label: _filled, ...self } = c.self;
    return { ...c, self: label === undefined ? self : { ...self, label } };
  },
  base: { version: 1, self: { id: "box", label: "Box" }, peers: [], sync: {}, frontDoor: null },
};
