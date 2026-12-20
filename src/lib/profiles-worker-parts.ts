import { INSTRUCTIONS_RULE, ROLE_RULE, TEAM_NUMBERS, TEAM_RULES, type TeamNumberField } from "../../shared/subagent-limits";
import type { TeamsSetting } from "../../shared/subagent-profiles";
import type { WorkerChoice } from "../../shared/protocol";
import { DELEGATE_ROUTES, H, anyChoice, libraryOf, spec, teamsPart, updateLibrary, type DelegateRouteKey } from "./profiles-parts";
import type { Helpers } from "./profiles-settings";

const route = (h: Helpers, key: DelegateRouteKey) => h.delegate[key] as { primary: WorkerChoice; fallback: WorkerChoice | null };

export const delegatePrimaryPart = (lib: string, key: DelegateRouteKey) =>
  spec(H, `delegate-${key}-primary:${lib}`, () => ({
    key: `delegate-${key}-primary:${lib}`,
    label: DELEGATE_ROUTES.find(([k]) => k === key)![1],
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => {
      const h = libraryOf(whole)[lib];
      return h ? route(h, key).primary : undefined;
    },
    toValue: (whole, choice) => updateLibrary(whole, lib, (h) => void (route(h, key).primary = choice as any)),
  }));

export const delegateFallbackPart = (lib: string, key: DelegateRouteKey) =>
  spec(H, `delegate-${key}-fallback:${lib}`, () => ({
    key: `delegate-${key}-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => {
      const h = libraryOf(whole)[lib];
      return h ? route(h, key).fallback : null;
    },
    toValue: (whole, choice) => updateLibrary(whole, lib, (h) => void (route(h, key).fallback = (choice as any) ?? null)),
  }));

export const teamPrimaryPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-primary:${lib}`, () => ({
    key: `team-${role}-primary:${lib}`,
    label: role === "coordinator" ? "Coordinator" : "Monitor",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].primary = choice as any;
      }),
  }));

export const teamFallbackPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-fallback:${lib}`, () => ({
    key: `team-${role}-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].fallback = (choice as any) ?? null;
      }),
  }));

export const teamRolePart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-role:${lib}`, () => ({
    key: `team-${role}-role:${lib}`,
    label: "Role name",
    kind: "text",
    rule: ROLE_RULE,
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].role ?? "",
    toValue: (whole, text) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].role = String(text);
      }),
  }));

export const teamInstructionsPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-instructions:${lib}`, () => ({
    key: `team-${role}-instructions:${lib}`,
    label: `${role === "coordinator" ? "Coordinator" : "Monitor"} instructions`,
    kind: "text",
    rule: INSTRUCTIONS_RULE,
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].instructions ?? "",
    toValue: (whole, text) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].instructions = String(text);
      }),
  }));

export const teamNumberPart = (lib: string, field: TeamNumberField) =>
  spec(H, `team-number-${field}:${lib}`, () => ({
    key: `team-number-${field}:${lib}`,
    label: TEAM_RULES[field].label,
    kind: "number",
    rule: TEAM_RULES[field],
    read: (whole) => (TEAM_NUMBERS[field].path.reduce<any>((o, k) => o?.[k], libraryOf(whole)[lib]?.teams) as number | undefined) ?? null,
    toValue: (whole, n) =>
      updateLibrary(whole, lib, (h) => {
        if (!h.teams) return;
        const path = TEAM_NUMBERS[field].path;
        let o: Record<string, unknown> = h.teams as unknown as Record<string, unknown>;
        for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
        if (typeof n === "number") o[path.at(-1)!] = n;
      }),
  }));

export const teamPausePart = (lib: string) =>
  spec(H, `team-pause:${lib}`, () => ({
    key: `team-pause:${lib}`,
    label: "Pause the team near a usage limit",
    kind: "switch",
    read: (whole) => libraryOf(whole)[lib]?.teams?.monitor.usage.enabled ?? false,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams.monitor.usage.enabled = on;
      }),
  }));

export const specOnPart = (lib: string) =>
  spec(H, `spec-on:${lib}`, () => ({
    key: `spec-on:${lib}`,
    label: "Use a spec writer while spec is on",
    kind: "switch",
    read: (whole) => (libraryOf(whole)[lib]?.specWriter ?? null) !== null,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        h.specWriter = on ? { primary: { backend: "pi", model: "", effort: "" }, fallback: null } : null;
      }),
  }));

export const specPrimaryPart = (lib: string) =>
  spec(H, `spec-primary:${lib}`, () => ({
    key: `spec-primary:${lib}`,
    label: "Spec writer",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.specWriter?.primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.specWriter) h.specWriter.primary = choice as any;
      }),
  }));

export const specFallbackPart = (lib: string) =>
  spec(H, `spec-fallback:${lib}`, () => ({
    key: `spec-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.specWriter?.fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.specWriter) h.specWriter.fallback = (choice as any) ?? null;
      }),
  }));

export const reviewerOnPart = (lib: string) =>
  spec(H, `reviewer-on:${lib}`, () => ({
    key: `reviewer-on:${lib}`,
    label: "Review alignments with a reviewer",
    kind: "switch",
    read: (whole) => !!libraryOf(whole)[lib]?.reviewer,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        if (on) h.reviewer = { primary: { backend: "pi", model: "", effort: "" }, fallback: null };
        else h.reviewer = null;
      }),
  }));

export const reviewerPrimaryPart = (lib: string) =>
  spec(H, `reviewer-primary:${lib}`, () => ({
    key: `reviewer-primary:${lib}`,
    label: "Reviewer",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.reviewer?.primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.reviewer) h.reviewer.primary = choice as any;
      }),
  }));

export const reviewerFallbackPart = (lib: string) =>
  spec(H, `reviewer-fallback:${lib}`, () => ({
    key: `reviewer-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.reviewer?.fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.reviewer) h.reviewer.fallback = (choice as any) ?? null;
      }),
  }));


/** The parts a Models editor binds for one library half; kept here so a view and a test bind the same keys. */
export const helperPartKeys = (lib: string) => ({
  delegate: DELEGATE_ROUTES.map(([key]) => ({ key, primary: delegatePrimaryPart(lib, key), fallback: delegateFallbackPart(lib, key) })),
  teams: teamsPart(lib),
});
