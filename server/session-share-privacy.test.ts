// Run: pnpm exec tsx --test server/session-share-privacy.test.ts. §app.session-share/never: a unique
// marker is planted in every field a session share must never carry (thinking, tool calls and their
// arguments, tool results and their details, `!` commands, system and custom messages, subagent
// reports, compactions and branch summaries, model ids and usage costs, the session id, path and
// cwd, the home directory, /tmp and attachment paths, a known secret and a secret-shaped string, a
// non-raster image, an abandoned branch, what came after a snapshot's cut, a wake nudge and a link
// partner's message), each first shown to be really in the operator's own transcript (the positive
// control), then asserted absent from the view (both modes, every page), every image the route
// serves, and, through the share listener, the shell, every /api/s answer and the socket frames.
// §app.session-share/slice: a slice's text, image and vis source before its start, what came after
// its end, and every entry id never reach a recipient, in either mode. A throwaway
// PI_CODING_AGENT_DIR in the OS temp dir, deleted after; no model is called.
// The share listener's answers (the shell, /api/s, the socket frames) and the text work's CPU time are session-share-privacy.integration.test.ts.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, test } from "node:test";
import type { SessionShareView } from "../shared/session-share";
import { formatLinkMessage } from "../shared/link-message";
import { SESSION_SHARE_DESIGN_KINDS, type SessionShareLookbook } from "../shared/session-share";
import { designPageDoc, designShellDoc, designStreamDoc } from "../src/lib/design-frame";
import { LB, LB_AFTER_CUT, LB_OTHER_SESSION_ID, LB_RUN, LB_SESSION_ID, LB_SHOWN, writeLookbookChat } from "./session-share-lookbook.test.helper";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-session-share-leak-")));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
mkdirSync(join(root, "agent", "sessions"), { recursive: true });
/** A secret the server knows by value (a secret-named variable), before the redactor first reads. */
process.env.MK_SHARE_API_KEY = "mkSecretValue-q7x-4f9a2c71be";

/** A stub share page: the shell must carry nothing of the session either. */
process.env.SOVA_SHARE_DIST = join(root, "dist-share");
mkdirSync(process.env.SOVA_SHARE_DIST, { recursive: true });
writeFileSync(join(process.env.SOVA_SHARE_DIST, "index.html"), "<!doctype html><title>Shared</title>");

const { sessionShareView, sessionShareImage, sessionShareDesign, currentLeaf, resetShareViewCache, SESSION_SHARE_TEXT_MAX, SESSION_SHARE_TEXT_CEILING, cutAtToken, withoutImagePaths } = await import("./session-share-view");
const { normalizeEntries, toolContents } = await import("./transcript");
const { parseLines } = await import("./harness/pi/reader");

