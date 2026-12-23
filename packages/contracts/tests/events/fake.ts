import type { BusEvent } from "../../src/events/app-catalog.ts";
import { SystemEventBus } from "../../src/system/event-bus.ts";

/** In-process bus that also records every published event in order. */
export class InMemoryEventBus extends SystemEventBus {
  readonly #published: BusEvent[] = [];

  get published(): readonly BusEvent[] {
    return [...this.#published];
  }

  protected override onPublish(event: BusEvent): void {
    this.#published.push(event);
  }
}
