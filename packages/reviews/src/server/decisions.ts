import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
  type FindingId,
  type RequestId,
  type Result,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import * as v from "valibot";
import { DECISION_OPTIONS, decisionRefusal } from "../domain/decision.ts";
import type { Finding, FindingDecision } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import type { ReviewsServiceDeps } from "./deps.ts";
import type { ReviewRequestOpener } from "./ports.ts";
import { runWrite, type Work } from "./run-command.ts";

export type DecisionCode =
  | "invalid-decision"
  | "finding-not-found"
  | "finding-closed"
  | "decision-pending"
  | "decision-unavailable";

type Refused = DomainError<DecisionCode>;

/** Same rule as change names in `changes`. */
const CHANGE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_CHANGE_NAME = 41;

const Text = v.pipe(v.string(), v.trim(), v.nonEmpty());
const Option = v.picklist(DECISION_OPTIONS);
const DecisionSchema = v.object({
  reason: Text,
  changeName: v.pipe(v.string(), v.regex(CHANGE_NAME), v.maxLength(MAX_CHANGE_NAME)),
  shapingTitle: Text,
  consequences: v.object({
    "fix-here": Text,
    "new-change": Text,
    shaping: Text,
    skip: Text,
  }),
  recommended: v.exactOptional(Option),
});

type DecisionInput = v.InferOutput<typeof DecisionSchema>;

function parseDecision(input: unknown): Result<DecisionInput, Refused> {
  const parsed = v.safeParse(DecisionSchema, input);
  if (parsed.success) return ok(parsed.output);
  return err(domainError("invalid-decision", parsed.issues[0].message));
}

/** The finding reference cited by its decision and follow-up work. */
export const findingRef = (finding: Finding): string =>
  `ref:finding/${finding.id}@${finding.itemVersion}`;

type Located = { finding: Finding; round: Round };

/** Opens the request; idempotent per finding and decision number. */
async function openRequest(
  open: ReviewRequestOpener,
  { finding, round }: Located,
  input: DecisionInput,
  n: number,
): Promise<Result<RequestId, Refused>> {
  const opened = await open.openDecision({
    projectId: round.projectId,
    changeId: finding.changeId,
    findingRef: findingRef(finding),
    title: finding.title,
    reason: input.reason,
    consequences: input.consequences,
    ...(input.recommended === undefined ? {} : { recommended: input.recommended }),
    key: `finding:${finding.id}:decision:${n}`,
  });
  if (opened.ok) return opened;
  return err(domainError("decision-unavailable", opened.error.message));
}

/** Refuses on the finding read in the unit, else opens its request and stores the decision. */
function decisionWork(
  findingId: FindingId,
  input: DecisionInput,
  onChange: (changeId: ChangeId) => void,
): Work<FindingDecision, DecisionCode> {
  return async (repo, open) => {
    const finding = await repo.getFinding(findingId);
    if (finding !== undefined) onChange(finding.changeId);
    const round = finding === undefined ? undefined : await repo.getRound(finding.roundId);
    if (finding === undefined || round === undefined) {
      return err(domainError("finding-not-found", `finding ${findingId} is not found`));
    }
    const refusal = decisionRefusal(finding);
    if (refusal !== undefined) {
      return err(domainError(refusal, `finding ${findingId}: ${refusal}`));
    }
    const n = finding.decisions.length + 1;
    const opened = await openRequest(open, { finding, round }, input, n);
    if (!opened.ok) return opened;
    const { reason, changeName, shapingTitle } = input;
    const decision: FindingDecision = {
      n,
      requestId: opened.value,
      reason,
      changeName,
      shapingTitle,
      state: "pending",
    };
    await repo.updateFinding({ ...finding, decisions: [...finding.decisions, decision] });
    const touched = [{ changeId: round.changeId, projectId: round.projectId }];
    return ok({ value: decision, touched });
  };
}

/**
 * Opens one `scope-decision` request about an open finding and stores it as the finding's
 * pending decision, in one transaction; the finding stays open.
 */
export function requestFindingDecision(
  deps: ReviewsServiceDeps,
  findingId: FindingId,
  input: unknown,
): Async<FindingDecision, DecisionCode> {
  return traced(
    deps.tracer,
    "reviews.requestFindingDecision",
    { "finding.id": findingId },
    async (span) => {
      const parsed = parseDecision(input);
      if (!parsed.ok) return parsed;
      const work = decisionWork(findingId, parsed.value, (changeId) =>
        span.setAttribute("change.id", changeId),
      );
      return runWrite(deps, `finding ${findingId}`, async () => ok(work));
    },
  );
}
