import type { PhaseKind, SessionRole } from "@livespec/contracts";
import type { ProjectSkillSetting, ResolvedSet, SetCandidate } from "./values.ts";

const byName = (a: SetCandidate, b: SetCandidate) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

function allowed(
  s: ProjectSkillSetting | undefined,
  role: SessionRole,
  phaseKind: PhaseKind | undefined,
): boolean {
  if (!s) return true;
  if (!s.enabled) return false;
  if (s.roles !== null && !s.roles.includes(role)) return false;
  if (s.phaseKinds !== null && (phaseKind === undefined || !s.phaseKinds.includes(phaseKind))) {
    return false;
  }
  return true;
}

export function resolveSkillSet(q: {
  pack: readonly SetCandidate[];
  shared: readonly SetCandidate[];
  settings: readonly ProjectSkillSetting[];
  role: SessionRole;
  phaseKind?: PhaseKind;
}): ResolvedSet {
  const settings = new Map(q.settings.map((s) => [s.name, s]));
  const packNames = new Set(q.pack.map((p) => p.name));
  const eligible = [...q.shared]
    .toSorted(byName)
    .filter((c) => allowed(settings.get(c.name), q.role, q.phaseKind));
  return {
    skills: [...q.pack, ...eligible.filter((c) => !packNames.has(c.name))],
    shadowed: eligible.filter((c) => packNames.has(c.name)),
  };
}
