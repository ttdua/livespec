import type { AgentId } from "@livespec/contracts";
import { seedCost, seedTrait } from "./cache-trait.ts";
import { applySeed } from "./sources.ts";
import type { ModelRegistry, ProbeReport, WorkerModel } from "./values.ts";

type Advertised = ProbeReport["models"][number];

/** First entry per id: an agent may advertise the same model twice. */
function uniqueById(models: ProbeReport["models"]): Advertised[] {
  const seen = new Map<string, Advertised>();
  for (const m of models) if (!seen.has(m.id)) seen.set(m.id, m);
  return [...seen.values()];
}

function discovered(agentId: AgentId, adv: Advertised, registry: ModelRegistry): WorkerModel {
  const entry = registry.lookup(adv.id);
  const model: WorkerModel = {
    ref: { agentId, modelId: adv.id },
    enabled: false,
    available: true,
    thinkingLevels: adv.thinkingLevels,
    cost: seedCost(entry),
  };
  return applySeed(model, seedTrait(entry));
}

/**
 * Merges a probe report into the stored models of one agent. Kept models keep every
 * attribute except their thinking levels; missing ones become unavailable; new ones
 * are added disabled. Models of other agents are returned unchanged.
 */
export function rediscover(
  current: readonly WorkerModel[],
  agentId: AgentId,
  report: ProbeReport,
  registry: ModelRegistry,
): readonly WorkerModel[] {
  const advertised = uniqueById(report.models);
  const byId = new Map(advertised.map((a) => [a.id, a]));
  const known = new Set<string>();

  const updated = current.map((m): WorkerModel => {
    if (m.ref.agentId !== agentId) return m;
    known.add(m.ref.modelId);
    const adv = byId.get(m.ref.modelId);
    return adv === undefined
      ? { ...m, available: false }
      : { ...m, available: true, thinkingLevels: adv.thinkingLevels };
  });

  const added = advertised
    .filter((a) => !known.has(a.id))
    .map((a) => discovered(agentId, a, registry));

  return [...updated, ...added];
}
