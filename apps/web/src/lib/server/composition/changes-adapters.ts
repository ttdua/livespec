import type { InputSink, PackFlows, ProjectRules, SpecDeltas } from "@livespec/changes";
import { ok, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";
import type { InputQueue } from "@livespec/inputs";
import type { PacksService, PackRepository } from "@livespec/packs";
import type { ProjectService } from "@livespec/projects";

const DEFAULT_CHANGE_ITERATIONS = 3;

/** Pin from the packs service; flow from the pinned version's manifest. */
export function packFlowsOf(
  packs: Pick<PacksService, "resolvePin">,
  repo: Pick<PackRepository, "version">,
): PackFlows {
  return {
    pin: async (projectId) => {
      const pin = await packs.resolvePin(projectId);
      return pin.ok
        ? ok({ packId: pin.value.packId, versionId: pin.value.versionId, number: pin.value.number })
        : pin;
    },
    flow: async (versionId) => {
      const version = await repo.version(versionId);
      if (version === undefined) return undefined;
      return {
        phases: version.manifest.phases.map((p) => ({
          id: p.id,
          kind: p.kind,
          gate: p.gate,
          checks: p.checks,
        })),
        changeIterations: version.manifest.loops.change_iterations ?? DEFAULT_CHANGE_ITERATIONS,
      };
    },
  };
}

export function projectRulesOf(projects: Pick<ProjectService, "get">): ProjectRules {
  return {
    rules: async (id: ProjectId) => {
      const found = await projects.get(id);
      if (!found.ok) return undefined;
      const { dependencyBlock, planGate } = found.value.settings.value;
      return { dependencyBlock, planGate };
    },
  };
}

export function specDeltasOf(docs: Pick<DurableDocs, "delta">): SpecDeltas {
  return { has: async (id: ChangeId) => (await docs.delta(id)).length > 0 };
}

export function inputSinkOf(queue: Pick<InputQueue, "enqueue">): InputSink {
  return {
    enqueue: async ({ projectId, sessionId, key, text }) => {
      const queued = await queue.enqueue({
        projectId,
        sessionId,
        class: "instruction",
        text,
        idempotencyKey: key,
      });
      return queued.ok ? ok(undefined) : queued;
    },
  };
}
