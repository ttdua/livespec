import type { Attempt } from "../domain/attempt.ts";
import type { Build } from "../domain/build.ts";
import type { LoopReceipt, LoopUnit } from "../domain/facts.ts";
import type { LoopRuntime } from "./deps.ts";
import type { RoundSession } from "./round-session.ts";

/** The attempt stored with the move to a round's session. */
export const roundAttempt = (
  rt: LoopRuntime,
  build: Build,
  round: number,
  session: RoundSession,
): Attempt => ({
  unitId: build.unitId,
  changeId: build.changeId,
  budgetFrom: build.budgetFrom,
  round,
  openedAt: rt.clock.now(),
  ...session,
});

/** `seq` of the unit's latest start receipt; a finish receipt above it records the finish. */
export const startSeqOf = (unit: LoopUnit): number =>
  unit.receipts.findLast((r) => r.kind === "start")?.seq ?? 0;

/** The finish receipt recorded after the start receipt `startSeq`. */
export const finishReceipt = (
  unit: LoopUnit | undefined,
  startSeq: number,
): LoopReceipt | undefined => unit?.receipts.find((r) => r.kind === "finish" && r.seq > startSeq);
