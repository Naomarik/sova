// The name over a message's header when senders are recorded (§app.extensions/senders): the message names who really
// typed it. A marker's caller is relative to the computer that holds the chat (`operator` is that computer's own page),
// so the rule is stated over every kind of typist × the list declaration × where the chat lives, and checked against a
// hand-written reading of it: you (this computer's page, or you typing from here into a linked computer's chat) are
// never named; anyone else reads as the declaration's person for that computer, else the computer's own name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HERE, markerFrame, memberName, type MarkerFrame } from "./member-sender";

type Member = { kind: "member"; by: string; label?: string };
type Person = { id: string; name: string; callers: string[] };
type Decl = { self?: string; people: Person[] } | null;

const SELF = "n-self"; // this computer's node identity
const HOST = "n-host"; // the linked computer that holds a remote chat
const OTHER = "n-other"; // a third linked computer
const peer = (node: string) => `peer:${node}`;

/** Every kind of typist, as its marker records it. */
const TYPISTS: { what: string; sender: Member }[] = [
  { what: "the holding computer's own page", sender: { kind: "member", by: "operator" } },
  { what: "this computer, through a linked computer's listener", sender: { kind: "member", by: peer(SELF), label: "Desk" } },
  { what: "the linked computer that holds the remote chat, typing through a listener", sender: { kind: "member", by: peer(HOST), label: "Studio" } },
  { what: "a third linked computer", sender: { kind: "member", by: peer(OTHER), label: "Laptop" } },
];

/** The list declarations a page may have. */
const DECLS: { what: string; decl: Decl }[] = [
  { what: "no declaration", decl: null },
  // The guide's example: this page is you, the others are people.
  { what: "operator as you", decl: { self: "me", people: [{ id: "me", name: "Me", callers: ["operator"] }, { id: "hana", name: "Hana", callers: [peer(HOST)] }, { id: "kim", name: "Kim", callers: [peer(OTHER)] }] } },
  // Your other computer is you too; the third is a teammate.
  { what: "your two computers as you", decl: { self: "me", people: [{ id: "me", name: "Me", callers: [peer(SELF), peer(HOST)] }, { id: "kim", name: "Kim", callers: [peer(OTHER)] }] } },
  // A declaration that names the page as someone else (a shared desk): this computer's page is still yours.
  { what: "operator as someone else", decl: { self: "me", people: [{ id: "me", name: "Me", callers: [] }, { id: "desk", name: "Front desk", callers: ["operator"] }] } },
  { what: "people, none of them you", decl: { people: [{ id: "kim", name: "Kim", callers: [peer(OTHER)] }] } },
];

/** Where the chat lives. */
const WHERE: { what: string; frame: MarkerFrame }[] = [
  { what: "here, mesh off", frame: HERE },
  { what: "here", frame: { host: null, selfNodeId: SELF } },
  { what: "on the linked computer", frame: { host: { nodeId: HOST, label: "Studio" }, selfNodeId: SELF } },
  { what: "on a linked computer not yet in the mesh state", frame: { host: { label: "studio" }, selfNodeId: SELF } },
];

const placeOf = (decl: Decl) => ({ declaration: () => decl, personOfCaller: (c: string) => decl?.people.find((p) => p.callers.includes(c)) });

/** The rule, read from who typed it: a computer (by its node identity when known, and its name), or you. */
function expected(sender: Member, decl: Decl, frame: MarkerFrame): string | undefined {
  const typist: "you" | { node?: string; name?: string } =
    sender.by === "operator" ? (frame.host ? { node: frame.host.nodeId, name: frame.host.label } : "you") : sender.by === peer(SELF) ? "you" : { node: sender.by.slice("peer:".length), name: sender.label };
  if (typist === "you") return undefined;
  const person = typist.node ? decl?.people.find((p) => p.callers.includes(peer(typist.node!))) : undefined;
  if (person) return person.id === decl?.self ? undefined : person.name;
  return typist.name || "another computer";
}

type Reader = (sender: Member, place: ReturnType<typeof placeOf>, frame: MarkerFrame) => string | undefined;

/** Each combination the reader names differently from the rule. */
function mismatches(read: Reader): string[] {
  const out: string[] = [];
  for (const t of TYPISTS)
    for (const d of DECLS)
      for (const w of WHERE) {
        // Without the mesh this computer has no node identity, and no linked computer can have recorded it.
        if (!w.frame.selfNodeId && t.sender.by !== "operator") continue;
        const want = expected(t.sender, d.decl, w.frame);
        const got = read(t.sender, placeOf(d.decl), w.frame);
        if (got !== want) out.push(`${t.what} · ${d.what} · ${w.what}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
      }
  return out;
}

test("a message's header names who really typed it, over every typist, declaration and place the chat lives", () => {
  assert.deepEqual(mismatches(memberName), []);
});

test("this computer's own page is never named, whatever the declaration says", () => {
  for (const d of DECLS) for (const w of WHERE.filter((w) => !w.frame.host)) assert.equal(memberName({ kind: "member", by: "operator" }, placeOf(d.decl), w.frame), undefined, `${d.what} · ${w.what}`);
});

test("the rule catches the reading that ignored where the chat lives and fell back to 'another computer'", () => {
  // Before the fix: the caller looked up as recorded, and `operator` with no person fell back to the nameless words.
  const before: Reader = (sender, place) => {
    const person = place.personOfCaller(sender.by);
    if (person) return person.id === place.declaration()?.self ? undefined : person.name;
    return sender.label || "another computer";
  };
  const missed = mismatches(before);
  assert.ok(missed.includes(`the holding computer's own page · no declaration · here: "another computer", want undefined`), missed.join("\n"));
  assert.ok(missed.some((m) => m.startsWith("this computer, through a linked computer's listener · no declaration · on the linked computer")), "you typing into a remote chat");
});

test("a chat's frame comes from the mesh state: the holder's node identity and name, else its id", () => {
  const mesh = { self: { nodeId: SELF }, peers: [{ id: "studio", nodeId: HOST, label: "Studio" }] };
  assert.deepEqual(markerFrame(null, mesh), { host: null, selfNodeId: SELF });
  assert.deepEqual(markerFrame("studio", mesh), { host: { nodeId: HOST, label: "Studio" }, selfNodeId: SELF });
  assert.deepEqual(markerFrame("gone", mesh), { host: { label: "gone" }, selfNodeId: SELF });
  assert.deepEqual(markerFrame(undefined, null), HERE);
});
