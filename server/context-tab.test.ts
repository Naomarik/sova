// Run: pnpm test -- server/context-tab.test.ts. The Context tab's read (server/context-tab.ts) over stand-ins:
// the parts by group, a chat this server doesn't hold, the conversation estimate after a compaction, the
// nested files, the remote and unavailable answers; and pi's prompt split back into its sections.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../shared/harness";
import type { SessionSetup } from "../shared/protocol";
import { conversationTalk, conversationTokens, folderReads, getContextView, labelOf, skillFolderOf, skillReadState, skillsRead, type ContextViewDeps } from "./context-tab";
import { collectFileReads, skillLinesOf } from "./skills";
import { skillsBlock } from "./subfolder-skills";
import { splitSystemPrompt } from "./harness/pi/session";
import { scratchRoot } from "./test-scratch";

const setup: SessionSetup = {
  state: "ok",
  where: { kind: "local" },
  cwd: "/w",
  context: [
    { path: "/home/u/.pi/agent/AGENTS.md", bytes: 40, lines: 2, tokens: 10 },
    { path: "/w/AGENTS.md", bytes: 400, lines: 9, tokens: 100 },
    { path: "/w/OFF.md", bytes: 4, lines: 1, tokens: 1, off: true },
  ],
  skills: [
    { name: "pdf", path: "/s/pdf/SKILL.md", description: "Read PDFs.", bytes: 4000, lines: 80, tokens: 1000 },
    { name: "gone", path: "/s/gone/SKILL.md", bytes: 4, lines: 1, tokens: 1, off: true },
  ],
  fromRuntime: true,
  checkedAt: 1,
};
const params = { type: "object", properties: { path: { type: "string" } } };
const branch = (...e: Partial<HEntry>[]): HEntry[] => e.map((x, i) => ({ id: `e${i}`, parentId: null, ...x }) as HEntry);
const deps = (o: Partial<ContextViewDeps> = {}): ContextViewDeps => ({
  setup: async () => setup,
  held: async () => ({
    sections: { preamble: "You are pi.", tools: "- read", rules: "- Be concise", docs: "Pi docs here", project_context: "files…", skills: "skills…", mode: "# Mode: delegate", cwd: "/w", model_instructions: "Answer in Dutch." },
    tools: [{ name: "read", description: "Read a file.", parameters: params, source: "builtin" }],
    loader: null,
  }),
  branch: async () => branch({ kind: "user", blocks: [{ type: "text", text: "x".repeat(400) }] }, { kind: "assistant", blocks: [{ type: "text", text: "y".repeat(40) }], provider: "p", model: "m", contextTokens: 5000 }),
  context: async (c) => (c ? { tokens: c.tokens, window: 200_000 } : null),
  nested: () => ({ files: [{ path: "api/AGENTS.md", dir: "api", abs: "/w/api/AGENTS.md", chars: 80, loaded: true }, { path: "web/AGENTS.md", dir: "web", abs: "/w/web/AGENTS.md", chars: 41, loaded: false }], incomplete: false }),
  now: () => 7,
  // A chat that looks below its folder (server/skill-descent.ts); the test of the rule itself passes its own.
  descends: () => true,
  ...o,
});

test("a held chat: files and skills with switched-off rows left out, the mode, the other sections as rules, the tools as JSON", async () => {
  const v = await getContextView("/s.jsonl", deps());
  assert.equal(v.state, "ok");
  if (v.state !== "ok") return;
  assert.equal(v.prompt, true);
  assert.deepEqual(v.instructions.map((p) => [p.label, p.tokens, p.path]), [
    ["/home/u/.pi/agent/AGENTS.md", 10, "/home/u/.pi/agent/AGENTS.md"],
    ["AGENTS.md", 100, "/w/AGENTS.md"],
  ]);
  assert.deepEqual(v.skills.map((p) => [p.label, p.detail, p.path]), [["pdf", "Read PDFs.", "/s/pdf/SKILL.md"]]);
  // A skill is offered, not loaded: it costs its listing, far less than its file.
  assert.ok(v.skills[0]!.tokens > 0 && v.skills[0]!.tokens < 100);
  assert.deepEqual(v.mode, { id: "section:mode", label: "Mode", text: "# Mode: delegate", tokens: 4 });
  assert.deepEqual(v.rules.map((p) => p.label), ["Preamble", "Tool list", "Rules", "Pi docs", "Working folder", "Model instructions"]);
  assert.equal(v.tools.length, 1);
  assert.deepEqual(JSON.parse(v.tools[0]!.text!), { name: "read", description: "Read a file.", parameters: params });
  assert.equal(v.tools[0]!.tokens, Math.ceil(("Read a file." + JSON.stringify(params)).length / 4));
  assert.equal(v.total, 5000);
  assert.equal(v.window, 200_000);
  assert.deepEqual(v.nested, [
    { path: "api/AGENTS.md", abs: "/w/api/AGENTS.md", folder: "api", tokens: 20, loaded: true },
    { path: "web/AGENTS.md", abs: "/w/web/AGENTS.md", folder: "web", tokens: 11, loaded: false },
  ]);
  assert.equal(v.nestedIncomplete, undefined);
  // 440 characters of messages, less the loaded nested file's 20 tokens (it rides a tool result).
  assert.equal(v.conversation, 110 - 20);
});

