import type { ReviewIssue } from "./errors.ts";
import type { Finding } from "./finding.ts";
import { serializeSubjectKey, subjectKeyOf, type Round } from "./round.ts";

export type PhaseInput = {
  phase: { id: string; checks: readonly string[] };
  iteration: number;
  rounds: readonly Round[];
  findings: readonly Finding[];
  head: string;
};

const issue = (code: ReviewIssue["code"], message: string, subject?: string): ReviewIssue => ({
  source: "reviews",
  code,
  message,
  ...(subject === undefined ? {} : { subject }),
});

function openIssues(rounds: readonly Round[], findings: readonly Finding[]): ReviewIssue[] {
  const ids = new Set<string>(rounds.map((r) => r.id));
  const findingIssues = findings
    .filter((f) => ids.has(f.roundId) && f.disposition === undefined)
    .map((f) => issue("open-finding", `Finding is open: ${f.title}`, f.id));
  const roundIssues = rounds
    .filter((r) => r.state === "open")
    .map((r) => issue("review-open", `Review round ${r.number} is still open`, r.id));
  return [...findingIssues, ...roundIssues];
}

function latestPerSubject(rounds: readonly Round[]): Round[] {
  const latest = new Map<string, Round>();
  for (const r of rounds) {
    const key = serializeSubjectKey(subjectKeyOf(r));
    const seen = latest.get(key);
    if (seen === undefined || r.number >= seen.number) latest.set(key, r);
  }
  return [...latest.values()];
}

function cleanIssues(input: PhaseInput, rounds: readonly Round[]): ReviewIssue[] {
  const whole = rounds.filter((r) => r.subject.kind === "change" && r.state !== "cancelled");
  const missing = whole.some((r) => r.iteration === input.iteration && r.state === "completed")
    ? []
    : [issue("review-missing", "No completed whole-change review in this iteration")];
  const stale = latestPerSubject(whole)
    .filter((r) => r.headSha !== input.head)
    .map((r) =>
      issue(
        "review-stale",
        "Review was opened at an older head",
        serializeSubjectKey(subjectKeyOf(r)),
      ),
    );
  return [...missing, ...stale];
}

/** Exit-check issues of a phase id over every iteration. */
export function evaluatePhase(input: PhaseInput): ReviewIssue[] {
  const rounds = input.rounds.filter((r) => r.phaseId === input.phase.id);
  const issues = openIssues(rounds, input.findings);
  if (!input.phase.checks.includes("review-clean")) return issues;
  return [...issues, ...cleanIssues(input, rounds)];
}
