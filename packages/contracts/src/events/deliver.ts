import type { DomainEvent, EventType } from "./catalog.ts";
import type { EventHandler, PublishReport } from "./port.ts";

type Subscription = { readonly type: EventType | "*"; readonly handler: EventHandler<DomainEvent> };

/** Subscription list and delivery loop shared by the event bus implementations. */
export class Subscriptions {
  readonly #subscriptions: Subscription[] = [];

  subscribe(type: EventType | "*", h: EventHandler<DomainEvent>): () => void {
    const subscription: Subscription = { type, handler: h };
    this.#subscriptions.push(subscription);
    return () => {
      const i = this.#subscriptions.indexOf(subscription);
      if (i >= 0) this.#subscriptions.splice(i, 1);
    };
  }

  async deliver(
    events: readonly DomainEvent[],
    onEach?: (event: DomainEvent) => void,
  ): Promise<PublishReport> {
    let delivered = 0;
    const failures: { eventId: DomainEvent["id"]; error: unknown }[] = [];
    // Subscriptions are snapshotted per publish: a handler unsubscribed during it still receives its events.
    const snapshot = this.#subscriptions.slice();
    for (const event of events) {
      onEach?.(event);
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
