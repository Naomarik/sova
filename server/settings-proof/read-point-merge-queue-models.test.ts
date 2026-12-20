// Settings → Merge Queue's review and merge-thread models (`merge-queue-models` store, <state root>/merge-queue/<project
// key>/models.json), one read point (rule R3, the template of read-point-session-titles.test.ts): merge-queue.review-model
// and merge-queue.thread-model in force come from server/merge-queue/models.ts modelsInForce(queueDir), read afresh at
// every call through the shared in-force rule, and readModels and startingModel answer through the same read. Generated
// per role: save A through the owner's writer (writeModels), read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the hand edit.
// Then what is stored and why: a missing, unreadable or broken file, or a pick that doesn't parse, holds the default null;
// a stored pick is stored; a null pick is a stored none; each folder its own. Then the scans: only the owner opens models
// beside the queue's records (the pi models.json names are listed with why), callers are declared places or show-only, and
// each setting a caller reads is one it is a place of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { ModelChoice } from "../../shared/merge-queue-settings";
import { modelsFile, modelsInForce, readModels, startingModel, writeModels, type MergeQueueModelsInForce, type ModelRole } from "../merge-queue/models";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const ID_REVIEW = "merge-queue.review-model";
const ID_THREAD = "merge-queue.thread-model";
const IDS = [ID_REVIEW, ID_THREAD] as const;
type Id = (typeof IDS)[number];
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "merge-queue-models");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-mqmodels-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const A: ModelChoice = { model: "anthropic/claude", thinking: "high" };
const B: ModelChoice = { model: "zai/glm-5.3" };
const VALUES = [A, B];
const CHECK = { defaults: () => ({ model: "default/model", thinking: "low" }), denial: () => null };

/** Each way a pick is read: the read point, readModels and the role's startingModel. */
async function reads(dir: string) {
  const p = modelsInForce(dir);
  const m = readModels(dir);
  const start = async (role: ModelRole) => (await startingModel("/nowhere", role, { queueDir: dir, check: CHECK })) ?? null;
  const field = (id: Id) => ({ value: p[id].value, why: p[id].why, stored: p[id].stored });
  return {
    "merge-queue.review-model": field(ID_REVIEW),
    "merge-queue.thread-model": field(ID_THREAD),
    "readModels (the row's read)": { review: m.review ?? null, thread: m.thread ?? null },
    "startingModel(review)": await start("review"),
    "startingModel(thread)": await start("thread"),
  };
}
const storedAnswer = (v: ModelChoice) => ({ value: v, why: "stored" as const, stored: v });
const defaultAnswer = { value: null, why: "default" as const, stored: undefined };
function expected(role: ModelRole, v: ModelChoice) {
  return {
    "merge-queue.review-model": role === "review" ? storedAnswer(v) : defaultAnswer,
    "merge-queue.thread-model": role === "thread" ? storedAnswer(v) : defaultAnswer,
    "readModels (the row's read)": { review: role === "review" ? v : null, thread: role === "thread" ? v : null },
    "startingModel(review)": role === "review" ? v : null,
    "startingModel(thread)": role === "thread" ? v : null,
  };
}
const cleared = {
  "merge-queue.review-model": defaultAnswer,
  "merge-queue.thread-model": defaultAnswer,
  "readModels (the row's read)": { review: null, thread: null },
  "startingModel(review)": null,
  "startingModel(thread)": null,
};

