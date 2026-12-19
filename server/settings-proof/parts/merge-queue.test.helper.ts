// Settings and buttons whose places/effects are proven in several test files, for this screen: Merge Queue's proven
// settings each have one context (merge-queue), and its two buttons sit in the part their effect context belongs to.
// Part 0: on, review-model, thread-model, setup-chat; part 1: land-here, squash, push, scan-here, reuse, review;
// part 2: delete-branches, scan, save-project. Each file stays smaller (R6); a button sits in exactly one part.
import type { Context } from "../../../shared/settings";

export const PARTS: Readonly<Record<string, readonly (readonly Context[])[]>> = {
  "merge-queue.on": [["merge-queue"], [], []],
  "merge-queue.review-model": [["merge-queue"], [], []],
  "merge-queue.thread-model": [["merge-queue"], [], []],
  "merge-queue.setup-chat": [["new-chats"], [], []],
  "merge-queue.land-here": [[], ["merge-queue"], []],
  "merge-queue.squash": [[], ["merge-queue"], []],
  "merge-queue.push": [[], ["merge-queue"], []],
  "merge-queue.scan-here": [[], ["merge-queue"], []],
  "merge-queue.reuse": [[], ["merge-queue"], []],
  "merge-queue.review": [[], ["merge-queue"], []],
  "merge-queue.delete-branches": [[], [], ["merge-queue"]],
  "merge-queue.scan": [[], [], ["merge-queue"]],
  "merge-queue.save-project": [[], [], ["merge-queue"]],
};
