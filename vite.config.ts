import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import solid from "vite-plugin-solid";
import { FRAME_HOST_HTML, FRAME_HOST_NAME } from "./shared/vis-frame-host";
import { prepaintScript } from "./src/lib/theme-prepaint";
import { stampWorker } from "./scripts/sw-stamp";
import { deriveKitPageClosure, kitPageImportFor } from "./scripts/kit-page-chunk";
import { drawingModule } from "./scripts/drawing-module";

// The API server this dev server proxies to. `pnpm run dev:server` defaults to 4800; a second
// checkout (git worktree) or a hermetic/experimental server runs elsewhere (PORT=4810 with
// PI_CODING_AGENT_DIR=<worktree>/.agent), so point the dev proxy at the same port with
// SOVA_PORT: SOVA_PORT=4810 pnpm run dev:web --port 5176. The API server takes its port
// from PORT the same way (server/index.ts).
const apiPort = process.env.SOVA_PORT ?? "4800";
// 127.0.0.1, not "localhost": server/index.ts binds 127.0.0.1 by default, and on a host where
// "localhost" resolves to ::1 only (this one) every proxied /api and /ws call dies with
// ECONNREFUSED before it reaches the server.
const apiHost = process.env.SOVA_HOST ?? "127.0.0.1";

/**
 * Vendor chunks that outlive a release: the framework runtime and the markdown/highlighting
 * pipeline, whose bytes change far less often than Sova's own code. The pipeline keeps the common
 * language set baked in exactly as before; this only decides which file carries it.
 */
function vendorChunk(id: string): string | undefined {
  const parts = id.split(/[\\/]/);
  const at = parts.lastIndexOf("node_modules");
  const pkg = at >= 0 ? parts[at + 1] : undefined;
  if (pkg === "solid-js") return "vendor-solid";
  if (pkg && ["markdown-it", "highlight.js", "linkify-it", "mdurl", "uc.micro", "punycode.js", "entities"].includes(pkg)) return "vendor-markdown";
  return undefined;
}

/**
 * Keeps the Settings kit's shared page code in one chunk (scripts/kit-page-chunk.ts): a module outside
 * form/page.tsx's closure that imports a shared Kit module also gets a side-effect import of page.tsx, so
 * Rollup's normal chunking keeps page, rows, editor and the Kit modules they share together without assigning
 * a manual chunk. Do not switch this to output.manualChunks: measured on trunk, a manual chunk for the
 * closure absorbs page.tsx's first-load dependencies (form/index, ui, api, auth, …) and first load becomes
 * 1019 KB; adding onlyExplicitManualChunks keeps kit-page to its modules but hoists form/index out of the
 * entry, making first load 974 KB (+3 KB); and assigning first-path modules to a manual "index" chunk wraps
 * the entry in an extra chunk (+226 B). The transform leaves first load and the frame untouched.
 */
const sharedKitPage = (): Plugin => {
  const closure = deriveKitPageClosure(resolve(import.meta.dirname));
  return {
    name: "sova-shared-kit-page",
    enforce: "pre",
    transform(code, id) {
      const spec = kitPageImportFor(closure, id, code);
      return spec ? { code: `import ${JSON.stringify(spec)};\n${code}`, map: null } : null;
    },
  };
};

/**
 * The app build's own asset list, unhashed beside the build: `chunks` is every client JS/CSS file
 * (the service worker seeds its cache from it at install, lazy screens included), and `first` is
 * the first-load set (the entry, every chunk it statically imports and their CSS). The size guard
 * measures `first`, so vendor splitting cannot hide bytes from it. `graph` is each JS chunk's source modules (the one
 * it is named for, when it has one, repo-relative, and every repo module it holds repo-relative in `modules`), the
 * chunks it imports statically and by import(), and its CSS: the size guard follows it to measure the Settings frame
 * and each chunk the frame loads later, and to see any module the build must not hold.
 */
