import type { DomainEvent, EventBus, Logger } from "@livespec/contracts";

/** Publishes committed events; handler failures are logged, never thrown. */
export async function publishAfterCommit(
  bus: EventBus,
  events: readonly DomainEvent[],
  logger: Logger,
): Promise<void> {
  if (events.length === 0) return;
  const report = await bus.publish(events);
  for (const { eventId, error } of report.failures) {
    logger.warn("event handler failed", { eventId, error });
  }
}
