import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { appRequestHeaders, dialLoopback, hostOnlyCookie } from "../share/preview-proxy";
import { sourceCheck, type SourceCheck } from "../networks/ranges";

// A copy's port carried on a trusted network (a VPN, Wi-Fi or wired network the Access page trusts): Sova
// listens at this computer's address on that network, on the copy's own port, and forwards to the copy on
// loopback. It speaks HTTP so the copy sees a browser on this computer (Host and Origin on localhost, no
// forwarding header), as the preview proxy does; a websocket passes byte for byte once the copy answered.
//
// Anything on that network could otherwise reach the copy, so it asks for the main Sova's sign-in: the main
// Sova's own cookie (plain http there, so it rides to this port of the same address), or this forwarder's own
// cookie, set after a hop through the main Sova on that network (GET /api/links/reach/ticket) that mints a
// one-time ticket valid for a minute. Neither cookie ever reaches the copy. Only sources inside the trusted
// network's ranges get a byte, judged on the socket's own address at accept and per request.

/** The path on the copy's port where the main Sova's ticket is spent (never passed to the copy). */
export const TICKET_PATH = "/__sova/reach-ticket";
/** This forwarder's own cookie, per port: cookies ignore ports, so every carried port on the address sees each. */
export const reachCookie = (port: number): string => `sova_reach_${port}`;
const OWN_COOKIE = /^sova_reach_\d+$/;

const TICKET_MS = 60_000;
const SESSION_MS = 12 * 60 * 60_000;

export interface ForwarderOptions {
  /** This computer's address on the trusted network (bare, no brackets). */
  address: string;
  /** The copy's port: bound at `address`, dialed on loopback. */
  port: number;
  /** The trusted network's ranges: only sources inside them get anything. */
  ranges: readonly string[];
  /** The main Sova's port on that network (the sign-in hop's address). */
  sovaPort: number;
  /** Whether a Cookie header carries the main Sova's sign-in (server/auth.ts presentsPageCookie). */
  signedIn: (cookie: string | undefined) => boolean;
  /** The main Sova's cookie name: removed before the copy sees the request. */
  mainCookie: string;
  /** Loopback hosts to dial (tests). */
  hosts?: readonly string[];
  now?: () => number;
}

export interface Forwarder {
  readonly address: string;
  readonly port: number;
  /** A one-time ticket for the sign-in hop: spend it at TICKET_PATH within a minute. */
  mintTicket(): string;
  /** Replace the ranges a source must lie in (the trusted list changed); open sockets no longer admitted close. */
  setRanges(ranges: readonly string[]): void;
  close(): void;
}

const hostOf = (a: string): string => (a.includes(":") ? `[${a}]` : a);

const equal = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** The Cookie header without Sova's own cookies (the main sign-in and every forwarder's), or undefined when none is left. */
export function copyCookies(header: string | undefined, mainCookie: string): string | undefined {
  const kept = (header ?? "")
    .split(";")
    .map((p) => p.trim())
    .filter((p) => {
      if (!p) return false;
      const name = p.split("=")[0]!.trim();
      return name !== mainCookie && !OWN_COOKIE.test(name);
    });
  return kept.length ? kept.join("; ") : undefined;
}

/** A `to` that stays on this origin: a path (with query and hash), never `//host` or a scheme. */
export function safeTo(to: string | null | undefined): string {
  if (!to || !to.startsWith("/") || to.startsWith("//") || to.startsWith("/\\")) return "/";
  return to;
}

/** The copy's answer headers as the device gets them: localhost in Location and CORS turned into this origin,
    Set-Cookie kept on this host, hop-by-hop headers dropped. */