test("a chat this server doesn't hold: files, skills and nested files only, prompt false; nothing sent yet is a null total", async () => {
  const v = await getContextView("/s.jsonl", deps({ held: async () => null, branch: async () => [], nested: () => ({ files: [], incomplete: true }) }));
  assert.ok(v.state === "ok");
  if (v.state !== "ok") return;
  assert.equal(v.prompt, false);
  assert.equal(v.mode, null);
  assert.deepEqual([v.rules, v.tools], [[], []]);
  assert.equal(v.instructions.length, 2);
  assert.deepEqual([v.total, v.window, v.conversation, v.nestedIncomplete], [null, null, 0, true]);
});

test("remote and unreadable sessions answer as the setup read does", async () => {
  assert.deepEqual(await getContextView("/s.jsonl", deps({ setup: async () => ({ state: "remote", where: { kind: "remote", target: "box" }, cwd: "/p", checkedAt: 1 }) })), { state: "remote", cwd: "/p", checkedAt: 7 });
  assert.deepEqual(await getContextView("/s.jsonl", deps({ setup: async () => ({ state: "unavailable", where: { kind: "local" }, cwd: "/gone", reason: "Gone.", checkedAt: 1 }) })), {
    state: "unavailable",
    cwd: "/gone",
    reason: "Gone.",
    checkedAt: 7,
  });
});

test("the conversation counts what follows the latest compaction, plus the part it kept", () => {
  const t = (n: number) => ({ kind: "user", blocks: [{ type: "text", text: "x".repeat(n) }] }) as Partial<HEntry>;
  assert.equal(conversationTokens(branch(t(400), { kind: "compaction", summary: "s".repeat(40) }, t(80))), 30);
  const kept = branch(t(400), t(800), { kind: "compaction", summary: "s".repeat(40), firstKeptEntryId: "e1" } as Partial<HEntry>, t(80));
  assert.equal(conversationTokens(kept), 230);
  // Images cost pi's flat estimate; a tool call its name and arguments.
  assert.equal(conversationTokens(branch({ kind: "assistant", blocks: [{ type: "image", data: "", mimeType: "image/png" }, { type: "toolCall", id: "c", name: "read", arguments: { p: 1 } }] })), Math.ceil((4800 + 4 + 7) / 4));
});

test("pi's rendered prompt splits back into its sections; a section quoting another tag isn't cut; a forced prompt is all preamble", () => {
  const text = ["You are pi.", "<tools>\n- read\n</tools>", "<project_context>\nA file that says\n</tools>\nand <rules>\n</project_context>", "<mode>\n# Mode\n</mode>", "<cwd>\n/w\n</cwd>"].join("\n\n");
  assert.deepEqual(splitSystemPrompt(text), { preamble: "You are pi.", tools: "- read", project_context: "A file that says\n</tools>\nand <rules>", mode: "# Mode", cwd: "/w" });
  assert.deepEqual(splitSystemPrompt("Just a forced prompt."), { preamble: "Just a forced prompt." });
});

