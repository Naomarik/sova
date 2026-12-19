// Run: pnpm test -- server/extension-program.test.ts
// The start stamp an extension program's note keeps (§app.extensions/program): equal exactly when a start would
// hand the program the same things, and whether a running unit counts as Sova started it.
import { scratchAgentDir, dropScratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

const program = await import("./extension-program");
const { setSovaPort } = await import("./extensions");
after(dropScratchAgentDir);

const spec = (over: Partial<import("./extension-program").ProgramSpec> = {}) => ({ id: "web-shop", run: ["node", "s.mjs"], folder: "/srv/ext/web-shop", api: "http://127.0.0.1:41001", chatsDir: "/srv/chats", ...over });

test("the stamp changes with each thing a start hands the program, and with nothing else", () => {
  setSovaPort(4900);
  const base = program.startStamp(spec());
  assert.equal(program.startStamp(spec()), base, "the same entry");
  assert.equal(program.startStamp(spec({ folder: "/srv/ext/web-shop/" })), base, "the same folder spelled with a slash");
  const path = process.env.PATH;
  process.env.PATH = "/nowhere";
  try {
    assert.equal(program.startStamp(spec()), base, "PATH is not weighed");
  } finally {
    process.env.PATH = path;
  }
  const differs: [string, () => string][] = [
    ["folder", () => program.startStamp(spec({ folder: "/srv/ext/web-shop-2" }))],
    ["command", () => program.startStamp(spec({ run: ["node", "server.mjs"] }))],
    ["a command's argument split another way", () => program.startStamp(spec({ run: ["node s.mjs"] }))],
    ["port", () => program.startStamp(spec({ api: "http://127.0.0.1:41002" }))],
    ["chats folder", () => program.startStamp(spec({ chatsDir: "/srv/chats-moved" }))],
    ["no chats folder", () => program.startStamp(spec({ chatsDir: undefined }))],
    [
      "SOVA_URL",
      () => {
        setSovaPort(4901);
        try {
          return program.startStamp(spec());
        } finally {
          setSovaPort(4900);
        }
      },
    ],
    ["key file and data folder (another id)", () => program.startStamp(spec({ id: "web-shop-b" }))],
  ];
  for (const [what, stamp] of differs) assert.notEqual(stamp(), base, what);
  // The parts weighed are the ones a start hands over: the key file and data folder follow the id.
  const parts = program.startPartsOf(spec());
  assert.equal(parts.dataDir, program.extensionDataDir("web-shop"));
  assert.equal(parts.sovaUrl, "http://127.0.0.1:4900");
});

test("a running unit counts as Sova started it only with a note of the same stamp, and the same pid where both are known", () => {
  setSovaPort(4900);
  const dir = join(scratchAgentDir, "sova", "extension-programs", "started");
  mkdirSync(dir, { recursive: true });
  const note = (body: unknown) => {
    writeFileSync(join(dir, "web-shop.json"), typeof body === "string" ? body : JSON.stringify(body));
    program.forgetStartNotesForTest();
  };
  const stamp = program.startStamp(spec());
  const running = (pid: number | null) => ({ state: "active" as const, pid });
  const cases: [string, unknown, number | null, boolean][] = [
    ["same stamp and pid", { version: 1, stamp, pid: 10 }, 10, true],
    ["same stamp, the unit's pid unknown", { version: 1, stamp, pid: 10 }, null, true],
    ["same stamp, no pid noted", { version: 1, stamp, pid: null }, 11, true],
    ["same stamp, another pid", { version: 1, stamp, pid: 10 }, 11, false],
    ["another stamp", { version: 1, stamp: "0".repeat(64), pid: 10 }, 10, false],
    ["a damaged note", "{not json", 10, false],
    ["a note of the wrong shape", { version: 1, stamp: 5, pid: 10 }, 10, false],
  ];
  for (const [what, body, pid, as] of cases) {
    note(body);
    assert.equal(program.runsAsStarted(spec(), running(pid)), as, what);
  }
  program.forgetStartNotesForTest();
  assert.equal(program.runsAsStarted(spec({ id: "never-noted" }), running(10)), false, "no note at all");
});
