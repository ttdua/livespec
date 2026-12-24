import { idOf } from "@livespec/contracts";
import type { LoopUnit } from "../../src/domain/facts.ts";
import { loopReceipt, loopUnit } from "../testing/builders.ts";

/** Units `u-10`, `u-11`, … of one change, one per patch. */
export const unitsOf = (...patches: readonly Partial<LoopUnit>[]): LoopUnit[] =>
  patches.map((patch, i) =>
    loopUnit({ id: idOf("unit", `u-${10 + i}`), name: `unit-${i}`, position: i, ...patch }),
  );

/** A unit whose first round finished green and merged. */
export const unitDone = (patch: Partial<LoopUnit> = {}): LoopUnit =>
  loopUnit({
    status: "done",
    roundsUsed: 1,
    receipts: [
      loopReceipt({ seq: 1, kind: "start" }),
      loopReceipt({
        seq: 2,
        round: 1,
        outcome: "green",
        run: { outcome: "green", outputTail: "ok" },
        merge: { sha: "merge-2" },
      }),
    ],
    ...patch,
  });
