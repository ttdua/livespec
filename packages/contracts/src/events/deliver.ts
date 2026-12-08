import { APP_EVENT_TYPES } from "./app-catalog.ts";
import type { AppEventType, BusEvent } from "./app-catalog.ts";
import type { EventType } from "./catalog.ts";
import type { EventHandler, PublishReport } from "./port.ts";

type Subscription = {
  readonly type: EventType | AppEventType | "*";
  readonly handler: EventHandler<BusEvent>;
};

const APP_TYPES = new Set<string>(APP_EVENT_TYPES);

/** Subscription list and delivery loop shared by the event bus implementations. */
export class Subscriptions {
  readonly #subscriptions: Subscription[] = [];

  subscribe(type: EventType | AppEventType | "*", h: EventHandler<BusEvent>): () => void {
    const subscription: Subscription = { type, handler: h };
    this.#subscriptions.push(subscription);
    return () => {
      const i = this.#subscriptions.indexOf(subscription);
      if (i >= 0) this.#subscriptions.splice(i, 1);
    };
  }

  async deliver(
    events: readonly BusEvent[],
    onEach?: (event: BusEvent) => void,
  ): Promise<PublishReport> {
    let delivered = 0;
    const failures: { eventId: BusEvent["id"]; error: unknown }[] = [];
    // Subscriptions are snapshotted per publish: a handler unsubscribed during it still receives its events.
    const snapshot = this.#subscriptions.slice();
    for (const event of events) {
      onEach?.(event);
      for (const s of snapshot) {
        // The wildcard is domain-only: app events reach subscribers of their own type.
        if (!(s.type === "*" ? !APP_TYPES.has(event.type) : s.type === event.type)) continue;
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
