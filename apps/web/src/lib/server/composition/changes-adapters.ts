import type { InputSink, PackFlows, ProjectRules, SpecDeltas } from "@livespec/changes";
import { ok, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { DurableDocs } from "@livespec/durable-docs";
import type { Input, InputQueue } from "@livespec/inputs";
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

type MainInputs = {
  readonly queue: Pick<InputQueue, "enqueue" | "byKey">;
  /** Resolved on each call. */
  readonly pool: () => Pick<SessionPool, "enqueue" | "listSessions">;
};

const isUnread = (input: Input): boolean => input.state === "queued" || input.state === "delivered";

/** `InputSink.given` over the queue and the change's main sessions in the pool. */
async function givenTo(
  { queue, pool }: MainInputs,
  { changeId, key }: Parameters<InputSink["given"]>[0],
): ReturnType<InputSink["given"]> {
  const mains = (await pool().listSessions({ changeId })).filter((s) => s.role === "main");
  const holder = mains.find((s) => s.current)?.id;
  const keys = [key, ...mains.map((s) => `${key}:${s.id}`)];
  const found = (await Promise.all(keys.map((k) => queue.byKey(k)))).filter((i) => i !== undefined);
  if (found.length === 0) return "none";
  const held = found.some((i) => holder === undefined || i.sessionId === holder || isUnread(i));
  return held ? "held" : "earlier";
}

/**
 * Inputs of main sessions. Those with a trigger go through the session pool (effort milestone),
 * delivered in the background; others stay on the queue.
 */
export function inputSinkOf(queue: MainInputs["queue"], pool: MainInputs["pool"]): InputSink {
  return {
    enqueue: async ({ projectId, sessionId, key, text, trigger, class: inputClass }) => {
      const input = { projectId, class: inputClass ?? "instruction", text, idempotencyKey: key };
      const queued =
        trigger === undefined
          ? await queue.enqueue({ ...input, sessionId })
          : await pool().enqueue(sessionId, input, trigger, { delivery: "background" });
      return queued.ok ? ok(undefined) : queued;
    },
    given: (q) => givenTo({ queue, pool }, q),
  };
}
