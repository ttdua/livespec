import type { DomainEvent, EventType } from "./catalog.ts";
import type { EventBus, EventHandler, PublishReport } from "./port.ts";

type Subscription = { readonly type: EventType | "*"; readonly handler: EventHandler<DomainEvent> };

/** In-process bus that also records every published event in order. */
export class InMemoryEventBus implements EventBus {
  readonly #subscriptions: Subscription[] = [];
  readonly #published: DomainEvent[] = [];

  get published(): readonly DomainEvent[] {
    return [...this.#published];
  }

  subscribe(type: EventType | "*", h: EventHandler<DomainEvent>): () => void {
    const subscription: Subscription = { type, handler: h };
    this.#subscriptions.push(subscription);
    return () => {
      const i = this.#subscriptions.indexOf(subscription);
      if (i >= 0) this.#subscriptions.splice(i, 1);
    };
  }

  async publish(events: readonly DomainEvent[]): Promise<PublishReport> {
    let delivered = 0;
    const failures: { eventId: DomainEvent["id"]; error: unknown }[] = [];
    // Subscriptions are snapshotted per publish: a handler unsubscribed during it still receives its events.
    const snapshot = this.#subscriptions.slice();
    for (const event of events) {
      this.#published.push(event);
      for (const s of snapshot) {
        if (s.type !== "*" && s.type !== event.type) continue;
        try {
          await s.handler(event);
          delivered += 1;
        } catch (error) {
          failures.push({ eventId: event.id, error });
        }
      }
    }
    return { delivered, failures };
  }
}
