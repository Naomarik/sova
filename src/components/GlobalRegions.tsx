// The page's one toast stack, its one polite status region, the Lightbox (PageRegions.tsx) and the Markdown viewer:
// mounted once, by the app. Their own files, so a module that only draws a banner, a chip or a copy button from ui.tsx
// never loads the viewer's Markdown and everything it reaches (a server-side render of a Settings screen compiles
// ui.tsx's imports).
import { MarkdownViewer } from "./MarkdownViewer";
import { PageRegions } from "./PageRegions";

export function GlobalRegions() {
  return (
    <>
      <PageRegions />
      <MarkdownViewer />
    </>
  );
}
