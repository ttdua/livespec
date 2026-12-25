import { expect, test } from "bun:test";
import { MODE_TARGETS } from "@livespec/decider";
import {
  idOf,
  type EmptyTier,
  type ModelRef,
  type ModelCandidate,
  type ModelTier,
  type SessionDecision,
  type SessionDecisionRequest,
} from "@livespec/contracts";
import { EFFORT_SEED, type EffortParameters } from "../../src/domain/effort-params.ts";
import { encodeDeciderContext } from "../../src/domain/context.ts";
import { chooseSession, type SessionChoice } from "../../src/domain/session-choice.ts";
import { TIER_SEED, type TierParameters } from "../../src/domain/tier-params.ts";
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
    emptyTier?: EmptyTier;
    busyTiers?: readonly ModelTier[];
    params?: TierParameters;
    effortParams?: EffortParameters;
    implementerModel?: ModelRef;
    context?: string;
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
    ...(over.implementerModel === undefined ? {} : { implementerModel: over.implementerModel }),
    candidates: over.candidates ?? ALL,
    offeredEfforts: ["low", "medium", "high", "xhigh"],
    offeredTiers: frontier ? ["basic", "broad", "deep", "frontier"] : ["basic", "broad", "deep"],
    ...(over.context === undefined ? {} : { context: over.context }),
  };
  return chooseSession({
    answer: { model: ref("b1"), effort: "high", reason: "x", ...answer },
    request,
    tierParams: over.params ?? standard,
    effortParams: over.effortParams ?? defined(EFFORT_SEED[1]),
    emptyTier: over.emptyTier ?? "up",
    busyTiers: over.busyTiers ?? [],
  });
}

const NO_RISK = { signals: [], threshold: 0.7 };
const chosen = (c: SessionChoice) => {
  if (c.kind !== "chosen") throw new Error(`expected chosen, got ${c.kind}`);
  return c;
};

// Tier from stored cut points
const FRONT = [...ALL, cand("f1", "frontier")];
const tierAt = (
  tierProbabilities: NonNullable<SessionDecision["tierProbabilities"]>,
  over: Parameters<typeof run>[1] = {},
) =>
  chosen(
    run(
      { tierProbabilities, modelProbabilities: FRONT.map(() => 1) },
      { frontier: true, candidates: FRONT, ...over },
    ),
  );

test("seed standard maps scores to tiers", () => {
  expect(tierAt({ basic: 0.2, broad: 0.8 }).tier).toMatchObject({
    requested: "basic",
    tierScore: 0.8,
  });
  expect(tierAt({ broad: 0.7, deep: 0.3 }).tier).toMatchObject({
    requested: "broad",
    tierScore: 1.3,
  });
  expect(tierAt({ broad: 0.2, deep: 0.8 }).tier).toMatchObject({
    requested: "deep",
    tierScore: 1.8,
  });
  expect(tierAt({ deep: 0.8, frontier: 0.2 }).tier).toMatchObject({
    requested: "frontier",
    tierScore: 2.2,
    rule: "cut",
  });
});
test("a score exactly on a cut belongs to the lower tier, frontierMin to frontier", () => {
  expect(tierAt({ broad: 0.955, deep: 0.045 }).tier).toMatchObject({
    requested: "basic",
    tierScore: 1.045,
  });
  expect(tierAt({ deep: 0.945, frontier: 0.055 }).tier).toMatchObject({
    requested: "frontier",
    tierScore: 2.055,
  });
});
test("a score of 2.5 is frontier with frontier on", () => {
  expect(tierAt({ deep: 0.5, frontier: 0.5 }).tier).toMatchObject({
    requested: "frontier",
    tierScore: 2.5,
  });
});
test("frontier off ignores the frontier cut", () => {
  // A score above 2 cannot come from the three offered tiers, so a low stored frontierMin is used.
  const low: TierParameters = { ...standard, frontierMin: 1.5 };
  const probabilities = { broad: 0.2, deep: 0.8 };
  const off = chosen(
    run({ tierProbabilities: probabilities, modelProbabilities: [1, 1, 1, 1] }, { params: low }),
  );
  expect(off.tier).toMatchObject({ requested: "deep", tierScore: 1.8 });
  const on = tierAt(probabilities, { params: low });
  expect(on.tier).toMatchObject({ requested: "frontier" });
});
test("an edited broadMax changes the tier", () => {
  const edited: TierParameters = { ...standard, broadMax: 1.9 };
  const c = chosen(
    run(
      { tierProbabilities: { broad: 0.2, deep: 0.8 }, modelProbabilities: [1, 1, 1, 1] },
      { params: edited },
    ),
  );
  expect(c.tier).toMatchObject({ requested: "broad", tierScore: 1.8, cutPoints: edited });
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
  const c = chosen(
    run({ tier: "deep", model: ref("b2") }, { candidates: cands, emptyTier: "down" }),
  );
  expect(c.tier).toMatchObject({ requested: "deep", used: "broad", rule: "tier-down" });
  expect(c.model).toEqual(ref("b2"));
  expect(
    run({ tier: "deep", model: ref("b1") }, { candidates: cands, emptyTier: "down" }).kind,
  ).toBe("invalid");
});
test("answered model not in the used tier after a move is invalid", () => {
  const cands = [cand("b1", "basic"), cand("d0", "deep")];
  expect(
    run(
      { tier: "frontier", model: ref("b1") },
      { candidates: cands, emptyTier: "down", frontier: true },
    ).kind,
  ).toBe("invalid");
});

// Used tier on the decider path
const used = (c: SessionChoice) => chosen(c).tier;