test("subfolder files only where the chat's hook would load them: none with no context files, a confined chat's allowed ones", async () => {
  const cwd = scratchRoot("sova-context-tab-");
  after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const dir of ["sub", "private"]) {
    mkdirSync(join(cwd, dir));
    writeFileSync(join(cwd, dir, "AGENTS.md"), "# Rules here\n");
  }
  const held = (loader: unknown) => async () => ({ sections: {}, tools: [], loader: loader as never });
  const nestedOf = async (o: Partial<ContextViewDeps>) => {
    const v = await getContextView("/s.jsonl", deps({ setup: async () => ({ ...setup, cwd }), branch: async () => [], nested: undefined, ...o }));
    assert.ok(v.state === "ok");
    return v.state === "ok" ? v.nested.map((f) => f.path) : [];
  };
  // An ordinary chat: every file below its folder.
  assert.deepEqual(await nestedOf({ held: held(null) }), ["private/AGENTS.md", "sub/AGENTS.md"]);
  // A gathering-chat-like loadout (noContextFiles): its hook loads nothing, so nothing is listed.
  assert.deepEqual(await nestedOf({ held: held({ noContextFiles: true, append: "none" }) }), []);
  // A confined chat (the project overseer's): a file its allow refuses is left out.
  assert.deepEqual(await nestedOf({ held: held({ append: "none", contextFilesWithin: { root: cwd, out: [join(cwd, "private")] } }) }), ["sub/AGENTS.md"]);
  // A chat that doesn't look below its folder: nothing below it is listed. By the rule itself (no stand-in): a plain
  // folder in no project lists none, and lists them once it is a repository's top.
  mkdirSync(join(cwd, "sub", ".agents", "skills", "foo"), { recursive: true });
  writeFileSync(join(cwd, "sub", ".agents", "skills", "foo", "SKILL.md"), "---\nname: foo\ndescription: Foo things.\n---\nDo foo.\n");
  const reader = async () => ({ sections: {}, tools: [{ name: "read", description: "", parameters: {} }], loader: null }) as never;
  const plain = await getContextView("/s.jsonl", deps({ setup: async () => ({ ...setup, cwd }), branch: async () => [], held: reader, nested: undefined, nestedSkills: undefined, descends: undefined }));
  assert.ok(plain.state === "ok");
  assert.deepEqual([plain.state === "ok" && plain.nested, plain.state === "ok" && plain.nestedSkills], [[], undefined]);
  mkdirSync(join(cwd, ".git"));
  const repo = await getContextView("/s.jsonl", deps({ setup: async () => ({ ...setup, cwd }), branch: async () => [], held: reader, nested: undefined, nestedSkills: undefined, descends: undefined }));
  assert.ok(repo.state === "ok");
  assert.deepEqual([repo.state === "ok" && repo.nested.map((f) => f.path), repo.state === "ok" && repo.nestedSkills?.map((k) => k.label)], [["private/AGENTS.md", "sub/AGENTS.md"], ["foo"]]);
});

test("the conversation by kind: your messages, replies, tool results less the loaded subfolder files, the rest; the tallies add up", () => {
  const b = branch(
    { kind: "user", blocks: [{ type: "text", text: "u".repeat(40) }] },
    { kind: "assistant", blocks: [{ type: "text", text: "a".repeat(80) }, { type: "toolCall", id: "c", name: "read", arguments: {} }] },
    { kind: "tool-result", blocks: [{ type: "text", text: "r".repeat(400) }] },
    { kind: "shell", command: "ls", output: "x".repeat(6) },
    { kind: "note", content: "n".repeat(20), display: true, inMessage: true },
    { kind: "note", content: "hidden", display: false, inMessage: false },
    { kind: "setting", what: "model", provider: "p", modelId: "m" } as Partial<HEntry>,
  );
  const t = conversationTalk(b, 30);
  assert.deepEqual(t.user, { count: 2, tokens: 12 }); // 40 + 8 characters: the message and the shell command
  assert.deepEqual(t.replies, { count: 1, tokens: Math.ceil((80 + 4 + 2) / 4) });
  assert.deepEqual(t.toolResults, { count: 1, tokens: 100 - 30 });
  assert.deepEqual(t.other, { count: 1, tokens: 5 }); // the note sent to the model; the hidden one costs nothing
  assert.equal(t.summary, undefined);
  const sum = t.user.tokens + t.replies.tokens + t.toolResults.tokens + t.other.tokens;
  assert.ok(Math.abs(sum - (conversationTokens(b) - 30)) <= 4, `${sum} against ${conversationTokens(b) - 30}`);
});

test("after a compaction: only what follows it (and the part it kept) is tallied, and its summary is kept to read", () => {
  const t = (n: number) => ({ kind: "user", blocks: [{ type: "text", text: "x".repeat(n) }] }) as Partial<HEntry>;
  const b = branch(t(400), t(800), { kind: "compaction", summary: "s".repeat(40), firstKeptEntryId: "e1", at: "2026-11-05T14:06:00.000Z" } as Partial<HEntry>, t(80));
  const talk = conversationTalk(b);
  assert.deepEqual(talk.user, { count: 2, tokens: 220 });
  assert.deepEqual(talk.summary, { text: "s".repeat(40), tokens: 10, at: "2026-11-05T14:06:00.000Z" });
  assert.equal(talk.user.tokens + talk.summary!.tokens, conversationTokens(b));
  assert.deepEqual(conversationTalk([]), { user: { count: 0, tokens: 0 }, replies: { count: 0, tokens: 0 }, toolResults: { count: 0, tokens: 0 }, other: { count: 0, tokens: 0 } });
});

