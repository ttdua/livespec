import { sqliteChangeRepositories } from "@livespec/changes";
import type { ChangeId, ProjectId, Tracer } from "@livespec/contracts";
import { docIssuesInUnit, draftInUnit } from "@livespec/durable-docs";
import { createReferenceSearch } from "@livespec/references/server";
import type {
  AnswerChecks,
  AnswerUnits,
  DefineGateConditions,
  PlanApprovals,
  ReviewFindings,
} from "@livespec/requests";
import { findingsReportInUnit, sqliteReviewRepositories } from "@livespec/reviews";
import { transact } from "@livespec/store";
import { sqliteUnitRepositories } from "@livespec/units";
import { withDraftReferences } from "./change-agent/draft-references.ts";
import { defineGateConditionsOf } from "./define-gate-content.ts";
import { planApprovalsIn, type PlanApprovalsDeps } from "./plan-approvals.ts";
import { evidenceVersionsOf } from "./requests-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

type AnswerUnitsDeps = PlanApprovalsDeps &
  Readonly<{
    store: Store;
    tracer: Tracer;
    /** Replaces the findings check; must not read the store. */
    reviewFindings?: ReviewFindings;
    /** Replaces the conditions check; must not read the store. */
    gateConditions?: DefineGateConditions;
    /** Wraps the plan check bound to the transaction; must not read the store. */
    decoratePlanApprovals?: (real: PlanApprovals) => PlanApprovals;
  }>;

/** The answer checks reading only through `unit`, resolving references as the search does. */
function checksIn(deps: AnswerUnitsDeps, unit: AppUnit): AnswerChecks {
  const db: Store = unit.trx;
  const changes = sqliteChangeRepositories(db);
  const docs = {
    draft: (p: ProjectId, c: ChangeId) => draftInUnit(unit, p, c),
    validate: (p: ProjectId, c: ChangeId) => docIssuesInUnit(unit, p, c),
  };
  const search = withDraftReferences(createReferenceSearch({ db, tracer: deps.tracer }), {
    changes,
    docs,
    plans: sqliteUnitRepositories(db),
  });
  const plans = planApprovalsIn(deps, unit);
  return {
    evidence: evidenceVersionsOf(changes, search),
    findings: deps.reviewFindings ?? {
      ofPhase: (q) => findingsReportInUnit({ repos: sqliteReviewRepositories }, unit, q),
    },
    conditions: deps.gateConditions ?? defineGateConditionsOf({ documents: changes, docs }),
    plans: deps.decoratePlanApprovals?.(plans) ?? plans,
  };
}

/** `AnswerUnits` over one transaction of the app database. */
export function answerUnitsOf(deps: AnswerUnitsDeps): AnswerUnits {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (unit: AppUnit) => work(unit, checksIn(deps, unit))),
  };
}
