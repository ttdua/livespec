import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  C1,
  C2,
  P1,
  answerStored,
  gate,
  must,
  present,
  question,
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
    const g = must(await h.service.open(gate("define-gate")));
    await answerStored(h, g.id, "approve");
    h.clock.advance(1000);
    must(await h.service.open(gate("define-gate")));
    expect(await h.service.gateApproved(C1, "define", 1)).toBe(true);
  });

  test("an open gate is not approved", async () => {
    must(await h.service.open(gate("define-gate")));
    expect(await h.service.gateApproved(C1, "define", 1)).toBe(false);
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

describe("raiseIterationStuck", () => {
  const raise = (iterations = 4, changeId = C1, changeVersion = 1) =>
    h.service.raiseIterationStuck({
      projectId: P1,
      changeId,
      changeVersion,
      origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
      iterations,
      reason: "Tests keep failing",
    });

  test("raised once per change and count, stored with the application content", async () => {
    const first = await raise();
    const second = await raise();
    expect(second).toBe(first);
    expect(h.eventTypes()).toEqual(["request.opened"]);
    const r = present(await h.repo().get(first), "stuck request");
    expect(r.kind).toBe("stuck");
    expect(r.asker).toBeUndefined();
    expect(r.subject).toEqual({ kind: "change", changeId: C1 });
    expect(r.content).toEqual({
      ask: "Change iterations cap reached (4)",
      whyNow: "Tests keep failing",
      evidence: [{ kind: "change", id: C1, version: 1 }],
      options: [
        {
          id: "continue",
          label: "Continue",
          consequence: "The change returns and its iteration budget restarts",
          recommended: false,
          requiresNotes: false,
        },
        {
          id: "stop",
          label: "Stop",
          consequence: "The change stays where it is",
          recommended: false,
          requiresNotes: false,
        },
      ],
      ifNotAnswered: { blocking: true, onLater: "The change stays stuck" },
      briefing: [],
      allowOwnAnswer: false,
    });
    expect(await raise(5)).not.toBe(first);
  });

  test("cites the current change version as evidence", async () => {
    const id = await raise(4, C1, 5);
    const r = present(await h.repo().get(id), "stuck request");
    expect(r.content.evidence).toEqual([{ kind: "change", id: C1, version: 5 }]);
    const view = must(await h.service.get(id));
    expect(view.evidence.map((e) => e.status)).toEqual(["current"]);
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
