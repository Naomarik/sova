import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LIMITS, type JoinedProfile, type Profile } from "../../shared/profiles";
import type { SubagentProfile } from "../../shared/subagent-profiles";
import type { WorkerChoice } from "../../shared/protocol";
import { firstIssue } from "../../shared/form-rules";
import { PROFILE_NAME_OFF } from "../../shared/profile-limits";
import {
  alsoUsedBy,
  canonical,
  chatRefOf,
  choiceOfRef,
  draftOf,
  footprintOfDraft,
  listGroups,
  OFF_KEY,
  profilesDraftFields,
  setAllTo,
  sharersOf,
  typedDraft,
  withDeleted,
  deleteRefusal,
  derivedDefaultOf,
  withDuplicate,
  withMadeYours,
  builtInLine,
  editTarget,
  withReset,
  yoursFromBuiltinLine,
  withNewProfile,
  type ProfilesDraft,
} from "./profiles-settings";

const w = (backend: WorkerChoice["backend"], model: string, effort: string): WorkerChoice => ({ backend, model, effort });
function lib(id: string, name: string, over: Partial<SubagentProfile> = {}): SubagentProfile {
  return {
    id,
    name,
    delegate: {
      planning: { primary: w("claude-code", "claude-opus-5-5", "medium"), fallback: null },
      investigation: { primary: w("claude-code", "claude-opus-5-5", "high"), fallback: null },
      routine: { primary: w("pi", "zai/glm-5.3", "low"), fallback: w("claude-code", "claude-opus-5-5", "low") },
      complex: { primary: w("claude-code", "claude-opus-5-5", "xhigh"), fallback: null },
    },
    teams: null,
    members: null,
    specWriter: { primary: w("claude-code", "claude-opus-5-5", "high"), fallback: null },
    ...over,
  };
}
function session(id: string, label: string, over: Partial<Profile> = {}): Profile {
  return { id, label, icon: "grid", description: "", remove: [], grant: [], singleton: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false, ...over };
}
function joined(over: Partial<JoinedProfile> & Pick<JoinedProfile, "key" | "kind" | "group" | "name">): JoinedProfile {
  return { id: over.key.split(":").pop()!, footprint: "fp", providers: [], helperRoles: 0, ...over };
}
const OFF = joined({ key: OFF_KEY, id: "off", kind: "off", group: "builtin", name: "Off", footprint: "Keeps the chat's own model" });
const claude = joined({ key: "user:claude", kind: "pair", group: "yours", name: "Claude", session: { ...session("claude", "Claude", { model: "claude-code-cli/claude-opus-5-5", thinking: "high", subagents: "c" }), source: "user", key: "user:claude" }, libraryId: "c", library: lib("c", "Claude"), footprint: "Opus 5.5 + glm-5.3" });
const twin = joined({ key: "user:twin", kind: "pair", group: "yours", name: "Twin", session: { ...session("twin", "Twin", { subagents: "c" }), source: "user", key: "user:twin" }, libraryId: "c", library: lib("c", "Claude") });
const libOnly = joined({ key: "library:fast", kind: "library", group: "yours", name: "Fast", libraryId: "fast", library: lib("fast", "Fast") });
const project = joined({ key: "project:/r#rel", kind: "project", group: "project", name: "Release checker", approval: "needed", libraryId: "c", library: lib("c", "Claude") });
const builtinClaude = joined({ key: "sova:claude", kind: "builtin", group: "builtin", name: "Claude", session: { ...session("claude", "Claude", { model: "claude-code-cli/claude-opus-5-5", thinking: "medium", mode: "delegate" }), source: "sova", key: "sova:claude" }, libraryId: "claude", library: lib("claude", "Claude"), providers: ["claude"] });
const builtinOpenai = joined({ key: "sova:openai", kind: "builtin", group: "builtin", name: "OpenAI", session: { ...session("openai", "OpenAI", { model: "openai-codex/gpt-6.2-sol", thinking: "medium" }), source: "sova", key: "sova:openai" }, libraryId: "openai", library: lib("openai", "OpenAI", { teams: null, specWriter: null }), providers: ["openai-codex"] });
const WIRE = [OFF, claude, twin, libOnly, project, builtinOpenai];

