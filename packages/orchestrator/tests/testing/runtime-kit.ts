import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Message } from "@earendil-works/pi-ai";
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
import type { OrchestratorModelSource } from "../../src/runtime/model-source.ts";
import { openOrchestratorRuntime } from "../../src/runtime/runtime.ts";
import { createConversationLink } from "../../src/server/conversation-link.ts";
import { createOrchestratorService } from "../../src/server/orchestrator-service.ts";
import type { ConversationPort } from "../../src/server/ports.ts";
import { fauxModelSource, FAUX_PROVIDER, type FauxModel } from "./faux-model-source.ts";
import { P1 } from "./testbed.ts";
import { setupTools } from "./tool-kit.ts";

export const ROUTER_1 = "acme/router-1";
export const ROUTER_2 = "acme/router-2";

/** References that resolve nothing; `search_project` finds the text of `found`, or nothing. */
const referencesOf = (found: (() => string) | undefined) => ({
  search: async () => (found === undefined ? [] : [found()]),
  resolve: async () => ({ status: "missing" as const, referencedVersion: 0 }),
});

export type RecordedCall = Readonly<{
  binding: Parameters<ToolCalls["call"]>[0];
  name: string;
  args: unknown;
}>;

const offline: ConversationPort = {
  submitMessage: async () => undefined,
  relay: async () => undefined,
  notice: async () => undefined,
};

/**
 * The tool kit plus the shared read tools, a faux model source and a runtime opened on the
 * test store's file. Every `ToolCalls.call` is recorded in `toolCalls`. `linked` is a service
 * whose conversation is the runtime (through a `ConversationLink`); `post` posts through it.
 * `source` replaces the source the runtime checks (the faux models stay); `models` sets the limits
 * of the faux models. `model.requests` holds what the model received. `found` is the text
 * of the one item `search_project` finds.
 */
export async function setupRuntime(
  options: {
    script?: readonly FauxResponseStep[];
    source?: OrchestratorModelSource;
    models?: readonly FauxModel[];
    found?: () => string;
  } = {},
) {
  const kit = await setupTools();
  for (const tool of createSharedReadTools({
    status: new InMemoryStatusReader(),
    references: referencesOf(options.found),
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
  const model = fauxModelSource({
    models: options.models ?? [ROUTER_1, ROUTER_2],
    script: options.script ?? [],
  });
  const piDbPath = join(dirname(kit.store.path), "orchestrator.db");
  const link = createConversationLink();
  const linked = createOrchestratorService({ ...kit.deps, conversation: link });
  const open = async () => {
    const opened = await openOrchestratorRuntime({
      piDbPath,
      source: options.source ?? model.source,
      registry: kit.registry,
      calls,
      chat: kit.chat,
      routing: kit.routing,
      service: linked,
      projects: kit.projects,
      clock: kit.clock,
      logger: kit.logger,
      tracer: kit.tracer,
    });
    link.fill(opened);
    return opened;
  };
  let runtime = await open();
  return {
    ...kit,
    model,
    /** The messages of the first request after the model had received `count` requests. */
    requestAfter(count: number): readonly Message[] {
      const { sizes, recent } = model.requests;
      const found = recent[recent.length - (sizes.length - count)];
      if (found === undefined) throw new Error(`no request after ${count}`);
      return found;
    },
    toolCalls,
    linked,
    /** The conversation port of `linked`, filled with the current runtime. */
    link,
    /** The harness's own SQLite file, next to the store's file (removed with it). */
    piDbPath,
    /** Posts a user message through the linked service and returns it. */
    async post(text: string, key: string, projectId: ProjectId = P1) {
      const posted = await linked.postUserMessage({ projectId, text, key });
      if (!posted.ok) throw new Error(`post refused: ${posted.error.code}`);
      return posted.value;
    },
    /** Disconnects the linked service, as a process that stopped before submitting. */
    unlink() {
      link.fill(offline);
    },
    get runtime() {
      return runtime;
    },
    /** Closes the runtime and opens a new one on the same files. */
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