const CLIENT_ASSETS_FILE = "assets/sova-chunks.json";
const clientAssets = (): Plugin => ({
  name: "sova-client-assets",
  apply: "build",
  generateBundle(_options, bundle) {
    const entry = Object.values(bundle).find((f) => f.type === "chunk" && f.isEntry);
    const first = new Set<string>();
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      first.add(`/${file}`);
      const chunk = bundle[file];
      if (!chunk || chunk.type !== "chunk") return;
      const meta = (chunk as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata;
      for (const css of meta?.importedCss ?? []) first.add(`/${css}`);
      for (const imported of chunk.imports) visit(imported);
    };
    if (entry) visit(entry.fileName);
    const chunks = Object.values(bundle)
      .filter((f) => f.type === "chunk" || f.fileName.endsWith(".css"))
      .map((f) => `/${f.fileName}`)
      .sort();
    // A chunk of CSS alone (a module that only imports a stylesheet) is dropped by Vite after this hook: the graph
    // leaves it out and gives its stylesheet to each chunk that imports it.
    const cssOf = (f: { viteMetadata?: { importedCss?: Set<string> } }) => [...(f.viteMetadata?.importedCss ?? [])];
    const repoModule = (id: string): string | null => {
      if (id.startsWith("\0")) return null;
      const clean = id.split("?")[0]!;
      const rel = relative(process.cwd(), clean).replace(/\\/g, "/");
      if (!rel || rel.startsWith("../") || rel === ".." || rel.startsWith("node_modules/") || rel.includes("/node_modules/")) return null;
      return rel;
    };
    const pureCss = new Set(
      Object.values(bundle)
        .filter((f) => f.type === "chunk" && Object.keys(f.modules).length > 0 && Object.keys(f.modules).every((id) => /\.css($|\?)/.test(id)))
        .map((f) => f.fileName),
    );
    const graph: Record<string, { module: string | null; modules: string[]; imports: string[]; dynamic: string[]; css: string[] }> = {};
    for (const f of Object.values(bundle)) {
      if (f.type !== "chunk" || pureCss.has(f.fileName)) continue;
      const css = new Set(cssOf(f));
      for (const i of f.imports) if (pureCss.has(i)) for (const c of cssOf(bundle[i] as never)) css.add(c);
      graph[`/${f.fileName}`] = {
        module: f.facadeModuleId ? relative(process.cwd(), f.facadeModuleId).replace(/\\/g, "/") : null,
        modules: [...new Set(Object.keys(f.modules).map(repoModule).filter((m): m is string => m !== null))].sort(),
        imports: f.imports.filter((i) => !pureCss.has(i)).map((i) => `/${i}`),
        dynamic: f.dynamicImports.filter((i) => !pureCss.has(i)).map((i) => `/${i}`),
        css: [...css].map((c) => `/${c}`),
      };
    }
    this.emitFile({
      type: "asset",
      fileName: CLIENT_ASSETS_FILE,
      source: JSON.stringify({ first: [...first].sort(), chunks, graph }, null, 2),
    });
  },
});

/**
 * The served service worker carries the build it seeds (scripts/sw-stamp.ts): public/sw.js holds a
 * stamp placeholder, replaced here by a digest of the manifest the bundle just emitted. A worker
 * whose bytes changed is installed again, so a release that renamed the screens' chunks re-runs
 * install and seeds them; unchanged bytes leave the browser's copy alone. Written in writeBundle,
 * after Vite has copied public/ and emitted the manifest, both in `outDir`.
 */
const swStamp = (): Plugin => {
  let outDir = "";
  return {
    name: "sova-sw-stamp",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    writeBundle() {
      const sw = join(outDir, "sw.js");
      const manifest = join(outDir, CLIENT_ASSETS_FILE);
      for (const file of [sw, manifest]) if (!existsSync(file)) throw new Error(`sova-sw-stamp: ${file} is missing, so the service worker can't be stamped with this build`);
      writeFileSync(sw, stampWorker(readFileSync(sw, "utf8"), readFileSync(manifest, "utf8")));
    },
  };
};

