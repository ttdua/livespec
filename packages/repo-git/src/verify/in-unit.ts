import type { ChangeId, DomainEvent } from "@livespec/contracts";
import type { UnitOfWork } from "@livespec/store";
import { createRunRepository } from "./run-repository.ts";
import type { VerifyDb, VerifyRun } from "./types.ts";

/** The change's runs as the unit sees them, as `VerifyRunner.list` answers them. */
export function verifyRunsInUnit(
  unit: UnitOfWork<VerifyDb, DomainEvent>,
  c: ChangeId,
): Promise<readonly VerifyRun[]> {
  return createRunRepository(unit.trx).listByChange(c);
}