test("the draft holds yours only, each library half once, and the default", () => {
  const d = draftOf(WIRE, "user:claude");
  assert.deepEqual(d.rows.map((r) => r.key), ["user:claude", "user:twin", "library:fast"], "no Off, no project's");
  assert.deepEqual(Object.keys(d.library).sort(), ["c", "fast"], "a shared half is one entry");
  assert.equal(d.rows[0]!.model, "claude-code-cli/claude-opus-5-5");
  assert.equal(d.rows[2]!.starts, null, "a library-only profile has no When a Chat Starts half yet");
  assert.equal(d.default, "user:claude");
  assert.ok(!("id" in d.library.c!) && !("name" in d.library.c!), "a half is the library profile less its id and name");
});

test("the list: Yours in the draft's order, This project, then Built in; chips by key; never a row for no profile", () => {
  const d = draftOf(WIRE, "user:claude");
  const g = listGroups(d, WIRE, d);
  assert.deepEqual(g.yours.map((r) => r.name), ["Claude", "Twin", "Fast"]);
  assert.deepEqual(g.project.map((r) => r.name), ["Release checker"]);
  assert.deepEqual(g.builtin.map((r) => r.key), ["sova:openai"], "an older server's Off row is left out");
  assert.equal(g.yours[0]!.isDefault, true);
  assert.equal(g.project[0]!.needsApproval, true, "a project profile needing approval says so");
  assert.equal(g.yours[0]!.footprint, "Opus 5.5 + glm-5.3", "an unchanged profile keeps the server's footprint");
  const renamed: ProfilesDraft = JSON.parse(JSON.stringify(d));
  renamed.rows[0]!.model = null;
  renamed.library.c!.delegate.routine.primary = w("claude-code", "claude-opus-5-5", "low");
  assert.equal(listGroups(renamed, WIRE, d).yours[0]!.footprint, "Opus 5.5", "an edited one is worked out from the draft");
  const builtinDefault = { ...d, default: "sova:openai" };
  assert.equal(listGroups(builtinDefault, WIRE, d).builtin[0]!.isDefault, true, "a built-in profile can be the default");
  assert.equal(listGroups(d, [claude], d).builtin.length, 0, "no built-in rows sent: none listed (the Built in heading goes with them)");
});

test("the This chat chip: on the row of the chat's profile, in any group; none with no chat", () => {
  const d = draftOf(WIRE, "user:claude");
  const chips = (thisChat: string | null) => {
    const g = listGroups(d, WIRE, d, thisChat);
    return [...g.yours, ...g.project, ...g.builtin].filter((r) => r.thisChat).map((r) => r.key);
  };
  assert.deepEqual(chips("library:fast"), ["library:fast"]);
  assert.deepEqual(chips("sova:openai"), ["sova:openai"], "a built-in one");
  assert.deepEqual(chips("user:claude"), ["user:claude"], "beside Default: both chips on one row");
  assert.equal(listGroups(d, WIRE, d, "user:claude").yours[0]!.isDefault, true);
  assert.deepEqual(chips(null), []);
  assert.deepEqual(chips("user:gone"), []);
  // Helpers in effect named by their library id: the row whose helpers they are.
  assert.deepEqual(chips("library:c"), ["user:claude"], "a pair linking them (a built-in's copy of yours)");
  assert.deepEqual(chips("library:fast"), ["library:fast"]);
  assert.deepEqual(chips("library:openai"), ["sova:openai"], "a built-in one");
  assert.deepEqual(chips("library:gone"), []);
  // Read before a built-in's copy of yours was saved: the built-in's key goes to the copy that replaces it.
  const copy = joined({ key: "user:claude-copy", kind: "pair", group: "yours", name: "Claude", libraryId: "claude", replaces: "sova:claude" });
  const g = listGroups(draftOf([copy], "user:claude-copy"), [copy], null, "sova:claude");
  assert.deepEqual(g.builtin.filter((r) => r.thisChat).map((r) => r.key), ["user:claude-copy"], "listed under Built in, in the built-in's place");
});

test("a built-in profile's line names the account it is for and that a change makes it yours; a copy says it is yours", () => {
  assert.equal(builtInLine(["openai-codex"]), "Built in for your OpenAI account. Your changes make it yours.");
  assert.equal(builtInLine(["ollama-cloud"]), "Built in for your Ollama Cloud account. Your changes make it yours.");
  assert.equal(builtInLine(["claude", "openai-codex"]), "Built in. Your changes make it yours.", "more than one account: none named");
  assert.equal(yoursFromBuiltinLine("Claude"), "Yours, changed from the built-in Claude. Sova's updates to Claude no longer reach it.");
});

