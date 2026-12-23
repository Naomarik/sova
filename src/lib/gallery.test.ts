// Run: pnpm test src/lib/gallery.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlignDocInfo, ExplanationInfo, TranscriptItem } from "../../shared/protocol";
import { filePress, type Gallery, galleryEmpty, galleryOf, shownFolder } from "./gallery";

const CWD = "/home/sam/work";
let clock = 0;
/** A row, a minute after the one before it. */
const row = (id: string, kind: TranscriptItem["kind"], over: Partial<TranscriptItem> = {}): TranscriptItem => ({ id, kind, at: new Date(Date.UTC(2026, 0, 1) + 60_000 * clock++).toISOString(), ...over });
const user = (id: string, text: string, over: Partial<TranscriptItem> = {}) => row(id, "user", { text, ...over });
const reply = (id: string, over: Partial<TranscriptItem> = {}) => row(id, "assistant-text", over);
/** A tool call and its result, as the light view sends them. */
const tool = (id: string, name: string, summary: string, result: Partial<TranscriptItem> = {}, call: Partial<TranscriptItem> = {}): TranscriptItem[] => [
  row(`${id}:1`, "tool-call", { text: name, toolCallId: `c-${id}`, tool: { summary }, ...call }),
  row(`${id}-r`, "tool-result", { toolCallId: `c-${id}`, facts: {}, ...result }),
];
const picture = (...keys: string[]): Partial<TranscriptItem> => ({ images: keys.map(() => ""), imageKeys: keys });
const failed: Partial<TranscriptItem> = { facts: { tool: { isError: true } } };
const flow = (title: string) => ({ kind: "flow", source: `title: ${title}\na -> b` });
const align = (id: string, doc: Partial<AlignDocInfo> & { id: string }): TranscriptItem =>
  row(id, "align", { toolCallId: `c-${id}`, align: { v: 1, changes: [], line: "", doc: { title: "", summary: "", findings: [], approach: [], rejected: [], questions: [], phase: "open", next: { f: 0, a: 0, x: 0, q: 0 }, rev: 1, createdAt: "", updatedAt: "", ...doc } } });
const question = (id: string, visual?: { kind: string; source: string }) => ({ id, topic: id, ask: id, recommendation: { choice: "", why: "" }, ...(visual ? { visual } : {}) });
const of = (...rows: (TranscriptItem | TranscriptItem[])[]): Gallery => galleryOf(rows.flat(), [], CWD);

test("nothing in the chat is an empty gallery; one item of any kind is not", () => {
  assert.equal(galleryEmpty(galleryOf([])), true);
  assert.equal(galleryEmpty(of(user("u", "hello"), reply("a:0"), tool("t", "bash", "ls"))), true);
  assert.equal(galleryEmpty(of(user("u", "read docs/plan.md"))), false);
});

test("a tool's picture leads to the call, whose row draws it, and its bytes stay with the result", () => {
  const [img] = of(tool("t", "read", "/x/shot.png", picture("k1", "k2"))).images;
  assert.deepEqual(img!.target, { rowId: "t:1", callId: "c-t", part: "image", index: 0 });
  assert.deepEqual(img!.picture, { rowId: "t-r", index: 0 });
  assert.deepEqual([img!.from, img!.name], [{ kind: "tool", tool: "read" }, "shot.png"]);
});

test("a result with no call leads to itself", () => {
  const orphan = row("r", "tool-result", { toolCallId: "gone", facts: { tool: { name: "browser" } }, ...picture("k") });
  const [img] = of(orphan).images;
  assert.equal(img!.target.rowId, "r");
  assert.deepEqual(img!.from, { kind: "tool", tool: "browser" });
});

test("the same bytes are one tile, counted, leading to the newest; the same path with other bytes is another tile", () => {
  const rows = [...tool("a", "read", "/x/s.png", picture("same")), user("u", "", picture("same")), ...tool("b", "read", "/x/s.png", picture("other")), ...tool("c", "read", "/x/copy.png", picture("same"))];
  const { images } = of(rows);
  assert.deepEqual(images.map((i) => [i.key, i.count, i.target.rowId, i.name]), [["b:same", 3, "c:1", "copy.png"], ["b:other", 1, "b:1", "s.png"]]);
});

