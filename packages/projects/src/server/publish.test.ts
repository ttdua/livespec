import { expect, test } from "bun:test";
import type { DomainEvent, EventBus } from "@livespec/contracts";
import { publishAfterCommit } from "./publish.ts";
import { recordingLogger } from "./test-support.ts";

const event = { id: "e1", type: "project.added" } as unknown as DomainEvent;

test("a rejecting bus is logged as one warning and never thrown", async () => {
  const logger = recordingLogger();
  const bus: EventBus = {
    publish: () => Promise.reject(new Error("bus down")),
    subscribe: () => () => {},
  } as unknown as EventBus;
  await publishAfterCommit(bus, [event], logger);
  const warns = logger.logs.filter((l) => l.level === "warn");
  expect(warns).toHaveLength(1);
  expect(warns[0]?.msg).toBe("event publish failed");
  expect(warns[0]?.fields?.["eventIds"]).toEqual(["e1"]);
});
