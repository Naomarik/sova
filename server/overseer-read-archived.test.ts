// An archived chat reads as a running one does (§app.overseer/read-paging, §chat.profiles/session-tools,
// §app.session-list/archive-compression): the Overseer's sova_read_session, a profile session's session_read
// and a peer's read (renderPeerRead), through the server's own hosts, read the whole transcript of an archived
// chat page by page and one row in full: a chat in its home and an older chat in the agent dir's sessions
// folder, each as it is and compressed. The read neither unarchives nor writes it.
// Throwaway agent dir and homes root; ~/.pi is never read or written.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { scratchRoot } from "./test-scratch";

const root = scratchRoot("sova-read-archived-");
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(root, "homes");
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });

const { buildOverseerTools, renderPeerRead } = await import("./overseer");
const { compressChat } = await import("./archive-compress/compress");
const { compressedAt } = await import("./archive-compress/store");
const { serverRedactor } = await import("./overseer-redact");
const { renderTranscript } = await import("./session-guards");
const { allRows } = await import("./transcript-rows");
const { powersHost } = await import("./session-profile-routes");
const { RunState, SessionLimits, sessionPowersTools, setPowersHost } = await import("./session-powers");
const { ARCHIVED_REFUSAL, isArchived, setArchived } = await import("./archived-sessions");
const { ensureChatHome } = await import("./chat-homes/root");
const { disposeAllChats } = await import("./chat-manager");

after(async () => {
  await disposeAllChats();
  rmSync(root, { recursive: true, force: true });
});

const ROWS = 60;
/** Row 37 is a reply far past what one read shows (12,000 characters), with a marker at its very end. */
const LONG = 37;
const longText = `#${LONG} START ${"q".repeat(30000)} THE-END`;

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

/** Each chat by how it is kept: id and conversation path. */
const chats = {
  "in its home": { id: "019a7000-0000-7000-8000-00000000ar01", home: true },
  "in the older sessions folder": { id: "019a7000-0000-7000-8000-00000000ar02", home: false },
  "in its home, compressed": { id: "019a7000-0000-7000-8000-00000000ar03", home: true },
  "in the older sessions folder, compressed": { id: "019a7000-0000-7000-8000-00000000ar04", home: false },
};
const pathOf = (c: { id: string; home: boolean }) =>
  c.home ? join(ensureChatHome(c.id), "sessions", `2026-01-01T00-00-00-000Z_${c.id}.jsonl`) : join(agentDir, "sessions", "--w--", `2026-01-01T00-00-00-000Z_${c.id}.jsonl`);
const paths: Record<string, string> = {};
for (const [where, c] of Object.entries(chats)) {
  const path = pathOf(c);
  paths[where] = path;
  archivedChat(path, c.id);
  assert.ok(isArchived(c.id));
  if (!where.endsWith("compressed")) continue;
  const row = { id: c.id, path, title: "Old work", cwd: "/w", createdAt: "2026-01-01T00:00:00Z", lastActiveAt: "2026-01-01T00:01:00Z", model: null, live: null, busy: false, origin: "web", archived: true };
  await compressChat(row as never, [], "user");
  assert.equal(existsSync(path), false, `${where}: its conversation is only compressed now`);
}
/** What a read must leave as it was: the conversation file, or the compressed file and the store. */
const untouched = (where: string): string[] => {
  const files = where.endsWith("compressed")
    ? [join(agentDir, "sova", "compressed-sessions.json"), chats[where as keyof typeof chats].home ? join(root, "homes", `${chats[where as keyof typeof chats].id}.tar.gz`) : `${paths[where]}.gz`]
    : [paths[where]!];
  return files.map((f) => readFileSync(f, "latin1"));
};

const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("");
const overseerRead = buildOverseerTools().find((t) => t.name === "sova_read_session")!;
setPowersHost(powersHost);
const limits = new SessionLimits("reader", undefined, null);
const profile = { id: "reader", label: "Reader", grant: ["sessions.all", "sessions.message"] } as never;
const sessionRead = sessionPowersTools({ sessionId: "reader", cwd: "/elsewhere", title: () => "reader", profile, run: new RunState(limits), limits }, () => join(root, "actions.jsonl")).find(
  (t) => t.name === "session_read",
)!;
const sessionSend = sessionPowersTools({ sessionId: "reader", cwd: "/elsewhere", title: () => "reader", profile, run: new RunState(limits), limits }, () => join(root, "actions.jsonl")).find(
  (t) => t.name === "session_send",
)!;
const readers = {
  sova_read_session: async (_where: string, p: Record<string, unknown>) => textOf(await overseerRead.execute("tc", p as never, undefined, undefined, undefined as never)),
  session_read: async (_where: string, p: Record<string, unknown>) => textOf(await sessionRead.execute("tc", p as never, undefined, undefined, undefined as never)),
  "a peer's read": async (where: string, { char_offset, ...p }: Record<string, unknown>) =>
    (await renderPeerRead(paths[where]!, { ...p, ...(char_offset !== undefined ? { charOffset: char_offset } : {}) } as never)).text,
};

