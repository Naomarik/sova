// Run: npx tsx --test server/web-settings.test.ts
// Uses a throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
//
// Sova's own settings store (server/web-settings.ts): Settings → Alignment's adversarial review switch
// (`alignment.review`, and its one-time reviewer seeding) and Settings → Experimental's switches: Antigravity (Google).
// Review used to be Experimental's `adversarialReview`: a file with only that key reads it, and the first write
// migrates it, once. The Claude Code provider and "Sova runs chat modes" (`sovaModes`) used to be switches and
// are always on now, so an old file's `claudeCodeProvider` or `sovaModes` (false included) must be ignored —
// never required, never written, never dropped. Damage reads as the defaults rather than throwing, and the write path is
// re-read + merge, like web-sessions.ts, so a key another writer added is not lost.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { WebSettings } from "../shared/protocol";

const agentDir = mkdtempSync(join(tmpdir(), "sova-web-settings-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the module below computes its path
const FILE = join(agentDir, "sova", "settings.json");

const { readWebSettings, writeWebSettings } = await import("./web-settings");

const put = (text: string) => {
  mkdirSync(join(agentDir, "sova"), { recursive: true });
  writeFileSync(FILE, text);
};
const stored = () => JSON.parse(readFileSync(FILE, "utf8"));
// Every test starts with no old team-briefing or align-worker-card file: they are ignored, and no test may see another's.
const BRIEFING_FILE = join(agentDir, "team-briefing.json");
const CARD_FILE = join(agentDir, "align-worker-card.json");
beforeEach(() => {
  rmSync(BRIEFING_FILE, { force: true });
  rmSync(CARD_FILE, { force: true });
});
// "Nothing switched on" by the user: the defaults (Experimental's one switch off).
const STORAGE_ON = { chatHomes: true };
// Every Experimental switch off: only Antigravity is left in the tab.
const EXPERIMENTAL_OFF = { antigravity: false };
const NOTHING_ON = { experimental: EXPERIMENTAL_OFF, alignment: { review: false }, storage: STORAGE_ON };
const REVIEW_ON = { experimental: EXPERIMENTAL_OFF, alignment: { review: true }, storage: STORAGE_ON };

test("a missing file reads as nothing switched on", () => {
  rmSync(FILE, { force: true });
  assert.deepEqual(readWebSettings(), NOTHING_ON);
});

test("every damaged shape reads as the defaults rather than throwing", () => {
  for (const text of [
    "",
    "{",
    "null",
    "[]",
    '"a string"',
    "{}", // no version
    '{"version":2,"experimental":{}}', // a version we do not know
    '{"version":1}', // nothing in it
    '{"version":1,"experimental":null}',
    '{"version":1,"experimental":[]}',
    '{"version":1,"alignment":null}',
    '{"version":1,"alignment":{"review":"yes"}}',
  ]) {
    put(text);
    assert.deepEqual(readWebSettings(), NOTHING_ON, `for ${text || "(empty)"}`);
  }
});

test("an old file's claudeCodeProvider or sovaModes is ignored on read, whichever way it was set", () => {
  for (const key of ["claudeCodeProvider", "sovaModes"])
    for (const flag of [true, false]) {
      put(`{"version":1,"experimental":{"${key}":${flag}}}`);
      assert.deepEqual(readWebSettings(), NOTHING_ON, `${key}: ${flag}`);
    }
});

test("{} and {experimental: {}} are accepted, and so is a body naming only keys Sova doesn't know", () => {
  rmSync(FILE, { force: true });
  assert.deepEqual(writeWebSettings({}), NOTHING_ON, "experimental is no longer required");
  assert.equal(stored().version, 1);
  assert.deepEqual(writeWebSettings({ experimental: {} }), NOTHING_ON);
  assert.deepEqual(writeWebSettings({ experimental: { claudeCodeProvider: true, fromANewerBuild: "x" }, alignment: { fromANewerBuild: 1 } }), NOTHING_ON);
  assert.deepEqual(stored().experimental, {}, "an unknown key in a request is not written");
  assert.deepEqual(stored().alignment, { review: false });
});

// ── Retired: Team briefing and the plan hand-off are standard; old keys and files are ignored ──

test("a GET returns neither teamBriefing nor experimental.alignWorkerCard, and old saved files are ignored and left on disk", () => {
  rmSync(FILE, { force: true });
  writeFileSync(BRIEFING_FILE, '{"version":1,"on":true,"mode":"one"}');
  const cardFile = CARD_FILE;
  writeFileSync(cardFile, '{"version":1,"on":false}');
  assert.deepEqual(readWebSettings(), NOTHING_ON);
  assert.equal("teamBriefing" in readWebSettings(), false, "GET stops returning teamBriefing");
  assert.equal("alignWorkerCard" in readWebSettings().experimental, false, "GET stops returning experimental.alignWorkerCard");
  // A save touching another switch leaves both old files byte for byte.
  writeWebSettings({ experimental: { antigravity: true } });
  assert.equal(readFileSync(BRIEFING_FILE, "utf8"), '{"version":1,"on":true,"mode":"one"}', "the old team briefing file is untouched");
  assert.equal(readFileSync(cardFile, "utf8"), '{"version":1,"on":false}', "the old plan hand-off file is untouched");
  // A broken old file causes no error either.
  writeFileSync(BRIEFING_FILE, "{ broken");
  assert.deepEqual(readWebSettings().experimental, { antigravity: true });
  assert.equal((writeWebSettings({ experimental: { antigravity: false } }) as WebSettings).experimental.antigravity, false);
});

test("an old page's body naming teamBriefing or experimental.alignWorkerCard is accepted, those keys dropped without error, and the rest written", () => {
  rmSync(FILE, { force: true });
  rmSync(BRIEFING_FILE, { force: true });
  const oldBody = { experimental: { antigravity: true, alignWorkerCard: true }, teamBriefing: { on: true, mode: "one" }, alignment: { review: true }, storage: { chatHomes: false } };
  const saved = writeWebSettings(oldBody) as WebSettings;
  assert.deepEqual(saved, { experimental: { antigravity: true }, alignment: { review: true }, storage: { chatHomes: false } });
  assert.deepEqual(stored().experimental, { antigravity: true }, "neither retired key is written into this file");
  assert.equal(existsSync(BRIEFING_FILE), false, "no old file is written");
  assert.equal(existsSync(CARD_FILE), false, "no old plan file is written");
  // Any shape under the retired keys is ignored, not validated.
  for (const retired of [
    { teamBriefing: { on: "yes" } },
    { teamBriefing: [] },
    { teamBriefing: null },
    { experimental: { alignWorkerCard: "yes" } },
    { experimental: { alignWorkerCard: null } },
    { experimental: { alignWorkerCard: true, antigravity: false } },
  ]) {
    const r = writeWebSettings(retired);
    assert.ok(!("error" in r), `old body ${JSON.stringify(retired)} is answered without error`);
  }
  assert.equal(stored().experimental.alignWorkerCard, undefined);
  assert.equal(stored().teamBriefing, undefined);
});

test("a body that isn't an object, or whose parts aren't objects, is refused and changes nothing on disk", () => {
  put('{"version":1,"experimental":{"claudeCodeProvider":true}}');
  const before = readFileSync(FILE, "utf8");
  for (const body of [null, undefined, [], "nope", { experimental: null }, { experimental: [] }, { experimental: "on" }, { alignment: null }, { alignment: true }, { alignment: { review: "yes" } }]) {
    const result = writeWebSettings(body);
    assert.ok("error" in result, `expected a refusal for ${JSON.stringify(body) ?? "undefined"}`);
  }
  assert.deepEqual(writeWebSettings({ alignment: { review: "on" } }), { error: "Expected alignment.review to be a boolean" });
  assert.equal(readFileSync(FILE, "utf8"), before);
});

test("a write re-reads the file, keeping every key it does not know about, the old provider key included", () => {
  put('{"version":1,"somethingElse":{"keep":"me"},"experimental":{"claudeCodeProvider":false,"other":7},"alignment":{"later":1}}');
  writeWebSettings({ experimental: {} });
  const after = stored();
  assert.deepEqual(after.somethingElse, { keep: "me" }, "an unknown top-level key survived");
  assert.equal(after.experimental.other, 7, "an unknown experimental key survived");
  assert.equal(after.experimental.claudeCodeProvider, false, "the old key is left as it was, never rewritten");
  assert.equal(after.alignment.later, 1, "an unknown alignment key survived");
});

test("a corrupt file is replaced rather than blocking the write", () => {
  put("{ this is not json");
  assert.deepEqual(writeWebSettings({ experimental: {} }), NOTHING_ON);
  assert.deepEqual(stored(), { version: 1, experimental: {}, alignment: { review: false }, storage: {} });
});

// ── Sova runs chat modes, always: an old switch is neither read nor written ─────────────────────

test("a request naming the retired sovaModes switch, any value, is accepted and writes nothing of it; a stored one is kept as it was", () => {
  put('{"version":1,"experimental":{"sovaModes":false,"other":7},"alignment":{"review":true}}');
  for (const value of [false, true, "off"]) {
    assert.deepEqual(writeWebSettings({ experimental: { sovaModes: value } }), REVIEW_ON, `for ${JSON.stringify(value)}`);
    assert.deepEqual(stored().experimental, { sovaModes: false, other: 7 }, "the old value is left as it was, never rewritten");
  }
  rmSync(FILE, { force: true });
  writeWebSettings({ experimental: { sovaModes: false } });
  assert.deepEqual(stored().experimental, {}, "never written into a new file");
});

// ── Slim tools, retired: every main chat gets them; an old setting is neither read nor written ──

test("a request naming the retired slimTools setting, any value, is accepted and writes nothing of it; a stored one is kept as it was", () => {
  put('{"version":1,"experimental":{"slimTools":"fold","other":7},"alignment":{"review":true}}');
  assert.deepEqual(readWebSettings(), REVIEW_ON, "a stored value is not read");
  for (const value of ["off", "fold", "turbo", true, 7]) {
    assert.deepEqual(writeWebSettings({ experimental: { slimTools: value } }), REVIEW_ON, `an older page's ${JSON.stringify(value)} gets a normal answer`);
    assert.deepEqual(stored().experimental, { slimTools: "fold", other: 7 }, "the old value is left as it was, never rewritten");
  }
  rmSync(FILE, { force: true });
  writeWebSettings({ experimental: { slimTools: "off" } });
  assert.deepEqual(stored().experimental, {}, "never written into a new file");
});

// ── The migration: Experimental's adversarialReview becomes alignment.review, once ──────────────

test("a file with only experimental.adversarialReview reads it as the review switch", () => {
  put('{"version":1,"experimental":{"adversarialReview":true}}');
  assert.deepEqual(readWebSettings(), REVIEW_ON);
  put('{"version":1,"experimental":{"adversarialReview":false}}');
  assert.deepEqual(readWebSettings(), NOTHING_ON);
});

test("the first write stores it as alignment.review, and from then on the old key is never read", () => {
  put('{"version":1,"experimental":{"adversarialReview":true},"seeded":{"adversarialReview":true}}');
  assert.deepEqual(writeWebSettings({}), REVIEW_ON, "a write that names no review keeps the migrated value");
  assert.deepEqual(stored().alignment, { review: true });
  assert.equal(stored().experimental.adversarialReview, true, "the old key is left as it was");
  writeWebSettings({ alignment: { review: false } });
  assert.deepEqual(readWebSettings(), NOTHING_ON, "alignment.review wins over the old key");
  assert.equal(stored().experimental.adversarialReview, true);
  // An unknown experimental key in a request: an old browser's Experimental switch moves nothing.
  writeWebSettings({ experimental: { adversarialReview: true } });
  assert.deepEqual(readWebSettings(), NOTHING_ON);
});

// ── Adversarial review (§chat.alignment-review/flag, /route) ─────────────────────────────────
const { readSubagentProfiles, writeSubagentProfiles, defaultReviewer } = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
const { delegateDefaults } = await import("../pi-config/extensions/mode/delegate.ts");
const profile = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, delegate: delegateDefaults().profiles, teams: null, members: null, specWriter: null, ...extra });
const library = () => {
  const s = readSubagentProfiles(agentDir);
  assert.equal(s.state, "ok");
  return s.state === "ok" ? s.value.profiles : [];
};
const libraryFile = join(agentDir, "subagent-profiles.json");