after(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Every marker, by the field it sits in. Each is unique and in no ordinary word. */
const M = {
  thinking: "MK-THINK-q7x",
  thinkingSig: "MK-THINKSIG-q7x",
  toolName: "mk_tool_q7x",
  toolArg: "MK-TOOLARG-q7x",
  toolOut: "MK-TOOLOUT-q7x",
  toolDetails: "MK-TOOLDETAILS-q7x",
  // A card of differences: the workers it names for a change.
  fixWorker: "MK-FIXWORKER-q7x",
  fixChecker: "MK-FIXCHECKER-q7x",
  bashCmd: "MK-BASHCMD-q7x",
  bashOut: "MK-BASHOUT-q7x",
  // A `!!` command stopped by its chat's close, its output cut (§chat.shell-mode/card): every field its row carries.
  bashPrivateCmd: "MK-BASHPRIVCMD-q7x",
  bashPrivateOut: "MK-BASHPRIVOUT-q7x",
  bashFullPath: "MK-BASHFULLPATH-q7x",
  system: "MK-SYSTEM-q7x",
  // pi 0.86+'s system entry: the prompt in named sections, whole tool declarations (§app.baton/told).
  systemPreamble: "MK-PREAMBLE-q7x",
  systemToolName: "mk_systool_q7x",
  systemToolDescription: "MK-SYSTOOLDESC-q7x",
  customMsg: "MK-CUSTOMMSG-q7x",
  report: "MK-REPORT-q7x",
  custom: "MK-CUSTOM-q7x",
  compaction: "MK-COMPACT-q7x",
  branchSummary: "MK-BRANCHSUM-q7x",
  provider: "mkprov-q7x",
  model: "mk-model-q7x",
  cost: "0.987654321",
  sessionName: "MK-SESSIONNAME-q7x",
  label: "MK-LABEL-q7x",
  abandoned: "MK-ABANDONED-q7x",
  afterCut: "MK-AFTERCUT-q7x",
  wake: "MK-WAKE-q7x",
  link: "MK-LINKMSG-q7x",
  svg: "MK-SVG-q7x",
  errorMessage: "MK-ERRMSG-q7x",
  tmpPath: "/tmp/pi-clipboard-0f8e1c7a-3b2d-4e5f-9a6b-7c8d9e0f1a2b.png",
  attachmentPath: join(root, "agent", "sova", "attachments", "mk-sess-q7x", "sova-11111111-2222-4333-8444-555555555555.png"),
  secret: process.env.MK_SHARE_API_KEY,
  secretShape: "sk-ant-api03-MKq7x0123456789abcdef",
  bearer: "mkBearerq7x0123456789",
  // Image paths in code: inline, in an ordinary fence, in a vis drawing's source.
  tmpInline: "/tmp/pi-clipboard-aaaaaaaa-3b2d-4e5f-9a6b-7c8d9e0f1a2b.png",
  fencePath: join(root, "agent", "sova", "attachments", "mk-sess-q7x", "sova-66666666-2222-4333-8444-555555555555.png"),
  visPath: "/tmp/pi-clipboard-bbbbbbbb-3b2d-4e5f-9a6b-7c8d9e0f1a2b.png",
  // An entry's timestamp as written: one no time at all, one a time with a tail.
  tsMarker: "MK-TS-q7x",
  tsBad: "2026-09-30T00:00:09.000Z MK-BADTS-q7x",
  // Image paths that cross an item's size cap: no cut may leave a prefix the scrubber can't see.
  capTmp: "MKCAPTMP-q7x",
  capAttachment: "MKCAPATT-q7x",
} as const;

const SESSION_ID = "0199aaaa-bbbb-7ccc-8ddd-q7xsessionid";
const home = homedir();
const cwd = join(home, "code", "mk-project-q7x");
const sessionPath = join(root, "agent", "sessions", `2026-09-30T00-00-00-000Z_${SESSION_ID}.jsonl`);
/** A 1×1 PNG. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** A non-raster image block: never counted, never served. */
const SVG_B64 = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><text>${M.svg}</text></svg>`).toString("base64");
/** Where each marker sits in the file and the transcript (the svg one only base64-encoded). */
const planted = (field: string, mark: string) => (field === "svg" ? SVG_B64 : mark);

const lines: Record<string, unknown>[] = [{ type: "session", version: 3, id: SESSION_ID, timestamp: "2026-09-30T00:00:00.000Z", cwd }];
let seq = 0;
let last: string | null = null;
const at = () => new Date(Date.UTC(2026, 8, 30, 0, 0, ++seq)).toISOString();
/** Append an entry parented on the last one (or on `parent`). Returns its id. */
const add = (entry: Record<string, unknown>, parent: string | null = last): string => {
  const id = `e${String(++seq).padStart(3, "0")}`;
  lines.push({ id, parentId: parent, timestamp: at(), ...entry });
  last = id;
  return id;
};
const user = (content: unknown) => add({ type: "message", message: { role: "user", content, timestamp: seq } });
const assistant = (content: unknown[], extra: Record<string, unknown> = {}) =>
  add({
    type: "message",
    message: {
      role: "assistant",
      content,
      provider: M.provider,
      model: M.model,
      api: "anthropic-messages",
      usage: { input: 10, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 30, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: Number(M.cost) } },
      stopReason: "stop",
      timestamp: seq,
      ...extra,
    },
  });

add({ type: "model_change", provider: M.provider, modelId: M.model });
add({ type: "thinking_level_change", thinkingLevel: "high" });
add({ type: "session_info", name: M.sessionName });
user([
  { type: "text", text: `VISIBLE-USER look at ${cwd}/src/app.ts and ${home}/notes.txt, key ${M.secret}, ${M.secretShape}, Authorization: Bearer ${M.bearer}\n\n${M.tmpPath} ${M.attachmentPath}` },
  { type: "image", data: PNG.toString("base64"), mimeType: "image/png" },
  { type: "image", data: SVG_B64, mimeType: "image/svg+xml" },
]);
const fork = assistant([
  { type: "thinking", thinking: M.thinking, thinkingSignature: M.thinkingSig },
  { type: "text", text: "VISIBLE-REPLY here is a drawing:\n\n```vis\n{\"kind\":\"steps\",\"steps\":[\"one\",\"two\"]}\n```" },
  { type: "toolCall", id: "call_1", name: M.toolName, arguments: { path: `${cwd}/x`, note: M.toolArg } },
]);
// An abandoned branch: a rewind left it behind.
add({ type: "message", message: { role: "user", content: [{ type: "text", text: M.abandoned }], timestamp: seq } }, fork);
last = fork;
add({ type: "message", message: { role: "toolResult", toolCallId: "call_1", toolName: M.toolName, content: [{ type: "text", text: M.toolOut }], details: { note: M.toolDetails }, isError: false, timestamp: seq } });
const FIXED = "2026-09-30T00:00:01.000Z";
add({ type: "message", message: { role: "toolResult", toolCallId: "call_2", toolName: "align", content: [{ type: "text", text: "Recorded." }], isError: false, timestamp: seq, details: { v: 1, changes: [{ kind: "edited", ids: ["q1"] }], line: "q1 edited", doc: {
  id: "al_1", title: "1 place where this work differs from what you agreed", summary: "s", findings: [], approach: [], rejected: [], phase: "open", differences: { draft: "views" }, next: { f: 0, a: 0, x: 0, q: 1 }, rev: 2, createdAt: FIXED, updatedAt: FIXED,
  questions: [{ id: "q1", topic: "t", ask: "a?", spec: "§app.page/export", recommendation: { choice: "c", why: "w" }, decision: { id: "dec_1", text: "Change it", ask: "a?", basis: "stated", recordedBy: "agent", at: FIXED },
    fix: { decision: "dec_1", step: "matches", at: FIXED, fixedAt: FIXED, worker: M.fixWorker, checker: M.fixChecker } }] } } } });
