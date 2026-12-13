import { expect, test } from "bun:test";
import {
  idOf,
  type ModelCandidate,
  type ModelTier,
  type SessionDecision,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { EFFORT_SEED } from "./effort-params.ts";
import { chooseSession, type SessionChoice } from "./session-choice.ts";
import { TIER_SEED, type TierParameters } from "./tier-params.ts";
import { defined } from "../testing/defined.ts";

const ref = (id: string) => ({ agentId: idOf("agent", "pi"), modelId: id });
const cand = (id: string, tier: ModelTier): ModelCandidate => ({
  model: ref(id),
  tier,
  scores: {},
});
const ALL = [cand("b1", "basic"), cand("b2", "broad"), cand("b3", "broad"), cand("d1", "deep")];
const standard: TierParameters = defined(TIER_SEED[1]);
const premium: TierParameters = defined(TIER_SEED[2]);

function run(
  answer: Partial<SessionDecision>,
  over: {
    candidates?: readonly ModelCandidate[];
    frontier?: boolean;
    down?: boolean;
    params?: TierParameters;
  } = {},
): SessionChoice {
  const frontier = over.frontier ?? false;
  const request: SessionDecisionRequest = {
    requestId: "r",
    role: "implementer",
    needs: [],
    mode: "standard",
    frontierAllowed: frontier,
    attempt: 1,
    triedModels: [],
    candidates: over.candidates ?? ALL,
    offeredEfforts: ["low", "medium", "high", "xhigh"],
    offeredTiers: frontier ? ["basic", "broad", "deep", "frontier"] : ["basic", "broad", "deep"],
  };
  return chooseSession({
    answer: { model: ref("b1"), effort: "high", reason: "x", ...answer },
    request,
    tierParams: over.params ?? standard,
    effortParams: defined(EFFORT_SEED[1]),
    allowTierDown: over.down ?? false,
  });
}

const chosen = (c: SessionChoice) => {
  if (c.kind !== "chosen") throw new Error(`expected chosen, got ${c.kind}`);
  return c;
};

// Tier from stored cut points
test("score at the basic cut gives basic", () => {
  const c = chosen(
    run({ tierProbabilities: { basic: 0.2, broad: 0.8 }, modelProbabilities: [1, 0, 0, 0] }),
  );
  expect(c.tier).toMatchObject({ requested: "basic", used: "basic", rule: "cut", tierScore: 0.8 });
});
test("score above the broad cut gives deep", () => {
  const c = chosen(
    run({ tierProbabilities: { broad: 0.3, deep: 0.7 }, modelProbabilities: [0, 0, 0, 1] }),
  );
  expect(c.tier).toMatchObject({ requested: "deep", rule: "cut", tierScore: 1.7 });
});
test("score between the cuts gives broad", () => {
  const c = chosen(
    run({
      tierProbabilities: { broad: 0.6, deep: 0.4 },
      modelProbabilities: [0, 1, 0, 0],
    }),
  );
  expect(c.tier.requested).toBe("broad");
});
test("frontier cut only applies when frontier is allowed", () => {
  const p = { basic: 0, broad: 0, deep: 0, frontier: 1 };
  const frontierCands = [...ALL, cand("f1", "frontier")];
  const on = chosen(
    run(
      { tierProbabilities: p, modelProbabilities: [0, 0, 0, 0, 1] },
      { frontier: true, candidates: frontierCands },
    ),
  );
  expect(on.tier).toMatchObject({ requested: "frontier", used: "frontier" });
  const off = chosen(
    run({ tierProbabilities: { basic: 0, broad: 0, deep: 1 }, modelProbabilities: [0, 0, 0, 1] }),
  );
  expect(off.tier.requested).toBe("deep");
});
test("premium has no basic cut", () => {
  const c = chosen(
    run({ tierProbabilities: { basic: 1 }, modelProbabilities: [0, 1, 0, 0] }, { params: premium }),
  );
  expect(c.tier.requested).toBe("broad");
  expect(c.tier.cutPoints).toEqual(premium);
});

// Tier without a score
test("no score uses the answered tier", () => {
  const c = chosen(run({ tier: "deep", model: ref("d1") }));
  expect(c.tier).toMatchObject({ requested: "deep", used: "deep", rule: "answered-tier" });
  expect(c.tier.tierScore).toBeUndefined();
});
test("probabilities with no score and no tier are invalid", () => {
  expect(run({ tierProbabilities: { basic: 0, broad: 0, deep: 0 } }).kind).toBe("invalid");
});

// Model inside the tier
test("highest probability inside the tier wins", () => {
  const c = chosen(run({ tier: "broad", modelProbabilities: [0.9, 0.2, 0.5, 0.4] }));
  expect(c.model).toEqual(ref("b3"));
});
test("a tie picks the earliest candidate", () => {
  const c = chosen(run({ tier: "broad", modelProbabilities: [0, 0.5, 0.5, 0] }));
  expect(c.model).toEqual(ref("b2"));
});
test("all-zero probabilities still pick the earliest in the tier", () => {
  const c = chosen(run({ tier: "broad", modelProbabilities: [0, 0, 0, 0] }));
  expect(c.model).toEqual(ref("b2"));
});
test("answered model without probabilities must be in the tier", () => {
  expect(chosen(run({ tier: "broad", model: ref("b3") })).model).toEqual(ref("b3"));
  expect(run({ tier: "broad", model: ref("d1") }).kind).toBe("invalid");
});
test("answered model in the lower tier after a move", () => {
  const cands = [cand("b1", "basic"), cand("b2", "broad")];
  const c = chosen(run({ tier: "deep", model: ref("b2") }, { candidates: cands, down: true }));
  expect(c.tier).toMatchObject({ requested: "deep", used: "broad", rule: "tier-down" });
  expect(c.model).toEqual(ref("b2"));
  expect(run({ tier: "deep", model: ref("b1") }, { candidates: cands, down: true }).kind).toBe(
    "invalid",
  );
});
test("answered model not in the used tier after a move is invalid", () => {
  const cands = [cand("b1", "basic"), cand("d0", "deep")];
  expect(
    run({ tier: "frontier", model: ref("b1") }, { candidates: cands, down: true, frontier: true })
      .kind,
  ).toBe("invalid");
});

// Empty tier on the decider path
test("empty tier without tier-down is empty-tier", () => {
  const c = run({ tier: "deep" }, { candidates: [cand("b1", "basic")] });
  expect(c.kind).toBe("empty-tier");
  if (c.kind === "empty-tier")
    expect(c.tier).toMatchObject({ requested: "deep", rule: "answered-tier" });
  if (c.kind === "empty-tier") expect(c.tier.used).toBeUndefined();
});
test("empty tier with tier-down moves to the nearest lower tier", () => {
  const c = chosen(
    run(
      { tier: "deep", modelProbabilities: [1, 0, 0] },
      { candidates: [cand("b1", "basic"), cand("b2", "broad")], down: true },
    ),
  );
  expect(c.tier).toMatchObject({ requested: "deep", used: "broad", rule: "tier-down" });
});
test("never upward", () => {
  const c = run(
    { tier: "basic" },
    { candidates: [cand("b2", "broad"), cand("d1", "deep")], down: true },
  );
  expect(c.kind).toBe("empty-tier");
});
test("never to frontier", () => {
  const c = chosen(
    run(
      { tier: "deep", modelProbabilities: [1, 0] },
      { candidates: [cand("b1", "basic"), cand("f1", "frontier")], down: true, frontier: true },
    ),
  );
  expect(c.tier).toMatchObject({ requested: "deep", used: "basic" });
  expect(c.model).toEqual(ref("b1"));
});

// Answer without a tier
test("model only: requested and used are the model's tier", () => {
  const c = chosen(run({ model: ref("b3") }));
  expect(c.tier).toMatchObject({ requested: "broad", used: "broad", rule: "answered-model" });
  expect(c.model).toEqual(ref("b3"));
});
test("model only keeps the stored cut points for the record", () => {
  expect(chosen(run({ model: ref("d1") })).tier.cutPoints).toEqual(standard);
});
test("model only with an unoffered model is invalid", () => {
  expect(run({ model: ref("zz") }).kind).toBe("invalid");
});

// Effort at creation
test("effort from probabilities at the cut points", () => {
  const c = chosen(run({ tier: "basic", effortProbabilities: { low: 0.1, medium: 0.9 } }));
  expect(c.effort).toEqual({
    level: "medium",
    score: 0.9,
    probabilities: { low: 0.1, medium: 0.9 },
  });
});
test("effort answered when there are no probabilities", () => {
  const c = chosen(run({ tier: "basic", effort: "xhigh" }));
  expect(c.effort).toEqual({ level: "xhigh" });
});
test("a session effort has no lowering margin", () => {
  const c = chosen(
    run({ tier: "basic", effortProbabilities: { medium: 0.95, low: 0.05 }, effort: "high" }),
  );
  expect(c.effort.level).toBe("medium");
});
