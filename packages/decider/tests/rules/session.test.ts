import { describe, expect, test } from "bun:test";
import { idOf, type Effort, type ModelRef, type ModelTier, type Scored } from "@livespec/contracts";
import type { RuleCandidate } from "../../src/rules/candidate.ts";
import { decideSessionByRules, type SessionRulesInput } from "../../src/rules/session.ts";
import type { Work } from "../../src/rules/work.ts";

const ALL: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];
const ref = (id: string): ModelRef => ({ agentId: idOf("agent", "test"), modelId: id });
const cand = (
  id: string,
  tier: ModelTier,
  score = 0.8,
  efforts: readonly Effort[] = ALL,
  extra: Partial<Record<Scored, number>> = {},
): RuleCandidate => ({
  model: ref(id),
  tier,
  scores: { backend: score, testing: score, ...extra },
  efforts,
});

const candidates = [cand("basic", "basic"), cand("broad", "broad"), cand("deep", "deep")];
const unit = (over: Partial<Extract<Work, { kind: "implementer" }>> = {}): Work => ({
  kind: "implementer",
  difficulty: "medium",
  tags: ["backend", "testing"],
  files: [],
  fixRound: 0,
  ...over,
});
const input = (work: Work, over: Partial<SessionRulesInput> = {}): SessionRulesInput => ({
  work,
  candidates,
  mode: "standard",
  frontierAllowed: false,
  recentScores: [],
  emptyTier: "up",
  busy: [],
  reviewerIndependence: false,
  ...over,
});
function decide(i: SessionRulesInput) {
  const r = decideSessionByRules(i);
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
}

