// The Chats folder's warning (src/lib/chats-folder.ts): a missing folder names it; a pointer that can't be used names
// its own file and how, and never a folder path (the server's stand-in root holds nothing and means nothing to you).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatsFolderInfo } from "../../shared/chats-folder";
import { folderWarning, MISSING_TITLE, UNKNOWN_TITLE } from "./chats-folder";

const tilde = (p: string) => p.replace(/^\/home\/u(?=\/|$)/, "~");
const FILE = "/home/u/.pi/agent/sova/chat-homes.json";
const STAND_INS = ["/dev/null/sova-chats", `${FILE}/homes`];

test("a pointer that can't be used: its file and how, what is hidden and until when; never a stand-in folder", () => {
  const says: Record<string, RegExp> = { damaged: /is damaged/, newer: /saved by a newer version of Sova.*until you update Sova/, unreadable: /can't be read.*until it's fixed and Sova restarts/ };
  for (const state of ["damaged", "newer", "unreadable"] as const)
    for (const path of [...STAND_INS, FILE]) {
      const info: ChatsFolderInfo = { path, source: "marker", exists: false, pointer: { file: FILE, state } };
      const w = folderWarning(info, tilde);
      assert.ok(w, state);
      assert.equal(w.title, UNKNOWN_TITLE);
      assert.ok(w.body.startsWith("~/.pi/agent/sova/chat-homes.json, the file that remembers it, "), w.body);
      assert.match(w.body, says[state]!);
      assert.match(w.body, /Chats with their own folder are hidden/);
      for (const s of STAND_INS) assert.ok(!`${w.title} ${w.body}`.includes(tilde(s)), `${state}: no stand-in path (${s}): ${w.body}`);
    }
});

test("a missing folder still names the folder; a folder that is there says nothing", () => {
  const missing = folderWarning({ path: "/mnt/disk/chats", source: "marker", exists: false }, tilde);
  assert.equal(missing?.title, MISSING_TITLE);
  assert.match(missing!.body, /^\/mnt\/disk\/chats isn't there/);
  assert.equal(folderWarning({ path: "/mnt/disk/chats", source: "marker", exists: true }, tilde), null);
  assert.equal(folderWarning(null, tilde), null);
});
