import { SESSION_ROLES, type SessionRole } from "@livespec/contracts";
import type { SnapshotFile } from "@livespec/skills";
import { SKILL_MD as IMPLEMENTING } from "./implementing.ts";
import { SKILL_MD as REVIEWING } from "./reviewing.ts";
import { SKILL_MD as ROUTING } from "./routing.ts";
import { SKILL_MD as SCOUTING } from "./scouting.ts";
import { SKILL_MD as SHAPING } from "./shaping.ts";
import { SKILL_MD as VERIFYING } from "./verifying.ts";
import { SKILL_MD as WORKING } from "./working.ts";

export type CoreSkill = Readonly<{
  name: string;
  description: string;
  files: readonly SnapshotFile[];
}>;

const SKILL_NAMES: Readonly<Record<SessionRole, string>> = {
  orchestrator: "livespec-routing",
  shaping: "livespec-shaping",
  main: "livespec-working",
  scout: "livespec-scouting",
  implementer: "livespec-implementing",
  reviewer: "livespec-reviewing",
  verifier: "livespec-verifying",
};

const SKILL_TEXTS: Readonly<Record<SessionRole, string>> = {
  orchestrator: ROUTING,
  shaping: SHAPING,
  main: WORKING,
  scout: SCOUTING,
  implementer: IMPLEMENTING,
  reviewer: REVIEWING,
  verifier: VERIFYING,
};

export function coreSkillName(role: SessionRole): string {
  return SKILL_NAMES[role];
}

/** Reads `description:` from the front matter; texts are fixed, so the line always exists. */
function descriptionOf(text: string): string {
  const line = text.split("\n").find((l) => l.startsWith("description: "));
  return line === undefined ? "" : line.slice("description: ".length);
}

function toCoreSkill(role: SessionRole): CoreSkill {
  const text = SKILL_TEXTS[role];
  return {
    name: SKILL_NAMES[role],
    description: descriptionOf(text),
    files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(text) }],
  };
}

export const CORE_SKILLS: readonly CoreSkill[] = SESSION_ROLES.map(toCoreSkill);
