import type { AppEventOf, AppEventType, BusEvent } from "./app-catalog.ts";
import type { DomainEvent, EventOf, EventType } from "./catalog.ts";
import { Subscriptions } from "./deliver.ts";
import type { EventBus, EventHandler, PublishReport } from "./port.ts";

/** In-process bus that also records every published event in order. */
export class InMemoryEventBus implements EventBus {
  readonly #subscriptions = new Subscriptions();
  readonly #published: BusEvent[] = [];

  get published(): readonly BusEvent[] {
    return [...this.#published];
  }

  subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void;
  subscribe<T extends AppEventType>(type: T, h: EventHandler<AppEventOf<T>>): () => void;
  subscribe(type: "*", h: EventHandler<DomainEvent>): () => void;
  subscribe(type: EventType | AppEventType | "*", h: EventHandler<never>): () => void {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- overload implementation: the overloads guarantee `h` matches `type`
    return this.#subscriptions.subscribe(type, h as EventHandler<BusEvent>);
  }

  publish(events: readonly BusEvent[]): Promise<PublishReport> {
    return this.#subscriptions.deliver(events, (e) => this.#published.push(e));
  }
}
