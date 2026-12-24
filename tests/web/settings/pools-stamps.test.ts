import { expect, test } from "bun:test";
import { idOf, type AppEventPayloads } from "@livespec/contracts";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createPoolsStamps } from "../../../apps/web/src/lib/features/settings/server/pools-stamps.ts";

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
