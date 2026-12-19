// Settings → Merge Queue's project values (`merge-def` store, <project>/.sova/project.json), one read point (rule R3,
// the template of read-point-session-titles.test.ts): the project-file settings in force come from
// shared/project-contract.ts mergeDefInForce, read afresh at every call from the project's working file, parsed whole and
// strictly with parseDefinition. Generated per setting: write the working file with A, read; write B, read; rewrite it
// by hand, in place, keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second
// save or the hand edit. Then what is stored and why: a missing, unreadable or malformed file, another version, or one
// value the parser refuses makes every value its default (the queue reads no definition); review is stored true when a
// kit folder is named; each project root is its own. The save path is Merge Queue's own confirm commit and is not
// touched. Then the scans: only the owner opens the working project file, the committed/branch reads (queue, worktrees
// git show, rules) and the save path are named readers with reasons, every caller of the read point is a declared place
// or a show-only module (the Project Settings tab's merge-queue row), and a planted caller is red.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { CONTRACT_FILE, MERGE_LAND_HOWS, mergeDefInForce, parseDefinition, type MergeDefInForce } from "../../shared/project-contract";
import { SCAN_LEVELS } from "../../shared/merge-queue-settings";
import { importersOf, pairs, productSources, reachBeyond, handEdit } from "./read-point.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";

type Id = keyof MergeDefInForce;
const IDS = ["merge-queue.land", "merge-queue.squash", "merge-queue.push", "merge-queue.delete-branches", "merge-queue.scan", "merge-queue.checks", "merge-queue.reuse", "merge-queue.review"] as const;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "merge-def");
const roots: string[] = [];
const freshRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), "sova-merge-def-rp-"));
  roots.push(root);
  mkdirSync(join(root, ".sova"), { recursive: true });
  return root;
};
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});
const fileOf = (root: string) => join(root, CONTRACT_FILE);

/** A whole project definition with one merge value set. */
function docFor(id: Id, v: unknown): { version: 1; merge: Record<string, unknown> } {
  const merge: Record<string, unknown> = {};
  if (id === "merge-queue.land") merge.land = v;
  else if (id === "merge-queue.squash") merge.squash = v;
  else if (id === "merge-queue.push") merge.push = v;
  else if (id === "merge-queue.delete-branches") merge.deleteBranches = v;
  else if (id === "merge-queue.scan") merge.scan = v;
  else if (id === "merge-queue.checks") merge.checks = v;
  else if (id === "merge-queue.reuse") merge.reuse = v;
  else merge.review = ".sova/kit";
  return { version: 1, merge };
}
/** The stored value the parser gives that document's field. */
function storedValueOf(id: Id, doc: { version: 1; merge: Record<string, unknown> }): unknown {
  const m = parseDefinition(JSON.stringify(doc)).merge ?? {};
  switch (id) {
    case "merge-queue.land": return m.land;
    case "merge-queue.squash": return m.squash;
    case "merge-queue.push": return m.push;
    case "merge-queue.delete-branches": return m.deleteBranches;
    case "merge-queue.scan": return m.scan;
    case "merge-queue.checks": return m.checks;
    case "merge-queue.reuse": return m.reuse !== false;
    case "merge-queue.review": return m.review !== undefined;
  }
}
const VALUES: Record<Id, unknown[]> = {
  "merge-queue.land": [MERGE_LAND_HOWS[0], MERGE_LAND_HOWS[1]],
  "merge-queue.squash": [false, true],
  "merge-queue.push": [false, true],
  "merge-queue.delete-branches": [false, true],
  "merge-queue.scan": [SCAN_LEVELS[0], SCAN_LEVELS[1]],
  "merge-queue.checks": [[{ id: "unit", run: ["bun", "test"], timeout: 600, rerun: true }], "none"],
  "merge-queue.reuse": [false, true],
  "merge-queue.review": [true],
};
function writeDoc(root: string, doc: unknown): void {
  writeFileSync(fileOf(root), `${JSON.stringify(doc, null, 2)}\n`);
}
function reads(root: string, id: Id) {
  const p = mergeDefInForce(root)[id];
  return { value: p.value, why: p.why, stored: p.stored };
}
const all = (v: unknown) => ({ value: v, why: "stored", stored: v });

