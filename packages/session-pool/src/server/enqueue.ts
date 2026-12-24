import { domainError, err, ok, type Async, type SessionId } from "@livespec/contracts";
import type { Input, NewInput } from "@livespec/inputs";
import type { TriggerRef } from "../domain/trigger-ref.ts";
import type { SessionsTables } from "../store/index.ts";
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
  // One transaction: a delivery that sees the Input must see its trigger, or a milestone would
  // be sent without its effort decision.
  const queued = await deps.queue.enqueue(
    { ...input, sessionId: s },
    trigger === undefined
      ? {}
      : {
          inUnit: (trx, stored) =>
            deps.repo.saveTrigger(
              { inputId: stored.id, sessionId: s, trigger },
              trx.$extendTables<SessionsTables>(),
            ),
        },
  );
  if (!queued.ok) return queued;
  const { input: stored, added } = queued.value;
  // A replay can find an Input whose trigger was never stored; an existing trigger stays.
  if (trigger !== undefined && !added) {
    await deps.repo.saveTrigger({ inputId: stored.id, sessionId: s, trigger });
  }
  const background = options?.delivery === "background";
  // The `input.queued` event of a new Input has already scheduled its delivery.
  if (background && added) return ok(stored);
  const delivering = scheduleDelivery(core, s);
  if (!background) await delivering;
  return ok(stored);
}
