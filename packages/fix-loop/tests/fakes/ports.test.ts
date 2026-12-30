import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, PROJECT, SESSION, UNIT, loopUnit } from "../testing/builders.ts";
import { FakeLoopReviews, FakeLoopSessions, FakeLoopUnits } from "./index.ts";

const TASK = "unit:u-1:s-1";
const openRequest = {
  id: SESSION,
  taskId: TASK,
  projectId: PROJECT,
  changeId: CHANGE,
  role: "implementer" as const,
  cwd: "/work/form",
  work: { kind: "scout" as const },
  brief: { kind: "implementer" as const },
  phaseKind: "build" as const,
};
const input = (key: string, kind: "instruction" | "notice" = "instruction") => ({
  projectId: PROJECT,
  class: kind,
  text: key,
  key,
});
const signal = new AbortController().signal;

describe("FakeLoopSessions", () => {
  test("open is idempotent by id and takes the pin", async () => {
    const sessions = new FakeLoopSessions();
    const model = { agentId: idOf("agent", "pi"), modelId: "m9" };
    await sessions.open({ ...openRequest, pin: { model, effort: "low" } });
    await sessions.open(openRequest);
    expect(sessions.opened).toHaveLength(1);
    expect(await sessions.ofTask(CHANGE, TASK)).toMatchObject([
      { id: SESSION, state: "idle", model, effort: "low" },
    ]);
    expect(await sessions.taskOf(SESSION)).toBe(TASK);
  });

  test("inputs are idempotent, wake an idle session and wait for a running one", async () => {
    const sessions = new FakeLoopSessions();
    const ended: string[] = [];
    sessions.onTurnEnded((s) => ended.push(s));
    await sessions.open(openRequest);
    await sessions.enqueue(SESSION, input("a"));
    await sessions.enqueue(SESSION, input("a"));
    await sessions.enqueue(SESSION, input("b"));
    expect(sessions.inputsOf(SESSION).map((i) => i.key)).toEqual(["a", "b"]);
    expect(await sessions.isQuiet(SESSION)).toBe(false);
    sessions.endTurn(SESSION);
    expect(sessions.stateOf(SESSION)).toBe("running");
    sessions.endTurn(SESSION);
    expect(await sessions.isQuiet(SESSION)).toBe(true);
    await sessions.enqueue(SESSION, input("c", "notice"));
    expect(sessions.stateOf(SESSION)).toBe("idle");
    expect(ended).toEqual([SESSION, SESSION]);
  });

  test("an input key is taken once across all sessions", async () => {
    const sessions = new FakeLoopSessions();
    const other = idOf("session", "s-2");
    await sessions.open(openRequest);
    await sessions.open({ ...openRequest, id: other });
    await sessions.enqueue(SESSION, input("a"));
    expect((await sessions.enqueue(other, input("a"))).ok).toBe(true);
    expect(sessions.inputsOf(other)).toEqual([]);
    expect(await sessions.isQuiet(other)).toBe(true);
  });

  test("a transfer moves the Inputs no ended turn has read and wakes the successor", async () => {
    const sessions = new FakeLoopSessions();
    const next = idOf("session", "s-2");
    await sessions.open(openRequest);
    await sessions.enqueue(SESSION, input("read"));
    await sessions.enqueue(SESSION, input("waiting"));
    sessions.endTurn(SESSION);
    await sessions.enqueue(SESSION, input("queued"));
    await sessions.open({ ...openRequest, id: next });
    sessions.transfer(SESSION, next);
    expect(sessions.inputsOf(SESSION).map((i) => i.key)).toEqual(["read"]);
    expect(sessions.inputsOf(next).map((i) => i.key)).toEqual(["waiting", "queued"]);
    expect(sessions.stateOf(next)).toBe("running");
    sessions.endTurn(next);
    expect(await sessions.isQuiet(next)).toBe(false);
    sessions.endTurn(next);
    expect(await sessions.isQuiet(next)).toBe(true);
  });

  test("a session that follows another takes its unread notes, not its task", async () => {
    const sessions = new FakeLoopSessions();
    const next = idOf("session", "s-2");
    await sessions.open(openRequest);
    await sessions.enqueue(SESSION, input(`fix-loop:task:${TASK}:1:1`));
    await sessions.enqueue(SESSION, input("note"));
    await sessions.open({ ...openRequest, id: next, taskId: "unit:u-1:s-2", follows: SESSION });
    expect(sessions.inputsOf(next).map((i) => i.key)).toEqual(["note"]);
  });

  test("the effort of a busy session is refused", async () => {
    const sessions = new FakeLoopSessions();
    await sessions.open(openRequest);
    await sessions.enqueue(SESSION, input("a"));
    expect(await sessions.setFixRoundEffort(SESSION, 5)).toMatchObject({
      error: { code: "session-busy" },
    });
    expect(sessions.efforts).toEqual([]);
  });

  test("rest refuses a running session; die and block notify", async () => {
    const sessions = new FakeLoopSessions();
    const seen: string[] = [];
    sessions.onEnded((_s, reason) => seen.push(reason));
    sessions.onLaunchBlocked((_s, reason) => seen.push(reason));
    await sessions.open(openRequest);
    sessions.set(SESSION, { state: "running" });
    expect(await sessions.rest(SESSION)).toBe("busy");
    sessions.set(SESSION, { state: "idle" });
    expect(await sessions.rest(SESSION)).toBe("done");
    expect((await sessions.reattach(SESSION)).ok).toBe(true);
    await sessions.setFixRoundEffort(SESSION, 5);
    expect(sessions.efforts).toEqual([{ sessionId: SESSION, fixRound: 5 }]);
    sessions.block(SESSION, "no-model");
    sessions.die(SESSION);
    const next = idOf("session", "s-2");
    await sessions.open({ ...openRequest, id: next });
    await sessions.close(next);
    expect(seen).toEqual(["no-model", "exited", "closed"]);
    expect(sessions.closed).toEqual([next]);
  });

  test("a closed or failed session has no turn to end", async () => {
    const sessions = new FakeLoopSessions();
    await sessions.open(openRequest);
    await sessions.close(SESSION);
    expect(() => sessions.endTurn(SESSION)).toThrow("over");
    sessions.set(SESSION, { state: "failed" });
    expect(() => sessions.endTurn(SESSION)).toThrow("over");
  });

  test("a scripted fault throws once", async () => {
    const sessions = new FakeLoopSessions();
    sessions.faults.fail("open");
    await expect(sessions.open(openRequest)).rejects.toThrow("open");
    expect((await sessions.open(openRequest)).ok).toBe(true);
  });
});

