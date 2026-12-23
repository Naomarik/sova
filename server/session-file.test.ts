// Run: pnpm test server/session-file.test.ts
// Which files a chat's Gallery may open, and what each refusal says (server/session-file.ts), on made-up branches.
import assert from "node:assert/strict";
import { appendFileSync, linkSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../shared/harness";
import { SESSION_SENT_ENTRY } from "../shared/profiles";
import { readSessionFile, REFUSED, type SessionFileDeps } from "./session-file";
import { targetDir } from "./targets";
import { scratchRoot } from "./test-scratch";

const top = scratchRoot("session-file-");
after(() => rmSync(top, { recursive: true, force: true }));
const home = join(top, "home");
const cwd = join(home, "shop");
const put = (path: string, text: string | Buffer = `text of ${path}`): string => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
};

let n = 0;
const base = () => ({ id: `e${++n}`, parentId: null, at: "2026-01-01T00:00:00Z" });
const user = (text: string): HEntry => ({ ...base(), kind: "user", blocks: [{ type: "text", text }] });
const call = (name: string, args: unknown, result: "ok" | "error" | "none" = "ok"): HEntry[] => {
  const id = `c${++n}`;
  return [
    { ...base(), kind: "assistant", blocks: [{ type: "toolCall", id, name, arguments: args }] },
    ...(result === "none" ? [] : [{ ...base(), kind: "tool-result", callId: id, tool: name, blocks: [{ type: "text", text: "done" }], isError: result === "error" } as HEntry]),
  ];
};
const open = (file: string, branch: HEntry[], deps: SessionFileDeps & { cwd?: string | null } = {}) => readSessionFile(file, deps.cwd === undefined ? cwd : deps.cwd, branch, { home, ...deps });
const refused = (file: string, branch: HEntry[], why: keyof typeof REFUSED, deps: SessionFileDeps & { cwd?: string | null } = {}) => {
  const r = open(file, branch, deps);
  assert.equal(r.ok ? "opened" : r.error, REFUSED[why], file);
};
const opens = (file: string, branch: HEntry[], path = file) => assert.deepEqual(open(file, branch), { ok: true, file: { path, text: `text of ${path}` } });

test("opens what a file tool that succeeded read, wrote or edited, under every name and spelling of its path", () => {
  const doc = put(join(cwd, "docs/a.md"));
  const calls: [string, unknown][] = [
    ["read", { path: doc }],
    ["read", { path: "docs/a.md" }],
    ["read", { path: "@docs/../docs/a.md" }],
    ["write", { path: "docs/a.md", content: "" }],
    ["edit", { path: "~/shop/docs/a.md", edits: [] }],
    ["Read", { file_path: doc }],
    ["Write", { file_path: doc }],
    ["Edit", { file_path: doc }],
    ["MultiEdit", { file_path: doc }],
    ["mcp__sova__read", { path: doc }],
  ];
  for (const [name, args] of calls) opens(doc, call(name, args));
  assert.equal(open("docs/a.md", call("read", { path: doc })).ok, true, "a relative ask");
  assert.equal(open("~/shop/docs/a.md", call("read", { path: doc })).ok, true, "a ~/ ask");
  // The whole argument, past the 200 characters a light row keeps.
  const deep = put(join(cwd, "d".repeat(120), "e".repeat(120), "long.md"));
  opens(deep, call("read", { path: deep }));
});

test("opens what the user's own message names, absolute, relative or under ~/", () => {
  const doc = put(join(home, "notes/plan.md"));
  opens(doc, [user(`look at ${doc} please`)]);
  opens(doc, [user("look at ~/notes/plan.md")]);
  opens(doc, [user("look at ../notes/plan.md")]);
});

test("a file only someone or something else names is refused in one sentence, there or not", () => {
  const there = put(join(cwd, "other.md"));
  const missing = join(cwd, "missing.md");
  for (const f of [there, missing, put(join(home, ".ssh/x.md")), "/etc/hostname"]) {
    refused(f, [], "notUsed");
    const branches: HEntry[][] = [
      [{ ...base(), kind: "assistant", blocks: [{ type: "text", text: `I made ${f}` }] }],
      [...call("bash", { command: `cat ${f}` })],
      [...call("grep", { path: f })],
      [...call("mcp__other__read", { path: f })],
      [...call("read", { path: f }, "error")],
      [...call("read", { path: f }, "none")],
      [{ ...base(), kind: "tool-result", callId: "x", tool: "bash", blocks: [{ type: "text", text: f }] }],
      [{ ...base(), kind: "note", noteType: "agent-report", content: `see ${f}`, display: true, inMessage: true }],
      [user(`\`\`\`\n${f}\n\`\`\``)],
    ];
    for (const b of branches) refused(f, b, "notUsed");
  }
  // Another session's message: its marker names the sender.
  const said = user(`read ${there}`);
  opens(there, [said]);
  refused(there, [said, { ...base(), kind: "state", key: SESSION_SENT_ENTRY, data: { targetId: said.id, from: { sessionId: "s2", title: "Other" }, hop: 1 } }], "notUsed");
});

