// The bounded transcript read every session tool shares (renderTranscript, readBounds):
// §app.overseer/read-paging, §chat.profiles/session-tools. Pure: no agent dir, no files.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionSummary, TranscriptItem } from "../shared/protocol";
import { CHAR_OFFSET_REFUSAL, OFFSET_FROM_REFUSAL, readBounds, Refusal, renderTranscript, type TranscriptSlice, writableRefusal } from "./session-guards";
import { ARCHIVED_REFUSAL } from "./archived-sessions";

/** M rows, row i reading `#i ` then filler; lengths vary, every 7th past the 1,000-character page cut. */
function rowsOf(m: number): TranscriptItem[] {
  return Array.from({ length: m }, (_, i) => ({
    id: `r${i}`,
    kind: i % 2 ? "assistant-text" : "user",
    text: `#${i} ${"w".repeat(i % 7 === 3 ? 2400 : (i * 137) % 900)}`,
  })) as TranscriptItem[];
}
const read = (items: TranscriptItem[], o: { from?: "tail" | "start" | "last_user" | "ending"; items: number; chars: number; offset?: number; charOffset?: number }) =>
  renderTranscript(items, { from: o.from ?? "start", title: "T", id: "x", ...o });

/** The header's rows (1-based, inclusive) and the offset it says reads on, if any. */
function header(s: TranscriptSlice): { a: number; b: number; n: number; next: number | null } {
  const line = s.text.split("\n")[1]!;
  const m = /^\(rows? (\d+)(?:–(\d+))? of (\d+)/.exec(line);
  assert.ok(m, `a header naming the rows: ${line}`);
  const next = /next: from start, offset (\d+)\)$/.exec(line);
  return { a: Number(m[1]), b: Number(m[2] ?? m[1]), n: Number(m[3]), next: next ? Number(next[1]) : null };
}

/** Reads page after page from offset 0, following each header's next offset; fails unless every row is seen once, in order. */
function walk(items: TranscriptItem[], size: number, chars: number, reader = read): void {
  const m = items.length;
  const at = `m=${m} size=${size} chars=${chars}`;
  const seen: number[] = [];
  let offset: number | null = 0;
  for (let guard = 0; offset !== null; guard++) {
    assert.ok(guard <= m, `${at}: the walk ends`);
    const s = reader(items, { items: size, chars, offset });
    const h = header(s);
    assert.equal(s.from, offset, "from is the offset asked for");
    assert.equal(s.total, m);
    assert.equal(h.n, m);
    assert.equal(h.a, offset + 1, `${at}: the page starts at the offset`);
    assert.ok(h.b - h.a + 1 <= size, "never more rows than asked");
    for (let i = h.a - 1; i < h.b; i++) {
      assert.ok(s.text.includes(`#${i} `), `${at}: row ${i} is on the page that names it`);
      seen.push(i);
    }
    assert.equal(h.next, h.b < m ? h.b : null, "the next offset is the first row not shown, and none after the last");
    offset = h.next;
  }
  assert.deepEqual(seen, Array.from({ length: m }, (_, i) => i), at);
}

describe("reading page by page (offset)", () => {
  test("for any length and page size, following each header's next offset from 0 visits every row once, in order, and stops at the last", () => {
    for (const m of [1, 2, 39, 40, 41, 97]) {
      const items = rowsOf(m);
      // 12,000 fits whole pages; 500 drops rows for length on most pages.
      for (let size = 1; size <= 40; size++) for (const chars of [12000, 500]) walk(items, size, chars);
    }
  });

  test("the walk catches a reader that skips a row: a header whose next offset is one past the first row not shown", () => {
    const skips: typeof read = (items, o) => {
      const s = read(items, o);
      return { ...s, text: s.text.replace(/offset (\d+)\)$/m, (_, b) => `offset ${Number(b) + 1})`) };
    };
    assert.throws(() => walk(rowsOf(41), 20, 12000, skips));
  });

  test("an offset at or past the last row says nothing is there, inside the untrusted wrapper; an empty transcript says nothing to show", () => {
    for (const offset of [5, 6, 100]) {
      const s = read(rowsOf(5), { items: 20, chars: 6000, offset });
      assert.deepEqual(s.text.split("\n").slice(1), ["(nothing past row 5 of 5)", "<<end of untrusted content>>"]);
      assert.equal(s.from, offset);
    }
    assert.deepEqual(read([], { items: 20, chars: 6000, offset: 0 }).text.split("\n").slice(1), ["(nothing to show)", "<<end of untrusted content>>"]);
  });

  test("a tail read names its rows, how many didn't fit, and the offset of the page before it; from and total for a peer", () => {
    const items = Array.from({ length: 131 }, (_, i) => ({ id: `r${i}`, kind: "user", text: `#${i}` })) as TranscriptItem[];
    const s = read(items, { from: "tail", items: 40, chars: 12000 });
    assert.equal(s.text.split("\n")[1], "(rows 92–131 of 131; earlier: from start, offset 51)");
    assert.deepEqual([s.from, s.total], [91, 131]);
    const tight = read(rowsOf(60), { from: "tail", items: 40, chars: 2000 });
    const h = header(tight);
    assert.equal(h.b, 60, "a tail read keeps the newest row");
    assert.match(tight.text.split("\n")[1]!, new RegExp(`^\\(rows ${h.a}–60 of 60; ${40 - (60 - h.a + 1)} more didn't fit 2,000 characters; earlier: from start, offset ${h.a - 1 - 40 < 0 ? 0 : h.a - 1 - 40}\\)$`));
    assert.equal(tight.from, h.a - 1);
  });
});

