// The macOS process table's raw structs (server/agent-cpu-mac/libproc.ts), parsed from buffers built here by hand to
// sys/proc_info.h's and sysctl(KERN_PROCARGS2)'s layouts. The real calls are in agent-cpu-mac.integration.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BSDINFO_SIZE, parseBsdInfo, parseProcArgs, parseProcArgsEnv, PROC_FLAG_TRACED, SSTOP, SZOMB } from "./agent-cpu-mac/libproc";

function bsdinfo(o: { flags?: number; status?: number; pid: number; ppid: number; uid: number; pgid: number; sec: number; usec: number }): Uint8Array {
  const b = new Uint8Array(BSDINFO_SIZE);
  const v = new DataView(b.buffer);
  v.setUint32(0, o.flags ?? 0, true);
  v.setUint32(4, o.status ?? 2, true);
  v.setUint32(12, o.pid, true);
  v.setUint32(16, o.ppid, true);
  v.setUint32(20, o.uid, true);
  v.setUint32(100, o.pgid, true);
  v.setBigUint64(120, BigInt(o.sec), true);
  v.setBigUint64(128, BigInt(o.usec), true);
  return b;
}

test("proc_bsdinfo: pid, parent, group, owner, start (ms), and stopped, zombie and traced from status and flags", () => {
  const base = { pid: 4242, ppid: 1, uid: 501, pgid: 4240, sec: 1_700_000_000, usec: 123_456 };
  assert.deepEqual(parseBsdInfo(bsdinfo(base)), { pid: 4242, ppid: 1, uid: 501, pgid: 4240, stopped: false, zombie: false, traced: false, start: 1_700_000_000_123 });
  assert.equal(parseBsdInfo(bsdinfo({ ...base, status: SSTOP })).stopped, true);
  assert.equal(parseBsdInfo(bsdinfo({ ...base, status: SZOMB })).zombie, true);
  assert.equal(parseBsdInfo(bsdinfo({ ...base, flags: PROC_FLAG_TRACED | 0x10 })).traced, true);
  assert.equal(parseBsdInfo(bsdinfo({ ...base, flags: 0x10 | 0x20 })).traced, false);
});

/** A KERN_PROCARGS2 buffer: argc, exec path, NUL padding, the arguments, the environment, then what follows it. */
function procargs(argv: string[], env: string[], pad = 5): { buf: Uint8Array; len: number } {
  const enc = new TextEncoder();
  const parts: number[] = [];
  const str = (s: string) => parts.push(...enc.encode(s), 0);
  str(argv[0] ?? "");
  for (let i = 0; i < pad; i++) parts.push(0);
  for (const a of argv) str(a);
  for (const e of env) str(e);
  parts.push(0, ...enc.encode("ptr_munge=x"), 0);
  const buf = new Uint8Array(4 + parts.length + 16);
  new DataView(buf.buffer).setInt32(0, argv.length, true);
  buf.set(parts, 4);
  return { buf, len: 4 + parts.length };
}

test("KERN_PROCARGS2: only the asked variables, from the environment, never from the arguments or what follows", () => {
  const keys = ["SOVA_CHAT_ID", "PI_SESSION_ID"];
  const { buf, len } = procargs(["/bin/sh", "-c", "SOVA_CHAT_ID=fake"], ["HOME=/h", "PI_SESSION_ID=s-1", "X==y", "SOVA_CHAT_ID=c=1"]);
  assert.deepEqual(parseProcArgsEnv(buf, len, keys), { PI_SESSION_ID: "s-1", SOVA_CHAT_ID: "c=1" });
  assert.deepEqual(parseProcArgsEnv(...(Object.values(procargs(["a"], [])) as [Uint8Array, number]), keys), {});
  // Cut short anywhere: only values read whole, never a throw.
  for (let cut = 0; cut < len; cut++) {
    const got = parseProcArgsEnv(buf, cut, keys);
    for (const [k, v] of Object.entries(got)) assert.equal(v, k === "PI_SESSION_ID" ? "s-1" : "c=1", `cut at ${cut}`);
  }
  assert.deepEqual(parseProcArgsEnv(buf, 0, keys), {});
});

test("KERN_PROCARGS2: the arguments and the whole environment, each string read whole, nothing after the environment", () => {
  const argv = ["/opt/bun/bin/bun", "server/chat-runtime/main.ts"];
  const env = ["SOVA_CHAT_ID=c1", "SOVA_CHAT_UNIT=sova-chat-h1-c1"];
  const { buf, len } = procargs(argv, env);
  assert.deepEqual(parseProcArgs(buf, len), { argv, env });
  // Cut short anywhere: a prefix of what is there, never a part of a string, never a throw.
  for (let cut = 0; cut < len; cut++) {
    const got = parseProcArgs(buf, cut);
    assert.deepEqual(got.argv, argv.slice(0, got.argv.length), `cut at ${cut}`);
    assert.deepEqual(got.env, env.slice(0, got.env.length), `cut at ${cut}`);
    if (got.env.length) assert.equal(got.argv.length, argv.length, `cut at ${cut}`);
  }
});
