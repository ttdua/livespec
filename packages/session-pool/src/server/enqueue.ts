import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { Input, NewInput } from "@livespec/inputs";
import type { Milestone } from "../domain/values.ts";
import type { PoolCore } from "./context.ts";
import { scheduleDelivery } from "./delivery.ts";

export async function enqueueInput(
  core: PoolCore,
  s: SessionId,
  input: Omit<NewInput, "sessionId">,
  milestone: Milestone | undefined,
): Async<Input, "invalid-input" | "session-not-found"> {
  const { deps } = core;
  if ((await deps.repo.find(s)) === undefined) {
    return err(domainError("session-not-found", `no session ${s}`));
  }
  const queued = await deps.queue.enqueue({ ...input, sessionId: s });
  if (!queued.ok) return queued;
  if (milestone !== undefined) {
    await deps.repo.saveMilestone({ inputId: queued.value.input.id, sessionId: s, milestone });
  }
  await scheduleDelivery(core, s);
  return ok(queued.value.input);
}
