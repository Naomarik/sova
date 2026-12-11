// Read's routing by link and its pure readers (captions, image types, GitHub threads), and the paths
// that need no socket: the local service's page, its routing of PDFs, and missing helper programs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linkKind, pickCaptions, readLink, routedType, scriptOnly, unavailableWhy, sniffImage, threadText, vttToText, youtubeId, type ReadCtx } from "./readers";

test("each kind of link goes to its reader", () => {
  const cases: [string, string][] = [
    ["https://www.youtube.com/watch?v=jNQXAC9IVRw&t=3", "youtube"],
    ["https://youtu.be/jNQXAC9IVRw", "youtube"],
    ["https://m.youtube.com/shorts/jNQXAC9IVRw", "youtube"],
    ["https://www.youtube.com/@channel", "page"],
    ["https://github.com/owner/repo", "github-repo"],
    ["https://github.com/owner/repo/", "github-repo"],
    ["https://github.com/owner/repo/tree/main/src", "github-tree"],
    ["https://github.com/owner/repo/blob/main/src/a.ts", "github-blob"],
    ["https://github.com/owner/repo/blob/main/docs/logo.png", "image"],
    ["https://github.com/owner/repo/blob/main/paper.pdf", "pdf"],
    ["https://github.com/owner/repo/issues/12", "github-issue"],
    ["https://github.com/owner/repo/pull/7", "github-pr"],
    ["https://github.com/owner/repo/issues", "page"],
    ["https://github.com/owner", "page"],
    ["https://arxiv.org/pdf/1706.03762.pdf", "pdf"],
    ["https://example.com/photo.JPG", "image"],
    ["https://example.com/a/b?c=1", "page"],
  ];
  for (const [url, kind] of cases) assert.equal(linkKind(new URL(url)), kind, url);
  assert.equal(youtubeId(new URL("https://www.youtube.com/watch?v=short")), null);
});

test("captions become text: tags dropped, rolling repeats removed, a time mark every 30 s", () => {
  const vtt = `WEBVTT\nKind: captions\n\n00:00:01.000 --> 00:00:03.000 align:start\nhello <00:00:01.500><c>there</c>\n\n00:00:03.000 --> 00:00:05.000\nhello there\nnext &amp; line\n\n00:00:35.000 --> 00:00:37.000\nlater\n\n01:00:02.000 --> 01:00:03.000\nan hour in`;
  assert.equal(vttToText(vtt), "[0:01] hello there next & line\n[0:35] later\n[1:00:02] an hour in");
});

test("captions are picked English written first, then English automatic, then the video's own language", () => {
  assert.equal(pickCaptions(["v.en-orig.vtt", "v.en.vtt", "v.info.json"]), "v.en.vtt");
  assert.equal(pickCaptions(["v.de-orig.vtt", "v.en-US.vtt"]), "v.en-US.vtt");
  assert.equal(pickCaptions(["v.de-orig.vtt", "v.fr.vtt"]), "v.de-orig.vtt");
  assert.equal(pickCaptions(["v.info.json"]), null);
});

test("an image's type is read from its first bytes", () => {
  assert.equal(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImage(Buffer.from("GIF89a....")), "image/gif");
  assert.equal(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "image/webp");
  assert.equal(sniffImage(Buffer.from("<svg xmlns=")), null);
});