describe("the model picks' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those two roles", () => {
    assert.equal((STORES["merge-queue-models"] as Store).owner, "server/merge-queue/models.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort());
  });

  for (const role of ["review", "thread"] as ModelRole[])
    for (const [a, b] of pairs(VALUES))
      test(`${role}: save ${a.model}, save ${b.model}, edit by hand back to ${a.model}`, async () => {
        const dir = freshDir();
        writeModels(dir, { [role]: a });
        assert.deepEqual(await reads(dir), expected(role, a), "after the first save");
        writeModels(dir, { [role]: b });
        writeFileSync(modelsFile(dir), `${readFileSync(modelsFile(dir), "utf8")}${" ".repeat(256)}`);
        const edited = await handEdit(modelsFile(dir), (doc) => ({ ...doc, [role]: a }), () => reads(dir));
        assert.deepEqual(edited.before, expected(role, b), "after the second save");
        assert.deepEqual(edited.after, expected(role, a), "after the hand edit");
      });

  test("clearing a role removes its pick: the default null is in force and the other role stays", async () => {
    const dir = freshDir();
    writeModels(dir, { review: A, thread: B });
    const both = await reads(dir);
    assert.deepEqual(both["merge-queue.review-model"], storedAnswer(A));
    assert.deepEqual(both["merge-queue.thread-model"], storedAnswer(B));
    assert.deepEqual(both["readModels (the row's read)"], { review: A, thread: B });
    assert.deepEqual([both["startingModel(review)"], both["startingModel(thread)"]], [A, B]);
    writeModels(dir, { review: null });
    const onlyThread = await reads(dir);
    assert.deepEqual(onlyThread["merge-queue.review-model"], defaultAnswer);
    assert.deepEqual(onlyThread["merge-queue.thread-model"], storedAnswer(B));
    writeModels(dir, { review: null, thread: null });
    assert.deepEqual(await reads(dir), cleared);
  });
});