test("a used file that may hold a secret is refused, and key-shaped lines are hidden in one that opens", () => {
  const below = [".git/notes.md", ".ssh/readme.txt", "secrets/a.md", "my-token.md", "docs/api-token.md", "passwords.csv", "credentials.md", "node_modules/x/README.md", "pkg/.sova/x.md", ".sova/secrets/x.md", ".sova/token.md"];
  for (const rel of below) {
    const f = put(join(cwd, rel));
    refused(f, call("read", { path: f }), "denied");
    refused(f, [user(`see "${f}"`)], "denied");
  }
  // In the chat's own folder its name says nothing, nor does a folder above it; its top .sova is the project's.
  for (const at of [join(home, "token-shop"), join(home, "my-secrets/app"), join(home, ".sova/worktrees/app")]) for (const rel of ["docs/plan.md", ".sova/spec/claims/x.md"]) {
    const f = put(join(at, rel));
    assert.equal(open(rel, call("read", { path: rel }), { cwd: at }).ok, true, f);
    // The same file, for a chat in another folder.
    refused(f, call("read", { path: f }), "denied");
  }
  // A chat in a credential folder, or below one, by its own name or by a link, opens nothing.
  symlinkSync(put(join(home, ".ssh/notes.md")) && join(home, ".ssh"), join(home, "innocent"));
  for (const dir of [".ssh", ".aws", ".gnupg/x", ".docker", ".kube", ".git", "secrets", "work/Secrets/app", "innocent"]) {
    put(join(home, dir, "notes.md"));
    refused("notes.md", call("read", { path: "notes.md" }), "denied", { cwd: join(home, dir) });
  }
  // A link from outside into a chat's folder is still judged on the whole of where it leads.
  const shop = join(home, "token-shop");
  symlinkSync(join(shop, "docs"), join(home, "plans"));
  refused(join(home, "plans/plan.md"), call("read", { path: join(home, "plans/plan.md") }), "denied", { cwd: shop });
  const f = put(join(cwd, "keys.md"), "one\napi_key = abc\ntwo");
  assert.deepEqual(open(f, call("read", { path: f })), { ok: true, file: { path: f, text: "one\n[hidden]\ntwo" } });
});

test("a link never leads out to a file the chat didn't use, whether that file is there or not", () => {
  const outside = put(join(home, "private/diary.md"));
  const link = (at: string, to: string) => (mkdirSync(dirname(at), { recursive: true }), symlinkSync(to, at), at);
  const cases = [
    link(join(cwd, "l1.md"), outside),
    link(join(cwd, "l2.md"), join(home, "private/not-there.md")),
    join(link(join(cwd, "ldir"), join(home, "private")), "diary.md"),
    join(cwd, "ldir/not-there.md"),
    join(link(join(cwd, "lgone"), join(home, "nowhere")), "a.md"),
    link(join(home, "l3.md"), outside),
  ];
  for (const f of cases) refused(f, call("read", { path: f }), "link");
  // The chat used the target too, or it stays in the chat's folder: fine.
  assert.equal(open(cases[0]!, [...call("read", { path: cases[0] }), ...call("read", { path: outside })]).ok, true);
  put(join(cwd, "real.md"));
  assert.equal(open(link(join(cwd, "in.md"), join(cwd, "real.md")), call("read", { path: "in.md" })).ok, true);
  // A folder reached through a link outside the chat's folder is named by the path itself.
  link(join(home, "docs-link"), join(home, "private"));
  assert.equal(open(join(home, "docs-link/diary.md"), call("read", { path: join(home, "docs-link/diary.md") })).ok, true);
  // To a secret, or to something that is no document, inside the folder or named beside it.
  const secret = put(join(cwd, "secrets/s.md"));
  refused(link(join(cwd, "l4.md"), secret), [...call("read", { path: "l4.md" }), ...call("read", { path: secret })], "denied");
  put(join(cwd, "conf.json"), "{}");
  refused(link(join(cwd, "l5.md"), join(cwd, "conf.json")), call("read", { path: "l5.md" }), "link");
  linkSync(outside, join(cwd, "hard.md"));
  refused(join(cwd, "hard.md"), call("read", { path: "hard.md" }), "link");
});

test("what isn't an ordinary text file of up to 1 MB, checked on the open file", () => {
  const f = (name: string, text?: string | Buffer) => put(join(cwd, "kinds", name), text);
  const tried = (name: string, why: keyof typeof REFUSED, deps?: SessionFileDeps) => refused(join(cwd, "kinds", name), call("read", { path: `kinds/${name}` }), why, deps);
  f("a.pdf");
  tried("a.pdf", "kind");
  mkdirSync(join(cwd, "kinds/dir.md"));
  tried("dir.md", "notFile");
  tried("gone.md", "gone");
  f("bin.txt", Buffer.from([65, 0, 66]));
  tried("bin.txt", "binary");
  f("late.txt", Buffer.concat([Buffer.alloc(9000, 65), Buffer.from([0])]));
  tried("late.txt", "binary");
  f("full.txt", "x".repeat(1024 * 1024));
  assert.equal(open(join(cwd, "kinds/full.txt"), call("read", { path: "kinds/full.txt" })).ok, true, "exactly 1 MB");
  tried("full.txt", "tooBig", { beforeOpen: () => appendFileSync(join(cwd, "kinds/full.txt"), "y") });
  f("swap.md");
  tried("swap.md", "link", { beforeOpen: () => (renameSync(join(cwd, "kinds/swap.md"), join(cwd, "kinds/was.md")), symlinkSync("/etc/hostname", join(cwd, "kinds/swap.md"))) });
  refused("/dev/null.md", call("read", { path: "/dev/null.md" }), "gone");
});

test("a path that isn't whole, a session on another machine, a session with no folder", () => {
  const read = call("read", { path: "docs/a.md" });
  for (const p of [`${cwd}/x/../docs/a.md`, "../a.md", "a\0.md", "", "~bob/a.md"]) refused(p, read, "path");
  refused("docs/a.md", read, "folder", { cwd: null });
  refused("docs/a.md", read, "folder", { cwd: "relative" });
  refused("docs/a.md", read, "remote", { cwd: targetDir("box", "/srv/app") });
});
