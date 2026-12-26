import type { Harness, RegistryReader } from "@earendil-works/pi-durable";
import type { Clock, Logger, Tracer } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import type { ToolCalls, ToolRegistry } from "@livespec/mcp";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import type { ConversationPort, ProjectsPort } from "../server/ports.ts";
import { compactionHook } from "./compaction-hook.ts";
import { createConversations, type Conversations } from "./conversations.ts";
import { livespecExtension } from "./extension.ts";
import { openOrchestratorHarness } from "./harness.ts";
import type { OrchestratorModelSource } from "./model-source.ts";
import { orchestratorPrompt } from "./prompt.ts";
import { reconcileFailures } from "./reconcile.ts";
import { createRelays } from "./relays.ts";
import { resultLimitHook } from "./result-limit.ts";
import { routingHooks } from "./routing-hooks.ts";
import { createRunWatch, type RunWatch } from "./run-watch.ts";
import { bridgeTools } from "./tool-bridge.ts";
import { createWake } from "./wake.ts";

export type OrchestratorRuntimeDeps = Readonly<{
  /** The harness's own SQLite file, never the app store's. */
  piDbPath: string;
  source: OrchestratorModelSource;
  registry: ToolRegistry;
  calls: ToolCalls;
  chat: ChatStore;
  routing: RoutingLog;
  service: OrchestratorService;
  projects: ProjectsPort;
  clock: Clock;
  logger: Logger;
  tracer: Tracer;
}>;

export type OrchestratorRuntime = Readonly<{
  /** Closes the harness, then its storage. */
  close(): Promise<void>;
  /** Watches every project conversation and routes the messages of runs that failed meanwhile. */
  reconcile(): Promise<void>;
}>;

/** What later runtime parts and tests build on; not for the composition root. */
export type RuntimeCore = Conversations &
  Readonly<{
    harness: Harness;
    registry: RegistryReader;
    /** Resolves once every run failure seen so far is handled (tests and shutdown). */
    settled(): Promise<void>;
  }>;

/**
 * Opens the harness on its own file and composes the runtime parts over it. The tools are
 * the registry tools listed for role `orchestrator` when the runtime opens.
 */
export async function openOrchestratorRuntime(
  deps: OrchestratorRuntimeDeps,
): Promise<OrchestratorRuntime & RuntimeCore & ConversationPort> {
  const routing = routingHooks(deps);
  const extension = livespecExtension({
    prompt: orchestratorPrompt(),
    tools: bridgeTools({ registry: deps.registry, calls: deps.calls }),
    tasks: routing.tasks,
    hooks: [...routing.hooks, resultLimitHook(), compactionHook(deps)],
  });
  const opened = await openOrchestratorHarness({
    piDbPath: deps.piDbPath,
    source: deps.source,
    extension,
    logger: deps.logger,
  });
  const runWatch = createRunWatch({ ...deps, harness: opened.harness });
  const conversations = watchedConversations(
    createConversations({ harness: opened.harness, chat: deps.chat, extension }),
    runWatch,
  );
  const reconcile = () => reconcileFailures({ ...deps, harness: opened.harness, runWatch });
  try {
    await reconcile();
  } catch (error) {
    await runWatch.close();
    await opened.close();
    throw error;
  }
  const wake = createWake({
    source: deps.source,
    projects: deps.projects,
    chat: deps.chat,
    service: deps.service,
    conversations,
    clock: deps.clock,
    logger: deps.logger,
    tracer: deps.tracer,
  });
  const relays = createRelays({ ...deps, wake });
  return {
    submitMessage: wake.submitMessage,
    relay: relays.relay,
    notice: relays.notice,
    harness: opened.harness,
    registry: opened.registry,
    conversationFor: conversations.conversationFor,
    reconcile,
    settled: runWatch.drain,
    async close() {
      await runWatch.close();
      await opened.close();
    },
  };
}

/** Every conversation handed out is watched for failed runs. */
function watchedConversations(inner: Conversations, runWatch: RunWatch): Conversations {
  return {
    async conversationFor(projectId) {
      const conversation = await inner.conversationFor(projectId);
      await runWatch.watch(conversation.id, projectId);
      return conversation;
    },
  };
}
