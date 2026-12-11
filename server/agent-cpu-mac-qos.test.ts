// The agents' QoS clamp on macOS (server/agent-cpu-mac/qos.ts): which argv start under `taskpolicy -c utility`. No
// program runs: whether a file is executable is a stand-in.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { QOS_PREFIX, qosArgv, setQosOn, TASKPOLICY, withQos } from "./agent-cpu-mac/qos";

afterEach(() => setQosOn(false));

test("the clamp goes in front exactly when the spawn would find the program, and taskpolicy is there", () => {
  const files = new Set([TASKPOLICY, "/usr/bin/git", "/work/bin/run", "/opt/x/tool"]);
  const isExec = (f: string) => files.has(f);
  const cases: [string[], { cwd?: string; path?: string }, boolean][] = [
    [["git", "status"], { path: "/usr/local/bin:/usr/bin" }, true],
    [["git"], { path: "/usr/local/bin" }, false],
    [["git"], {}, false],
    [["/usr/bin/git", "log"], {}, true],
    [["/usr/bin/nope"], { path: "/usr/bin" }, false],
    [["bin/run"], { cwd: "/work" }, true],
    [["./bin/run"], { cwd: "/work" }, true],
    [["bin/run"], { cwd: "/elsewhere" }, false],
    [["tool"], { path: "::/opt/x" }, true],
    [[], { path: "/usr/bin" }, false],
  ];
  for (const [argv, o, prefixed] of cases) assert.deepEqual(withQos(argv, o, isExec), prefixed ? [...QOS_PREFIX, ...argv] : argv, `${argv.join(" ")} ${JSON.stringify(o)}`);
  // No taskpolicy: never prefixed.
  assert.deepEqual(withQos(["/usr/bin/git"], {}, (f) => f !== TASKPOLICY && isExec(f)), ["/usr/bin/git"]);
  assert.deepEqual(QOS_PREFIX, ["/usr/sbin/taskpolicy", "-c", "utility"]);
});

test("with the limit off nothing is prefixed; on, what withQos says", () => {
  const argv = ["/bin/sh", "-c", "true"];
  assert.deepEqual(qosArgv(argv, {}), argv);
  setQosOn(true);
  assert.deepEqual(qosArgv(argv, {}), withQos(argv, {}));
});