add({ type: "message", message: { role: "bashExecution", command: `echo ${M.bashCmd}`, output: M.bashOut, exitCode: 0, cancelled: false, truncated: false, timestamp: seq } });
const closedBash = add({ type: "message", message: { role: "bashExecution", command: `echo ${M.bashPrivateCmd}`, output: M.bashPrivateOut, cancelled: true, truncated: true, fullOutputPath: `/var/pi-bash-${M.bashFullPath}.log`, excludeFromContext: true, timestamp: seq } });
add({ type: "custom", customType: "sova-shell-closed", data: { targetId: closedBash } });
add({ type: "message", message: { role: "system", content: [{ type: "text", text: M.system }], timestamp: seq } });
add({ type: "message", message: { role: "system", content: "", sections: { preamble: M.systemPreamble, cwd: "<cwd>(none)</cwd>" }, toolsAdded: [{ name: M.systemToolName, description: M.systemToolDescription, parameters: { type: "object" } }], toolsRemoved: [{ name: "read_link" }], timestamp: seq } });
add({ type: "custom_message", customType: "mk-ext", content: M.customMsg, display: true });
add({ type: "custom_message", customType: "subagent-report", content: `Report\n${M.report}`, display: true });
add({ type: "custom", customType: "worktrees", data: { note: M.custom } });
add({ type: "label", targetId: fork, label: M.label });
add({ type: "compaction", summary: M.compaction, firstKeptEntryId: fork, tokensBefore: 1234 });
add({ type: "branch_summary", fromId: fork, summary: M.branchSummary });
user([{ type: "text", text: formatLinkMessage({ linkId: "lk_0123456789abcdef", messageId: "lm_0123456789abcdef", fromTitle: "Partner", fromHost: "desk", fromSessionId: "0199-partner", text: M.link }) }]);
user([{ type: "text", text: `[wake_nudge n1] Scheduled wakeup fired (set 4m ago).\nReason: ${M.wake}\nContinue.` }]);
assistant([{ type: "text", text: "VISIBLE-SECOND reply" }], { stopReason: "error", errorMessage: M.errorMessage });
add({
  type: "message",
  timestamp: M.tsBad,
  message: {
    role: "assistant",
    content: [
      {
        type: "text",
        text: `VISIBLE-CODE see \`${M.tmpInline}\` and \`const kept = 1\`:\n\n\`\`\`sh\nfencedCodeKept ${M.fencePath}\n\`\`\`\n\n\`\`\`vis\n{"kind":"steps","steps":["${M.visPath}","visStepKept"]}\n\`\`\``,
      },
    ],
    stopReason: "stop",
    timestamp: seq,
  },
});
/** `path` placed so the item's cap falls inside it (its first `into` characters before the cap). */
const across = (path: string, into: number) => `${"w ".repeat((SESSION_SHARE_TEXT_MAX - into) / 2)}${path} tail`;
assistant([{ type: "text", text: across(`/tmp/${M.capTmp}-private-image.png`, 20) }]);
assistant([{ type: "text", text: across(`/${M.capAttachment}/sova/attachments/mk-sess-q7x/x.png`, 22) }]);
const cut = add({ type: "message", timestamp: M.tsMarker, message: { role: "user", content: [{ type: "text", text: "VISIBLE-LAST before the cut" }], timestamp: seq } });
assistant([{ type: "text", text: `Later: ${M.afterCut}` }]);
// A malformed record with no id (damaged or foreign-written): it must never widen the branch.
lines.push({ type: "custom", customType: "mk-noid", timestamp: at(), data: {} });
writeFileSync(sessionPath, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);