test("down moves to the nearest lower tier", () => {
  const c = chosen(
    run(
      { tier: "deep", modelProbabilities: [1, 0.2, 0.6] },
      {
        candidates: [cand("b1", "basic"), cand("b2", "broad"), cand("b3", "broad")],
        emptyTier: "down",
      },
    ),
  );
  expect(c.tier).toMatchObject({ requested: "deep", used: "broad", rule: "tier-down" });
  expect(c.model).toEqual(ref("b3"));
});
test("up moves to the nearest higher tier", () => {
  const c = chosen(
    run(
      { tier: "basic", modelProbabilities: [0.6, 0.2, 1] },
      { candidates: [cand("b2", "broad"), cand("b3", "broad"), cand("d1", "deep")] },
    ),
  );
  expect(c.tier).toMatchObject({ requested: "basic", used: "broad", rule: "tier-up" });
  expect(c.model).toEqual(ref("b2"));
});
test("nothing in the preferred direction moves the other way", () => {
  const c = run({ tier: "deep", modelProbabilities: [1] }, { candidates: [cand("b2", "broad")] });
  expect(used(c)).toMatchObject({ used: "broad", rule: "tier-down" });
});
test.each(["up", "down"] as const)(
  "an offer of higher tiers only moves up with %s",
  (emptyTier) => {
    const c = run(
      { tier: "broad", modelProbabilities: [1] },
      { candidates: [cand("d1", "deep")], emptyTier },
    );
    expect(used(c)).toMatchObject({ requested: "broad", used: "deep", rule: "tier-up" });
  },
);
test("a busy requested tier chooses no model", () => {
  const c = run(
    { tier: "basic", model: ref("b2"), modelProbabilities: [1] },
    { candidates: [cand("b2", "broad")], busyTiers: ["basic"] },
  );
  expect(c).toMatchObject({ kind: "busy-tier", tier: { requested: "basic" } });
  expect(c.kind === "busy-tier" && "used" in c.tier).toBe(false);
});
test("a busy tier without model probabilities does not check the answered model", () => {
  const c = run(
    { tier: "basic", model: ref("b2") },
    { candidates: [cand("b2", "broad")], busyTiers: ["basic"] },
  );
  expect(c.kind).toBe("busy-tier");
});
test("a busy target of a move is waited for", () => {
  const c = run(
    { tier: "basic", modelProbabilities: [1] },
    { candidates: [cand("d1", "deep")], busyTiers: ["broad"] },
  );
  expect(c.kind).toBe("busy-tier");
});
test("a busy peer does not hold back a free model of the tier", () => {
  const c = run(
    { tier: "broad", modelProbabilities: [1] },
    { candidates: [cand("b2", "broad")], busyTiers: ["broad"] },
  );
  expect(chosen(c).model).toEqual(ref("b2"));
});
test("only frontier for a broad request leaves no tier to use", () => {
  const c = run({ tier: "broad" }, { candidates: [cand("f1", "frontier")], frontier: true });
  expect(c).toMatchObject({ kind: "empty-tier", tier: { requested: "broad" } });
  expect(c.kind === "empty-tier" && "used" in c.tier).toBe(false);
});
test("never to frontier", () => {
  const c = chosen(
    run(
      { tier: "deep", modelProbabilities: [1, 0] },
      { candidates: [cand("b1", "basic"), cand("f1", "frontier")], frontier: true },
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
test("model only ignores model probabilities", () => {
  const c = chosen(run({ model: ref("b2"), modelProbabilities: [0, 0, 1, 0] }));
  expect(c.model).toEqual(ref("b2"));
  expect(c.tier.rule).toBe("answered-model");
});
test("reviewer has no restriction by default", () => {
  const c = chosen(
    run({ tier: "broad", modelProbabilities: [0, 0.2, 0.7, 0] }, { implementerModel: ref("b3") }),
  );
  expect(c.model).toEqual(ref("b3"));
});
test("reviewer answer stays final with independence on", () => {
  const c = chosen(
    run(
      { tier: "broad", modelProbabilities: [0, 0.2, 0.7, 0] },
      {
        implementerModel: ref("b3"),
        context: encodeDeciderContext({
          targetMix: MODE_TARGETS.standard,
          riskSignals: [],
          reviewerIndependence: true,
          triggers: [],
        }),
      },
    ),
  );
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
    risk: NO_RISK,
  });
});
test("effort answered when there are no probabilities", () => {
  const c = chosen(run({ tier: "basic", effort: "xhigh" }));
  expect(c.effort).toEqual({ level: "xhigh", risk: NO_RISK });
});
test("a session effort has no lowering margin", () => {
  const c = chosen(
    run({ tier: "basic", effortProbabilities: { medium: 0.95, low: 0.05 }, effort: "high" }),
  );
  expect(c.effort.level).toBe("medium");
});
test("same mapping as a re-decision", () => {
  const c = chosen(
    run({ tier: "basic", effortProbabilities: { low: 0.1, medium: 0.2, high: 0.5, xhigh: 0.2 } }),
  );
  expect(c.effort).toMatchObject({ level: "high", score: 1.8 });
});
test("an edited effort cut point is used at creation", () => {
  const params: EffortParameters = { ...defined(EFFORT_SEED[1]), highMax: 2.2 };
  const c = chosen(
    run({ tier: "basic", effortProbabilities: { high: 1 } }, { effortParams: params }),
  );
  expect(c.effort).toMatchObject({ level: "high", score: 2 });
});
test("effort medium without probabilities stays medium", () => {
  expect(chosen(run({ tier: "basic", effort: "medium" })).effort).toEqual({
    level: "medium",
    risk: NO_RISK,
  });
});
