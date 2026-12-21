import type { AntigravityStatus } from "../../shared/antigravity";
import type { Tone } from "../components/ui";

/** The tab's mark and the section's chip: Antigravity's status as a chip. */
export function antigravityChip(status: AntigravityStatus | null | undefined): { text: string; tone: Tone | undefined } {
  switch (status?.state) {
    case "signed-in":
      return { text: "Signed in", tone: "success" };
    case "not-signed-in":
      return { text: "Not signed in", tone: undefined };
    case "not-installed":
      return { text: "Not installed", tone: undefined };
    case "too-old":
      return { text: "Update Antigravity", tone: "warn" };
    case "error":
      return { text: "Couldn't check", tone: "error" };
    case "off":
      return { text: "Off", tone: undefined };
    default:
      return { text: "Not checked yet", tone: undefined };
  }
}
