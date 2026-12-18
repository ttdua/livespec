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
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import type { FindingDecisions } from "./ports.ts";
import { runWrite } from "./run-command.ts";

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

async function located(deps: ReviewsServiceDeps, id: FindingId): Promise<Result<Located, Refused>> {
  const repo = readRepo(deps);
  const finding = await repo.getFinding(id);
  const round = finding === undefined ? undefined : await repo.getRound(finding.roundId);
  if (finding === undefined || round === undefined) {
    return err(domainError("finding-not-found", `finding ${id} is not found`));
  }
  const refusal = decisionRefusal(finding);
  if (refusal !== undefined) return err(domainError(refusal, `finding ${id}: ${refusal}`));
  return ok({ finding, round });
}

/** Opens the request through the port; idempotent per finding and decision number. */
async function openRequest(
  decisions: FindingDecisions,
  { finding, round }: Located,
  input: DecisionInput,
  n: number,
): Promise<Result<RequestId, Refused>> {
  const opened = await decisions.open({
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

const touchOf = (round: Round) => ({ changeId: round.changeId, projectId: round.projectId });

/** Stores the pending decision unless the finding changed since it was read. */
async function storeDecision(deps: ReviewsServiceDeps, at: Located, decision: FindingDecision) {
  return runWrite<FindingDecision, DecisionCode>(deps, `finding ${at.finding.id}`, async () =>
    ok(async (repo) => {
      const current = await repo.getFinding(at.finding.id);
      const refusal = current === undefined ? "finding-not-found" : decisionRefusal(current);
      if (current === undefined || refusal !== undefined) {
        return err(domainError(refusal ?? "finding-not-found", `finding ${at.finding.id}`));
      }
      if (current.decisions.length + 1 !== decision.n) return "stale";
      await repo.updateFinding({ ...current, decisions: [...current.decisions, decision] });
      return ok({ value: decision, touched: [touchOf(at.round)] });
    }),
  );
}

async function request(
  deps: ReviewsServiceDeps,
  findingId: FindingId,
  input: unknown,
  onChange: (changeId: ChangeId) => void,
): Promise<Result<FindingDecision, Refused>> {
  const parsed = parseDecision(input);
  if (!parsed.ok) return parsed;
  const at = await located(deps, findingId);
  if (!at.ok) return at;
  onChange(at.value.finding.changeId);
  const n = at.value.finding.decisions.length + 1;
  const opened = await openRequest(deps.decisions, at.value, parsed.value, n);
  if (!opened.ok) return opened;
  const { reason, changeName, shapingTitle } = parsed.value;
  const decision: FindingDecision = {
    n,
    requestId: opened.value,
    reason,
    changeName,
    shapingTitle,
    state: "pending",
  };
  return storeDecision(deps, at.value, decision);
}

/**
 * Opens one `scope-decision` request about an open finding through `FindingDecisions` and
 * stores it as the finding's pending decision; the finding stays open.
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
    (span) =>
      request(deps, findingId, input, (changeId) => span.setAttribute("change.id", changeId)),
  );
}
