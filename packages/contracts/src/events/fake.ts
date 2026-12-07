import type { DomainEvent, EventType } from "./catalog.ts";
import { Subscriptions } from "./deliver.ts";
import type { EventBus, EventHandler, PublishReport } from "./port.ts";

/** In-process bus that also records every published event in order. */
export class InMemoryEventBus implements EventBus {
  readonly #subscriptions = new Subscriptions();
  readonly #published: DomainEvent[] = [];

  get published(): readonly DomainEvent[] {
    return [...this.#published];
  }

  subscribe(type: EventType | "*", h: EventHandler<DomainEvent>): () => void {
    return this.#subscriptions.subscribe(type, h);
  }

  publish(events: readonly DomainEvent[]): Promise<PublishReport> {
    return this.#subscriptions.deliver(events, (e) => this.#published.push(e));
  }
}
