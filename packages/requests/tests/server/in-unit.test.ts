import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { NewRequest } from "../../src/domain/validate-request.ts";
import type { RequestUnit } from "../../src/server/deps.ts";
import {
  gateApprovedInUnit,
  openInUnit,
  raiseIterationStuckInUnit,
  withdrawInUnit,
  withdrawOpenGatesInUnit,
} from "../../src/server/in-unit.ts";
import type { IterationStuck } from "../../src/server/requests-service.ts";
import { validateNewRequest } from "../../src/validate/validate-request.ts";
import {
  C1,
  P1,
  answerStored,
  codeOf,
  gate,
  must,
  openedReview,
  present,
  question,
  raiseStuckStored,
  setupRequests,
  shapingReview,
  withdrawStored,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupRequests();
});
afterEach(() => h.dispose());

const inUnit = <T>(work: (unit: RequestUnit) => Promise<T>) =>
  transact(h.store.db, h.clock, (unit: RequestUnit) => work(unit));

const stuckInput = (): NewRequest =>
  must(validateNewRequest(question({ kind: "stuck", key: "k1" })));

const open = (input: NewRequest) => inUnit((unit) => openInUnit(h.deps, unit, input));

const stored = () => h.repo().listWaiting(P1);

const cap = (over: Partial<IterationStuck> = {}): IterationStuck => ({
  projectId: P1,
  changeId: C1,
  changeVersion: 1,
  origin: { phaseId: "build", phaseKind: "build", iteration: 4 },
  iterations: 4,
  reason: "Tests keep failing",
  ...over,
});

const raise = (q: IterationStuck) => inUnit((unit) => raiseIterationStuckInUnit(h.deps, unit, q));

