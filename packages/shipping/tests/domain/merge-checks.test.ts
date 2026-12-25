import { describe, expect, test } from "bun:test";
import type { CheckRun } from "@livespec/contracts";
import { checksVerdict, NO_CHECKS_AFTER_MS } from "../../src/domain/merge-checks.ts";
import { pullOf } from "../testing/builders.ts";

const PUSHED = 1_000;
const at = (afterMs: number) => new Date(PUSHED + afterMs);
const verdict = (checks: CheckRun[], afterMs = 0) =>
  checksVerdict(pullOf({ checks, pushedAt: at(0) }), at(afterMs));

const check = (name: string, state: CheckRun["state"], required = false): CheckRun => ({
  name,
  state,
  ...(required ? { required: true } : {}),
});

describe("checks that decide the merge", () => {
  test("Optional failure does not block", () => {
    expect(verdict([check("ci-ok", "success", true), check("lint-docs", "failure")])).toBe("ready");
  });

  test("Required check pending or failed", () => {
    const other = check("lint-docs", "success");
    expect(verdict([check("ci-ok", "pending", true), other])).toBe("checks-pending");
    expect(verdict([check("ci-ok", "failure", true), other])).toBe("checks-failed");
  });

  test("No required check", () => {
    const checks = [check("a", "success"), check("b", "failure"), check("c", "pending")];
    expect(verdict(checks)).toBe("checks-failed");
  });

  test("No checks right after the push", () => {
    expect(NO_CHECKS_AFTER_MS).toBe(120_000);
    expect(verdict([], 119_000)).toBe("checks-pending");
    expect(verdict([], 120_000)).toBe("no-checks");
  });

  test.each([true, false])(
    "a required name with one failed report counts as failed (marked: %s)",
    (marked) => {
      const checks = [check("ci-ok", "success", true), check("ci-ok", "failure", marked)];
      expect(verdict(checks)).toBe("checks-failed");
    },
  );
});
