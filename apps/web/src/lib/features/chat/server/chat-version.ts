import { EVENT_TYPES, type EventBus, type EventType, type ProjectId } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchEvents } from "#lib/server/live/watch-events.ts";
import type { ChatVersions } from "../domain/views.ts";

export type ChatVersionCounters = {
  current(projectId: ProjectId): ChatVersions;
  /** Yields the versions now and after each change of them, until `abort`; never message content. */
  watch(projectId: ProjectId, abort: AbortSignal): AsyncGenerator<ChatVersions>;
  /** Releases the event subscriptions. */
  dispose(): void;
};

const ITEM_EVENTS: readonly EventType[] = EVENT_TYPES.filter((t) =>
  /^(change|request|shaping)\.|^(units|shipment)\.changed$|^pull-request\.checks-changed$/.test(t),
);
const ALL_EVENTS: readonly EventType[] = [
  "chat.message-posted",
  "message.routed",
  "forge-item.changed",
  ...ITEM_EVENTS,
];

const ZERO: ChatVersions = { latest: 0, routing: 0, items: 0, forge: 0 };

const sameVersions = (a: ChatVersions, b: ChatVersions): boolean =>
  a.latest === b.latest && a.routing === b.routing && a.items === b.items && a.forge === b.forge;

/**
 * Per-project counters bumped by events: a message posted raises `latest`, a routing `routing`,
 * change, request, Shaping, unit, shipment and pull request check events `items`, and a changed
 * forge copy `forge`. Create it before any stream subscribes: bus delivery follows subscription
 * order, so a stream re-reading after an event sees the bump.
 */
export function createChatVersionCounters(bus: EventBus): ChatVersionCounters {
  const counts = new Map<ProjectId, ChatVersions>();
  const bump = (projectId: ProjectId, field: keyof ChatVersions): void => {
    const now = counts.get(projectId) ?? ZERO;
    counts.set(projectId, { ...now, [field]: now[field] + 1 });
  };
  const offs = [
    bus.subscribe("chat.message-posted", (e) => bump(e.projectId, "latest")),
    bus.subscribe("message.routed", (e) => bump(e.projectId, "routing")),
    bus.subscribe("forge-item.changed", (e) => bump(e.projectId, "forge")),
    ...ITEM_EVENTS.map((type) => bus.subscribe(type, (e) => bump(e.projectId, "items"))),
  ];
  const current = (projectId: ProjectId): ChatVersions => counts.get(projectId) ?? ZERO;
  return {
    current,
    watch: (projectId, abort) =>
      liveValue(
        async () => current(projectId),
        watchEvents(bus, ALL_EVENTS, (e) => e.projectId === projectId),
        abort,
        sameVersions,
      ),
    dispose() {
      for (const off of offs) off();
    },
  };
}