test("a built-in's first change: a copy under Yours with the built-in's name and both its parts; refused when one of yours has the name", () => {
  const d = draftOf(WIRE, "user:claude");
  const out = withMadeYours(d, builtinOpenai);
  assert.ok(out.key);
  const r = out.draft.rows.find((x) => x.key === out.key)!;
  assert.equal(r.name, "OpenAI", "the built-in's own name, so once saved it takes its place");
  assert.deepEqual([r.model, r.thinking], ["openai-codex/gpt-6.2-sol", "medium"]);
  assert.equal(canonical(out.draft.library[r.lib!]), canonical({ ...lib("openai", "OpenAI", { teams: null, specWriter: null }), id: undefined, name: undefined }), "the helpers, less id and name");
  assert.notEqual(r.lib, "openai", "its own library half, never the built-in's id");
  const mine = withMadeYours(d, builtinClaude);
  assert.equal(mine.key, null, "Claude is already one of yours");
  assert.equal(mine.draft, d);
  const starts = withMadeYours(draftOf([], "sova:claude"), builtinClaude);
  assert.equal(starts.draft.rows[0]!.starts?.mode, "delegate", "When a Chat Starts comes too");
  assert.equal(starts.draft.default, "sova:claude", "the default stays where it was: nothing moves it but Make Default");
});

test("editing a built-in one in place: its first change makes one copy of yours, which every later change goes to", () => {
  const d = draftOf(WIRE, "user:claude");
  const first = editTarget(d, {}, WIRE, "sova:openai");
  assert.notEqual(first.to, "sova:openai");
  assert.deepEqual(first.copies, { "sova:openai": first.to });
  const copy = first.draft.rows.find((r) => r.key === first.to)!;
  assert.deepEqual([copy.name, copy.model], ["OpenAI", "openai-codex/gpt-6.2-sol"], "the built-in's name and parts, so once saved it takes its place");
  assert.equal(first.draft.default, "user:claude", "the default stays where it was");
  const again = editTarget(first.draft, first.copies, WIRE, "sova:openai");
  assert.deepEqual([again.to, again.draft === first.draft, again.draft.rows.length], [first.to, true, d.rows.length + 1], "no second copy");
  // Yours are edited as they are, and a built-in whose name one of yours has is left (that one already takes its place).
  assert.equal(editTarget(d, {}, WIRE, "user:claude").to, "user:claude");
  assert.equal(editTarget(d, {}, [...WIRE, builtinClaude], "sova:claude").to, "sova:claude");
});

test("an edited built-in one is listed under Built in, in the built-in one's place, with Reset to Built-in", () => {
  const deepseek = joined({ key: "sova:deepseek", kind: "builtin", group: "builtin", name: "DeepSeek", id: "deepseek" });
  const wire = [builtinOpenai, deepseek];
  const d = draftOf(wire, "sova:openai");
  // A draft copy: under Built in where OpenAI was (Sova's order: Claude, OpenAI, DeepSeek), never under Yours.
  const first = editTarget(d, {}, wire, "sova:openai");
  const g = listGroups(first.draft, wire, d, null, first.copies);
  assert.deepEqual([g.yours.map((r) => r.key), g.builtin.map((r) => [r.key, r.editedBuiltin])], [[], [[first.to, true], ["sova:deepseek", false]]]);
  // Saved: the server's row of yours with `replaces` sits there too, after a shipped Claude.
  const copy = joined({ key: "user:openai", kind: "pair", group: "yours", name: "OpenAI", id: "openai", replaces: "sova:openai" });
  const saved = [builtinClaude, deepseek, copy];
  const s2 = draftOf(saved, "user:openai");
  assert.deepEqual(listGroups(s2, saved, s2).builtin.map((r) => r.key), ["sova:claude", "user:openai", "sova:deepseek"]);
  // Reset leaves the draft even as the default (Delete would be refused), its library half with it.
  assert.equal(deleteRefusal(s2, "user:openai"), "Make another profile the default first.");
  const reset = withReset(first.draft, first.to);
  assert.deepEqual([reset.rows.length, Object.keys(reset.library).length], [d.rows.length, Object.keys(d.library).length]);
  assert.equal(withReset(s2, "user:openai").rows.length, 0);
});

