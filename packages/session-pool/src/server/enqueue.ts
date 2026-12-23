import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { Input, NewInput } from "@livespec/inputs";
import type { TriggerRef } from "../domain/trigger-ref.ts";
import type { PoolCore } from "./context.ts";
import type { EnqueueOptions } from "./deps.ts";
import { scheduleDelivery } from "./delivery.ts";

export async function enqueueInput(
  core: PoolCore,
  s: SessionId,
  input: Omit<NewInput, "sessionId">,
  trigger: TriggerRef | undefined,
  options: EnqueueOptions | undefined,
): Async<Input, "invalid-input" | "session-not-found"> {
  const { deps } = core;
  if ((await deps.repo.find(s)) === undefined) {
    return err(domainError("session-not-found", `no session ${s}`));
  }
  const queued = await deps.queue.enqueue({ ...input, sessionId: s });
  if (!queued.ok) return queued;
  if (trigger !== undefined) {
    await deps.repo.saveTrigger({ inputId: queued.value.input.id, sessionId: s, trigger });
  }
  const delivering = scheduleDelivery(core, s);
  if (options?.delivery === "background") void delivering;
  else await delivering;
  return ok(queued.value.input);
}
