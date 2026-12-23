import type { Receipt, Unit } from "../../src/domain/unit.ts";
import { receiptOf, verifyRun } from "./builders.ts";

/** A green finish receipt merged at commit `mrg`. */
export const merged = (unit: Unit, seq: number, patch: Partial<Receipt> = {}): Receipt =>
  receiptOf(unit, {
    seq,
    kind: "finish",
    outcome: "green",
    round: seq,
    run: verifyRun("green"),
    merge: { sha: "mrg" },
    changeRun: verifyRun("green"),
    ...patch,
  });
