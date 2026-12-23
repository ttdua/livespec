import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, UNIT, loopFinding, loopRound, loopUnit } from "../testing/builders.ts";
import { API, REPORT, apiUnit, implementers, must, setupLoop } from "./test-support.ts";

describe("Failed steps", () => {
  test("Transient failure", async () => {
    const h = await setupLoop();
    h.sessions.faults.fail("open");
    must(await h.dispatch());
    expect(implementers(h)).toHaveLength(0);
    expect(h.timers.delays).toEqual([1000]);
    h.timers.runPending();
    await h.idle();
    expect(implementers(h)).toHaveLength(1);
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });

  test("Lasting failure", async () => {
    const h = await setupLoop([loopUnit(), apiUnit()]);
    must(await h.dispatch(API));
    h.sessions.faults.fail("open", 4);
    must(await h.dispatch(UNIT));
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(h.timers.delays).toEqual([1000, 5000, 30_000]);
    expect(await h.stateOf(UNIT)).toBe("halted:internal-error@1");
    expect(await h.stateOf(API)).toBe("building@1");
    expect(await h.mainInputs()).toMatchObject([{ class: "signal" }]);
    await h.dispose();
  });
});

describe("Attempts read", () => {
  test("Attempts of a stuck unit", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let round = 1; round <= 5; round++) await h.redRound();
    const attempts = await h.service.attempts(CHANGE);
    const [first, second] = implementers(h).map((r) => r.id);
    expect(attempts.map((a) => [a.round, a.sessionId, a.report?.notes])).toEqual([
      [1, first, "done"],
      [2, first, "done"],
      [3, first, "done"],
      [4, second, "done"],
      [5, second, "done"],
    ]);
    expect(attempts[0]).toMatchObject({ unitId: UNIT, budgetFrom: 0 });
    expect(await h.service.attempts(idOf("change", "unknown"))).toEqual([]);
    await h.dispose();
  });
});

describe("Fix loop tracing", () => {
  test("Halt is traced", async () => {
    const h = await setupLoop();
    h.units.scriptStart(UNIT, { error: "green-at-start" });
    must(await h.dispatch());
    const halted = h.tracer.spans.filter((s) => s.attributes["error.code"] === "green-at-start");
    expect(halted.map((s) => s.attributes["unit.id"])).toEqual([UNIT]);
    expect(halted[0]?.name).toBe("fix_loop.start_round");
    await h.dispose();
  });

  test("every command and step has a span with the change and unit ids", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    await h.service.sendNote(UNIT, "late");
    for (const span of h.tracer.spans) {
      expect(span.name).toStartWith("fix_loop.");
      expect(span.attributes["change.id"]).toBe(CHANGE);
      expect(span.attributes["unit.id"]).toBe(UNIT);
    }
    expect(h.tracer.spans.at(-1)).toMatchObject({
      name: "fix_loop.send_note",
      attributes: { "error.code": "round-not-open" },
    });
    await h.dispose();
  });

  test("no log line or span attribute holds agent, Verify or finding text", async () => {
    const h = await setupLoop();
    const secret = "SECRET";
    h.reviews.add(
      CHANGE,
      loopRound({ findings: [loopFinding({ unitId: UNIT, title: `${secret}-finding` })] }),
    );
    must(await h.dispatch());
    must(await h.service.askParent(await h.taskOf(), `${secret}-question`));
    must(await h.service.sendNote(UNIT, `${secret}-note`));
    h.units.scriptFinish(UNIT, {
      receipt: { outcome: "red", run: { outcome: "red", outputTail: `${secret}-output` } },
    });
    must(await h.report(UNIT, { ...REPORT, notes: `${secret}-report` }));
    await h.endTurn();
    await h.endTurn();
    h.units.scriptFinish(UNIT, { error: "missing-trailer", details: { found: secret } });
    await h.finishRound();
    h.sessions.faults.fail("isQuiet");
    await h.finishRound();
    h.timers.runPending();
    await h.idle();
    await h.mainInputs();
    const written = JSON.stringify([h.logger.logs, h.tracer.spans]);
    expect(await h.stateOf()).toBe("green@2");
    expect(h.logger.logs.length).toBeGreaterThan(0);
    expect(written).not.toContain(secret);
    await h.dispose();
  });
});
