// Test-only: sends a throwaway Sova server's requests to the stand-in Fireworks, as a Bun preload
// (BUN_OPTIONS="--preload <this file>", which its chats and workers inherit). The product asks for
// Fireworks' real addresses; this swaps them on the way out (server/fireworks-stub.test.helper.ts
// serveFireworksStub, at FAKE_FIREWORKS).
//
// Loopback requests (the server itself, the stand-in model) go through untouched, unless they carry a fake
// Fireworks key to anything but the stand-in. Everything else is handed over with the address it was
// for: the stand-in answers Fireworks' two hosts and models.dev, and refuses and records the rest, so
// nothing a test starts reaches the network and a key sent elsewhere is seen.
const stub = process.env.FAKE_FIREWORKS;
// The helper's FAKE_KEY_PREFIX, repeated: a preload imports nothing.
const KEY = "fw-stub-";

if (stub) {
  const real = globalThis.fetch;
  const patched = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const loopback = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(url.hostname);
    const keyed = [req.url, ...[...req.headers].map(([, v]) => v)].some((t) => t.includes(KEY));
    if (url.protocol !== "https:" && url.protocol !== "http:") return real(input, init);
    if (loopback && !keyed) return real(input, init);
    const headers = new Headers(req.headers);
    headers.set("x-stub-url", req.url);
    headers.set("x-stub-pid", String(process.pid));
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
    return real(stub, { method: req.method, headers, signal: req.signal, ...(body?.byteLength ? { body } : {}) });
  }) as typeof fetch;
  globalThis.fetch = Object.assign(patched, real);
}
