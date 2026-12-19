/**
 * Settings → Alignment (§chat.alignment/settings-file): how readily the align mode opens a card, the writing
 * style of its plans and whether it draws, kept in the mode extension's `mode-align.json` (synced with
 * Settings by Mesh), and Adversarial review, kept in Sova's own `settings.json`. A profile can set its own
 * eagerness, style and visuals, which win over these for the chats that use it.
 */
import { action, screen, setting } from "./declare";

const PROFILE = { overridden: "a profile that sets its own (Settings → Profiles, its Models part)" } as const;
/** The align mode re-reads its eagerness and style at each turn boundary (server/modes/engine.ts). */
const NEXT_MESSAGE = [{ context: "open-chats", when: "next-message", by: ["server/modes/engine.ts"] }] as const;

export const ALIGNMENT = screen("alignment", {
  "alignment.eagerness": setting<"eager" | "careful">({
    id: "alignment.eagerness",
    kind: "choice",
    label: "Eagerness",
    words: ["align mode", "Eager", "Careful", "alignment card"],
    choices: ["eager", "careful"],
    default: "eager",
    // The extension reads the whole file strictly: one field it refuses makes every field its default.
    ownerParse: true,
    store: "align",
    key: "eagerness",
    save: "staged",
    resolves: PROFILE,
    followers: [{ ...NEXT_MESSAGE[0], note: "when an alignment card opens" }],
  }),
  "alignment.style": setting<"pm" | "simplified" | "default">({
    id: "alignment.style",
    kind: "choice",
    label: "Writing style",
    words: ["Project manager", "Simplified", "Technical", "plan"],
    choices: ["pm", "simplified", "default"],
    default: "pm",
    ownerParse: true,
    store: "align",
    key: "style",
    save: "staged",
    resolves: PROFILE,
    followers: [{ ...NEXT_MESSAGE[0], note: "the wording of its plans" }],
  }),
  "alignment.visuals": setting<boolean>({
    id: "alignment.visuals",
    kind: "switch",
    label: "Draw when it helps",
    words: ["visuals", "wireframe", "flow", "drawing"],
    default: false,
    ownerParse: true,
    store: "align",
    key: "visuals",
    save: "staged",
    resolves: PROFILE,
    followers: [{ context: "new-chats", when: "next-new-chat", note: "read at a chat's start, and kept in its launch record", by: ["server/modes/engine.ts", "server/chat-manager.ts"] }],
  }),
  "alignment.review": setting<boolean>({
    id: "alignment.review",
    kind: "switch",
    label: "Adversarial review",
    words: ["reviewer", "risky plans", "review"],
    default: false,
    store: "web",
    key: "alignment.review",
    oldKeys: ["experimental.adversarialReview"],
    save: "staged",
    followers: [{ context: "new-chats", when: "next-new-chat", note: "a chat's launch record carries it", by: ["server/chat-manager.ts"] }],
  }),
  // New in the rebuild (design J's J-093, one of al_1 a16's picks): today's screen has no reset. It keeps nothing itself:
  // it stages the three values the footer's Save Changes then writes, as any edit, so it names no store (an action kept
  // in a store must reach more than the page). Its effect is the page's alignment draft, src/lib/alignment-draft.ts;
  // the kit's page (feat/settings-ui-kit: src/components/form/page.tsx, src/lib/settings-pages/alignment.ts) takes it
  // over when it merges.
  "alignment.reset": action({
    id: "alignment.reset",
    label: "Reset Alignment to Defaults",
    // "reset" first: a list opening on "defaults" reads as an argv of macOS's defaults tool to scripts/process-probes.test.ts.
    words: ["reset", "defaults", "eagerness", "writing style", "visuals"],
    effects: [
      {
        context: "page",
        when: "at-once",
        note: "stages Eagerness, Writing style and Draw when it helps back to their defaults; Save Changes writes them, as any edit (Adversarial review keeps its value)",
        by: ["src/components/form/page.tsx", "src/lib/settings-pages/alignment.ts"],
      },
    ],
  }),
});