test("a picture named only by its path is one tile per path, leading to the newest; never one with a stored picture of that name", () => {
  const at = (path: string, available = true) => ({ path, name: path.slice(5), mimeType: "image/png", available });
  const { images } = of(
    user("u", "", { attachments: [at("/tmp/s.png"), at("/tmp/other.png")] }),
    tool("t", "read", "/tmp/s.png", picture("k")),
    reply("a:0", { attachments: [at("/tmp/s.png"), at("/tmp/gone.png", false)] }),
  );
  assert.deepEqual(images.map((i) => [i.from.kind, i.count, i.picture, i.target]), [
    ["reply", 2, { file: "/tmp/s.png" }, { rowId: "a:0", part: "image", file: "/tmp/s.png" }],
    ["tool", 1, { rowId: "t-r", index: 0 }, { rowId: "t:1", callId: "c-t", part: "image", index: 0 }],
    ["you", 1, { file: "/tmp/other.png" }, { rowId: "u", part: "image", file: "/tmp/other.png" }],
  ]);
});

test("an older host's rows, without the new fields, give tiles with no picture that still jump", () => {
  const { images, drawings, tours } = of(user("u", "", { images: ["", ""] }), tool("t", "read", "/x/s.png", { images: [""], facts: undefined, meta: { type: "message" } }), reply("a:0"));
  assert.deepEqual(images.map((i) => [i.picture, i.count, i.target.rowId, i.target.index]), [[null, 1, "t:1", 0], [null, 1, "u", 0], [null, 1, "u", 1]]);
  assert.deepEqual([drawings, tours], [[], []]);
  // Not even a call's line, or facts.
  assert.doesNotThrow(() => of(row("c:0", "tool-call", { toolCallId: "x" }), row("r", "tool-result", { toolCallId: "x" }), row("n", "align"), row("rep", "report")));
});

test("each of a reply's drawings has its own place", () => {
  const { drawings } = of(reply("a:2", { drawings: [{ kind: "flow", title: "One" }, { kind: "chart" }] }), reply("b:0", { drawings: [{ kind: "tree" }] }));
  assert.deepEqual(drawings.map((d) => [d.kind, d.title, d.target]), [
    ["tree", undefined, { rowId: "b:0", part: "drawing", index: 0 }],
    ["flow", "One", { rowId: "a:2", part: "drawing", index: 0 }],
    ["chart", undefined, { rowId: "a:2", part: "drawing", index: 1 }],
  ]);
});

test("an alignment's drawings come once, from its newest version, each at its place among all its visuals", () => {
  const old = align("v1", { id: "al_1", visual: flow("Old"), questions: [question("q1", flow("Dropped later"))] });
  const now = align("v3", {
    id: "al_1",
    visual: flow("Plan"),
    questions: [question("q1", { kind: "flow", source: "" }), question("q2"), question("q3", { kind: "vis nonsense", source: "x" }), question("q4", flow("Choice")), question("q5", { kind: "project.board", source: "title: Board\n{}" })],
  });
  const { drawings } = of(old, align("other", { id: "al_2", visual: flow("Else") }), align("v2", { id: "al_1", visual: flow("Older") }), now, align("exempt", { id: "al_9" }));
  assert.deepEqual(drawings.map((d) => [d.align, d.title, d.target.rowId, d.target.index]), [["al_1", "Plan", "v3", 0], ["al_1", "Choice", "v3", 3], ["al_1", "Board", "v3", 4], ["al_2", "Else", "other", 0]]);
  assert.equal(drawings[0]!.target.callId, "c-v3");
});

test("one row per tour, its newest success; a failed call names no tour", () => {
  const tour = (tourId: string, title: string, steps = 4): Partial<TranscriptItem> => ({ tool: { tour: { tourId, title, steps } } });
  const { tours } = of(tool("a", "record_tour", "", tour("t1", "Look")), tool("b", "record_tour", "", tour("t2", "Other")), tool("c", "show_tour", "", tour("t1", "Look again", 5)), tool("d", "record_tour", "", failed));
  assert.deepEqual(tours.map((t) => [t.title, t.steps, t.count, t.target.rowId]), [["Look again", 5, 2, "c:1"], ["Other", 4, 1, "b:1"]]);
});