const src = (mode: "snapshot" | "live") => ({ sessionPath, cutEntryId: mode === "snapshot" ? cut : null, from: null, title: `A title with ${M.secret}`, sharedAt: "2026-09-30T01:00:00.000Z", mode });

/** Every page of a view, oldest first. */
async function everyPage(mode: "snapshot" | "live"): Promise<SessionShareView[]> {
  const out: SessionShareView[] = [];
  let before: number | undefined;
  do {
    const v = await sessionShareView(src(mode), before === undefined ? {} : { before });
    assert.ok(v, `${mode} view`);
    out.unshift(v);
    before = v.before;
  } while (before !== undefined);
  return out;
}

/** Every key a recipient's view may carry; a Lookbook adds only its letter, names and finished versions. */
const VIEW_KEYS = ["title", "sharedAt", "mode", "through", "items", "before", "images", "kind", "n", "text", "at", "mime", "lineage", "lookbooks", "id", "after", "designs", "label", "style", "layout", "modelName", "versions", "views"];

/** What must never leave the host, beyond the markers. */
const never = (): string[] => [SVG_B64, SESSION_ID, sessionPath, cwd, home, root, "thinking", "toolCall", "mimeType\":\"image/svg"];

describe("nothing private reaches a session share (§app.session-share/never)", () => {
  test("positive control: every marker is in the operator's own transcript or the session file", () => {
    const file = readFileSync(sessionPath, "utf8");
    // The operator's transcript: its rows, and every tool card's content as opening it loads it
    // (§chat.transcript/slim-rows).
    const rows = normalizeEntries(parseLines(file));
    const transcript = JSON.stringify([rows, toolContents(rows, rows.map((r) => r.id))]);
    for (const [field, m] of Object.entries(M)) {
      const mark = planted(field, m);
      assert.ok(file.includes(mark) || file.includes(JSON.stringify(mark).slice(1, -1)), `${field} was planted`);
      // A role:"system" message and extension state (`custom`) render no row of the operator's, and a
      // reasoning signature never reaches the operator's browser either (§chat.transcript/slim-rows);
      // the file holds them.
      if (!["system", "systemPreamble", "systemToolName", "systemToolDescription", "custom", "thinkingSig"].includes(field)) assert.ok(transcript.includes(mark), `${field} is in the operator's transcript`);
    }
    for (const s of [SESSION_ID, cwd, home]) assert.ok(file.includes(s), `${s} is in the session file`);
  });

  test("the view carries the conversation: user text, reply text with its vis fence, the raster image", async () => {
    for (const mode of ["snapshot", "live"] as const) {
      const body = JSON.stringify(await everyPage(mode));
      for (const seen of ["VISIBLE-USER", "VISIBLE-REPLY", "```vis", "VISIBLE-SECOND", "VISIBLE-LAST", "src/app.ts", "~/notes.txt", "[redacted]", "VISIBLE-CODE", "`const kept = 1`", "fencedCodeKept", "visStepKept"]) assert.ok(body.includes(seen), `${mode}: ${seen} shows`);
      const v = (await everyPage(mode)).at(-1)!;
      assert.equal(v.images, 1, `${mode}: only the raster image is counted`);
      assert.deepEqual(v.items[0]!.images, [{ n: 0, mime: "image/png" }]);
    }
    assert.ok(JSON.stringify(await everyPage("live")).includes(M.afterCut), "control: live mode shows what came after the cut");
  });

  test("no marker, id, path or excluded key in any page of either mode", async () => {
    for (const mode of ["snapshot", "live"] as const) {
      const pages = await everyPage(mode);
      for (const page of pages) {
        const body = JSON.stringify(page);
        for (const [field, mark] of Object.entries(M)) {
          if (mode === "live" && field === "afterCut") continue;
          assert.ok(!body.includes(mark), `${mode}: ${field} leaked`);
        }
        for (const s of never()) assert.ok(!body.includes(s), `${mode}: ${s} leaked`);
        const keys = new Set([...body.matchAll(/"([A-Za-z]+)":/g)].map((m) => m[1]!));
        for (const k of keys) assert.ok(VIEW_KEYS.includes(k), `${mode}: unexpected key ${k}`);
      }
    }
  });

  test("the image route serves only the raster image, byte for byte", async () => {
    for (const mode of ["snapshot", "live"] as const) {
      const img = await sessionShareImage(src(mode), 0);
      assert.deepEqual(img, { mime: "image/png", bytes: PNG });
      for (const n of [1, 2, -1, 0.5, Number.NaN]) assert.equal(await sessionShareImage(src(mode), n), null, `${mode}: image ${n}`);
    }
  });

  test("a gone file or a cut no longer in it reads as nothing", async () => {
    assert.equal(await sessionShareView({ ...src("snapshot"), cutEntryId: "e-not-there" }), null);
    assert.equal(await sessionShareView({ ...src("live"), sessionPath: join(root, "nope.jsonl") }), null);
    resetShareViewCache();
    assert.deepEqual(await currentLeaf(sessionPath), { entryId: last, at: lines.find((l) => l.id === last)!.timestamp });
  });

  test("times go out only as canonical ISO times; a bad one is left out", async () => {
    for (const mode of ["snapshot", "live"] as const)
      for (const page of await everyPage(mode)) {
        const times = [page.through, ...page.items.map((i) => i.at)].filter((t) => t !== undefined && t !== null);
        for (const t of times) assert.equal(new Date(Date.parse(t!)).toISOString(), t, `${mode}: ${t}`);
        const code = page.items.find((i) => i.text.includes("VISIBLE-CODE"));
        if (code) assert.equal(code.at, undefined, `${mode}: a time with a tail is no time`);
      }
    const snap = (await everyPage("snapshot")).at(-1)!;
    assert.equal(snap.items.at(-1)!.at, undefined, "the cut's marker time is left out");
    assert.ok(snap.through && snap.through < "2026-09-30T00:01:00.000Z", "through is the newest valid time up to the cut");
  });

  test("the branch is chosen strictly: a broken chain reads as nothing, a genuine legacy file is linear", async () => {
    const write = (name: string, rows: Record<string, unknown>[]) => {
      const p = join(root, name);
      writeFileSync(p, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
      return p;
    };
    const msg = (role: string, text: string) => ({ type: "message", message: { role, content: [{ type: "text", text }] } });
    const forked = [lines[0]!, { id: "a", parentId: null, ...msg("user", "VISIBLE") }, { id: "x", parentId: "a", ...msg("user", M.abandoned) }, { id: "b", parentId: "a", ...msg("assistant", "VISIBLE_REPLY") }];
    for (const rows of [forked, [...forked, { type: "custom", customType: "mk-noid" }], [...forked.slice(0, 2), { type: "custom", customType: "mk-noid" }, ...forked.slice(2)]]) {
      const p = write("forked.jsonl", rows);
      resetShareViewCache();
      assert.deepEqual((await sessionShareView({ ...src("live"), sessionPath: p }))?.items.map((i) => i.text), ["VISIBLE", "VISIBLE_REPLY"], "Follow live: an id-less record never widens the branch");
    }
    const broken = write("broken.jsonl", [lines[0]!, { id: "a", parentId: null, ...msg("user", "hi") }, { id: "b", parentId: "missing", ...msg("assistant", "orphan") }]);
    assert.equal(await sessionShareView({ ...src("live"), sessionPath: broken }), null, "the leaf's chain doesn't reach the root");
    assert.equal(await currentLeaf(broken), null);
    const legacy = write("legacy.jsonl", [{ type: "session", id: "old", timestamp: "2024-01-01T00:00:00.000Z", cwd }, msg("user", "legacy-one"), msg("assistant", "legacy-two")]);
    const v = await sessionShareView({ ...src("live"), sessionPath: legacy });
    assert.deepEqual(v?.items.map((i) => i.text), ["legacy-one", "legacy-two"]);
    const mixedV1 = write("mixed-v1.jsonl", [{ type: "session", id: "old", cwd }, msg("user", "one"), { id: "x", parentId: null, ...msg("assistant", "two") }]);
    assert.deepEqual((await sessionShareView({ ...src("live"), sessionPath: mixedV1 }))?.items.map((i) => i.text), ["two"], "id-less records are ignored once any entry has an id");
  });
});

describe("the view's text work is linear: no recipient can make a read burn CPU", () => {
  // The adversarial reads, unmeasured: each reads, caps every item and leaves the scrubber; their
  // CPU time is session-share-privacy.integration.test.ts.
  const MB = 1024 * 1024;
  // Backtick runs of every length up to ~1400, none closed: a quadratic code-span matcher's worst case.
  const ticks = Array.from({ length: 1400 }, (_, i) => `${"`".repeat(i + 1)}a`).join("");
  const cases: [string, string][] = [
    ["one unbroken token", "x".repeat(MB)],
    ["path segments with the attachments tail at the end", `${"/a".repeat(MB / 2)}/sova/attachments/`],
    ["the attachments tail over and over", "/sova/attachments/".repeat(Math.floor(MB / 18))],
    ["a /tmp name that never ends in an image", `/tmp/${"a".repeat(MB)}`],
    ["/tmp/ over and over", "/tmp/".repeat(Math.floor(MB / 5))],
    ["unclosed backtick runs with a /tmp path", `/tmp/x.png ${ticks}`],
  ];
  for (const [name, text] of cases)
    test(`${name} (${Math.round(text.length / 1024)} KB) reads, capped, and the scrubber returns`, async () => {
      const p = join(root, "big.jsonl");
      const rows = [
        { type: "session", version: 3, id: "big", cwd },
        { id: "a", parentId: null, type: "message", message: { role: "user", content: [{ type: "text", text }] } },
        { id: "b", parentId: "a", type: "message", message: { role: "assistant", content: [{ type: "text", text }] } },
      ];
      writeFileSync(p, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
      resetShareViewCache();
      const v = await sessionShareView({ ...src("live"), sessionPath: p });
      assert.ok(v, "it reads (an item that is only a path is left out)");
      for (const it of v.items) assert.ok(it.text.length <= SESSION_SHARE_TEXT_MAX + 1, "each item's text is capped");
      // The scrubber itself, under no cap.
      assert.equal(typeof withoutImagePaths(text), "string");
    });

  test("a path crossing the read ceiling leaves nothing, even when the scrub shrinks the text below the cap", async () => {
    const filler = "/tmp/p.png ".repeat(Math.ceil(SESSION_SHARE_TEXT_CEILING / 11));
    const text = `${filler.slice(0, SESSION_SHARE_TEXT_CEILING - 12)}/tmp/MKCEIL-q7x-private.png and more`;
    const p = join(root, "ceiling.jsonl");
    const rows = [{ type: "session", version: 3, id: "c", cwd }, { id: "a", parentId: null, type: "message", message: { role: "assistant", content: [{ type: "text", text }] } }];
    writeFileSync(p, `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`);
    resetShareViewCache();
    const body = JSON.stringify(await sessionShareView({ ...src("live"), sessionPath: p }));
    assert.ok(!body.includes("MKCEIL"), body.slice(-200));
    assert.equal(cutAtToken("keep /tmp/MKCUT-q7x.png", 15), "keep…");
    assert.equal(cutAtToken(`${"a".repeat(20)}`, 10), "…", "a token longer than the cut goes whole");
  });

  test("the scrubber still finds every path: prose removed, code and vis source stood in for", () => {
    assert.equal(withoutImagePaths("see /tmp/pi-clipboard-0f8e1c7a-3b2d-4e5f-9a6b-7c8d9e0f1a2b.png now"), "see now");
    assert.equal(withoutImagePaths("`/tmp/a.png` and (~/.pi/agent/sova/attachments/s1/x.png)"), "`[image]` and ([image])");
    assert.equal(withoutImagePaths('{"s":["/x/sova/attachments/s/y.png","kept"]}'), '{"s":["[image]","kept"]}');
    assert.equal(withoutImagePaths("docs/tmp/notes.md and /tmp/notes.txt stay"), "docs/tmp/notes.md and /tmp/notes.txt stay");
    assert.equal(withoutImagePaths("x sova-11111111-2222-4333-8444-555555555555.png"), "x [image]");
  });
});

describe("the view's code builds field by field", () => {
  const text = readFileSync(resolve(import.meta.dirname, "session-share-view.ts"), "utf8");
  test("never spreads an entry, a message or a block, and never uses the transcript's row builder", () => {
    assert.doesNotMatch(text, /\.\.\.(e|m|b|entry|message|block|msg|content)\b(?![.(\[])/);
    assert.doesNotMatch(text, /\bnormalizeEntr(y|ies)\b|\.raw\b/);
  });
});

describe("a share's Lookbooks: letter, style, layout, model name and finished versions, nothing else (§app.session-share/lookbook, /never)", async () => {
  // A chat with a Lookbook (server/session-share-lookbook.test.helper.ts): a marker in every field
  // of its runs, designs, Creative Director, history and page assets; a removed design, a failed
  // one, a stopped one with a still, one being refined (its page being written), a run on an
  // abandoned branch, one after the snapshot's cut, one no card names, and another chat whose store
  // reuses the run id and label A.
  const fx = writeLookbookChat(join(root, "agent"));
  const { viewOf, readStill, pendingPage } = await import("./design/store");
  const { readHistory } = await import("./design/history");
  const { readAssets } = await import("./design/assets");
  const lbSrc = (mode: "snapshot" | "live", from: string | null = null) => ({ sessionPath: fx.sessionPath, sessionId: LB_SESSION_ID, cutEntryId: mode === "snapshot" ? fx.cut : null, from, title: "Lookbook", sharedAt: "2026-09-30T01:00:00.000Z", mode });
  /** Every page of a view (the Lookbooks ride on each), oldest first. */
  const pagesOf = async (mode: "snapshot" | "live", from: string | null = null): Promise<SessionShareView[]> => {
    const out: SessionShareView[] = [];
    let before: number | undefined;
    do {
      const v = await sessionShareView(lbSrc(mode, from), before === undefined ? {} : { before });
      assert.ok(v, `${mode} view`);
      out.unshift(v);
      before = v.before;
    } while (before !== undefined);
    return out;
  };
  /** The documents a recipient could ask for: every label of either chat, every version up to 5, every kind. */
  const everyDocument = async (mode: "snapshot" | "live"): Promise<[string, string | null][]> => {
    const out: [string, string | null][] = [];
    for (const label of ["A", "B", "C", "D", "E", "F", "G", "H", "I", "Z", "a", "", "../A"])
      for (const n of [0, 1, 2, 3, 4, 5, -1, 1.5])
        for (const kind of [...SESSION_SHARE_DESIGN_KINDS, "raw" as never]) out.push([`${mode} ${label}/${n}/${kind}`, await sessionShareDesign(lbSrc(mode), label, n, kind)]);
    return out;
  };
  const barred = (mode: "snapshot" | "live"): [string, string][] => [...Object.entries(LB), ...(mode === "snapshot" ? Object.entries(LB_AFTER_CUT) : [])];
  const lbNever = [LB_SESSION_ID, LB_OTHER_SESSION_ID, LB_RUN, "run_mkq7x", fx.sessionPath, join(root, "agent", "design"), '"status"', '"removed"', '"usage"', '"cost"', '"coordinator"', '"brief"'];
  const iso = (s: number) => new Date(Date.UTC(2026, 8, 30, 0, 0, s)).toISOString();
  const version = (n: number, s: number) => ({ n, at: iso(s), views: ["Pricing"] });
  const shared = (mode: "snapshot" | "live"): SessionShareLookbook => ({
    id: "lb1",
    after: 0,
    designs: [
      { label: "A", style: LB_SHOWN.A.style, layout: LB_SHOWN.A.layout, modelName: LB_SHOWN.A.modelName, versions: [version(1, 5), version(2, 8), ...(mode === "live" ? [version(3, 20)] : [])] },
      { label: "B", style: LB_SHOWN.B.style, modelName: LB_SHOWN.B.modelName, versions: [version(1, 6)] },
    ],
  });

  test("positive control: every marker is in the chat's own files, and the operator's own design view carries the run's and designs' fields", () => {
    const files = [fx.sessionPath, ...["state.json", "history.json", "assets/catalogue.json", "C/v1.html", "E/still1.html", "F/v1.html", "H/v1.html"].map((f) => join(root, "agent", "design", LB_SESSION_ID, f)), ...["state.json", "A/v1.html"].map((f) => join(root, "agent", "design", LB_OTHER_SESSION_ID, f))];
    const disk = files.map((f) => readFileSync(f, "utf8")).join("\n") + Object.values(fx.pages).flatMap((p) => Object.values(p)).join("\n");
    for (const [field, mark] of [...Object.entries(LB), ...Object.entries(LB_AFTER_CUT)]) assert.ok(disk.includes(mark), `${field} was planted`);
    const own = JSON.stringify([viewOf(LB_SESSION_ID), readHistory(LB_SESSION_ID), readAssets(LB_SESSION_ID), readStill(LB_SESSION_ID, "E", 1), pendingPage(LB_SESSION_ID, "B")]);
    for (const field of ["setupBrief", "modelRef", "briefPrompt", "runError", "coordinatorCard", "designSession", "designFile", "designError", "designFix", "deliveryError", "deliveryText", "deliveryImage", "cost", "versionNote", "historyText", "captureUrl", "assetNote", "pending", "still", "removedStyle"] as const) assert.ok(own.includes(LB[field]), `${field} is in the operator's own view`);
  });

  test("the view carries exactly the shared run's shown designs, after the item its card follows; Follow live adds the version and the run after the cut", async () => {
    const snap = await pagesOf("snapshot");
    for (const page of snap) assert.deepEqual(page.lookbooks, [shared("snapshot")], "snapshot: A v1–v2 and B v1, by label");
    assert.equal(snap.at(-1)!.items[0]!.text, "VISIBLE-LB-ASK make me a lookbook", "after: 0 is the ask its card follows");
    const live = (await pagesOf("live")).at(-1)!;
    assert.deepEqual(live.lookbooks, [shared("live"), { id: "lb2", after: 2, designs: [{ label: "G", style: LB_AFTER_CUT.runAfterCutStyle, modelName: "Mk After Model", versions: [version(1, 27)] }] }]);
    assert.equal(live.items[2]!.text, "VISIBLE-LB-CUT before the cut");
    assert.deepEqual(live.items.map((i) => i.n), [0, 1, 2, 3], "items are never renumbered");
    // Without the session's id (an older share's source), none.
    assert.deepEqual((await sessionShareView({ ...lbSrc("live"), sessionId: undefined }))!.lookbooks ?? [], []);
  });

  test("a slice shows a Lookbook only when its card is inside it", async () => {
    assert.deepEqual((await pagesOf("snapshot", fx.beforeCard)).at(-1)!.lookbooks, [shared("snapshot")], "from the ask: its card is in");
    for (const mode of ["snapshot", "live"] as const) {
      const v = (await pagesOf(mode, fx.afterCard)).at(-1)!;
      assert.ok(!(v.lookbooks ?? []).some((lb) => lb.designs.some((d) => d.label === "A" || d.label === "B")), `${mode}: from the reply after the card, the shared run is left out`);
      for (const kind of SESSION_SHARE_DESIGN_KINDS) assert.equal(await sessionShareDesign(lbSrc(mode, fx.afterCard), "A", 1, kind), null, `${mode}: no A/1 ${kind} from a slice without its card`);
    }
  });

  test("no marker, id, path or excluded field in any page of either mode", async () => {
    for (const mode of ["snapshot", "live"] as const)
      for (const page of await pagesOf(mode)) {
        const body = JSON.stringify(page);
        for (const [field, mark] of barred(mode)) assert.ok(!body.includes(mark), `${mode}: ${field} leaked`);
        for (const x of lbNever) assert.ok(!body.includes(x), `${mode}: ${x} leaked`);
        for (const k of new Set([...body.matchAll(/"([A-Za-z]+)":/g)].map((m) => m[1]!))) assert.ok(VIEW_KEYS.includes(k), `${mode}: unexpected key ${k}`);
      }
  });

  test("documents: only a shown version, whole; never a removed, failed, stopped, abandoned, unanchored, other chat's, later or unfinished page", async () => {
    // The page as served: the author's text with the known secret redacted and nothing else changed (a
    // whole inlined font, an inline script and SVG included), in the app's wall for its kind.
    const expected = (html: string, kind: string) => {
      const text = html.split(LB.pageSecret).join("[redacted]");
      return kind === "page" ? designShellDoc(designPageDoc(text, { motion: true }), { share: true }) : kind === "tile" ? designShellDoc(designPageDoc(text, { motion: false }), { share: true }) : designStreamDoc(text);
    };
    for (const mode of ["snapshot", "live"] as const) {
      const docs = await everyDocument(mode);
      const served = docs.filter(([, d]) => d !== null).map(([k]) => k);
      const shown = [...LB_SHOWN.A[mode].map((n) => `A/${n}`), ...LB_SHOWN.B[mode].map((n) => `B/${n}`), ...(mode === "live" ? ["G/1"] : [])];
      assert.deepEqual(served, shown.flatMap((lv) => SESSION_SHARE_DESIGN_KINDS.map((k) => `${mode} ${lv}/${k}`)), `${mode}: exactly the shown versions, every kind`);
      for (const [key, doc] of docs) {
        if (doc === null) continue;
        const [label, n, kind] = key.split(" ")[1]!.split("/");
        assert.equal(doc, expected(fx.pages[label!]![Number(n)]!, kind!), `${key} is its page, whole`);
        for (const [field, mark] of barred(mode)) assert.ok(!doc.includes(mark), `${key}: ${field} leaked`);
        for (const x of lbNever) assert.ok(!doc.includes(x), `${key}: ${x} leaked`);
      }
    }
  });
});
