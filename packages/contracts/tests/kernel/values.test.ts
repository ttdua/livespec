import { describe, expect, test } from "bun:test";
import {
  BUILD_MODES,
  CAPABILITY_TAGS,
  CHANGE_STATUSES,
  DIFFICULTIES,
  EFFORTS,
  MODEL_TIERS,
  NEED_WEIGHTS,
  OPERATING_TRAITS,
  PHASE_KINDS,
  PRIORITIES,
  PROJECT_MODES,
  REQUEST_KINDS,
  SESSION_ROLES,
  UNIT_STATUSES,
  isOneOf,
} from "../../src/kernel/values.ts";

describe("value sets", () => {
  test("unordered sets hold the approved values", () => {
    expect(PHASE_KINDS).toEqual(["specify", "plan", "build", "review", "ship"]);
    expect(UNIT_STATUSES).toEqual(["blocked", "ready", "running", "stuck", "done", "reopened"]);
    expect(REQUEST_KINDS).toEqual([
      "shaping-review",
      "define-gate",
      "plan-gate",
      "question",
      "stuck",
      "amendment",
      "new-dependency",
      "scope-decision",
      "ship-gate",
    ]);
    expect(SESSION_ROLES).toEqual([
      "orchestrator",
      "shaping",
      "main",
      "scout",
      "implementer",
      "reviewer",
      "verifier",
    ]);
    expect(DIFFICULTIES).toEqual(["low", "medium", "high"]);
    expect(BUILD_MODES).toEqual(["inline", "subagent"]);
    expect(PROJECT_MODES).toEqual(["budget", "standard", "premium"]);
  });

  test("ordered sets keep their order", () => {
    expect(MODEL_TIERS).toEqual(["basic", "broad", "deep", "frontier"]);
    expect(EFFORTS).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(PRIORITIES).toEqual(["urgent", "high", "normal", "low"]);
  });

  test("change statuses follow the precedence", () => {
    expect(CHANGE_STATUSES).toEqual([
      "waiting-for-you",
      "blocked",
      "paused",
      "running",
      "waiting-external",
      "queued",
      "ready",
      "done",
      "abandoned",
    ]);
  });

  test("guard accepts members only", () => {
    expect(isOneOf(EFFORTS, "xhigh")).toBe(true);
    expect(isOneOf(EFFORTS, "extreme")).toBe(false);
    expect(isOneOf(EFFORTS, 3)).toBe(false);
  });
});

describe("capability tags and traits", () => {
  test("tags match the approved list", () => {
    expect(CAPABILITY_TAGS).toEqual([
      "investigation",
      "specification",
      "planning",
      "writing",
      "verification",
      "backend",
      "frontend",
      "data",
      "infrastructure",
      "testing",
      "debugging",
      "code-review",
      "security-review",
      "ui-design",
    ]);
    expect(new Set(CAPABILITY_TAGS).size).toBe(14);
  });

  test("traits match the approved list", () => {
    expect(OPERATING_TRAITS).toEqual([
      "long-context",
      "tool-reliability",
      "instruction-following",
      "speed",
    ]);
  });

  test("superseded tags are absent", () => {
    for (const tag of ["routing", "api-design", "refactoring", "technical-writing"]) {
      expect(isOneOf(CAPABILITY_TAGS, tag)).toBe(false);
    }
  });

  test("need weights", () => {
    expect(NEED_WEIGHTS).toEqual({ core: 1, useful: 0.5 });
  });
});
