import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { LoopRound } from "../../src/domain/facts.ts";
import { unitFindings } from "../../src/server/unit-findings.ts";
import { CHANGE, UNIT, loopFinding, loopRound } from "../testing/builders.ts";
import { API, setupLoop } from "./test-support.ts";

async function findingsOf(round: Partial<LoopRound>) {
  const h = await setupLoop();
  h.reviews.add(CHANGE, loopRound(round));
  const found = await unitFindings(h.deps, { changeId: CHANGE, unitId: UNIT });
  await h.dispose();
  return found;
}

describe("unit findings", () => {
  test("an open finding routed to the unit is to fix", async () => {
    const finding = loopFinding({ unitId: UNIT });
    expect(await findingsOf({ findings: [finding] })).toEqual({
      toFix: [finding],
      keepsOpen: true,
    });
  });

  test("an open finding of the unit's own review keeps it open", async () => {
    const round = { subject: { kind: "unit", unitId: UNIT }, findings: [loopFinding()] } as const;
    expect(await findingsOf(round)).toEqual({ toFix: [], keepsOpen: true });
  });

  test("open findings of another unit's own review do not count", async () => {
    const round = { subject: { kind: "unit", unitId: API }, findings: [loopFinding()] } as const;
    expect(await findingsOf(round)).toEqual({ toFix: [], keepsOpen: false });
  });

  test("closed findings and those of other units do not count", async () => {
    const closed = loopFinding({ unitId: UNIT, open: false });
    const other = loopFinding({ id: idOf("finding", "f-2"), unitId: API });
    expect(await findingsOf({ findings: [closed, other] })).toEqual({
      toFix: [],
      keepsOpen: false,
    });
  });
});