describe("openInUnit", () => {
  test("Request rolls back with the caller", async () => {
    const run = inUnit(async (unit) => {
      must(await openInUnit(h.deps, unit, stuckInput()));
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(await stored()).toEqual([]);
    expect(h.bus.published).toEqual([]);
  });

  test("Committed request publishes through the caller", async () => {
    const { value, events } = await open(stuckInput());
    const id = must(value).id;
    expect(events.map((e) => e.type)).toEqual(["request.opened"]);
    expect(events[0]?.payload).toMatchObject({ requestId: id });
    const r = present(await h.repo().get(id), "stored request");
    expect(r.round).toBe(1);
    expect(r.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(h.bus.published).toEqual([]);
    await publishAfterCommit(h.bus, events, h.logger);
    expect(h.bus.published).toEqual([...events]);
  });

  test("Same key inside a unit returns the stored request", async () => {
    const first = must(await h.service.open(stuckInput()));
    const { value, events } = await open(stuckInput());
    expect(must(value).id).toBe(first.id);
    expect(events).toEqual([]);
    expect(await stored()).toHaveLength(1);
  });

  test("Incomplete request is refused inside a unit", async () => {
    const input = stuckInput();
    const { value, events } = await open({
      ...input,
      content: { ...input.content, evidence: [] },
    });
    expect(codeOf(value)).toBe("incomplete-request");
    expect(events).toEqual([]);
    expect(await stored()).toEqual([]);
  });

  test("Gate kinds are rejected", async () => {
    const input = must(validateNewRequest(gate("define-gate")));
    const run = inUnit(async (unit) => {
      must(await openInUnit(h.deps, unit, stuckInput()));
      return openInUnit(h.deps, unit, input);
    });
    await expect(run).rejects.toThrow("define-gate cannot be opened inside a caller's unit");
    expect(await stored()).toEqual([]);
  });

  test("Shaping review opens inside a unit", async () => {
    const { value, events } = await open(must(validateNewRequest(shapingReview())));
    const opened = must(value);
    expect(opened.round).toBe(1);
    expect(opened.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(opened.content.options.map((o) => o.id)).toEqual(["approve"]);
    expect(events.map((e) => e.type)).toEqual(["request.opened"]);
    expect(events[0]?.payload).toMatchObject({ shapingId: idOf("shaping", "s-1") });
    expect(await h.repo().get(opened.id)).toEqual(opened);
  });

  test("No resolver call inside a transaction", async () => {
    h.evidence.resolveMany = async () => {
      throw new Error("resolver called");
    };
    h.evidence.load = async () => {
      throw new Error("resolver called");
    };
    const input = must(
      validateNewRequest(
        question(
          { kind: "stuck", key: "k1" },
          { evidence: [{ kind: "change", id: C1, version: 1 }] },
        ),
      ),
    );
    const { value } = await open(input);
    const saved = present(await h.repo().get(must(value).id), "stored request");
    expect(saved.content.evidence).toEqual([{ kind: "change", id: C1, version: 1 }]);
  });

  test("A refusal sets the span's error code", async () => {
    const input = stuckInput();
    await open({ ...input, content: { ...input.content, evidence: [] } });
    const span = present(
      h.tracer.spans.find((s) => s.name === "requests.openInUnit"),
      "openInUnit span",
    );
    expect(span.attributes).toMatchObject({
      "project.id": P1,
      "error.code": "incomplete-request",
    });
  });
});

test("Approval read in a unit", async () => {
  const g = must(await h.service.open(gate("define-gate")));
  await answerStored(h, g.id, "approve");
  const approved = (iteration: number) =>
    inUnit((unit) => gateApprovedInUnit(h.deps, unit, C1, "define", iteration));
  expect((await approved(1)).value).toBe(true);
  expect((await approved(2)).value).toBe(false);
});

describe("raiseIterationStuckInUnit", () => {
  test("raised once per change and count, stored with the application content", async () => {
    const first = await raiseStuckStored(h, cap());
    const second = await raiseStuckStored(h, cap());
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
    expect((await h.repo().byKey(P1, "stuck:c1:4"))?.id).toBe(first);
    expect(await raiseStuckStored(h, cap({ iterations: 5 }))).not.toBe(first);
  });

  test("says whether the request is stored, the first or asked again", async () => {
    const first = (await raise(cap())).value;
    const second = (await raise(cap())).value;
    expect(first.was).toBe("first");
    expect(second).toEqual({ id: first.id, was: "stored" });
    await answerStored(h, first.id, "stop");
    const third = (await raise(cap())).value;
    expect(third.was).toBe("again");
    expect(third.id).not.toBe(first.id);
    expect((await h.repo().byKey(P1, "stuck:c1:4:2"))?.id).toBe(third.id);
    await withdrawStored(h, third.id);
    const fourth = (await raise(cap())).value;
    expect(fourth.was).toBe("again");
    expect((await h.repo().byKey(P1, "stuck:c1:4:3"))?.id).toBe(fourth.id);
  });

  test("cites the current change version as evidence", async () => {
    const id = await raiseStuckStored(h, cap({ changeVersion: 5 }));
    const r = present(await h.repo().get(id), "stuck request");
    expect(r.content.evidence).toEqual([{ kind: "change", id: C1, version: 5 }]);
    const view = must(await h.service.get(id));
    expect(view.evidence.map((e) => e.status)).toEqual(["current"]);
  });

  test("A refused iterations cap request throws", async () => {
    await expect(raise(cap({ reason: "" }))).rejects.toThrow("incomplete-request");
    expect(await stored()).toEqual([]);
  });
});

describe("withdrawInUnit", () => {
  const withdraw = (id: RequestId) =>
    inUnit((unit) => withdrawInUnit(h.deps, unit, id, "not needed"));

  test("Withdrawal commits with the caller", async () => {
    const review = await openedReview(h);
    const asked = must(await h.service.open(question()));

    const { events } = await withdraw(review.id);
    const rolledBack = inUnit(async (unit) => {
      await withdrawInUnit(h.deps, unit, asked.id, "not needed");
      throw new Error("boom");
    });
    await expect(rolledBack).rejects.toThrow("boom");

    const gone = present(await h.repo().get(review.id), "review");
    expect(gone.state).toEqual({ stage: "withdrawn", reason: "not needed", at: h.clock.now() });
    expect((await h.repo().rounds(review.id)).map((r) => r.outcome)).toEqual(["withdrawn"]);
    expect(events.map((e) => e.type)).toEqual(["request.withdrawn"]);
    expect(await h.repo().get(asked.id)).toEqual(asked);
    expect(h.tracer.spans.map((s) => s.name)).toContain("requests.withdrawInUnit");
  });

  test("Closed or unknown request", async () => {
    const asked = must(await h.service.open(question()));
    const answered = await answerStored(h, asked.id, "a");

    const closed = await withdraw(asked.id);
    const unknown = await withdraw(idOf("request", "nope"));

    expect([...closed.events, ...unknown.events]).toEqual([]);
    expect(await h.repo().get(asked.id)).toEqual(answered);
  });
});

describe("withdrawOpenGatesInUnit", () => {
  const withdrawGates = () =>
    inUnit((unit) => withdrawOpenGatesInUnit(h.deps, unit, C1, "the change moved"));

  test("Open gate and question", async () => {
    const planGate = must(await h.service.open(gate("plan-gate")));
    const asked = must(await h.service.open(question()));

    const { events } = await withdrawGates();

    expect(present(await h.repo().get(planGate.id), "gate").state).toEqual({
      stage: "withdrawn",
      reason: "the change moved",
      at: h.clock.now(),
    });
    expect(events.map((e) => [e.type, e.payload])).toEqual([
      ["request.withdrawn", { requestId: planGate.id }],
    ]);
    expect(await h.repo().get(asked.id)).toEqual(asked);
  });

  test("Rolled back with the caller", async () => {
    const planGate = must(await h.service.open(gate("plan-gate")));
    const run = inUnit(async (unit) => {
      await withdrawOpenGatesInUnit(h.deps, unit, C1, "the change moved");
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(await h.repo().get(planGate.id)).toEqual(planGate);
  });

  test("a gate of another iteration that awaits a revision is withdrawn too", async () => {
    const awaiting = must(await h.service.open(gate("define-gate")));
    await h
      .repo()
      .save(
        { ...awaiting, state: { stage: "open", awaitingRevision: true }, version: 2 },
        awaiting.version,
      );
    const shipGate = must(await h.service.open(gate("ship-gate", 2)));

    const { events } = await withdrawGates();

    expect(events.map((e) => e.type)).toEqual(["request.withdrawn", "request.withdrawn"]);
    for (const { id } of [awaiting, shipGate]) {
      expect(present(await h.repo().get(id), "gate").state.stage).toBe("withdrawn");
    }
  });
});