describe("the merge definition's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in IDS", () => {
    assert.equal((STORES["merge-def"] as Store).owner, "shared/project-contract.ts");
    assert.equal((STORES["merge-def"] as Store).place, "project-file");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new merge-def setting needs its field in mergeDefInForce and IDS here");
  });

  for (const id of IDS) {
    if (id === "merge-queue.review") continue;
    for (const [a, b] of pairs(VALUES[id] as unknown[]))
      test(`${id}: write ${JSON.stringify(a)}, write ${JSON.stringify(b)}, edit by hand back`, () => {
        const root = freshRoot();
        const docA = docFor(id, a);
        const docB = docFor(id, b);
        writeDoc(root, docA);
        assert.deepEqual(reads(root, id), all(storedValueOf(id, docA)), "after the first write");
        writeDoc(root, docB);
        writeFileSync(fileOf(root), `${readFileSync(fileOf(root), "utf8")}${" ".repeat(2048)}`);
        const edited = handEdit(fileOf(root), (doc) => ({ ...doc, merge: docA.merge }), () => reads(root, id));
        assert.deepEqual(edited.before, all(storedValueOf(id, docB)), "after the second write");
        assert.deepEqual(edited.after, all(storedValueOf(id, docA)), "after the hand edit");
      });
  }

  test("review: a kit folder is stored true; taking it out is the default false (hand edit both ways)", () => {
    const root = freshRoot();
    writeDoc(root, { version: 1, merge: { review: ".sova/kit" } });
    assert.deepEqual(reads(root, "merge-queue.review"), all(true));
    const edited = handEdit(fileOf(root), (doc) => ({ version: 1, merge: {} }), () => reads(root, "merge-queue.review"));
    assert.deepEqual(edited.before, all(true));
    assert.deepEqual(edited.after, { value: false, why: "default", stored: undefined });
  });
});

