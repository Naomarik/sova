/**
 * The typing fixture page the one Chrome file uses (`server/forms-dialog-frame-browser.integration.test.ts`): a
 * kit-drawn page over real declarations with one row for every control kind the declarations use (ROW_KINDS) and
 * both text shapes (one line and long with its count). It is test-only: the Chrome file builds it as its own bundle
 * (`server/typing-fixture/entry.tsx`, server/typing-fixture-build.test.helper.ts) and injects it over the open
 * Settings dialog; the app's import graph never reaches this folder, and scripts/bundle-size.ts fails a build that
 * holds it. Its form reads and writes an in-memory document; the page exposes `window.__typingFixture.push(patch)`,
 * which changes the document and reads the form again (a fresh server read landing while someone is typing).
 */
import type { Page } from "../../shared/settings-kit/page";
import type { FormRead, FormSpec, Values, WriteAnswer } from "../../shared/settings-kit";

/** The fixture's declarations: real ones, already declared for screens the app has. */
export const TYPING_FIXTURE_IDS = [
  "overseer.running-at-once",
  "mesh.host-name",
  "overseer.notes",
  "alignment.visuals",
  "alignment.eagerness",
  "overseer.model",
  "models.providers-off",
] as const;
export type TypingFixtureId = (typeof TYPING_FIXTURE_IDS)[number];

/** One case per control kind the declarations use, and the long text shape beside the one-line text box. */
export const TYPING_FIXTURE_CASES = [
  { kind: "number", id: "overseer.running-at-once" },
  { kind: "text", id: "mesh.host-name" },
  { kind: "text-long", id: "overseer.notes" },
  { kind: "switch", id: "alignment.visuals" },
  { kind: "choice", id: "alignment.eagerness" },
  { kind: "model", id: "overseer.model" },
  { kind: "list", id: "models.providers-off" },
] as const satisfies readonly { kind: string; id: TypingFixtureId }[];

export const TYPING_FIXTURE_PAGE = {
  screen: "alignment",
  intro: "The typing fixture: one row for every control kind the declarations use.",
  sections: [
    {
      id: "typing",
      title: "Typing fixture",
      items: [
        { row: "overseer.running-at-once" },
        { row: "mesh.host-name" },
        { row: "overseer.notes" },
        {
          row: "alignment.eagerness",
          copy: { choices: { eager: { label: "Eager" }, careful: { label: "Careful" } } },
        },
        { row: "alignment.visuals" },
        { row: "overseer.model", copy: { picker: "ref" } },
        { row: "models.providers-off" },
      ],
    },
  ],
} as unknown as Page<"alignment">;

/** What the in-memory server holds when the fixture page opens. */
export const TYPING_FIXTURE_INITIAL: Record<TypingFixtureId, unknown> = {
  "overseer.running-at-once": 10,
  "mesh.host-name": "sova-host",
  "overseer.notes": "",
  "alignment.visuals": false,
  "alignment.eagerness": "eager",
  "overseer.model": null,
  "models.providers-off": ["off-one"],
};

/** The in-memory server one page load's form reads and writes: one document, patched on a push. */
export interface TypingFixtureServer {
  doc: Record<string, unknown>;
  read(): FormRead<TypingFixtureId>;
  write(next: Record<string, unknown>): WriteAnswer<TypingFixtureId>;
  push(patch: Record<string, unknown>): void;
}
export function typingFixtureServer(): TypingFixtureServer {
  const doc: Record<string, unknown> = {
    ...TYPING_FIXTURE_INITIAL,
    "models.providers-off": [...(TYPING_FIXTURE_INITIAL["models.providers-off"] as string[])],
  };
  const read = (): FormRead<TypingFixtureId> => ({
    values: Object.fromEntries(TYPING_FIXTURE_IDS.map((id) => [id, doc[id]])) as Values<TypingFixtureId>,
  });
  return {
    doc,
    read,
    write(next) {
      Object.assign(doc, next);
      return { ok: true, read: read() };
    },
    push(patch) {
      Object.assign(doc, patch);
    },
  };
}

/** The fixture page's staged form: all its declarations save staged, so one form holds them all. */
export function typingFixtureSpec(server: TypingFixtureServer): FormSpec<TypingFixtureId> {
  return {
    screen: "alignment",
    label: "Typing fixture",
    save: "staged",
    settings: TYPING_FIXTURE_IDS,
    read: async () => server.read(),
    write: async (_t, next) => server.write(next),
  };
}