// `vite build --mode share`: the share page (§app.baton/share-listener), its own build from
// src/share/ into dist-share/, served ONLY by the share listener at /h/ (server/share/). It never
// sees the operator app's bundle, and the operator app's build never contains it.
const share = defineConfig({
  plugins: [
    solid(),
    // The frame host of a page's interactive drawings (shared/vis-frame-host.ts): one constant
    // document, unhashed, beside the build's own assets.
    {
      name: "sova-vis-frame-host",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: `assets/${FRAME_HOST_NAME}`, source: FRAME_HOST_HTML });
      },
    },
  ],
  root: resolve(import.meta.dirname, "src/share"),
  base: "/h/",
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, "dist-share"),
    emptyOutDir: true,
    assetsDir: "assets",
    rollupOptions: { output: { manualChunks: vendorChunk } },
  },
});

// The API server admits only its own origins, so a request the dev page makes for itself reaches it
// as if the page were the server's own: `changeOrigin` sets Host, and an Origin naming this dev
// server (the page's own) is replaced by the upstream's — on plain requests and socket upgrades
// alike. Only that one origin: a page on another local port is same-site with this one and its
// requests carry the cookie, so its Origin goes through untouched and the server refuses it.
const upstream = `http://${apiHost}:${apiPort}`;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether `origin` is this dev server as the browser addressed it: same host:port as the request's
    Host (which a page on another origin can't set), and a loopback name. */
function isDevOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin || !host) return false;
  try {
    const o = new URL(origin);
    return o.protocol === "http:" && o.host === host.toLowerCase() && LOOPBACK.has(o.hostname);
  } catch {
    return false;
  }
}

type OutgoingHeaders = { setHeader(name: string, value: string): unknown };
type Incoming = { headers: Record<string, string | string[] | undefined> };
const relabel = (proxyReq: OutgoingHeaders, req: Incoming) => {
  const { origin, host } = req.headers;
  if (typeof origin === "string" && typeof host === "string" && isDevOrigin(origin, host)) proxyReq.setHeader("origin", upstream);
};

const toApi = (ws = false): ProxyOptions => ({
  target: ws ? `ws://${apiHost}:${apiPort}` : upstream,
  ws,
  changeOrigin: true,
  configure: (proxy) => {
    proxy.on("proxyReq", relabel);
    proxy.on("proxyReqWs", relabel);
  },
});

/** The stored theme on the page before its first frame (src/lib/theme-prepaint.ts): a classic script
    right after the theme-color meta it sets, in the app's index.html only, in `vite dev` and
    `vite build` alike. A page without that meta fails the build rather than lose the script. */
const THEME_COLOR_META = /<meta name="theme-color"[^>]*>/;
const themePrepaint: Plugin = {
  name: "sova-theme-prepaint",
  transformIndexHtml: {
    order: "pre",
    handler(html, ctx) {
      if (ctx.path !== "/index.html") return html;
      if (!THEME_COLOR_META.test(html)) throw new Error("index.html has no theme-color meta for the theme pre-paint script to follow");
      return html.replace(THEME_COLOR_META, (meta) => `${meta}\n    <script>${prepaintScript()}</script>`);
    },
  },
};

const app = defineConfig({
  plugins: [sharedKitPage(), solid(), themePrepaint, clientAssets(), swStamp(), drawingModule()],
  build: { rollupOptions: { output: { manualChunks: vendorChunk } } },
  server: {
    proxy: {
      "/api": toApi(),
      // Standalone /explain pages: served by the API server, linked and iframed from the app.
      "/explain": toApi(),
      "/ws": toApi(true),
      // Extensions (UI, API and sockets alike) and the design CSS they link: all the API server's,
      // but the drawing module, which this server answers from the sources (scripts/drawing-module.ts).
      "/ext/": { ...toApi(), ws: true },
      "/design/": toApi(),
      // A peer's sessions, REST and sockets alike, forwarded by the API server to the host that holds them.
      "/peer/": { ...toApi(), ws: true },
    },
  },
});

export default defineConfig(({ mode }) => (mode === "share" ? share : app));
