import type { InputSink, PackFlows, ProjectRules, SpecDeltas } from "@livespec/changes";
import { ok, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";
import type { InputQueue } from "@livespec/inputs";
import type { PacksService, PackRepository } from "@livespec/packs";
import type { SessionPool } from "@livespec/session-pool/server";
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

/** Inputs with a trigger go through the session pool (effort milestone); others stay on the queue. */
export function inputSinkOf(
  queue: Pick<InputQueue, "enqueue">,
  pool: () => Pick<SessionPool, "enqueue">,
): InputSink {
  return {
    enqueue: async ({ projectId, sessionId, key, text, trigger }) => {
      const input = { projectId, class: "instruction", text, idempotencyKey: key } as const;
      const queued =
        trigger === undefined
          ? await queue.enqueue({ ...input, sessionId })
          : await pool().enqueue(sessionId, input, trigger);
      return queued.ok ? ok(undefined) : queued;
    },
  };
}
