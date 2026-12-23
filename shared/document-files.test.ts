// Run: pnpm test shared/document-files.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { documentKind, documentPath, documentQualifies, documentsNamedIn, fileToolUse } from "./document-files";

test("documentKind: text documents, other documents, and nothing else", () => {
  for (const e of ["md", "mdx", "markdown", "txt", "text", "rst", "adoc", "asciidoc", "org", "csv", "tsv", "MD"]) assert.equal(documentKind(`/a/b.${e}`), "text", e);
  for (const e of ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "epub", "PDF", "html", "htm", "mp3", "wav", "m4a", "mp4", "mov", "webm"]) assert.equal(documentKind(`/a/b.${e}`), "other", e);
  for (const p of ["a.ts", "a.json", "a.png", "a.svg", "a.key", "a.md.bak", "md", ".md", "/notes.md/x", "/a.md/", ""]) assert.equal(documentKind(p), null, p);
});

test("documentQualifies: a mere read makes a PDF, office file, table or recording the chat's, never prose or a web page", () => {
  for (const e of ["pdf", "docx", "xlsx", "pptx", "ods", "csv", "tsv", "mp3", "mp4"]) for (const use of ["read", "written", "named"] as const) assert.equal(documentQualifies(`a.${e}`, use), true, `${e} ${use}`);
  for (const e of ["md", "txt", "rst", "org", "html", "HTM"]) assert.deepEqual((["read", "written", "named"] as const).map((use) => documentQualifies(`a.${e}`, use)), [false, true, true], e);
  for (const e of ["ts", "json", "png", "key"]) assert.equal(documentQualifies(`a.${e}`, "written"), false, e);
});

test("fileToolUse: a chat's own file tools under every name, never another server's", () => {
  assert.deepEqual(["read", "Read", "mcp__sova__read"].map(fileToolUse), ["read", "read", "read"]);
  assert.deepEqual(["write", "Write", "edit", "Edit", "MultiEdit", "mcp__sova__edit"].map(fileToolUse), Array(6).fill("written"));
  for (const t of ["mcp__other__read", "bash", "grep", "read_link", undefined]) assert.equal(fileToolUse(t), null, t);
});

test("documentPath: absolute or ~/, with nothing left to work out", () => {
  const at = (raw: string) => documentPath(raw, "/w/proj");
  assert.equal(at("docs/a.md"), "/w/proj/docs/a.md");
  assert.equal(at("./docs//x/../a.md"), "/w/proj/docs/a.md");
  assert.equal(at("../other/a.md"), "/w/other/a.md");
  assert.equal(at("@docs/a.md"), "/w/proj/docs/a.md");
  assert.equal(at("/x/./a.md"), "/x/a.md");
  assert.equal(at("~/n/../a.md"), "~/a.md");
  for (const bad of ["", " ", "/", "~", "~bob/a.md", "~/../a.md", "a\0.md"]) assert.equal(at(bad), null, JSON.stringify(bad));
  assert.equal(documentPath("docs/a.md", ""), null, "a relative path with no folder is nowhere");
});

test("documentsNamedIn: what the user pointed at, each once, as written", () => {
  const cases: [string, string[]][] = [
    ["read notes.md, then docs/a.md.", ["notes.md", "docs/a.md"]],
    ["see `docs/a.md` (and ./b.txt) or @docs/a.md:12", ["docs/a.md", "./b.txt"]],
    ['"my notes/plan 2.md" please', ["my notes/plan 2.md"]],
    ["/a/My\\ Report.pdf", ["/a/My Report.pdf"]],
    ["~/x.md\n[the plan](docs/plan.md#L3)", ["~/x.md", "docs/plan.md"]],
    ["`cat notes.md`", ["notes.md"]],
    ["`/a b/c.md`", ["/a b/c.md"]],
    ["`/usr/bin/foo --in /a/b.pdf`", ["/a/b.pdf"]],
    ["/review docs/plan.md", ["docs/plan.md"]],
    ["path:/a/b.md", ["/a/b.md"]],
    // Doubtful words name nothing.
    ["see /home/me/My docs/Report.pdf", []],
    ["docs/{a,b}/c.md /a/*/c.md <name>/x.md ${D}/y.md $HOME/x.md docs/*.md", []],
    ["https://x.dev/a.md example.org www.x.org github.com/a/README.md me@x.md", []],
    ["```\n/a/log.txt\n```\nafter.md", ["after.md"]],
    ['<skill name="s" location="/s/SKILL.md">\nRead refs/guide.md\n</skill>\n\nuse mine.md', ["mine.md"]],
    ["no files here... e.g. fix it", []],
  ];
  for (const [text, want] of cases) assert.deepEqual(documentsNamedIn(text), want, text);
});
