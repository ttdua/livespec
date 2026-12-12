import type { Scored } from "@livespec/contracts";

/** Every capability tag and operating trait scored the same; a complete `ModelScoring["scores"]`. */
export function uniformScores(value: number): Record<Scored, number> {
  return {
    investigation: value,
    specification: value,
    planning: value,
    writing: value,
    verification: value,
    backend: value,
    frontend: value,
    data: value,
    infrastructure: value,
    testing: value,
    debugging: value,
    "code-review": value,
    "security-review": value,
    "ui-design": value,
    "long-context": value,
    "tool-reliability": value,
    "instruction-following": value,
    speed: value,
  };
}
