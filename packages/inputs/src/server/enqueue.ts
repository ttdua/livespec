import { err, ok, type Async, type Span } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { validateNewInput } from "../domain/validate-input.ts";
import type { Input } from "../domain/values.ts";
import { reposFor, type InputsDeps, type InputsUnit } from "./deps.ts";
import { publishAfterCommit } from "@livespec/contracts/app";

export async function enqueue(
  deps: InputsDeps,
  span: Span,
  raw: unknown,
): Async<{ input: Input; added: boolean }, "invalid-input"> {
  const valid = validateNewInput(raw);
  if (!valid.ok) return err(valid.error);
  const { projectId, sessionId } = valid.value;
  const { value, events } = await transact(deps.db, deps.clock, async (uow: InputsUnit) => {
    const { inputs } = reposFor(deps.repos, uow);
    const now = deps.clock.now();
    const result = await inputs.insertOrGet({
      ...valid.value,
      id: deps.ids.next("input"),
      enqueuedAt: now,
    });
    if (result.added) {
      uow.recordEvent({
        id: deps.ids.next("event"),
        type: "input.queued",
        occurredAt: now,
        projectId,
        payload: { inputId: result.input.id, sessionId },
      });
    }
    return result;
  });
  span.setAttribute("input.id", value.input.id);
  await publishAfterCommit(deps.bus, events, deps.logger);
  return ok(value);
}
