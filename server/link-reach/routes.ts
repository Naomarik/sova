import { randomBytes } from "node:crypto";
import type { Context, Hono } from "hono";
import { LINK_NETWORKS_PATH, REACH_PATH, REACH_STATE_PATH, REACH_WAIT_PATH } from "../../shared/link-reach";
import { fromTourRecorder, presentsPageCookie } from "../auth";
import { localRequest } from "../mesh/proxy";
import { onTrustedListener } from "../networks/live";
import { canonicalIp } from "../share/security";
import { pageFrameRefusal, yourClickBody, yourClickRefusal } from "../page-only";
import { carryPort, forwarderAt, linkNetworksFresh, reachState, type RequestPlace } from "./carry";
import { safeTo, TICKET_PATH } from "./forwarder";

// Localhost links opened from another device: the page's read of this computer's networks, the act that makes a
// copy's port reachable on one (only the user's own click in their page, from any device they are signed in on),
// the holding page a menu row opens at, its poll, and the sign-in hop of a trusted network's forwarder.
// Never a peer's call or one relayed through a peer, never a guided-tour recorder.

const FORBIDDEN = { error: "Forbidden" } as const;
const notHere = (c: Context): Response | null => (!localRequest(c) || fromTourRecorder((n) => c.req.header(n)) ? c.json(FORBIDDEN, 403) : null);

/** The 403 for anything but the user's own click in their page (on this computer or any device signed in), or null. */
export function notYourClick(c: Context): Response | null {
  const refused = notHere(c) ?? yourClickRefusal(c, "reachLink");
  if (refused) return refused;
  const frame = pageFrameRefusal(c, "A copy opens on another network only from Sova's own page. Nothing was changed.");
  if (frame) return frame;
  // A fetch from Sova's own page, never a form or a page elsewhere (the cookie is SameSite=Strict as well). A browser
  // that never says where a request came from (Safari before iOS 16.4) is told so, rather than taken for a script.
  const site = c.req.header("sec-fetch-site");
  if (site === undefined) return c.json({ error: "This browser doesn't say that the request came from Sova's own page, so nothing was changed. Update it (on an iPhone, iOS 16.4 or later) and try again.", yourClick: true }, 403);
  if (site.toLowerCase() !== "same-origin") return c.json(yourClickBody("reachLink", "script"), 403);
  return null;
}

const portOf = (v: string | undefined | null): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
};

/** Where a request came in: a trusted listener's own address, and the Host's name. */
function placeOf(c: Context): RequestPlace {
  const incoming = (c.env as { incoming?: { socket?: { localAddress?: string } } } | undefined)?.incoming;
  const local = incoming?.socket?.localAddress;
  const trustedAddress = onTrustedListener(incoming) && local ? canonicalIp(local.replace(/%.*$/, "")) : null;
  let hostname: string | null = null;
  try {
    hostname = new URL(`http://${c.req.header("host") ?? ""}`).hostname || null;
  } catch {
    hostname = null;
  }
  return { trustedAddress, hostname };
}