describe("the model picks' read point says what is stored and why", () => {
  test("missing, unreadable and refused files hold the default null; stored picks and a stored null are stored", async () => {
    const dir = freshDir();
    assert.deepEqual(await reads(dir), cleared);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      "3",
      JSON.stringify({ v: 1, review: "bad" }),
      JSON.stringify({ v: 1, review: { model: "bad" } }),
      JSON.stringify({ v: 1, review: { model: "a/b", thinking: "nope" } }),
      JSON.stringify({ v: 1, review: {} }),
      JSON.stringify({ v: 1, thread: { model: "too-long" + "x".repeat(250) } }),
    ]) {
      writeFileSync(modelsFile(dir), text);
      assert.deepEqual(await reads(dir), cleared, text);
    }
    writeFileSync(modelsFile(dir), JSON.stringify({ review: A }));
    assert.deepEqual((await reads(dir))["merge-queue.review-model"], storedAnswer(A), "the file has no version key requirement");
    writeFileSync(modelsFile(dir), JSON.stringify({ v: 1, review: null }));
    const nullPick = await reads(dir);
    assert.deepEqual(nullPick["merge-queue.review-model"], { value: null, why: "stored", stored: null }, "a null pick is a stored none");
    assert.deepEqual(nullPick["merge-queue.thread-model"], defaultAnswer);
    assert.deepEqual(nullPick["readModels (the row's read)"], { review: null, thread: null });
    writeFileSync(modelsFile(dir), JSON.stringify({ v: 1, review: { model: "a/b", thinking: null, extra: 1 }, thread: B }));
    const cleaned = await reads(dir);
    assert.deepEqual(cleaned["merge-queue.review-model"], storedAnswer({ model: "a/b" }), "a stored pick is the owner's clean choice");
    assert.deepEqual(cleaned["merge-queue.thread-model"], storedAnswer(B));
  });

  test("each queue folder's file is its own and the read point reads it afresh", async () => {
    const one = freshDir();
    const two = freshDir();
    writeModels(one, { review: A });
    assert.deepEqual((await reads(one))["merge-queue.review-model"], storedAnswer(A));
    assert.deepEqual(await reads(two), cleared);
    writeModels(two, { thread: B });
    assert.deepEqual((await reads(two))["merge-queue.thread-model"], storedAnswer(B));
    assert.deepEqual((await reads(one))["merge-queue.thread-model"], defaultAnswer, "another folder's pick is its own");
    writeFileSync(modelsFile(one), JSON.stringify({ v: 1, review: B }));
    assert.deepEqual((await reads(one))["merge-queue.review-model"], storedAnswer(B), "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/merge-queue/models.ts";
const OWNER_MODULE = "server/merge-queue/models";
/** The read point and the owner's readers (the pure effective/opening helpers are the old row's reader names too). */
const READ_POINT = ["modelsInForce", "readModels", "startingModel", "effectiveModel", "openingOf"];
/** What any module may take from the owner beside the read point: types, the pick parse, the writer and the live check. */
const ANY = ["ModelCheck", "ModelRole", "MergeQueueModelsInForce", "ProjectModels", "liveModelCheck", "modelsFile", "parseChoice", "writeModels"];
/** Modules that may take the whole owner module (a dynamic import): named with why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/merge-queue/reviewer.ts": { names: ["*"], why: "dynamically imports the owner module when it starts a review (startingModel and openingOf)" },
  "server/merge-queue/thread.ts": { names: ["*"], why: "dynamically imports the owner module when it opens a fresh merge thread (startingModel)" },
  "server/merge-queue/wire.ts": { names: ["*"], why: "dynamically imports the owner module only for liveModelCheck (a check over a given pick), never a read of the picks" },
};
/** Callers that take the module's name through a dynamic import without reading it, and why. */
const NOT_READERS: Record<string, string> = {
  "server/merge-queue/wire.ts": "dynamically imports the owner module only for liveModelCheck (the live check over a given pick); reads no pick",
};
/** Product modules that name models.json outside the owner (pi's own models file and its guards), and why none opens the queue's file. */
const NAMES_FILE: Record<string, string> = {
  "server/decide-availability.ts": "watches credential file names for a change; never opens or parses pi's models.json",
  "server/design/standing.ts": "reads pi's models.json for a provider's baseUrl",
  "server/harness/pi/fireworks.ts": "reads pi's models.json key and provider list for Fireworks",
  "server/overseer-deny.ts": "denies pi's models.json as a secret file under the pi roots",
  "server/overseer-file-tools-fixture.ts": "test fixture: names pi's models.json as a secret file",
  "server/overseer-redact.ts": "redacts pi's models.json",
  "server/project-services/tour-target.ts": "checks pi's models.json for a credential",
  "server/provider-keys.ts": "pi's models.json path for provider keys",
  "server/sova-settings.ts": "Settings → Models' whole-file card for pi's models.json",
  "server/stream-stub.ts": "a test provider stub's comment names pi's models.json",
  "server/testing/hermetic-server.ts": "writes pi's models.json fixture before a test server starts",
  "server/worktree-leftovers.ts": "lists pi's generated files, models.json among them",
  "shared/settings/stores.ts": "the store's declaration",
  "shared/sova-settings-reference.ts": "the Settings reference describes pi's models.json",
  "pi-config/extensions/model-levels/core.ts": "pi-config's model levels comment names pi's models.json",
};
/** Callers that only show or edit the picks, and why. */
const SHOW_ONLY: Record<string, { shows: Id[] | "all"; why: string }> = {
  "server/merge-queue/queue.ts": { shows: [ID_REVIEW, ID_THREAD], why: "the queue's settings view hands the review's and merge-thread's picked and effective models to Settings → Merge Queue" },
  "server/merge-queue/settings.ts": { shows: [ID_REVIEW, ID_THREAD], why: "Settings → Merge Queue's view: builds the models the screen shows and their effective models" },
  "server/merge-queue/settings-routes.ts": { shows: [ID_REVIEW, ID_THREAD], why: "Settings → Merge Queue's own routes: the model pick's PUT and the screen's answers, written through writeModels" },
};
/** A caller whose read the scanner over-counts (a dynamic import of the whole module), and the role it really reads. */
const READS_ONLY: Record<string, { reads: Id[]; why: string }> = {
  "server/merge-queue/reviewer.ts": { reads: [ID_REVIEW], why: "reads the review's model only (startingModel(r, \"review\") and openingOf on the review's pick)" },
  "server/merge-queue/thread.ts": { reads: [ID_THREAD], why: "reads the merge thread's model only (startingModel(r, \"thread\"))" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "merge-queue-models");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** Every read of the read point answers both picks (the one file holds both roles). */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => IDS]));

describe("the model picks have one read point", () => {
  test("only the owner reaches the owner's readers or opens the queue's models.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the review's and merge thread's models through server/merge-queue/models.ts modelsInForce or its readers");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?models\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens the queue's models.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names models.json`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m] && !NOT_READERS[m]), [], "a module that follows the model picks is one of its places: add it to the follower's by");
    for (const m of ["server/merge-queue/queue.ts", "server/merge-queue/settings.ts", "server/merge-queue/settings-routes.ts", "server/merge-queue/reviewer.ts", "server/merge-queue/thread.ts"])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m] && !NOT_READERS[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        const read = [...new Set(readsThrough(src.text, READERS, taken))];
        const only = READS_ONLY[m];
        if (only) assert.ok(only.reads.every((id) => read.includes(id)), `${m}: its listed reads are among the scan's (${read.join(", ")})`);
        const ids = only ? only.reads : read;
        return ids
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the model picks is one of its places");
  });
});
