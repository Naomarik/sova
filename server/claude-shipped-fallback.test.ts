// What Sova's shipped setup runs when the installed Claude Code lacks a model it names
// (§app.claude-code-provider/catalog): the family's newest model that Claude Code has. Fed the ids of
// the real 2.1.346 and 2.1.354 programs (pi-config/extensions/claude-code/tests/fixtures/claude-programs).
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { offerFromTable, parseClaudeProgram } from "../pi-config/extensions/claude-code/bundle-table.ts";
import { canonicalClaudeId, claudeOffer, mergeClaudeCatalog, resolveLegacyClaude, shippedClaudeId } from "../pi-config/extensions/claude-code/catalog.ts";
import { fixtureProgram } from "../pi-config/extensions/claude-code/tests/compiled-program.ts";
import { delegateDefaults } from "../pi-config/extensions/mode/delegate.ts";
import { builtinChatModel, builtinHelpers } from "../pi-config/extensions/subagents/builtin-profiles.ts";
import { builtinSessionProfile } from "./profile-sources";

after(() => mergeClaudeCatalog({ models: [] }));

/** The catalog as Sova reads it beside this Claude Code. */
function onClaudeCode(version: string): Set<string> {
  const parsed = parseClaudeProgram(fixtureProgram(version));
  assert.ok(parsed.ok, parsed.ok ? "" : parsed.reason);
  mergeClaudeCatalog(offerFromTable(parsed.table));
  return new Set(claudeOffer().map((m) => m.id));
}

for (const [version, opus, sonnet] of [["2.1.346", "claude-opus-5-5", "claude-sonnet-5-5"], ["2.1.354", "claude-opus-5-6", "claude-sonnet-5-6"]] as const) {
  test(`on Claude Code ${version} every shipped Claude choice is a model it has: ${opus}`, () => {
    const offered = onClaudeCode(version);
    assert.equal(offered.has("claude-opus-5-6"), version === "2.1.354", "the reader says which Claude Code has Opus 5.6");

    // The built-in Claude profile: the chat, every Delegate route (Fable known or not), the coordinator and monitor.
    assert.equal(builtinChatModel("claude").model, `claude-code-cli/${opus}`);
    assert.equal(builtinSessionProfile("claude").model, `claude-code-cli/${opus}`);
    assert.match(builtinSessionProfile("claude").description, new RegExp(`^${opus === "claude-opus-5-6" ? "Opus 5\\.6" : "Opus 5\\.5"} for the chat`));
    for (const claudeFable of [false, true]) {
      const helpers = builtinHelpers("claude", claudeFable ? { claudeFable } : {});
      const choices = [
        ...Object.values(helpers.delegate).flatMap((r) => [r.primary, ...(r.fallback ? [r.fallback] : [])]),
        helpers.teams!.coordinator.primary,
        helpers.teams!.monitor.primary,
      ];
      for (const c of choices) assert.ok(offered.has(c.model), `${c.model} (Fable known: ${claudeFable}) is offered`);
      assert.equal(helpers.delegate.complex.primary.model, opus);
      assert.equal(helpers.teams!.coordinator.primary.model, opus);
    }
    // Delegate's starting routes follow the current models.
    for (const r of Object.values(delegateDefaults().profiles)) for (const c of [r.primary, ...(r.fallback ? [r.fallback] : [])]) assert.ok(offered.has(c.model), c.model);

    // A plain "opus" with no record of its own is today's: what this Claude Code runs.
    assert.equal(resolveLegacyClaude("opus")?.id, opus);
    assert.equal(canonicalClaudeId("claude-code-cli/opus[1m]"), `claude-code-cli/${opus}`);
    assert.equal(shippedClaudeId("claude-sonnet-5-6"), sonnet);

    // History keeps what the alias meant then; an id the user chose runs as chosen.
    assert.equal(resolveLegacyClaude("opus", { at: "2026-12-22T00:00:00Z" })?.id, "claude-opus-5-6");
    assert.equal(canonicalClaudeId("claude-opus-5-6"), "claude-opus-5-6");
  });
}

test("with no table read nothing is dropped, so nothing falls back", () => {
  mergeClaudeCatalog({ models: [] });
  assert.equal(builtinChatModel("claude").model, "claude-code-cli/claude-opus-5-6");
  assert.equal(resolveLegacyClaude("opus")?.id, "claude-opus-5-6");
  assert.equal(shippedClaudeId("zai/glm-5.3"), "zai/glm-5.3", "only Claude models");
});