test("a skill is read when what the model still sees loads it: a read of its SKILL.md, an invocation, or a shell read; one before a compaction isn't", () => {
  const call = (name: string, args: unknown) => ({ kind: "assistant", blocks: [{ type: "toolCall", id: "c", name, arguments: args }] }) as Partial<HEntry>;
  const read = skillsRead(
    branch(
      call("read", { path: "/s/old/SKILL.md" }),
      { kind: "compaction", summary: "s" } as Partial<HEntry>,
      call("read", { path: "skills/pdf/SKILL.md" }),
      { kind: "user", blocks: [{ type: "text", text: '<skill name="vis" location="/s/vis/SKILL.md">\nbody\n</skill>' }] },
      call("bash", { command: "cat /s/sh/SKILL.md" }),
      call("read", { path: "/w/README.md" }),
    ),
    "/w",
  );
  assert.deepEqual([...read.names.keys()].sort(), ["pdf", "sh", "vis"]);
  assert.ok(read.paths.has("/w/skills/pdf/SKILL.md"), "a relative path resolves against the chat's folder");
});

test("a skill reads as Read only when its whole SKILL.md loaded, as it is now; else the count of its lines that did", () => {
  const call = (name: string, args: unknown) => ({ kind: "assistant", blocks: [{ type: "toolCall", id: "c", name, arguments: args }] }) as Partial<HEntry>;
  const text = Array.from({ length: 510 }, (_, i) => `l${i}`).join("\n");
  const state = (...calls: Partial<HEntry>[]) => skillReadState(skillsRead(branch(...calls), "/w").names.get("pdf") ?? [], text, 510);
  const P = "/s/pdf/SKILL.md";
  assert.deepEqual(state(), { read: false });
  assert.deepEqual(state(call("bash", { command: `sed -n 1,140p ${P}` })), { read: false, linesRead: 140, lines: 510 });
  assert.deepEqual(state(call("read", { path: P, limit: 20 })), { read: false, linesRead: 20, lines: 510 });
  assert.deepEqual(state(call("bash", { command: `sed -n 1,600p ${P}` })), { read: true });
  assert.deepEqual(state(call("read", { path: P })), { read: true });
  // Paged reads add up, each line once.
  assert.deepEqual(state(call("read", { path: P, limit: 300 }), call("read", { path: P, offset: 200 })), { read: true });
  assert.deepEqual(state(call("read", { path: P, limit: 300 }), call("bash", { command: `sed -n 200,400p ${P}` })), { read: false, linesRead: 400, lines: 510 });
  // A form not recognised counts nothing; an invocation is the whole skill.
  assert.deepEqual(state(call("bash", { command: `grep -n tab ${P}` })), { read: false });
  assert.deepEqual(state({ kind: "user", blocks: [{ type: "text", text: `<skill name="pdf" location="${P}">\nbody\n</skill>` }] }), { read: true });
  // Counted against the file now: a file that grew past what was read is no longer Read.
  const grown = skillReadState(skillsRead(branch(call("read", { path: P })), "/w").names.get("pdf")!, `${text}\n`.repeat(5), 2550);
  assert.deepEqual(grown, { read: false, linesRead: 2000, lines: 2550 });
});

test("the view carries each skill's read state and the conversation's tallies", async () => {
  const readOf = (args: object) => async () => branch({ kind: "assistant", blocks: [{ type: "toolCall", id: "c", name: "read", arguments: { path: "/s/pdf/SKILL.md", ...args } }] });
  const readText = async () => "a\n".repeat(80);
  const v = await getContextView("/s.jsonl", deps({ branch: readOf({}), readText }));
  assert.ok(v.state === "ok");
  if (v.state !== "ok") return;
  assert.deepEqual(v.skills.map((p) => [p.label, p.read]), [["pdf", true]]);
  assert.equal(v.talk?.replies.count, 1);
  const part = await getContextView("/s.jsonl", deps({ branch: readOf({ limit: 30 }), readText }));
  assert.ok(part.state === "ok");
  assert.deepEqual(part.state === "ok" && part.skills.map((p) => [p.read, p.linesRead, p.lines]), [[false, 30, 80]]);
  const none = await getContextView("/s.jsonl", deps());
  assert.ok(none.state === "ok" && none.skills[0]!.read === false);
});

