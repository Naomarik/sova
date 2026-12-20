/**
 * Settings → Outreach: how this host sends a person their gathering link on WhatsApp, in Sova's outreach.json, read
 * strictly at each send (an unknown key or a wrong type and the file is ignored: nothing is sent). The default sender
 * and this host's other numbers, their labels and who may send through them save with the form; the host's pause saves
 * at once. Each organization's own sender is picked on its page. The sender itself (a separate program) is linked,
 * paused, started and reconnected by the buttons; its WhatsApp keys are its own.
 */
import { action, screen, setting } from "./decl-runtime";
import type { Follower, Followers } from "./declare";

/** A send reads the file whole when it runs: the sender it goes from, the number, and whether it may go at all. */
const SEND: Follower = { context: "outreach", when: "next-send", note: "a gathering link's send: the sender it goes from, the number, and whether it may go", by: ["server/outreach/core.ts", "server/outreach/targets.ts", "server/outreach/senders.ts"] };
/** A peer's send through this host goes through this host's default sender, for the peers it accepts. */
const RELAY: Follower = { context: "outreach", when: "next-send", note: "a peer's send through this host's sender", by: ["server/outreach/relay.ts"] };
/** The overseers' sova_whatsapp reads the file at each call: which sender, its label, and this host's pause. */
const TOOL: Follower = { context: "overseer", when: "at-once", note: "the overseers' sova_whatsapp: the sender it reads and starts, by its label, and whether sending from this host is paused", by: ["server/overseer-whatsapp.ts"] };
/** Each added number's folder is hidden from the Overseer's file tools from its next call. */
const SECRETS: Follower = { context: "overseer", when: "at-once", note: "each added number's folder hidden from the Overseer's file tools", by: ["server/outreach/protected-paths.ts"] };
const outreach = (id: string, label: string, key: string, words: readonly string[], defaultValue: unknown, followers: Followers, save: "staged" | "immediate" = "staged") =>
  setting<unknown>({ id, kind: "composite", label, words, default: defaultValue, ownerParse: true, store: "outreach", key, save, followers });