describe("one row in full (items 1)", () => {
  const long = `#0 START ${"m".repeat(5000)} END`;
  const items = [{ id: "u", kind: "user", text: "ask" }, { id: "a", kind: "assistant-text", text: long }, { id: "v", kind: "user", text: "more" }] as TranscriptItem[];

  test("a page of several rows cuts the long row at 1,000 characters and names the offset that reads it whole", () => {
    const row = read(items, { items: 3, chars: 12000 }).text.split("\n").find((l) => l.startsWith("ASSISTANT:"))!;
    assert.equal(row.length, 1000);
    assert.ok(row.endsWith("… [cut; offset 1, items 1 reads it whole]"), row);
  });

  test("a one-row window shows the row whole, and the next offset", () => {
    const s = read(items, { items: 1, chars: 12000, offset: 1 });
    assert.deepEqual(s.text.split("\n").slice(1), ["(row 2 of 3; next: from start, offset 2)", `ASSISTANT: ${long}`, "<<end of untrusted content>>"]);
  });

  test("a page the budget leaves one row, longer than the budget, shows its first part as a one-row read does and says so", () => {
    const s = read(items, { items: 3, chars: 500, offset: 1 });
    const [, head, body] = s.text.split("\n");
    assert.equal(head, `(row 2 of 3; 1 more didn't fit 500 characters; characters 1–500 of ${(11 + long.length).toLocaleString("en-US")}; rest of this row: offset 1, items 1, char_offset 500; next: from start, offset 2)`);
    assert.equal(body, `ASSISTANT: ${long}`.slice(0, 500));
  });
});

/** Reads row `row` part after part from character 0, following each header's char_offset; returns the parts joined. */
function walkRow(items: TranscriptItem[], row: number, chars: number, reader = read): string {
  const parts: string[] = [];
  let c: number | null = 0;
  for (let guard = 0; c !== null; guard++) {
    assert.ok(guard < 100, "the walk ends");
    const s = reader(items, { items: 1, chars, offset: row, charOffset: c });
    const lines = s.text.split("\n");
    const head = lines[1]!;
    const body = lines.slice(2, -1).join("\n");
    assert.equal(s.charFrom, c);
    const part = /; characters ([\d,]+)–([\d,]+) of ([\d,]+)/.exec(head);
    if (part) {
      assert.equal(Number(part[1]!.replaceAll(",", "")), c + 1, head);
      assert.equal(body.length, Number(part[2]!.replaceAll(",", "")) - c, "the part is as long as its header says");
      assert.ok(body.length <= chars);
    } else assert.equal(c, 0, "a row that fits is read in one part");
    assert.ok(!/^[\uDC00-\uDFFF]/.test(body) && !/[\uD800-\uDBFF]$/.test(body), "no part splits a surrogate pair");
    parts.push(body);
    const rest = /; rest of this row: offset (\d+), items 1, char_offset (\d+)/.exec(head);
    if (rest) assert.equal(Number(rest[1]), row);
    c = rest ? Number(rest[2]) : null;
  }
  return parts.join("");
}

