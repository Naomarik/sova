// What a chat keeps beside a draft: the agreed list, the first wording and the worker reports (core/agreed.mjs,
// core/replies.mjs, and the draft tool's `first-wording` and `reworded`), and that no other verb of the draft tool reads them. Black-box through
// sova-spec-draft.mjs where there is a command. Node stdlib only; each fixture in its own temp dir.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { layoutFromEnv, writeSpec } from "./spec-fixture.mjs";
import { agreedStamp, changedPromises, listedDrafts, needsYou, parseAgreed, readAgreed, rewordedPromises } from "../core/agreed.mjs";
import { uncommittedEntries } from "../core/porcelain.mjs";
import { machineSender, SENT_MARKERS } from "../core/replies.mjs";
import { SENT_MARKERS as LAND_MARKERS, typedGoAhead } from "../../worktrees/landing.ts";

const HERE = dirname(fileURLToPath(import.meta.url)), CLI = resolve(HERE, "../core/sova-spec-draft.mjs"), CORE = resolve(HERE, "../core/sova-spec.mjs");
const roots = [];
process.on("exit", () => { for (const r of roots) { spawnSync("chmod", ["-R", "u+rwx", r]); rmSync(r, { recursive: true, force: true }); } });
const put = (root, rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const env = (root) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|SOVA_|PI_|SPEC_AGREE)/.test(k))), HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "home") });
const git = (root, ...a) => { const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", root, ...a], { encoding: "utf8", env: env(root) }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
const run = (root, ...args) => runWith(root, {}, ...args);
const plain = (root, more, ...args) => spawnSync(process.execPath, [CLI, ...args, "--root", root], { encoding: "utf8", cwd: root, env: { ...env(root), ...more } }).stdout;
function runWith(root, more, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args, "--root", root, "--json"], { encoding: "utf8", cwd: root, env: { ...env(root), ...more } });
  const j = JSON.parse(r.stdout);
  assert.equal(r.status, j.exit);
  return j;
}
const rec = (extra = {}) => ({ kind: "behavior", authority: "accepted", requires: [], code: ["lib/a.txt"], ...extra });
const A = (lede, one, two = "Two stays.") => `# §a/top — Top\n\n${lede}\n${one ? `\n## §a.top/one — One thing\n\n${one}\n` : ""}\n## §a.top/two — Two\n\n${two}\n`;
const DIR = ".sova/spec/drafts/feat";
/** A project with §a/top, §a.top/one, §a.top/two and §b/other, and a draft `feat` of it. */
function project({ layout = layoutFromEnv(), inGit = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sova-agreed-list-"));
  roots.push(root);
  writeSpec(root, { layout, records: { "§a/top": rec(), "§a.top/one": rec(), "§a.top/two": rec(), "§b/other": rec() }, claims: { "a/top.md": A("Lede.", "One does X."), "b/other.md": "# §b/other — Other\n\nOther.\n" } });
  put(root, "lib/a.txt", "a\n");
  put(root, ".gitignore", "/home/\n");
  if (inGit) { git(root, "init", "-q", "-b", "trunk"); git(root, "add", "-A"); git(root, "commit", "-qm", "base"); }
  assert.equal(run(root, "new", "feat", "--write").exit, 0);
  return root;
}
const say = (root, text) => put(root, `${DIR}/spec/claims/a/top.md`, text);
const byId = (out) => Object.fromEntries(out.promises.map((p) => [p.id, p]));

test("the list's lines: ids cited outside the user's quotes, wrapped text kept as written, and only a whole struck line is replaced", () => {
  const text = `Replies are message ids in chat 01a2-b3.

- A1. You said (ab0114b6): "not (deadbeef)"; (fd062903, \`3981f47b\`): "y"
- A2. You accepted (ab0114b6, "yes, b", replying to
  question 2): b

  and its reason
- A3. You accepted (ab0114b6, "ok", replying to the plan): keep this; ~~a switch;~~ (replaced 2026-12-23 by A5)
- ~~A4. You said (0d343c69): "old"~~ (replaced 2026-12-23 by A5)

Added 2026-12-23, after the user's reply 862f6497:

1. **A5.** You said: "nothing cited"
Left to us: the names (fd062903).
- not a line
`;
  const { chat, lines, sections } = parseAgreed(text);
  assert.equal(chat, "01a2-b3");
  assert.deepEqual(sections.map((s) => [s.chat, s.lines.map((l) => l.id)]), [["01a2-b3", ["A1", "A2", "A3", "A4", "A5"]]], "a single header is one section");
  assert.ok(lines.every((l) => l.chat === "01a2-b3"), "every line carries its chat");
  assert.deepEqual(lines.map((l) => [l.id, l.kind, l.replaced, l.sources.join()]), [
    ["A1", "said", false, "ab0114b6,fd062903,3981f47b"], ["A2", "accepted", false, "ab0114b6"], ["A3", "accepted", false, "ab0114b6"], ["A4", "said", true, "0d343c69"], ["A5", "said", false, ""]]);
  for (const l of lines) assert.ok(text.includes(l.text), `${l.id} is word for word`);
  assert.ok(lines[1].text.endsWith("  and its reason"));
  for (const rubbish of ["", "\0\u{1F600}", "- A\n- A1x. no", undefined, null, 7]) {
    const { chat, lines, sections } = parseAgreed(rubbish);
    assert.deepEqual({ chat, lines, sections }, { chat: null, lines: [], sections: [] });
  }
});

const CHAT1 = "01a2b3c4-aaaa-7bbb-8ccc-0123456789ab", CHAT2 = "0f0f0f0f-aaaa-7bbb-8ccc-bbbbbbbbbbbb";
const headed = (chat, ...rows) => [`Replies are message ids in chat ${chat}.`, "", ...rows, ""].join("\n");

test("words in a quote that read like the list's header are the user's: the line keeps its number and the lines below their chat", () => {
  for (const words of ["hide message IDs in chat titles", "Replies are message ids in chat titles.", `see "Replies are message ids in chat ${CHAT2}." there`, `the message ids in chat ${CHAT2} are mine`]) {
    const p = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): "${words}".`, `- A2. You said (90ab12cd): "next".`));
    assert.deepEqual(p.lines.map((l) => [l.id, l.chat, l.sources.join()]), [["A1", CHAT1, "ab12cd34"], ["A2", CHAT1, "90ab12cd"]], words);
    assert.ok(p.lines[0].text.includes(words), words);
    assert.deepEqual(p.sections.map((s) => s.chat), [CHAT1], words);
  }
});

test("a header is a whole line of its own with a real chat id, outside a code block", () => {
  const chats = (text) => parseAgreed(text).sections.map((s) => s.chat);
  for (const line of [`Replies are message ids in chat ${CHAT2}.`, `Replies are message ids in chat ${CHAT2}`, `Replies are message ids in chat \`${CHAT2}\`.  `, `replies are message IDs in chat ${CHAT2}.`]) assert.deepEqual(chats(`${line}\n`), [CHAT2], line);
  for (const line of ["Replies are message ids in chat titles.", "Replies are message ids in chat <session id>.", `Replies are message ids in chat ${CHAT2}. And more.`, `Note: Replies are message ids in chat ${CHAT2}.`, `- Replies are message ids in chat ${CHAT2}.`, `> Replies are message ids in chat ${CHAT2}.`]) {
    const p = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): "x".`, "", line, "", `- A2. You said (90ab12cd): "y".`));
    assert.deepEqual([p.sections.map((s) => s.chat), p.lines.map((l) => l.chat)], [[CHAT1], [CHAT1, CHAT1]], line);
  }
  for (const f of ["```", "~~~~", "```text"]) {
    const p = parseAgreed(headed(CHAT1, f, `Replies are message ids in chat ${CHAT2}.`, f.replace("text", ""), "", `- A1. You said (ab12cd34): "x".`));
    assert.deepEqual([p.sections.length, p.lines[0].chat], [1, CHAT1], f);
  }
  // The stated limit: a quote that copies a whole header line, alone on its line, is taken for one.
  const copied = parseAgreed(headed(CHAT1, '- A1. You said (ab12cd34): "it says', `Replies are message ids in chat ${CHAT2}.`, 'at the top".', '- A2. You said (90ab12cd): "y".'));
  assert.deepEqual([copied.sections.map((s) => s.chat), copied.lines.map((l) => [l.id, l.chat])], [[CHAT1, CHAT2], [["A1", CHAT1], ["A2", CHAT2]]]);
});

test("a quote stays a quote wherever it wraps, whatever its lines open with", () => {
  const openers = ["- A2. You said (ffffffff): not a line", "2. A9. nor this", "~~A3~~ struck", "Needs you: a new title", "## Needs you", "- Left to us: all of it", "Left to us", "Added 2026-12-23, after lunch", "# A heading", "- a plain item", "1. first the total", "# What you agreed"];
  for (const [open, close] of [['"', '"'], ["“", "”"]]) for (const l of openers) for (const gap of [[], [""]]) {
    const p = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): ${open}call it`, ...gap, l, ...gap, `and stop${close}. Then more (90ab12cd).`, `- A2. You said (90ab12cd): ${open}y${close}.`, "", "Needs you: which one?"));
    const what = `${open} ${l} ${gap.length}`;
    assert.deepEqual(p.lines.map((x) => [x.id, x.chat, x.sources.join()]), [["A1", CHAT1, "ab12cd34,90ab12cd"], ["A2", CHAT1, "90ab12cd"]], what);
    assert.ok(p.lines[0].text.includes(l) && p.lines[0].text.endsWith("(90ab12cd)."), what);
    assert.deepEqual(needsYou(p.blocks), ["which one?"], what);
  }
  // In a citation, and in a line that was replaced.
  const cited = parseAgreed(headed(CHAT1, '- A1. You said (ab12cd34, "go (now)', 'needs you", to q1 of al_1): words', '- ~~A2. You said (ab12cd34): "old', 'Needs you: x"~~ (replaced by A3)', '- A3. You said (90ab12cd): "y".'));
  assert.deepEqual([cited.lines.map((x) => [x.id, x.replaced, x.sources.join()]), needsYou(cited.blocks)], [[["A1", false, "ab12cd34"], ["A2", true, "ab12cd34"], ["A3", false, "90ab12cd"]], []]);
  // Beside the numbered lines too.
  assert.deepEqual(needsYou(parseAgreed(`${headed(CHAT1, 'Left to us (ab12cd34, "the rest,', 'Needs you: decide it"): names.')}`).blocks), []);
  // A quote inside a quote, an escaped mark, one in code, and code pasted into a quote.
  for (const rows of [['"he said "hide it"', 'Needs you: x" to me"'], ['"a \\" b', 'Needs you: x"'], ['"type `"` or', 'Needs you: x"'], ['"do', "```", "Needs you: x", "say \"hi", "```", 'Needs you: x"'], ['"do', "```", "Needs you: x", '```".']]) {
    const p = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): ${rows[0]}`, ...rows.slice(1), `- A2. You said (90ab12cd): "y".`));
    assert.deepEqual([p.lines.map((x) => x.id), needsYou(p.blocks)], [["A1", "A2"], []], rows.join("|"));
  }
});

test("a mark that opens no quote, or one never closed, hides no line below it", () => {
  for (const first of ['a 5" screen', '"never closed', "“never closed", "```", "~~~ x", '"a" for the 5" one', "it's 'fine", "the users' list", "a 5” screen"]) {
    const p = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): ${first}`, ...(/^[`~]/.test(first) ? [first] : []), `- A2. You said (90ab12cd): "y".`, `- A3. You said (90ab12cd): "z".`, "", "Needs you: which one?"));
    assert.deepEqual([p.lines.map((l) => l.id), p.lines[2].sources, needsYou(p.blocks)], [["A1", "A2", "A3"], ["90ab12cd"], ["which one?"]], first);
    const last = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): "y".`, "", "Needs you: which one?", "", `- A2. You said (90ab12cd): ${first}`));
    assert.deepEqual([last.lines.map((l) => l.id), needsYou(last.blocks)], [["A1", "A2"], ["which one?"]], `${first}, last`);
  }
});

test("every quote mark that pairs with none is told, in whatever part of the list it is", () => {
  const lone = (...rows) => parseAgreed(headed(CHAT1, ...rows)).lone.map((x) => x.at);
  const next = '- A5. You said (90ab12cd): "y".', one = "- A1. You said (ab12cd34): ";
  for (const [at, ...rows] of [
    ["A1", `${one}the 5" pipe.`], ["A1", `${one}"never closed`], ["A1", `${one}"never closed`, "  and more."], ["A1", `${one}“the pipe`, "and more."], ["A1", `${one}"the 5" pipe`, "  in the hall\"."],
    ["Left to us", `${one}"x".`, "", 'Left to us: the 5" pipe.'], ["Needs you", 'Needs you: the “red one?'], ["Added", "", 'Added 2027-01-01, after "the reply'], ["Any word of it.\" And more", 'Any word of it." And more'],
  ]) assert.deepEqual(lone(...rows, next), [at], rows.join("|"));
  for (const rows of [[`${one}"paired`, 'and wrapped".'], [`${one}"x", as in`, "```", 'the 5" pipe', "```"], [`${one}"he said "hide it" to`, 'me".'], [`- ~~A2. You said (ab12cd34): "never closed~~ (replaced by A5)`]])
    assert.deepEqual(lone(...rows, next), [], rows.join("|"));
  const root = project();
  put(root, `${DIR}/agreed.md`, headed(CHAT1, 'Left to us: the 5" pipe.', "", `${one}"the pipe`, "in the hall.", next));
  const told = run(root, "reworded", "feat").findings.filter((f) => f.code === "agreed-quote-unpaired");
  assert.deepEqual(told.map((f) => [f.severity, f.id, f.message]), [["warn", "Left to us", "Left to us: a quote mark there pairs with none, so where a quote ends can't be told. Write the quote on one line and close it."], ["warn", "A1", "A1: a quote mark there pairs with none, so where a quote ends can't be told. Write the quote on one line and close it."]]);
  assert.match(plain(root, {}, "reworded", "feat"), /warn agreed-quote-unpaired: A1: a quote mark/);
});

