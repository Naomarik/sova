// The chat head's project button (SessionView's full head), rendered server-side: a link to the project's page on
// the host that holds the chat, the project's name beside its icon and in its label; nothing for a chat in no project.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionProject } from "../../shared/protocol";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const { HeadProjectLink } = await importSsr(new URL("../components/SessionProjectLink.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const html = (fn: () => unknown) => renderToString(fn as never).replaceAll(/<!--[^>]*-->/g, "");
const head = (project: SessionProject | undefined, host: string | null = null) => html(() => HeadProjectLink({ project, host }));

const sova = (kind: SessionProject["kind"]): SessionProject => ({ projectId: "prj_sova", projectName: "sova", kind });

test("a session in a project's folder: the link to its page, named in its text, label and tooltip", () => {
  const out = head(sova("folder"));
  assert.match(out, /<a [^>]*class="button button-ghost session-head-project"/);
  assert.match(out, /<a [^>]*href="#\/projects\/prj_sova"/);
  assert.match(out, /aria-label="Open the sova page"/);
  assert.match(out, /title="Open the sova page"/);
  assert.match(out, /<bdi class="session-head-project-name">sova<\/bdi>/);
});

test("every kind of project session (a worktree's or a coding session's) opens the same page, never a tab", () => {
  // A worktree chat's row is `folder` (or `coding`): the href never depends on the folder or the kind.
  for (const kind of ["folder", "coding"] as const) assert.match(head(sova(kind)), /href="#\/projects\/prj_sova"/);
});

test("a peer's session opens that computer's project page", () => {
  assert.match(head(sova("folder"), "vps"), /href="#\/projects\/prj_sova\?host=vps"/);
});

test("a session in no project: no button", () => {
  assert.equal(head(undefined), "");
});
