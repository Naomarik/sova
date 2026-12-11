// A failed request's reason is plain and never empty, whatever shape the runtime's error has (no socket).
import assert from "node:assert/strict";
import { test } from "node:test";
import { requestErrorText } from "./http";

const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);

test("a failed request names its reason, never just the host", () => {
  const host = "example.com:81";
  // Bun's happy-eyeballs connect failure: an AggregateError with an empty message and a code.
  const bun = Object.assign(new AggregateError([], ""), { code: "ETIMEDOUT" });
  assert.equal(requestErrorText(bun, host), "couldn't connect to example.com:81 (timed out)");
  assert.equal(requestErrorText(new AggregateError([err("", { code: "ECONNREFUSED" })], ""), host), "couldn't connect to example.com:81 (connection refused)");
  assert.equal(requestErrorText(new AggregateError([err("socket hang up")], ""), host), "example.com:81: socket hang up");
  assert.equal(requestErrorText(err("getaddrinfo ENOTFOUND x", { code: "ENOTFOUND" }), host), "can't find example.com:81");
  assert.equal(requestErrorText(err("odd failure"), host), "example.com:81: odd failure");
  assert.equal(requestErrorText(err("", { code: "EWEIRD" }), host), "couldn't reach example.com:81 (EWEIRD)");
  assert.equal(requestErrorText(err(""), host), "couldn't reach example.com:81");
  // The guard's lookup failure keeps its code: the host is named once.
  assert.equal(requestErrorText(err("can't find x.example: getaddrinfo ENOTFOUND x.example", { code: "ENOTFOUND" }), "x.example"), "can't find x.example");
  // Over https, a hang-up before any answer is likely the certificate; over http just a hang-up.
  assert.equal(requestErrorText(err("", { code: "ECONNRESET" }), host, true), "example.com:81 closed the connection before answering (often a certificate or TLS problem)");
  assert.equal(requestErrorText(err("", { code: "ECONNRESET" }), host), "example.com:81 closed the connection");
  for (const e of [bun, err(""), {}, null, undefined]) assert.match(requestErrorText(e, host), /\S+ .*example\.com:81|example\.com:81\S* \S/);
});
