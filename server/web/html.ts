// A web page's readable text, from its HTML, with nothing but string handling: the main part of the
// page (its <main> or largest <article>, else its <body>) as light Markdown (headings, paragraphs,
// lists, links, code blocks, table rows), without scripts, styles, navigation, footers or forms' chrome.

const DROP = new Set(["script", "style", "noscript", "template", "svg", "math", "iframe", "object", "embed", "canvas", "head", "nav", "footer", "aside", "button", "select", "dialog"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "main", "header", "blockquote", "figure", "figcaption", "ul", "ol", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot",
  "form", "fieldset", "details", "summary", "address", "center", "hgroup", "body", "html",
]);

/** Containers a page's chrome sits in, and the names, roles and attributes that mark them as chrome. */
const CHROME_TAGS = new Set(["div", "ul", "ol", "section", "header", "span", "table", "form", "menu", "p", "a", "li"]);
const CHROME_NAME =
  /(?:^|[\s_-])(?:nav|navbar|navigation|menu|menubar|sidebar|breadcrumbs?|cookies?|consent|gdpr|banner|share|sharing|social|advert|adverts|ads|ad-slot|promo|skip-link|skiplink|language|languages|interlanguage|lang-list|toc|related|newsletter|subscribe|popup|modal|dropdown|portlet|masthead|site-header|site-footer|editsection|noprint|no-print|visually-hidden|sr-only|screen-reader-text)(?=$|[\s_-])/i;
const CHROME_ROLE = /^(?:navigation|banner|contentinfo|complementary|search|menu|menubar|dialog|alertdialog|tablist)$/i;

/** Whether an opening tag marks page chrome (navigation, banners, language lists, hidden parts), not content. Pure. */
export function isChrome(name: string, tag: string): boolean {
  if (/\shidden(?:[\s>=/]|$)/i.test(tag) || /aria-hidden\s*=\s*["']?true/i.test(tag) || /style\s*=\s*["'][^"']*display\s*:\s*none/i.test(tag)) return true;
  if (!CHROME_TAGS.has(name)) return false;
  const role = attr(tag, "role");
  if (role && CHROME_ROLE.test(role.trim())) return true;
  const names = `${attr(tag, "class") ?? ""} ${attr(tag, "id") ?? ""}`;
  return CHROME_NAME.test(names);
}

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  laquo: "«", raquo: "»", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", deg: "°", times: "×", divide: "÷", euro: "€", pound: "£", yen: "¥",
  cent: "¢", sect: "§", para: "¶", rarr: "→", larr: "←", uarr: "↑", darr: "↓", harr: "↔", minus: "−", le: "≤", ge: "≥", ne: "≠", plusmn: "±", frac12: "½",
  frac14: "¼", frac34: "¾", shy: "", zwj: "", zwnj: "", thinsp: " ", ensp: " ", emsp: " ", iexcl: "¡", iquest: "¿",
};

// The Latin-1 letters by name (é = &eacute;, Ñ = &Ntilde;, ...), built from their accents.
const ACCENTS: [string, string, string][] = [
  ["acute", "aeiouy", "áéíóúý"], ["grave", "aeiou", "àèìòù"], ["circ", "aeiou", "âêîôû"], ["uml", "aeiouy", "äëïöüÿ"], ["tilde", "ano", "ãñõ"], ["ring", "a", "å"], ["cedil", "c", "ç"], ["slash", "o", "ø"],
];
for (const [accent, bases, letters] of ACCENTS)
  [...bases].forEach((b, i) => {
    NAMED[`${b}${accent}`] = letters[i]!;
    NAMED[`${b.toUpperCase()}${accent}`] = letters[i]!.toUpperCase();
  });
Object.assign(NAMED, { aelig: "æ", AElig: "Æ", szlig: "ß", eth: "ð", ETH: "Ð", thorn: "þ", THORN: "Þ", oelig: "œ", OElig: "Œ" });

/** HTML character references decoded. Pure. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return NAMED[ref] ?? NAMED[ref.toLowerCase()] ?? whole;
  });
}

/** The page's <title>, decoded and trimmed, or "". Pure. */
export function titleOf(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1]!).replace(/\s+/g, " ").trim().slice(0, 300) : "";
}

/** The part of the page worth reading: its <main>, else its largest <article>, else its <body>, else all of it. Pure. */
function mainPart(html: string): string {
  const main = /<main\b[^>]*>([\s\S]*)<\/main>/i.exec(html);
  if (main && main[1]!.length > 500) return main[1]!;
  let best = "";
  for (const m of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) if (m[1]!.length > best.length) best = m[1]!;
  if (best.length > 1000) return best;
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(html) ?? /<body\b[^>]*>([\s\S]*)$/i.exec(html);
  return body ? body[1]! : html;
}

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
};

