// The public-address guard: a web tool reaches only public internet addresses, on every hop.
//
// Adapted from pi-web-access 0.29.0 `ssrf-protection.ts` (MIT License, Copyright (c) 2025 Nico
// Bailon; https://github.com/nicobailon/pi-web-access): its address classification (the IPv4/IPv6
// reserved ranges, IPv4-mapped IPv6, the 198.18.0.0/15 benchmark range) and hostname rules. What
// differs: no config file and no proxy trust; the check runs inside the connection's own DNS lookup
// (guardedLookup), so the address that is checked is the address that is dialled, and a redirect's
// new host is checked the same way when its connection opens.
import { lookup as dnsLookup } from "node:dns";
import net from "node:net";

export type LookupAddress = { address: string; family: number };
/** How a host name becomes addresses (a test hands its own). */
export type Resolve = (hostname: string) => Promise<LookupAddress[]>;

/** A refusal of the guard: the link points somewhere a web tool may not go. */
export class BlockedAddressError extends Error {
  override name = "BlockedAddressError";
}

const normalizeHostname = (hostname: string): string => hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");

/** Whether `address` (an IP literal) is a private, loopback, link-local, shared, benchmark, multicast or
    otherwise reserved address. A string that isn't an IP is not public either. Pure. */
export function isNonPublicAddress(address: string): boolean {
  const a = normalizeHostname(address);
  const v = net.isIP(a);
  if (v === 4) return blockedV4(a);
  if (v === 6) return blockedV6(a);
  return true;
}

function blockedV4(address: string): boolean {
  const p = address.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && p[2] === 100) ||
    (a === 203 && b === 0 && p[2] === 113) ||
    a >= 224
  );
}

function blockedV6(address: string): boolean {
  const g = parseIPv6(address);
  if (!g) return true;
  const first = g[0]!;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (first === 0x2001 && g[1] === 0x0db8) return true; // documentation
  // IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d), NAT64 (64:ff9b::/96) and 6to4 (2002::/16): judge the IPv4 inside.
  const v4 = (hi: number, lo: number) => [hi >> 8, hi & 0xff, lo >> 8, lo & 0xff].join(".");
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return blockedV4(v4(g[6]!, g[7]!));
  if (first === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return blockedV4(v4(g[6]!, g[7]!));
  if (first === 0x2002) return blockedV4(v4(g[1]!, g[2]!));
  return false;
}

function parseIPv6(input: string): number[] | null {
  let address = input;
  if (address.includes(".")) {
    const last = address.lastIndexOf(":");
    const v4 = address.slice(last + 1);
    if (net.isIP(v4) !== 4) return null;
    const o = v4.split(".").map(Number) as [number, number, number, number];
    address = `${address.slice(0, last)}:${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const pieces = address.split("::");
  if (pieces.length > 2) return null;
  const left = pieces[0] ? pieces[0].split(":") : [];
  const right = pieces.length === 2 && pieces[1] ? pieces[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((pieces.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right].map((part) => (/^[0-9a-f]{1,4}$/i.test(part) ? parseInt(part, 16) : -1));
  return groups.length === 8 && groups.every((x) => x >= 0 && x <= 0xffff) ? groups : null;
}

/**
 * A link a web tool may try: http(s) only, a host name or a public IP literal, no `localhost` (or a
 * name under it), no user name or password in it. Throws BlockedAddressError with the reason; returns
 * the parsed URL. `allow` lets a test reach its own loopback fixtures.
 */
export function checkLink(raw: string | URL, allow?: (address: string) => boolean): URL {
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw);
  } catch {
    throw new BlockedAddressError(`not a link: ${String(raw).slice(0, 200)}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedAddressError(`only http and https links can be read, not ${url.protocol}`);
  if (url.username || url.password) throw new BlockedAddressError("links with a user name or password in them aren't read");
  const host = normalizeHostname(url.hostname);
  if (!host) throw new BlockedAddressError("the link has no host");
  if (net.isIP(host)) {
    if (isNonPublicAddress(host) && !allow?.(host)) throw new BlockedAddressError(`${host} is not a public internet address`);
    return url;
  }
  if ((host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) && !allow?.(host))
    throw new BlockedAddressError(`${host} is not a public internet host`);
  return url;
}

const systemResolve: Resolve = (hostname) =>
  new Promise((resolve, reject) => dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => (err ? reject(err) : resolve(addresses))));

/**
 * A `lookup` for node:http(s) that resolves the host and refuses the connection unless every address
 * it gave is public (or `allow`ed): the check and the dial use the same answer, so a name that
 * changes its answer between the two can't slip through.
 */
export function guardedLookup(resolve: Resolve = systemResolve, allow?: (address: string) => boolean) {
  return (hostname: string, options: unknown, callback: (err: Error | null, address: string | LookupAddress[], family?: number) => void): void => {
    const all = typeof options === "object" && options !== null && (options as { all?: boolean }).all === true;
    const host = normalizeHostname(hostname);
    const literal = net.isIP(host);
    const found: Promise<LookupAddress[]> = literal ? Promise.resolve([{ address: host, family: literal }]) : resolve(host);
    found.then(
      (addresses) => {
        if (!addresses.length) return callback(new BlockedAddressError(`${host} has no address`), "", 0);
        const bad = addresses.find((a) => isNonPublicAddress(a.address) && !allow?.(a.address));
        if (bad) return callback(new BlockedAddressError(`${host} points to ${bad.address}, which is not a public internet address`), "", 0);
        if (all) callback(null, addresses);
        else callback(null, addresses[0]!.address, addresses[0]!.family);
      },
      // Its code kept, so the request's error reads "can't find <host>" (http.ts requestErrorText).
      (err: NodeJS.ErrnoException) => callback(Object.assign(new Error(`can't find ${host}: ${err.message}`), { code: err.code ?? "ENOTFOUND" }), "", 0),
    );
  };
}
