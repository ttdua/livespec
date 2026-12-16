import type { Effort, ModelCandidate, ModelRef, SessionRole } from "@livespec/contracts";
import { blendedCost, offeredEfforts, type WorkerAgent, type WorkerModel } from "../../index.ts";
import type { PoolsRepository } from "../ports.ts";
import type { SlotLedger } from "../slot-ledger.ts";

export type Candidates = {
  candidates(q: {
    role: SessionRole;
    frontierAllowed: boolean;
  }): Promise<readonly ModelCandidate[]>;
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
  return {
    async candidates({ role, frontierAllowed }) {
      if (role === "orchestrator") return [];
      const agents = new Map((await repo.listAgents()).map((a) => [a.id, a]));
      const found: ModelCandidate[] = [];
      for (const m of await repo.listModels()) {
        const { tier } = m;
        if (!m.enabled || !m.available || tier === undefined) continue;
        if (tier === "frontier" && !frontierAllowed) continue;
        if (!agentReady(agents.get(m.ref.agentId))) continue;
        if (!(await slots.wouldFit({ model: m.ref, role, purpose: "work" }))) continue;
        found.push(toCandidate({ ...m, tier }));
      }
      return found;
    },
    async offeredEfforts(ref) {
      const m = await repo.findModel(ref);
      return m === undefined ? [] : offeredEfforts(m.thinkingLevels);
    },
  };
}
