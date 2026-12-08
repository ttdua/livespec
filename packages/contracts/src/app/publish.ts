import type { DomainEvent } from "../events/catalog.ts";
import type { EventBus } from "../events/port.ts";
import type { Logger } from "../ports/logger/port.ts";

/** Publishes committed events; handler failures are logged, never thrown. */
export async function publishAfterCommit(
  bus: EventBus,
  events: readonly DomainEvent[],
  logger: Logger,
): Promise<void> {
  if (events.length === 0) return;
  let report;
  try {
    report = await bus.publish(events);
  } catch (error) {
    logger.warn("event publish failed", { eventIds: events.map((e) => e.id), error });
    return;
  }
  for (const { eventId, error } of report.failures) {
    logger.warn("event handler failed", { eventId, error });
  }
}
