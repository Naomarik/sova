// The design skills a Lookbook run uses, as the Setup card and the brief show them: read-only words, no controls.
import { designerSkills, type DesignRun } from "../../shared/design";

/** The run fields these lines read: the skills you named, the ones that weren't found, and the brief's choice of them. */
export type SkillsRun = Pick<DesignRun, "skills" | "skillsMissing"> & { brief?: { skills?: string[] } | null };

export interface SkillsLine {
  /** "Design skills: fold-ai-dev-design, brand-kit" or "Design skills: none". */
  text: string;
  /** "Left out: playwright", or "" when the designers get every skill named. */
  leftOut: string;
  /** "Not found: ~/Downloads/kit", or "" when every named skill was found. */
  missing: string;
  /** The tooltip: each skill's name, folder and description, one per line, then the ones left out. */
  full: string;
}

/**
 * The one line both the Setup card and the brief show for a run's skills. On Setup it names what the run was given;
 * with `designers` it names what the designers get and, when the Creative Director left any out, those by name too
 * ("Design skills: brand · Left out: playwright").
 */
export function designSkillsLine(run: SkillsRun, place: "run" | "designers" = "run"): SkillsLine {
  const all = run.skills ?? [];
  const designers = place === "designers";
  // designerSkills reads only the brief's skill names, which is all this line needs of it.
  const given = designers ? designerSkills(run as Pick<DesignRun, "skills" | "brief">) : all;
  const leftOut = designers ? all.filter((s) => !given.includes(s)) : [];
  const missing = designers ? [] : run.skillsMissing ?? [];
  const text = `Design skills: ${given.length ? given.map((s) => s.name).join(", ") : "none"}`;
  const full = [
    ...given.map((s) => [`${s.name} · ${s.dir}`, s.description?.trim()].filter(Boolean).join("\n")),
    ...leftOut.map((s) => `${s.name} · ${s.dir}\nLeft out of the designers' set.`),
    ...missing.map((m) => `Not found: ${m.asked}${m.reason ? ` (${m.reason})` : ""}`),
  ].join("\n\n");
  return {
    text,
    leftOut: leftOut.length ? `Left out: ${leftOut.map((s) => s.name).join(", ")}` : "",
    missing: missing.length ? `Not found: ${missing.map((m) => m.asked).join(", ")}` : "",
    full,
  };
}
