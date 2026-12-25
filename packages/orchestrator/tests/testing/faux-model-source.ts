import type {
  AssistantMessage,
  AssistantMessageEventStream,
  Message,
  Provider,
} from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, type FauxResponseStep } from "@earendil-works/pi-ai/providers/faux";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { getSystemMessageText } from "@earendil-works/pi-ai/utils/text";
import { err, ok } from "@livespec/contracts";
import { estimateTokens } from "../../src/domain/context-budget.ts";
import { isolatedAuthContext } from "../../src/runtime/auth.ts";
import {
  modelUnavailable,
  type ModelUnavailableReason,
  type OrchestratorModelSource,
} from "../../src/runtime/model-source.ts";

/** The agent id a fake project model names, as in `pi-ai`/`acme/router-1`. */
export const FAUX_AGENT = "pi-ai";
export const FAUX_PROVIDER = "faux";

/** How many of the newest requests keep their messages. */
const KEPT_REQUESTS = 50;

export type FauxModel =
  string | Readonly<{ id: string; contextWindow?: number; maxTokens?: number }>;

/** Every request the model received: its estimated size, and the messages of the newest ones. */
export type RecordedRequests = Readonly<{
  sizes: number[];
  recent: (readonly Message[])[];
}>;

/** The text of a message as the model reads it: content, prompt sections, tool calls and offered tool schemas. */
export function messageText(message: Message): string {
  if (message.role === "system") {
    return [getSystemMessageText(message), JSON.stringify(message.toolsAdded ?? [])].join("\n");
  }
  if (typeof message.content === "string") return message.content;
  return message.content
    .map((block) => {
      if (block.type === "text") return block.text;
      if (block.type === "thinking") return block.thinking;
      return block.type === "toolCall" ? `${block.name}:${JSON.stringify(block.arguments)}` : "";
    })
    .join("\n");
}

const sizeOf = (messages: readonly Message[]): number =>
  messages.reduce((sum, message) => sum + estimateTokens(messageText(message)), 0);

function withUsage(answer: AssistantMessage, input: number): AssistantMessage {
  const output = estimateTokens(messageText(answer));
  return {
    ...answer,
    usage: {
      ...answer.usage,
      input,
      output,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: input + output,
    },
  };
}

/** The faux provider, reporting usage from `estimateTokens` and recording its requests. */
function measured(inner: Provider, requests: RecordedRequests): Provider {
  const relay = (
    messages: readonly Message[],
    source: AssistantMessageEventStream,
  ): AssistantMessageEventStream => {
    const size = sizeOf(messages);
    requests.sizes.push(size);
    requests.recent.push(structuredClone(messages));
    if (requests.recent.length > KEPT_REQUESTS) requests.recent.shift();
    const outer = createAssistantMessageEventStream();
    void (async () => {
      for await (const event of source) {
        if (event.type === "done") {
          const message = withUsage(event.message, size);
          outer.push({ ...event, message });
          outer.end(message);
        } else outer.push(event);
      }
      outer.end();
    })();
    return outer;
  };
  return {
    ...inner,
    stream: (model, context, options) =>
      relay(context.messages, inner.stream(model, context, options)),
    streamSimple: (model, context, options) =>
      relay(context.messages, inner.streamSimple(model, context, options)),
  };
}

/**
 * A model source over pi-ai's faux provider: every id in `models` is served by provider `faux`
 * with the scripted answers, built with the isolated auth context. `unavailable(reason)` makes
 * `check` refuse every model until it is called with `undefined`.
 */
export function fauxModelSource(options: {
  models: readonly FauxModel[];
  script?: readonly FauxResponseStep[];
}) {
  const definitions = options.models.map((m) => (typeof m === "string" ? { id: m } : { ...m }));
  const ids = definitions.map((m) => m.id);
  const faux = fauxProvider({ provider: FAUX_PROVIDER, models: definitions });
  faux.setResponses([...(options.script ?? [])]);
  const requests: RecordedRequests = { sizes: [], recent: [] };
  const models = createModels({ authContext: isolatedAuthContext });
  models.setProvider(measured(faux.provider, requests));
  let refusal: ModelUnavailableReason | undefined;

  const source: OrchestratorModelSource = {
    models: () => models,
    async check(ref) {
      if (refusal !== undefined) return err(modelUnavailable(refusal));
      if (ref.agentId !== FAUX_AGENT) return err(modelUnavailable("unknown-provider"));
      if (!ids.includes(ref.modelId)) return err(modelUnavailable("not-in-pool"));
      return ok({ provider: FAUX_PROVIDER, modelId: ref.modelId });
    },
  };
  return {
    source,
    faux,
    requests,
    unavailable(reason: ModelUnavailableReason | undefined) {
      refusal = reason;
    },
  };
}

export type FauxModelSource = ReturnType<typeof fauxModelSource>;

/** What the model read in a request, without the system prompt and tool schemas. */
export const promptText = (messages: readonly Message[]): string =>
  messages
    .filter((message) => message.role !== "system")
    .map(messageText)
    .join("\n");