/** The holding page: polls the state, then replaces itself with the copy's address, or says why it couldn't. */
export function waitPage(network: string, port: number, to: string, nonce: string): string {
  const data = JSON.stringify({ network, port, to, state: REACH_STATE_PATH }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Making this copy reachable…</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText}
main{max-width:30rem;padding:2rem 1.5rem;line-height:1.5}
h1{font-size:1.15rem;font-weight:600;margin:0 0 .5rem}
p{margin:.5rem 0;opacity:.85}
a{color:LinkText}
</style></head>
<body><main><h1 id="t">Making this copy reachable…</h1><p id="m">Port ${port}. This takes a moment.</p><p id="a" hidden></p></main>
<script nonce="${nonce}">
(() => {
  const d = ${data};
  const t = document.getElementById("t"), m = document.getElementById("m"), a = document.getElementById("a");
  const q = "?" + new URLSearchParams({ network: d.network, port: String(d.port) }).toString();
  const started = Date.now();
  const say = (title, text) => { t.textContent = title; m.textContent = text; };
  const tick = async () => {
    let s;
    try {
      const r = await fetch(d.state + q, { credentials: "same-origin", cache: "no-store" });
      s = r.ok ? await r.json() : { state: "failed", error: r.status === 401 ? "Sign in to Sova on this device first." : "Sova couldn't say how it went (" + r.status + ")." };
    } catch { s = { state: "working" }; }
    if (s.state === "ready" && s.url) {
      const dest = s.url + d.to;
      if (s.warning) {
        say("Reachable, but the copy may refuse this name", s.warning);
        const link = document.createElement("a"); link.href = dest; link.textContent = "Open it anyway"; a.replaceChildren(link); a.hidden = false;
        return;
      }
      location.replace(dest);
      return;
    }
    if (s.state === "failed") { say("This copy couldn't be made reachable", s.error || "Sova couldn't make it reachable."); return; }
    if (s.state === "idle" && Date.now() - started > 15000) { say("Nothing asked to open this copy", "Choose the row again in the link's menu in Sova."); return; }
    if (Date.now() - started > 90000) { say("This is taking too long", "Close this tab and try the row again."); return; }
    setTimeout(tick, 600);
  };
  tick();
})();
</script></body></html>`;
}

export function registerLinkReachRoutes(app: Hono<any>): void {
  app.get(LINK_NETWORKS_PATH, async (c) => {
    c.header("Cache-Control", "no-store");
    return notHere(c) ?? c.json(await linkNetworksFresh(placeOf(c)));
  });

  app.post(REACH_PATH, async (c) => {
    c.header("Cache-Control", "no-store");
    const no = notYourClick(c);
    if (no) {
      console.log("[link-reach] refused: not the user's click in their page");
      return no;
    }
    let body: { port?: unknown; network?: unknown };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ ok: false, code: "failed", error: "Send { port, network }." }, 400);
    }
    const port = portOf(String(body?.port ?? ""));
    if (!port || typeof body.network !== "string" || !body.network) return c.json({ ok: false, code: "failed", error: "Send { port, network }." }, 400);
    const answer = await carryPort(body.network, port);
    return c.json(answer, answer.ok ? 200 : answer.code === "failed" ? 502 : 409);
  });

  app.get(REACH_STATE_PATH, async (c) => {
    c.header("Cache-Control", "no-store");
    const refused = notHere(c);
    if (refused) return refused;
    const port = portOf(c.req.query("port"));
    const network = c.req.query("network");
    if (!port || !network) return c.json({ error: "Send port and network." }, 400);
    return c.json(await reachState(network, port));
  });

  app.get(REACH_WAIT_PATH, (c) => {
    const refused = notHere(c);
    if (refused) return refused;
    const port = portOf(c.req.query("port"));
    const network = c.req.query("network");
    if (!port || !network) return c.text("This link is missing its port or network.", 400);
    const nonce = randomBytes(16).toString("base64");
    return c.html(waitPage(network, port, safeTo(c.req.query("to")), nonce), 200, {
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
  });

  // A trusted network's forwarder sends a device here (the main Sova on the same address) to sign in: the gate has
  // checked the main sign-in; this hands the device a one-time ticket for that forwarder and sends it back.
  app.get("/api/links/reach/ticket", (c) => {
    c.header("Cache-Control", "no-store");
    const refused = notHere(c);
    if (refused) return refused;
    const incoming = (c.env as { incoming?: { socket?: { localAddress?: string } } } | undefined)?.incoming;
    const port = portOf(c.req.query("port"));
    const address = incoming?.socket?.localAddress ? canonicalIp(incoming.socket.localAddress.replace(/%.*$/, "")) : null;
    if (!port || !address || !onTrustedListener(incoming)) return c.text("Open this copy from Sova's link menu on this network.", 404);
    // The page's own sign-in only (a browser's navigation), never a script's token.
    if (!presentsPageCookie(c.req.header("cookie"))) return c.text("Sign in to Sova on this device first, then open the link again.", 401);
    const f = forwarderAt(address, port);
    if (!f) return c.text("This copy isn't open on this network now. Open it again from the link's menu in Sova.", 404);
    const host = address.includes(":") ? `[${address}]` : address;
    const back = `http://${host}:${port}${TICKET_PATH}?${new URLSearchParams({ t: f.mintTicket(), to: safeTo(c.req.query("to")) }).toString()}`;
    return c.redirect(back, 303);
  });
}