export const OUTREACH = screen("outreach", {
  // No file, or one it ignores: off.
  "outreach.sender": outreach("outreach.sender", "Sender", "sender", ["default sender", "This host", "Off", "Socket", "WhatsApp"], "off", [SEND, RELAY, TOOL]),
  "outreach.numbers": outreach("outreach.numbers", "Add a Number", "numbers", ["Name", "Socket", "another number", "Remove Number"], [], [SEND, TOOL, SECRETS]),
  "outreach.labels": outreach("outreach.labels", "Label", "labels", ["a short name for this number", "Office"], {}, [SEND, TOOL]),
  "outreach.accept-from": outreach("outreach.accept-from", "Accept sends from", "acceptFrom", ["No other host", "All peers", "peers"], [], [RELAY]),
  "outreach.paused": setting<boolean>({
    id: "outreach.paused",
    kind: "switch",
    label: "Pause all sending from this host",
    words: ["pause", "stop sending"],
    default: false,
    ownerParse: true,
    store: "outreach",
    key: "paused",
    save: "immediate",
    followers: [SEND, TOOL],
  }),
  "outreach.org-senders": setting<Record<string, string>>({
    id: "outreach.org-senders",
    kind: "composite",
    label: "An organization's sender",
    words: ["organization", "sender"],
    // Absent: each organization sends from the default.
    default: {},
    ownerParse: true,
    store: "outreach",
    key: "orgs",
    save: "immediate",
    setElsewhere: { where: "an organization's page, its own sender", by: ["server/outreach/routes.ts"] },
    followers: [SEND, TOOL],
  }),
  "outreach.reconnect": action({
    id: "outreach.reconnect",
    label: "Reconnect Now",
    words: ["Reconnect Anyway", "blocked", "Down", "Replaced"],
    // Reconnect Anyway shows only inside the blocked confirm (OutreachSettings.tsx:354-364), while a reconnect asks.
    parts: [{ key: "anyway", label: "Reconnect Anyway", find: false }],
    confirm: "WhatsApp blocked this account. Reconnecting soon after a block can get the number banned for good; waiting a day or more is safer. Sending stays paused until you press Resume Sender too.",
    confirmBy: { module: "src/lib/outreach.ts", name: "blockedReconnectQuestion" },
    effects: [{ context: "outreach", when: "at-once", note: "the sender tries once to connect again", by: ["server/outreach/routes.ts", "server/outreach/ipc-client.ts"] }],
  }),
  "outreach.pause-sender": action({
    id: "outreach.pause-sender",
    label: "Pause Sender",
    words: ["Resume Sender", "Paused"],
    // Resume Sender shows whenever the sender is paused (senderActions pause "resume", OutreachSettings.tsx:381-394): steady state.
    parts: [{ key: "resume", label: "Resume Sender" }],
    effects: [{ context: "outreach", when: "at-once", note: "the sender refuses every host's sends, its connection kept, until resumed", by: ["server/outreach/routes.ts", "server/outreach/ipc-client.ts"] }],
  }),
  "outreach.start-sender": action({
    id: "outreach.start-sender",
    label: "Start Sender",
    words: ["Starting", "unit"],
    effects: [{ context: "outreach", when: "at-once", note: "the sender's installed unit is started once; never stopped or restarted", by: ["server/outreach/unit.ts"] }],
  }),
  "outreach.check": action({
    id: "outreach.check",
    label: "Check Again",
    words: ["standing", "senders"],
    effects: [{ context: "outreach", when: "at-once", note: "asks this host and its peers for their senders and standing again", by: ["server/outreach/health.ts"] }],
  }),
  "outreach.link-phone": action({
    id: "outreach.link-phone",
    label: "Link a Phone",
    words: ["QR code", "Use a Pairing Code Instead", "Get Pairing Code", "Linked devices", "Try Again"],
    // Use a Pairing Code Instead shows for an unpaired sender before any link runs (SenderLink.tsx:201-208): findable.
    // Get Pairing Code (only inside the pairing form, SenderLink.tsx:231-233), Cancel (only while a link runs,
    // SenderLink.tsx:169-172; POST /api/outreach/sender/link/cancel, src/lib/outreach.ts:52) and Try Again (only after a
    // link ended, SenderLink.tsx:184-191) show only while something is in progress: find: false. Cancel-code (setCodeEntry(false),
    // SenderLink.tsx:235) only goes back to the QR option with no server call: a local button, not a declared part.
    parts: [
      { key: "pairing-code", label: "Use a Pairing Code Instead" },
      { key: "get-code", label: "Get Pairing Code", find: false },
      { key: "cancel", label: "Cancel", find: false },
      { key: "try-again", label: "Try Again", find: false },
    ],
    effects: [{ context: "outreach", when: "at-once", note: "the sender links the phone's number; sends can go once it connects", by: ["server/outreach/link.ts"] }],
  }),
  "outreach.unlink": action({
    id: "outreach.unlink",
    label: "Unlink Number",
    words: ["Unlink This Number", "UNLINK", "logs this device out of WhatsApp"],
    // Unlink This Number is the opener button, visible whenever the sender is linked (SenderLink.tsx:244-252): findable.
    // Its confirm's Cancel (SenderLink.tsx:269 setConfirming(false)/setTyped("")) closes the confirm only: Kit's confirm draws it (no part).
    parts: [{ key: "open", label: "Unlink This Number" }],
    confirm: "Unlinking logs this device out of WhatsApp and deletes its keys on this host. Sending from this number stops until you link a phone again; the chats on the phone stay.",
    confirmGate: { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" },
    effects: [{ context: "outreach", when: "at-once", note: "the sender logs out and deletes its keys: nothing is sent until linked again", by: ["server/outreach/link.ts"] }],
  }),
});
