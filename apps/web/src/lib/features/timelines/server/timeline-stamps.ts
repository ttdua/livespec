import {
  EVENT_TYPES,
  type ChangeId,
  type EventBus,
  type EventType,
  type ProjectId,
  type SessionId,
  type ShapingId,
} from "@livespec/contracts";
import type { DialogRef } from "#lib/features/dialogs/domain.ts";

/**
 * Live versions of the timeline dialogs: `<epoch>.<count>` of the events that can change their
 * item or Inputs. New activity of a session is counted apart.
 */
export type TimelineStamps = {
  change(id: ChangeId, projectId: ProjectId): string;
  shaping(id: ShapingId, projectId: ProjectId): string;
  session(id: SessionId, projectId: ProjectId): string;
  /** The number of activity events of the session. */
  activity(id: SessionId): number;
  /**
   * Calls `onChange` after each event that can change the item, once its stamp is bumped; returns
   * the release. An event of another project may signal too: the item's stamp is then unchanged.
   */
  watch(ref: DialogRef, onChange: () => void): () => void;
  /** Releases the event subscriptions; the stamps then stay as they are. */
  dispose(): void;
};

type Kind = "change" | "shaping" | "session";
type ShapingEvent = Extract<EventType, `shaping.${string}`>;

const isShapingEvent = (type: EventType): type is ShapingEvent => type.startsWith("shaping.");

/** Events that can change every timeline dialog of their project. */
const PROJECT_WORK: readonly EventType[] = [
  ...EVENT_TYPES.filter((t) => /^(change|request)\./.test(t)),
  "scouts.changed",
];

/** Events that can change every change and session dialog of their project, and no Shaping dialog. */
const CHANGE_FACTS: readonly EventType[] = [
  "project.settings-changed",
  "shipment.changed",
  "pull-request.checks-changed",
];

/** Counts per item and per project and kind; an item's stamp is the sum of the two. */
function createCounters() {
  const counts = new Map<string, number>();
  const watchers = new Set<Readonly<{ ref: DialogRef; onChange: () => void }>>();
  const itemKey = (kind: Kind, id: string): string => `item:${kind}:${id}`;
  const activityKey = (id: string): string => `activity:${id}`;
  const projectKey = (kind: Kind, projectId: ProjectId): string => `project:${kind}:${projectId}`;

  function bump(key: string, concerns: (ref: DialogRef) => boolean): void {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    for (const { ref, onChange } of watchers) if (concerns(ref)) onChange();
  }

  return {
    watchers,
    bumpItem: (kind: Kind, id: string): void =>
      bump(itemKey(kind, id), (ref) => ref.kind === kind && ref.id === id),
    bumpActivity: (id: string): void =>
      bump(activityKey(id), (ref) => ref.kind === "session" && ref.id === id),
    bumpProject: (kind: Kind, projectId: ProjectId): void =>
      bump(projectKey(kind, projectId), (ref) => ref.kind === kind),
    count: (kind: Kind, id: string, projectId: ProjectId): number =>
      (counts.get(itemKey(kind, id)) ?? 0) + (counts.get(projectKey(kind, projectId)) ?? 0),
    activity: (id: string): number => counts.get(activityKey(id)) ?? 0,
  };
}

/**
 * Counts the events that can change a change, Shaping or session dialog. Create it before any
 * stream reads a stamp. The epoch, one per process, keeps a restarted count from matching a stamp a
 * client still holds. Handlers only count, so they are safe inside a session's serial chain.
 */
export function createTimelineStamps(bus: EventBus, epoch: string): TimelineStamps {
  const { watchers, bumpItem, bumpActivity, bumpProject, count, activity } = createCounters();
  const offs = [
    ...PROJECT_WORK.map((type) =>
      bus.subscribe(type, ({ projectId }) => {
        bumpProject("change", projectId);
        bumpProject("shaping", projectId);
        bumpProject("session", projectId);
      }),
    ),
    ...CHANGE_FACTS.map((type) =>
      bus.subscribe(type, ({ projectId }) => {
        bumpProject("change", projectId);
        bumpProject("session", projectId);
      }),
    ),
    bus.subscribe("chat.message-posted", (e) => bumpProject("shaping", e.projectId)),
    bus.subscribe("doc.delta-changed", (e) => bumpItem("change", e.payload.changeId)),
    ...(["units.changed", "reviews.changed"] as const).map((type) =>
      bus.subscribe(type, ({ payload, projectId }) => {
        bumpItem("change", payload.changeId);
        bumpProject("session", projectId);
      }),
    ),
    ...EVENT_TYPES.filter(isShapingEvent).map((type) =>
      bus.subscribe(type, ({ projectId }) => {
        bumpProject("shaping", projectId);
        bumpProject("session", projectId);
      }),
    ),
    bus.subscribe("session.activity", (e) => bumpActivity(e.payload.sessionId)),
    ...(["input.queued", "input.state-changed"] as const).map((type) =>
      bus.subscribe(type, (e) => bumpItem("session", e.payload.sessionId)),
    ),
    bus.subscribe("session.state-changed", ({ payload }) => {
      bumpItem("session", payload.sessionId);
      if ("changeId" in payload) bumpItem("change", payload.changeId);
      else bumpItem("shaping", payload.shapingId);
    }),
  ];
  const stamp = (kind: Kind, id: string, projectId: ProjectId): string =>
    `${epoch}.${count(kind, id, projectId)}`;
  return {
    change: (id, projectId) => stamp("change", id, projectId),
    shaping: (id, projectId) => stamp("shaping", id, projectId),
    session: (id, projectId) => stamp("session", id, projectId),
    activity,
    watch(ref, onChange) {
      const watcher = { ref, onChange };
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    dispose() {
      for (const off of offs) off();
    },
  };
}
