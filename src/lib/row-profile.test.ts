// A session row names the profile its chat started on only when it isn't this computer's default
// (§app.session-list/content-rules), decided exactly as the picker decides its Default chip
// (§chat.profiles/default): the recorded profile resolved through the listing's joined rows.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DefaultProfileInfo, JoinedProfile, ListedProfile, ProfilesListing } from "../../shared/profiles";
import type { SessionProfileField } from "../../shared/protocol";
import { isDefaultCard, joinedPickerProfiles, pickerCards, rowProfileShown, type DefaultListing } from "./profiles";
import { defaultListingOf, noteProfilesListing, rowProfileOf, rowProfileTitle } from "./row-profile";

const listed = (id: string, extra: Partial<ListedProfile> = {}): ListedProfile => ({
  id,
  label: id,
  icon: "wrench",
  description: "",
  remove: [],
  grant: [],
  singleton: false,
  limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 },
  overseerMayStart: false,
  source: "user",
  key: `user:${id}`,
  ...extra,
});
const row = (key: string, extra: Partial<JoinedProfile>): JoinedProfile => ({ key, id: key.split(":")[1]!, kind: "pair", group: "yours", name: key, footprint: "", providers: [], helperRoles: 0, ...extra });
const def = (key: string, name = key): DefaultProfileInfo => ({ key, id: key.split(":")[1]!, name, chosen: true });

const CLAUDE = row("user:claude", { name: "Claude", session: listed("claude", { label: "Claude" }) });
const REVIEWER = row("user:reviewer", { name: "Reviewer", session: listed("reviewer", { label: "Reviewer" }) });
const OPENAI = row("sova:openai", { kind: "builtin", group: "builtin", name: "OpenAI", session: listed("openai", { source: "sova", key: "sova:openai", label: "OpenAI" }) });
const REL = row("project:/w#rel", { kind: "project", group: "project", name: "Release", session: listed("rel", { source: "project", key: "project:/w#rel", project: "/w", label: "Release" }) });
const joinedListing = (joined: JoinedProfile[], d: DefaultProfileInfo | undefined): DefaultListing => ({ joined, ...(d ? { defaultProfile: d } : {}) });

const prof = (id: string, extra: Partial<SessionProfileField> = {}): SessionProfileField => ({ id, label: id, icon: "wrench", source: "user", ...extra });
const ON_CLAUDE = joinedListing([CLAUDE, REVIEWER, OPENAI, REL], def("user:claude", "Claude"));

test("a row names its profile only when it isn't the default", () => {
  assert.equal(rowProfileShown(ON_CLAUDE, prof("claude")), false, "on the default: nothing");
  assert.equal(rowProfileShown(ON_CLAUDE, prof("reviewer")), true, "another profile of yours: its name");
  assert.equal(rowProfileShown(ON_CLAUDE, prof("openai", { source: "sova" })), true, "a built-in one");
  assert.equal(rowProfileShown(ON_CLAUDE, prof("rel", { source: "project", project: "/w", projectName: "sova" })), true, "a project's");
  assert.equal(rowProfileShown(joinedListing([REL], def("project:/w#rel")), prof("rel", { source: "project", project: "/w" })), false, "a project's that is the default");
});

test("nothing to name: no profile, or the old Default's", () => {
  for (const p of [null, undefined]) assert.equal(rowProfileShown(ON_CLAUDE, p), false);
  assert.equal(rowProfileShown(ON_CLAUDE, prof("default", { source: "sova" })), false);
});

test("while the default is unknown (not read yet, or the read failed), no row names a profile", () => {
  for (const p of [prof("reviewer"), prof("claude"), prof("x", { custom: true, source: undefined })]) assert.equal(rowProfileShown(undefined, p), false);
});

test("no default at all: every chat with a profile names it", () => {
  for (const d of [undefined, { key: "sova:default", id: "off", name: "", chosen: false }]) {
    const l = joinedListing([CLAUDE], d);
    assert.equal(rowProfileShown(l, prof("claude")), true);
  }
});

test("a custom pick is never the default; a profile with no source reads as the picker keys it", () => {
  assert.equal(rowProfileShown(ON_CLAUDE, prof("claude", { custom: true, source: undefined })), true);
  assert.equal(rowProfileShown(ON_CLAUDE, prof("claude", { source: undefined })), false, "keyOf: user:claude");
  assert.equal(rowProfileShown(ON_CLAUDE, prof("reviewer", { source: undefined })), true);
});

test("a hidden row is no match, as the picker draws no card for it: the profile's own key decides", () => {
  const pair = row("user:pair", { name: "Pair", hidden: true, session: listed("solo", { key: "user:solo", label: "Pair" }) });
  assert.equal(rowProfileShown(joinedListing([pair], def("user:pair")), prof("solo")), true);
  assert.equal(rowProfileShown(joinedListing([{ ...REVIEWER, hidden: true }], def("user:reviewer")), prof("reviewer")), false);
});

test("decided as the picker decides: by the joined row the profile stands for, not by its own key", () => {
  // The default names a joined row whose session half has a key of its own: a chat started on that half is on the default.
  const pair = row("user:pair", { name: "Pair", session: listed("solo", { key: "user:solo", label: "Pair" }) });
  const l = joinedListing([pair, REVIEWER], def("user:pair", "Pair"));
  assert.equal(rowProfileShown(l, prof("solo")), false);
  assert.equal(rowProfileShown(l, prof("reviewer")), true);
  // The picker's Default chip says the same of that card.
  const full = { ...l, builtins: [], yours: [], project: { state: "none", profiles: [] }, problems: [], hidden: [], running: {}, yoursFile: "" } as unknown as ProfilesListing;
  const card = pickerCards(joinedPickerProfiles(full)).find((c) => c.key === "user:solo")!;
  assert.equal(isDefaultCard(full, card), true);
});

test("a row of yours taking a built-in's place: a chat started on the built-in is on the default", () => {
  const mine = { ...CLAUDE, replaces: "sova:claude" };
  const l = joinedListing([mine, OPENAI], def("user:claude", "Claude"));
  assert.equal(rowProfileShown(l, prof("claude", { source: "sova" })), false);
  assert.equal(rowProfileShown(joinedListing([CLAUDE, OPENAI], def("user:claude")), prof("claude", { source: "sova" })), true, "without the replacement it is another profile");
});

test("the store: rows follow the default as it changes, per host, and name none until it is known", () => {
  const peer = "peer-row-profile";
  assert.equal(defaultListingOf(peer), undefined);
  assert.equal(rowProfileOf(prof("reviewer"), peer), null, "unknown: none");
  noteProfilesListing(ON_CLAUDE, peer);
  assert.equal(rowProfileOf(prof("reviewer"), peer)?.label, "reviewer");
  assert.equal(rowProfileOf(prof("claude"), peer), null);
  // Make Default moves it: the old default's chats now name it, the new one's stop.
  noteProfilesListing(joinedListing([CLAUDE, REVIEWER], def("user:reviewer")), peer);
  assert.equal(rowProfileOf(prof("reviewer"), peer), null);
  assert.equal(rowProfileOf(prof("claude"), peer)?.label, "claude");
  // Each host by its own default: this computer's is still unknown here.
  assert.equal(rowProfileOf(prof("claude"), "another-peer"), null);
});

test("its hover text names the profile, a project's with its project", () => {
  assert.equal(rowProfileTitle(prof("Reviewer", { label: "Reviewer" })), "Profile: Reviewer");
  assert.equal(rowProfileTitle(prof("rel", { label: "Release", projectName: "sova" })), "Profile: Release · sova");
});