test("an instruction file's name: relative in the chat's folder, ~ under home, whole elsewhere", () => {
  assert.equal(labelOf("/h/u/p", "/h/u/p/AGENTS.md", "/h/u"), "AGENTS.md");
  assert.equal(labelOf("/h/u/p", "/h/u/AGENTS.md", "/h/u"), "~/AGENTS.md");
  assert.equal(labelOf("/h/u/p", "/h/ux/AGENTS.md", "/h/u"), "/h/ux/AGENTS.md");
});

test("subfolder skills: a chat that loads none lists none; a worker's tools decide; a name two rows share reads by path alone", async () => {
  const branchOf = (location: string): HEntry[] => branch({ kind: "assistant", blocks: [{ type: "toolCall", id: "c1", name: "read", arguments: { path: location } }] } as Partial<HEntry>);
  const walk = { skills: [{ name: "pdf", description: "Nested.", filePath: "/w/svc/.claude/skills/pdf/SKILL.md", manualOnly: false, dir: "svc" }], incomplete: false };
  const heldWith = (tools: string[], loader: unknown = null) => async () => ({ sections: {}, tools: tools.map((name) => ({ name, description: "", parameters: {} })), loader }) as never;
  const go = (held: unknown, location = "/s/pdf/SKILL.md") => getContextView("/s.jsonl", deps({ held: held as never, branch: async () => branchOf(location), nestedSkills: () => walk }));
  const none = await go(heldWith(["read"], { noSkills: true }));
  assert.ok(none.state === "ok" && none.nestedSkills === undefined);
  const noRead = await go(heldWith(["write"]));
  assert.ok(noRead.state === "ok" && noRead.nestedSkills === undefined, "it can't read a skill's file");
  const bare = await go(heldWith(["bash"]));
  assert.ok(bare.state === "ok" && bare.nestedSkills === undefined, "it can't touch a file");
  const v = await go(heldWith(["read"]));
  assert.ok(v.state === "ok");
  assert.deepEqual(v.nestedSkills?.map((p) => [p.label, p.folder, p.offered, p.read]), [["pdf", "svc", false, false]]);
  assert.equal(v.skills.find((p) => p.label === "pdf")?.read, true, "the starting one was read, by its path; the other of its name wasn't");
  const nested = await go(heldWith(["read"]), "/w/svc/.claude/skills/pdf/SKILL.md");
  assert.ok(nested.state === "ok");
  assert.equal(nested.nestedSkills?.[0]?.read, true);
  assert.equal(nested.skills.find((p) => p.label === "pdf")?.read, false);
});

test("subfolder skills: an offered one counts its listing and leaves the conversation; a walk's cut says so", async () => {
  const block = skillsBlock("svc", [{ name: "nest", description: "Nested.", filePath: "/w/svc/.claude/skills/nest/SKILL.md" }]);
  const offered: HEntry[] = [{ kind: "tool-result", id: "t1", parentId: null, tool: "read", blocks: [{ type: "text", text: "out" }, { type: "text", text: block }] } as unknown as HEntry];
  const v = await getContextView("/s.jsonl", deps({ branch: async () => offered, nested: () => ({ files: [], incomplete: false }), nestedSkills: () => ({ skills: [], incomplete: true }) }));
  assert.ok(v.state === "ok");
  const row = v.nestedSkills?.[0];
  assert.deepEqual([row?.label, row?.offered, row?.read, row?.folder], ["nest", true, false, "svc"], "a block on the branch is a row, whatever the walk found");
  assert.ok((row?.tokens ?? 0) > 0);
  assert.equal(v.nestedIncomplete, true);
  const wrapper = conversationTokens(offered) - (row?.tokens ?? 0);
  assert.equal(v.conversation, wrapper, "the conversation is counted less the listing, so nothing counts twice");
  assert.equal(v.talk?.toolResults.tokens, wrapper);
});

