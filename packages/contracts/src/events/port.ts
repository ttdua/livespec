import type { EventId } from "../kernel/ids.ts";
import type { AppEventOf, AppEventType, BusEvent } from "./app-catalog.ts";
import type { DomainEvent, EventOf, EventType } from "./catalog.ts";

export type EventHandler<E> = (e: E) => void | Promise<void>;

export type PublishReport = {
  /** Handler calls that completed without error. */
  readonly delivered: number;
  readonly failures: readonly { readonly eventId: EventId; readonly error: unknown }[];
};

export interface EventBus {
  subscribe<T extends EventType>(type: T, h: EventHandler<EventOf<T>>): () => void;
  subscribe<T extends AppEventType>(type: T, h: EventHandler<AppEventOf<T>>): () => void;
  /** Wildcard handlers receive domain events only, never app events. */
  subscribe(type: "*", h: EventHandler<DomainEvent>): () => void;
  publish(events: readonly BusEvent[]): Promise<PublishReport>;
}
