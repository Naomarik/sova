// A project's definition is read whole by many features; the queue's keys are read off its `merge` section.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [{ access: /\.merge\??\.(?:push|review|land|reuse|deleteBranches|squash|scan|checks)(?![\w"'-])/ }];