test("what a skill loaded: its SKILL.md and any file under its folder, each by the lines reached, since the latest compaction", async () => {
  const call = (name: string, args: unknown) => ({ kind: "assistant", blocks: [{ type: "toolCall", id: "c", name, arguments: args }] }) as Partial<HEntry>;
  const files: Record<string, string> = {
    "/s/pdf/SKILL.md": "a\n".repeat(80),
    "/s/pdf/references/api.md": "r".repeat(400),
    "/s/pdf/forms.md": "f\n".repeat(50),
    "/s/pdf/old.md": "o".repeat(4000),
    "/w/README.md": "w".repeat(4000),
  };
  const readText = async (p: string) => files[p] ?? Promise.reject(new Error("gone"));
  const b = branch(
    call("read", { path: "/s/pdf/old.md" }),
    { kind: "compaction", summary: "s" } as Partial<HEntry>,
    call("read", { path: "/s/pdf/SKILL.md", limit: 30 }),
    call("read", { path: "/s/pdf/references/api.md" }),
    call("bash", { command: "sed -n 1,10p /s/pdf/forms.md" }),
    call("bash", { command: "python3 /s/pdf/scripts/fill.py" }),
    call("read", { path: "/w/README.md" }),
  );
  const v = await getContextView("/s.jsonl", deps({ branch: async () => b, readText }));
  assert.ok(v.state === "ok");
  if (v.state !== "ok") return;
  const pdf = v.skills[0]!;
  assert.deepEqual(pdf.loadedFiles, [
    { path: "/s/pdf/SKILL.md", label: "SKILL.md", tokens: 15, linesRead: 30, lines: 80 },
    { path: "/s/pdf/references/api.md", label: "references/api.md", tokens: 100 },
    { path: "/s/pdf/forms.md", label: "forms.md", tokens: 5, linesRead: 10, lines: 50 },
  ]);
  assert.equal(pdf.loadedTokens, 120);
  // The row keeps its listing size and its SKILL.md read state; the file's whole size rides beside them.
  assert.deepEqual([pdf.read, pdf.linesRead, pdf.lines, pdf.fileTokens], [false, 30, 80, 1000]);
  assert.ok(pdf.tokens < 100);
  // Never added to a total: the conversation is what it was without the figure.
  assert.equal(v.conversation, conversationTokens(b) - 20, "less the stand-in's loaded nested file, as ever");
  // An invocation loads the whole SKILL.md.
  const invoked = await getContextView("/s.jsonl", deps({ branch: async () => branch({ kind: "user", blocks: [{ type: "text", text: '<skill name="pdf" location="/s/pdf/SKILL.md">\nbody\n</skill>' }] }), readText }));
  assert.ok(invoked.state === "ok");
  assert.deepEqual(invoked.state === "ok" && invoked.skills[0]!.loadedFiles, [{ path: "/s/pdf/SKILL.md", label: "SKILL.md", tokens: 40 }]);
  // Nothing loaded: no figure at all.
  const none = await getContextView("/s.jsonl", deps({ readText }));
  assert.ok(none.state === "ok" && none.skills[0]!.loadedTokens === undefined && none.skills[0]!.loadedFiles === undefined);
});

test("a skill's folder: its SKILL.md's, never a skills folder of lone files nor one holding the chat; a file is the deepest folder's", () => {
  assert.equal(skillFolderOf("/s/pdf/SKILL.md", "/w"), "/s/pdf");
  assert.equal(skillFolderOf("skills/pdf/SKILL.md", "/w"), "/w/skills/pdf");
  assert.equal(skillFolderOf("/s/notes.md", "/w"), null, "a lone .md skill: its folder holds other skills");
  assert.equal(skillFolderOf("/repo/SKILL.md", "/repo/src"), null, "the chat works inside it: its reads are its work");
  assert.equal(skillFolderOf("/repo/SKILL.md", "/repo"), null);
  const call = (path: string) => ({ kind: "assistant", blocks: [{ type: "toolCall", id: "c", name: "read", arguments: { path } }] }) as Partial<HEntry>;
  const reads = collectFileReads(skillLinesOf(branch(call("/s/pdf/a.md"), call("/s/pdf/inner/b.md"), call("/s/pdf/inner/SKILL.md"), call("/s/pdfx/c.md"), call("/s/pdf/a.md")), "/w"));
  const got = folderReads(reads, ["/s/pdf", "/s/pdf/inner"], "/w");
  assert.deepEqual([...got.keys()].sort(), ["/s/pdf", "/s/pdf/inner"]);
  assert.deepEqual([...got.get("/s/pdf")!.entries()].map(([p, c]) => [p, c.length]), [["/s/pdf/a.md", 2]], "read twice: one file, both reads");
  assert.deepEqual([...got.get("/s/pdf/inner")!.keys()], ["/s/pdf/inner/b.md"], "its own SKILL.md is the skill's own load, not a folder file");
});
