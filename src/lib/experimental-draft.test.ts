// Run: pnpm test -- src/lib/experimental-draft.test.ts
// Settings → Experimental's one Save (§app.settings-dialog/save-bar, §chat.alignment/worker-handoff): the two switches and
// the team briefing's part go in one PUT, and the plan hand-off's own file can refuse its key after the other switch was
// saved. That refusal carries `partial`, so the form says what was written instead of "your saved choice is unchanged" —
// the sentence the operator reads when the switch they turned on did save and the other one did not.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

const g = globalThis as Record<string, unknown>;
const realFetch = globalThis.fetch;
afterEach(() => {
  g.fetch = realFetch;
});

/** Answers every PUT /api/settings with `answer`, and any read with both switches off. Returns what was PUT. */
function serve(answer: { status: number; body: unknown }) {
  const puts: unknown[] = [];
  g.fetch = async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET").toUpperCase() === "PUT" && String(url).endsWith("/api/settings")) {
      puts.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ experimental: { antigravity: false, alignWorkerCard: false } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  return puts;
}

const { EXPERIMENTAL_DEFAULTS, experimentalDraft, experimentalSaveError, partialOf, setAlignWorkerCardDraft, setExperimentalSaved } = await import("./experimental-draft");
const { ApiError } = await import("./api");
const { gatedForms } = await import("./settings-draft");

const form = () => gatedForms().find((f) => f.label === "Experimental")!;
/** What a fresh dialog open reads: both switches off, nothing staged. */
const seed = () => {
  setExperimentalSaved(EXPERIMENTAL_DEFAULTS);
  setAlignWorkerCardDraft(false);
  form().discard();
};

test("one Save sends both switches in one PUT, and the form reads what the server answered", async () => {
  seed();
  const puts = serve({ status: 200, body: { experimental: { antigravity: false, alignWorkerCard: true } } });
  setAlignWorkerCardDraft(true);
  assert.equal(await form().save(), "saved");
  assert.deepEqual(puts, [{ experimental: { antigravity: false, alignWorkerCard: true }, teamBriefing: { on: false, mode: "all" } }], "both switches and the briefing, one request");
  assert.deepEqual(experimentalDraft(), { antigravity: false, alignWorkerCard: true, teamBriefing: false, briefingMode: "all" }, "the form is what the server has");
});

test("a refusal that says the rest was written lands as a partial failure, never as \"unchanged\"", async () => {
  seed();
  serve({ status: 400, body: { error: "The file /tmp/agent/align-worker-card.json can't be read (Expected version 1.), so it is left as it is. The rest of this save was written.", partial: true } });
  setAlignWorkerCardDraft(true);
  assert.equal(await form().save(), "failed");
  const error = experimentalSaveError();
  assert.ok(error, "the form says what failed");
  assert.equal(error.partial, true, "and that part of it landed");
  assert.match(error.message, /The rest of this save was written/, "the server's own sentence, never rewritten");
});

test("a refusal with nothing written stays a plain failure", async () => {
  seed();
  serve({ status: 400, body: { error: "Expected experimental.alignWorkerCard to be a boolean" } });
  setAlignWorkerCardDraft(true);
  assert.equal(await form().save(), "failed");
  assert.equal(experimentalSaveError()?.partial, false, "nothing landed: the banner says the choice is unchanged");
});

test("partialOf: only a server answer that says `partial` is one", () => {
  assert.equal(partialOf(new Error("no body")), undefined, "a plain error is no partial");
  assert.equal(partialOf(new ApiError("x", 400, { error: "x" })), undefined, "a body without the flag");
  assert.equal(partialOf(new ApiError("x", 400, { error: "x", partial: true }))?.partial, true);
});
