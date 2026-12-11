import {
  domainError,
  type DomainError,
  type PhaseKind,
  type SessionRole,
} from "@livespec/contracts";
import type { CheckName } from "./catalog.ts";

export const GATES = ["human", "self", "escalating"] as const;
export type Gate = (typeof GATES)[number];

export const SUBAGENT_MODES = ["auto", "always"] as const;
export type SubagentMode = (typeof SUBAGENT_MODES)[number];

export type PhaseSkills = Readonly<{
  required: readonly string[];
  optional: readonly string[];
}>;

export type SubagentPolicy = Readonly<{
  role: SessionRole;
  mode: SubagentMode;
  when?: readonly string[];
  skills?: readonly string[];
  advisory?: boolean;
}>;

export type PackPhase = Readonly<{
  id: string;
  kind: PhaseKind;
  gate: Gate;
  checks: readonly CheckName[];
  skills: Readonly<Partial<Record<SessionRole, PhaseSkills>>>;
  subagents: readonly SubagentPolicy[];
  fragments: Readonly<Record<string, string>>;
}>;

export type PackManifest = Readonly<{
  name: string;
  phases: readonly PackPhase[];
  loops: Readonly<Record<string, number>>;
  limits: Readonly<Record<string, number>>;
}>;

export type ManifestIssue = Readonly<{ path: string; message: string }>;

export type InvalidManifest = DomainError<"invalid-manifest"> & {
  readonly details: { readonly issues: readonly ManifestIssue[] };
};

export function invalidManifest(issues: readonly ManifestIssue[]): InvalidManifest {
  const summary = issues.map((i) => `${i.path}: ${i.message}`).join("; ");
  return domainError("invalid-manifest", `invalid manifest: ${summary}`, {
    issues,
  }) as InvalidManifest;
}

export type SkillReference = Readonly<{ path: string; name: string }>;

/** Every skill name the manifest references, with the path of the reference. */
export function skillReferences(manifest: PackManifest): readonly SkillReference[] {
  const refs: SkillReference[] = [];
  manifest.phases.forEach((phase, p) => {
    for (const [role, set] of Object.entries(phase.skills)) {
      for (const list of ["required", "optional"] as const) {
        set[list].forEach((name, i) =>
          refs.push({ path: `phases.${p}.skills.${role}.${list}.${i}`, name }),
        );
      }
    }
    phase.subagents.forEach((sub, s) =>
      (sub.skills ?? []).forEach((name, i) =>
        refs.push({ path: `phases.${p}.subagents.${s}.skills.${i}`, name }),
      ),
    );
  });
  return refs;
}
