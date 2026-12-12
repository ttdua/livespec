import type { AppEventOf, AppEventType, BusEvent } from "../events/app-catalog.ts";
import type { DomainEvent, EventOf, EventType } from "../events/catalog.ts";
import { Subscriptions } from "../events/deliver.ts";
import type { EventBus, EventHandler, PublishReport } from "../events/port.ts";

/** Production bus; also the base of the recording test bus. */
export class SystemEventBus implements EventBus {
  readonly #subscriptions = new Subscriptions();

  subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void;
  subscribe<T extends AppEventType>(type: T, h: EventHandler<AppEventOf<T>>): () => void;
  subscribe(type: "*", h: EventHandler<DomainEvent>): () => void;
  subscribe(type: EventType | AppEventType | "*", h: EventHandler<never>): () => void {
    // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- TS #30581: a correlated type-to-handler union cannot be expressed. Without the cast: with `h: EventHandler<never>` tsc reports TS2345 (EventHandler<never> is not assignable to EventHandler<BusEvent>); widening `h` to EventHandler<BusEvent> reports TS2394 (overload signature is not compatible with its implementation)
    return this.#subscriptions.subscribe(type, h as EventHandler<BusEvent>);
  }

  publish(events: readonly BusEvent[]): Promise<PublishReport> {
    return this.#subscriptions.deliver(events, (e) => {
      this.onPublish(e);
    });
  }

  /** Hook called once per published event before delivery; the production bus retains nothing. */
  protected onPublish(_event: BusEvent): void {}
}

/** In-process event bus for production wiring; retains nothing. */
export function createEventBus(): EventBus {
  return new SystemEventBus();
}
