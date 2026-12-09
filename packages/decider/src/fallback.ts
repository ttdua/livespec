import type { DomainError, Result } from "@livespec/contracts";

export type RuleOutcome<T, R> = { source: "decider"; value: T } | { source: "rules"; value: R };

/** Returns a valid decider answer unchanged; otherwise falls back to the rules (design D12). */
export function orRules<T, R>(
  answer: Result<T, DomainError<string>>,
  rules: () => R,
): RuleOutcome<T, R> {
  if (answer.ok) return { source: "decider", value: answer.value };
  return { source: "rules", value: rules() };
}
