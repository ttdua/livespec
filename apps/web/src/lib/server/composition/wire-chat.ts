import { singleton, type Registry, type Resolver } from "@livespec/di";
import { createChatService } from "#lib/features/chat/server/chat.service.ts";
import { createChatVersionCounters } from "#lib/features/chat/server/chat-version.ts";
import type { AppAdapters } from "./wire.ts";
import {
  ChangesToken,
  ChatServiceToken,
  ChatVersionsToken,
  EventBusToken,
  LoggerToken,
  OrchestratorToken,
  ProjectForgeToken,
  ReferenceSearchToken,
  RequestsToken,
  ShapingsToken,
} from "./tokens.ts";

/**
 * Binds the chat service over the orchestrator, requests, changes, Shapings, reference search and
 * the project forge, and the version counters; disposal releases the counters' subscriptions.
 */
export function bindChat(
  registry: Registry,
  a: Pick<AppAdapters, "decorateChatService" | "decorateChatVersions">,
): Registry {
  return registry
    .bind(
      ChatVersionsToken,
      singleton(
        (r) => {
          const counters = createChatVersionCounters(r.resolve(EventBusToken));
          return a.decorateChatVersions === undefined ? counters : a.decorateChatVersions(counters);
        },
        { dispose: (counters) => counters.dispose() },
      ),
    )
    .bind(
      ChatServiceToken,
      singleton((r) => {
        const service = createChatService({
          orchestrator: r.resolve(OrchestratorToken),
          requests: r.resolve(RequestsToken),
          changes: r.resolve(ChangesToken),
          shapings: r.resolve(ShapingsToken),
          search: r.resolve(ReferenceSearchToken),
          forge: r.resolve(ProjectForgeToken),
          logger: r.resolve(LoggerToken),
        });
        return a.decorateChatService === undefined ? service : a.decorateChatService(service);
      }),
    );
}

/** Resolves the version counters so they subscribe now; events before this are not counted. An app-start step. */
export function startChat(scope: Resolver): void {
  scope.resolve(ChatVersionsToken);
}
