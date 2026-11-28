// POST /api/links/open {url}: the user's own click on an outside link, in Sova's app window on this
// computer, hands the link to their normal browser (server/link-launcher.ts). Only that click passes:
// the operator's page (its cookie, on the main listener's own socket), from loopback with no proxy in
// between (a phone through `tailscale serve` is loopback too, and is refused by its headers), with a
// loopback Origin and a same-origin fetch, never from an extension's page or a frame. A chat, a
// script, an extension, a peer (and anything relayed through /peer/<id>/) and the Overseer are refused.

import type { Context, Hono } from "hono";
import { isLoopbackHost } from "../shared/loopback-host";
import { isDirectLocal } from "./compression";
import { openInBrowser, outsideUrl } from "./link-launcher";
import { pageFrameRefusal, yourClickBody, yourClickRefusal } from "./page-only";

/** A loopback Origin: http(s) to a host the page calls loopback too (shared/loopback-host.ts). */
export function loopbackOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  return isLoopbackHost(u.hostname);
}

/** The 403 for anything but the user's own click in their page on this computer, or null. */
export function notLocalClick(c: Context): Response | null {
  const notYou = yourClickRefusal(c, "openLink");
  if (notYou) return notYou;
  const frame = pageFrameRefusal(c, "A link opens in your browser only from Sova's own page. Nothing was opened.");
  if (frame) return frame;
  const env = c.env as { incoming?: Parameters<typeof isDirectLocal>[0] } | undefined;
  const sameOrigin = (c.req.header("sec-fetch-site") ?? "").toLowerCase() === "same-origin";
  if (!env?.incoming || !isDirectLocal(env.incoming) || !loopbackOrigin(c.req.header("origin")) || !sameOrigin)
    return c.json(yourClickBody("openLink", "script"), 403);
  return null;
}

export function registerLinkOpenRoutes(app: Hono, open: (url: string) => Promise<{ ok: true } | { ok: false; error: string }> = openInBrowser): void {
  app.post("/api/links/open", async (c) => {
    const no = notLocalClick(c);
    if (no) {
      console.log(`[links] open refused: not the user's click in this computer's page`);
      return no;
    }
    let body: { url?: unknown };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ ok: false, error: "Send { url }." }, 400);
    }
    const url = outsideUrl(body?.url);
    if (!url) return c.json({ ok: false, error: "Only an http or https address opens in your browser. Nothing was opened." }, 400);
    const r = await open(url);
    return c.json(r, r.ok ? 200 : 502);
  });
}
