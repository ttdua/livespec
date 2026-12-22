import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf, type ChangeId, type DomainEvent } from "@livespec/contracts";
import { attachRequestLifecycle } from "../../src/server/lifecycle.ts";
import { createRequestsService } from "../../src/server/requests-service.ts";
import {
  C1,
  C2,
  P1,
  answerStored,
  gate,
  must,
  question,
  setupRequests,
  type Harness,
} from "./test-support.ts";

let h: Harness;
let stop: () => void;
beforeEach(async () => {
  h = await setupRequests();
  stop = attachRequestLifecycle(h.bus, h.service);
});
afterEach(async () => {
  stop();
  await h.dispose();
});

const changeEvent = (
  type: "change.abandoned" | "change.merged",
  changeId: ChangeId,
): DomainEvent =>
  type === "change.abandoned"
    ? {
        id: idOf("event", "x1"),
        type,
        occurredAt: new Date(0),
        projectId: P1,
        payload: { changeId },
      }
    : {
        id: idOf("event", "x2"),
        type,
        occurredAt: new Date(0),
        projectId: P1,
        payload: { changeId, sha: "abc" },
      };

const withdrawnCount = () => h.eventTypes().filter((t) => t === "request.withdrawn").length;

test("change.abandoned withdraws open and awaiting requests, not answered ones", async () => {
  const q = must(await h.service.open(question()));
  const g = must(await h.service.open(gate("define-gate")));
  const repo = h.repo();
  await repo.save({ ...g, state: { stage: "open", awaitingRevision: true }, version: 2 }, 1);
  const done = must(await h.service.open(gate("ship-gate")));
  const answered = await answerStored(h, done.id, "approve");
  const other = must(await h.service.open(question({ subject: { kind: "change", changeId: C2 } })));

  await h.bus.publish([changeEvent("change.abandoned", C1)]);

  expect((await repo.get(q.id))?.state.stage).toBe("withdrawn");
  expect((await repo.get(g.id))?.state.stage).toBe("withdrawn");
  expect(await repo.get(done.id)).toEqual(answered);
  expect((await repo.get(other.id))?.state.stage).toBe("open");
  expect(withdrawnCount()).toBe(2);
  const withdrawnIds = h.bus.published.flatMap((e) =>
    e.type === "request.withdrawn" ? [e.payload.requestId] : [],
  );
  expect(new Set(withdrawnIds)).toEqual(new Set([q.id, g.id]));
});

test("change.merged withdraws the open question", async () => {
  const q = must(await h.service.open(question()));
  await h.bus.publish([changeEvent("change.merged", C1)]);
  expect((await h.repo().get(q.id))?.state.stage).toBe("withdrawn");
  expect(withdrawnCount()).toBe(1);
});

test("withdrawOpenOf returns the number withdrawn and a second call is a no-op", async () => {
  must(await h.service.open(question()));
  expect(await h.service.withdrawOpenOf(C1, "abandoned")).toBe(1);
  expect(await h.service.withdrawOpenOf(C1, "abandoned")).toBe(0);
});

test("unsubscribed after stop", async () => {
  stop();
  const q = must(await h.service.open(question()));
  await h.bus.publish([changeEvent("change.abandoned", C1)]);
  expect((await h.repo().get(q.id))?.state.stage).toBe("open");
});

test("withdrawOpenOf isolates a failing request and logs its id only", async () => {
  const bad = must(await h.service.open(question()));
  const good = must(await h.service.open(gate("define-gate")));
  const flaky = createRequestsService({
    ...h.deps,
    repos: (db) => {
      const repo = h.deps.repos(db);
      return {
        ...repo,
        get: async (id) => {
          if (id === bad.id) throw new Error("boom secret");
          return repo.get(id);
        },
      };
    },
  });
  expect(await flaky.withdrawOpenOf(C1, "abandoned")).toBe(1);
  expect((await h.repo().get(good.id))?.state.stage).toBe("withdrawn");
  expect((await h.repo().get(bad.id))?.state.stage).toBe("open");
  expect(h.logger.logs).toEqual([
    {
      level: "error",
      msg: "request not withdrawn",
      fields: { requestId: bad.id, code: "withdraw-failed" },
    },
  ]);
});
