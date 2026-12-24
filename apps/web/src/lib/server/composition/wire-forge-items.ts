import { systemTimers } from "@livespec/contracts/system";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { createForgeItemsService } from "@livespec/forge-items";
import { sqliteChatStore } from "@livespec/orchestrator/server";
import { createProjectForge } from "#lib/features/projects/server/project-forge.ts";
import {
  forgeItemTriggersOf,
  subscribeForgeItemTriggers,
  type ForgeItemTriggers,
} from "./forge-items-adapters.ts";
import {
  ClockToken,
  EventBusToken,
  ForgeConnectionsToken,
  ForgeItemsToken,
  GiteaForgeFactoryToken,
  GithubForgeFactoryToken,
  IdGeneratorToken,
  LoggerToken,
  PlainProjectForgeToken,
  ProjectForgeToken,
  ProjectsToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";
import { watchedProjectForge } from "./watched-project-forge.ts";
import type { AppAdapters } from "./wire.ts";

const ForgeItemTriggersToken = token<ForgeItemTriggers>("ForgeItemTriggers");
const ForgeItemSubscriptionsToken = token<{ stop(): void }>("ForgeItemSubscriptions");

function bindProjectForge(registry: Registry, a: Pick<AppAdapters, "projectForge">): Registry {
  return registry
    .bind(
      PlainProjectForgeToken,
      singleton(
        (r) =>
          a.projectForge ??
          createProjectForge({
            projects: r.resolve(ProjectsToken),
            connections: r.resolve(ForgeConnectionsToken),
            factories: {
              github: r.resolve(GithubForgeFactoryToken),
              gitea: r.resolve(GiteaForgeFactoryToken),
            },
          }),
      ),
    )
    .bind(
      ProjectForgeToken,
      singleton((r) => {
        const triggers = r.resolve(ForgeItemTriggersToken);
        return watchedProjectForge(
          r.resolve(PlainProjectForgeToken),
          (projectId, item) => triggers.read(projectId, [item], "after-write"),
          r.resolve(LoggerToken),
        );
      }),
    );
}

/**
 * Binds the project forge, watched and plain, the forge items service over the plain one and its
 * triggers; disposal stops the triggers, then closes the service.
 */
export function bindForgeItems(registry: Registry, a: Pick<AppAdapters, "projectForge">): Registry {
  return bindProjectForge(registry, a)
    .bind(
      ForgeItemsToken,
      singleton(
        (r) =>
          createForgeItemsService({
            db: r.resolve(StoreToken),
            forge: r.resolve(PlainProjectForgeToken),
            clock: r.resolve(ClockToken),
            timers: systemTimers,
            ids: r.resolve(IdGeneratorToken),
            bus: r.resolve(EventBusToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
        { dispose: (service) => service.close() },
      ),
    )
    .bind(
      ForgeItemTriggersToken,
      singleton((r) => forgeItemTriggersOf(r.resolve(ForgeItemsToken), r.resolve(LoggerToken)), {
        dispose: (triggers) => triggers.stop(),
      }),
    )
    .bind(
      ForgeItemSubscriptionsToken,
      singleton(
        (r) => ({
          stop: subscribeForgeItemTriggers(r.resolve(EventBusToken), {
            chat: sqliteChatStore(r.resolve(StoreToken)),
            triggers: r.resolve(ForgeItemTriggersToken),
          }),
        }),
        { dispose: (subscriptions) => subscriptions.stop() },
      ),
    );
}

/** Subscribes the forced reads to the events; an app-start step, before the orchestrator starts. */
export function startForgeItems(scope: Resolver): void {
  scope.resolve(ForgeItemSubscriptionsToken);
}
