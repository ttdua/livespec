import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { createUserAnswers } from "../../src/user/answers.ts";
import {
  C1,
  C2,
  P1,
  answerStored,
  gate,
  must,
  question,
  raiseStuckStored,
  setupRequests,
  withdrawStored,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupRequests();
});
afterEach(() => h.dispose());

describe("gateApproved", () => {
  test("counts only the approved iteration", async () => {
    const g = must(await h.service.open(gate("define-gate")));
    await answerStored(h, g.id, "approve");
    expect(await h.service.gateApproved(C1, "define", 1)).toBe(true);
    expect(await h.service.gateApproved(C1, "define", 2)).toBe(false);
    expect(await h.service.gateApproved(C2, "define", 1)).toBe(false);
  });

  test("scans every gate of the iteration", async () => {
    const g = must(await h.service.open(gate("ship-gate")));
    await answerStored(h, g.id, "approve");
    h.clock.advance(1000);
    must(await h.service.open(gate("ship-gate")));
    expect(await h.service.gateApproved(C1, "ship", 1)).toBe(true);
  });

  test("an open gate is not approved", async () => {
    must(await h.service.open(gate("define-gate")));
    expect(await h.service.gateApproved(C1, "define", 1)).toBe(false);
  });
});

describe("gateState", () => {
  const read = () => h.service.gateState(C1, "define", 1);

  test("State through a gate's life", async () => {
    const user = createUserAnswers(h.deps);
    const versionOf = async (id: RequestId) => must(await h.service.get(id)).contentVersion;
    expect(await read()).toEqual({ state: "none" });
    const { id, content } = must(await h.service.open(gate("define-gate")));
    expect(await read()).toEqual({ state: "waiting", requestId: id });
    must(await user.requestChanges(id, { notes: "more", contentVersion: await versionOf(id) }));
    expect(await read()).toEqual({ state: "awaiting-revision", requestId: id });
    must(await h.service.revise(id, content, { application: true }));
    expect(await read()).toEqual({ state: "waiting", requestId: id });
    must(await user.answer(id, { optionId: "approve", contentVersion: await versionOf(id) }));
    expect(await read()).toEqual({ state: "approved", requestId: id });
  });

  test("Withdrawn gate", async () => {
    const g = must(await h.service.open(gate("define-gate")));
    await withdrawStored(h, g.id);
    expect(await read()).toEqual({ state: "none" });
  });
});

describe("gateRequested", () => {
  test("an open plan gate counts", async () => {
    must(await h.service.open(gate("plan-gate")));
    expect(await h.service.gateRequested(C1, "plan", 1)).toBe(true);
    expect(await h.service.gateRequested(C1, "plan", 2)).toBe(false);
  });

  test("a withdrawn plan gate still counts", async () => {
    const g = must(await h.service.open(gate("plan-gate")));
    await withdrawStored(h, g.id);
    expect(await h.service.gateRequested(C1, "plan", 1)).toBe(true);
  });

  test("another gate kind does not count", async () => {
    must(await h.service.open(gate("define-gate")));
    expect(await h.service.gateRequested(C1, "define", 1)).toBe(false);
  });
});

describe("stuckAnswer", () => {
  const raise = (iterations: number) =>
    raiseStuckStored(h, {
      projectId: P1,
      changeId: C1,
      changeVersion: 1,
      origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
      iterations,
      reason: "Tests keep failing",
    });

  test("its answer reads allowing, not-allowing or pending", async () => {
    const open = await raise(4);
    expect(await h.service.stuckAnswer(C1, open)).toBe("pending");
    await answerStored(h, open, "continue");
    expect(await h.service.stuckAnswer(C1, open)).toBe("allowing");
    expect(await h.service.stuckAnswer(C2, open)).toBe("not-allowing");

    const stopped = await raise(5);
    await answerStored(h, stopped, "stop");
    expect(await h.service.stuckAnswer(C1, stopped)).toBe("not-allowing");

    const withdrawn = await raise(6);
    await withdrawStored(h, withdrawn);
    expect(await h.service.stuckAnswer(C1, withdrawn)).toBe("not-allowing");

    expect(await h.service.stuckAnswer(C1, idOf("request", "nope"))).toBe("not-allowing");
  });
});

describe("iterationStuck", () => {
  const raise = (iterations: number, reason = "Tests keep failing") =>
    raiseStuckStored(h, {
      projectId: P1,
      changeId: C1,
      changeVersion: 1,
      origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
      iterations,
      reason,
    });
  const newest = () => h.service.iterationStuck(C1, 4);

  test("Stuck raised once", async () => {
    expect(await newest()).toBeUndefined();
    const first = await raise(4);
    const second = await raise(4);
    expect(second).toBe(first);
    expect(await newest()).toEqual({ id: first, answer: "pending" });
    await answerStored(h, first, "continue");
    expect(await newest()).toEqual({ id: first, answer: "allowing" });
    expect(await raise(4)).toBe(first);
  });

  test("Stuck raised again after stop", async () => {
    const first = await raise(4);
    await answerStored(h, first, "stop");
    expect(await newest()).toEqual({ id: first, answer: "not-allowing" });
    const second = await raise(4, "Still failing");
    expect(second).not.toBe(first);
    expect((await h.repo().get(second))?.content.whyNow).toBe("Still failing");
    expect(await newest()).toEqual({ id: second, answer: "pending" });
  });

  test("Stuck request of a unit", async () => {
    const unitStuck = must(
      await h.service.open(
        question({
          kind: "stuck",
          key: "stuck:unit:u1",
          subject: { kind: "change", changeId: C1 },
        }),
      ),
    );
    await answerStored(h, unitStuck.id, "a");
    expect(await newest()).toBeUndefined();
  });

  test("the request of another count or change is not reported", async () => {
    await raise(5);
    expect(await newest()).toBeUndefined();
    await raise(4);
    expect(await h.service.iterationStuck(C2, 4)).toBeUndefined();
  });
});

test("openBlockingByChange lists open blocking requests not awaiting a revision", async () => {
  const hard = must(await h.service.open(question({}, { ask: "hard" })));
  must(
    await h.service.open(
      question(
        { subject: { kind: "change", changeId: C2 } },
        { ifNotAnswered: { blocking: false, onLater: "fine" } },
      ),
    ),
  );
  const awaiting = must(await h.service.open(question({}, { ask: "awaiting" })));
  const repo = h.repo();
  await repo.save(
    { ...awaiting, state: { stage: "open", awaitingRevision: true }, version: 2 },
    awaiting.version,
  );
  const map = await h.service.openBlockingByChange(P1);
  expect([...map.entries()]).toEqual([[C1, [{ requestId: hard.id, ask: "hard" }]]]);
});
