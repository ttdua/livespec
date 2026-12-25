import {
  domainError,
  err,
  ok,
  type Async,
  type InputId,
  type ProjectId,
  type SessionId,
  type SpanAttributes,
} from "@livespec/contracts";
import {
  INPUT_STATES,
  type Input,
  type InputState,
  type InputTransition,
} from "../domain/values.ts";
import { acknowledge, acknowledgeNext } from "./acknowledge.ts";
import type { InputsDeps } from "./deps.ts";
import { enqueue, type EnqueueOptions } from "./enqueue.ts";
import { traced } from "@livespec/contracts/app";

export type InputListScope = { readonly sessionId: SessionId } | { readonly projectId: ProjectId };

export type InputQueue = {
  enqueue(
    raw: unknown,
    opts?: EnqueueOptions,
  ): Async<{ input: Input; added: boolean }, "invalid-input">;
  get(id: InputId): Async<Input, "input-not-found">;
  history(id: InputId): Async<readonly InputTransition[], "input-not-found">;
  /** The Input stored under the idempotency key, in any state; `undefined` when none. */
  byKey(key: string): Promise<Input | undefined>;
  /** Position order; `states` defaults to every state. */
  list(
    scope: InputListScope,
    opts?: { readonly states?: readonly InputState[] },
  ): Promise<readonly Input[]>;
  hasWakingInput(s: SessionId): Promise<boolean>;
  acknowledge(
    id: InputId,
  ): Async<Input, "input-not-found" | "not-an-instruction" | "not-delivered">;
  /** Acknowledges the session's oldest delivered or read instruction, storing `line`. */
  acknowledgeNext(
    s: SessionId,
    line: string,
  ): Async<Input, "invalid-input" | "nothing-to-acknowledge">;
};

const notFound = (id: InputId) =>
  err(domainError("input-not-found", `input ${id} not found`, { inputId: id }));

export function createInputQueue(deps: InputsDeps): InputQueue {
  const read = () => deps.repos(deps.db).inputs;
  return {
    enqueue: (raw, opts) =>
      traced(deps.tracer, "inputs.enqueue", {}, (span) => enqueue(deps, span, raw, opts)),
    get: async (id) => {
      const input = await read().find(id);
      return input === undefined ? notFound(id) : ok(input);
    },
    byKey: (key) =>
      deps.tracer.span("inputs.by-key", async (span) => {
        const input = await read().findByKey(key);
        if (input !== undefined) span.setAttribute("input.id", input.id);
        return input;
      }),
    history: async (id) => {
      const repo = read();
      if ((await repo.find(id)) === undefined) return notFound(id);
      return ok(await repo.history(id));
    },
    list: (scope, opts) => {
      const attrs: SpanAttributes =
        "sessionId" in scope
          ? { "session.id": scope.sessionId }
          : { "project.id": scope.projectId };
      return deps.tracer.span(
        "inputs.list",
        async (span) => {
          const states = opts?.states ?? INPUT_STATES;
          const repo = read();
          const found =
            "sessionId" in scope
              ? await repo.listBySession(scope.sessionId, states)
              : await repo.listByProject(scope.projectId, states);
          span.setAttribute("inputs.count", found.length);
          return found;
        },
        attrs,
      );
    },
    hasWakingInput: (s) => read().hasQueuedWaking(s),
    acknowledgeNext: (s, line) =>
      traced(deps.tracer, "inputs.acknowledge", { "session.id": s }, () =>
        acknowledgeNext(deps, s, line),
      ),
    acknowledge: (id) =>
      traced(deps.tracer, "inputs.acknowledge", { "input.id": id }, () => acknowledge(deps, id)),
  };
}
