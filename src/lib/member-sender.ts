// The name over a message another computer typed (§app.extensions/senders): "From {name}", the name the list place's
// declaration gives that caller (src/lib/list-place.ts), else the computer's name when it was sent. Pure: the
// transcript (src/components/BuiltinKinds.tsx) and the Timeline (src/components/SessionTimeline.tsx) both read it.
//
// A marker's caller is relative to the computer that holds the chat: `operator` is that computer's own page. So a
// chat this computer holds reads `operator` as you, and a chat another linked computer holds reads it as that
// computer, while `peer:<this computer's node>` there is you typing from here.
import { OPERATOR_CALLER, peerCaller, type Sender } from "../../shared/senders";

type Member = Extract<Sender, { kind: "member" }>;
type People = { declaration(): { self?: string } | null; personOfCaller(caller: string): { id: string; name: string } | undefined };

/** Where the chat lives, as its markers are read: `host` null for a chat this computer holds, else the linked
    computer that holds it (its node identity when known, and its name); `selfNodeId` this computer's node identity. */
export interface MarkerFrame {
  host: { nodeId?: string; label: string } | null;
  selfNodeId?: string;
}

/** A chat this computer holds. */
export const HERE: MarkerFrame = { host: null };

/** The frame for a chat held by `host` (a linked computer's id, null or undefined: this computer), from the mesh state. */
export function markerFrame(
  host: string | null | undefined,
  mesh: { self: { nodeId?: string }; peers: readonly { id: string; nodeId: string; label: string }[] } | null | undefined,
): MarkerFrame {
  const selfNodeId = mesh?.self.nodeId || undefined;
  if (!host) return selfNodeId ? { host: null, selfNodeId } : HERE;
  const peer = mesh?.peers.find((p) => p.id === host);
  return { host: { ...(peer?.nodeId ? { nodeId: peer.nodeId } : {}), label: peer?.label || host }, ...(selfNodeId ? { selfNodeId } : {}) };
}

/** Who to name over a member's message, or undefined when it is yours: typed on this computer's own page, or by your
    own person in the declaration. */
export function memberName(sender: Member, place: People, frame: MarkerFrame = HERE): string | undefined {
  let caller: string | undefined = sender.by;
  let label = sender.label;
  if (sender.by === OPERATOR_CALLER) {
    if (!frame.host) return undefined;
    // The holding computer's own page: that computer, by its node identity when known, and its name.
    caller = frame.host.nodeId ? peerCaller(frame.host.nodeId) : undefined;
    label = frame.host.label;
  } else if (frame.selfNodeId && sender.by === peerCaller(frame.selfNodeId)) return undefined;
  const person = caller ? place.personOfCaller(caller) : undefined;
  if (person) return person.id === place.declaration()?.self ? undefined : person.name;
  return label || "another computer";
}
