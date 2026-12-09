// How a Setup chat opened, drawn (§app.project-setup/chat): its hidden note, and an older chat's whole first message,
// each as the one line "Setup chat started from {place}" with what the chat was told folded under Show What the Chat
// Was Told, never a bubble of instructions; another playbook's message stays the user's own row. Rendered with Solid's
// SSR build, as transcript-builtins-dom.test.ts does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { playbookTurnText } from "../../shared/playbooks";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const solid = await import("solid-js");
const { renderToString } = await import("solid-js/web");
const { HistoryItems } = await importSsr(new URL("../components/Thread.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const { setupNoteText, setupContext } = await import("../../server/projects/setup-chat");
type TranscriptItem = import("../../shared/protocol").TranscriptItem;

const AT = "2026-02-01T10:00:00.000Z";
const dir = "/opt/sova/system-playbooks/project-setup";
const facts = { name: "Shop", root: "/w/shop", target: "main", served: true, releaseSteps: [], history: [], definition: { merge: { checks: "none" } } };
const draw = (items: TranscriptItem[]): string =>
  renderToString(() => solid.createComponent(HistoryItems as never, { items, author: "Agent", streaming: false, whole: true } as never)).replace(/ data-hk="[^"]*"/g, "").replace(/<!--[^>]*-->/g, "");

test("the hidden note and an older chat's first message draw as one folded line, the whole text under it", () => {
  const note = setupNoteText({ title: "Project setup", dir }, { ...facts, projectId: "p_1", from: "merge-queue", opens: "quiet" });
  const older = `${playbookTurnText({ title: "Project setup", dir, body: "# Project setup\n\n## The flow\n\n1. Read everything.\n" }, "")}\n---\n\n${setupContext({ ...facts, from: "releases" })}\n`;
  const cases: [TranscriptItem, string][] = [
    [{ id: "n1", kind: "info", at: AT, text: note } as TranscriptItem, "Setup chat started from the Merge Queue tab"],
    [{ id: "u1", kind: "user", at: AT, text: older } as TranscriptItem, "Setup chat started from the Releases tab"],
  ];
  for (const [item, line] of cases) {
    // A message after it: the opening (which reads the project's setup over the network) has gone.
    const whole = draw([item, { id: `${item.id}-next`, kind: "user", at: AT, text: "Hello" } as TranscriptItem]);
    const html = whole.slice(0, whole.indexOf(`data-entry="${item.id}-next"`));
    assert.match(html, /class="setup-start/, item.id);
    assert.ok(html.includes(line), `${item.id}: ${line}`);
    assert.ok(html.includes("Show What the Chat Was Told"), item.id);
    assert.match(html, /<details class="toolcard">/, `${item.id}: folded, closed`);
    assert.doesNotMatch(html, /message-user/, `${item.id}: never drawn as a message of yours`);
  }
});

test("another playbook's first message is still the user's own row", () => {
  const other = `${playbookTurnText({ title: "Release", dir: "/opt/sova/playbooks/release", body: "# Release\n" }, "")}\n---\n\n${setupContext(facts)}\n`;
  const html = draw([{ id: "u2", kind: "user", at: AT, text: other } as TranscriptItem]);
  assert.doesNotMatch(html, /setup-start/);
  assert.match(html, /message-user/);
});

test("the opening: 3 setup lines, the health line, the 4 choices as buttons only where the chat can be written", async () => {
  const { SetupOpeningView } = await importSsr(new URL("../components/SetupStart.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
  const opening = { project: "Shop", merge: { target: "main", checks: ["Unit tests", "Build"], review: false }, release: null, deploy: { targets: ["site"] }, health: { line: "Last 30 days: 4 branches landed" } };
  const html = renderToString(() => solid.createComponent(SetupOpeningView as never, { opening, fill: () => {} } as never));
  for (const t of ["Branches land on main after 2 checks (Unit tests, Build).", "Releases aren&#39;t set up.", "Deploy: 1 target (site).", "Last 30 days: 4 branches landed"]) assert.ok(html.includes(t) || html.includes(t.replace("&#39;", "'")), t);
  for (const b of ["Review How Landing Is Going", "Change the Merge Checks", "Change Releases or Deploy", "Draw the Current Setup"]) assert.match(html, new RegExp(`<button[^>]*>${b}</button>`), b);
  const readOnly = renderToString(() => solid.createComponent(SetupOpeningView as never, { opening } as never));
  assert.doesNotMatch(readOnly, /<button/, "a watched chat: listed, never offered");
});