export function deviceResponseHeaders(raw: string[], port: number, publicOrigin: string): string[] {
  const p = port === 80 ? "(?::80)?" : `:${port}`;
  const local = new RegExp(`^https?://(?:localhost|127\\.0\\.0\\.1|\\[::1\\])${p}(?=$|[/?#])`, "i");
  const hop = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer"]);
  const out: string[] = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = raw[i]!;
    let value = raw[i + 1] ?? "";
    const k = name.toLowerCase();
    if (hop.has(k)) continue;
    if (k === "location" || k === "content-location" || k === "access-control-allow-origin") value = value.replace(local, publicOrigin);
    else if (k === "set-cookie") {
      if (OWN_COOKIE.test(value.split(";")[0]!.split("=")[0]!.trim())) continue;
      value = hostOnlyCookie(value);
    }
    out.push(name, value);
  }
  return out;
}

const text = (res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void => {
  if (res.headersSent) return void res.destroy();
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(body);
};

const isNavigation = (req: IncomingMessage): boolean =>
  req.method === "GET" && (req.headers["sec-fetch-mode"] === "navigate" || (!req.headers["sec-fetch-mode"] && /text\/html/i.test(String(req.headers.accept ?? ""))));

/** Start a forwarder; resolves once bound, rejects with the bind's error (EADDRINUSE: something holds that address and port). */
export function startForwarder(opts: ForwarderOptions): Promise<Forwarder> {
  const now = opts.now ?? Date.now;
  const hosts = opts.hosts ?? ["127.0.0.1", "::1"];
  const publicOrigin = `http://${hostOf(opts.address)}:${opts.port}`;
  const signIn = `http://${hostOf(opts.address)}:${opts.sovaPort}/api/links/reach/ticket`;
  const tickets = new Map<string, number>();
  const sessions = new Map<string, number>();
  /** The devices' sockets (re-judged when the ranges change) and the sockets to the copy. */
  const clients = new Set<Socket>();
  const sockets = new Set<Socket>();
  let check: SourceCheck = sourceCheck(opts.ranges);
  let closed = false;

  const sweep = (): void => {
    const t = now();
    for (const [k, exp] of tickets) if (exp <= t) tickets.delete(k);
    for (const [k, exp] of sessions) if (exp <= t) sessions.delete(k);
  };

  const allowed = (req: IncomingMessage): boolean => {
    const cookie = req.headers.cookie;
    if (opts.signedIn(cookie)) return true;
    const mine = cookieValue(cookie, reachCookie(opts.port));
    if (!mine) return false;
    sweep();
    for (const k of sessions.keys()) if (equal(k, mine)) return true;
    return false;
  };

  const spendTicket = (req: IncomingMessage, res: ServerResponse, url: URL): void => {
    sweep();
    const t = url.searchParams.get("t") ?? "";
    let hit: string | null = null;
    for (const k of tickets.keys()) if (equal(k, t)) hit = k;
    if (!hit) return text(res, 403, "This sign-in link has expired or was used already. Open the link again from Sova.");
    tickets.delete(hit);
    const session = randomBytes(24).toString("base64url");
    sessions.set(session, now() + SESSION_MS);
    res.writeHead(303, {
      Location: safeTo(url.searchParams.get("to")),
      "Set-Cookie": `${reachCookie(opts.port)}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`,
      "Cache-Control": "no-store",
    });
    res.end();
  };

  const refuse = (req: IncomingMessage, res: ServerResponse): void => {
    if (isNavigation(req)) {
      const hop = `${signIn}?${new URLSearchParams({ port: String(opts.port), to: safeTo(req.url) }).toString()}`;
      res.writeHead(303, { Location: hop, "Cache-Control": "no-store" });
      return void res.end();
    }
    text(res, 401, "Sign in to Sova on this network first.");
  };

  const forward = (req: IncomingMessage, res: ServerResponse): void => {
    void dialLoopback(opts.port, hosts).then((sock) => {
      if (res.destroyed || closed) {
        if (sock !== "refused") sock.destroy();
        return;
      }
      if (sock === "refused") return text(res, 502, "This copy isn't answering on its port. Start it again from Sova.");
      sockets.add(sock);
      sock.once("close", () => sockets.delete(sock));
      const headers = appRequestHeaders(req.headers, opts.port, publicOrigin);
      const cookies = copyCookies(req.headers.cookie, opts.mainCookie);
      if (cookies) headers.cookie = cookies;
      else delete headers.cookie;
      const up = request({ method: req.method, path: req.url, headers, createConnection: () => sock });
      up.on("error", () => (res.headersSent ? res.destroy() : text(res, 502, "This copy closed the connection.")));
      up.on("response", (r) => {
        res.writeHead(r.statusCode ?? 502, r.statusMessage, deviceResponseHeaders(r.rawHeaders, opts.port, publicOrigin));
        r.on("error", () => res.destroy());
        r.pipe(res);
      });
      res.on("close", () => {
        if (!res.writableFinished) up.destroy();
      });
      req.pipe(up);
    });
  };

  const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (!allowed(req)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return;
    }
    void dialLoopback(opts.port, hosts).then((sock) => {
      if (socket.destroyed || closed) {
        if (sock !== "refused") sock.destroy();
        return;
      }
      if (sock === "refused") return void socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      sockets.add(sock);
      const end = (): void => {
        sock.destroy();
        socket.destroy();
      };
      sock.once("close", () => {
        sockets.delete(sock);
        socket.destroy();
      });
      sock.on("error", end);
      socket.on("error", end);
      socket.on("close", end);
      const headers = appRequestHeaders(req.headers, opts.port, publicOrigin);
      const cookies = copyCookies(req.headers.cookie, opts.mainCookie);
      if (cookies) headers.cookie = cookies;
      else delete headers.cookie;
      const lines = [`${req.method ?? "GET"} ${req.url ?? "/"} HTTP/1.1`, "Connection: Upgrade", `Upgrade: ${String(req.headers.upgrade ?? "websocket")}`];
      for (const [k, v] of Object.entries(headers)) for (const one of Array.isArray(v) ? v : [v]) lines.push(`${k}: ${one}`);
      sock.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) sock.write(head);
      sock.pipe(socket);
      socket.pipe(sock);
    });
  };

  const server: Server = createServer((req, res) => {
    if (!check.allows(req.socket.remoteAddress)) return void req.socket.destroy();
    let url: URL;
    try {
      url = new URL(req.url ?? "/", publicOrigin);
    } catch {
      return text(res, 400, "Bad request.");
    }
    if (url.pathname === TICKET_PATH) return spendTicket(req, res, url);
    if (!allowed(req)) return refuse(req, res);
    forward(req, res);
  });
  server.on("connection", (socket: Socket) => {
    if (!check.allows(socket.remoteAddress)) return void socket.destroy();
    clients.add(socket);
    socket.once("close", () => clients.delete(socket));
  });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!check.allows(req.socket.remoteAddress)) return void socket.destroy();
    upgrade(req, socket, head);
  });
  server.on("clientError", (_err, socket) => socket.destroy());

  const fwd: Forwarder = {
    address: opts.address,
    port: opts.port,
    mintTicket() {
      sweep();
      const t = randomBytes(24).toString("base64url");
      tickets.set(t, now() + TICKET_MS);
      return t;
    },
    setRanges(ranges) {
      check = sourceCheck(ranges);
      for (const s of [...clients]) if (!check.allows(s.remoteAddress)) s.destroy();
    },
    close() {
      if (closed) return;
      closed = true;
      server.close();
      server.closeAllConnections?.();
      for (const s of [...clients, ...sockets]) s.destroy();
      clients.clear();
      sockets.clear();
      tickets.clear();
      sessions.clear();
    },
  };

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port, opts.address, () => {
      server.off("error", reject);
      server.on("error", (err) => console.warn(`[link-reach] forwarder ${publicOrigin}: ${err.message}`));
      resolve(fwd);
    });
  });
}
