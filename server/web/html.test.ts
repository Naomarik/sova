// The plain reader's HTML to text: the main part kept as light Markdown, chrome and code dropped.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeEntities, htmlToText, isChrome, titleOf } from "./html";

const PAGE = `<!doctype html><html><head><title>A &amp; B — Guide</title><style>.x{}</style><script>var steal=1</script></head>
<body>
<header class="site-header"><a href="/">Home</a> <a href="/login">Log in</a></header>
<nav><ul><li><a href="/1">Menu one</a></li></ul></nav>
<div id="cookie-consent">We use cookies</div>
<div class="interlanguage-links"><a href="https://fr.example.org">Français</a></div>
<main>
  <h1>The &ldquo;Title&rdquo;</h1>
  <p>First <b>bold</b> and <em>soft</em> words with a <a href="/docs/x?y=1#z">relative link</a> and <code>inline()</code>.</p>
  <div aria-hidden="true">hidden decoy</div>
  <p hidden>also hidden</p>
  <span style="display: none">invisible</span>
  <ul><li>one</li><li>two<ol><li>nested</li></ol></li></ul>
  <pre><code>line 1
  indented &lt;tag&gt;</code></pre>
  <table><tr><th>K</th><th>V</th></tr><tr><td>a</td><td>1</td></tr></table>
  <script>document.write("no")</script>
  <noscript>enable js</noscript>
  <p>Caf&eacute; &#233; &#x1F600; &nbsp;end</p>
  ${"<p>Filler sentence to make the main part long enough to be chosen.</p>".repeat(10)}
</main>
<footer>© footer text</footer>
</body></html>`;

test("the page's main part comes out as light Markdown, without chrome, scripts or hidden parts", () => {
  const out = htmlToText(PAGE, "https://example.org/base/page");
  assert.match(out, /^# The “Title”/);
  assert.match(out, /First \*\*bold\*\* and _soft_ words with a \[relative link\]\(https:\/\/example\.org\/docs\/x\?y=1#z\) and `inline\(\)`\./);
  assert.match(out, /- one\n- two\n {2}1\. nested/);
  assert.match(out, /```\nline 1\n {2}indented <tag>\n```/);
  assert.match(out, /\| K \| V \|\n\| a \| 1 \|/);
  assert.match(out, /Caf\S* é 😀/);
  for (const gone of ["steal", "Log in", "Menu one", "cookies", "Français", "hidden decoy", "also hidden", "invisible", "document.write", "enable js", "footer text", ".x{}"])
    assert.ok(!out.includes(gone), gone);
  assert.ok(!/\n{3,}/.test(out), "no runs of blank lines");
  assert.equal(titleOf(PAGE), "A & B — Guide");
});

test("without <main> or a long <article>, the body is read; unknown entities stay as written", () => {
  assert.equal(htmlToText("<html><body><p>Just this.</p><p>And &bogus; this.</p></body></html>"), "Just this.\n\nAnd &bogus; this.");
  assert.equal(decodeEntities("&lt;&#60;&#x3c;&amp;amp;"), "<<<&amp;");
});

test("chrome is told by role, class or id words, never by a word inside another", () => {
  assert.equal(isChrome("div", '<div role="navigation">'), true);
  assert.equal(isChrome("div", '<div class="main-nav wide">'), true);
  assert.equal(isChrome("ul", '<ul id="toc">'), true);
  assert.equal(isChrome("div", '<div class="canvas-content">'), false);
  assert.equal(isChrome("div", '<div class="adventure">'), false);
  assert.equal(isChrome("article", '<article class="nav">'), false);
});