describe("decideSessionByRules", () => {
  test("medium unit routes to broad", () => {
    const d = decide(input(unit()));
    expect(d.model.modelId).toBe("broad");
    expect(d.tier).toBe("broad");
    expect(d.requestedTier).toBe("broad");
    expect(d.rule).toBe("cut");
    expect(d.effort).toBe("high");
    expect(d.cutPoints).toBe("seed");
    expect(d.knowledgeScore).toBe(1.3);
    expect(d.reason.startsWith("rules:")).toBe(true);
  });

  test("decision is complete and repeatable", () => {
    const a = decide(input(unit()));
    expect(decide(input(unit()))).toEqual(a);
    expect(Object.keys(a).toSorted()).toEqual(
      [
        "clamped",
        "cutPoints",
        "effort",
        "effortRule",
        "fit",
        "knowledgeScore",
        "model",
        "reason",
        "requestedTier",
        "rule",
        "tier",
      ].toSorted(),
    );
  });

  test("round four by rules", () => {
    const d = decide(input(unit({ fixRound: 4, previousTier: "broad" })));
    expect(d.tier).toBe("deep");
    expect(d.rule).toBe("fix-round-four");
    expect(d.effort).toBe("xhigh");
  });

  test("round four at the top keeps xhigh", () => {
    const deep = cand("deep", "deep", 0.8, ["low", "medium", "high", "xhigh", "max"]);
    const d = decide(input(unit({ fixRound: 4, previousTier: "deep" }), { candidates: [deep] }));
    expect(d.rule).toBe("fix-round-four");
    expect(d.effort).toBe("xhigh");
  });

  test("round four clamps to the model when the offer and the model share no effort", () => {
    const deep = cand("deep", "deep", 0.8, ["high", "max"], { debugging: 0.8 });
    const d = decide(input(unit({ fixRound: 4, previousTier: "deep" }), { candidates: [deep] }));
    expect(d.rule).toBe("fix-round-four");
    expect(d.effort).toBe("high");
    expect(d.effortRule).toBe("clamp");
    expect(d.clamped).toBe(true);
  });

  test("round four with no candidate", () => {
    const r = decideSessionByRules(
      input(unit({ fixRound: 4, previousTier: "broad" }), { candidates: [] }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });

  test("round four without previous tier uses the cut", () => {
    const withDebugging = candidates.map((c) => ({
      ...c,
      scores: { ...c.scores, debugging: 0.8 },
    }));
    const d = decide(input(unit({ fixRound: 4 }), { candidates: withDebugging }));
    expect(d.rule).toBe("cut");
  });

  test("reviewer avoids the implementer's model when independence is on", () => {
    const set = [cand("b1", "broad", 0.9), cand("b2", "broad", 0.7)];
    const d = decide(
      input(
        { kind: "reviewer", implementerModel: ref("b1") },
        { candidates: set, reviewerIndependence: true },
      ),
    );
    expect(d.model.modelId).toBe("b2");
  });

  test("verifier avoids the implementer's model even below the threshold", () => {
    const set = [
      cand("b1", "basic", 0.9, ALL, { verification: 0.9 }),
      cand("b2", "basic", 0.4, ALL, { verification: 0.4 }),
    ];
    const d = decide(
      input(
        { kind: "verifier", implementerModel: ref("b1") },
        { candidates: set, reviewerIndependence: true },
      ),
    );
    expect(d.model.modelId).toBe("b2");
    expect(d.rule).toBe("below-threshold");
  });

  test("reviewer keeps the only model", () => {
    const set = [cand("b1", "broad", 0.9)];
    const d = decide(
      input(
        { kind: "reviewer", implementerModel: ref("b1") },
        { candidates: set, reviewerIndependence: true },
      ),
    );
    expect(d.model.modelId).toBe("b1");
  });

  test("reviewer may use the implementer's model when independence is off", () => {
    const set = [cand("b1", "broad", 0.9), cand("b2", "broad", 0.7)];
    const d = decide(input({ kind: "reviewer", implementerModel: ref("b1") }, { candidates: set }));
    expect(d.model.modelId).toBe("b1");
  });

  test("verifier may use the implementer's model when independence is off", () => {
    const set = [
      cand("b1", "basic", 0.9, ALL, { verification: 0.9 }),
      cand("b2", "basic", 0.4, ALL, { verification: 0.4 }),
    ];
    const d = decide(input({ kind: "verifier", implementerModel: ref("b1") }, { candidates: set }));
    expect(d.model.modelId).toBe("b1");
    expect(d.rule).toBe("cut");
  });

  test("other roles ignore the setting", () => {
    const on = decide(input(unit(), { reviewerIndependence: true }));
    const off = decide(input(unit(), { reviewerIndependence: false }));
    expect(on.model).toEqual(off.model);
  });

  test("tier move is reported", () => {
    const set = [cand("basic", "basic"), cand("broad", "broad")];
    const d = decide(input(unit({ difficulty: "high" }), { candidates: set, emptyTier: "down" }));
    expect(d.requestedTier).toBe("deep");
    expect(d.tier).toBe("broad");
    expect(d.rule).toBe("tier-down");
  });

  test("a busy tier of the cut is not replaced", () => {
    const r = decideSessionByRules(
      input(unit({ difficulty: "high" }), {
        candidates: [cand("broad", "broad")],
        busy: [cand("deep", "deep")],
      }),
    );
    expect(r.ok ? r.value.model.modelId : r.error.code).toBe("no-candidate");
  });

  test("window cut points", () => {
    const d = decide(input(unit(), { recentScores: Array.from({ length: 100 }, () => 1.3) }));
    expect(d.cutPoints).toBe("window");
  });

  test("frontier cut", () => {
    const set = [...candidates, cand("fr", "frontier", 0.9, ALL, { data: 0.9 })];
    const d = decide(
      input(unit({ difficulty: "high", tags: ["data"] }), {
        candidates: set,
        mode: "premium",
        frontierAllowed: true,
      }),
    );
    expect(d.rule).toBe("frontier");
  });

  test("no candidate", () => {
    const r = decideSessionByRules(input(unit(), { candidates: [] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("no-candidate");
  });
});
