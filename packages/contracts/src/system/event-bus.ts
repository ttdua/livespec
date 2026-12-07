import type { DomainEvent, EventType } from "../events/catalog.ts";
import { Subscriptions } from "../events/deliver.ts";
import type { EventBus, EventHandler, PublishReport } from "../events/port.ts";

class SystemEventBus implements EventBus {
  readonly #subscriptions = new Subscriptions();

  subscribe(type: EventType | "*", h: EventHandler<DomainEvent>): () => void {
    return this.#subscriptions.subscribe(type, h);
  }

  publish(events: readonly DomainEvent[]): Promise<PublishReport> {
    return this.#subscriptions.deliver(events);
  }
}

/** In-process event bus for production wiring; retains nothing. */
export function createEventBus(): EventBus {
  return new SystemEventBus();
}