test("the footprint: distinct models, the chat's own first, at most 3 then +N; none reads as the chat's own", () => {
  const h = { ...lib("x", "x") } as SubagentProfile;
  h.delegate.planning.primary = w("pi", "a/one", "low");
  h.delegate.investigation.primary = w("pi", "b/two", "low");
  h.delegate.routine.primary = w("pi", "c/three", "low");
  h.delegate.complex.primary = w("pi", "d/four", "low");
  h.specWriter = null;
  const row = { key: "k", name: "n", starts: null, model: "claude-code-cli/claude-opus-5-5", thinking: null, lib: "x" };
  assert.equal(footprintOfDraft(row, h), "Opus 5.5 + one + two +2");
  assert.equal(footprintOfDraft({ ...row, model: null, lib: null }, undefined), "Keeps the chat's own model");
  assert.equal(footprintOfDraft({ ...row, model: null }, { ...h, members: w("pi", "z/members", "low") as never }), "one + two + three +1", "a saved members value is no model of the profile's");
});

test("Set All To: every model row to the pick on its own backend, This chat included; each effort kept where the model takes it", () => {
  const d = draftOf(WIRE, "user:claude");
  d.library.c!.specReviewer = { primary: w("claude-code", "claude-opus-5-5", "medium"), fallback: w("pi", "a/b", "low") };
  const next = setAllTo(d, "user:claude", { backend: "pi", model: "openai/gpt-6.1-sol" }, {
    efforts: () => ["low", "medium", "high"],
    levels: () => ["off", "low", "medium"],
  });
  const h = next.library.c!;
  assert.deepEqual(Object.values(h.delegate).map((r) => [r.primary.backend, r.primary.model, r.primary.effort]), [
    ["pi", "openai/gpt-6.1-sol", "medium"],
    ["pi", "openai/gpt-6.1-sol", "high"],
    ["pi", "openai/gpt-6.1-sol", "low"],
    ["pi", "openai/gpt-6.1-sol", ""],
  ], "xhigh isn't the new model's: left blank, so Save waits");
  assert.deepEqual(h.specWriter!.primary, w("pi", "openai/gpt-6.1-sol", "high"));
  assert.deepEqual(h.specReviewer, { primary: w("pi", "openai/gpt-6.1-sol", "medium"), fallback: w("pi", "a/b", "low") });
  assert.deepEqual(h.delegate.routine.fallback, w("claude-code", "claude-opus-5-5", "low"), "fallbacks stay");
  assert.equal(h.teams, null, "a row holding no model (the roles on the default model) stays");
  assert.equal(h.members, null);
  const withMembers: ProfilesDraft = JSON.parse(JSON.stringify(d));
  withMembers.library.c!.members = w("pi", "zai/glm-5.3", "low") as never;
  const set = setAllTo(withMembers, "user:claude", { backend: "pi", model: "openai/gpt-6.1-sol" }, { efforts: () => null, levels: () => null });
  assert.deepEqual(set.library.c!.members, w("pi", "zai/glm-5.3", "low"), "Set All has no Members target: a saved value is left as it is");
  const chat = next.rows.find((r) => r.key === "user:claude")!;
  assert.equal(chat.model, "openai/gpt-6.1-sol", "This chat moves too");
  assert.equal(chat.thinking, "", "high isn't on the new model's ladder: left blank, as a helper row's is");
  assert.equal(d.library.c!.delegate.planning.primary.model, "claude-opus-5-5", "the draft it was given is untouched");
  assert.notEqual(firstIssue(profilesDraftFields(next, d)), null, "a blanked effort holds Save");
  // This chat's blank effort holds Save on its own, every helper row complete (§app.settings-dialog/profile-set-all).
  const onlyChat = setAllTo(d, "user:claude", { backend: "pi", model: "openai/gpt-6.1-sol" }, { efforts: () => null, levels: () => ["off", "low"] });
  assert.equal(firstIssue(profilesDraftFields(onlyChat, d))?.message, "Claude's This chat rows each need a model and an effort.");
  const chosen: ProfilesDraft = JSON.parse(JSON.stringify(onlyChat));
  chosen.rows[0]!.thinking = "low";
  assert.equal(firstIssue(profilesDraftFields(chosen, d)), null, "choosing an effort clears it");
  chosen.rows[0]!.thinking = null;
  assert.equal(firstIssue(profilesDraftFields(chosen, d)), null, "so does Its default (no effort saved)");
  const kept = setAllTo(d, "user:claude", { backend: "claude-code", model: "claude-sonnet-5-5" }, { efforts: () => null, levels: () => null });
  assert.equal(kept.rows[0]!.model, "claude-code-cli/claude-sonnet-5-5", "a Claude Code pick is the chat's claude-code-cli ref");
  assert.equal(kept.rows[0]!.thinking, "high", "a ladder nobody can say keeps the effort");
  assert.ok(Object.values(kept.library.c!.delegate).every((r) => r.primary.effort !== ""), "efforts nobody can check are kept");
});

