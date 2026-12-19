// Settings → Outreach's file (the `outreach` store, outreach.json) has one read point (rule R3, the templates of
// server/settings-proof/read-point-public-links.test.ts and read-point-baton.test.ts): server/outreach/settings.ts
// outreachNow reads the file afresh at every call and answers it two ways from that one read: each declared setting in
// force (outreachInForce, built on shared/settings/in-force.ts inForce over the declarations) and the effective file
// the outreach code acts on (readOutreachState/readOutreach, now views of the same read). The strict parse stays: a
// broken file is off (nothing is sent) with the problem the screen's warning shows.
// Generated from the declarations kept in the store (every ordered pair of each setting's sample values): save A
// through the owner's writer (saveOutreach, what the page's PUT calls), read; save B, read; rewrite the file by hand
// (Process's handEdit: time set back, read, rewritten in place keeping size, mtime and inode, read again). An answer
// cached anywhere on that path fails at the second save or the hand edit. Then what is stored, in force and why (no
// file, a file with only its required sender, an unreadable file, a valid file). Then a scan: only the owner names the
// file (the few lines that draw or repeat its warning name it beside it), and every caller of the read point's
// functions is a place a declaration names, the row's read, or show-only.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { LocalNumber, SenderRoute } from "../../shared/outreach";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { outreachFile, outreachInForce, readOutreach, readOutreachState, saveOutreach, type OutreachInForce } from "../outreach/settings";
import { handEdit, importersOf, pairs, productSources, type HandEdited } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "outreach");
const FILE = () => outreachFile();
type Id = keyof OutreachInForce;

/** Each setting's sample values, as stored: every kind of sender, numbers, labels, accept-from, pause and org picks. */
const SAMPLES: Record<Id, unknown[]> = {
  "outreach.sender": ["off", { local: {} }, { local: { socket: "/srv/wa/sender.sock" } }, { number: { id: "office" } }, { via: { nodeId: "nDESK" } }],
  "outreach.numbers": [[], [{ id: "office", socket: "/srv/wa/office.sock" }], [{ id: "a", socket: "/srv/wa/a.sock" }, { id: "b", socket: "/srv/wa/b.sock" }]],
  "outreach.labels": [{}, { local: "Front desk" }, { "local:office": "Office" }],
  "outreach.accept-from": [[], "all", ["nDESK"]],
  "outreach.paused": [false, true],
  "outreach.org-senders": [{}, { orgA: "local" }, { orgA: "local:office" }],
};
const KEY: Record<Id, string> = {
  "outreach.sender": "sender",
  "outreach.numbers": "numbers",
  "outreach.labels": "labels",
  "outreach.accept-from": "acceptFrom",
  "outreach.paused": "paused",
  "outreach.org-senders": "orgs",
};

/** The setting as the effective file says it (what the outreach code acts on). */
function fromFile(id: Id): unknown {
  const f = readOutreachState().file;
  switch (id) {
    case "outreach.sender":
      return f.sender;
    case "outreach.numbers":
      return f.numbers ?? [];
    case "outreach.labels":
      return f.labels ?? {};
    case "outreach.accept-from":
      return f.acceptFrom;
    case "outreach.paused":
      return f.paused;
    case "outreach.org-senders":
      return f.orgs ?? {};
  }
}
/** Each way the value is read: the read point and the effective file. */
const reads = (id: Id) => ({ outreachInForce: outreachInForce()[id].value, readOutreachState: fromFile(id) });
const all = (v: unknown) => ({ outreachInForce: v, readOutreachState: v });

