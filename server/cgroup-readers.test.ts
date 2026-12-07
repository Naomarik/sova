// Run: pnpm test -- server/cgroup-readers.test.ts
// Every reader of a `/proc/<pid>/cgroup` text in Sova gives the same answer whether the system writes only
// the unified line (`0::/…`) or also cgroup v1 controller lines (`1:net_cls:/`, written once something
// mounts that controller: VPN clients do), in any order. The trial's job checks once read the first
// line's text past 3 characters, so a v1 line first sent them to /sys/fs/cgroup/et_cls:/…, which isn't
// there. Each reader is checked on a server's unit and on a chat in a test slice under sova.slice,
// against answers written by hand; a stand-in reader built that old way must fail the rule.
import "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { test } from "node:test";
import { unifiedCgroup } from "../scripts/chat-runtime-trial/procs.mjs";
import { inAgentsSlice } from "../scripts/test-env.mjs";
import { ownUnit as agentCpuUnit } from "./agent-cpu";
import { unifiedCgroupPath } from "./background-jobs-capture";
import { ownServiceUnit } from "./merge-queue/cpu-limit";
import { ownUnit as codeHistoryUnit } from "./overseer-code-history";
import { unitOfCgroup } from "./project-services/leftovers";
import { parseSelfCgroup } from "./resource-monitor-proc";
import { userUnitOfCgroup } from "./updates/install-kind";

const SERVER = "/user.slice/user-1000.slice/user@1000.service/app.slice/sova-runtime.service";
const CHAT = "/user.slice/user-1000.slice/user@1000.service/sova.slice/sova-test_1_ab.slice/chat-x.scope";
const V1 = ["1:net_cls:/", "4:cpu,cpuacct:/"];

type Reader = (text: string) => unknown;
/** Each reader, and its answer for the server's and the chat's path, written by hand. */
const readers: [string, Reader, unknown, unknown][] = [
  ["agent-cpu ownUnit", agentCpuUnit, "sova-runtime.service", "chat-x.scope"],
  ["merge-queue cpu-limit ownServiceUnit", (t) => ownServiceUnit(() => t), "sova-runtime.service", null],
  ["background jobs unifiedCgroupPath", unifiedCgroupPath, SERVER, CHAT],
  ["resource monitor parseSelfCgroup", parseSelfCgroup, { path: SERVER, unit: "sova-runtime.service" }, { path: CHAT }],
  ["updates userUnitOfCgroup", userUnitOfCgroup, "sova-runtime.service", null],
  ["code history ownUnit", (t) => codeHistoryUnit(() => t), "sova-runtime.service", null],
  ["leftovers unitOfCgroup", unitOfCgroup, "sova-runtime.service", "chat-x.scope"],
  ["test env inAgentsSlice", inAgentsSlice, false, true],
  ["chat-runtime trial unifiedCgroup", unifiedCgroup, SERVER, CHAT],
];

/** Every order of the unified line among none, one or both v1 lines, as the file reads (one trailing newline). */
const texts = (path: string): string[] => {
  const orders = (xs: string[]): string[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
  const sets = [[], [V1[0]!], [V1[1]!], V1];
  return sets.flatMap((v1) => orders([`0::${path}`, ...v1]).map((lines) => `${lines.join("\n")}\n`));
};

/** Where `read` breaks the rule: the texts whose answer isn't `want`. */
const breaks = (read: Reader, path: string, want: unknown): string[] => texts(path).filter((t) => {
  try {
    return JSON.stringify(read(t)) !== JSON.stringify(want);
  } catch {
    return true;
  }
});

test("every cgroup reader gives its answer whatever v1 lines the file holds, in any order", () => {
  for (const [name, read, server, chat] of readers) {
    assert.deepEqual(breaks(read, SERVER, server), [], `${name} on the server's unit`);
    assert.deepEqual(breaks(read, CHAT, chat), [], `${name} on a chat`);
  }
});

test("the rule catches a reader that takes the first line's text past `0::`", () => {
  const firstLine: Reader = (t) => t.trim().slice(3);
  assert.notDeepEqual(breaks(firstLine, SERVER, SERVER), []);
});
