import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Models' page (shared/settings-kit/page.ts), as its brief places the 36 inventory items
 * (settings-parallel/briefs/models.md): one section `providers-and-models` (J draws no heading over its list; the
 * provider names are the groups' headings, the section id is the address). Its items: the filter and count under it
 * (MOD-004, MOD-007, MOD-008), the providers editor over all six settings (MOD-002: "Models" switches, "Request
 * limits" At once boxes and "Model instructions" boxes), and the page item that declares the actions and facts the provider list draws (Kit item
 * 80, so the find box places them in this section).
 */
export const PAGE = {
  screen: "models",
  intro:
    "What may be used, here and in the terminal, and what subagents may be given. A model that is off is refused everywhere — a session already on it asks to switch before its next message.",
  sections: [
    {
      id: "providers-and-models",
      items: [
        { view: "search", parts: ["frame:models#search", "frame:models#empty", "models.list#count"] },
        {
          editor: "providers",
          settings: [
            "models.providers-off",
            "models.models-off",
            "models.subagent-providers-off",
            "models.subagent-models-off",
            "models.request-limits",
            "models.instructions",
          ],
          // The check rows, the model list and their facts sit inside the provider list this editor draws.
          actions: ["models.check-ollama", "models.check-fireworks"],
          facts: ["models.list", "models.ollama-check", "models.fireworks-check"],
        },
      ],
    },
  ],
} as const satisfies Page<"models">;
