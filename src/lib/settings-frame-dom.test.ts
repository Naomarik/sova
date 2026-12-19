// Run: pnpm test -- src/lib/settings-frame-dom.test.ts
// Frame strings rendered server-side (Solid's SSR build, as form-kit.test.ts and settings-card-dom.test.ts):
// the Claude list's one quiet line above many model rows, and the update dot on the Settings rail entry
// and the Updates heading, with the reason in the entry's accessible name.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { DelegateOptions, DelegateSettings, DelegateSettingsInfo, UpdatesState, WorkerChoice } from "../../shared/protocol";
import type { SubagentProfile } from "../../shared/subagent-profiles";
import { claudeListIsLastKnown, LAST_KNOWN_LIST_LINE, loadClaudeCatalog } from "./claude-catalog";
import { setUpdatesState } from "./updates";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  setUpdatesState(null as never);
});

const { ProfileModelsPart } = await importSsr(new URL("../components/SubagentProfilesSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { SettingsDialog } = await importSsr(new URL("../components/SettingsDialog.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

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

test("the rail entry and the Updates heading carry the update dot, and the rail entry says why", () => {
  // The page is told an update is available: one answer feeds the gear, the rail's General tab and the heading.
  const updates: UpdatesState = {
    settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false },
    running: { head: "abc1234", startedHead: "abc1234", version: "v0.1.0", baseVersion: null, pastBase: null, branch: "master", kind: "developer", canUpgrade: true, whyNot: null },
    lastCheck: null,
    checking: false,
    checksOff: false,
    nextCheckAt: null,
    job: null,
    available: true,
    autoRefusal: null,
  };
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (u.includes("/api/updates")) return Response.json(updates);
    return Response.json({});
  }) as typeof fetch;
  setUpdatesState(updates);
  const on = html(() => SettingsDialog({ onClose() {} }));
  // The rail entry: named with its reason for screen readers, dot hidden from them.
  const rail = /<button[^>]*id="settings-tab-general"[^>]*>([\s\S]*?)<\/button>/.exec(on);
  assert.ok(rail, "the rail's General tab is drawn");
  assert.match(rail[0]!, /aria-label="General · update available"/, "the rail entry is named with its reason");
  assert.match(rail[1]!, /<span class="settings-tab-name">General<\/span>\s*<span class="update-dot" aria-hidden="true">/, "the General tab carries the dot");
  // The Updates heading: its own name unchanged, dot hidden from screen readers.
  const heading = /<h3[^>]*id="settings-updates-title"[^>]*>([\s\S]*?)<\/h3>/.exec(on);
  assert.ok(heading, "the Updates heading is drawn");
  assert.match(heading[1]!, /Updates · this machine<\/span>?|<span class="update-dot" aria-hidden="true">/, "the heading carries the dot");
  assert.match(heading[1]!, /Updates · this machine\s*<span class="update-dot" aria-hidden="true"><\/span>\s*$/, "the dot closes the heading");
  assert.equal(heading[1]!.replace(/<[^>]*>/g, "").trim(), "Updates · this machine", "the heading's text is its own name, not the reason");
  // No update: no dot on the rail entry or the heading, and the rail entry's name is plain.
  setUpdatesState({ ...updates, available: false });
  const off = html(() => SettingsDialog({ onClose() {} }));
  const plainRail = /<button[^>]*id="settings-tab-general"[^>]*>([\s\S]*?)<\/button>/.exec(off);
  assert.ok(plainRail, "the rail's General tab is drawn with no update");
  assert.doesNotMatch(plainRail[0]!, /aria-label=/, "the General tab carries no reason with no update: its name is its text");
  assert.equal(plainRail[1]!.replace(/<[^>]*>/g, "").trim(), "General");
  assert.doesNotMatch(off, /class="update-dot"/, "no update dot anywhere in the dialog");
  const plainHeading = /<h3[^>]*id="settings-updates-title"[^>]*>([\s\S]*?)<\/h3>/.exec(off);
  assert.equal(plainHeading?.[1]?.replace(/<[^>]*>/g, "").trim(), "Updates · this machine");
});