describe("FakeLoopUnits", () => {
  test("start and finish append receipts with rounds and derive the status", async () => {
    const units = new FakeLoopUnits();
    units.set(CHANGE, [loopUnit({ budget: 2 })]);
    const unit = async () => (await units.ofChange(CHANGE))[0]!;
    await units.start(UNIT, { signal });
    expect((await unit()).status).toBe("running");
    units.scriptFinish(UNIT, { receipt: { outcome: "red" } });
    let during = 0;
    units.duringFinish = () => {
      during += 1;
    };
    const first = await units.finish(UNIT, { sessionId: SESSION, signal });
    expect(first).toMatchObject({ ok: true, value: { seq: 2, round: 1, sessionId: SESSION } });
    expect(await unit()).toMatchObject({ status: "ready", roundsUsed: 1 });
    units.scriptFinish(UNIT, { error: "no-commits" });
    expect(await units.finish(UNIT, { signal })).toMatchObject({
      ok: false,
      error: { code: "no-commits" },
    });
    units.scriptFinish(UNIT, { receipt: { outcome: "red" } });
    await units.finish(UNIT, { signal });
    expect((await unit()).status).toBe("stuck");
    expect(during).toBe(3);
  });

  test("an aborted finish records nothing", async () => {
    const units = new FakeLoopUnits();
    units.set(CHANGE, [loopUnit()]);
    const controller = new AbortController();
    units.duringFinish = () => controller.abort();
    expect(await units.finish(UNIT, { signal: controller.signal })).toMatchObject({
      ok: false,
      error: { code: "cancelled" },
    });
    expect((await units.ofChange(CHANGE))[0]!.receipts).toEqual([]);
  });
});

describe("FakeLoopReviews", () => {
  test("rounds are numbered per subject and a cancel only ends an open one", async () => {
    const reviews = new FakeLoopReviews();
    const request = {
      changeId: CHANGE,
      subject: { kind: "change" as const },
      reviewerSession: SESSION,
    };
    const first = await reviews.openRound(request);
    if (!first.ok) throw new Error("unexpected");
    await reviews.cancelRound(first.value.id, "x");
    await reviews.cancelRound(first.value.id, "y");
    const second = await reviews.openRound(request);
    expect(second).toMatchObject({ ok: true, value: { number: 2, state: "open" } });
    expect((await reviews.ofChange(CHANGE)).map((r) => r.state)).toEqual(["cancelled", "open"]);
  });
});

describe("scripted refusals", () => {
  test("keep their details", async () => {
    const details = { findingIds: ["f-1"] };
    const reviews = new FakeLoopReviews();
    reviews.faults.refuse("openRound", "previous-round-open-findings", details);
    const request = {
      changeId: CHANGE,
      subject: { kind: "change" as const },
      reviewerSession: SESSION,
    };
    expect(await reviews.openRound(request)).toMatchObject({ ok: false, error: { details } });
    const units = new FakeLoopUnits();
    units.set(CHANGE, [loopUnit()]);
    units.scriptFinish(UNIT, { error: "missing-trailer", details });
    expect(await units.finish(UNIT, { signal })).toMatchObject({ ok: false, error: { details } });
  });
});