test("files: documents only, one row per place however it was written, with each way it was used", () => {
  const { files } = of(
    user("u", "compare ~/work/docs/plan.md with src/app.ts"),
    tool("a", "read", "docs/plan.md"),
    tool("b", "mcp__sova__write", "/home/sam/work/docs/./plan.md"),
    tool("c", "Edit", "/home/sam/work/docs/plan.md"),
    tool("d", "read", "src/app.ts"),
    tool("e", "read", "/data/q3.PDF"),
    tool("f", "bash", "cat docs/other.md"),
  );
  assert.deepEqual(files.map((f) => [f.path, f.kind, f.count, f.uses, f.target.rowId]), [
    ["/data/q3.PDF", "other", 1, { read: 1, written: 0, named: 0 }, "e:1"],
    ["/home/sam/work/docs/plan.md", "text", 4, { read: 1, written: 2, named: 1 }, "c:1"],
  ]);
});

test("prose and web pages only read aren't listed; written or named they are, their reads counted whichever came first; tables, office files and media need only a read", () => {
  const { files } = of(
    tool("a", "read", "AGENTS.md"), tool("b", "read", "site/index.html"), tool("c", "read", "notes.txt"),
    tool("d", "read", "before.md"), tool("e", "write", "before.md"),
    tool("f", "edit", "after.html"), tool("g", "read", "after.html"),
    user("u", "read named.rst"), tool("h", "read", "named.rst"),
    tool("i", "read", "t.csv"), tool("j", "read", "b.xlsx"), tool("k", "read", "talk.mp4"),
    tool("l", "read", "said.wav"), tool("m", "write", "app.ts"), tool("n", "write", "package.json"), tool("o", "read", "shot.png"),
  );
  assert.deepEqual(files.map((f) => [f.path.slice(CWD.length + 1), f.kind, f.uses.read, f.uses.written, f.uses.named, f.target.rowId]), [
    ["said.wav", "other", 1, 0, 0, "l:1"],
    ["talk.mp4", "other", 1, 0, 0, "k:1"],
    ["b.xlsx", "other", 1, 0, 0, "j:1"],
    ["t.csv", "text", 1, 0, 0, "i:1"],
    ["named.rst", "text", 1, 0, 1, "h:1"],
    ["after.html", "other", 1, 1, 0, "g:1"],
    ["before.md", "text", 1, 1, 0, "e:1"],
  ]);
});

test("a use that didn't happen lists nothing: a failed or unfinished call, another server's tool, someone else's message", () => {
  const { files, links } = of(
    tool("a", "write", "/x/failed.md", failed),
    row("b:0", "tool-call", { text: "write", toolCallId: "c-b", tool: { summary: "/x/running.md" } }),
    tool("c", "write", "/x/server.md", {}, { mcp: { server: "files", tool: "write" } }),
    user("u", "look at /x/theirs.md"),
    row("m", "info", { overseerMark: { kind: "sent", targetId: "u" } }),
    reply("a:0", { text: "see /x/mine.md" }),
    tool("d", "read_link", "https://example.com/failed", failed),
  );
  assert.deepEqual([files, links], [[], []]);
});

test("a chat's own drawing kind has the title the chat draws it with, on an alignment's card as in a reply", () => {
  const long = "t".repeat(300);
  const { drawings } = of(align("v", { id: "al_3", visual: { kind: "project.board", source: `title: ${long}\n{}` } }), row("r:0", "assistant-text", { drawings: [{ kind: "project.board", title: "In a reply" }] }));
  assert.deepEqual(drawings.map((d) => [d.kind, d.title]), [["project.board", "In a reply"], ["project.board", long.slice(0, 200)]]);
});

