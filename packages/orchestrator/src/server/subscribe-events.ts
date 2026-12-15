import type { DomainEvent, EventBus, ProjectId } from "@livespec/contracts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { routeEvent, type OpenedRequest } from "./event-routing.ts";
import { parseRoute, serializeRoute, type DeliverableRoute } from "./undelivered.ts";

export type EventSubscriptionDeps = Pick<OrchestratorDeps, "chat" | "conversation" | "logger">;

/**
 * A request the orchestrator opened: remembered by id, or, for a scope decision delivered while
 * `request_scope_decision` is still opening it, marked pending on its change.
 */
async function isOwn(chat: ChatStore, projectId: ProjectId, opened: OpenedRequest) {
  if (await chat.isOwnRequest(opened.requestId)) return true;
  return (
    opened.kind === "scope-decision" &&
    opened.changeId !== undefined &&
    (await chat.hasPendingScopeDecision(projectId, opened.changeId))
  );
}

async function deliverRoute(
  deps: EventSubscriptionDeps,
  projectId: ProjectId,
  route: DeliverableRoute,
): Promise<void> {
  if (route.kind === "notice") return deps.conversation.notice(projectId, route.notice);
  if (route.opened !== undefined && (await isOwn(deps.chat, projectId, route.opened))) return;
  return deps.conversation.relay(projectId, route.relay);
}

/** A route that failed this many redeliveries is dropped. */
export const MAX_REDELIVERIES = 5;

/** One redelivery at a time per dependency set, so concurrent triggers do not deliver twice. */
const running = new WeakMap<object, Promise<void>>();

async function redeliverAll(deps: EventSubscriptionDeps): Promise<void> {
  for (const { projectId, eventId, route } of await deps.chat.undelivered()) {
    const parsed = parseRoute(route);
    try {
      if (parsed === undefined) {
        deps.logger.error("undelivered event unreadable", { projectId, eventId });
      } else {
        await deliverRoute(deps, projectId, parsed);
      }
      await deps.chat.forgetUndelivered(projectId, eventId);
    } catch (error) {
      const attempts = await deps.chat.recordRedeliveryFailure(projectId, eventId);
      deps.logger.error("orchestrator event redelivery failed", {
        projectId,
        eventId,
        attempts,
        code: errorName(error),
      });
      if (attempts >= MAX_REDELIVERIES) {
        deps.logger.error("orchestrator event dropped after failed redeliveries", {
          projectId,
          eventId,
          attempts,
        });
        await deps.chat.forgetUndelivered(projectId, eventId);
      }
      // Oldest first and in order: stop here, the next trigger tries again.
      return;
    }
  }
}

/**
 * Delivers the routes a failed delivery left, oldest first, stopping at the first failure (a
 * failed one counts an attempt and is dropped after `MAX_REDELIVERIES`). Calls overlapping an
 * ongoing redelivery wait for it instead of running another.
 */
export function redeliverUndelivered(deps: EventSubscriptionDeps): Promise<void> {
  const ongoing = running.get(deps.chat);
  if (ongoing !== undefined) return ongoing;
  const run = redeliverAll(deps).finally(() => {
    running.delete(deps.chat);
  });
  running.set(deps.chat, run);
  return run;
}

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "unknown");

async function deliver(deps: EventSubscriptionDeps, event: DomainEvent): Promise<void> {
  const route = routeEvent(event);
  if (route.kind === "ignore") return;
  try {
    await deliverRoute(deps, event.projectId, route);
  } catch (error) {
    // The bus reports a failed handler once and never retries it: keep the route for the next wake.
    deps.logger.error("orchestrator event delivery failed", {
      projectId: event.projectId,
      eventId: event.id,
      type: event.type,
      code: errorName(error),
    });
    await deps.chat.rememberUndelivered(event.projectId, event.id, serializeRoute(route));
    return;
  }
  await redeliverUndelivered(deps);
}

/**
 * Relays and notes the project events of D7 in the project's conversation; returns the
 * unsubscribe function. A failed delivery is logged with ids only, kept in the store and delivered
 * again at the next start or successful delivery; it does not reach the publisher.
 */
export function subscribeOrchestratorEvents(
  bus: EventBus,
  deps: EventSubscriptionDeps,
): () => void {
  return bus.subscribe("*", async (event) => {
    try {
      await deliver(deps, event);
    } catch (error) {
      deps.logger.error("orchestrator event may be lost: handling failed", {
        projectId: event.projectId,
        eventId: event.id,
        type: event.type,
        code: errorName(error),
      });
    }
  });
}
