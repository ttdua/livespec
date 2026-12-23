import type { ChangesServiceDeps } from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { ISSUE_LINK_EFFECT, type InputsDeps } from "@livespec/inputs";
import type { ConversationLink, OrchestratorDeps } from "@livespec/orchestrator";
import {
  createConversationLink,
  createOrchestratorService,
  orchestratorEffectHandlers,
  sqliteChatStore,
  sqliteIssueLabelStore,
  subscribeOrchestratorEvents,
} from "@livespec/orchestrator/server";
import { openOrchestratorRuntime, type OrchestratorRuntime } from "@livespec/orchestrator/runtime";
import { systemTimers } from "@livespec/contracts/system";
import { mergedChangeIssues } from "./change-issues.ts";
import {
  changesPortOf,
  projectsPortOf,
  requestsPortOf,
  shapingsPortOf,
} from "./orchestrator-adapters.ts";
import {
  ChangeIssuesToken,
  ChangesToken,
  ClockToken,
  EventBusToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  OrchestratorModelSourceToken,
  OrchestratorRuntimeToken,
  OrchestratorToken,
  ProjectForgeToken,
  ProjectsToken,
  RequestsToken,
  RoutingLogToken,
  ShapingsToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  TracerToken,
  type OrchestratorRuntimeHolder,
} from "./tokens.ts";
import { bindOrchestratorProviders } from "./wire-orchestrator-providers.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import type { AppAdapters } from "./wire.ts";

/** The service's conversation, filled with the runtime by `startOrchestrator`. */
const ConversationLinkToken = token<ConversationLink>("OrchestratorConversationLink");

/** The orchestrator service's deps, shared by the service and the four orchestrator tools. */
export const OrchestratorDepsToken = token<OrchestratorDeps>("OrchestratorDeps");

function orchestratorDeps(
  r: Resolver,
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
  inputsDepsOf: (r: Resolver) => InputsDeps,
): OrchestratorDeps {
  const routingDeps = inputsDepsOf(r);
  return {
    chat: sqliteChatStore(r.resolve(StoreToken)),
    inputs: r.resolve(InputQueueToken),
    routing: r.resolve(RoutingLogToken),
    routingDeps,
    changes: changesPortOf({
      store: r.resolve(StoreToken),
      changes: r.resolve(ChangesToken),
      changesDeps: changesDepsOf(r),
      routingDeps,
    }),
    shapings: shapingsPortOf(r.resolve(ShapingsToken)),
    requests: requestsPortOf(r.resolve(RequestsToken)),
    projects: projectsPortOf(r.resolve(ProjectsToken)),
    forge: r.resolve(ProjectForgeToken),
    changeIssues: r.resolve(ChangeIssuesToken),
    labels: sqliteIssueLabelStore(r.resolve(StoreToken)),
    timers: systemTimers,
    conversation: r.resolve(ConversationLinkToken),
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  };
}

/**
 * The issue link effect handler; the orchestrator deps are resolved when an effect runs, so the
 * dispatcher (bound before the services) forms no resolution cycle.
 */
export const orchestratorEffectContribution: EffectHandlerContribution = {
  module: "orchestrator",
  handlers: (r) => ({
    [ISSUE_LINK_EFFECT]: (effect) =>
      orchestratorEffectHandlers(r.resolve(OrchestratorDepsToken))[ISSUE_LINK_EFFECT](effect),
  }),
};

/**
 * Opens the runtime on `piDbPath` with the orchestrator model source, fills the link, then
 * subscribes the project events: events before the fill would be lost.
 */
function runtimeHolder(r: Resolver, piDbPath: string | undefined): OrchestratorRuntimeHolder {
  let runtime: OrchestratorRuntime | undefined;
  let unsubscribe: (() => void) | undefined;
  return {
    async open() {
      if (runtime !== undefined) return;
      if (piDbPath === undefined) throw new Error("the orchestrator database path is not set");
      const deps = r.resolve(OrchestratorDepsToken);
      const opened = await openOrchestratorRuntime({
        piDbPath,
        source: r.resolve(OrchestratorModelSourceToken),
        registry: r.resolve(ToolRegistryToken),
        calls: r.resolve(ToolCallsToken),
        chat: deps.chat,
        routing: deps.routing,
        service: r.resolve(OrchestratorToken),
        projects: deps.projects,
        clock: deps.clock,
        logger: deps.logger,
        tracer: deps.tracer,
      });
      runtime = opened;
      const link = r.resolve(ConversationLinkToken);
      link.fill(opened);
      unsubscribe = subscribeOrchestratorEvents(deps.bus, {
        chat: deps.chat,
        conversation: link,
        logger: deps.logger,
      });
    },
    async close() {
      unsubscribe?.();
      unsubscribe = undefined;
      const open = runtime;
      runtime = undefined;
      await open?.close();
    },
  };
}

/**
 * Binds the orchestrator service over a conversation link, so it and its tools resolve without
 * the harness; the runtime is opened by `startOrchestrator` and closed on dispose.
 */
export function bindOrchestrator(
  registry: Registry,
  a: Pick<
    AppAdapters,
    | "orchestratorDbPath"
    | "orchestratorCredentials"
    | "orchestratorCredentialsPath"
    | "modelRegistry"
    | "orchestratorModelGuard"
  >,
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
  inputsDepsOf: (r: Resolver) => InputsDeps,
): Registry {
  return bindOrchestratorProviders(registry, a)
    .bind(
      ConversationLinkToken,
      singleton(() => createConversationLink()),
    )
    .bind(
      ChangeIssuesToken,
      singleton((r) => mergedChangeIssues(r.resolve(ShapingsToken), r.resolve(RoutingLogToken))),
    )
    .bind(
      OrchestratorDepsToken,
      singleton((r) => orchestratorDeps(r, changesDepsOf, inputsDepsOf)),
    )
    .bind(
      OrchestratorToken,
      singleton((r) => createOrchestratorService(r.resolve(OrchestratorDepsToken))),
    )
    .bind(
      OrchestratorRuntimeToken,
      singleton((r) => runtimeHolder(r, a.orchestratorDbPath), {
        dispose: (holder) => holder.close(),
      }),
    );
}

/**
 * Opens the orchestrator runtime, connects the service and its event subscriptions to it, then
 * submits pending messages and routes pending thread replies; an app-start step. The tools must
 * be registered before: the runtime reads the tool list when it opens.
 */
export async function startOrchestrator(scope: Resolver): Promise<void> {
  await scope.resolve(OrchestratorRuntimeToken).open();
  await scope.resolve(OrchestratorToken).start();
}