test("links: each page once, by its address, and only http(s)", () => {
  const { links } = of(tool("a", "read_link", "https://Example.com"), tool("b", "read_link", "https://example.com/doc?x=1"), tool("c", "mcp__sova__read_link", "https://example.com/"), tool("d", "read_link", "file:///etc/passwd"), tool("e", "read_link", "javascript:alert(1)"), tool("f", "read_link", ""), tool("g", "search_web", "https://example.com/q"), tool("h", "MCP__Sova__Read_Link", "https://example.com/upper"), tool("i", "WebFetch", "https://example.com/fetched"));
  assert.deepEqual(links.map((l) => [l.url, l.count, l.target.rowId]), [["https://example.com/fetched", 1, "i:1"], ["https://example.com/upper", 1, "h:1"], ["https://example.com/", 2, "c:1"], ["https://example.com/doc?x=1", 1, "b:1"]]);
});

test("a line cut to 200 characters names nothing: its end, and so its file or page, is unknown", () => {
  const long = (end: string, n: number) => `${"/x".repeat(n)}`.slice(0, n - end.length) + end;
  const url = `https://example.com/${"p".repeat(180)}`;
  assert.equal(url.length, 200);
  // Cut right after a name that happens to end like a document ("…/a.md" of "…/a.mdx/readme.txt").
  const cut = of(tool("a", "write", long("/a.md", 200)), tool("b", "read_link", url), tool("c", "read", long("/a.png", 200), picture("k")));
  assert.deepEqual([cut.files, cut.links, cut.images[0]!.name], [[], [], undefined]);
  // A host that sends the whole line lists it.
  const whole = of(tool("a", "write", long("/a.md", 201)), tool("b", "read_link", `${url}q`));
  assert.deepEqual([whole.files.length, whole.links.length], [1, 1]);
});

test("an explanation leads to its report row; one a rewind took back isn't listed", () => {
  const info = (id: string, createdAt: string) => ({ id, topic: id, createdAt }) as unknown as ExplanationInfo;
  const rep = (id: string) => row(`r-${id}`, "report", { report: { explain: info(id, "") } } as unknown as Partial<TranscriptItem>);
  const list = [info("old", "2026-01-01"), info("new", "2026-01-02"), info("gone", "2026-01-03")];
  assert.deepEqual(galleryOf([rep("old"), rep("new")], list).explanations.map((x) => [x.info.id, x.target.rowId]), [["new", "r-new"], ["old", "r-old"]]);
});

test("without the chat's folder a relative path names no file, and an absolute one still does", () => {
  const rows = [...tool("a", "write", "docs/plan.md"), ...tool("b", "write", "/x/plan.md")];
  assert.deepEqual(galleryOf(rows).files.map((f) => f.path), ["/x/plan.md"]);
});

test("only a text document of a chat on this computer opens", () => {
  const press = (kind: "text" | "other", elsewhere: boolean) => filePress({ kind }, elsewhere);
  assert.deepEqual([press("text", false), press("other", false), press("text", true), press("other", true)], ["open", "jump", "jump", "jump"]);
});

test("a file's folder reads from the chat's folder down, else from home, else whole", () => {
  const shown = (path: string, cwd?: string) => shownFolder(path, cwd);
  assert.deepEqual(
    [shown(`${CWD}/docs/a/x.md`, CWD), shown(`${CWD}/x.md`, CWD), shown(`${CWD}er/x.md`, CWD), shown("/home/sam/x.md", CWD), shown("/home/samantha/x.md", CWD), shown("/srv/x.md", CWD), shown("/x.md", CWD), shown("~/n/x.md", CWD), shown(`${CWD}/x.md`)],
    ["docs/a", "~/work", "~/worker", "~", "/home/samantha", "/srv", "/", "~/n", CWD],
  );
});

test("an ssh chat's file is one row at its place on the target, whether the call named it there or in the local stand-in folder", () => {
  const rows = [...tool("a", "write", "/agent/targets/box/srv/app/docs/plan.md"), ...tool("b", "edit", "docs/plan.md"), user("u", "see /srv/app/docs/plan.md")];
  assert.deepEqual(galleryOf(rows, [], "/srv/app", "/agent/targets/box").files.map((f) => [f.path, f.count]), [["/srv/app/docs/plan.md", 3]]);
});
