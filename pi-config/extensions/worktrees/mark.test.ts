// Run: see pi-config/README.md "Tests" (the worktrees line).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chatToken, cleanUnchecked, MARK_ROUTE, NOT_IN_SOVA, parseMarkRequest, postMark, UNCHECKED_MAX } from "./mark.ts";

const SHA = "a".repeat(40);
const req = { action: "done" as const, path: "/w/repo-x", branch: "feat/x", commit: SHA };

/** A one-route server answering each request with `reply`; it records what it was sent. */
async function server(reply: (body: unknown) => { status: number; body: string }) {
	const seen: { url?: string; method?: string; headers: IncomingMessage["headers"]; body: unknown }[] = [];
	const s = createServer((r, res) => {
		let raw = "";
		r.on("data", (c) => (raw += c));
		r.on("end", () => {
			const body = raw ? JSON.parse(raw) : null;
			seen.push({ url: r.url, method: r.method, headers: r.headers, body });
			const out = reply(body);
			res.writeHead(out.status, { "content-type": "application/json" }).end(out.body);
		});
	});
	await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
	const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
	return { url, seen, close: () => new Promise<void>((ok) => s.close(() => ok())) };
}

test("postMark sends the request to the route with the token and this chat's key, and returns the server's answer", async () => {
	const s = await server(() => ({ status: 200, body: JSON.stringify({ ok: true, state: "ready", text: "feat/x is Ready to land." }) }));
	try {
		const answer = await postMark({ ...req, unchecked: "the browser view" }, { SOVA_URL: s.url, SOVA_CALLER_KEY: "key-1234567890abcdef", SOVA_TOKEN: "tok" });
		assert.deepEqual(answer, { ok: true, state: "ready", text: "feat/x is Ready to land." });
		assert.equal(s.seen.length, 1);
		assert.equal(s.seen[0]!.url, MARK_ROUTE);
		assert.equal(s.seen[0]!.method, "POST");
		assert.equal(s.seen[0]!.headers["x-sova-caller"], "key-1234567890abcdef");
		assert.equal(s.seen[0]!.headers["x-sova-token"], "tok");
		assert.deepEqual(s.seen[0]!.body, { ...req, unchecked: "the browser view" });
	} finally {
		await s.close();
	}
});

test("postMark: a refusal comes back in the server's words; a garbled answer or a dead server is a refusal that says so; outside Sova nothing is sent", async () => {
	const answers = [
		{ status: 403, body: JSON.stringify({ ok: false, error: "Only the chat that owns feat/x can mark it. Nothing was marked." }) },
		{ status: 200, body: JSON.stringify({ ok: true, state: "landed", text: "?" }) },
		{ status: 502, body: "<html>" },
	];
	const s = await server(() => answers.shift()!);
	const env = { SOVA_URL: s.url, SOVA_CALLER_KEY: "key-1234567890abcdef", SOVA_TOKEN: "tok" };
	try {
		assert.deepEqual(await postMark(req, env), { ok: false, error: "Only the chat that owns feat/x can mark it. Nothing was marked." });
		const odd = await postMark(req, env);
		assert.equal(odd.ok, false);
		assert.match(!odd.ok ? odd.error : "", /HTTP 200\)\. Nothing was marked/);
		const bad = await postMark(req, env);
		assert.match(!bad.ok ? bad.error : "", /HTTP 502\)\. Nothing was marked/);
	} finally {
		await s.close();
	}
	assert.match(((await postMark({ ...req, action: "official" }, env)) as { error: string }).error, /nobody can say whether feat\/x's spec drafts were reviewed/);
	const dead = await postMark(req, env);
	assert.equal(dead.ok, false);
	assert.match(!dead.ok ? dead.error : "", /didn't answer .*wasn't changed/);
	let called = 0;
	const fake = (async () => (called++, new Response("{}"))) as unknown as typeof fetch;
	for (const e of [{}, { SOVA_URL: s.url }, { SOVA_CALLER_KEY: "key-1234567890abcdef" }]) assert.deepEqual(await postMark(req, e, fake), { ok: false, error: NOT_IN_SOVA });
	assert.equal(called, 0);
});

test("chatToken: SOVA_TOKEN, else the agent dir's sova/auth-token, else none", () => {
	const dir = mkdtempSync(join(tmpdir(), "mark-token-"));
	try {
		assert.equal(chatToken({ SOVA_TOKEN: " pinned ", PI_CODING_AGENT_DIR: dir }), "pinned");
		assert.equal(chatToken({ PI_CODING_AGENT_DIR: dir }), null);
		mkdirSync(join(dir, "sova"));
		writeFileSync(join(dir, "sova", "auth-token"), "from-file\n");
		assert.equal(chatToken({ PI_CODING_AGENT_DIR: dir }), "from-file");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("cleanUnchecked: one trimmed line, capped at the limit; blank is none", () => {
	assert.equal(cleanUnchecked("  the  browser\nview "), "the browser view");
	assert.equal(cleanUnchecked(" \n "), undefined);
	assert.equal(cleanUnchecked(42), undefined);
	const long = cleanUnchecked("x".repeat(UNCHECKED_MAX + 50))!;
	assert.equal(long.length, UNCHECKED_MAX);
	assert.ok(long.endsWith("…"));
});

test("parseMarkRequest: takes exactly the request shape; an over-long not-checked line is refused, never cut; undone drops it", () => {
	assert.deepEqual(parseMarkRequest(req), req);
	assert.deepEqual(parseMarkRequest({ ...req, unchecked: "  e2e  " }), { ...req, unchecked: "e2e" });
	assert.deepEqual(parseMarkRequest({ ...req, action: "official" }), { ...req, action: "official" });
	assert.deepEqual(parseMarkRequest({ ...req, action: "undone", unchecked: "e2e" }), { ...req, action: "undone" });
	assert.deepEqual(parseMarkRequest({ ...req, unchecked: "x".repeat(UNCHECKED_MAX) }), { ...req, unchecked: "x".repeat(UNCHECKED_MAX) });
	for (const bad of [null, [], { ...req, action: "land" }, { ...req, path: "rel/path" }, { ...req, branch: "" }, { ...req, commit: "abc" }, { ...req, unchecked: 3 }, { ...req, unchecked: "x".repeat(UNCHECKED_MAX + 1) }]) assert.equal(parseMarkRequest(bad), null, JSON.stringify(bad)?.slice(0, 80));
});
