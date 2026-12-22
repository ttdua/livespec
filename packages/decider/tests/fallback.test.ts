import { describe, expect, mock, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { orRules } from "../src/fallback.ts";

describe("orRules", () => {
  test("decider answered: returns the answer and never calls rules", () => {
    const rules = mock(() => "rule-value");
    const outcome = orRules(ok({ x: 1 }), rules);
    expect(outcome).toEqual({ source: "decider", value: { x: 1 } });
    expect(rules).toHaveBeenCalledTimes(0);
  });

  test("decider failed: calls rules once and returns its result", () => {
    const rules = mock(() => "rule-value");
    const outcome = orRules(err(domainError("timeout", "t")), rules);
    expect(outcome).toEqual({ source: "rules", value: "rule-value" });
    expect(rules).toHaveBeenCalledTimes(1);
  });

  test("empty tier: calls rules once", () => {
    const rules = mock(() => "rule-value");
    const outcome = orRules(err(domainError("empty-tier", "no candidate in tier")), rules);
    expect(outcome).toEqual({ source: "rules", value: "rule-value" });
    expect(rules).toHaveBeenCalledTimes(1);
  });
});
