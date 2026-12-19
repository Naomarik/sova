import { createSignal } from "solid-js";
import { check, type Rule } from "../../shared/form-rules";
import { labelProblem } from "../../shared/outreach";
import { NUMBER_NAME_RULE, SENDER_LABEL_RULE, SOCKET_RULE } from "../../shared/outreach-limits";
import type { PartSpec } from "../../shared/settings-kit";

/**
 * Settings → Outreach's parts of its four composites (shared/settings-kit/field.ts `PartSpec`): the default sender's
 * socket, a number's label, who may send through this host, and the add-a-number form's own fields. Each typed part
 * that saves keeps the server's rule (shared/outreach-limits.ts); the local fields (the add form's Name and Socket,
 * the linking phone's number, the unlink confirm word) are parts that stage nothing: their values live in the screen's
 * own signals, so they never make the draft dirty or block Save Changes.
 */

/** A label's sentence: blank is none; otherwise the server's own (up to 24 trimmed characters, never a phone number). */
export const LABEL_RULE: Rule = {
  kind: "custom",
  label: "Label",
  issue: (t) => {
    if (!t) return null;
    const r = check(SENDER_LABEL_RULE, t);
    return r.ok ? labelProblem(t) : r.message;
  },
};

/** The add form's name rule, exported for the screen's own enable/disable check (same words as the server's). */
export const NEW_NUMBER_NAME_RULE = NUMBER_NAME_RULE;

type Local = { newName: () => string; setNewName: (v: string) => void; newSocket: () => string; setNewSocket: (v: string) => void; phone: () => string; setPhone: (v: string) => void; unlink: () => string; setUnlink: (v: string) => void };
const [newName, setNewName] = createSignal("");
const [newSocket, setNewSocket] = createSignal("");
const [phone, setPhone] = createSignal("");
const [unlinkWord, setUnlinkWord] = createSignal("");
export const localText: Local = { newName, setNewName, newSocket, setNewSocket, phone, setPhone, unlink: unlinkWord, setUnlink: setUnlinkWord };

/** Clears the screen's local fields (rule R1's named states call it before each state, so none leaks into another). */
export function resetOutreachParts(): void {
  setNewName("");
  setNewSocket("");
  setPhone("");
  setUnlinkWord("");
}

const isLocalRoute = (w: unknown): w is { local: { socket?: string } } => !!w && typeof w === "object" && "local" in (w as object);

/** This host's own optional socket, while it is the default: blank is the sender's own sova/whatsapp/sender.sock. */
export const SENDER_SOCKET: PartSpec<unknown, string> = {
  key: "socket",
  label: "Socket",
  kind: "text",
  rule: SOCKET_RULE,
  read: (w) => (isLocalRoute(w) ? (w.local.socket ?? "") : ""),
  toValue: (w, v) => (isLocalRoute(w) ? (v.trim() ? { local: { socket: v.trim() } } : { local: {} }) : (w ?? "off")),
};

/** The phone's number to link with a pairing code (7 to 15 digits, country code first): a local field, never saved. */
export const SENDER_PHONE: PartSpec<unknown, string> = {
  key: "link-phone",
  label: "The phone's number",
  kind: "text",
  read: () => phone(),
  toValue: (w, v) => {
    setPhone(v);
    return w ?? "off";
  },
};

/** The unlink flow's typed confirm word: a local field, never saved. */
export const SENDER_UNLINK_CONFIRM: PartSpec<unknown, string> = {
  key: "unlink-confirm",
  label: "Type UNLINK to confirm",
  kind: "text",
  read: () => unlinkWord(),
  toValue: (w, v) => {
    setUnlinkWord(v);
    return w ?? "off";
  },
};

/** The add form's Name: a local field, staged into the numbers draft only on Add Number. */
export const NEW_NAME: PartSpec<unknown, string> = {
  key: "new-name",
  label: "Name",
  kind: "text",
  read: () => newName(),
  toValue: (w, v) => {
    setNewName(v);
    return w ?? [];
  },
};

/** The add form's Socket: a local field, staged into the numbers draft only on Add Number. */
export const NEW_SOCKET: PartSpec<unknown, string> = {
  key: "new-socket",
  label: "Socket",
  kind: "text",
  read: () => newSocket(),
  toValue: (w, v) => {
    setNewSocket(v);
    return w ?? [];
  },
};

/** One sender entry's label part (its key is stable per entry id; the composite's value is the labels map). */
const LABELS = new Map<string, PartSpec<unknown, string>>();
export function labelPart(entryId: string): PartSpec<unknown, string> {
  let spec = LABELS.get(entryId);
  if (!spec) {
    const key = `label-${entryId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    spec = {
      key,
      label: "Label",
      kind: "text",
      rule: LABEL_RULE,
      read: (w) => {
        const labels = w && typeof w === "object" && !Array.isArray(w) ? (w as Record<string, string>) : null;
        return labels?.[entryId] ?? "";
      },
      toValue: (w, v) => {
        const next = { ...(w && typeof w === "object" && !Array.isArray(w) ? (w as Record<string, string>) : {}) };
        const t = v.trim();
        if (t) next[entryId] = t;
        else delete next[entryId];
        return next;
      },
    };
    LABELS.set(entryId, spec);
  }
  return spec;
}

/** "Accept sends from": the two named choices over the composite ("all" or a list of peers). */
export const ACCEPT_MODE: PartSpec<unknown, "none" | "all"> = {
  key: "mode",
  label: "Accept sends from",
  kind: "choice",
  choices: ["none", "all"],
  read: (w) => (w === "all" ? "all" : Array.isArray(w) && w.length === 0 ? "none" : undefined),
  toValue: (_w, v) => (v === "all" ? "all" : []),
};

/** One peer's switch: checked while the list names it (never while All peers holds the whole list). */
const PEERS = new Map<string, PartSpec<unknown, boolean>>();
export function peerPart(nodeId: string, name: string): PartSpec<unknown, boolean> {
  let spec = PEERS.get(nodeId);
  if (!spec) {
    spec = {
      key: `peer-${nodeId.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label: name,
      kind: "switch",
      read: (w) => Array.isArray(w) && w.includes(nodeId),
      toValue: (w, on) => {
        const list = Array.isArray(w) ? (w as string[]).filter((x) => x !== nodeId) : [];
        return on ? [...list, nodeId] : list;
      },
    };
    PEERS.set(nodeId, spec);
  }
  return spec;
}
