// The drawing module's build (§app.extensions/drawings): src/drawing/drawing.tsx with everything it draws with, as
// `design/drawing.js` and `design/drawing.css` in the app's own build, which server/app.ts serves at /design/. It is
// bundled apart from the app (its own Solid, its own copy of the Markdown pipeline), so the app's chunks and first load
// don't change for it, and part of the same `vite build`, so no caller of one can leave it out.
//
// One file each: the addresses are the whole contract, and a page keeps no hashed name that an update could remove.
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { build, type Plugin } from "vite";
import solid from "vite-plugin-solid";

const ROOT = resolve(import.meta.dirname, "..");
const SOURCES = join(ROOT, "src", "drawing");
export const DRAWING_ENTRY = join(SOURCES, "drawing.tsx");
export const DRAWING_FILES = ["drawing.js", "drawing.css"] as const;

/** The view of a project's or an extension's own kind needs its chat, so no page of an extension reaches it
    (src/drawing/left-out.ts); in one file it would still bring the card toolkit's host along. */
const withoutChatViews = (): Plugin => ({
  name: "sova-drawing-without-chat-views",
  enforce: "pre",
  resolveId: (id) => (id === "./DrawingView" ? "\0sova-no-chat-view" : null),
  load: (id) => (id === "\0sova-no-chat-view" ? "export default () => null;" : null),
});

/** The two files, by name. */
export async function buildDrawingModule(): Promise<Record<(typeof DRAWING_FILES)[number], string>> {
  const built = await build({
    configFile: false,
    root: ROOT,
    mode: "production",
    logLevel: "error",
    publicDir: false,
    plugins: [withoutChatViews(), solid()],
    build: {
      write: false,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: {
        input: DRAWING_ENTRY,
        preserveEntrySignatures: "strict",
        output: { format: "es", inlineDynamicImports: true, entryFileNames: "drawing.js" },
      },
    },
  });
  const { output } = (Array.isArray(built) ? built[0] : built) as { output: ({ type: "chunk"; fileName: string; code: string } | { type: "asset"; fileName: string; source: string | Uint8Array })[] };
  const js = output.filter((f) => f.type === "chunk");
  const css = output.filter((f) => f.type === "asset");
  if (js.length !== 1 || css.length !== 1 || !css[0]!.fileName.endsWith(".css")) throw new Error(`the drawing module must be one script and one stylesheet, not ${output.map((f) => f.fileName).join(", ")}`);
  return { "drawing.js": js[0]!.code, "drawing.css": Buffer.from(css[0]!.source).toString("utf8") };
}

export const drawingModule = (): Plugin[] => [
  {
    name: "sova-drawing-module",
    apply: "build",
    // The app's own graph holds everything but this folder: named here, an edit to it is an edit to the build.
    buildStart() {
      for (const f of readdirSync(SOURCES)) this.addWatchFile(join(SOURCES, f));
    },
    // Last, so the app's list of its own files (sova-client-assets) never names these: no page of Sova's loads them.
    generateBundle: {
      order: "post",
      async handler() {
        for (const [name, source] of Object.entries(await buildDrawingModule())) this.emitFile({ type: "asset", fileName: `design/${name}`, source });
      },
    },
  },
  {
    // `vite dev`: the same addresses, from the sources as they are now, before the proxy sends /design/ to the server.
    // Vite puts the styles in the page itself.
    name: "sova-drawing-module-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (path !== "/design/drawing.js" && path !== "/design/drawing.css") return next();
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8");
        res.end(path.endsWith(".js") ? 'export * from "/src/drawing/drawing.tsx";\n' : "/* In dev, drawing.js brings its styles itself. */\n");
      });
    },
  },
];