describe("reading an archived chat in full", () => {
  for (const [where, { id }] of Object.entries(chats)) {
    for (const [tool, run] of Object.entries(readers)) {
      test(`${tool}, a chat ${where}: page by page every row once, then the long row whole; it stays archived, nothing of it written`, async () => {
        const before = untouched(where);
        const seen: number[] = [];
        let offset: number | null = 0;
        while (offset !== null) {
          const out = await run(where, { session: id, offset, items: 25, chars: 12000 });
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
        const page = await run(where, { session: id, offset: 30, items: 10 });
        assert.match(page, new RegExp(`… \\[cut; offset ${LONG}, items 1 reads it whole\\]`), "a page cuts the long row and names its offset");
        assert.ok(!page.includes("THE-END"));
        // The long row whole, part by part: each header's char_offset reads on.
        const parts: string[] = [];
        let c: number | null = 0;
        while (c !== null) {
          const out = await run(where, { session: id, offset: LONG, items: 1, chars: 12000, char_offset: c });
          const lines = out.split("\n");
          parts.push(lines.slice(2, -1).join("\n"));
          const rest = /; rest of this row: offset \d+, items 1, char_offset (\d+)/.exec(lines[1]!);
          c = rest ? Number(rest[1]) : null;
        }
        assert.equal(parts.length, 3);
        assert.equal(parts.join(""), `ASSISTANT: ${longText}`, "the long row whole, every character once");
        // A compressed chat's mark is its kept row (a homed chat's own mark went with its home folder).
        if (where.endsWith("compressed")) assert.equal(compressedAt(paths[where]!)?.row.archived, true, "still compressed and archived");
        else assert.ok(isArchived(id), "still archived");
        assert.deepEqual(untouched(where), before, "nothing of it written");
        if (where.endsWith("compressed")) assert.equal(existsSync(paths[where]!), false, "never unpacked in place");
      });
    }
  }
});

describe("a secret is redacted before a row is cut", () => {
  // A secret the server knows (a secret-named variable's value: overseer-redact.ts envSecretValues), built at runtime,
  // set before the first read below so the shared redactor knows it.
  const secret = ["rd", "Q7", "x2", "Lm", "9v", "Tp", "4w", "Zk", "8s", "Bn"].join("");
  process.env.READTEST_FAKE_TOKEN = secret;
  const id = "019a7000-0000-7000-8000-00000000ar05";
  const path = join(agentDir, "sessions", "--w--", `2026-01-01T00-00-00-000Z_${id}.jsonl`);
  // A user message (a chat with none is a husk no list shows), then the row: "ASSISTANT: " then filler, the secret
  // at characters 500–519, more filler.
  const text = `${"f".repeat(500 - 11)}${secret}${"g".repeat(600)}`;
  writeFileSync(path, `${[{ type: "session", version: 3, id, timestamp: "2026-01-01T00:00:00.000Z", cwd: "/w" }, { type: "message", id: "u0", parentId: null, timestamp: "2026-01-01T00:00:01.000Z", message: { role: "user", content: "go" } }, { type: "message", id: "e0", parentId: "u0", timestamp: "2026-01-01T00:00:02.000Z", message: { role: "assistant", content: [{ type: "text", text }] } }].map((l) => JSON.stringify(l)).join("\n")}\n`);
  setArchived(id, true);
  const windows = Array.from({ length: secret.length - 7 }, (_, i) => secret.slice(i, i + 8));

  // Parts that end inside the secret (start 0, every budget across it; start just before it) and start inside it.
  const reads: { char_offset: number; chars: number }[] = [];
  for (let chars = 500; chars <= 525; chars++) reads.push({ char_offset: 0, chars });
  for (let c = 0; c <= 30; c++) reads.push({ char_offset: c, chars: 500 });
  for (let c = 490; c <= 530; c++) reads.push({ char_offset: c, chars: 500 });
  /** Every read above through `run`; fails naming the first that shows 8 characters of the secret. */
  async function noPiece(run: (where: string, p: Record<string, unknown>) => Promise<string>): Promise<void> {
    paths["the secret chat"] = path;
    for (const r of reads) {
      const out = await run("the secret chat", { session: id, offset: 1, items: 1, ...r });
      for (const w of windows) assert.ok(!out.includes(w), `char_offset ${r.char_offset}, chars ${r.chars}: shows ${w.length} characters of the secret`);
    }
  }

  for (const [tool, run] of Object.entries(readers)) {
    test(`${tool}: no part shows 8 characters of it, wherever the part starts or ends`, async () => {
      await noPiece(run);
      // Control: the redactor knows it, and the reads saw the row.
      assert.match(await run("the secret chat", { session: id, offset: 1, items: 1, chars: 12000 }), /f\[redacted\]g/);
    });
  }

  test("the check catches a reader that redacts only the cut part (redaction after the cut, as before)", async () => {
    const afterCut = async (_where: string, p: Record<string, unknown>) =>
      serverRedactor().redact(renderTranscript(await allRows(path), { from: "start", offset: 1, items: 1, chars: p.chars as number, charOffset: p.char_offset as number, title: "T", id }).text);
    await assert.rejects(noPiece(afterCut));
  });
});

describe("a compressed chat takes no act", () => {
  for (const where of ["in its home, compressed", "in the older sessions folder, compressed"] as const) {
    test(`session_send to a chat ${where} is refused as an archived chat's ("unarchive it first"); nothing of it changes`, async () => {
      const { id } = chats[where];
      const before = untouched(where);
      await assert.rejects(sessionSend.execute("tc", { session: id, text: "wake up" } as never, undefined, undefined, undefined as never), (err: Error) => err.message === ARCHIVED_REFUSAL);
      assert.deepEqual(untouched(where), before);
      assert.equal(existsSync(paths[where]!), false, "never unpacked in place");
    });
  }
});
