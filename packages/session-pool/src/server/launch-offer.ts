import { sameModel, type AgentId, type ModelCandidate } from "@livespec/contracts";
import type { RuleCandidate } from "@livespec/decider";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { isReadOnly } from "./read-only.ts";
import { roundFourCandidates } from "./round-four.ts";

/** The models a session may be launched on, each with the efforts it is offered. */
export type Offer = {
  /** Every eligible model, before the round-four offer: what a pin may name. */
  readonly eligible: readonly RuleCandidate[];
  /** The offered models that have a free slot: those to decide among. */
  readonly free: readonly RuleCandidate[];
  /** The offered models without a free slot: waited for, not replaced by a model outside the offer. */
  readonly busy: readonly RuleCandidate[];
  /** Agents dropped because their profile cannot enforce read-only roles. */
  readonly leftOut: readonly AgentId[];
};

/** Read-only roles only run on agents whose profile enforces it. */
async function readOnlyFit(
  core: PoolCore,
  r: SessionRecord,
  raw: readonly ModelCandidate[],
): Promise<{ kept: readonly ModelCandidate[]; leftOut: readonly AgentId[] }> {
  if (!isReadOnly(r)) return { kept: raw, leftOut: [] };
  const agents = new Map((await core.deps.pools.listAgents()).map((a) => [a.id, a]));
  const unfit = (c: ModelCandidate): boolean => {
    const agent = agents.get(c.model.agentId);
    return agent !== undefined && core.deps.profiles.forAgent(agent).readOnly === "none";
  };
  const kept = raw.filter((c) => !unfit(c));
  const leftOut = [...new Set(raw.filter(unfit).map((c) => c.model.agentId))];
  return { kept, leftOut };
}

async function withEfforts(
  core: PoolCore,
  candidates: readonly ModelCandidate[],
): Promise<readonly RuleCandidate[]> {
  return Promise.all(
    candidates.map(async (c) => ({
      ...c,
      efforts: await core.deps.pools.offeredEfforts(c.model),
    })),
  );
}

/** The session's offer at this moment, made from every eligible model, whatever slots are held. */
export async function offerFor(
  core: PoolCore,
  r: SessionRecord,
  settings: { readonly frontier: boolean },
): Promise<Offer> {
  const query = { role: r.role, frontierAllowed: settings.frontier };
  const { kept, leftOut } = await readOnlyFit(core, r, await core.deps.pools.eligibleModels(query));
  const eligible = await withEfforts(core, kept);
  const offered = roundFourCandidates(r.work, eligible, settings.frontier);
  const available = await core.deps.pools.candidates(query);
  const isFree = (c: RuleCandidate): boolean => available.some((a) => sameModel(a.model, c.model));
  return {
    eligible,
    free: offered.filter(isFree),
    busy: offered.filter((c) => !isFree(c)),
    leftOut,
  };
}
