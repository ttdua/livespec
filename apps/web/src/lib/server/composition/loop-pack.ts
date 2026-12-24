import type { ChangeRepository } from "@livespec/changes";
import type { ChangeId } from "@livespec/contracts";
import type { LoopPack, LoopRole } from "@livespec/fix-loop";
import type { PackPhase, SubagentPolicy } from "@livespec/packs";
import {
  materialiseSkills,
  phaseFactsOf,
  pinnedPhaseOf,
  type PhasePackDeps,
} from "./phase-entries.ts";

type Persona = NonNullable<Parameters<LoopPack["context"]>[2]>;

const PERSONA_TAGS: Readonly<Record<Persona, string>> = {
  security: "tags:security",
  performance: "tags:perf",
  ui: "tags:ui",
};

export type LoopPackDeps = PhasePackDeps & { readonly changes: Pick<ChangeRepository, "get"> };

const hasTag = (p: SubagentPolicy): boolean => p.when?.some((w) => w.startsWith("tags:")) ?? false;

/** The role's policy for the persona, else its first one without a tag condition. */
function policyOf(
  phase: PackPhase,
  role: LoopRole,
  persona: Persona | undefined,
): SubagentPolicy | undefined {
  const policies = phase.subagents.filter((p) => p.role === role);
  const tag = persona === undefined ? undefined : PERSONA_TAGS[persona];
  const tagged =
    tag === undefined ? undefined : policies.find((p) => p.when?.includes(tag) === true);
  return tagged ?? policies.find((p) => !hasTag(p));
}

async function startedState(d: LoopPackDeps, changeId: ChangeId) {
  const state = (await d.changes.get(changeId))?.state;
  return state?.stage === "started" ? state : undefined;
}

/** The change's phase in its pinned pack, with the skills of the subagent's policy. */
export function loopPackOf(d: LoopPackDeps): LoopPack {
  return {
    context: async (changeId, role, persona) => {
      const state = await startedState(d, changeId);
      if (state === undefined) return undefined;
      const pinned = await pinnedPhaseOf(d.packs, state.pin.versionId, state.phase.phaseId);
      if (!pinned.ok) return undefined;
      const { version, phase, packRepo } = pinned.value;
      const names = policyOf(phase, role, persona)?.skills ?? [];
      const wanted = names.map((name) => ({ name, required: true }));
      return {
        phase: phaseFactsOf(phase),
        iteration: state.phase.iteration,
        packRepo,
        role,
        skills: await materialiseSkills(d, version, wanted),
      };
    },
    pin: async (changeId) => {
      const state = await startedState(d, changeId);
      return state && { versionId: state.pin.versionId, phaseId: state.phase.phaseId };
    },
  };
}