describe("one row in parts (items 1, char_offset)", () => {
  /** A reply whose whole row is `len` characters, with line breaks and emoji (surrogate pairs) on many boundaries. */
  const reply = (len: number) => {
    let t = "";
    for (let i = 0; t.length < len - 11; i++) t += i % 97 === 0 ? "\n" : i % 3 === 0 ? "😀" : "x";
    // Never a half emoji at the row's own end: the fixture's cut, not the reader's.
    return t.slice(0, len - 11).replace(/[\uD800-\uDBFF]$/, "x");
  };

  test("for any row length, following each header's char_offset from 0 reads every character once: the parts join into the row", () => {
    for (const len of [11, 12, 499, 500, 501, 12000, 12001, 35210]) {
      const text = reply(len);
      const items = [{ id: "u", kind: "user", text: "ask" }, { id: "a", kind: "assistant-text", text }] as TranscriptItem[];
      for (const chars of [500, 12000]) assert.equal(walkRow(items, 1, chars), `ASSISTANT: ${text}`, `len=${len} chars=${chars}`);
    }
  });

  test("the walk catches a reader that skips a character: a header whose char_offset is one past the part's end", () => {
    const skips: typeof read = (items, o) => {
      const s = read(items, o);
      return { ...s, text: s.text.replace(/char_offset (\d+)/, (_, c) => `char_offset ${Number(c) + 1}`) };
    };
    const items = [{ id: "a", kind: "assistant-text", text: "y".repeat(3000) }] as TranscriptItem[];
    assert.throws(() => assert.equal(walkRow(items, 0, 1000, skips), `ASSISTANT: ${"y".repeat(3000)}`));
  });

  test("a char_offset at or past the row's end says nothing is there", () => {
    const items = [{ id: "a", kind: "assistant-text", text: "short" }] as TranscriptItem[];
    for (const charOffset of [16, 99]) assert.deepEqual(read(items, { items: 1, chars: 500, offset: 0, charOffset }).text.split("\n").slice(1), ["(row 1 of 1; nothing past character 16 of 16)", "<<end of untrusted content>>"]);
  });
});

describe("readBounds", () => {
  const refused = (p: Record<string, unknown>, forms?: ("tail" | "start" | "last_user" | "ending")[]) => {
    try {
      readBounds(p, forms);
    } catch (err) {
      assert.ok(err instanceof Refusal);
      return err.message;
    }
    return null;
  };

  test("offset reads from the start: alone or with from start; refused with any other from", () => {
    assert.deepEqual(readBounds({ offset: 40 }), { from: "start", items: 20, chars: 6000, offset: 40 });
    assert.deepEqual(readBounds({ offset: 0, from: "start", items: 1 }), { from: "start", items: 1, chars: 6000, offset: 0 });
    for (const from of ["tail", "last_user"]) assert.equal(refused({ offset: 3, from }), OFFSET_FROM_REFUSAL);
    assert.equal(refused({ offset: 3, from: "ending" }, ["tail", "start", "last_user", "ending"]), OFFSET_FROM_REFUSAL);
    for (const offset of [-1, 1.5, "3"]) assert.match(refused({ offset }) ?? "", /^offset is a row index/);
  });

  test("char_offset reads within one row: items 1 only, never with the ending view", () => {
    assert.deepEqual(readBounds({ offset: 7, items: 1, char_offset: 12000 }), { from: "start", items: 1, chars: 6000, offset: 7, charOffset: 12000 });
    assert.deepEqual(readBounds({ from: "tail", items: 1, char_offset: 0 }), { from: "tail", items: 1, chars: 6000, charOffset: 0 });
    for (const p of [{ char_offset: 5 }, { items: 2, char_offset: 5 }, { from: "ending", items: 1, char_offset: 5 }]) assert.equal(refused(p, ["tail", "start", "last_user", "ending"]), CHAR_OFFSET_REFUSAL);
    for (const char_offset of [-1, 2.5, "9"]) assert.match(refused({ items: 1, char_offset }) ?? "", /^char_offset is a character index/);
  });

  test("the ending view, where a tool offers it, reads 12,000 characters by default; elsewhere it is a tail read", () => {
    assert.deepEqual(readBounds({ from: "ending" }, ["tail", "start", "last_user", "ending"]), { from: "ending", items: 20, chars: 12000 });
    assert.deepEqual(readBounds({ from: "ending" }), { from: "tail", items: 20, chars: 6000 });
  });
});

describe("writableRefusal", () => {
  test("a compressed chat is view-only: every act is refused as an archived chat's (unarchive it first), whatever else it is; an unarchive alone reaches its route", () => {
    const row = (extra: Partial<SessionSummary>) => ({ id: "c", title: "Old", path: "/s/c.jsonl", archived: true, compressed: true, ...extra }) as SessionSummary;
    for (const extra of [{}, { overseer: true }, { workerSession: true }] as Partial<SessionSummary>[]) assert.equal(writableRefusal(row(extra)), ARCHIVED_REFUSAL);
    assert.equal(writableRefusal(row({}), undefined, { unarchive: true }), null);
    assert.equal(writableRefusal(row({ compressed: undefined })), null, "an archived chat as it is takes acts as before");
  });
});
