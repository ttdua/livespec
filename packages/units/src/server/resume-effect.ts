import { transact } from "@livespec/store";
import type { UnitsServiceDeps } from "./deps.ts";

export const RESUME_ANSWERS_EFFECT = "units.resume";

const RESUME_ANSWERS_KEY = "units-resume";

/** Leaves one outstanding effect that runs the recovery again. */
export async function storeResume(deps: UnitsServiceDeps): Promise<void> {
  await transact(deps.db, deps.clock, (uow) =>
    uow.rearmEffect({
      kind: RESUME_ANSWERS_EFFECT,
      idempotencyKey: RESUME_ANSWERS_KEY,
      payload: {},
    }),
  );
}
