import { err, ok, type Async, type InputId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { acknowledgeDecision } from "../domain/rules.ts";
import type { Input } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";

export async function acknowledge(
  deps: InputsDeps,
  id: InputId,
): Async<Input, "input-not-found" | "not-an-instruction" | "not-delivered"> {
  const { value } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { inputs } = reposFor(deps.repos, uow);
    const input = await inputs.find(id);
    const decision = acknowledgeDecision(input);
    if (!decision.ok) return err(decision.error);
    if (input === undefined || decision.value === "already") return ok(input as Input);
    await inputs.acknowledge(id, deps.clock.now());
    return ok((await inputs.find(id)) as Input);
  });
  return value;
}
