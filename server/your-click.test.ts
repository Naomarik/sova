// Run: pnpm test -- server/your-click.test.ts
// §app.access/your-click, door by door, over the real routes: a call with the token and no page proof is refused
// with the words that say where to click, the protected state does not change, and a page-shaped call passes.
// Lowering a sandbox is in server/your-click-sandbox.test.ts (it needs the extension); the mode door's real
// approval in server/project-modes-chat.test.ts.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { linkPiConfigExtensions } from "./testing/agent-dir";

const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-your-click-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = join(root, "agent");
mkdirSync(join(root, "agent", "sova"), { recursive: true });
linkPiConfigExtensions(join(root, "agent"));
await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { acquireChat, disposeAllChats } = await import("./chat-manager");
const { registerProjectIn } = await import("./projects/spaces");
const po = await import("./project-overseer");
const { projectOverseerPaths, readPoSettings } = await import("./project-overseer-store");
const { OVERSEER_SENDER_HEADER, senderSecret } = await import("./overseer-sender");
const { offersTrustFile, runFingerprint, runsApproved } = await import("./session-offers-trust");
const { canonicalRoot, readOffersFile } = await import("./session-offers");
const { clickProofFor, peerClickProven, setClickAskForTest, takeClick } = await import("./mesh/click-proof");
const { trustFile } = await import("./profile-trust");
const { pageHeaders } = await import("./testing/page");
const { notPage } = await import("./page-only");
const { projectEngine } = await import("./project-services/routes");
const { cardsTrusted, projectOwner, setCardsTrusted } = await import("./transcript-cards");
const { setExtensionKeyCheck } = await import("./auth");
const { extensionKeys } = await import("./extension-keys");
after(() => disposeAllChats());

const json = { "content-type": "application/json" };
const TOKEN = "x-sova-token";
const SCHEDULE_PEER = "This computer couldn't confirm your click with the one the schedule is on. Try Approve again, or approve it on that computer's page. Nothing was approved.";
const PEER = "Only the user approves this, on the page of the computer it belongs to. Open Sova on that computer. Nothing changed.";

/** Everyone who isn't the page. The token in a header is the real token: having it proves nothing. */
const notTheUser = (): [string, Record<string, string>, Record<string, unknown> | undefined][] => [
  ["the token in a header", { [TOKEN]: pageHeaders().cookie!.split("=")[1]! }, undefined],
  ["the token in a header beside the page's cookie", { [TOKEN]: pageHeaders().cookie!.split("=")[1]!, ...pageHeaders() }, undefined],
  ["a chat's key", { "x-sova-caller": "a-chat-key" }, undefined],
  ["a chat's key beside the page's cookie", { "x-sova-caller": "a-chat-key", ...pageHeaders() }, undefined],
  ["an in-process dispatch (a card's button)", { "x-sova-command": "session.sandbox.set" }, undefined],
  ["no mark at all", {}, undefined],
  ["a wrong cookie", { cookie: `${pageHeaders().cookie!.split("=")[0]}=nope` }, undefined],
];
const peers = (): [string, Record<string, string>, Record<string, unknown> | undefined][] => [
  ["a mesh peer", {}, { meshPeer: { id: "other", nodeId: "n" } }],
  ["a peer relaying a browser", { "X-Sova-Relayed": "1", ...pageHeaders() }, { meshPeer: { id: "other", nodeId: "n" } }],
];

