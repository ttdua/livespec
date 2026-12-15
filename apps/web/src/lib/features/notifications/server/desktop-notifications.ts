import type { EventBus, EventOf, EventType, Logger, ProjectId } from "@livespec/contracts";
import type { BrowserFeeds } from "./browser-feeds.ts";
import { problemNotifier } from "./problem-notifier.ts";
import type { DesktopNotifier, WaitingRequests } from "./ports.ts";
import { requestNotifier } from "./request-notifier.ts";
import type { SystemProblemFeed } from "./system-problems.ts";

export type DesktopNotificationsDeps = Readonly<{
  bus: EventBus;
  waiting: WaitingRequests;
  projects: { list(): Promise<readonly { id: ProjectId }[]> };
  feeds: BrowserFeeds;
  problems: SystemProblemFeed;
  notifier: DesktopNotifier;
  origin: { get(): string | undefined };
  logger: Logger;
}>;

const TRIGGERS = ["request.opened", "request.revised"] as const;
const LOWERING = ["request.changes-requested", "request.answered", "request.withdrawn"] as const;

function on<T extends EventType>(
  bus: EventBus,
  types: readonly T[],
  handle: (e: EventOf<T>) => void,
): (() => void)[] {
  return types.map((type) => bus.subscribe(type, handle));
}

/** Starts the desktop notification service; events during the start-up seed wait for it. */
export async function startDesktopNotifications(
  deps: DesktopNotificationsDeps,
): Promise<{ stop(): void }> {
  let stopped = false;
  const notifier: DesktopNotifier = {
    notify: (n) => {
      if (!stopped) deps.notifier.notify(n);
    },
  };
  const guarded = { ...deps, notifier };
  const requests = requestNotifier(guarded);
  const offs: (() => void)[] = [];
  let ready: Promise<void> = Promise.resolve();
  const afterReady = (run: () => void): void => {
    void ready.then(run);
  };

  offs.push(
    ...on(deps.bus, TRIGGERS, (e) => {
      afterReady(() => void requests.notifyNew(e.projectId, e.id, e.payload.requestId));
    }),
    ...on(deps.bus, LOWERING, (e) => {
      afterReady(() => void requests.track(e.projectId, e.id));
    }),
    ...on(deps.bus, ["project.removed"], (e) => {
      afterReady(() => {
        requests.forget(e.projectId);
      });
    }),
    deps.problems.subscribe(problemNotifier(guarded)),
  );

  ready = seedAll(deps, (id) => requests.seed(id));
  await ready;
  return {
    stop() {
      stopped = true;
      for (const off of offs) off();
    },
  };
}

async function seedAll(
  deps: DesktopNotificationsDeps,
  seed: (projectId: ProjectId) => Promise<void>,
): Promise<void> {
  try {
    const projects = await deps.projects.list();
    await Promise.all(projects.map((p) => seed(p.id)));
  } catch (error) {
    deps.logger.error("desktop notification seed failed", {
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}