/** A page's HTML as readable light Markdown, links made absolute against `base`. Pure. */
export function htmlToText(html: string, base?: string): string {
  const src = mainPart(html.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ""));
  const out: string[] = [];
  let drop: string | null = null;
  let dropDepth = 0;
  let pre = 0;
  const list: ("ul" | "ol")[] = [];
  const counters: number[] = [];
  const links: { href: string; at: number }[] = [];
  let cellInRow = 0;
  const nl = (n = 1) => out.push(n === 2 ? "\n\n" : "\n");
  const tokens = src.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>|<[!?][^>]*>|[^<]+|</g);
  for (const t of tokens) {
    const tok = t[0];
    const name = t[1]?.toLowerCase();
    if (!name) {
      if (tok.startsWith("<!") || tok.startsWith("<?")) continue;
      if (drop) continue;
      out.push(pre ? decodeEntities(tok) : decodeEntities(tok).replace(/\s+/g, " "));
      continue;
    }
    const closing = tok[1] === "/";
    if (drop) {
      if (name === drop) dropDepth += closing ? -1 : tok.endsWith("/>") ? 0 : 1;
      if (dropDepth <= 0) drop = null;
      continue;
    }
    if (!closing && !VOID.has(name) && !tok.endsWith("/>") && (DROP.has(name) || isChrome(name, tok))) {
      drop = name;
      dropDepth = 1;
      continue;
    }
    if (/^h[1-6]$/.test(name)) {
      if (closing) nl(2);
      else out.push(`\n\n${"#".repeat(Number(name[1]))} `);
    } else if (name === "pre") {
      if (closing) {
        pre = Math.max(0, pre - 1);
        out.push("\n```\n\n");
      } else {
        pre++;
        out.push("\n\n```\n");
      }
    } else if (name === "code" && !pre) out.push("`");
    else if (name === "br") out.push(pre ? "\n" : "  \n");
    else if (name === "hr") out.push("\n\n---\n\n");
    else if (name === "ul" || name === "ol") {
      // A nested list follows its item's text; its items start their own lines.
      if (closing) {
        list.pop();
        counters.pop();
        if (!list.length) nl(2);
      } else {
        if (!list.length) nl(2);
        list.push(name);
        counters.push(0);
      }
    } else if (name === "li") {
      if (!closing) {
        const depth = Math.max(0, list.length - 1);
        const kind = list.at(-1);
        const mark = kind === "ol" ? `${(counters[counters.length - 1] = (counters.at(-1) ?? 0) + 1)}.` : "-";
        out.push(`\n${"  ".repeat(depth)}${mark} `);
      }
    } else if (name === "tr") {
      if (closing) out.push(" |\n");
      cellInRow = 0;
    } else if (name === "td" || name === "th") {
      if (!closing) out.push(cellInRow++ === 0 ? "| " : " | ");
    } else if (name === "a") {
      if (!closing) {
        const href = attr(tok, "href");
        let abs = "";
        try {
          abs = href && !href.startsWith("#") && !/^\s*javascript:/i.test(href) ? new URL(decodeEntities(href), base).href : "";
        } catch {
          abs = "";
        }
        links.push({ href: /^https?:/.test(abs) ? abs : "", at: out.length });
        out.push("");
      } else {
        const open = links.pop();
        if (open?.href) {
          const text = out.slice(open.at).join("").trim();
          if (text && text !== open.href) {
            out.splice(open.at, out.length - open.at, `[${text.replace(/\s+/g, " ")}](${open.href})`);
          }
        }
      }
    } else if (name === "img") {
      const alt = attr(tok, "alt");
      if (alt && alt.trim()) out.push(` [image: ${decodeEntities(alt).trim()}] `);
    } else if (name === "dt") {
      if (!closing) nl();
    } else if (BLOCK.has(name)) nl(2);
    else if (!VOID.has(name) && (name === "strong" || name === "b")) out.push("**");
    else if (!VOID.has(name) && (name === "em" || name === "i")) out.push("_");
  }
  return tidy(out.join(""));
}

/** Whitespace settled: no trailing spaces, at most one blank line in a row, empty markers dropped. Pure. */
function tidy(text: string): string {
  const lines: string[] = [];
  let inFence = false;
  for (const raw of text.split("\n")) {
    if (raw.trim() === "```") inFence = !inFence;
    // Runs of spaces become one; a list item keeps its indent, any other line loses its leading space.
    const indent = /^[ \t]+(?=(?:-|\d+\.) )/.exec(raw)?.[0] ?? "";
    const line = inFence ? raw.replace(/\s+$/, "") : indent + raw.trim().replace(/[ \t]+/g, " ");
    if (!inFence && (/^(\*\*|_|`)\s*\1$/.test(line.trim()) || /^[|\s]+$/.test(line))) continue;
    if (!line.trim() && !lines.at(-1)?.trim()) continue;
    lines.push(line);
  }
  return lines.join("\n").replace(/\n```\n+```\n/g, "\n").trim();
}

/** Whether a body looks like HTML (when the content type doesn't say). Pure. */
export const looksLikeHtml = (text: string): boolean => /^\s*(<!doctype html|<html\b|<head\b|<body\b)/i.test(text.slice(0, 1000));
