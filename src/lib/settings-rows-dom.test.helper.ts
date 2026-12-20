/**
 * Test-only DOM query helper for Solid's renderToString (SSR) output of the Settings kit rows (rows test
 * consolidation, C1/R1). Import-only helper, never runtime: it parses the rendered HTML into plain nodes so tests ask
 * for marks, roles, aria wiring, labels (by `for` or accessible text), options as nodes (value/text/selected/disabled/
 * optgroup) and text/checked/disabled state, instead of matching markup strings or class names.
 *
 * The parser is deliberately small and exact: it keeps attribute booleans (`disabled`, `checked`, `selected`,
 * `readonly`) as present/absent, decodes HTML entities once, never trims or collapses a node's raw value (`raw`),
 * and keeps every element so queries can resolve ids (labels and aria-describedby) against the whole render.
 */
import { renderToString } from "solid-js/web";

interface SsrNode {
  /** Lower-case tag name, or "#text" for a text node. */
  tag: string;
  attrs: Record<string, string>;
  children: SsrNode[];
  parent: SsrNode | null;
  /** Text content for a "#text" node. */
  text?: string;
}

interface SsrOption {
  node: SsrNode;
  value: string;
  text: string;
  selected: boolean;
  disabled: boolean;
  title: string | undefined;
  mark: string | undefined;
  /** The enclosing optgroup's label, when grouped. */
  group: string | undefined;
}

interface Ssr {
  readonly html: string;
  readonly root: SsrNode;
  byTag(tag: string, scope?: SsrNode): SsrNode[];
  byMark(mark: string, tag?: string, scope?: SsrNode): SsrNode[];
  mark(mark: string, tag?: string): SsrNode;
  byAttr(name: string, value: string, tag?: string, scope?: SsrNode): SsrNode[];
  byId(id: string): SsrNode | undefined;
  byClass(cls: string, scope?: SsrNode): SsrNode[];
  role(role: string, scope?: SsrNode): SsrNode[];
  one(tag: string, scope?: SsrNode): SsrNode;
  attr(node: SsrNode, name: string): string | undefined;
  aria(node: SsrNode, name: string): string | undefined;
  classes(node: SsrNode): string[];
  text(node: SsrNode): string;
  raw(node: SsrNode): string;
  name(node: SsrNode): string;
  labelFor(target: SsrNode | string): SsrNode | undefined;
  labelText(target: SsrNode | string): string;
  legend(fieldset: SsrNode): SsrNode | undefined;
  checked(node: SsrNode): boolean;
  disabled(node: SsrNode): boolean;
  readOnly(node: SsrNode): boolean;
  ariaDisabled(node: SsrNode): boolean;
  describedBy(node: SsrNode): string[];
  descText(node: SsrNode): string;
  options(select: SsrNode): SsrOption[];
  optgroups(select: SsrNode): string[];
  controls(scope?: SsrNode): SsrNode[];
  outline(scope?: SsrNode, opts?: { blank?: readonly SsrNode[]; dropAttrs?: readonly string[] }): string;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    switch (e) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "nbsp":
        return "\u00a0";
      default:
        return whole;
    }
  });
}

function parseAttrs(src: string): { attrs: Record<string, string>; selfClose: boolean } {
  const attrs: Record<string, string> = {};
  let i = 0;
  let selfClose = false;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i]!)) i++;
    if (i >= src.length) break;
    if (src[i] === "/" && src.slice(i + 1).trim() === "") {
      selfClose = true;
      break;
    }
    if (src[i] === ">") break;
    let start = i;
    while (i < src.length && !/[\s=/>]/.test(src[i]!)) i++;
    const name = src.slice(start, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }
    while (i < src.length && /\s/.test(src[i]!)) i++;
    let value = "";
    if (src[i] === "=") {
      i++;
      while (i < src.length && /\s/.test(src[i]!)) i++;
      const quote = src[i];
      if (quote === '"' || quote === "'") {
        i++;
        start = i;
        while (i < src.length && src[i] !== quote) i++;
        value = src.slice(start, i);
        if (i < src.length) i++;
      } else {
        start = i;
        while (i < src.length && !/[\s>]/.test(src[i]!)) i++;
        value = src.slice(start, i);
      }
    }
    attrs[name] = decode(value);
  }
  return { attrs, selfClose };
}

