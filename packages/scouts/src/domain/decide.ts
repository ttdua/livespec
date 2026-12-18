import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { FindingIssue, RecordOutcome, ScoutFinding, ScoutResult, Survey } from "./survey.ts";
import { checkResult, parseFinding } from "./validate.ts";

const closed = (): DomainError<"survey-closed"> =>
  domainError("survey-closed", "the survey is not open");

/** `survey` is the updated survey, absent when nothing was stored. */
export type RecordDecision = { readonly outcome: RecordOutcome; readonly survey?: Survey };

/** Stores the valid items after the earlier findings; an all-rejected batch writes nothing. */
export function decideRecord(
  survey: Survey,
  items: readonly unknown[],
  now: Date,
): Result<RecordDecision, DomainError<"survey-closed">> {
  if (survey.state.kind !== "open") return err(closed());
  const recorded: number[] = [];
  const rejected: { index: number; issues: readonly FindingIssue[] }[] = [];
  const added: ScoutFinding[] = [];
  for (const [index, item] of items.entries()) {
    const parsed = parseFinding(item);
    if (!parsed.ok) {
      rejected.push({ index, issues: parsed.error.issues });
      continue;
    }
    recorded.push(index);
    added.push({ ...parsed.value, seq: survey.findings.length + added.length, recordedAt: now });
  }
  const outcome = { recorded, rejected };
  if (added.length === 0) return ok({ outcome });
  return ok({
    outcome,
    survey: { ...survey, findings: [...survey.findings, ...added], version: survey.version + 1 },
  });
}

/** Moves an open survey to `submitted`; a blank summary or open point is `invalid-result`. */
export function decideSubmit(
  survey: Survey,
  raw: unknown,
  now: Date,
): Result<Survey, DomainError<"survey-closed" | "invalid-result">> {
  if (survey.state.kind !== "open") return err(closed());
  const result = checkResult(raw);
  if (!result.ok) {
    const paths = result.error.issues.map((i) => i.path).join(", ");
    return err(
      domainError("invalid-result", `invalid result: ${paths}`, { issues: result.error.issues }),
    );
  }
  const value: ScoutResult = result.value;
  return ok({
    ...survey,
    state: { kind: "submitted", result: value, closedAt: now },
    version: survey.version + 1,
  });
}

/** Moves an open survey to `abandoned`, keeping its findings; a closed survey is unchanged. */
export function decideAbandon(survey: Survey, now: Date): Survey | undefined {
  if (survey.state.kind !== "open") return undefined;
  return { ...survey, state: { kind: "abandoned", closedAt: now }, version: survey.version + 1 };
}