test("alignment.review: a boolean switch, off by default; a non-boolean is refused", () => {
  rmSync(FILE, { force: true });
  assert.deepEqual(readWebSettings(), NOTHING_ON);
  assert.deepEqual(writeWebSettings({ alignment: { review: "yes" } }), { error: "Expected alignment.review to be a boolean" });
});

test("saving it off writes nothing to the profiles", () => {
  rmSync(FILE, { force: true });
  writeSubagentProfiles(agentDir, { version: 1, profiles: [profile("a")] });
  const before = readFileSync(libraryFile, "utf8");
  assert.deepEqual(writeWebSettings({ alignment: { review: false } }), NOTHING_ON);
  writeWebSettings({});
  assert.equal(readFileSync(libraryFile, "utf8"), before);
  assert.equal(stored().seeded, undefined);
});

test("the first save that turns it on seeds keyless profiles once; None and own routes stay; off and on again seeds nothing", () => {
  rmSync(FILE, { force: true });
  const own = { primary: { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" }, fallback: null };
  writeSubagentProfiles(agentDir, { version: 1, profiles: [profile("bare"), profile("none", { reviewer: null }), profile("own", { reviewer: own })] });
  assert.deepEqual(writeWebSettings({ alignment: { review: true } }), REVIEW_ON);
  const [bare, none, mine] = library();
  assert.deepEqual(bare!.reviewer, defaultReviewer());
  assert.equal(none!.reviewer, null);
  assert.deepEqual(mine!.reviewer, own);
  assert.deepEqual(stored().seeded, { adversarialReview: true });
  // A profile added later without a reviewer, then off and on again: the seeding already ran.
  writeSubagentProfiles(agentDir, { version: 1, profiles: [...library(), profile("later")] });
  const before = readFileSync(libraryFile, "utf8");
  writeWebSettings({ alignment: { review: false } });
  writeWebSettings({ alignment: { review: true } });
  assert.equal(readFileSync(libraryFile, "utf8"), before, "idempotent: nothing written the second time");
  assert.equal("reviewer" in library().find((p) => p.id === "later")!, false);
});

test("a host that seeded under Experimental's switch is not seeded again by Alignment's", () => {
  put('{"version":1,"experimental":{"adversarialReview":false},"seeded":{"adversarialReview":true}}');
  writeSubagentProfiles(agentDir, { version: 1, profiles: [profile("keyless")] });
  const before = readFileSync(libraryFile, "utf8");
  writeWebSettings({ alignment: { review: true } });
  assert.equal(readFileSync(libraryFile, "utf8"), before, "the seeded mark moved with the switch");
});

test("a malformed library is never overwritten, and the seeding waits for a later save", () => {
  rmSync(FILE, { force: true });
  writeFileSync(libraryFile, "{ broken");
  writeWebSettings({ alignment: { review: true } });
  assert.equal(readFileSync(libraryFile, "utf8"), "{ broken");
  assert.equal(stored().seeded, undefined, "unmarked: retried later");
  assert.equal(stored().alignment.review, true, "the switch itself saved");
  writeSubagentProfiles(agentDir, { version: 1, profiles: [profile("fixed")] });
  writeWebSettings({ alignment: { review: true } });
  assert.deepEqual(library()[0]!.reviewer, defaultReviewer());
  assert.deepEqual(stored().seeded, { adversarialReview: true });
});

test("the storage switch: on unless stored false; a write takes only a boolean; an older Sova's autoCompress is ignored, never an error", () => {
  put(JSON.stringify({ version: 1, storage: { autoCompress: false } }));
  assert.deepEqual(readWebSettings().storage, STORAGE_ON);
  assert.deepEqual((writeWebSettings({ storage: { chatHomes: false } }) as WebSettings).storage, { chatHomes: false });
  assert.deepEqual((writeWebSettings({ storage: { autoCompress: true } }) as WebSettings).storage, { chatHomes: false });
  assert.deepEqual(writeWebSettings({ storage: { chatHomes: "no" } }), { error: "Expected storage.chatHomes to be a boolean" });
  assert.equal("error" in writeWebSettings({ storage: [] }), true);
  assert.deepEqual(readWebSettings().storage, { chatHomes: false });
});

test("Antigravity (Google): off unless stored true; a write takes only a boolean and leaves the file's other keys as they were", () => {
  rmSync(FILE, { force: true });
  assert.equal(readWebSettings().experimental.antigravity, false);
  for (const value of ["yes", 1, null]) assert.deepEqual(writeWebSettings({ experimental: { antigravity: value } }), { error: "Expected experimental.antigravity to be a boolean" });
  put('{"version":1,"experimental":{"slimTools":"fold"}}');
  assert.deepEqual((writeWebSettings({ experimental: { antigravity: true } }) as WebSettings).experimental, { antigravity: true }, "only Antigravity is this file's switch");
  assert.deepEqual(stored().experimental, { slimTools: "fold", antigravity: true }, "a retired key stored earlier is left as it was");
  assert.equal(readWebSettings().experimental.antigravity, true);
  put('{"version":1,"experimental":{"antigravity":"true"}}');
  assert.equal(readWebSettings().experimental.antigravity, false, "only a stored true turns it on");
  assert.deepEqual((writeWebSettings({ experimental: { antigravity: false } }) as WebSettings).experimental, EXPERIMENTAL_OFF);
});