describe("the merge definition's read point says what is stored and why", () => {
  const defaults: Record<Id, { value: unknown; why: "default"; stored: undefined }> = {
    "merge-queue.land": { value: "local", why: "default", stored: undefined },
    "merge-queue.squash": { value: false, why: "default", stored: undefined },
    "merge-queue.push": { value: null, why: "default", stored: undefined },
    "merge-queue.delete-branches": { value: false, why: "default", stored: undefined },
    "merge-queue.scan": { value: "names-and-secrets", why: "default", stored: undefined },
    "merge-queue.checks": { value: null, why: "default", stored: undefined },
    "merge-queue.reuse": { value: true, why: "default", stored: undefined },
    "merge-queue.review": { value: false, why: "default", stored: undefined },
  };
  test("a missing, malformed or refused definition makes every value its default; a valid one stores its merge keys", () => {
    const root = freshRoot();
    rmSync(fileOf(root), { force: true });
    assert.deepEqual(mergeDefInForce(root), defaults, "no project file");
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      JSON.stringify({ version: 2, merge: { land: "local" } }),
      JSON.stringify({ version: 1, merge: { land: "nope" } }),
      JSON.stringify({ version: 1, merge: { checks: [{ id: "bad id!", run: ["x"] }] } }),
      JSON.stringify({ version: 1, merge: { review: "../outside" } }),
      JSON.stringify({ version: 1, merge: { unknown: true } }),
    ]) {
      writeFileSync(fileOf(root), text);
      assert.deepEqual(mergeDefInForce(root), defaults, text);
    }
    writeFileSync(fileOf(root), JSON.stringify({ version: 1, merge: {} }));
    assert.deepEqual(mergeDefInForce(root), defaults, "an empty merge section stores nothing");
    const full = { version: 1, merge: { land: "github-pr", squash: true, push: false, deleteBranches: true, scan: "secrets-only", checks: "none", reuse: false, review: ".sova/kit" } };
    writeDoc(root, full);
    assert.deepEqual(mergeDefInForce(root), {
      "merge-queue.land": all("github-pr"),
      "merge-queue.squash": all(true),
      "merge-queue.push": all(false),
      "merge-queue.delete-branches": all(true),
      "merge-queue.scan": all("secrets-only"),
      "merge-queue.checks": all("none"),
      "merge-queue.reuse": all(false),
      "merge-queue.review": all(true),
    });
    const before = readFileSync(fileOf(root), "utf8");
    mergeDefInForce(root);
    assert.equal(readFileSync(fileOf(root), "utf8"), before, "reading never writes the project file");
  });

  test("each project root's file is its own and the read point reads it afresh", () => {
    const one = freshRoot();
    const two = freshRoot();
    writeDoc(one, { version: 1, merge: { land: "github-pr" } });
    assert.equal(mergeDefInForce(one)["merge-queue.land"].value, "github-pr");
    assert.deepEqual(mergeDefInForce(two)["merge-queue.land"], defaults["merge-queue.land"]);
    writeDoc(two, { version: 1, merge: { squash: true } });
    assert.equal(mergeDefInForce(two)["merge-queue.squash"].value, true);
    assert.equal(mergeDefInForce(one)["merge-queue.squash"].value, false, "another project's merge section is its own");
    writeDoc(one, { version: 1, merge: {} });
    assert.equal(mergeDefInForce(one)["merge-queue.land"].value, "local", "read afresh on every call");
  });
  // The read point against a file: every value its default, or the merge section's stored values.
  test("the text form reads the text the caller read, not the file again", () => {
    const root = freshRoot();
    writeDoc(root, { version: 1, merge: { land: "local", squash: false } });
    const text = JSON.stringify({ version: 1, merge: { land: "github-pr", squash: true, checks: "none" } });
    const p = mergeDefInForce(root, undefined, text);
    assert.equal(p["merge-queue.land"].value, "github-pr", "the given text is what is parsed, not the file");
    assert.equal(p["merge-queue.land"].why, "stored");
    assert.equal(p["merge-queue.squash"].value, true);
    assert.equal(p["merge-queue.checks"].value, "none");
    assert.equal(mergeDefInForce(root)["merge-queue.land"].value, "local", "without text the file is read fresh as before");
    const missing = freshRoot();
    rmSync(fileOf(missing), { force: true });
    assert.equal(mergeDefInForce(missing, undefined, text)["merge-queue.land"].value, "github-pr", "a missing file doesn't matter when the caller gives its text");
    assert.equal(mergeDefInForce(root, undefined, JSON.stringify({ version: 1, merge: { land: "push-branch" } }))["merge-queue.land"].value, "push-branch", "each call parses the text it is given");
    assert.equal(mergeDefInForce(root, undefined, "{ not json")["merge-queue.land"].value, "local", "a text that doesn't parse holds the defaults");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "shared/project-contract.ts";
const OWNER_MODULE = "shared/project-contract";
/** The read point (the owner's one file read). */
const READ_POINT = ["mergeDefInForce"];
/** What any module may take from the contract beside the read point: the pure parser, types, constants and helpers. */
const ANY = [
  "AnyVerb",
  "Argv",
  "CONFORM_LOG_LINES",
  "CONTRACT_FILE",
  "COPY_SLOT_TOP",
  "Check",
  "ConformLog",
  "ConformMemory",
  "ConformReport",
  "DEFINITION_KEYS",
  "DEPLOY_READ_VERBS",
  "DEPLOY_VERBS",
  "DataDecl",
  "DataView",
  "DefinitionError",
  "DeployDecl",
  "DeployKind",
  "DeployPlanView",
  "DeployRecordView",
  "DeployReport",
  "DeployRequestView",
  "DeployReview",
  "DeployStanding",
  "DeployTargetDecl",
  "DeployTargetReview",
  "DeployTargetView",
  "DeployVerb",
  "ErrorCode",
  "FAILURES_MAX",
  "FAILURE_MESSAGE_MAX",
  "GiveUpRule",
  "GiveUpView",
  "HOOK_TIMEOUT_MAX",
  "InstanceState",
  "InstanceSummary",
  "IsolationDecl",
  "LinkView",
  "LogLine",
  "MERGE_LAND_HOWS",
  "MERGE_READ_VERBS",
  "MERGE_VERBS",
  "MergeCheckDecl",
  "MergeRuleDecl",
  "MergeVerb",
  "PortDecl",
  "ProjectDef",
  "READ_VERBS",
  "RELEASE_READ_VERBS",
  "RELEASE_TAG_DEFAULT",
  "RELEASE_THREAD_VERBS",
  "RELEASE_VERBS",
  "ReleaseDecl",
  "ReleaseVerb",
  "RestartingView",
  "SCRATCH_FROM",
  "SHARE_DAYS_DEFAULT",
  "SHARE_DAYS_MAX",
  "SLOT_CAP_DEFAULT",
  "SLOT_CAP_MAX",
  "ServiceDecl",
  "ServiceState",
  "ServiceView",
  "Step",
  "StepDecl",
  "StepKind",
  "TestFailure",
  "TestsReport",
  "VERBS",
  "VERB_FLAGS",
  "VERB_PARAMS",
  "VerbParam",
  "VerbResult",
  "adoptedService",
  "closureOf",
  "deployStepsOf",
  "envPart",
  "exitOf",
  "globMatches",
  "globRe",
  "httpStatusOf",
  "isDeployVerb",
  "isMergeVerb",
  "isReleaseVerb",
  "isTagName",
  "isVerb",
  "isVerbResult",
  "ordered",
  "parseDefinition",
  "portFor",
  "portsFor",
  "releaseTagOf",
  "remoteOf",
  "render",
  "selectorsProblem",
  "serviceOrder",
  "versionOfTag",
  "versionProblem"
];
/** Modules that may take the whole owner module (a dynamic/wildcard import): named with why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/merge-queue/contract.ts": { names: ["*"], why: "the merge queue's contract helpers import the pure parser and types as a module" },
  "server/merge-queue/store.ts": { names: ["*"], why: "the queue's store imports the pure parser and types as a module" },
  "server/merge-readiness.ts": { names: ["*"], why: "merge readiness imports the pure parser and types as a module" },
};
/** Product modules that name the project contract file outside the owner, and why none of them reads the working merge settings but through the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/merge-queue/queue.ts": "the queue reads the committed target's and a branch's definition through git show, and the Merge Queue screen's own confirm commit writes it; its working-file read (settingsFileState) is raw text for projectFileDiffers against the target head, not a value read",
  "server/merge-queue/rules.ts": "reads the branch's .sova/project.json in the merge copy for merge.rules, which isn't one of the read point's eight values",
  "server/merge-queue/run.ts": "names the contract file in its error sentence; reads no working file",
  "server/merge-queue/settings-edit.ts": "Merge Queue's own save path: edits the text the confirmed commit writes; the read point does not change it",
  "server/merge-queue/settings.ts": "reads the target head's definition through git show; its bareSettings working-file read is raw text for projectFileDiffers against the target head, not a value read",
  "server/merge-queue/setup-branch.ts": "reads the committed file through git show for a branch's setup marking",
  "server/merge-queue/testing/repo.ts": "test fixture: writes a project file for the merge queue's tests",
  "server/merge-readiness.ts": "reads the target head's definition through git show for whether conflicts can be regenerated (merge.regenerate, not one of the read point's eight values); never the working file",
  "server/projects/setup-chat.ts": "names the contract file in a setup chat's words; reads no working file",
  "server/transport/agent-prompt.ts": "names the contract file in the transport agent's prompt copy; reads no file",
  "server/transport/agent.ts": "the transport agent names the contract file in its check; reads no merge settings",
  "src/lib/merge-queue-settings.ts": "the client's copy names the contract path as text; the browser never opens it",
  "shared/merge-queue.ts": "the merge queue's shared types and comments name the contract file; never opens it",
  "shared/settings/merge-queue.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
  "pi-config/extensions/worktrees/index.ts": "pi-config stays self-contained: reads the committed file through git show for a branch's declared target; never the working file",
  "pi-config/extensions/worktrees/setup-rule.ts": "pi-config stays self-contained: names the contract file and reads the committed file through git show; never the working file",
};
/** Modules that call the read point only to show its values, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/project-settings.ts": {
    shows: ["merge-queue.checks", "merge-queue.review", "merge-queue.push"],
    why: "the Project Settings tab's merge-queue row shows in words whether checks, review and push are set; the values are changed in Settings → Merge Queue; its scanOfFile parses proposed edit text (not a file) for merge.scan",
  },
};
/** More working-file readers outside the read point that name the project file through CONTRACT_FILE, and why their read is not moved onto it. */
const NAMED_READERS: Record<string, string> = {
  "server/merge-queue/setup-map.ts":
    "the Setup chat's proposal view reads the chat's worktree file merged onto the target's newest file (what Confirm would land), and needs merge.review as the kit's folder path; mergeDefInForce reads the unmerged worktree file and answers review only as on or off",
};
/** Modules that read a merge value off a parsed definition outside the owner's read point, and why. */
const NAMED_ACCESS: Record<string, string> = {
  "server/merge-queue/settings.ts": "Settings → Merge Queue's view: builds the values the screen shows from the target head's definition (git show), and where each comes from",
  "server/project-settings.ts": "the Project Settings tab's scanOfFile: reads merge.scan from a proposed edit's text (never a file) to refuse a card that changes it",
};

const sources = productSources();
/**
 * What a module takes from the owner module. PER's wildcard allowance covers taking the pure parser and types as a
 * module (a dynamic or type-position import); it does not put out of the scans a PER module whose text names the read
 * point — that module is scanned like any other — and a PER module naming none does not read the point.
 */
function takenBy(m: string): string[] {
  const src = sources.find((f) => f.path === m)!;
  const names = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
  if (!PER[m] || !names.includes("*")) return names;
  return [...names.filter((n) => n !== "*"), ...READ_POINT.filter((n) => new RegExp(`(^|[^\\w.$])${n}\\b`).test(src.text))];
}
/** Modules that call the read point: every importer; PER's wildcard importers only when their text names the read point. */
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => !PER[m] || READ_POINT.some((n) => takenBy(m).includes(n)));
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
/** What each use of the read point reads: the setting it takes off the answer, or all eight for the whole answer. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  mergeDefInForce: (use) => ("field" in use && (IDS as readonly string[]).includes(use.field) ? [use.field as Id] : [...IDS]),
};

describe("the merge definition has one read point", () => {
  test("only the owner reaches the owner's read point, and named readers alone name the project file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the project's merge settings through shared/project-contract.ts mergeDefInForce");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?project\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens the working project file for merge settings");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
    for (const [m, why] of Object.entries(NAMED_READERS)) {
      const f = sources.find((x) => x.path === m);
      assert.ok(f, `${m} exists: ${why}`);
      assert.ok(f.found.some((i) => i.from === OWNER_MODULE && i.names.includes("CONTRACT_FILE")), `${m} still reads the project file: ${why}`);
    }
  });

  test("every caller of the read point is a declared place or a show-only module, with a planted caller red", () => {
    const found = callers();
    assert.deepEqual(
      found.filter((m) => m !== OWNER && !named.has(m) && !SHOW_ONLY[m]),
      [],
      "a module that reads the merge definition's working file through the read point is a declared place of its settings or show-only: add it to the follower's by or SHOW_ONLY with why",
    );
    assert.ok(found.includes("server/project-settings.ts"), "the Project Settings tab's merge-queue row calls mergeDefInForce");
    for (const m of Object.keys(SHOW_ONLY)) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("every module that reads a merge value off a parsed definition is a declared place, or a named reader", () => {
    const ACCESS = /\.merge\??\.(?:push|review|land|reuse|deleteBranches|squash|scan|checks)(?![\w"'-])/;
    const readers = sources.filter((f) => f.path !== OWNER && ACCESS.test(f.text)).map((f) => f.path);
    assert.deepEqual(
      readers.filter((m) => !named.has(m) && !NAMED_ACCESS[m]),
      [],
      "a module that reads a merge setting off a parsed definition is a place a declaration names, or a named reader: add it to the follower's by or NAMED_ACCESS with why",
    );
    for (const m of Object.keys(NAMED_ACCESS)) assert.ok(readers.includes(m), `${m} still reads a merge value off a parsed definition`);
    assert.ok(ACCESS.test(sources.find((f) => f.path === OWNER)!.text), "the access scan finds the owner's own merge reads");
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => m !== OWNER && !named.has(m))
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = takenBy(m);
        const read = [...new Set(readsThrough(src.text, READERS, taken))];
        const show = SHOW_ONLY[m];
        if (show) {
          if (show.shows === "all") return [];
          assert.ok(show.shows.every((id) => read.includes(id)), `${m}: its shown settings are among the scan's (${read.join(", ")})`);
          return read.filter((id) => !show.shows.includes(id)).map((id) => `${m}: ${id}`);
        }
        return read.filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m))).map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the merge definition's values is one of its places, or reads only what it shows");
  });

  // This source check is the one that guards the single read: a plant calling mergeDefInForce(root) again (without
  // svc) leaves the per-setting scan green, because the settings taken off the answer are unchanged (desk 5 N2).
  test("project-settings reads the working file once and hands that text to the read point", () => {
    const f = sources.find((x) => x.path === "server/project-settings.ts")!;
    assert.equal((f.text.match(/readText\(join\(root, CONTRACT_FILE\)\)/g) ?? []).length, 1, "one read of the working file for the services and merge-queue rows");
    assert.match(f.text, /mergeDefInForce\(root, undefined, svc\)/, "the merge-queue row passes that text to the read point");
  });

  test("every declared place of the project values exists and is served by the read point or a named reader", () => {
    assert.ok(named.size > 0, "the project-file values declare their places");
    for (const m of named) assert.ok(sources.some((f) => f.path === m), `${m}, a declared place, still exists`);
  });
});