test("a quote over several rows that takes in a numbered line with its citation is told, closed or not; one on a single row, or in a code block, isn't", () => {
  const taken = (...rows) => parseAgreed(headed(CHAT1, ...rows)).taken, said = (n, words) => `- A${n}. You said (ab12cd34): ${words}`;
  // An opening mark nobody closed pairs with the next lone one: every line between is gone from the list.
  const lost = ['Left to us (ef56ab78, "up to you): names.', said(1, '"keep it small".'), said(2, '"one file".'), said(3, 'the screen is 27" wide.'), said(4, '"last".')];
  assert.deepEqual(parseAgreed(headed(CHAT1, ...lost)).lines.map((l) => l.id), ["A4"]);
  assert.deepEqual(taken(...lost), ["A1", "A2", "A3"]);
  assert.deepEqual(taken(said(1, '"see'), said(2, 'my note" and go on.'), said(3, '"x".')), ["A2"], "closed");
  assert.deepEqual(taken(said(1, '“see'), `  ${said(2, "plain.")}`, "that”."), ["A2"], "indented, curly marks");
  for (const rows of [[said(1, '"see - A2. You said (ab12cd34): x".')], [said(1, '"see'), '- A2. not one of the list".'], [said(1, '"see'), "```", said(2, "x"), "```", 'this".'], [said(1, '"see'), 'Needs you: x".']]) assert.deepEqual(taken(...rows), [], rows.join("|"));
  const root = project();
  put(root, `${DIR}/agreed.md`, headed(CHAT1, ...lost));
  assert.deepEqual(run(root, "reworded", "feat").findings.filter((f) => f.code === "agreed-line-quoted").map((f) => f.message),
    ["A1, A2 and A3 read as part of a quote that runs over several lines, so they aren't on the list. Write that quote on one line, closed."]);
});

test("a code block is text to read: never a header, a line or something that needs you", () => {
  for (const pad of ["", "  "]) for (const f of ["```", "~~~"]) {
    const block = [`${pad}${f}md`, `${pad}Needs you: an example`, `${pad}- A7. You said (ffffffff): an example`, `${pad}Replies are message ids in chat ${CHAT2}.`, "", `${pad}Left to us`, `${pad}${f}`];
    const beside = parseAgreed(headed(CHAT1, ...block, "", `- A1. You said (ab12cd34): "x".`));
    assert.deepEqual([beside.lines.map((l) => [l.id, l.chat]), needsYou(beside.blocks), beside.blocks.map((b) => b.kind)], [[["A1", CHAT1]], [], ["chat", "text", "line"]], `${pad}${f}`);
    const under = parseAgreed(headed(CHAT1, `- A1. You said (ab12cd34): "x", as in`, ...block, `- A2. You said (90ab12cd): "y".`));
    assert.deepEqual([under.lines.map((l) => [l.id, l.sources.join()]), needsYou(under.blocks)], [[["A1", "ab12cd34"], ["A2", "90ab12cd"]], []], `under, ${pad}${f}`);
    assert.ok(under.lines[0].text.includes("Left to us"), "the whole block is the line's");
  }
  const need = parseAgreed(headed(CHAT1, "Needs you: which of these?", "```", "Left to us", "```"));
  const longer = parseAgreed(headed(CHAT1, "````", "```", "Needs you: x", "```", "````", "", "Needs you: which paper?"));
  assert.deepEqual([longer.blocks.map((b) => b.kind), needsYou(longer.blocks)], [["chat", "text", "needs"], ["which paper?"]]);
  assert.deepEqual(needsYou(need.blocks), ["which of these?\n```\nLeft to us\n```"]);
});

