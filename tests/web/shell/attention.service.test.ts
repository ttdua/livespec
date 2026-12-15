import { expect, test } from "bun:test";
import { idOf, type DomainEvent, type ProjectId } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import type { AttentionSource } from "../../../apps/web/src/lib/features/shell/server/attention.ts";
import { waitingCounts } from "../../../apps/web/src/lib/features/shell/server/attention.service.ts";

const p1 = idOf("project", "p1");
const p2 = idOf("project", "p2");
const rid = idOf("request", "r1");
const withdrawn = (projectId: ProjectId): DomainEvent => ({
  id: idOf("event", "e1"),
  type: "request.withdrawn",
  occurredAt: new Date(0),
  projectId,
  payload: { requestId: rid },
});
const changesRequested = (projectId: ProjectId): DomainEvent => ({
  id: idOf("event", "e1"),
  type: "request.changes-requested",
  occurredAt: new Date(0),
  projectId,
  payload: { requestId: rid, round: 1 },
});
const revised = (projectId: ProjectId): DomainEvent => ({
  id: idOf("event", "e1"),
  type: "request.revised",
  occurredAt: new Date(0),
  projectId,
  payload: { requestId: rid, round: 1, revision: 2 },
});
const opened = (projectId: ProjectId): DomainEvent => ({
  id: idOf("event", "e1"),
  type: "request.opened",
  occurredAt: new Date(0),
  projectId,
  payload: { requestId: idOf("request", "r1"), kind: "question" },
});

test("Badge drops when a request stops waiting", async () => {
  const bus = new InMemoryEventBus();
  let count = 2;
  const attention: AttentionSource = { waitingCount: async () => count };
  const ac = new AbortController();
  const it = waitingCounts(attention, bus, p1, ac.signal);
  expect((await it.next()).value).toBe(2);

  count = 1;
  await bus.publish([withdrawn(p1)]);
  expect((await it.next()).value).toBe(1);

  count = 0;
  await bus.publish([changesRequested(p1)]);
  expect((await it.next()).value).toBe(0);

  count = 1;
  await bus.publish([revised(p1)]);
  expect((await it.next()).value).toBe(1);
  ac.abort();
});

test("yields initial count, re-reads on own project's events, ignores others", async () => {
  const bus = new InMemoryEventBus();
  let count = 1;
  let reads = 0;
  const attention: AttentionSource = {
    waitingCount: async () => {
      reads++;
      return count;
    },
  };
  const ac = new AbortController();
  const it = waitingCounts(attention, bus, p1, ac.signal);
  expect((await it.next()).value).toBe(1);
  await bus.publish([opened(p2)]);
  expect(reads).toBe(1);
  count = 2;
  await bus.publish([opened(p1)]);
  expect((await it.next()).value).toBe(2);
  expect(reads).toBe(2);
  ac.abort();
  expect((await it.next()).done).toBe(true);
});