function parseSsrHtml(input: string): SsrNode {
  const html = input.replace(/<!--[\s\S]*?-->/g, "");
  const root: SsrNode = { tag: "#root", attrs: {}, children: [], parent: null };
  const stack: SsrNode[] = [root];
  const addText = (s: string) => {
    if (!s) return;
    const parent = stack[stack.length - 1]!;
    parent.children.push({ tag: "#text", attrs: {}, children: [], parent, text: decode(s) });
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      addText(html.slice(i));
      break;
    }
    if (lt > i) addText(html.slice(i, lt));
    if (html.startsWith("</", lt)) {
      const gt = html.indexOf(">", lt + 2);
      const name = html.slice(lt + 2, gt < 0 ? html.length : gt).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.tag === name) {
          stack.length = k;
          break;
        }
      }
      i = gt < 0 ? html.length : gt + 1;
      continue;
    }
    let j = lt + 1;
    let quote = "";
    while (j < html.length) {
      const ch = html[j]!;
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
      j++;
    }
    const rawTag = html.slice(lt + 1, j);
    const m = /^([a-zA-Z][^\s/>]*)/.exec(rawTag);
    if (!m) {
      addText(html.slice(lt, j + 1));
      i = j + 1;
      continue;
    }
    const tag = m[1]!.toLowerCase();
    const { attrs, selfClose } = parseAttrs(rawTag.slice(m[0].length));
    const node: SsrNode = { tag, attrs, children: [], parent: stack[stack.length - 1]! };
    stack[stack.length - 1]!.children.push(node);
    if (!selfClose && !VOID.has(tag)) stack.push(node);
    i = j + 1;
  }
  return root;
}

const collapse = (s: string): string => s.replace(/[ \t\r\n\f\v]+/g, " ").replace(/^ /, "").replace(/ $/, "");

function walk(node: SsrNode, f: (n: SsrNode) => void): void {
  f(node);
  for (const c of node.children) walk(c, f);
}

function textContent(node: SsrNode, skipHidden = false): string {
  if (node.tag === "#text") return node.text ?? "";
  if (skipHidden && node.attrs["aria-hidden"] === "true") return "";
  return node.children.map((c) => textContent(c, skipHidden)).join("");
}