const OFFICE: LocalNumber = { id: "office", socket: "/srv/wa/office.sock" };
/** Room the owner's indentation leaves for a hand edit that writes a longer value (not read by any setting here). */
const ROOM = "/srv/wa-room-for-the-hand-edit-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";
const numberOf = (s: SenderRoute): string | null => (typeof s === "object" && s !== null && "number" in s ? s.number.id : null);
/** Save one setting as the page's PUT does (saveOutreach), keeping the file parseable (a picked number is added first). */
function save(id: Id, v: unknown): void {
  const cur = readOutreachState().file;
  let sender = cur.sender;
  let numbers = (cur.numbers ?? []).map((n) => ({ ...n }));
  if (id === "outreach.numbers") numbers = v as LocalNumber[];
  if (id === "outreach.sender") {
    sender = v as SenderRoute;
    const want = numberOf(sender);
    if (want && !numbers.some((n) => n.id === want)) numbers = [...numbers, OFFICE];
  }
  const want = numberOf(sender);
  if (want && !numbers.some((n) => n.id === want)) sender = "off";
  const r = saveOutreach({
    sender,
    acceptFrom: (id === "outreach.accept-from" ? v : cur.acceptFrom) as "all" | string[],
    paused: id === "outreach.paused" ? (v as boolean) : cur.paused,
    numbers,
    labels: (id === "outreach.labels" ? v : (cur.labels ?? {})) as Record<string, string>,
    orgs: (id === "outreach.org-senders" ? v : (cur.orgs ?? {})) as Record<string, string>,
    authDir: ROOM,
  });
  assert.ok(!("error" in r), JSON.stringify(r));
}

/** The hand edit: the document as it is, the setting's key set to `v` (the room the save wrote gives the edit room). */
function byHand(doc: Record<string, unknown>, id: Id, v: unknown): Record<string, unknown> {
  const { authDir: _room, ...rest } = doc;
  const next: Record<string, unknown> = { ...rest, [KEY[id]]: v };
  if (id === "outreach.sender" && typeof v === "object" && v !== null && "number" in v) {
    const numbers = Array.isArray(next.numbers) ? ([...(next.numbers as LocalNumber[])] as LocalNumber[]) : [];
    const want = (v as { number: { id: string } }).number.id;
    if (!numbers.some((n) => n.id === want)) numbers.push({ id: want, socket: `/srv/wa/${want}.sock` });
    next.numbers = numbers;
  }
  return next;
}

describe("the outreach store's read point follows every write", () => {
  test("the store's settings are the read point's, its owner the read point's module", () => {
    assert.equal((STORES.outreach as Store).owner, "server/outreach/settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(outreachInForce()).sort());
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(SAMPLES).sort(), "a new outreach setting needs its samples here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(SAMPLES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        const edited: HandEdited<ReturnType<typeof reads>> = handEdit(FILE(), (doc) => byHand(doc, id, a), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit (same size, same time, same inode)");
        assert.deepEqual(outreachInForce()[id], { value: a, why: "stored", stored: a });
      });
});

