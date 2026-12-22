import { describe, expect, test } from "bun:test";
import type { TagNeed } from "@livespec/contracts";
import { FIT_THRESHOLD, fit } from "../../src/rules/fit.ts";

describe("fit", () => {
  test("threshold is 0.6", () => {
    expect(FIT_THRESHOLD).toBe(0.6);
  });

  test("weighted fit", () => {
    const needs: TagNeed[] = [
      { tag: "backend", weight: "core" },
      { tag: "speed", weight: "useful" },
    ];
    expect(fit({ backend: 0.9, speed: 0.3 }, needs)).toBe(0.7);
  });

  test("missing score counts as zero", () => {
    const needs: TagNeed[] = [
      { tag: "backend", weight: "core" },
      { tag: "frontend", weight: "core" },
    ];
    expect(fit({ backend: 0.8 }, needs)).toBe(0.4);
  });

  test("fit is rounded to 3 decimals", () => {
    const needs: TagNeed[] = [
      { tag: "backend", weight: "core" },
      { tag: "frontend", weight: "core" },
      { tag: "data", weight: "core" },
    ];
    expect(fit({ backend: 1 }, needs)).toBe(0.333);
  });

  test("empty profile", () => {
    expect(fit({ backend: 1 }, [])).toBe(0);
  });
});