test("the list's header may repeat: each line and section carries its own chat until the next header", () => {
  const text = [
    "Replies are message ids in chat chat-old-1.",
    "- A1. You said (aaaaaa01): first",
    "  wrapped under the first section",
    "",
    "Replies are message ids in chat chat-new-2.",
    "- A2. You said (bbbbbb02): second",
  ].join("\n") + "\n";
  const p = parseAgreed(text);
  assert.equal(p.chat, "chat-old-1", "the list's chat is the first header's");
  assert.deepEqual(p.lines.map((l) => [l.id, l.chat, l.text.endsWith("section")]), [["A1", "chat-old-1", true], ["A2", "chat-new-2", false]]);
  assert.deepEqual(p.sections.map((s) => [s.chat, s.lines.map((l) => l.id)]), [["chat-old-1", ["A1"]], ["chat-new-2", ["A2"]]]);
  const bare = parseAgreed("- A1. You said (ab0114b6): x\n");
  assert.deepEqual([bare.chat, bare.lines[0].chat, bare.sections.map((s) => s.chat)], [null, null, [null]], "lines before any header have no chat");
  const only = parseAgreed("Replies are message ids in chat chat-2.\n");
  assert.deepEqual([only.chat, only.lines, only.sections.map((s) => [s.chat, s.lines.length])], ["chat-2", [], [["chat-2", 0]]], "a header alone still names the chat its replies are listed for");
  const wrapped = parseAgreed("Replies are message ids in chat chat-a1.\n- A1. You said (aaaaaa01): one\n  continued\nReplies are message ids in chat chat-b2.\n- A2. You said (bbbbbb01): two\n");
  assert.deepEqual(wrapped.lines.map((l) => [l.id, l.chat, l.text.endsWith("continued")]), [["A1", "chat-a1", true], ["A2", "chat-b2", false]], "a new header closes an open line and starts a section");
});

const RUBBISH = {
  "a folder": (p) => mkdirSync(p), "a dangling link": (p) => symlinkSync("/nowhere/at/all", p), "bytes that are no text": (p) => writeFileSync(p, Buffer.from([0xff, 0xfe, 0, 1])),
  "no permission": (p) => { writeFileSync(p, "x"); chmodSync(p, 0); }, "a pipe": (p) => spawnSync("mkfifo", [p]),
};

const wipe = (p) => spawnSync("rm", ["-rf", p]); // rmSync leaves a dangling link

test("the list's blocks: the whole file in its order, every line that isn't blank in one of them", () => {
  const written = `# What we agreed

Before any header, a note
  that wraps.
Replies are message ids in chat 01a2-b3.

- A1. You said (ab12cd34): "x"
  wrapped
lazily wrapped

  and its reason
| a | table |
|---|---|

\`\`\`
Needs a fence
\`\`\`
- ~~A2. You said (ab12cd34): "old"~~ (replaced by A3)
- A line with no number
Added 2026-12-23, after reply 90ab12cd:

- A3. You said (90ab12cd): "new"
- A4. You said (90ab12cd): the message ids in chat 01zz-9 are mine

## Left to us

- file name
- time zone

A closing remark.

**Needs you:** which colour?
Asked twice.
- Needs you: none
`;
  const lossless = (t) => t.split(/\r?\n/).filter((l) => l.trim()).join("\n");
  for (const text of [written, written.replaceAll("\n", "\r\n"), "", "\n\n", "no list here", "Needs you", "- Left to us:"]) {
    const { blocks } = parseAgreed(text);
    assert.equal(lossless(blocks.map((b) => b.text).join("\n")), lossless(text), JSON.stringify(text.slice(0, 40)));
  }
  const { blocks, lines, sections } = parseAgreed(written);
  assert.deepEqual(blocks.map((b) => b.kind), ["text", "chat", "line", "text", "line", "text", "added", "line", "line", "left", "text", "needs", "needs"]);
  assert.deepEqual(blocks.filter((b) => b.kind === "line").map((b) => b.line), lines, "the numbered lines are the list's own");
  assert.deepEqual(sections.map((s) => s.chat), ["01a2-b3"]);
  assert.deepEqual(blocks.filter((b) => "body" in b).map((b) => [b.kind, b.body]), [["left", "- file name\n- time zone"], ["needs", "which colour?\nAsked twice."], ["needs", "none"]]);
});

test("Needs you asks only while it holds something: not when empty, none or struck through", () => {
  const asks = (text) => needsYou(parseAgreed(text).blocks);
  for (const none of ["Needs you:", "Needs you: none", "**Needs you**: None.", "## Needs you\n\nNothing right now.", "- Needs you: n/a", "Needs you: -", "~~Needs you: which colour?~~", "~~Needs you: which colour?~~ (answered: A7)", "Needs you: ~~which colour?~~ (A7)", "Left to us: which colour", "- A1. You said (ab12cd34): what it needs you to do"]) assert.deepEqual(asks(none), [], none);
  for (const [text, want] of [["Needs you: which colour?", "which colour?"], ["## Needs you\n\n- which colour?\n- which size?", "- which colour?\n- which size?"], ["Needs you: none of these colours fits, which one?", "none of these colours fits, which one?"], ["- Needs you (before the page): which colour?", "(before the page): which colour?"], ["Needs you: ~~which colour?~~ (A7) which size?", "~~which colour?~~ (A7) which size?"]]) assert.deepEqual(asks(text), [want]);
  assert.equal(asks("Needs you: a\n\nLeft to us: b\n\nNeeds you: c").length, 2);
});

