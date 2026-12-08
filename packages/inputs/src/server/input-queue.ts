import {
  domainError,
  err,
  ok,
  type Async,
  type InputId,
  type SessionId,
} from "@livespec/contracts";
import { wakes } from "../domain/rules.ts";
import type { Input, InputTransition } from "../domain/values.ts";
import { acknowledge } from "./acknowledge.ts";
import type { InputsDeps } from "./deps.ts";
import { enqueue } from "./enqueue.ts";
import { traced } from "./traced.ts";

export type InputQueue = {
  enqueue(raw: unknown): Async<{ input: Input; added: boolean }, "invalid-input">;
  get(id: InputId): Async<Input, "input-not-found">;
  history(id: InputId): Async<readonly InputTransition[], "input-not-found">;
  hasWakingInput(s: SessionId): Promise<boolean>;
  acknowledge(
    id: InputId,
  ): Async<Input, "input-not-found" | "not-an-instruction" | "not-delivered">;
};

const notFound = (id: InputId) =>
  err(domainError("input-not-found", `input ${id} not found`, { inputId: id }));

export function createInputQueue(deps: InputsDeps): InputQueue {
  const read = () => deps.repos(deps.db).inputs;
  return {
    enqueue: (raw) => traced(deps.tracer, "inputs.enqueue", {}, (span) => enqueue(deps, span, raw)),
    get: async (id) => {
      const input = await read().find(id);
      return input === undefined ? notFound(id) : ok(input);
    },
    history: async (id) => {
      const repo = read();
      if ((await repo.find(id)) === undefined) return notFound(id);
      return ok(await repo.history(id));
    },
    hasWakingInput: async (s) =>
      (await read().listBySession(s, ["queued"])).some((i) => wakes(i.class)),
    acknowledge: (id) =>
      traced(deps.tracer, "inputs.acknowledge", { "input.id": id }, () => acknowledge(deps, id)),
  };
}
