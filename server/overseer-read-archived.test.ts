// An archived chat reads as a running one does (§app.overseer/read-paging, §chat.profiles/session-tools):
// the Overseer's sova_read_session and a profile session's session_read, through the server's own hosts,
// read the whole transcript of an archived chat page by page and one row in full, for a chat in its home
// and for an older chat in the agent dir's sessions folder. The read neither unarchives nor writes it.
// Throwaway agent dir and homes root; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("sova-read-archived-");
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "homes");
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { buildOverseerTools } = await import("./overseer");
const { powersHost } = await import("./session-profile-routes");
const { RunState, SessionLimits, sessionPowersTools, setPowersHost } = await import("./session-powers");
const { isArchived, setArchived } = await import("./archived-sessions");
const { ensureChatHome } = await import("./chat-homes/root");
const { disposeAllChats } = await import("./chat-manager");

after(async () => {
  await disposeAllChats();
  rmSync(root, { recursive: true, force: true });
});

const ROWS = 60;
/** Row 37 is a reply past the 1,000-character page cut, with a marker at its very end. */
const LONG = 37;
const longText = `#${LONG} START ${"q".repeat(4000)} THE-END`;

/** A chat of ROWS rows (user and reply in turn), archived. */
function archivedChat(path: string, id: string): void {
  const lines: unknown[] = [{ type: "session", version: 3, id, timestamp: "2026-01-01T00:00:00.000Z", cwd: "/w" }];
  for (let i = 0; i < ROWS; i++) {
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, i + 1)).toISOString();
    const text = i === LONG ? longText : `#${i} row`;
    const message = i % 2 === 0 ? { role: "user", content: text } : { role: "assistant", content: [{ type: "text", text }] };
    lines.push({ type: "message", id: `e${i}`, parentId: i ? `e${i - 1}` : null, timestamp: at, message });
  }
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  setArchived(id, true);
}

const homed = "019a7000-0000-7000-8000-00000000ar01";
const older = "019a7000-0000-7000-8000-00000000ar02";
const homedPath = join(ensureChatHome(homed), "sessions", `2026-01-01T00-00-00-000Z_${homed}.jsonl`);
const olderPath = join(agentDir, "sessions", "--w--", `2026-01-01T00-00-00-000Z_${older}.jsonl`);
archivedChat(homedPath, homed);
archivedChat(olderPath, older);

const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("");
const overseerRead = buildOverseerTools().find((t) => t.name === "sova_read_session")!;
setPowersHost(powersHost);
const limits = new SessionLimits("reader", undefined, null);
const profile = { id: "reader", label: "Reader", grant: ["sessions.all"] } as never;
const sessionRead = sessionPowersTools({ sessionId: "reader", cwd: "/elsewhere", title: () => "reader", profile, run: new RunState(limits), limits }, () => join(root, "actions.jsonl")).find(
  (t) => t.name === "session_read",
)!;
const readers = {
  sova_read_session: async (p: Record<string, unknown>) => textOf(await overseerRead.execute("tc", p as never, undefined, undefined, undefined as never)),
  session_read: async (p: Record<string, unknown>) => textOf(await sessionRead.execute("tc", p as never, undefined, undefined, undefined as never)),
};

describe("reading an archived chat in full", () => {
  for (const [where, id] of [
    ["in its home", homed],
    ["in the older sessions folder", older],
  ] as const) {
    for (const [tool, run] of Object.entries(readers)) {
      test(`${tool}, a chat ${where}: page by page every row once, then the long row whole; it stays archived and its file untouched`, async () => {
        const path = id === homed ? homedPath : olderPath;
        const before = readFileSync(path, "utf8");
        const seen: number[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
          const out = await run({ session: id, offset, items: 25, chars: 12000 });
          assert.match(out, /^<<untrusted content from another session: /);
          const head = /\(rows (\d+)–(\d+) of (\d+)[^)]*?(?:; next: from start, offset (\d+))?\)/.exec(out);
          assert.ok(head, out.slice(0, 300));
          assert.equal(Number(head[1]), offset + 1);
          assert.equal(Number(head[3]), ROWS);
          for (let i = Number(head[1]) - 1; i < Number(head[2]); i++) {
            assert.ok(out.includes(`#${i} `), `row ${i} on its page`);
            seen.push(i);
          }
          offset = head[4] === undefined ? null : Number(head[4]);
        }
        assert.deepEqual(seen, Array.from({ length: ROWS }, (_, i) => i));
        const page = await run({ session: id, offset: 30, items: 10 });
        assert.match(page, new RegExp(`… \\[cut; offset ${LONG}, items 1 reads it whole\\]`), "a page cuts the long row and names its offset");
        assert.ok(!page.includes("THE-END"));
        const one = await run({ session: id, offset: LONG, items: 1, chars: 12000 });
        assert.ok(one.includes(`ASSISTANT: ${longText}\n`), "one row, whole");
        assert.ok(isArchived(id), "still archived");
        assert.equal(readFileSync(path, "utf8"), before, "nothing written to it");
      });
    }
  }
});
