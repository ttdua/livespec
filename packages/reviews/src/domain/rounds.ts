import type { FindingId, RequestId } from "@livespec/contracts";
import type { Finding } from "./finding.ts";
import { serializeSubjectKey, subjectKeyOf, type Round, type RoundBudget } from "./round.ts";

export type OpenInput = {
  /** Rounds of one subject key, ordered, across iterations. */
  prior: readonly Round[];
  priorFindings: readonly Finding[];
  cap: number;
  budget: RoundBudget;
  stuckAnswer?: "continue" | "not-continue" | "pending";
};

export type OpenDecision =
  | { kind: "open"; number: number; budget: RoundBudget }
  | {
      kind: "refuse";
      code: "round-open" | "previous-round-open-findings" | "review-rounds-exhausted";
      details: { requestId?: RequestId; findingIds?: FindingId[] };
    }
  | { kind: "raise-stuck"; key: string; rounds: number; budget: RoundBudget };

type Refusal = Extract<OpenDecision, { kind: "refuse" }>;

function blockedByPrevious(input: OpenInput): Refusal | undefined {
  const last = input.prior.at(-1);
  if (last === undefined) return undefined;
  if (last.state === "open") return { kind: "refuse", code: "round-open", details: {} };
  const open = input.priorFindings.filter(
    (f) => f.roundId === last.id && f.disposition === undefined,
  );
  if (open.length === 0) return undefined;
  const findingIds = open.map((f) => f.id);
  return { kind: "refuse", code: "previous-round-open-findings", details: { findingIds } };
}

function raise(input: OpenInput, rounds: number, key: string): OpenDecision {
  const attempt = input.budget.attempt + 1;
  const budget = { budgetFrom: input.budget.budgetFrom, attempt };
  return { kind: "raise-stuck", key: `${key}:${rounds}:${attempt}`, rounds, budget };
}

function exhausted(input: OpenInput, rounds: number, key: string, number: number): OpenDecision {
  const { stuckRequestId } = input.budget;
  if (stuckRequestId === undefined) return raise(input, rounds, key);
  if (input.stuckAnswer === "pending") {
    const details = { requestId: stuckRequestId };
    return { kind: "refuse", code: "review-rounds-exhausted", details };
  }
  if (input.stuckAnswer === "continue") {
    return { kind: "open", number, budget: { budgetFrom: number, attempt: input.budget.attempt } };
  }
  return raise(input, rounds, key);
}

/** Decides whether the next round of a subject key opens (D11). */
export function decideOpen(input: OpenInput): OpenDecision {
  const blocked = blockedByPrevious(input);
  if (blocked !== undefined) return blocked;
  const first = input.prior[0];
  const number = (input.prior.at(-1)?.number ?? 0) + 1;
  const since = input.prior.filter(
    (r) => r.number >= input.budget.budgetFrom && r.state !== "cancelled",
  ).length;
  if (first === undefined || since < input.cap) {
    return { kind: "open", number, budget: input.budget };
  }
  return exhausted(input, since, serializeSubjectKey(subjectKeyOf(first)), number);
}
