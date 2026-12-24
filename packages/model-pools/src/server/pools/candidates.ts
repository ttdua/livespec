import type { Effort, ModelCandidate, ModelRef, SessionRole } from "@livespec/contracts";
import { blendedCost, offeredEfforts, type WorkerAgent, type WorkerModel } from "../../index.ts";
import type { PoolsRepository } from "../ports.ts";
import type { SlotLedger } from "../slot-ledger.ts";

type CandidateQuery = { role: SessionRole; frontierAllowed: boolean };

export type Candidates = {
  /** The eligible models that have a free slot for the role, in the same order. */
  candidates(q: CandidateQuery): Promise<readonly ModelCandidate[]>;
  /**
   * The models a session of the role may run on, whether or not a slot is free: enabled,
   * available, with a tier, on a ready agent, frontier ones only when allowed. None for the
   * orchestrator.
   */
  eligibleModels(q: CandidateQuery): Promise<readonly ModelCandidate[]>;
  offeredEfforts(ref: ModelRef): Promise<readonly Effort[]>;
};

type Deps = { repo: PoolsRepository; slots: SlotLedger };

const agentReady = (a: WorkerAgent | undefined): a is WorkerAgent =>
  a !== undefined && a.enabled && a.lastCheck?.ok === true;

function toCandidate(m: WorkerModel & { tier: NonNullable<WorkerModel["tier"]> }): ModelCandidate {
  const cost = blendedCost(m.cost);
  return {
    model: m.ref,
    tier: m.tier,
    scores: m.scores ?? {},
    ...(cost === undefined ? {} : { costPerMTokens: cost }),
    ...(m.scoresSource === undefined ? {} : { scoresSource: m.scoresSource }),
  };
}

export function createCandidates({ repo, slots }: Deps): Candidates {
  async function eligibleModels({
    role,
    frontierAllowed,
  }: CandidateQuery): Promise<readonly ModelCandidate[]> {
    if (role === "orchestrator") return [];
    const agents = new Map((await repo.listAgents()).map((a) => [a.id, a]));
    const found: ModelCandidate[] = [];
    for (const m of await repo.listModels()) {
      const { tier } = m;
      if (!m.enabled || !m.available || tier === undefined) continue;
      if (tier === "frontier" && !frontierAllowed) continue;
      if (!agentReady(agents.get(m.ref.agentId))) continue;
      found.push(toCandidate({ ...m, tier }));
    }
    return found;
  }

  return {
    eligibleModels,
    async candidates(q) {
      const free: ModelCandidate[] = [];
      for (const c of await eligibleModels(q)) {
        if (await slots.wouldFit({ model: c.model, role: q.role, purpose: "work" })) free.push(c);
      }
      return free;
    },
    async offeredEfforts(ref) {
      const m = await repo.findModel(ref);
      return m === undefined ? [] : offeredEfforts(m.thinkingLevels);
    },
  };
}
