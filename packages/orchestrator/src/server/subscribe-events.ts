import type { DomainEvent, EventBus, ProjectId } from "@livespec/contracts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { routeEvent, type OpenedRequest } from "./event-routing.ts";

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

async function deliver(deps: EventSubscriptionDeps, event: DomainEvent): Promise<void> {
  const route = routeEvent(event);
  if (route.kind === "notice") return deps.conversation.notice(event.projectId, route.notice);
  if (route.kind === "ignore") return;
  if (route.opened !== undefined && (await isOwn(deps.chat, event.projectId, route.opened))) return;
  return deps.conversation.relay(event.projectId, route.relay);
}

/**
 * Relays and notes the project events of D7 in the project's conversation; returns the
 * unsubscribe function. A failure is logged with ids only and does not reach the publisher.
 */
export function subscribeOrchestratorEvents(
  bus: EventBus,
  deps: EventSubscriptionDeps,
): () => void {
  return bus.subscribe("*", async (event) => {
    try {
      await deliver(deps, event);
    } catch {
      deps.logger.warn("orchestrator event delivery failed", {
        projectId: event.projectId,
        eventId: event.id,
        type: event.type,
      });
    }
  });
}
