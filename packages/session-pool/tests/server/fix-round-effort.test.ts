import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, type Effort, type SessionId } from "@livespec/contracts";
import { createBed, type Bed } from "../testing/index.ts";
import {
  CHANGE,
  enqueueOk,
  implementerRequest,
  openIdle,
  stateOf,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

const LEVELS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

async function flaggedSession(effort: Effort = "high", levels = LEVELS) {
  bed = await createBed({
    models: [
      {
        id: "model-a",
        tier: "broad",
        breaksCache: true,
        levels: [...levels],
      },
    ],
  });
  const id = await openIdle(bed, implementerRequest({ pin: { effort } }));
  const sent: Effort[] = [];
  const setEffort = bed.port.setEffort.bind(bed.port);
  bed.port.setEffort = async (s, level) => {
    sent.push(level);
    return setEffort(s, level);
  };
  return { id, sent };
}

const effortOf = async (id: SessionId) => (await bed.repo.find(id))?.effort;
const effortDecisions = async () =>
  (await bed.deciderStore.listDecisions(CHANGE)).filter((d) => d.kind === "effort");

describe("fix round effort", () => {
  test("Round five on a flagged model", async () => {
    const { id, sent } = await flaggedSession();
    expect(await bed.pool.setFixRoundEffort(id, 5)).toEqual({ ok: true, value: undefined });
    expect(sent).toEqual(["max"]);
    expect(await effortOf(id)).toBe("max");
    expect((await effortDecisions()).map((d) => d.entry)).toEqual(["rules"]);
  });

  test("round five on a model that stops at xhigh is set to xhigh", async () => {
    const { id, sent } = await flaggedSession("high", ["low", "medium", "high", "xhigh"]);
    expect(await bed.pool.setFixRoundEffort(id, 5)).toEqual({ ok: true, value: undefined });
    expect(sent).toEqual(["xhigh"]);
    expect(await effortOf(id)).toBe("xhigh");
  });

  test("A decision that cannot be recorded uses the highest offered level", async () => {
    const { id, sent } = await flaggedSession();
    bed.deciderStore.insertDecision = async () => {
      throw new Error("store down");
    };
    expect(await bed.pool.setFixRoundEffort(id, 5)).toEqual({ ok: true, value: undefined });
    expect(sent).toEqual(["max"]);
    expect(await effortOf(id)).toBe("max");
  });

  test("The level already in use is not sent", async () => {
    const { id, sent } = await flaggedSession("max");
    expect(await bed.pool.setFixRoundEffort(id, 5)).toEqual({ ok: true, value: undefined });
    expect(sent).toEqual([]);
  });

  test("A refusing agent keeps the effort", async () => {
    const { id } = await flaggedSession();
    bed.port.setEffort = async () => err(domainError("failed", "agent says no"));
    const result = await bed.pool.setFixRoundEffort(id, 5);
    expect(result.ok ? undefined : result.error.code).toBe("unavailable");
    expect(await effortOf(id)).toBe("high");
    expect(bed.logger.logs.map((l) => l.msg)).toContain("effort change failed");
  });

  test("Only an idle session has its effort set", async () => {
    const { id, sent } = await flaggedSession();
    const codeFor = async (s: SessionId) => {
      const result = await bed.pool.setFixRoundEffort(s, 5);
      return result.ok ? undefined : result.error.code;
    };
    expect(await codeFor(idOf("session", "unknown"))).toBe("session-not-found");
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(await codeFor(id)).toBe("session-busy");
    await bed.pool.close(id);
    expect(await codeFor(id)).toBe("unavailable");
    expect(sent).toEqual([]);
  });
});
