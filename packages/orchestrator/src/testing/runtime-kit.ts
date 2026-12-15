import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { FauxResponseStep } from "@earendil-works/pi-ai/providers/faux";
import type { Conversation } from "@earendil-works/pi-durable";
import type { ProjectId } from "@livespec/contracts";
import {
  createSharedReadTools,
  createToolCalls,
  unavailableProjectForge,
  type ToolCalls,
} from "@livespec/mcp";
import { InMemoryStatusReader } from "@livespec/mcp/testing";
import { openOrchestratorRuntime } from "../runtime/runtime.ts";
import { fauxModelSource, FAUX_PROVIDER } from "./faux-model-source.ts";
import { setupTools } from "./tool-kit.ts";

export const ROUTER_1 = "acme/router-1";
export const ROUTER_2 = "acme/router-2";

const noReferences = {
  search: async () => [],
  resolve: async () => ({ status: "missing" as const, referencedVersion: 0 }),
};

export type RecordedCall = Readonly<{
  binding: Parameters<ToolCalls["call"]>[0];
  name: string;
  args: unknown;
}>;

/**
 * The tool kit plus the shared read tools, a faux model source and a runtime opened on the
 * test store's file. Every `ToolCalls.call` is recorded in `toolCalls`.
 */
export async function setupRuntime(options: { script?: readonly FauxResponseStep[] } = {}) {
  const kit = await setupTools();
  for (const tool of createSharedReadTools({
    status: new InMemoryStatusReader(),
    references: noReferences,
    projectForge: unavailableProjectForge,
  })) {
    kit.registry.register(tool);
  }
  const real = createToolCalls({
    registry: kit.registry,
    audit: kit.audit,
    logger: kit.logger,
    tracer: kit.tracer,
    clock: kit.clock,
  });
  const toolCalls: RecordedCall[] = [];
  const calls: ToolCalls = {
    call: (binding, name, args) => {
      toolCalls.push({ binding, name, args });
      return real.call(binding, name, args);
    },
  };
  const model = fauxModelSource({ models: [ROUTER_1, ROUTER_2], script: options.script ?? [] });
  const open = () =>
    openOrchestratorRuntime({
      storePath: kit.store.path,
      source: model.source,
      registry: kit.registry,
      calls,
      chat: kit.chat,
      routing: kit.routing,
      service: kit.service,
      projects: kit.projects,
      clock: kit.clock,
      logger: kit.logger,
      tracer: kit.tracer,
    });
  let runtime = await open();
  return {
    ...kit,
    model,
    toolCalls,
    get runtime() {
      return runtime;
    },
    /** Closes the runtime and opens a new one on the same file. */
    async reopen() {
      await runtime.close();
      runtime = await open();
      return runtime;
    },
    /** Test-only wake: configures the faux model and submits `text`, waiting for the answer. */
    async wake(projectId: ProjectId, text: string, modelId = ROUTER_1): Promise<Conversation> {
      const conversation = await runtime.conversationFor(projectId);
      await conversation.configure(
        { model: { provider: FAUX_PROVIDER, modelId } },
        BACKGROUND_CONTEXT,
      );
      const submission = await conversation.submit(
        { type: "input", content: text },
        BACKGROUND_CONTEXT,
      );
      await submission.wait(BACKGROUND_CONTEXT);
      return conversation;
    },
    async dispose() {
      await runtime.close();
      await kit.dispose();
    },
  };
}

export type RuntimeKit = Awaited<ReturnType<typeof setupRuntime>>;
