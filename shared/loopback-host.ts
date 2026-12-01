// A hostname on this computer, read the same on both sides of a link's hand-off: the page asks it of
// `location.hostname` (src/lib/link-open.ts: is this Sova's app window here?) and the server of the
// request's Origin (server/link-open-routes.ts: is this click from a page here?), so the route never
// passes a page the page itself wouldn't call local. DOM- and Solid-free: the server imports it.

/**
 * A URL's `hostname` (as WHATWG URL gives it, already normalized) on this computer: localhost,
 * 127.0.0.0/8, or the IPv6 loopback, which a URL always writes in brackets (`[::1]`). A bare `::1` is
 * no URL's hostname, so it isn't one.
 */
export const isLoopbackHost = (hostname: string): boolean =>
  hostname === "localhost" || hostname === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