describe("the outreach store's read point says what is stored and why", () => {
  test("no file: every setting its default, nothing stored", () => {
    rmSync(FILE(), { force: true });
    const p = outreachInForce();
    for (const d of SETTINGS) assert.deepEqual(p[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    const state = readOutreachState();
    assert.equal(state.problem, undefined);
    assert.equal(state.file.sender, "off");
    assert.equal(readOutreach().paused, false);
  });

  test("a file with only its required sender: the sender stored, every optional key its default", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, sender: "off" }));
    const p = outreachInForce();
    assert.deepEqual(p["outreach.sender"], { value: "off", why: "stored", stored: "off" });
    for (const id of ["outreach.numbers", "outreach.labels", "outreach.accept-from", "outreach.paused", "outreach.org-senders"] as const)
      assert.deepEqual(p[id], { value: SETTINGS.find((d) => d.id === id)!.default, why: "default", stored: undefined }, id);
    assert.equal(readOutreachState().problem, undefined);
  });

  test("a file that can't be parsed fails closed to off: every field its default, the problem kept, nothing sent", () => {
    for (const text of ["not json", JSON.stringify({ version: 2, sender: "off" }), JSON.stringify({ version: 1, sender: "off", extra: 1 })]) {
      writeFileSync(FILE(), text);
      const p = outreachInForce();
      for (const d of SETTINGS) assert.deepEqual(p[d.id as Id], { value: d.default, why: "default", stored: undefined }, `${d.id}: ${text}`);
      const state = readOutreachState();
      assert.ok(state.problem, `a problem is reported for ${text}`);
      assert.equal(state.file.sender, "off", "a broken file reads as off (nothing is sent)");
      assert.equal(readOutreach().sender, "off");
    }
  });

  test("a valid file: each value stored, the labels trimmed as the owner reads them", () => {
    writeFileSync(
      FILE(),
      JSON.stringify({
        version: 1,
        sender: { local: { socket: "/srv/wa/sender.sock" } },
        numbers: [OFFICE],
        labels: { local: " Front desk " },
        acceptFrom: "all",
        paused: true,
        orgs: { orgA: "local:office" },
      }),
    );
    const p = outreachInForce();
    assert.deepEqual(p["outreach.sender"], { value: { local: { socket: "/srv/wa/sender.sock" } }, why: "stored", stored: { local: { socket: "/srv/wa/sender.sock" } } });
    assert.deepEqual(p["outreach.numbers"], { value: [OFFICE], why: "stored", stored: [OFFICE] });
    assert.deepEqual(p["outreach.labels"], { value: { local: "Front desk" }, why: "stored", stored: { local: "Front desk" } });
    assert.deepEqual(p["outreach.accept-from"], { value: "all", why: "stored", stored: "all" });
    assert.deepEqual(p["outreach.paused"], { value: true, why: "stored", stored: true });
    assert.deepEqual(p["outreach.org-senders"], { value: { orgA: "local:office" }, why: "stored", stored: { orgA: "local:office" } });
    assert.equal(readOutreachState().problem, undefined);
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/outreach/settings.ts";
/** The places that name the file for what the user reads (a warning or a refusal) or to deny it as a secret. */
const NAMES_FILE: Record<string, string> = {
  "src/components/OutreachSettings.tsx": "draws today's warning OUT-004: outreach.json is ignored until it is fixed:",
  "server/outreach/routes.ts": "its refusal repeats the parse problem in outreach.json's own words",
  "server/outreach/protected-paths.ts": "the secret file list names outreach.json so the Overseer's file tools deny it",
  "server/sova-settings.ts": "a Create chat's settings card reports the file's parse problem",
};
/** The read point's functions and readers. */
const READ_POINT = ["outreachNow", "outreachInForce", "readOutreach", "readOutreachState", "localSocket"];
/** Callers that only show or save the setting, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does",
};
const sources = productSources();
const importers = (module: string, names: readonly string[]): string[] => importersOf(sources, module, names);

describe("the outreach store has one read point", () => {
  test("only the owner names the file (the store's declaration and the warning's own lines aside)", () => {
    const naming = sources
      .filter((f) => f.path !== OWNER && f.path !== "shared/settings/stores.ts" && !(f.path in NAMES_FILE) && /outreach\.json(?![\w])/.test(f.text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")))
      .map((f) => f.path);
    assert.deepEqual(naming, [], "read Settings → Outreach's file through server/outreach/settings.ts outreachNow");
    for (const [path, why] of Object.entries(NAMES_FILE)) {
      const f = sources.find((s) => s.path === path);
      assert.ok(f, `${path}: still a module`);
      assert.match(f.text, /outreach\.json(?![\w])/, `${path}: its reason still holds (${why})`);
    }
  });

  test("every caller of the read point's functions is a place a declaration names, the row's read, or show-only", () => {
    const decls = settingsList().filter((d) => d.id.startsWith("outreach.") && (isSetting(d) || isAction(d)));
    const named = new Set(decls.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importers("server/outreach/settings", READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows Outreach is one of its places: add it to the follower's by");
    for (const m of [
      "server/outreach/core.ts",
      "server/outreach/targets.ts",
      "server/outreach/senders.ts",
      "server/outreach/routes.ts",
      "server/outreach/relay.ts",
      "server/outreach/protected-paths.ts",
      "server/overseer-whatsapp.ts",
      ...Object.keys(SHOW_ONLY),
    ])
      assert.ok(callers.includes(m), `${m} calls the read point`);
  });
});

