import {
  domainError,
  err,
  ok,
  type Async,
  type InputId,
  type SessionId,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { acknowledgeDecision, validateAckLine } from "../domain/rules.ts";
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
    if (input === undefined) throw new Error(`input ${id} vanished after the decision`);
    if (decision.value === "already") return ok(input);
    await inputs.acknowledge(id, deps.clock.now());
    uow.recordEvent(inputStateChanged(deps, input, input.sessionId, "acknowledged"));
    const updated = await inputs.find(id);
    if (updated === undefined) throw new Error(`input ${id} vanished during acknowledge`);
    return ok(updated);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

export async function acknowledgeNext(
  deps: InputsDeps,
  sessionId: SessionId,
  raw: string,
  keyPrefixes?: readonly string[],
): Async<Input, "invalid-input" | "nothing-to-acknowledge"> {
  const line = validateAckLine(raw);
  if (!line.ok) return err(line.error);
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { inputs } = reposFor(deps.repos, uow);
    const next = await inputs.oldestUnacknowledged(sessionId, keyPrefixes);
    if (next === undefined) {
      return err(domainError("nothing-to-acknowledge", "no delivered instruction to acknowledge"));
    }
    await inputs.acknowledge(next.id, deps.clock.now(), line.value);
    uow.recordEvent(inputStateChanged(deps, next, next.sessionId, "acknowledged"));
    const updated = await inputs.find(next.id);
    if (updated === undefined) throw new Error(`input ${next.id} vanished during acknowledge`);
    return ok(updated);
  });
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}