test("a GitHub issue or pull request reads as its text, then its comments and reviews in time order", () => {
  const out = threadText(
    {
      title: "Crash on start",
      body: "It crashes.",
      state: "OPEN",
      createdAt: "2026-01-02T00:00:00Z",
      author: { login: "ana" },
      labels: [{ name: "bug" }],
      comments: [{ author: { login: "bo" }, body: "Second", createdAt: "2026-01-04T00:00:00Z" }],
      reviews: [{ author: { login: "cy" }, body: "First", state: "APPROVED", submittedAt: "2026-01-03T00:00:00Z" }, { author: { login: "dee" }, body: "", state: "COMMENTED", submittedAt: "2026-01-05T00:00:00Z" }],
      files: [{ path: "a.ts", additions: 2, deletions: 1 }],
      additions: 2,
      deletions: 1,
      headRefName: "fix",
      baseRefName: "main",
    },
    "github-pr",
  );
  assert.match(out, /^# Crash on start\n\nPull request by ana · State: OPEN · Opened: 2026-01-02 · Labels: bug\nfix → main · \+2 −1 · 1 files\n\nIt crashes\./);
  assert.ok(out.indexOf("cy reviewed (approved)") < out.indexOf("bo commented"));
  assert.ok(!out.includes("dee"), "an empty review says nothing");
  assert.match(out, /## Files changed\n\na\.ts \(\+2 −1\)/);
});

test("the local service's own can't-run refusal is told apart from a page's error", () => {
  assert.equal(unavailableWhy("the local search service can't start: no container engine Sova can use: docker can't be used (permission denied). podman can't be used."), "no container engine Sova can use");
  assert.equal(unavailableWhy("the local search service is still building its image"), "is still building its image");
  assert.equal(unavailableWhy("HTTP 403"), null);
  assert.equal(unavailableWhy("not a text page: application/pdf"), null);
});

test("a page with scripts has no readable text of its own when next to nothing or only an 'enable JavaScript' line is left", () => {
  for (const t of ["", "  \n ", "Reddit", "Loading…", "You need to enable JavaScript to run this app.", "This site requires JavaScript. Please turn it on and reload.", "JavaScript is disabled in your browser, so this page can't be shown."]) assert.equal(scriptOnly(t), true, t);
  for (const t of ["We moved: see https://example.org for the new docs.", "Status: all systems operational. Last checked 2 minutes ago.", `${"A long article sentence. ".repeat(10)}Enable JavaScript for comments.`]) assert.equal(scriptOnly(t), false, t);
});

test("the local service's refusal of a non-text page routes it to the PDF or image reader", () => {
  assert.equal(routedType("not a text page: application/pdf"), "pdf");
  assert.equal(routedType("not a text page: image/png"), "image");
  assert.equal(routedType("HTTP 403"), null);
});

const ctxOf = (over: Partial<ReadCtx> = {}): ReadCtx => ({ signal: new AbortController().signal, step: () => {}, local: null, which: async () => null, ...over });

test("a page goes through the local service when it is on, and keeps its final address and title", async () => {
  const asked: string[] = [];
  const local = {
    on: () => true, usable: () => true,
    search: async () => [],
    fetchPage: async (url: string) => (asked.push(url), { markdown: "# Hi\n\ntext", title: "Hi", url: "https://example.com/final", truncated: true as const }),
  };
  const out = await readLink(new URL("https://example.com/start"), ctxOf({ local }));
  assert.deepEqual(asked, ["https://example.com/start"]);
  assert.ok("doc" in out);
  if ("doc" in out) {
    assert.equal(out.doc.finalUrl, "https://example.com/final");
    assert.equal(out.doc.via, "local search service");
    assert.match(out.doc.notes.join(" "), /cut at 1,000,000 characters/);
  }
});

test("a missing helper program fails in one sentence naming it, before anything is fetched", async () => {
  const fetched: string[] = [];
  const local = { on: () => true, usable: () => true, search: async () => [], fetchPage: async (u: string) => (fetched.push(u), { markdown: "", url: u }) };
  const cases: [string, RegExp][] = [
    ["https://example.com/a.pdf", /Reading PDFs needs pdftotext, which isn't installed on this computer\.$/],
    ["https://youtu.be/jNQXAC9IVRw", /Reading YouTube videos needs yt-dlp, which isn't installed on this computer\.$/],
    ["https://github.com/o/r/issues/3", /Reading GitHub issues needs gh, which isn't installed on this computer\.$/],
    ["https://github.com/o/r/pull/3", /Reading GitHub pull requests needs gh, which isn't installed on this computer\.$/],
  ];
  for (const [url, why] of cases) await assert.rejects(readLink(new URL(url), ctxOf({ local })), why, url);
  assert.deepEqual(fetched, []);
});
