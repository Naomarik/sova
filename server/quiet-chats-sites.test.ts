// Run: pnpm test server/quiet-chats-sites.test.ts
// One test keeps the merge queue's own chats and an extension's check chats out of the lists (shared/quiet-chats.ts
// isQuietChat). A place that asks `queueChat` alone would let a check chat through, so each one that means the queue's
// chats only is named here, with why.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "..");
const QUEUE_ONLY: Record<string, string> = {
  "server/attention-signals.ts": "says which of the two it is",
  "server/merge-queue/owners.ts": "worktrees the queue's chats made",
  "server/merge-queue/reviewer.ts": "the reviewer sweep",
  "server/merge-queue/typed-check.ts": "says which of the two it is",
  "server/mesh/links.ts": "says which of the two it is",
  "server/session-guards.ts": "each kind's own refusal",
  "server/sessions-index.ts": "Clean Up: the queue's go only from its tab",
  "server/topic-pairs.ts": "says which of the two it is",
  "src/components/ChatView.tsx": "the merge thread's own bar",
  "src/components/SessionView.tsx": "the merge thread's own bar",
};

test("every place that reads queueChat alone is one that means only the queue's chats", () => {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) {
        const code = readFileSync(p, "utf8").split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
        if (/\.queueChat\b/.test(code)) found.add(relative(ROOT, p));
      }
    }
  };
  walk(join(ROOT, "server"));
  walk(join(ROOT, "src"));
  assert.deepEqual([...found].sort(), Object.keys(QUEUE_ONLY).sort(), "ask isQuietChat (shared/quiet-chats.ts), or name the place here with why it means the queue's chats only");
});

// A list that asks about neither kind shows both. What a place does with the rows can't be read off its text, so each read
// of the whole list is counted instead: a new one fails here until it is named with what keeps these chats out, or why
// they belong. The browser's lists all start from one (src/App.tsx) and aren't counted.
const WHOLE_LIST: Record<string, [reads: number, why: string]> = {
  "server/app.ts": [7, "the listing itself; one-at-a-time profiles; auto-titles, which ask isQuietChat"],
  "server/archive-compress/start.ts": [3, "compression, which cleanupSessions does: it never compresses a check chat or one of the queue's"],
  "server/chat-homes/move-routes.ts": [2, "the folders any chat may write in; a rebuild"],
  "server/check-chats-routes.ts": [1, "the check chats' own sweep"],
  "server/index.ts": [3, "file watches; the feed"],
  "server/merge-queue/reviewer.ts": [1, "the reviewer sweep"],
  "server/merge-queue/wire.ts": [4, "a branch's owner, which asks isQuietChat; a chat by its id"],
  "server/overseer.ts": [3, "Needs you, which asks isQuietChat; the Overseer's tools, which do"],
  "server/project-import.ts": [1, "a rebuild"],
  "server/project-overseer.ts": [1, "its tools ask isQuietChat"],
  "server/projects/glance.ts": [1, "memory by project: what one uses counts"],
  "server/schedule-routes.ts": [4, "discovery leaves out check chats (foldersToSearch), a queue chat's project still counts; a schedule's own chats, by id"],
  "server/session-feed.ts": [1, "the feed itself"],
  "server/session-offers.ts": [1, "an offer's own chat, by id"],
  "server/session-profile-routes.ts": [6, "one-at-a-time profiles; a chat's session tools ask isQuietChat (hiddenFromProfiles)"],
  "server/session-spec.ts": [1, "one chat's own workers"],
  "server/sessions-index.ts": [4, "one row by id or path; the tracked listing; recent folders, which ask isQuietChat"],
  "server/spec-activity.ts": [2, "who read or edited a project's spec: a record of what happened, not a list of chats"],
  "server/transport/routes.ts": [1, "who still works in a worktree before it is removed: one that does counts"],
  "server/worktree-remove-discard.ts": [1, "asks isQuietChat"],
};

test("every read of the whole session list is a counted one, with what it does about the quiet chats", () => {
  const found: Record<string, number> = {};
  const read = /(?<!function )\b(?:listSessions|listSessionsAfresh|listSessionsTracked|lastListedRows|lastListedSessions)\((?!\): Promise)|\.(?:cleanList|cleanRows)\(/g;
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) e.name !== "testing" && walk(p);
      else if (/\.ts$/.test(e.name) && !/\.test\./.test(e.name)) {
        const n = readFileSync(p, "utf8").split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n").match(read)?.length;
        if (n) found[relative(ROOT, p)] = n;
      }
    }
  };
  walk(join(ROOT, "server"));
  assert.deepEqual(found, Object.fromEntries(Object.entries(WHOLE_LIST).map(([f, [n]]) => [f, n])), "leave the quiet chats out of the new list (shared/quiet-chats.ts isQuietChat), then count it here with why");
});