test("the chat's own ref and a helper's pick map both ways", () => {
  assert.equal(chatRefOf("claude-code", "claude-opus-5-5"), "claude-code-cli/claude-opus-5-5");
  assert.equal(chatRefOf("pi", "zai/glm-5.3"), "zai/glm-5.3");
  assert.deepEqual(choiceOfRef("claude-code-cli/claude-opus-5-5"), { backend: "claude-code", model: "claude-opus-5-5" });
  assert.deepEqual(choiceOfRef("zai/glm-5.3"), { backend: "pi", model: "zai/glm-5.3" });
});

test("Also used by: the other profiles linking the same library half, yours then the project's", () => {
  const d = draftOf(WIRE, "user:claude");
  assert.deepEqual(sharersOf(d, "user:claude", WIRE), ["Twin", "Release checker"]);
  assert.deepEqual(sharersOf(d, "library:fast", WIRE), []);
  assert.equal(alsoUsedBy([]), null);
  assert.equal(alsoUsedBy(["Twin"]), "Also used by Twin");
  assert.equal(alsoUsedBy(["Twin", "Release checker"]), "Also used by Twin and Release checker");
  assert.equal(alsoUsedBy(["A", "B", "C", "D"]), "Also used by A and 3 others");
});

test("New Profile: under Yours, named New profile, the source's models, both halves; Duplicate copies its own half", () => {
  const d = draftOf(WIRE, "user:claude");
  const src = d.rows[0]!;
  const { draft, key } = withNewProfile(d, { model: src.model, thinking: src.thinking, helpers: d.library.c! }, null);
  const row = draft.rows.at(-1)!;
  assert.equal(row.key, key);
  assert.equal(row.name, "New profile");
  assert.equal(row.model, src.model);
  assert.ok(row.starts, "a new profile has both halves");
  assert.notEqual(row.lib, "c", "its own library half, never the source's");
  assert.equal(canonical(draft.library[row.lib!]), canonical(d.library.c));
  assert.equal(withNewProfile(draft, null, d.library.c!).draft.rows.at(-1)!.name, "New profile 2");
  const dup = withDuplicate(d, "user:twin", null);
  const copy = dup.draft.rows.at(-1)!;
  assert.equal(copy.name, "Twin copy");
  assert.notEqual(copy.lib, "c");
  // A saved Members value stays with its profile and never goes to a new one.
  const held: ProfilesDraft = JSON.parse(JSON.stringify(d));
  held.library.c!.members = w("pi", "zai/glm-5.3", "low") as never;
  const heldDup = withDuplicate(held, "user:twin", null);
  assert.equal(heldDup.draft.library[heldDup.draft.rows.at(-1)!.lib!]!.members, null, "a Duplicate holds none");
  const heldNew = withNewProfile(held, { model: null, thinking: null, helpers: held.library.c! }, null);
  assert.equal(heldNew.draft.library[heldNew.draft.rows.at(-1)!.lib!]!.members, null, "nor does a New Profile copied from it");
  assert.deepEqual(heldDup.draft.library.c!.members, w("pi", "zai/glm-5.3", "low"), "the original keeps it");
});

test("Delete: refused for the default; a library half another profile links stays, the last one's goes", () => {
  const d = draftOf(WIRE, "user:claude");
  assert.equal(withDeleted(d, "user:claude"), "Make another profile the default first.");
  const one = withDeleted(d, "user:twin") as ProfilesDraft;
  assert.ok(one.library.c, "Claude still links it");
  const two = withDeleted({ ...one, default: OFF_KEY }, "user:claude") as ProfilesDraft;
  assert.equal(two.library.c, undefined, "nobody links it now");
});

