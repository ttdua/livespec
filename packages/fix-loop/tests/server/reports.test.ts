import { describe, expect, test } from "bun:test";
import { CHANGE, UNIT, loopChange, loopFinding, loopRound } from "../testing/builders.ts";
import { REPORT, codeOf, implementers, must, setupLoop } from "./test-support.ts";

describe("Unit report", () => {
  test("Report leads to the finish", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    expect(must(await h.report())).toEqual({ round: 1 });
    expect(h.units.finished).toEqual([]);
    const session = await h.sessionOf();
    await h.endTurn();
    expect(h.units.finished).toEqual([{ unitId: UNIT, sessionId: session }]);
    expect((await h.units.ofChange(CHANGE))[0]!.receipts.at(-1)?.sessionId).toBe(session);
    await h.dispose();
  });

  test("Note waiting at the turn end", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.report());
    must(await h.service.sendNote(UNIT, "also check the label"));
    await h.idle();
    await h.endTurn();
    expect(h.units.finished).toEqual([]);
    await h.endTurn();
    expect(h.units.finished).toHaveLength(1);
    await h.dispose();
  });

  test("Dirty worktree is refused at once", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.dirty.add("form");
    expect(codeOf(await h.report())).toBe("dirty-worktree");
    await h.endTurn();
    expect(h.units.finished).toEqual([]);
    expect((await h.service.attempts(CHANGE))[0]?.report).toBeUndefined();
    await h.dispose();
  });

  test("Late report", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const first = await h.taskOf();
    h.sessions.die(await h.sessionOf());
    await h.idle();
    expect(codeOf(await h.service.submitReport(first, REPORT))).toBe("round-not-open");
    expect(codeOf(await h.service.submitReport("unit:u-1:nobody", REPORT))).toBe("build-not-found");
    await h.dispose();
  });

  test("an invalid report names its paths and stores nothing", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const result = await h.report(UNIT, { notes: "", discoveries: [], testsRun: [1] });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid-report", details: { paths: ["notes", "testsRun.0"] } },
    });
    expect((await h.service.attempts(CHANGE))[0]?.report).toBeUndefined();
    await h.dispose();
  });

  test("a second report replaces the first", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.report(UNIT, { ...REPORT, notes: "first" }));
    must(await h.report(UNIT, { ...REPORT, notes: "second" }));
    expect((await h.service.attempts(CHANGE)).map((a) => a.report?.notes)).toEqual(["second"]);
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });
});

describe("Turn without a report", () => {
  test("Reminder, then halt", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.endTurn();
    const session = await h.sessionOf();
    const reminders = () => h.sessions.inputsOf(session).filter((i) => i.key.includes("remind"));
    expect(reminders()).toHaveLength(1);
    await h.endTurn();
    expect(reminders()).toHaveLength(1);
    expect(await h.stateOf()).toBe("halted:no-report@1");
    expect((await h.mainInputs())[0]?.text).toContain("no-report");
    await h.dispose();
  });

  test("Question without a main session", async () => {
    const h = await setupLoop();
    const { mainSession: _, ...alone } = loopChange();
    h.changes.set(alone);
    must(await h.dispatch());
    must(await h.service.askParent(await h.taskOf(), "which field?"));
    await h.endTurn();
    const session = await h.sessionOf();
    const reminders = () => h.sessions.inputsOf(session).filter((i) => i.key.includes("remind"));
    expect(reminders()).toHaveLength(1);
    expect(await h.stateOf()).toBe("building@1");
    await h.endTurn();
    expect(reminders()).toHaveLength(1);
    expect(await h.stateOf()).toBe("halted:no-report@1");
    await h.dispose();
  });

  test("a restarted budget with an open finding says that Verify may already pass", async () => {
    const h = await setupLoop();
    h.reviews.add(CHANGE, loopRound({ findings: [loopFinding({ unitId: UNIT })] }));
    h.units.patch(UNIT, { budgetFrom: 3 });
    must(await h.dispatch());
    expect((await h.taskInputs(await h.sessionOf()))[0]?.text).toContain("Verify may already pass");
    await h.dispose();
  });

  test("Dispatched again after silence", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    await h.endTurn();
    await h.endTurn();
    await h.endTurn();
    expect(await h.stateOf()).toBe("halted:no-report@2");
    const session = await h.sessionOf();
    const before = (await h.taskInputs(session)).length;
    must(await h.dispatch());
    expect(await h.sessionOf()).toBe(session);
    expect(await h.taskInputs(session)).toHaveLength(before + 1);
    await h.endTurn();
    expect(h.sessions.inputsOf(session).filter((i) => i.key.includes("remind"))).toHaveLength(2);
    expect(await h.stateOf()).toBe("building@2");
    await h.dispose();
  });
});

describe("a turn that ends while a step is deciding", () => {
  test.each(["report", "question"])("no reminder follows a %s stored meanwhile", async (kind) => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    const task = await h.taskOf();
    const release = h.sessions.holdChain();
    h.sessions.endTurnSignal(session);
    await h.turns();
    if (kind === "report") must(await h.service.submitReport(task, REPORT));
    else must(await h.service.askParent(task, "which field?"));
    h.sessions.endTurn(session);
    release();
    await h.idle();
    expect(h.sessions.inputsOf(session).filter((i) => i.key.includes("remind"))).toEqual([]);
    expect(await h.stateOf()).toBe(kind === "report" ? "green@1" : "building@1");
    await h.dispose();
  });
});
