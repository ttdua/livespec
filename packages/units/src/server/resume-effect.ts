import type { DomainEvent } from "@livespec/contracts";
import { transact, type UnitOfWork } from "@livespec/store";
import type { UnitsServiceDeps } from "./deps.ts";

export const RESUME_ANSWERS_EFFECT = "units.resume";

const RESUME_ANSWERS_KEY = "units-resume";

/** Leaves one outstanding effect that runs the recovery again, in the caller's unit. */
export async function rearmResume<Db>(uow: UnitOfWork<Db, DomainEvent>): Promise<void> {
  await uow.rearmEffect({
    kind: RESUME_ANSWERS_EFFECT,
    idempotencyKey: RESUME_ANSWERS_KEY,
    payload: {},
  });
}

/** `rearmResume` in a unit of its own. */
export async function storeResume(deps: UnitsServiceDeps): Promise<void> {
  await transact(deps.db, deps.clock, rearmResume);
}