test("Delete on a default only the accounts give (a Make It Yours copy nobody made the default) is allowed, as the server allows it; a chosen one is refused", () => {
  const d = draftOf(WIRE, "user:claude");
  const derived = derivedDefaultOf({ defaultProfile: { key: "user:claude", chosen: false, fromAccounts: true } });
  assert.equal(derived, "user:claude");
  assert.equal(deleteRefusal(d, "user:claude", derived), null, "the editor's Delete is enabled");
  const gone = withDeleted(d, "user:claude", derived) as ProfilesDraft;
  assert.equal(typeof gone, "object");
  assert.equal(gone.rows.some((r) => r.key === "user:claude"), false);
  assert.equal(gone.default, "user:claude", "no default written: the save deletes it last, and the built-in one comes back");
  // Chosen (a file names it), or derived from the older default files: refused, as before.
  for (const l of [{ defaultProfile: { key: "user:claude", chosen: true } }, { defaultProfile: { key: "user:claude", chosen: false } }, null]) {
    assert.equal(deleteRefusal(d, "user:claude", derivedDefaultOf(l)), "Make another profile the default first.", JSON.stringify(l));
    assert.equal(withDeleted(d, "user:claude", derivedDefaultOf(l)), "Make another profile the default first.");
  }
  // Made the default in this draft (Make Default pressed, not saved yet): chosen, so refused.
  const picked = draftOf(WIRE, "user:twin");
  picked.default = "user:claude";
  assert.equal(deleteRefusal(picked, "user:claude", derivedDefaultOf({ defaultProfile: { key: "user:twin", chosen: false, fromAccounts: true } })), "Make another profile the default first.");
});

test("what Save waits for: a name's rules, then each library half's rows, in the editor's sentences", () => {
  const d = draftOf(WIRE, "user:claude");
  assert.equal(firstIssue(profilesDraftFields(d, d)), null);
  const bad = (edit: (x: ProfilesDraft) => void) => {
    const x: ProfilesDraft = JSON.parse(JSON.stringify(d));
    edit(x);
    return firstIssue(profilesDraftFields(x, d))?.message ?? null;
  };
  assert.equal(bad((x) => (x.rows[1]!.name = "claude")), "Another profile has this name.");
  assert.equal(bad((x) => (x.rows[1]!.name = "Off")), PROFILE_NAME_OFF);
  assert.equal(bad((x) => (x.rows[1]!.name = "x".repeat(49))), "Profile name can be at most 48 characters.");
  assert.equal(bad((x) => (x.library.fast!.delegate.planning.primary.effort = "")), "Fast's Delegate rows each need a model and an effort.");
  assert.match(bad((x) => (x.rows[0]!.starts!.grant = ["sessions.read"], ((x.rows[0]!.starts!.limits as unknown as Record<string, unknown>).hops = "1."))) ?? "", /Hops/);
});

test("an older profile's longer name reads until renamed", () => {
  const long = "y".repeat(55);
  const old = joined({ key: "user:old", kind: "session", group: "yours", name: long, session: { ...session("old", long), source: "user", key: "user:old" } });
  const d = draftOf([OFF, old], OFF_KEY);
  assert.equal(firstIssue(profilesDraftFields(d, d)), null, "kept as it is, it saves");
  const renamed: ProfilesDraft = JSON.parse(JSON.stringify(d));
  renamed.rows[0]!.name = long + "z";
  assert.equal(firstIssue(profilesDraftFields(renamed, d))?.message, "Profile name can be at most 48 characters.");
});

test("a limit box's typed text saves as its number", () => {
  const d = draftOf(WIRE, "user:claude");
  const x: ProfilesDraft = JSON.parse(JSON.stringify(d));
  (x.rows[0]!.starts!.limits as unknown as Record<string, unknown>).hops = "7";
  assert.equal(typedDraft(x).rows[0]!.starts!.limits.hops, 7);
});

test("a save's notes are the profiles it touched, one banner's worth; a note about another profile isn't this save's", async () => {
  const { notesFor } = await import("./profiles-draft");
  const notes = ["OpenAI: Planning primary: gpt-6.1-sol isn't offered by pi", "Claude: Routine fallback: not verified", "Not verified, because pi couldn't list its models: Claude: Planning, Ollama: Routine"];
  assert.deepEqual(notesFor(notes, new Set(["Claude"])), [notes[1], notes[2]]);
  assert.deepEqual(notesFor(notes, new Set(["Tester"])), []);
});
