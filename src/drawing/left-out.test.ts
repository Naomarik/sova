// What an extension's page gets from the renderer it shares with the chat (§app.extensions/drawings): the same HTML,
// but for the few things that need a chat. The drawing itself is server/drawing-module-browser.integration.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderMarkdown, type OutsideSova } from "../lib/markdown";
import { KIND_ALIASES, KIND_WORDS } from "../vis/registry";
import { LEFT_OUT, leftOut } from "./left-out";

const OUTSIDE: OutsideSova = { app: "/", leftOut };
const outside = (text: string) => renderMarkdown(text, false, undefined, undefined, OUTSIDE);
const fence = (word: string, body = "a -> b") => `\`\`\`vis ${word}\n${body}\n\`\`\``;

test("no kind the chat draws is left out, whatever word asks for it", () => {
  for (const word of [...KIND_WORDS, ...Object.keys(KIND_ALIASES)]) assert.equal(leftOut(word), null, word);
});

test("what is left out shows its source and says why", () => {
  for (const [word, why] of [...Object.entries(LEFT_OUT), ["acme.map", leftOut("acme.map")!], ["project.<b>", leftOut("project.<b>")!]] as const) {
    const r = outside(fence(word, "secret <i>source</i>"));
    assert.deepEqual(r.visuals, [], word);
    assert.match(r.html, /<pre><code>secret &lt;i&gt;source&lt;\/i&gt;\n<\/code><\/pre>/, word);
    assert.ok(r.html.includes(why.replaceAll("'", "&#39;")) || r.html.includes(why), `${word}: ${r.html}`);
    assert.doesNotMatch(r.html, /<b>/);
  }
});

test("text without anything that needs a chat is the chat's own HTML", () => {
  const text = ["# Hi", "a [link](https://example.com) and `code` <b>html</b>", "| a |\n|---|\n| 1 |", "```ts\nconst a = 1;\n```", fence("flow"), fence("flow", "??? !!"), fence("nosuchkind"), "![alt](/tmp/x.png)"].join("\n\n");
  const chat = renderMarkdown(text);
  const page = outside(text);
  assert.equal(page.html, chat.html);
  assert.deepEqual(page.visuals, chat.visuals);
  assert.equal(chat.visuals.length, 1);
});

test("a link into Sova opens Sova in the whole tab, and a card ref is its words", () => {
  assert.match(outside("[usage](#/usage)").html, /<a class="md-app-link" href="\/#\/usage" target="_top">usage<\/a>/);
  assert.match(outside("sova://s/abc").html, /href="\/#\/sid\/abc" target="_top"/);
  assert.equal(outside("see [c_5](#c_5).").html, "<p>see c_5.</p>\n");
  assert.match(renderMarkdown("[usage](#/usage)").html, /<a class="md-app-link" href="#\/usage">/, "the chat's own is unchanged");
});
