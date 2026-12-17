import type { ChangeId, FindingId, ProjectId, RequestId, ReviewId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Finding } from "../domain/finding.ts";
import type { Round, RoundBudget, SubjectKey } from "../domain/round.ts";
import type { ReviewsTables } from "../store/schema.ts";

/** Plain API bound to an executor; the service wraps calls in one `transact` unit. */
export type ReviewRepository = {
  getRound(id: ReviewId): Promise<Round | undefined>;
  /** Ordered by opening. */
  roundsOfChange(changeId: ChangeId): Promise<readonly Round[]>;
  /** Same subject (change, phase, unit, persona) across iterations, ordered by number. */
  roundsOfSubject(key: SubjectKey): Promise<readonly Round[]>;
  getFinding(id: FindingId): Promise<Finding | undefined>;
  /** Ordered by submit. */
  findingsOfChange(changeId: ChangeId): Promise<readonly Finding[]>;
  findingsOfRounds(ids: readonly ReviewId[]): Promise<readonly Finding[]>;
  /** Findings of the project closed as `moved-to-change`, `new-change` or `needs-shaping`. */
  handedOff(projectId: ProjectId): Promise<readonly Finding[]>;
  /** Findings closed as `moved-to-change` or `new-change` targeting this change. */
  incoming(changeId: ChangeId): Promise<readonly Finding[]>;
  withPendingDecision(): Promise<readonly Finding[]>;
  findingByDecisionRequest(requestId: RequestId): Promise<Finding | undefined>;
  budget(subjectKey: string): Promise<RoundBudget | undefined>;
  saveBudget(subjectKey: string, budget: RoundBudget): Promise<void>;
  insertRound(round: Round): Promise<void>;
  updateRound(round: Round): Promise<void>;
  /** Every finding's round must be stored already. */
  insertFindings(findings: readonly Finding[]): Promise<void>;
  updateFinding(finding: Finding): Promise<void>;
  /** Increments from 1 and returns the new version. */
  bumpVersion(changeId: ChangeId): Promise<number>;
  /** 0 when the change has no write yet. */
  version(changeId: ChangeId): Promise<number>;
};

export type ReviewRepositoryFactory = (db: Kysely<ReviewsTables>) => ReviewRepository;
