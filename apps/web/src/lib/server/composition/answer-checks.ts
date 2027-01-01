import { sqliteChangeRepositories } from "@livespec/changes";
import {
  domainError,
  type ChangeId,
  type Clock,
  type ProjectId,
  type Tracer,
} from "@livespec/contracts";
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
import { withDraftReferences } from "./change-agent/draft-references.ts";
import { defineGateConditionsOf } from "./define-gate-content.ts";
import { evidenceVersionsOf } from "./requests-adapters.ts";
import type { AppUnit } from "./shapings-adapters.ts";
import type { Store } from "./tokens.ts";

type AnswerUnitsDeps = Readonly<{
  store: Store;
  clock: Clock;
  tracer: Tracer;
  /** Replaces the findings check; must not read the store. */
  reviewFindings?: ReviewFindings;
  /** Replaces the conditions check; must not read the store. */
  gateConditions?: DefineGateConditions;
}>;

const isWithoutEdits = (edits: unknown): boolean =>
  edits === undefined || (Array.isArray(edits) && edits.length === 0);

/** Accepts every plan as it is and refuses edits, which it cannot apply. */
const unchangedPlan: PlanApprovals = {
  prepare: async ({ edits }) =>
    isWithoutEdits(edits)
      ? { changes: [], apply: async () => {} }
      : { refusal: domainError("invalid-edits", "edits of a plan cannot be applied yet") },
};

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
  });
  return {
    evidence: evidenceVersionsOf(changes, search),
    findings: deps.reviewFindings ?? {
      ofPhase: (q) => findingsReportInUnit({ repos: sqliteReviewRepositories }, unit, q),
    },
    conditions: deps.gateConditions ?? defineGateConditionsOf({ documents: changes, docs }),
    plans: unchangedPlan,
  };
}

/** `AnswerUnits` over one transaction of the app database. */
export function answerUnitsOf(deps: AnswerUnitsDeps): AnswerUnits {
  return {
    transact: (work) =>
      transact(deps.store, deps.clock, (unit: AppUnit) => work(unit, checksIn(deps, unit))),
  };
}
