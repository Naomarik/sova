// Run: pnpm test -- src/lib/settings-quiet-line-dom.test.ts
// The Claude list's one quiet line, rendered server-side (Solid's SSR build, as form-kit.test.ts): it is
// drawn once above the model rows, not once per row. Renders only ProfileModelsPart (the smallest
// component that carries the line), not the whole Settings dialog.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { DelegateOptions, DelegateSettings, DelegateSettingsInfo, WorkerChoice } from "../../shared/protocol";
import type { SubagentProfile } from "../../shared/subagent-profiles";
import { claudeListIsLastKnown, LAST_KNOWN_LIST_LINE, loadClaudeCatalog } from "./claude-catalog";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const { ProfileModelsPart } = await importSsr(new URL("../components/SubagentProfilesSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const claude = (model: string, effort: string): WorkerChoice => ({ backend: "claude-code", model, effort });
const defaults: DelegateSettings = {
  version: 1,
  profiles: {
    planning: { primary: claude("claude-fable-5-1", "medium"), fallback: claude("claude-opus-5-5", "high") },
    investigation: { primary: claude("claude-opus-5-5", "low"), fallback: null },
    routine: { primary: claude("claude-opus-5-5", "low"), fallback: null },
    complex: { primary: claude("claude-opus-5-5", "medium"), fallback: null },
  },
};
const rows: DelegateSettingsInfo = {
  settings: defaults,
  defaults,
  profiles: [],
  backends: [
    { id: "pi", label: "pi", efforts: ["off", "minimal", "low", "medium", "high", "xhigh", "max"] },
    { id: "claude-code", label: "Claude Code", efforts: ["low", "medium", "high", "xhigh", "max"] },
  ],
  file: "/tmp/mode-delegate.json",
};
const options: DelegateOptions = {
  backends: [
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-fable-5-1", name: "Fable 5.1", efforts: ["low", "medium", "high"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "xhigh", "max"] },
      ],
    },
  ],
};
const profile = {
  id: "mine",
  name: "Mine",
  delegate: {
    planning: { primary: claude("claude-fable-5-1", "medium"), fallback: claude("claude-opus-5-5", "high") },
    investigation: { primary: claude("claude-opus-5-5", "low"), fallback: null },
    routine: { primary: claude("claude-opus-5-5", "low"), fallback: null },
    complex: { primary: claude("claude-opus-5-5", "medium"), fallback: null },
  },
  teams: null,
  members: null,
  specWriter: null,
} as unknown as SubagentProfile;

test("the quiet line is drawn once above the model rows, not once per row", async () => {
  // The page learns the Claude table is unreadable: the catalog answer carries lastKnown.
  globalThis.fetch = (async () => Response.json({ data: { models: [] }, lastKnown: true })) as typeof fetch;
  await loadClaudeCatalog();
  assert.equal(claudeListIsLastKnown(), true, "the page holds the last-known flag");
  const out = html(() =>
    ProfileModelsPart({
      idPrefix: "p",
      readOnly: false,
      disabled: false,
      chat: { model: null, thinking: null },
      profile,
      change() {},
      replace: (fn: (p: SubagentProfile) => SubagentProfile) => fn(profile),
      noHelpers: "No helpers.",
      rows,
      options,
      models: [],
      teamsSeed: null,
    } as never),
  );
  const rowsOut = out.match(/class="profile-model-row/g) ?? [];
  assert.ok(rowsOut.length >= 5, `the model rows are drawn (${rowsOut.length})`);
  const lines = out.split(LAST_KNOWN_LIST_LINE).length - 1;
  assert.equal(lines, 1, `the quiet line is drawn once, not once per row (drawn ${lines} times)`);
  assert.match(out, new RegExp(`<p class="field-hint">${LAST_KNOWN_LIST_LINE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</p>`));
});

test("the quiet line goes after a good read: with the flag off no line is drawn, and the model rows stay", async () => {
  // A good read (or no Claude program at all: the server's status says readable with nothing wrong) puts the
  // flag off; the line is only for the last-known list.
  globalThis.fetch = (async () => Response.json({ data: { models: [] }, lastKnown: false })) as typeof fetch;
  await loadClaudeCatalog();
  assert.equal(claudeListIsLastKnown(), false, "the page holds the good-read flag");
  const out = html(() =>
    ProfileModelsPart({
      idPrefix: "p",
      readOnly: false,
      disabled: false,
      chat: { model: null, thinking: null },
      profile,
      change() {},
      replace: (fn: (p: SubagentProfile) => SubagentProfile) => fn(profile),
      noHelpers: "No helpers.",
      rows,
      options,
      models: [],
      teamsSeed: null,
    } as never),
  );
  assert.ok(!out.includes(LAST_KNOWN_LIST_LINE), "no quiet line when the list is not last known");
  assert.ok((out.match(/class="profile-model-row/g) ?? []).length >= 5, "the model rows are still drawn");
});
