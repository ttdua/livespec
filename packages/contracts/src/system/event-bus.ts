import type { AppEventOf, AppEventType, BusEvent } from "../events/app-catalog.ts";
import type { DomainEvent, EventOf, EventType } from "../events/catalog.ts";
import { Subscriptions } from "../events/deliver.ts";
import type { EventBus, EventHandler, PublishReport } from "../events/port.ts";

class SystemEventBus implements EventBus {
  readonly #subscriptions = new Subscriptions();

  subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void;
  subscribe<T extends AppEventType>(type: T, h: EventHandler<AppEventOf<T>>): () => void;
  subscribe(type: "*", h: EventHandler<DomainEvent>): () => void;
  subscribe(type: EventType | AppEventType | "*", h: EventHandler<never>): () => void {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- overload implementation: the overloads guarantee `h` matches `type`
    return this.#subscriptions.subscribe(type, h as EventHandler<BusEvent>);
  }

  publish(events: readonly BusEvent[]): Promise<PublishReport> {
    return this.#subscriptions.deliver(events);
  }
}

/** In-process event bus for production wiring; retains nothing. */
export function createEventBus(): EventBus {
  return new SystemEventBus();
}
