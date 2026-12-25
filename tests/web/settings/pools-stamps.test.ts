import { expect, test } from "bun:test";
import { idOf, type AppEventPayloads } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import {
  createPoolsStamps,
  poolsVersions,
} from "../../../apps/web/src/lib/features/settings/server/pools-stamps.ts";

const changed = (bus: InMemoryEventBus, scope: AppEventPayloads["pools.changed"]["scope"]) =>
  bus.publish([
    {
      id: idOf("event", "e1"),
      type: "pools.changed",
      occurredAt: new Date(0),
      payload: { scope },
    },
  ]);

test("both sides start at count 0 of the epoch", () => {
  const stamps = createPoolsStamps(new InMemoryEventBus(), "e");
  expect([stamps.stamp("worker"), stamps.stamp("orchestrator")]).toEqual(["e.0", "e.0"]);
});

test("a worker change moves only the worker stamp", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createPoolsStamps(bus, "e");
  await changed(bus, "worker");
  expect([stamps.stamp("worker"), stamps.stamp("orchestrator")]).toEqual(["e.1", "e.0"]);
});

test("dispose stops counting", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createPoolsStamps(bus, "e");
  stamps.dispose();
  await changed(bus, "worker");
  expect(stamps.stamp("worker")).toBe("e.0");
});

test("the live versions yield both sides and again after a change", async () => {
  const bus = new InMemoryEventBus();
  const stamps = createPoolsStamps(bus, "e");
  const abort = new AbortController();
  const versions = poolsVersions(stamps, bus, abort.signal);
  expect((await versions.next()).value).toEqual({ worker: "e.0", orchestrator: "e.0" });
  const next = versions.next();
  await changed(bus, "orchestrator");
  expect((await next).value).toEqual({ worker: "e.0", orchestrator: "e.1" });
  abort.abort();
  expect((await versions.next()).done).toBe(true);
});
