import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarDay, clockTime, compactModel, dateClock, modelLabel, modelMismatch, relativeIn, shortDate, shortModel, tildePath, usageModelNote } from "./format";

test("tildePath shows home as ~ only for home itself and paths inside it", () => {
  const h = "/home/user";
  const cases: [string, string | null, string][] = [
    [h, h, "~"],
    [`${h}/x`, h, "~/x"],
    [`${h}/a/b`, h, "~/a/b"],
    ["/home/userx", h, "/home/userx"], // a sibling sharing the prefix is not inside home
    ["/home/userx/a", h, "/home/userx/a"],
    ["/opt/x", h, "/opt/x"],
    [`${h}/x`, null, `${h}/x`], // home unknown: the full path
  ];
  for (const [p, home, want] of cases) assert.equal(tildePath(p, home), want, `${p} against ${home}`);
});

test("shortModel drops the provider only", () => {
  assert.equal(shortModel("anthropic/claude-opus-5"), "claude-opus-5");
  assert.equal(shortModel("claude-opus-5"), "claude-opus-5");
  assert.equal(shortModel(null), null);
  assert.equal(shortModel(""), null);
});

test("compactModel names a Claude model by its catalog name, under any provider and id", () => {
  assert.equal(compactModel("claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(compactModel("anthropic/claude-sonnet-5"), "Sonnet 5");
  assert.equal(compactModel("claude-opus-5"), "Opus 5");
  assert.equal(compactModel("claude-code-cli/opus[1m]", Date.parse("2026-12-01T00:00:00Z")), "Opus 5.5", "an old alias reads as the model it meant when the record started");
  assert.equal(compactModel("claude-code-cli/opus[1m]"), "Opus 5.6", "no time: what it means today");
  assert.equal(compactModel("claude-opus-5-5[1m]"), "Opus 5.5", "no 1M: the window is the model's own");
  assert.equal(compactModel("claude-fable-5-1[1m]"), "Fable 5.1");
});

test("compactModel shortens other ids: no provider, no dated build, a dotted version", () => {
  assert.equal(compactModel("anthropic/claude-sonnet-4-5-20250929"), "Sonnet 4.5", "a standard Claude id reads by the rule, listed or not");
  assert.equal(compactModel("claude-opus-6[1m]"), "Opus 6");
  assert.equal(compactModel("ollama/mistral-large-3-1[256k]"), "mistral-large-3.1 256K", "anything else keeps the short form");
});

test("modelLabel: the catalog name, of the model that answered when known; else the short id", () => {
  assert.equal(modelLabel("claude-code-cli/opus[1m]"), "Opus 5.6");
  assert.equal(modelLabel("claude-code-cli/opus[1m]", undefined, Date.parse("2026-12-01T00:00:00Z")), "Opus 5.5", "a record's time names what the alias meant then");
  assert.equal(modelLabel("claude-code-cli/opus[1m]", "claude-opus-4-8"), "Opus 4.8", "the answer wins");
  assert.equal(modelLabel("claude-code-cli/claude-haiku-4-5", "claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(modelLabel("zai/glm-5.3"), "glm-5.3");
  assert.equal(modelLabel("claude-code-cli/claude-opus-6"), "Opus 6", "an id the catalog doesn't know reads by the rule");
  assert.equal(modelLabel("claude-code-cli/claude-3-5-sonnet"), "claude-3-5-sonnet", "an old-order id keeps its plain id");
  assert.equal(modelLabel(null), null);
});

test("modelMismatch only when another catalog model answered; usageModelNote says it and the ids asked for", () => {
  assert.equal(modelMismatch("claude-code-cli/opus[1m]", "claude-opus-4-8"), "Asked for Opus 5.6; Opus 4.8 answered.");
  assert.equal(modelMismatch("claude-code-cli/opus[1m]", "claude-opus-5-5"), null);
  assert.equal(modelMismatch("claude-code-cli/claude-haiku-4-5", "claude-haiku-4-5-20251001"), null);
  assert.equal(modelMismatch("zai/glm-5.3", "glm-5.3"), null);
  assert.equal(usageModelNote({ model: "claude-opus-5-5" }), "");
  assert.equal(usageModelNote({ model: "claude-opus-5-5", requested: ["claude-opus-5-5[1m]", "opus", "opus[1m]"] }), "Asked as claude-opus-5-5[1m], opus, opus[1m].");
  assert.equal(usageModelNote({ model: "claude-opus-4-8", asked: "claude-opus-5-5", requested: ["opus[1m]"] }), "Asked for Opus 5.5; Opus 4.8 answered. Asked as opus[1m].");
});

test("compactModel leaves ids it doesn't recognize alone", () => {
  assert.equal(compactModel("gpt-5-mini"), "gpt-5-mini");
  assert.equal(compactModel("deepseek/deepseek-chat"), "deepseek-chat");
  assert.equal(compactModel("openai/gpt-4-1"), "gpt-4.1");
  assert.equal(compactModel(null), null);
  assert.equal(compactModel(undefined), null);
});

test("relativeIn: a future time as 'in {rel}'; passed or unreadable is null", () => {
  const now = Date.parse("2026-09-19T05:33:00Z");
  const at = (ms: number) => new Date(now + ms).toISOString();
  assert.equal(relativeIn(at(20_000), now), "in under a minute");
  assert.equal(relativeIn(at(3 * 60_000), now), "in 3m");
  assert.equal(relativeIn(at(2 * 3_600_000), now), "in 2h");
  assert.equal(relativeIn(at(30 * 3_600_000), now), "in 1d");
  assert.equal(relativeIn(at(0), now), null);
  assert.equal(relativeIn(at(-5000), now), null);
  assert.equal(relativeIn("nope", now), null);
});

test("dateClock: local date and clock, the date always shown; another year adds it", () => {
  const now = Date.parse("2026-10-09T12:00:00Z");
  const t = Date.parse("2026-10-01T15:30:00Z");
  assert.equal(dateClock(t, now), `${shortDate(t, now)} ${clockTime(t)}`);
  assert.match(dateClock(t, now), /^[A-Z][a-z]{2} \d{1,2} \d{1,2}:\d{2} [AP]M$/);
  assert.match(dateClock("2025-06-15T12:00:00Z", now), /^Jun 1[45], 2025 \d{1,2}:\d{2} [AP]M$/);
  assert.equal(dateClock("nope", now), "");
});

test("calendarDay: the date as written in any time zone, never shifted", () => {
  const now = Date.parse("2026-10-09T12:00:00Z");
  const tz = process.env.TZ;
  try {
    for (const zone of ["UTC", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      assert.equal(calendarDay("2026-10-02", now), "Fri Oct 2", zone);
      assert.equal(calendarDay("2026-03-01", now), "Sun Mar 1", zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
  assert.equal(calendarDay("2025-12-31", now), "Wed Dec 31, 2025");
  assert.equal(calendarDay("2026-02-30", now), "2026-02-30");
  assert.equal(calendarDay("Oct 2", now), "Oct 2");
});
