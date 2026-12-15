import { Show } from "solid-js";
import { designSkillsLine, type SkillsRun } from "../lib/design-skills";

/**
 * The design skills a run uses, on the Setup card and the brief: one read-only line, the folders in its tooltip. On the
 * brief (`place="designers"`) it names the skills the designers get and, by name, the ones the Creative Director left
 * out ("Design skills: brand · Left out: playwright").
 */
export function DesignSkillsLine(props: { run: SkillsRun; place?: "run" | "designers" }) {
  const line = () => designSkillsLine(props.run, props.place ?? "run");
  return (
    <p class="text-caption design-skills-line" classList={{ "design-skills-designers": props.place === "designers" }} title={line().full || undefined}>
      <span class="design-skills-names">{line().text}</span>
      <Show when={line().leftOut}>
        <span class="text-muted design-skills-left-out"> · {line().leftOut}</span>
      </Show>
      <Show when={line().missing}>
        <span class="text-muted design-skills-missing"> · {line().missing}</span>
      </Show>
    </p>
  );
}