test("which drafts hold a list, and the stamp that moves with them", () => {
  const root = project(), list = join(root, DIR, "agreed.md"), names = () => listedDrafts(root).map((d) => `${d.name} ${d.agreed.state}`);
  assert.deepEqual([names(), agreedStamp(root), readAgreed(join(root, DIR)).state], [[], "", "none"], "an old draft with no list is no listed draft");
  for (const [what, make] of Object.entries(RUBBISH)) {
    make(list);
    if (what === "no permission" && process.getuid?.() === 0) { wipe(list); continue; }
    assert.deepEqual(names(), ["feat unreadable"], what);
    wipe(list);
  }
  put(root, `${DIR}/agreed.md`, "- A1. You said (ab0114b6): x\n");
  assert.deepEqual(names(), ["feat ok"], "a draft that changes nothing yet is listed");
  const was = agreedStamp(root);
  assert.equal(agreedStamp(root), was);
  say(root, A("Lede.", "One does X, faster."));
  assert.notEqual(agreedStamp(root), was, "a promise's edit moves it");
  // Official: current says what the draft says.
  const cur = join(root, ".sova/spec/claims/a/top.md"), before = readFileSync(cur);
  writeFileSync(cur, A("Lede.", "One does X, faster."));
  assert.deepEqual(names(), []);
  writeFileSync(cur, before);
  // Landed by the merge queue: `drafts` and this give one verdict, until the draft is edited again.
  const json = join(root, DIR, "draft.json"), d = readFileSync(json, "utf8"), hash = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { createHash } from "node:crypto"; import { readdirSync, readFileSync } from "node:fs";
    const sha = (b) => createHash("sha256").update(b).digest("hex"), dir = process.argv[1];
    const rows = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = e.parentPath + "/" + e.name; return "feat/" + p.slice(dir.length + 1) + " " + sha(readFileSync(p)); });
    process.stdout.write(sha(rows.sort().join("\\n")));`, join(root, DIR, "spec")], { encoding: "utf8" }).stdout;
  writeFileSync(json, JSON.stringify({ ...JSON.parse(d), landed: { commit: "a".repeat(40), target: "trunk", hash } }));
  assert.equal(run(root, "drafts").drafts[0].official, true);
  assert.deepEqual(names(), []);
  say(root, A("Lede.", "One does X, faster still."));
  assert.equal(run(root, "drafts").drafts[0].official, false);
  assert.deepEqual(names(), ["feat ok"]);
  writeFileSync(json, "{");
  assert.deepEqual(names(), ["feat ok"], "a draft that can't be read is never official");
  put(root, `${DIR}/reports/check.md`, "checked\n");
  rmSync(json);
  for (const x of ["base", "spec"]) rmSync(join(root, DIR, x), { recursive: true });
  assert.deepEqual(names(), [], "alone, the list, first wording and reports are no draft");
  assert.deepEqual(run(root, "drafts").drafts, []);
});

test("the promises a draft changes, by claim: words whole, a record's change told apart, a broken file named and the rest still given", () => {
  const root = project();
  say(root, A("Lede.", "", "Two stays.") + "\n## §a.top/three — Three\n\nThree.\n");
  assert.deepEqual(changedPromises(join(root, DIR)).promises.map((p) => [p.id, p.state, p.prose, p.title, p.text]), [
    ["§a.top/one", "removed", true, "One thing", ""], ["§a.top/three", "added", true, "Three", "## §a.top/three — Three\n\nThree.\n"]], "a record left without its words is no promise");
  put(root, `${DIR}/spec/claims/b/other.md`, Buffer.from([0xff, 0xfe]));
  const r = changedPromises(join(root, DIR));
  assert.deepEqual(r.problems.map((p) => p.file), ["claims/b/other.md"]);
  assert.deepEqual(r.promises.map((p) => p.id), ["§a.top/one", "§a.top/three"]);
  assert.deepEqual(changedPromises(join(root, "nowhere")).promises, []);
});

for (const layout of [1, 2]) test(`first-wording saves each file holding a changed promise, once (layout ${layout})`, () => {
  const root = project({ layout }), at = join(root, DIR, "first-wording");
  const none = run(root, "first-wording", "feat");
  assert.deepEqual([none.exit, none.findings[0].code], [1, "nothing-to-save"]);
  say(root, A("Lede.", "One does X, faster."));
  const files = layout === 1 ? ["claims/a/top.md", "manifest.json"] : ["claims/a/top.json", "claims/a/top.md"];
  const preview = run(root, "first-wording", "feat");
  assert.deepEqual([preview.exit, preview.written, preview.files, preview.ids, existsSync(at)], [0, false, files, ["§a.top/one"], false]);
  const saved = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([saved.exit, saved.written, saved.files], [0, true, files]);
  for (const f of files) assert.deepEqual(readFileSync(join(at, f)), readFileSync(join(root, DIR, "spec", f)));
  assert.deepEqual(readdirSync(join(root, DIR, "..")).filter((n) => n.startsWith(".first")), []);
  say(root, A("Lede.", "One does Y."));
  const again = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([again.exit, again.findings[0].code], [1, "first-wording-exists"]);
  assert.match(readFileSync(join(at, "claims/a/top.md"), "utf8"), /One does X, faster/);
  assert.equal(run(root, "first-wording", "nope").exit, 2);
});

test("first-wording --write keeps all three out of Git, refused or not, and changes no ignore file that is there", () => {
  const seen = (root) => git(root, "status", "--porcelain", "-uall").split("\n").filter((l) => /agreed|first-wording|reports|\.gitignore/.test(l));
  const root = project({ inGit: true });
  put(root, `${DIR}/agreed.md`, "- A1. x\n");
  put(root, `${DIR}/reports/check.md`, "checked\n");
  assert.equal(seen(root).length, 2);
  assert.equal(run(root, "first-wording", "feat").exit, 1);
  assert.equal(seen(root).length, 2, "a preview writes nothing");
  const refused = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([refused.findings[0].code, refused.localRule], ["nothing-to-save", `${DIR}/.gitignore`]);
  assert.match(readFileSync(join(root, DIR, ".gitignore"), "utf8"), /^\/reports\/$/m, "the written rule ignores reports/ too");
  say(root, A("Lede.", "One does X, faster."));
  assert.equal(run(root, "first-wording", "feat", "--write").exit, 0);
  assert.deepEqual(seen(root), []);
  assert.match(git(root, "status", "--porcelain", "-uall"), /drafts\/feat\/draft\.json/, "the draft itself stays an ordinary file");

  const own = project({ inGit: true });
  put(own, `${DIR}/.gitignore`, "mine\n");
  put(own, `${DIR}/agreed.md`, "- A1. x\n");
  put(own, `${DIR}/reports/worker.md`, "report\n");
  assert.equal(run(own, "first-wording", "feat", "--write").localRuleLeft, `${DIR}/.gitignore`);
  assert.equal(readFileSync(join(own, DIR, ".gitignore"), "utf8"), "mine\n");
  assert.equal(seen(own).filter((l) => !/\.gitignore/.test(l)).length, 2, "Git still shows the list and reports without the rule");
  const ownStatus = git(own, "status", "--porcelain", "-uall");
  assert.equal(ownStatus.split("\n").filter((l) => /agreed\.md|reports\//.test(l)).length, 2, "Git shows them");
  assert.deepEqual(uncommittedEntries(ownStatus, { cwd: own }).filter((e) => /agreed\.md|reports\//.test(e.path)), [], "but Sova never counts the list, first wording or reports");

  // Its rule gone, the command that is refused for having saved already brings it back.
  rmSync(join(root, DIR, ".gitignore"));
  assert.ok(seen(root).length >= 2);
  const again = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([again.findings[0].code, again.localRule, seen(root)], ["first-wording-exists", `${DIR}/.gitignore`, []]);

  // A kept draft put back in Git loses its `*` at the next write, as ever: Git shows the list until the command is run, Sova never counts it.
  const kept = project({ inGit: true });
  say(kept, A("Lede.", "One does X, faster."));
  put(kept, `${DIR}/agreed.md`, "- A1. x\n");
  git(kept, "add", `${DIR}/draft.json`, `${DIR}/spec`, `${DIR}/base`);
  put(kept, `${DIR}/.gitignore`, "*\n");
  assert.ok(run(kept, "evidence", "feat", "--id", "§a.top/one", "--by", "t", "--verification", "read", "--note", "--write").findings.some((f) => f.code === "kept-draft-tracked"));
  assert.equal(seen(kept).length, 1);
  run(kept, "first-wording", "feat", "--write");
  assert.deepEqual(seen(kept), []);
});

test("reworded: one state per promise either wording changes, by its words alone", () => {
  const root = project();
  say(root, A("Lede.", "One does X, faster.") + "\n## §a.top/gone — Gone\n\nGone soon.\n\n## §a.top/kept — Kept\n\nKept.\n");
  const none = run(root, "reworded", "feat");
  assert.equal(none.exit, 0);
  assert.match(none.message, /^No first wording was saved/);
  assert.deepEqual([...new Set(none.promises.map((p) => p.state))], ["unknown"]);
  assert.equal(run(root, "first-wording", "feat", "--write").exit, 0);
  assert.deepEqual(run(root, "reworded", "feat").promises.map((p) => [p.id, p.state]), [["§a.top/one", "same"], ["§a.top/gone", "same"], ["§a.top/kept", "same"]], "a promise neither changes isn't listed");
  say(root, A("Lede.", "One does X, slower.", "Two moves.") + "\n## §a.top/kept — Kept\n\nKept.\n");
  put(root, `${DIR}/spec/claims/b/other.md`, "# §b/other — Other\n\nOther, later.\n");
  // A record alone changed since: a decision, and code on a promise the draft never touched.
  const file = layoutFromEnv() === 2 ? "claims/a/top.json" : "manifest.json", path = join(root, DIR, "spec", file), j = JSON.parse(readFileSync(path, "utf8")), records = layoutFromEnv() === 2 ? j : j.claims;
  records["§a/top"].code = ["lib/a.txt", "lib/b.txt"];
  records["§a.top/one"].decisions = [{ id: "dec_00000000-0000-4000-8000-000000000001", statement: "Slower is fine", basis: "delegated", recordedBy: "t", at: "2026-12-23" }];
  writeFileSync(path, JSON.stringify(j, null, 2) + "\n");
  const out = run(root, "reworded", "feat"), p = byId(out);
  assert.deepEqual(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.state])), { "§a/top": "same", "§a.top/one": "reworded", "§a.top/two": "added", "§a.top/gone": "removed", "§a.top/kept": "same", "§b/other": "added" });
  assert.deepEqual(p["§a.top/one"].diff.filter((l) => /^[-+]/.test(l)), ["- One does X, faster.", "+ One does X, slower."]);
  assert.deepEqual(p["§a.top/one"].decisions.map((d) => d.statement), ["Slower is fine"]);
  assert.ok(p["§a.top/gone"].diff.includes("- Gone soon."));
  assert.deepEqual(p["§a/top"].diff, []);
  // Back to the base's words is still a rewording of what was first written.
  say(root, A("Lede.", "One does X."));
  assert.equal(byId(run(root, "reworded", "feat"))["§a.top/one"].state, "reworded");
  for (const [what, make] of Object.entries(RUBBISH).filter(([k]) => k !== "a folder")) {
    wipe(join(root, DIR, "first-wording"));
    make(join(root, DIR, "first-wording"));
    const r = run(root, "reworded", "feat");
    assert.deepEqual([r.exit, r.firstWording, r.promises.every((x) => x.state === "unknown")], [0, "unreadable", true], what);
  }
});

test("reworded with only some files read says the same as with all of them, a promise that moved file too, and leaves the rest unread", () => {
  const root = project(), dir = join(root, DIR), claims = `${DIR}/spec/claims`;
  say(root, A("Lede.", "One does X, faster."));
  assert.equal(run(root, "first-wording", "feat", "--write").exit, 0);
  // One reworded, two moved to a new file with its record left where it is, a promise added since.
  put(root, `${claims}/a/top.md`, "# §a/top — Top\n\nLede.\n\n## §a.top/one — One thing\n\nOne does X, slower.\n\n## §a.top/new — New\n\nNew.\n");
  put(root, `${claims}/a/moved.md`, "## §a.top/two — Two\n\nTwo stays.\n");
  const whole = rewordedPromises(dir, true).promises;
  assert.deepEqual(whole.map((p) => [p.id, p.state]).sort(), [["§a.top/new", "added"], ["§a.top/one", "reworded"]].sort());
  assert.deepEqual([whole[0].from, whole[0].to].map((t) => t.split("\n").at(-2)), ["One does X, faster.", "One does X, slower."]);
  for (const only of [["claims/a/top.md"], ["claims/a/moved.md"], []]) assert.deepEqual(rewordedPromises(dir, true, { only }).promises, whole, `only ${only}`);
  // The draft tool says it from the same function.
  assert.deepEqual(run(root, "reworded", "feat").promises.map((p) => [p.id, p.title, p.file, p.state]), whole.map((p) => [p.id, p.title, p.file, p.state]));
  assert.deepEqual(Object.keys(run(root, "reworded", "feat").promises[0]), ["id", "title", "file", "state", "diff"]);
  // A file neither wanted nor changed isn't opened: a broken one is only met by the whole read.
  for (const tree of ["base", "spec"]) put(root, `${DIR}/${tree}/claims/b/other.md`, "\0broken\n");
  assert.deepEqual(rewordedPromises(dir, true).problems.map((p) => p.file), ["claims/b/other.md"]);
  assert.deepEqual(rewordedPromises(dir, true, { only: ["claims/a/top.md"] }).problems, []);
  assert.deepEqual(rewordedPromises(dir, true, { only: ["claims/b/other.md"] }).problems.map((p) => p.file), ["claims/b/other.md"]);
});

/** A chat's saved file: each step an entry under the one before it, or under `on`. */
function chat(root, id, steps, where = `home/.pi/agent/sessions/p`) {
  let last = null, n = 0;
  const lines = [{ type: "session", version: 3, id, timestamp: "2026-12-23T10:00:00.000Z", cwd: "/x" }];
  for (const { on, ...e } of steps) { lines.push({ parentId: on ?? last, timestamp: `2026-12-23T10:${String(++n).padStart(2, "0")}:00.000Z`, ...e }); last = e.id; }
  put(root, `${where}/2026-12-23_${id}.jsonl`, lines.map((l) => JSON.stringify(l)).join("\n") + "\nnot json\n");
}
const user = (id, text, more) => ({ type: "message", id, message: { role: "user", content: [{ type: "text", text }] }, ...more });
const agent = (id, text, ops) => ({ type: "message", id, message: { role: "assistant", content: [{ type: "text", text }, ...(ops ? [{ type: "toolCall", id: `c-${id}`, name: "align", arguments: { ops } }] : [])] } });
const mark = (id, customType, targetId, data = {}) => ({ type: "custom", id, customType, data: { v: 1, targetId, ...data } });
const asked = (ask) => [{ op: "create", questions: [{ topic: "T", ask, options: [{ label: "yes", tradeoff: "slow" }, { label: "no" }], recommendation: { choice: "yes", why: "w" } }] }];
const typedUser = (id, text, typed, more) => ({ type: "message", id, message: { role: "user", content: [{ type: "text", text }], timestamp: Date.parse(typed) }, ...more });
const alignResult = (id, doc, more) => ({ type: "message", id, message: { role: "toolResult", toolCallId: `c-${id}`, toolName: "align", content: [{ type: "text", text: "Recorded." }], details: { v: 1, changes: [{ kind: "created" }], line: "created", doc }, isError: false }, ...more });
const alignDoc = (id, createdAt, questionIds) => ({ id, title: "Plan", summary: "What to build.", findings: [], approach: [], rejected: [], questions: questionIds.map((q, i) => ({ id: q, topic: `Topic ${i + 1}`, ask: `Question ${i + 1}?`, options: [{ label: "yes", tradeoff: "fast" }, { label: "no", tradeoff: "slow" }], recommendation: { choice: "yes", why: "simpler" } })), phase: "open", next: { f: 0, a: 0, x: 0, q: questionIds.length }, rev: 1, createdAt, updatedAt: createdAt });

test("behind each agreed line: what the user typed and what they had been shown, never a machine's or another's message", () => {
  const root = project(), long = "w".repeat(2500);
  chat(root, "chat-1", [
    user("aaaaaa00", "before the first cited"),
    agent("bbbbbb01", "Plan one.", asked("Shown first?")),
    user("aaaaaa01", "yes"),
    agent("bbbbbb02", "Plan two.", asked("Asked later?")),
    user("aaaaaa02", "[wake_nudge n1] Scheduled wakeup fired (set 4m ago).\nReason: go"),
    user("aaaaaa03", "ok, build it"), mark("cccccc01", "sova-overseer-sent", "aaaaaa03"),
    user("aaaaaa04", "go"), mark("cccccc02", "sova-session-sent", "aaaaaa04"),
    user("aaaaaa05", "undone words"),
    { ...user("aaaaaa06", long), on: "cccccc02" }, mark("cccccc03", "sova-baton-sent", "aaaaaa06", { by: "operator" }),
    user("aaaaaa07", "left off the list"),
    user("aaaaaa08", "[merge-queue] land it"),
  ]);
  put(root, `${DIR}/agreed.md`, `Replies are message ids in chat chat-1.\n\n${["aaaaaa01", "aaaaaa02", "aaaaaa03", "aaaaaa04", "aaaaaa05", "aaaaaa06", "bbbbbb01", "ffffffff", "aaaaaa0"].map((x, i) => `- A${i + 1}. You said (${x}): x`).join("\n")}\n- A10. You said: no id\n- ~~A11. You said (ffffffff): x~~ (replaced 2026-12-23 by A1)\n`);
  const a = run(root, "reworded", "feat").agreed, src = Object.fromEntries(a.lines.map((l) => [l.id, l.sources[0]]));
  assert.deepEqual(a.lines.map((l) => (l.state === "cited" ? l.sources[0].state : l.state)), ["user", "not-user", "not-user", "not-user", "user", "user", "not-user", "not-found", "not-found", "unsourced", "replaced"]);
  assert.deepEqual([src.A1.text, src.A1.at, src.A1.before.text], ["yes", "2026-12-23T10:03:00.000Z", "Plan one."]);
  assert.deepEqual(src.A1.before.questions.map((q) => [q.ask, q.options, q.recommended]), [["Shown first?", ["yes: slow", "no"], "yes"]], "a question asked later is not shown to it");
  assert.deepEqual([src.A2.by, src.A3.by, src.A4.by, src.A7.by], ["a wake-up", "the Overseer", "another session", "the agent"]);
  assert.equal(src.A5.undone, true);
  assert.deepEqual([src.A6.text.length, src.A6.cut, src.A6.before.text], [2000, "the first 2,000 of 2,500 characters", "Plan two."]);
  assert.deepEqual(a.unlisted.map((u) => u.id), ["aaaaaa00", "aaaaaa07"], "what was said before the first cited message shows too");
  const text = spawnSync(process.execPath, [CLI, "reworded", "feat", "--root", root], { encoding: "utf8", env: env(root) }).stdout;
  assert.match(text, /the user's messages no line cites\n.*aaaaaa00/);
});

test("reworded flags a You accepted line whose message was typed before the alignment or question it replies to was shown", () => {
  const root = project(), shown = "2026-12-23T10:05:30.000Z";
  chat(root, "chat-time-1", [
    alignResult("dddddd01", alignDoc("al_1", shown, ["q1", "q2", "q3"]), { timestamp: shown }),
    typedUser("aaaaaa01", "Looks right, go ahead.", "2026-12-23T10:04:00.000Z", { timestamp: "2026-12-23T10:06:00.000Z" }),
    typedUser("aaaaaa02", "q1: yes", "2026-12-23T10:05:45.000Z", { timestamp: "2026-12-23T10:06:10.000Z" }),
    typedUser("aaaaaa03", "q2, q3: yes", "2026-12-23T10:04:30.000Z", { timestamp: "2026-12-23T10:06:20.000Z" }),
  ]);
  put(root, `${DIR}/agreed.md`, [
    "Replies are message ids in chat chat-time-1.",
    "- A1. You accepted (aaaaaa01, \"Looks right, go ahead.\", replying to q1 of al_1): yes",
    "- A2. You accepted (aaaaaa01, \"Looks right, go ahead.\", replying to the plan): yes",
    "- A3. You accepted (aaaaaa02, \"q1: yes\", replying to question 1 of al_1): yes",
    "- A4. You accepted (aaaaaa03, \"q2, q3: yes\", replying to q2 and q3 of al_1): yes",
    "- ~~A5. You accepted (aaaaaa01, \"yes\", replying to q1 of al_1): old~~ (replaced by A1)",
  ].join("\n") + "\n");
  const out = run(root, "reworded", "feat");
  assert.deepEqual(out.findings.filter((f) => f.message.includes("typed before this was shown")).map((f) => f.id), ["A1", "A2", "A4"]);
  const one = out.findings.find((f) => f.id === "A1");
  assert.match(one.message, /A1 \(aaaaaa01\): typed before this was shown/);
  assert.match(plain(root, {}, "reworded", "feat"), /warn agreed-typed-before-shown: A1 \(aaaaaa01\): typed before this was shown/);
  const src = Object.fromEntries(out.agreed.lines.map((l) => [l.id, l.sources[0]]));
  assert.equal(src.A1.typedAt, "2026-12-23T10:04:00.000Z");
  assert.equal(src.A3.typedAt, "2026-12-23T10:05:45.000Z");
});

test("reworded reads each section's own chat: alignments, typed times, sources and uncited replies", () => {
  const root = project(), shownA = "2026-12-23T10:05:30.000Z", shownB = "2026-12-23T10:07:00.000Z";
  chat(root, "chat-a-1", [
    user("aaaaaa00", "opening ask in a"),
    alignResult("daaaaa01", alignDoc("al_1", shownA, ["q1"]), { timestamp: shownA }),
    typedUser("aaaaaa01", "yes", "2026-12-23T10:06:00.000Z", { timestamp: "2026-12-23T10:06:10.000Z" }),
  ]);
  chat(root, "chat-b-2", [
    user("bbbbbb00", "opening ask in b"),
    alignResult("dbbbbbb1", alignDoc("al_1", shownB, ["q1"]), { timestamp: shownB }),
    typedUser("bbbbbb01", "yes", "2026-12-23T10:06:30.000Z", { timestamp: "2026-12-23T10:07:30.000Z" }),
  ]);
  put(root, `${DIR}/agreed.md`, [
    "Replies are message ids in chat chat-a-1.",
    '- A1. You accepted (aaaaaa01, "yes", replying to q1 of al_1): yes in a',
    "",
    "Replies are message ids in chat chat-b-2.",
    '- A2. You accepted (bbbbbb01, "yes", replying to q1 of al_1): yes in b',
  ].join("\n") + "\n");
  const out = run(root, "reworded", "feat"), a = out.agreed;
  assert.deepEqual(a.lines.map((l) => [l.id, l.chat, l.sources[0].state]), [["A1", "chat-a-1", "user"], ["A2", "chat-b-2", "user"]]);
  assert.deepEqual(a.sections.map((s) => [s.chat, s.chatState]), [["chat-a-1", "found"], ["chat-b-2", "found"]]);
  assert.deepEqual(a.sections.map((s) => s.unlisted.map((u) => u.id)), [["aaaaaa00"], ["bbbbbb00"]], "uncited replies are each section's own");
  // Both accepted lines name al_1; each is compared with its own chat's alignment: a typed after its show, b before its own show.
  const early = out.findings.filter((f) => f.code === "agreed-typed-before-shown");
  assert.deepEqual(early.map((f) => f.id), ["A2"], "a late message in the second section is flagged against the second chat's alignment");
  assert.match(early[0].message, /A2 \(bbbbbb01\): typed before this was shown \(typed 2026-12-23T10:06:30\.000Z, q1 of al_1 shown 2026-12-23T10:07:00\.000Z\)/);
  assert.deepEqual(a.unlisted.map((u) => [u.chat, u.id]), [["chat-a-1", "aaaaaa00"], ["chat-b-2", "bbbbbb00"]]);
  const text = plain(root, {}, "reworded", "feat");
  assert.match(text, /agreed list \(2 sections\)/);
  assert.match(text, /chat chat-a-1: found/);
  assert.match(text, /chat chat-b-2: found/);
  assert.match(text, /warn agreed-typed-before-shown: A2/);
});

test("reworded reports each section independently: an unreadable or missing first chat doesn't silence the second", () => {
  const root = project();
  put(root, "home/.pi/agent/sessions/p/2026-12-23_chat-bad-1.jsonl", "rubbish\n");
  chat(root, "chat-ok-1", [user("cccccc01", "the words"), user("cccccc02", "uncited words")]);
  const list = (first, second = "chat-ok-1") => [
    `Replies are message ids in chat ${first}.`,
    "- A1. You said (aaaaaa01): bad",
    `Replies are message ids in chat ${second}.`,
    "- A2. You said (cccccc01): good",
  ].join("\n") + "\n";
  put(root, `${DIR}/agreed.md`, list("chat-bad-1"));
  const out = run(root, "reworded", "feat"), a = out.agreed;
  assert.deepEqual(a.sections.map((s) => [s.chat, s.chatState]), [["chat-bad-1", "unreadable"], ["chat-ok-1", "found"]]);
  assert.match(a.sections[0].message, /holds nothing readable|can't be read/);
  assert.equal(a.sections[0].lines[0].sources[0].state, "unreadable");
  assert.equal(a.sections[1].lines[0].sources[0].state, "user");
  assert.deepEqual(a.sections[1].unlisted.map((u) => u.id), ["cccccc02"]);
  assert.equal(a.lines[1].sources[0].state, "user");
  put(root, `${DIR}/agreed.md`, list("chat-gone-1"));
  const missing = run(root, "reworded", "feat").agreed;
  assert.deepEqual(missing.sections.map((s) => [s.chat, s.chatState]), [["chat-gone-1", "not-found"], ["chat-ok-1", "found"]]);
  assert.equal(missing.sections[1].lines[0].sources[0].state, "user");
  assert.deepEqual(missing.sections[1].unlisted.map((u) => u.id), ["cccccc02"]);
});

test("reworded gives the agreed list before the promises: a reader of its first 4,000 characters alone sees the first line with its reply, or that the chat can't be read", () => {
  const root = project(), first = (text) => text.slice(0, 4000), long = Array.from({ length: 120 }, (_, i) => `One does X, in case ${i} as in every other.`).join("\n");
  assert.equal(run(root, "first-wording", "feat").findings[0].code, "nothing-to-save");
  say(root, A("Lede.", "One does Y."));
  assert.equal(run(root, "first-wording", "feat", "--write").exit, 0);
  say(root, A("Lede.", long));
  chat(root, "chat-ok-1", [user("cccccc01", "only the open ones")]);
  put(root, "home/.pi/agent/sessions/p/2026-12-23_chat-bad-1.jsonl", "rubbish\n");
  const answers = (id) => { put(root, `${DIR}/agreed.md`, `Replies are message ids in chat ${id}.\n\n- A1. You said (cccccc01): "only the open ones"\n`); return [["json", plain(root, {}, "reworded", "feat", "--json")], ["text", plain(root, {}, "reworded", "feat")]]; };
  for (const [form, text] of answers("chat-ok-1")) {
    assert.ok(text.indexOf("in case 119") - text.indexOf("in case 0") > 4000, `${form}: the promises alone are longer`);
    assert.match(first(text), /\[cited\] - A1\.|"id": "A1"/, form);
    assert.match(first(text), /the user wrote:\n     \| only the open ones|"state": "user",[^]*"text": "only the open ones"/, `${form}: its reply`);
  }
  assert.match(first(answers("chat-ok-1")[0][1]), /"chatState": "found"[^]*"id": "A1"/, "json: that the chat can be read, before its lines");
  for (const [form, text] of answers("chat-bad-1")) assert.match(first(text), form === "json" ? /"chatState": "unreadable",\s+"message": "[^"]*(holds nothing readable|can't be read)[^]*"id": "A1"/ : /agreed list \(chat chat-bad-1\)\n.*(holds nothing readable|can't be read)[^]*\[cited\] - A1\./, form);
});

test("reworded uses when a question was added, not the alignment's creation, for a question shown later", () => {
  const root = project(), created = "2026-12-23T10:05:30.000Z", added = "2026-12-23T10:10:00.000Z", first = alignDoc("al_1", created, ["q1"]);
  const later = { ...first, rev: 2, updatedAt: added, next: { f: 0, a: 0, x: 0, q: 2 }, questions: [...first.questions, { id: "q2", topic: "Topic 2", ask: "Question 2?", recommendation: { choice: "yes", why: "simpler" } }] };
  chat(root, "chat-later-1", [
    alignResult("dddddd03", first, { timestamp: created }),
    alignResult("dddddd04", later, { timestamp: added }),
    typedUser("aaaaaa01", "yes q2", "2026-12-23T10:09:00.000Z", { timestamp: "2026-12-23T10:11:00.000Z" }),
    typedUser("aaaaaa02", "yes q1", "2026-12-23T10:06:00.000Z", { timestamp: "2026-12-23T10:11:10.000Z" }),
  ]);
  put(root, `${DIR}/agreed.md`, [
    "Replies are message ids in chat chat-later-1.",
    "- A1. You accepted (aaaaaa01, \"yes q2\", replying to q2 of al_1): yes",
    "- A2. You accepted (aaaaaa02, \"yes q1\", replying to q1 of al_1): yes",
  ].join("\n") + "\n");
  const out = run(root, "reworded", "feat");
  assert.deepEqual(out.findings.filter((f) => f.message.includes("typed before this was shown")).map((f) => f.id), ["A1"]);
});

test("reworded reads the shown time from the align tool call when no result snapshot is kept", () => {
  const root = project(), shown = "2026-12-23T10:05:30.000Z";
  chat(root, "chat-call-1-time", [
    { ...agent("bbbbbb01", "Plan ready.", asked("Shown first?")), timestamp: shown },
    typedUser("aaaaaa01", "yes", "2026-12-23T10:04:00.000Z", { timestamp: "2026-12-23T10:06:00.000Z" }),
  ]);
  put(root, `${DIR}/agreed.md`, 'Replies are message ids in chat chat-call-1-time.\n- A1. You accepted (aaaaaa01, "yes", replying to question 1 of al_1): yes\n');
  const out = run(root, "reworded", "feat");
  assert.deepEqual(out.findings.filter((f) => f.message.includes("typed before this was shown")).map((f) => f.id), ["A1"]);
});

test("reworded flags nothing when the typed time or the shown time can't be found", () => {
  const root = project(), shown = "2026-12-23T10:05:30.000Z";
  chat(root, "chat-notime", [
    alignResult("dddddd02", alignDoc("al_1", shown, ["q1"]), { timestamp: shown }),
    user("aaaaaa01", "yes"), // the message record holds no typed time
    typedUser("aaaaaa02", "yes", "2026-12-23T10:04:00.000Z", { timestamp: "2026-12-23T10:06:00.000Z" }),
  ]);
  put(root, `${DIR}/agreed.md`, [
    "Replies are message ids in chat chat-notime.",
    "- A1. You accepted (aaaaaa01, \"yes\", replying to q1 of al_1): yes",
    "- A2. You accepted (aaaaaa02, \"yes\", replying to q9 of al_1): yes",
    "- A3. You accepted (aaaaaa02, \"yes\", replying to q1 of al_2): yes",
  ].join("\n") + "\n");
  const out = run(root, "reworded", "feat");
  assert.deepEqual(out.findings.filter((f) => f.message.includes("typed before this was shown")), []);
});

test("the chat is looked for in a chat's home and pi's sessions; a worker's brief is no reply; what can't be looked up is said", () => {
  const root = project(), at = (list) => { put(root, `${DIR}/agreed.md`, list); return run(root, "reworded", "feat").agreed; };
  const line = (id, m) => `Replies are message ids in chat ${id}.\n- A1. You said (${m}): x\n`;
  put(root, "home/.pi/agent/sova/chat-homes.json", JSON.stringify({ v: 1, homes: join(root, "home/chats") }));
  chat(root, "chat-2", [user("aaaaaa01", "yes")], "home/chats/chat-2/sessions");
  assert.equal(at(line("chat-2", "aaaaaa01")).lines[0].sources[0].state, "user");
  assert.deepEqual(at("Replies are message ids in chat chat-2.\n").unlisted.map((u) => u.id), ["aaaaaa01"], "a list that cites nothing yet gets them all");
  chat(root, "chat-3", [{ type: "custom", id: "cccccc01", customType: "subagents-worker-session", data: {} }, user("aaaaaa01", "Build it")]);
  assert.equal(at(line("chat-3", "aaaaaa01")).lines[0].sources[0].state, "not-user");
  assert.deepEqual([at(line("chat-9", "aaaaaa01")).chatState, at("- A1. You said (aaaaaa01): x\n").lines[0].sources[0].state], ["not-found", "not-found"]);
  put(root, "home/.pi/agent/sessions/p/x_chat-4.jsonl", "rubbish\n");
  assert.equal(at(line("chat-4", "aaaaaa01")).lines[0].sources[0].state, "unreadable");
  rmSync(join(root, DIR, "agreed.md"));
  const { exit, agreed } = run(root, "reworded", "feat");
  assert.deepEqual([exit, agreed.state], [0, "none"]);
});

/** A case like the first real run, its request invented: an opening request, a card of nine questions, one answer. */
const REAL = { ask: "Build a page that lists my notes by day, with a search box.", go: "q4: yes. The rest is up to you. Go ahead." };
const realChat = (root) => chat(root, "chat-real-1", [
  user("aaaaaa01", REAL.ask),
  agent("bbbbbb01", "Nine questions before I start.", [{ op: "create", questions: Array.from({ length: 9 }, (_, i) => ({ topic: `T${i + 1}`, ask: `Question ${i + 1}?`, options: [{ label: "yes" }, { label: "no" }], recommendation: { choice: "yes" } })) }]),
  user("aaaaaa02", REAL.go),
]);

test("the opening request shows: before there is a list, by the chat the runtime names, and when the list cites only the answer", () => {
  const root = project(), SOURCE = { SPEC_AGREE_SOURCE: "pi-session:chat-real-1#aaaaaa02" };
  realChat(root);
  const early = runWith(root, SOURCE, "reworded", "feat").agreed;
  assert.deepEqual([early.state, early.chat, early.unlisted.map((u) => [u.id, u.text])], ["none", "chat-real-1", [["aaaaaa01", REAL.ask], ["aaaaaa02", REAL.go]]]);
  assert.match(plain(root, SOURCE, "reworded", "feat"), /the user's messages so far\n.*aaaaaa01.*\n.*lists my notes by day/);
  for (const env of [{}, { SPEC_AGREE_SOURCE: "https://example.com/1" }, { SPEC_AGREE_SOURCE: "" }]) {
    const none = runWith(root, env, "reworded", "feat").agreed;
    assert.deepEqual([none.state, none.unlisted], ["none", undefined]);
    assert.match(none.message, /can't tell which chat/);
  }
  assert.equal(runWith(root, { SPEC_AGREE_SOURCE: "pi-session:chat-gone-1#aaaaaa02" }, "reworded", "feat").agreed.chatState, "not-found");
  put(root, `${DIR}/agreed.md`, 'Replies are message ids in chat chat-real-1.\n\n- A1. You accepted (aaaaaa02, "q4: yes", replying to question 4 of al_1): yes\n');
  const a = run(root, "reworded", "feat").agreed;
  assert.deepEqual([a.unlisted.map((u) => u.id), a.lines[0].sources[0].before.questions.length], [["aaaaaa01"], 9]);
  assert.match(plain(root, {}, "reworded", "feat"), /the user's messages no line cites\n.*aaaaaa01/);
  // The list as AGREED.md has a chat write it for this case: nothing the user said is left off, nothing is theirs that isn't.
  put(root, `${DIR}/agreed.md`, readFileSync(join(HERE, "fixtures/handed-back.md"), "utf8"));
  const good = run(root, "reworded", "feat").agreed;
  assert.deepEqual([good.lines.map((l) => [l.id, l.kind, ...l.sources.map((x) => x.state)]), good.unlisted], [[["A1", "said", "user"], ["A2", "accepted", "user"]], []]);
});

test("the chat's first message and the newest 40 uncited ones are listed, with how many were left out, and where", () => {
  const root = project(), id = (i) => `aaaa${String(i).padStart(4, "0")}`;
  const at = (n, cite) => {
    chat(root, "chat-long-1", Array.from({ length: n }, (_, i) => user(id(i), `message ${i}`)));
    put(root, `${DIR}/agreed.md`, `Replies are message ids in chat chat-long-1.\n- A1. You said (${id(cite)}): x\n`);
    return run(root, "reworded", "feat").agreed;
  };
  const whole = at(42, 41); // 41 uncited: the first and 40
  assert.deepEqual([whole.unlisted.length, whole.unlistedLeftOut], [41, undefined]);
  const cited = at(44, 0); // the first is cited, so it isn't listed: 43 uncited
  assert.deepEqual([cited.unlisted.length, cited.unlisted[0].id, cited.unlistedLeftOut.count, cited.unlistedLeftOut.message], [40, id(4), 3, "3 messages are left out before these, the newest."]);
  const cut = at(44, 43);
  assert.deepEqual([cut.unlisted.length, cut.unlisted[0].id, cut.unlisted[1].id, cut.unlistedLeftOut.count], [41, id(0), id(3), 2]);
  assert.match(plain(root, {}, "reworded", "feat"), /\| message 0\n.*2 messages are left out between the first and the newest ones\.\n.*aaaa0003/);
});

test("first-wording --write hands the chat its list to show, whole, when it saves and when it had; a draft with none answers as before", () => {
  const SHOW = "Show this list to the user in a message now, before any code.", LIST = 'Replies are message ids in chat chat-real-1.\n\n- A1. You said (aaaaaa01): "by day"\n\nLeft to us: names.\n';
  const none = project();
  say(none, A("Lede.", "One does X, faster."));
  for (const out of [run(none, "first-wording", "feat", "--write"), run(none, "first-wording", "feat", "--write")]) assert.equal("agreed" in out, false);
  assert.doesNotMatch(plain(none, {}, "first-wording", "feat", "--write"), /agreed|Show this/);

  const root = project();
  put(root, `${DIR}/agreed.md`, LIST);
  const early = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([early.findings[0].code, "agreed" in early], ["nothing-to-save", false]);
  say(root, A("Lede.", "One does X, faster."));
  assert.equal("agreed" in run(root, "first-wording", "feat"), false, "a preview of what it would save shows nothing");
  const saved = run(root, "first-wording", "feat", "--write"), again = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([saved.exit, saved.agreed], [0, { state: "ok", show: SHOW, text: LIST }]);
  assert.deepEqual([again.exit, again.findings[0].code, again.agreed], [1, "first-wording-exists", saved.agreed]);
  assert.deepEqual(run(root, "first-wording", "feat").agreed, saved.agreed, "nor does it matter there whether it was asked to write");
  assert.ok(plain(root, {}, "first-wording", "feat", "--write").includes(`${SHOW}\n\n${LIST}`));
  put(root, `${DIR}/agreed.md`, " \n\n");
  const empty = run(root, "first-wording", "feat", "--write");
  assert.deepEqual([empty.exit, empty.agreed], [1, { state: "empty", message: "agreed.md is empty: write the agreed list in it, then show it to the user." }], "nothing to show is never shown as a list");
  for (const [what, make] of Object.entries(RUBBISH)) {
    if (what === "no permission" && process.getuid?.() === 0) continue;
    wipe(join(root, DIR, "agreed.md")); wipe(join(root, DIR, "first-wording"));
    make(join(root, DIR, "agreed.md"));
    const out = run(root, "first-wording", "feat", "--write");
    assert.deepEqual([out.exit, out.written, out.agreed.state], [0, true, "unreadable"], what);
    assert.match(out.agreed.message, /^The agreed list can't be read: [^.]+\.$/, what);
  }
});

test("the marks that say someone else sent a message are the ones `worktree land` goes by, and more", () => {
  for (const k of Object.keys(LAND_MARKERS)) assert.ok(Object.hasOwn(SENT_MARKERS, k), k);
  const LAND_REFUSES = ["sova: ", "[from session \"x\" (1), hop 1]\n", "[schedule s1] ", "[topic a tb_1, 1 note] ", "[merge-queue] ", "[merge-queue held note rq_1] ", "[overseer-brief] ", "go ahead: land "];
  for (const t of LAND_REFUSES) { assert.equal(typedGoAhead(`${t}land it`), null, t); assert.ok(machineSender(`${t}land it`), t); }
  for (const t of ["[job j1] Background job ended.", "[Team inbox: 1 new]", "[Instruction from coordinator x]", "[link_msg lk_1 lm_1] from x", "[tour_sign_in t1] x", "[playbook_align pr_1] x"]) assert.ok(machineSender(t), t);
  for (const t of ["land it", "[1] is fine", "[image] this one", "Team inbox is broken", "[draft] keep it"]) assert.equal(machineSender(t), null, t);
});

test("no other verb reads what is kept beside a draft: the same answers and exits, whatever state it is in; refresh keeps it, deletion takes it", () => {
  const root = project({ inGit: true });
  say(root, A("Lede.", "One does X, faster."));
  git(root, "add", "-A"); git(root, "commit", "-qm", "work");
  assert.equal(run(root, "evidence", "feat", "--id", "§a.top/one", "--by", "t", "--verification", "read", "--note", "--write").exit, 0);
  const list = join(root, "approved.txt");
  writeFileSync(list, "feat\n");
  const VERBS = [["status", "feat"], ["diff", "feat"], ["check", "feat"], ["evidence", "feat", "--id", "§a.top/one", "--by", "t", "--verification", "v", "--snapshot"], ["promote", "feat", "--all"], ["refresh", "feat"],
    ["land", "--commit", "HEAD", "--by", "t", "--verification", "v"], ["drafts"], ["prune", "--official"], ["prune", "--approved", list], ["recover"]];
  const answers = () => [...VERBS.map((v) => JSON.stringify(run(root, ...v)).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T")), ...[["check"], ["foreign", "--base", "HEAD", "--landing"]].map((v) => { const r = spawnSync(process.execPath, [CORE, ...v, "--root", root, "--json"], { encoding: "utf8", env: env(root) }); return `${r.status} ${r.stdout}`; })];
  const was = answers(), beside = ["agreed.md", "first-wording", "reports"].map((n) => join(root, DIR, n));
  assert.equal(JSON.parse(was[6]).exit, 0, "it would land");
  const kinds = Object.entries(RUBBISH);
  for (let i = 0; i < kinds.length; i += 2) { // two kinds a round, cycling through what is kept beside the draft
    const pair = [kinds[i], kinds[(i + 1) % kinds.length]];
    pair.forEach(([, make], k) => make(beside[(i + k) % beside.length]));
    assert.deepEqual(answers(), was, pair.map(([what]) => what).join(", "));
    for (const p of beside) wipe(p);
  }
  put(root, `${DIR}/agreed.md`, "- A1. x\n");
  put(root, `${DIR}/first-wording/claims/a/top.md`, "junk");
  put(root, `${DIR}/reports/check.md`, "checked\n");
  // A folder that holds these alone is no draft to any of them.
  put(root, ".sova/spec/drafts/lonely/agreed.md", "- A1. x\n");
  put(root, ".sova/spec/drafts/lonely/reports/check.md", "checked\n");
  put(root, ".sova/spec/drafts/lonely/.gitignore", "/.gitignore\n");
  assert.deepEqual(answers(), was);
  // Named, it is as good as not there, and nothing deletes the user's list with it.
  writeFileSync(list, "lonely\n");
  for (const v of [["status", "lonely"], ["refresh", "lonely", "--write"], ["evidence", "lonely", "--id", "§a/top", "--by", "t", "--verification", "v", "--note", "--write"], ["migrate", "--draft", "lonely", "--write"], ["first-wording", "lonely", "--write"], ["prune", "--approved", list, "--write"], ["land", "--draft", "lonely", ...VERBS[6].slice(1), "--write"]]) {
    const [there, never] = ["lonely", "nowhere"].map((n) => { writeFileSync(list, `${n}\n`); const { exit, findings } = run(root, ...v.map((x) => (x === "lonely" ? n : x))); return JSON.stringify([exit, findings]).replaceAll(n, "N"); });
    assert.equal(there, never, v[0]);
    assert.match(there, /draft-missing/, v[0]);
  }
  assert.equal(readFileSync(join(root, ".sova/spec/drafts/lonely/agreed.md"), "utf8"), "- A1. x\n");
  assert.equal(readFileSync(join(root, ".sova/spec/drafts/lonely/reports/check.md"), "utf8"), "checked\n");
  writeFileSync(list, "feat\n");
  // With anything else in it, or closed to reading, a folder is held as it is without them.
  const held = () => [["drafts"], ["prune", "--official"], VERBS[6]].map((v) => { const j = run(root, ...v); return [j.exit, JSON.stringify(j).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "T")]; });
  put(root, ".sova/spec/drafts/half/spec/x.md", "x");
  const half = held();
  put(root, ".sova/spec/drafts/half/agreed.md", "- A1. x\n");
  put(root, ".sova/spec/drafts/half/reports/check.md", "checked\n");
  assert.deepEqual(held(), half);
  assert.notDeepEqual(half.map(([exit]) => exit), [0, 0, 0]);
  wipe(join(root, ".sova/spec/drafts/half"));
  if (process.getuid?.() !== 0) {
    mkdirSync(join(root, ".sova/spec/drafts/shut"), { mode: 0 });
    assert.deepEqual(held().map(([exit]) => exit), [1, 0, 1], "reported and refused, never a crash");
    wipe(join(root, ".sova/spec/drafts/shut"));
  }
  // Current moves; refresh rewrites the draft around them.
  const keptBytes = () => ["agreed.md", "first-wording/claims/a/top.md", "reports/check.md"].map((p) => readFileSync(join(root, DIR, p), "utf8"));
  const keptWas = keptBytes();
  put(root, ".sova/spec/claims/b/other.md", "# §b/other — Other\n\nOther, moved.\n");
  assert.equal(run(root, "refresh", "feat", "--write").rebased, true);
  assert.deepEqual(keptBytes(), keptWas);
  // An interrupted land is rolled back: the draft's own file comes back, these are not touched.
  const json = join(root, DIR, "draft.json"), own = readFileSync(json);
  put(root, ".sova/spec/drafts/.land/f-0", own);
  put(root, ".sova/spec/drafts/.land/journal.json", JSON.stringify({ format: "sova-spec-draft/1", kind: "land", files: [{ rel: `${DIR}/draft.json`, i: 0, sha256: createHash("sha256").update(own).digest("hex") }] }));
  writeFileSync(json, "{}");
  const back = run(root, "recover", "--write");
  assert.deepEqual([back.exit, readFileSync(json).equals(own)], [0, true], JSON.stringify(back.findings));
  assert.deepEqual(keptBytes(), keptWas);
  chmodSync(beside[1], 0);
  chmodSync(beside[2], 0);
  const gone = run(root, "prune", "--approved", list, "--write");
  assert.equal(gone.exit, 0, JSON.stringify(gone.findings));
  assert.deepEqual(readdirSync(join(root, ".sova/spec/drafts")).filter((n) => n !== ".gitignore"), ["lonely"]);
});
