import { err, ok, type Async, type InputId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { acknowledgeDecision } from "../domain/rules.ts";
import type { Input } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";
import { inputStateChanged } from "./input-events.ts";

export async function acknowledge(
  deps: InputsDeps,
  id: InputId,
): Async<Input, "input-not-found" | "not-an-instruction" | "not-delivered"> {
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { inputs } = reposFor(deps.repos, uow);
    const input = await inputs.find(id);
    const decision = acknowledgeDecision(input);
    if (!decision.ok) return err(decision.error);
    if (input === undefined || decision.value === "already") return ok(input as Input);
    await inputs.acknowledge(id, deps.clock.now());
    uow.recordEvent(inputStateChanged(deps, input, input.sessionId, "acknowledged"));
    return ok((await inputs.find(id)) as Input);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}