const call = (method: string, url: string, body: unknown, headers: Record<string, string>, env?: Record<string, unknown>) =>
  app.request(url, { method, headers: { ...json, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, env);

async function refuses(door: () => Response | Promise<Response>, words: RegExp, who: string, peer: boolean | string = false) {
  const r = await door();
  assert.equal(r.status, 403, `${who}: ${await r.clone().text()}`);
  const b = (await r.json()) as { error: string; yourClick?: boolean; peer?: boolean };
  assert.equal(b.yourClick, true, who);
  assert.equal(b.peer, peer ? true : undefined, who);
  if (peer) assert.equal(b.error, peer === true ? PEER : peer, who);
  else assert.match(b.error, words, who);
}

async function project(name: string) {
  const dir = join(root, name);
  mkdirSync(join(dir, ".sova", "profiles"), { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  const made = await registerProjectIn("standalone", dir, { name, origin: "folder" });
  return { dir, id: made.project.id };
}

describe("what the page has to show", () => {
  test("nothing shows the page but the install's cookie, on the main listener", () => {
    const ctx = (h: Record<string, string>, env?: unknown) => ({ env, req: { header: (n: string) => h[n] } }) as never;
    assert.equal(notPage(ctx(pageHeaders())), null);
    assert.equal(notPage(ctx({})), "script", "no mark at all is no page");
    assert.equal(notPage(ctx(pageHeaders(), { meshPeer: { id: "x" } })), "local");
    assert.equal(notPage(ctx({ ...pageHeaders(), "x-sova-caller": "k" })), "chat");
    assert.equal(notPage(ctx({ ...pageHeaders(), [TOKEN]: "t" })), "script");
    assert.equal(notPage(ctx({ ...pageHeaders(), [OVERSEER_SENDER_HEADER]: senderSecret() })), "overseer");
  });
});

describe("a project's run buttons", async () => {
  const p = await project("offers");
  writeFileSync(join(p.dir, ".sova", "offers.json"), JSON.stringify({ version: 1, offers: { merge: { when: "When it is time.", title: "Merge?", buttons: [{ label: "Merge", about: "Merges now.", run: "project.worktree.merge" }] } } }));
  const url = `/api/projects/${p.id}/offers/approve`;
  const file = () => readOffersFile(canonicalRoot(p.dir));
  const seen = async () => runFingerprint(file());

  test("refused to everyone but the page, the Overseer too, and nothing is trusted", async () => {
    const fingerprint = await seen();
    assert.ok(fingerprint, "a real fingerprint, so only the door can refuse it");
    await refuses(() => call("POST", url, { fingerprint }, { [OVERSEER_SENDER_HEADER]: senderSecret() }), /Approve Run Buttons on the project page's Offers list/, "the Overseer");
    assert.equal(runsApproved(canonicalRoot(p.dir), file()), false, "the Overseer's call approved nothing");
    for (const [who, headers, env] of notTheUser()) await refuses(() => call("POST", url, { fingerprint }, headers, env), /Approve Run Buttons on the project page's Offers list/, who);
    for (const [who, headers, env] of peers()) await refuses(() => call("POST", url, { fingerprint }, headers, env), /./, who, true);
    assert.equal(existsSync(offersTrustFile()), false, "nothing was trusted");
  });

  test("a page-shaped call gets through the door", async () => {
    assert.ok(await seen(), "the file has run buttons to approve");
    assert.equal(runsApproved(canonicalRoot(p.dir), file()), false);
    const r = await call("POST", url, { fingerprint: await seen() }, pageHeaders());
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(runsApproved(canonicalRoot(p.dir), file()), true);
  });
});

describe("a profile's powers", async () => {
  const p = await project("profiles");
  writeFileSync(join(p.dir, ".sova", "profiles", "mini.json"), JSON.stringify({ id: "mini", label: "Mini", grant: ["sessions.read"] }));
  const body = { cwd: p.dir, id: "mini", grant: ["sessions.read"] };

  test("refused to everyone but the page, the Overseer too, and nothing is approved", async () => {
    const all = [...notTheUser(), ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined] as (typeof notTheUser extends () => (infer T)[] ? T : never)];
    for (const [who, headers, env] of all) await refuses(() => call("POST", "/api/profiles/approve", body, headers, env), /Approve in Settings → Profiles or on the profile picker/, who);
    for (const [who, headers, env] of peers()) await refuses(() => call("POST", "/api/profiles/approve", body, headers, env), /./, who, true);
    assert.equal(existsSync(trustFile()) && readFileSync(trustFile(), "utf8").includes("mini"), false, "nothing was approved");
  });

  test("a page-shaped call approves it", async () => {
    const r = await call("POST", "/api/profiles/approve", body, pageHeaders());
    assert.equal(r.status, 200, await r.clone().text());
    assert.ok(readFileSync(trustFile(), "utf8").includes("mini"));
  });

  test("a page opened before the update still sends whether the Overseer may start it: ignored, and the approval goes through", async () => {
    for (const overseerMayStart of [true, false]) {
      rmSync(trustFile(), { force: true });
      const r = await call("POST", "/api/profiles/approve", { ...body, overseerMayStart }, pageHeaders());
      assert.equal(r.status, 200, await r.clone().text());
      assert.ok(readFileSync(trustFile(), "utf8").includes("mini"));
    }
  });
});

describe("a schedule", () => {
  const body = { cwd: "/nowhere", playbook: "p", pin: "0".repeat(16) };

  test("refused to everyone but the page, the Overseer too, and a peer without a proof", async () => {
    const before = await (await app.request("/api/schedules")).text();
    const all = [...notTheUser(), ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined] as (typeof notTheUser extends () => (infer T)[] ? T : never)];
    for (const [who, headers, env] of all) await refuses(() => call("POST", "/api/schedules/approve", body, headers, env), /Approve in the Playbooks dialog/, who);
    for (const [who, headers, env] of peers()) await refuses(() => call("POST", "/api/schedules/approve", body, headers, env), /./, who, SCHEDULE_PEER);
    await refuses(() => call("POST", "/api/schedules/approve", body, { "X-Sova-Click-Proof": "invented", "X-Forwarded-Host": "h" }, { meshPeer: { id: "other" } }), /./, "a proof nobody minted", SCHEDULE_PEER);
    assert.equal(await (await app.request("/api/schedules")).text(), before);
  });

  test("a page-shaped call gets through the door", async () => {
    const r = await call("POST", "/api/schedules/approve", body, pageHeaders());
    assert.notEqual(r.status, 403, await r.clone().text());
  });
});

describe("a Project Overseer power", async () => {
  const p = await project("powers");
  await po.ensureProjectOverseer(p.id);
  const url = `/api/projects/${p.id}/overseer`;
  const powers = () => readPoSettings(projectOverseerPaths(p.id)).powers;
  const on = { powers: { assistant: { codingStart: true } } };

  test("turning one On is refused to all but the page and the Overseer, by powers or by autonomy, and nothing changes", async () => {
    const before = JSON.stringify(powers());
    for (const body of [on, { powers: { overseer: { deploy: true } } }, { autonomy: "L3" }, { caps: { promptsPerTurn: 2 }, ...on }]) {
      for (const [who, headers, env] of notTheUser()) await refuses(() => call("PATCH", url, body, headers, env), /in the project page's Settings tab/, `${who} ${JSON.stringify(body)}`);
      for (const [who, headers, env] of peers()) await refuses(() => call("PATCH", url, body, headers, env), /./, who, true);
    }
    assert.equal(JSON.stringify(powers()), before);
  });

  test("only the widening closes: what narrows or names no power stays open to a script", async () => {
    const script = notTheUser()[0]![1];
    const caps = await call("PATCH", url, { caps: { promptsPerTurn: 3 } }, script);
    assert.equal(caps.status, 200, await caps.clone().text());
    assert.equal(readPoSettings(projectOverseerPaths(p.id)).caps.promptsPerTurn, 3);
    assert.equal((await call("PATCH", url, { watch: false }, script)).status, 200);
    assert.equal((await call("PATCH", url, { resume: true }, script)).status, 200);
    assert.equal((await call("PATCH", url, { powers: { assistant: { codingStart: false } } }, script)).status, 200, "a power already Off");
    assert.equal((await call("PATCH", url, { powers: { overseer: { nope: true } } }, script)).status, 400, "a bad body is refused for what it is");
  });

  test("the page turns one On; the Overseer keeps its own; then Off and a repeat of On stay open", async () => {
    const page = await call("PATCH", url, on, pageHeaders());
    assert.equal(page.status, 200, await page.clone().text());
    assert.equal(powers().assistant.codingStart, true);
    const script = notTheUser()[0]![1];
    assert.equal((await call("PATCH", url, on, script)).status, 200, "already On widens nothing");
    assert.equal((await call("PATCH", url, { powers: { assistant: { codingStart: false } } }, script)).status, 200);
    assert.equal(powers().assistant.codingStart, false);
    assert.equal((await call("PATCH", url, on, { [OVERSEER_SENDER_HEADER]: senderSecret() })).status, 200);
    assert.equal(powers().assistant.codingStart, true);
  });
});

describe("trusting cards to act", async () => {
  const p = await project("cards");
  const owner = projectOwner(p.dir);
  const url = "/api/session-cards/trust";
  const words = /^Only the user trusts a project's or an extension's cards\. Ask them to press Trust cards's Cards on the card\. Nothing was trusted\.$/;
  const token = () => pageHeaders().cookie!.split("=")[1]!;
  /** A real extension's key, as the gate knows them: only for these calls. */
  const keyCheck = { isKey: (v: string) => v === "ext-key", idOf: (v: string) => (v === "ext-key" ? "notes" : null), socket() {} } as never;
  const extensions = (): [string, Record<string, string>][] => [
    ["an extension's key in the token header", { [TOKEN]: "ext-key" }],
    ["an extension's key as a bearer", { authorization: "Bearer ext-key" }],
    ["an extension's key as a bearer beside the page's cookie", { authorization: "Bearer ext-key", ...pageHeaders() }],
  ];

  test("turning it on is refused to everyone but the page, and nothing is trusted", async () => {
    setExtensionKeyCheck(keyCheck);
    try {
      const others = [...notTheUser(), ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined] as ReturnType<typeof notTheUser>[number]];
      for (const [who, headers, env] of others) await refuses(() => call("POST", url, { owner, on: true }, headers, env), words, who);
      for (const [who, headers] of extensions()) await refuses(() => call("POST", url, { owner, on: true }, headers), words, who);
      for (const [who, headers, env] of peers()) await refuses(() => call("POST", url, { owner, on: true }, headers, env), /./, who, true);
      assert.equal(cardsTrusted(owner), false, "nothing was trusted");
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
  });

  test("nor does an extension's key, or anyone but the page, let its drawing run its actions", async () => {
    setExtensionKeyCheck(keyCheck);
    try {
      const drawing = "list-top:notes";
      const said = /^Only the user lets a drawing run an extension's actions\. Ask them to press Allow under notes's drawing in the session list\. Nothing was allowed\.$/;
      for (const [who, headers] of extensions()) await refuses(() => call("POST", url, { owner: drawing, on: true }, headers), said, who);
      for (const [who, headers, env] of notTheUser()) await refuses(() => call("POST", url, { owner: drawing, on: true }, headers, env), said, who);
      assert.equal(cardsTrusted(drawing), false);
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
  });

  test("a page-shaped call trusts them", async () => {
    assert.equal(cardsTrusted(owner), false);
    const r = await call("POST", url, { owner, on: true }, pageHeaders());
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(cardsTrusted(owner), true);
  });

  test("turning it off stays open to whoever could reach it", async () => {
    setExtensionKeyCheck(keyCheck);
    try {
      const anyone: [string, Record<string, string>, Record<string, unknown> | undefined][] = [
        ["the page", pageHeaders(), undefined],
        ["the token in a header", { [TOKEN]: token() }, undefined],
        ["a chat's key", { "x-sova-caller": "a-chat-key" }, undefined],
        ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined],
        ["an in-process dispatch", {}, undefined],
        ...extensions().map(([who, headers]) => [who, headers, undefined] as [string, Record<string, string>, undefined]),
        ...peers(),
      ];
      for (const [who, headers, env] of anyone) {
        setCardsTrusted(owner, true);
        const r = await call("POST", url, { owner, on: false }, headers, env);
        assert.equal(r.status, 200, `${who}: ${await r.clone().text()}`);
        assert.equal(cardsTrusted(owner), false, who);
      }
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
  });

  test("a bad body is refused for what it is, and trusts nothing", async () => {
    assert.equal((await call("POST", url, { owner, on: "yes" }, pageHeaders())).status, 400);
    assert.equal(cardsTrusted(owner), false);
  });
});

describe("adding or changing an extension", () => {
  const routes: [string, string, unknown][] = [
    ["POST", "/api/extensions/inspect", { folder: "/nope" }],
    ["POST", "/api/extensions/install", { folder: "/nope", version: "v" }],
    ["POST", "/api/extensions/x/approve", { version: "v" }],
    ["POST", "/api/extensions/x/folder", { folder: "/nope", version: "v" }],
    ["POST", "/api/extensions/x/on", {}],
    ["POST", "/api/extensions/x/off", {}],
    ["POST", "/api/extensions/x/program", { action: "start" }],
    ["DELETE", "/api/extensions/x", {}],
  ];
  const words = /^Only the user changes extensions\. Ask them to do it in Settings → Extensions\. Nothing was changed\.$/;
  test("every route is refused to everyone but the page, and says where to click", async () => {
    setExtensionKeyCheck({ isKey: (v: string) => v === "ext-key", idOf: (v: string) => (v === "ext-key" ? "notes" : null), socket() {} } as never);
    try {
      for (const [method, url, b] of routes) {
        const others = [...notTheUser(), ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined] as ReturnType<typeof notTheUser>[number]];
        for (const [who, headers, env] of others) await refuses(() => call(method, url, b, headers, env), words, `${url}: ${who}`);
        await refuses(() => call(method, url, b, { [TOKEN]: "ext-key" }), words, `${url}: an extension's key`);
        for (const [who, headers, env] of peers()) await refuses(() => call(method, url, b, headers, env), /./, `${url}: ${who}`, true);
      }
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
  });
  test("from an extension's own page or a frame it is refused too, in its own words; the page itself passes the door", async () => {
    for (const [method, url, b] of routes) {
      const r = await call(method, url, b, { ...pageHeaders(), referer: "http://127.0.0.1:1/ext/notes/index.html" });
      assert.equal(r.status, 403, url);
      assert.equal(((await r.json()) as { error: string }).error, "An extension's page can't change extensions. Open Settings → Extensions in Sova itself. Nothing was changed.");
      assert.equal((await call(method, url, b, { ...pageHeaders(), "sec-fetch-dest": "iframe" })).status, 403, url);
    }
    const own = await call("POST", "/api/extensions/inspect", { folder: join(root, "no-such-folder") }, { ...pageHeaders(), referer: "http://127.0.0.1:1/#/settings/extensions" });
    assert.equal(own.status, 200);
    assert.deepEqual(await own.json(), { ok: false, reason: "This folder has no extension description (sova-extension.json), so it can't be added." });
  });
  test("the list reads for anyone the gate let in; through another computer it says so, and the page's own doesn't", async () => {
    const mine = (await (await call("GET", "/api/extensions/installed", undefined, pageHeaders())).json()) as { through?: string; rows: unknown[] };
    assert.equal(mine.through, undefined);
    assert.equal(typeof (mine as { home?: unknown }).home, "string", "a row can say ~ before the picker has opened");
    assert.deepEqual(mine.rows, []);
    const seen = (await (await call("GET", "/api/extensions/installed", undefined, pageHeaders(), { meshPeer: { id: "other", nodeId: "n" } })).json()) as { through?: string };
    assert.equal(typeof seen.through, "string");
  });
});

describe("applying Sova's own main copy", async () => {
  const p = await project("apply");
  test("both routes tell the engine when the caller isn't the page; the engine refuses it on this server's own checkout", async () => {
    const engine = projectEngine();
    const real = engine.run;
    const seen: unknown[] = [];
    engine.run = (async (_verb: string, _body: unknown, caller: { notPage?: boolean }) => (seen.push(caller.notPage), { v: 1, ok: true })) as never;
    try {
      const token = pageHeaders().cookie!.split("=")[1]!;
      for (const url of ["/api/project-services/apply", `/api/projects/${p.id}/services/apply`]) {
        for (const headers of [{ [TOKEN]: token }, { "x-sova-caller": "k" }, {}, pageHeaders()]) await call("POST", url, { project: p.dir, confirm: true }, headers);
      }
      assert.deepEqual(seen, [true, true, true, undefined, true, true, true, undefined]);
      // Another computer's page: a proof its host confirms passes; one it doesn't, or a relay with none, is no page.
      seen.length = 0;
      const relayed = { "X-Sova-Click-Proof": "p", "X-Forwarded-Host": "h" };
      const peer = { meshPeer: { id: "other" } };
      for (const url of ["/api/project-services/apply", `/api/projects/${p.id}/services/apply`]) {
        setClickAskForTest(async () => Response.json({ ok: true }));
        await call("POST", url, { project: p.dir, confirm: true }, relayed, peer);
        setClickAskForTest(async () => Response.json({ ok: false }));
        await call("POST", url, { project: p.dir, confirm: true }, relayed, peer);
        setClickAskForTest(async () => Response.json({ ok: true }));
        await call("POST", url, { project: p.dir, confirm: true }, { "X-Forwarded-Host": "h" }, peer);
      }
      assert.deepEqual(seen, [undefined, true, true, undefined, true, true]);
    } finally {
      engine.run = real;
      setClickAskForTest(null);
    }
  });

  test("a click on another computer's page mints a proof for Apply and no other verb", async () => {
    const seen = (r: Request) => ({ req: { method: r.method, raw: r, header: (n: string) => r.headers.get(n) ?? undefined } }) as never;
    const clicked = () => new Request("http://x/peer/b/api/x", { method: "POST", headers: pageHeaders(), body: "{}" });
    assert.ok(await clickProofFor(seen(clicked()), "b", "/api/project-services/apply"));
    assert.ok(await clickProofFor(seen(clicked()), "b", "/api/projects/pid/services/apply"));
    assert.equal(await clickProofFor(seen(clicked()), "b", "/api/project-services/down"), undefined);
    assert.equal(await clickProofFor(seen(clicked()), "b", "/api/projects/pid/services/down"), undefined);
    assert.equal(await clickProofFor(seen(new Request("http://x", { method: "POST", headers: { [TOKEN]: "t" }, body: "{}" })), "b", "/api/project-services/apply"), undefined, "a script gets none");
  });
});

describe("the merge queue's acts from another computer's page", () => {
  const seenReq = (r: Request) => ({ req: { method: r.method, raw: r, header: (n: string) => r.headers.get(n) ?? undefined } }) as never;
  const clicked = (body = "{}") => new Request("http://x/peer/b/api/x", { method: "POST", headers: pageHeaders(), body });

  test("a page click mints a proof for every merge act the page alone takes, and for none of the reads or a trial", async () => {
    for (const door of ["/api/project-services/merge.add", "/api/project-services/merge.cancel", "/api/project-services/merge.answer", `/api/projects/pid/services/merge.add`, "/api/projects/pid/overseer/worktrees/merge", "/api/projects/pid/runtime/merge"])
      assert.ok(await clickProofFor(seenReq(clicked()), "b", door), door);
    for (const door of ["/api/project-services/merge.status", "/api/project-services/merge.logs", "/api/project-services/merge.try", "/api/project-services/merge.nope", "/api/projects/pid/overseer/worktrees/other"])
      assert.equal(await clickProofFor(seenReq(clicked()), "b", door), undefined, door);
    assert.equal(await clickProofFor(seenReq(new Request("http://x", { method: "POST", headers: { [TOKEN]: "t" }, body: "{}" })), "b", "/api/project-services/merge.add"), undefined, "a script gets none");
  });

  test("a peer's merge.add passes with the proof its sender's host minted for that body; without one, replayed, or for another body it is no page", async () => {
    const engine = projectEngine();
    const real = engine.run;
    const seen: unknown[] = [];
    engine.run = (async (_verb: string, _body: unknown, caller: { notPage?: boolean }) => (seen.push(caller.notPage), { v: 1, ok: true })) as never;
    // The sender's host answers the peer's question with the real one-time check.
    setClickAskForTest(async (_peer, _path, init) => {
      const q = JSON.parse(String(init?.body ?? "{}")) as { proof?: string; digest?: string };
      return Response.json({ ok: takeClick(q.proof, "other", q.digest) });
    });
    try {
      // The engine is stood in: only who called reaches it, so the project needs no registration.
      const body = { project: "/stand-in/project", branch: "feat/x" };
      const proof = (await clickProofFor(seenReq(clicked(JSON.stringify(body))), "other", "/api/project-services/merge.add"))!;
      const peer = { meshPeer: { id: "other" } };
      await call("POST", "/api/project-services/merge.add", body, { "X-Sova-Click-Proof": proof, "X-Forwarded-Host": "h" }, peer);
      await call("POST", "/api/project-services/merge.add", body, { "X-Sova-Click-Proof": proof, "X-Forwarded-Host": "h" }, peer);
      await call("POST", "/api/project-services/merge.add", body, { "X-Forwarded-Host": "h" }, peer);
      const other = (await clickProofFor(seenReq(clicked(JSON.stringify(body))), "other", "/api/project-services/merge.add"))!;
      await call("POST", "/api/project-services/merge.add", { ...body, branch: "feat/y" }, { "X-Sova-Click-Proof": other, "X-Forwarded-Host": "h" }, peer);
      assert.deepEqual(seen, [undefined, true, true, true], "proven once; then a replay, no proof, another body: no page");
    } finally {
      engine.run = real;
      setClickAskForTest(null);
    }
  });
});

describe("the relay header proves nothing on the main listener", () => {
  const RELAYED = { "X-Sova-Relayed": "1" };

  test("alone it says nothing of who calls: a chat stays a chat, a script a script, and only the peer listener is a peer", () => {
    const ctx = (h: Record<string, string>, env?: unknown) => ({ env, req: { header: (n: string) => h[n] ?? h[n.replace(/(^|-)x/g, (m) => m.toUpperCase())] } }) as never;
    assert.equal(notPage(ctx({ ...RELAYED, "x-sova-caller": "k" })), "chat");
    assert.equal(notPage(ctx({ ...RELAYED, [TOKEN]: "t" })), "script");
    assert.equal(notPage(ctx(RELAYED)), "script", "and it is no page");
    assert.equal(notPage(ctx({ ...RELAYED, "x-sova-caller": "k" }, { incoming: {}, meshPeer: { id: "b" } })), "local", "the real road: the peer listener");
  });

  test("a chat's key with the header can't send a card's click, and what it sends is never the user's", async () => {
    const { path } = (await (await call("POST", "/api/sessions", { cwd: root }, pageHeaders())).json()) as { path: string };
    const chat = await acquireChat(path);
    const real = chat.handle.bind(chat);
    const reached: Record<string, boolean | undefined> = {};
    chat.handle = ((client: { notUser?: true }, msg: { clientId?: string }) => {
      if (msg.clientId) reached[msg.clientId] = client.notUser;
      return real(client as never, msg as never);
    }) as never;
    const headers = { ...RELAYED, "x-sova-caller": "a-chat-key" };
    const frames = [
      { type: "prompt", text: "c_1 a: go ahead", clientId: "click", confirm: "c_1" },
      { type: "prompt", text: "/sandbox", clientId: "plain" },
    ];
    assert.equal((await call("POST", `/api/chat/frames?path=${encodeURIComponent(path)}`, { frames }, headers)).status, 202);
    for (let i = 0; i < 300 && !("plain" in reached); i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(reached, { plain: true }, "the click was refused before the chat, and the plain frame isn't a present user");
  });
});

describe("making or widening a public link", () => {
  const SHARE = "Only the user shares a session by public link. Ask them to do it from the Sharing section in that chat's Session detail. Nothing was shared.";
  const PREVIEW = "Only the user makes or extends a preview link. Ask them to do it on the project page's Previews card. Nothing was changed.";
  const SHARE_PEER = "This computer couldn't confirm your click with the one the chat is on. Try again, or share it on that computer's page. Nothing was shared.";
  // A share's PATCH is one door whatever it changes: Follow live, a later end, a wider start or a title alone.
  const shareDoors: [string, string, unknown][] = [
    ["POST", "/api/session-shares", { sessionId: "s", title: "T", mode: "live", expiresInDays: 30, recipients: [], anyone: true }],
    ["POST", "/api/session-shares/sh1/update", {}],
    ["POST", "/api/session-shares/sh1/recipients", { anyone: true }],
    ["POST", "/api/session-shares/sh1/recipients/r1/relink", {}],
    ["POST", "/api/session-shares/sh1/extend", { days: 30 }],
    ["PATCH", "/api/session-shares/sh1", { mode: "live" }],
    ["PATCH", "/api/session-shares/sh1", { cut: "e-leaf" }],
    ["PATCH", "/api/session-shares/sh1", { title: "Renamed" }],
  ];
  const previewDoors: [string, string, unknown][] = [
    ["POST", "/api/previews", { projectId: "p", port: 8732 }],
    ["POST", "/api/previews/pv1/extend", { days: 7 }],
  ];
  /** Turning a link or a share off: open to whoever the gate let in. */
  const offDoors = ["/api/session-shares/sh1/recipients/r1/revoke", "/api/session-shares/sh1/stop", "/api/previews/pv1/off"];
  const others = () => [...notTheUser(), ["the Overseer", { [OVERSEER_SENDER_HEADER]: senderSecret() }, undefined] as ReturnType<typeof notTheUser>[number], ["an extension's key", { [TOKEN]: "ext-key" }, undefined] as ReturnType<typeof notTheUser>[number]];
  const links = async () => [await (await call("GET", "/api/session-shares", undefined, pageHeaders())).text(), await (await call("GET", "/api/previews", undefined, pageHeaders())).text()];

  test("each route that makes or widens one is refused to every caller but the page, says where to click, and makes nothing", async () => {
    setExtensionKeyCheck({ isKey: (v: string) => v === "ext-key", idOf: (v: string) => (v === "ext-key" ? "notes" : null), socket() {} } as never);
    const before = await links();
    try {
      for (const [doors, words] of [[shareDoors, SHARE], [previewDoors, PREVIEW]] as const)
        for (const [method, url, b] of doors) for (const [who, headers, env] of others()) await refuses(() => call(method, url, b, headers, env), new RegExp(`^${words.replace(/[.?'()]/g, "\\$&")}$`), `${method} ${url} ${JSON.stringify(b)}: ${who}`);
    } finally {
      setExtensionKeyCheck(extensionKeys);
    }
    assert.deepEqual(await links(), before, "no share, link or preview was made");
  });

  test("another computer's page: a share needs a proven click; a preview is this machine's page alone", async () => {
    for (const [method, url, b] of shareDoors) {
      for (const [who, headers, env] of peers()) await refuses(() => call(method, url, b, headers, env), /./, `${method} ${url}: ${who}`, SHARE_PEER);
      try {
        setClickAskForTest(async () => Response.json({ ok: true }));
        const proven = await call(method, url, b, { "X-Sova-Click-Proof": "p", "X-Forwarded-Host": "h" }, { meshPeer: { id: "other" } });
        assert.notEqual(proven.status, 403, `${method} ${url}, a proven click: ${await proven.clone().text()}`);
      } finally {
        setClickAskForTest(null);
      }
    }
    for (const [method, url, b] of previewDoors) for (const [who, headers, env] of peers()) assert.equal((await call(method, url, b, headers, env)).status, 404, `${url}: ${who}`);
    // The page's click mints a proof as it leaves for the peer for each share door, and for none that turns one off.
    const seen = (path: string, method = "POST") => ({ env: undefined, req: { method, raw: new Request(`http://x${path}`, { method, headers: pageHeaders(), body: "{}" }), header: (n: string) => pageHeaders()[n] } }) as never;
    for (const [method, url] of shareDoors) assert.ok(await clickProofFor(seen(url, method), "b", url), `${method} ${url}`);
    for (const url of offDoors) assert.equal(await clickProofFor(seen(url), "b", url), undefined, url);
    // The PATCH door's proof is minted for a PATCH alone: the same path read, or deleted, takes none.
    for (const method of ["GET", "DELETE", "PUT"]) assert.equal(await clickProofFor(seen("/api/session-shares/sh1", method), "b", "/api/session-shares/sh1"), undefined, method);
  });

  test("the page passes each door (the route's own checks answer), and turning one off stays open to a chat", async () => {
    for (const [method, url, b] of [...shareDoors, ...previewDoors]) {
      const r = await call(method, url, b, pageHeaders());
      assert.notEqual(r.status, 403, `${method} ${url}: ${await r.clone().text()}`);
      assert.equal(((await r.json()) as { yourClick?: true }).yourClick, undefined, url);
    }
    for (const url of offDoors) {
      const r = await call("POST", url, {}, { "x-sova-caller": "a-chat-key" });
      assert.notEqual(r.status, 403, `${url}: ${await r.clone().text()}`);
    }
  });
});

describe("a click on this page that approves on another computer", () => {
  const relayed = (headers: Record<string, string>, body = "{\"pin\":\"a\"}", path = "/peer/b/api/schedules/approve") => new Request(`http://x${path}`, { method: "POST", headers, body });
  /** The proxy's own view of a request (Hono's Context, as clickProofFor reads it). */
  const seen = (r: Request, env?: unknown) => ({ env, req: { method: r.method, raw: r, header: (n: string) => r.headers.get(n) ?? undefined } }) as never;
  const TAIL = "/api/schedules/approve";

  test("this host mints a proof only for its own page, and only for the door that takes one", async () => {
    assert.ok(await clickProofFor(seen(relayed(pageHeaders())), "b", TAIL));
    assert.equal(await clickProofFor(seen(relayed({})), "b", TAIL), undefined, "no page proof");
    assert.equal(await clickProofFor(seen(relayed({ ...pageHeaders(), "x-sova-token": "t" })), "b", TAIL), undefined, "a script");
    assert.equal(await clickProofFor(seen(relayed({ ...pageHeaders(), "x-sova-caller": "k" })), "b", TAIL), undefined, "a chat");
    assert.equal(await clickProofFor(seen(relayed({ ...pageHeaders(), "X-Sova-Relayed": "1" }), { meshPeer: { id: "a" } }), "b", TAIL), undefined, "a chain through another peer");
    assert.equal(await clickProofFor(seen(relayed(pageHeaders())), "b", "/api/sandbox"), undefined, "any other door");
  });

  test("a proof is good once, for that peer and that body, and not after its minute", async () => {
    const body = "{\"pin\":\"a\"}";
    const asked = async (peer: string, b: string, at?: number) => {
      const proof = (await clickProofFor(seen(relayed(pageHeaders(), body)), "b", TAIL))!;
      const { createHash } = await import("node:crypto");
      const digest = createHash("sha256").update(b).digest("hex");
      return { proof, digest, ok: takeClick(proof, peer, digest, at) };
    };
    const good = await asked("b", body);
    assert.equal(good.ok, true);
    assert.equal(takeClick(good.proof, "b", good.digest), false, "spent");
    const wrongPeer = await asked("c", body);
    assert.equal(wrongPeer.ok, false, "another peer can't spend it");
    assert.equal(takeClick(wrongPeer.proof, "b", wrongPeer.digest), false, "and asking burnt it");
    assert.equal((await asked("b", "{\"pin\":\"z\"}")).ok, false, "another body");
    assert.equal((await asked("b", body, Date.now() + 120_000)).ok, false, "too late");
    assert.equal(takeClick("invented", "b", "x"), false);
  });

  test("after a failed proof a fresh click works: it gets a new proof, and the used and expired ones stay refused", async () => {
    const body = "{\"pin\":\"a\"}";
    const { createHash } = await import("node:crypto");
    const digest = createHash("sha256").update(body).digest("hex");
    const click = async () => (await clickProofFor(seen(relayed(pageHeaders(), body)), "b", TAIL))!;
    // The same click spent: its check failed part-way (a wrong body here), and that spent it.
    const failed = await click();
    assert.equal(takeClick(failed, "b", "not-the-body"), false);
    assert.equal(takeClick(failed, "b", digest), false, "a failed proof isn't good a second time, even with the right body");
    // Approve again: a new click, a different proof, and it passes.
    const retry = await click();
    assert.notEqual(retry, failed);
    assert.equal(takeClick(retry, "b", digest), true);
    assert.equal(takeClick(retry, "b", digest), false, "used");
    // One past its minute is refused, and a fresh click after that passes too.
    const late = await click();
    assert.equal(takeClick(late, "b", digest, Date.now() + 61_000), false, "expired");
    assert.equal(takeClick(late, "b", digest), false, "and it stays refused");
    assert.equal(takeClick(await click(), "b", digest), true);
  });

  test("the other computer asks the host the request came from, and any doubt is no", async () => {
    const proofed = { "X-Sova-Click-Proof": "p", "X-Forwarded-Host": "h" };
    const c = (headers: Record<string, string>, id: string | undefined = "a") => ({ env: id ? { meshPeer: { id } } : {}, req: { header: (n: string) => new Headers(headers).get(n) ?? undefined } }) as never;
    const asked: string[] = [];
    const yes = async (peer: string) => (asked.push(peer), Response.json({ ok: true }));
    assert.equal(await peerClickProven(c(proofed), "{}", yes), true);
    assert.deepEqual(asked, ["a"], "the sender's identity, never a name in the request");
    assert.equal(await peerClickProven(c({}), "{}", yes), false, "no proof");
    assert.equal(await peerClickProven(c({ "X-Sova-Click-Proof": "p" }), "{}", yes), false, "not relayed for a browser");
    assert.equal(await peerClickProven(c(proofed, ""), "{}", yes), false, "not a peer");
    assert.equal(await peerClickProven(c(proofed), "{}", async () => Response.json({ ok: false })), false);
    assert.equal(await peerClickProven(c(proofed), "{}", async () => new Response("x", { status: 500 })), false);
    assert.equal(await peerClickProven(c(proofed), "{}", async () => { throw new Error("down"); }), false);
  });
});

describe("landing and answering the merge queue: the user's own page, or a proven click from another of their computers", async () => {
  const p = await project("merge-acts");
  const doors = (): [string, string, Record<string, unknown>][] => [
    ["the Overseer's Merge on a coding worktree", `/api/projects/${p.id}/overseer/worktrees/merge`, { sessionId: "s1" }],
    ["Merge Branch on a proposed run", `/api/projects/${p.id}/runtime/merge`, { hash: "sha256:x" }],
  ];
  test("every caller that isn't the user is refused 403; the page passes the gate (the route's own checks answer)", async () => {
    for (const [door, url, body] of doors()) {
      for (const [who, headers, env] of [...notTheUser(), ["a blank chat key", { "x-sova-caller": "" }, undefined] as const]) {
        const r = await call("POST", url, body, headers as Record<string, string>, env as Record<string, unknown> | undefined);
        assert.equal(r.status === 403 || (r.status === 200 && (await r.clone().json() as { error?: { code?: string } }).error?.code === "forbidden"), true, `${door}, ${who}: ${r.status} ${await r.clone().text()}`);
      }
      const page = await call("POST", url, body, pageHeaders());
      const t = await page.text();
      assert.equal(page.status !== 403 && !/"code":"forbidden"/.test(t), true, `${door}, the page: ${page.status} ${t.slice(0, 300)}`);
    }
  });
  test("both services routes tell the queue who calls: the page (or a proven peer click) only is the user; a chat's key, blank too, is a chat", async () => {
    const engine = projectEngine();
    const real = engine.run;
    const seen: { notPage?: boolean; fromChat?: true }[] = [];
    engine.run = (async (_verb: string, _body: unknown, caller: { notPage?: boolean; fromChat?: true }) => (seen.push({ notPage: caller.notPage, fromChat: caller.fromChat }), { v: 1, ok: true })) as never;
    const token = pageHeaders().cookie!.split("=")[1]!;
    try {
      for (const url of ["/api/project-services/merge.add", "/api/project-services/merge.answer", "/api/project-services/merge.cancel"]) {
        seen.length = 0;
        for (const headers of [{ [TOKEN]: token }, { "x-sova-caller": "k" }, { "x-sova-caller": "" }, {}, pageHeaders()]) await call("POST", url, { project: p.dir, branch: "feat/x", entry: "mq_x", answer: "accept" }, headers);
        assert.deepEqual(seen, [{ notPage: true, fromChat: undefined }, { notPage: true, fromChat: true }, { notPage: true, fromChat: true }, { notPage: true, fromChat: undefined }, { notPage: undefined, fromChat: undefined }], url);
        seen.length = 0;
        const relayed = { "X-Sova-Click-Proof": "p", "X-Forwarded-Host": "h" };
        setClickAskForTest(async () => Response.json({ ok: true }));
        await call("POST", url, { project: p.dir, branch: "feat/x" }, relayed, { meshPeer: { id: "other" } });
        setClickAskForTest(async () => Response.json({ ok: false }));
        await call("POST", url, { project: p.dir, branch: "feat/x" }, relayed, { meshPeer: { id: "other" } });
        assert.deepEqual(seen.map((x) => x.notPage), [undefined, true], `${url}: a proven peer click is the user; a denied one isn't`);
      }
      // The reads ask nothing of the page.
      seen.length = 0;
      await call("POST", "/api/project-services/merge.status", { project: p.dir }, { [TOKEN]: token });
      assert.deepEqual(seen, [{ notPage: undefined, fromChat: undefined }]);
    } finally {
      engine.run = real;
      setClickAskForTest(null);
    }
  });
  test("a click from another of the user's computers: passes when its host confirms the proof, refused when it doesn't or there is none", async () => {
    const relayed = { "X-Sova-Click-Proof": "p", "X-Forwarded-Host": "h" };
    const peer = { meshPeer: { id: "other" } };
    const forbidden = async (r: Response) => r.status === 403 || /"code":"forbidden"/.test(await r.clone().text());
    try {
      for (const [door, url, body] of doors()) {
        setClickAskForTest(async () => Response.json({ ok: true }));
        assert.equal(await forbidden(await call("POST", url, body, relayed, peer)), false, `${door}: a proven click`);
        setClickAskForTest(async () => Response.json({ ok: false }));
        assert.equal(await forbidden(await call("POST", url, body, relayed, peer)), true, `${door}: a proof its host denies`);
        setClickAskForTest(async () => Response.json({ ok: true }));
        assert.equal(await forbidden(await call("POST", url, body, { "X-Forwarded-Host": "h" }, peer)), true, `${door}: a relay with no proof`);
      }
    } finally {
      setClickAskForTest(null);
    }
  });
});