export function renderSsrHtml(f: () => unknown): string {
  return renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

export function domOf(input: string | (() => unknown)): Ssr {
  const html = typeof input === "function" ? renderSsrHtml(input) : input;
  const root = parseSsrHtml(html);
  const all = (tag: string, scope: SsrNode = root): SsrNode[] => {
    const out: SsrNode[] = [];
    walk(scope, (n) => {
      if (n.tag === tag.toLowerCase()) out.push(n);
    });
    return out;
  };
  const attr = (node: SsrNode, name: string): string | undefined => node.attrs[name.toLowerCase()];
  const has = (node: SsrNode, name: string): boolean => Object.hasOwn(node.attrs, name.toLowerCase());
  const aria = (node: SsrNode, name: string): string | undefined => attr(node, name.startsWith("aria-") ? name : `aria-${name}`);
  const byMark = (mark: string, tag?: string, scope: SsrNode = root): SsrNode[] => {
    const out: SsrNode[] = [];
    walk(scope, (n) => {
      if (n.attrs["data-item"] === mark && (!tag || n.tag === tag.toLowerCase())) out.push(n);
    });
    return out;
  };
  const mark = (m: string, tag?: string): SsrNode => {
    const found = byMark(m, tag);
    if (found.length !== 1) throw new Error(`expected exactly one element marked "${m}"${tag ? ` <${tag}>` : ""}, found ${found.length}`);
    return found[0]!;
  };
  const byId = (id: string): SsrNode | undefined => {
    let hit: SsrNode | undefined;
    walk(root, (n) => {
      if (!hit && n.attrs.id === id) hit = n;
    });
    return hit;
  };
  const byClass = (cls: string, scope: SsrNode = root): SsrNode[] => {
    const out: SsrNode[] = [];
    walk(scope, (n) => {
      if (n.tag !== "#text" && (n.attrs.class ?? "").split(/\s+/).includes(cls)) out.push(n);
    });
    return out;
  };
  const labelFor = (target: SsrNode | string): SsrNode | undefined => {
    if (typeof target === "string") return all("label").find((l) => attr(l, "for") === target);
    const id = attr(target, "id");
    const direct = id ? all("label").find((l) => attr(l, "for") === id) : undefined;
    if (direct) return direct;
    // A wrapping label names the control only when it has no `for` of its own; a label pointing at another id
    // must not associate through ancestry.
    for (let cur = target.parent; cur; cur = cur.parent) {
      if (cur.tag === "label" && attr(cur, "for") === undefined) return cur;
    }
    return undefined;
  };
  const visibleText = (node: SsrNode): string => collapse(textContent(node, true));
  const idsOf = (ids: string): string[] => ids.split(/\s+/).filter(Boolean);
  const descNodes = (node: SsrNode): SsrNode[] => {
    const ids = idsOf(aria(node, "describedby") ?? "");
    return ids.map((id) => {
      const hit = byId(id);
      if (!hit) throw new Error(`aria-describedby on <${node.tag}> names "${id}", which is not in the render`);
      return hit;
    });
  };
  const labelText = (target: SsrNode | string): string => {
    if (typeof target === "string") {
      const l = labelFor(target);
      return l ? visibleText(l) : "";
    }
    const ariaLabel = aria(target, "label");
    if (ariaLabel !== undefined && ariaLabel.trim() !== "") return collapse(ariaLabel);
    const labelledBy = aria(target, "labelledby");
    if (labelledBy) {
      return idsOf(labelledBy)
        .map((id) => {
          const hit = byId(id);
          if (!hit) throw new Error(`aria-labelledby on <${target.tag}> names "${id}", which is not in the render`);
          return visibleText(hit);
        })
        .filter(Boolean)
        .join(" ");
    }
    const l = labelFor(target);
    if (l) return visibleText(l);
    const leg = target.tag === "fieldset" ? all("legend", target)[0] : undefined;
    if (leg) return visibleText(leg);
    return "";
  };
  const options = (select: SsrNode): SsrOption[] => {
    const out: SsrOption[] = [];
    const visit = (n: SsrNode, group: string | undefined) => {
      for (const c of n.children) {
        if (c.tag === "option") {
          out.push({
            node: c,
            value: attr(c, "value") ?? "",
            text: collapse(textContent(c)),
            selected: has(c, "selected") && attr(c, "selected") !== "false",
            disabled: has(c, "disabled") && attr(c, "disabled") !== "false",
            title: attr(c, "title"),
            mark: attr(c, "data-item"),
            group,
          });
        } else if (c.tag === "optgroup") {
          visit(c, attr(c, "label") ?? "");
        } else if (c.tag !== "#text") {
          visit(c, group);
        }
      }
    };
    visit(select, undefined);
    return out;
  };
  const outline = (scope: SsrNode = root, opts: { blank?: readonly SsrNode[]; dropAttrs?: readonly string[] } = {}): string => {
    const blank = new Set(opts.blank ?? []);
    const drop = new Set((opts.dropAttrs ?? []).map((a) => a.toLowerCase()));
    const ser = (n: SsrNode): string => {
      if (n.tag === "#text") return JSON.stringify(n.text ?? "");
      if (blank.has(n)) return `<${n.tag}:slot>`;
      const attrs = Object.entries(n.attrs)
        .filter(([k]) => !drop.has(k))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
        .join(" ");
      return `<${n.tag}${attrs ? ` ${attrs}` : ""}>${n.children.map(ser).join("")}</${n.tag}>`;
    };
    return ser(scope);
  };
  return {
    html,
    root,
    byTag: all,
    byMark,
    mark,
    byAttr: (name, value, tag, scope = root) => {
      const out: SsrNode[] = [];
      walk(scope, (n) => {
        if (attr(n, name) === value && (!tag || n.tag === tag.toLowerCase())) out.push(n);
      });
      return out;
    },
    byId,
    byClass,
    role: (r, scope = root) => {
      const out: SsrNode[] = [];
      walk(scope, (n) => {
        if (n.tag !== "#text" && n.attrs.role === r) out.push(n);
      });
      return out;
    },
    one: (tag, scope = root) => {
      const found = all(tag, scope);
      if (found.length !== 1) throw new Error(`expected exactly one <${tag}>, found ${found.length}`);
      return found[0]!;
    },
    attr,
    aria,
    classes: (node) => (node.attrs.class ?? "").split(/\s+/).filter(Boolean),
    text: (node) => collapse(textContent(node)),
    raw: (node) => textContent(node),
    name: (node) => {
      const explicit = labelText(node);
      if (explicit) return explicit;
      return visibleText(node);
    },
    labelFor,
    labelText,
    legend: (fieldset) => all("legend", fieldset)[0],
    checked: (node) => (has(node, "checked") && attr(node, "checked") !== "false") || aria(node, "checked") === "true",
    disabled: (node) => has(node, "disabled") && attr(node, "disabled") !== "false",
    readOnly: (node) => (has(node, "readonly") && attr(node, "readonly") !== "false") || aria(node, "readonly") === "true",
    ariaDisabled: (node) => aria(node, "disabled") === "true",
    describedBy: (node) => idsOf(aria(node, "describedby") ?? ""),
    descText: (node) => descNodes(node).map((n) => collapse(textContent(n))).join(" "),
    options,
    optgroups: (select) => {
      const out: string[] = [];
      const visit = (n: SsrNode) => {
        for (const c of n.children) {
          if (c.tag === "optgroup") {
            out.push(attr(c, "label") ?? "");
            visit(c);
          } else if (c.tag !== "option" && c.tag !== "#text") visit(c);
        }
      };
      visit(select);
      return out;
    },
    controls: (scope = root) => {
      const out: SsrNode[] = [];
      walk(scope, (n) => {
        if (["input", "select", "textarea", "button"].includes(n.tag)) out.push(n);
      });
      return out;
    },
    outline,
  };
}
