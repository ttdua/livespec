import type { Harness, RegistryReader } from "@earendil-works/pi-durable";
import type { Clock, Logger, Tracer } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import type { ToolCalls, ToolRegistry } from "@livespec/mcp";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import type { ConversationPort, ProjectsPort } from "../server/ports.ts";
import { createConversations, type Conversations } from "./conversations.ts";
import { livespecExtension } from "./extension.ts";
import { openOrchestratorHarness } from "./harness.ts";
import type { OrchestratorModelSource } from "./model-source.ts";
import { orchestratorPrompt } from "./prompt.ts";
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
}>;

/** The conversation port parts the runtime implements so far (relays and notices follow). */
export type RuntimeConversation = Pick<ConversationPort, "submitMessage">;

/** What later runtime parts and tests build on; not for the composition root. */
export type RuntimeCore = Conversations & Readonly<{ harness: Harness; registry: RegistryReader }>;

/**
 * Opens the harness on its own file and composes the runtime parts over it. The tools are
 * the registry tools listed for role `orchestrator` when the runtime opens.
 */
export async function openOrchestratorRuntime(
  deps: OrchestratorRuntimeDeps,
): Promise<OrchestratorRuntime & RuntimeCore & RuntimeConversation> {
  const extension = livespecExtension({
    prompt: orchestratorPrompt(),
    tools: bridgeTools({ registry: deps.registry, calls: deps.calls }),
  });
  const opened = await openOrchestratorHarness({
    piDbPath: deps.piDbPath,
    source: deps.source,
    extension,
    logger: deps.logger,
  });
  const conversations = createConversations({
    harness: opened.harness,
    chat: deps.chat,
    extension,
  });
  const wake = createWake({
    source: deps.source,
    projects: deps.projects,
    chat: deps.chat,
    service: deps.service,
    conversations,
    logger: deps.logger,
    tracer: deps.tracer,
  });
  return {
    submitMessage: wake.submitMessage,
    harness: opened.harness,
    registry: opened.registry,
    conversationFor: conversations.conversationFor,
    close: opened.close,
  };
}
