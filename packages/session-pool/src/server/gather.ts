import type { InputId, SessionId } from "@livespec/contracts";
import type { Input } from "@livespec/inputs";
import { errorName } from "../error-name.ts";
import type { SessionRecord, SessionsTables } from "../store/index.ts";
import type { PoolCore } from "./context.ts";
import { sessionsOfRole } from "./role-holders.ts";

/** Whether an idempotency key names the task: `:<task id>` followed by `:` or the end. */
const namesTask = (key: string, taskId: string): boolean => `${key}:`.includes(`:${taskId}:`);

/**
 * What stays with `from`: its own task when `holder` has another one, and what its agent holds while
 * it still runs, which moves once that agent is stopped.
 */
function staysBehind(core: PoolCore, from: SessionRecord, holder: SessionRecord) {
  const otherTask = from.taskId !== holder.taskId;
  return (input: Input): boolean =>
    (otherTask && namesTask(input.idempotencyKey, from.taskId)) ||
    (input.state === "delivered" && core.live.get(from.id) !== undefined);
}

/** Moves the Inputs of `from` with their undecided triggers; answers those moved. */
async function moveUnread(
  core: PoolCore,
  from: SessionRecord,
  holder: SessionRecord,
): Promise<readonly InputId[]> {
  const { queue, delivery, repo } = core.deps;
  const stays = staysBehind(core, from, holder);
  const unread = await queue.list({ sessionId: from.id }, { states: ["queued", "delivered"] });
  if (unread.every(stays)) return [];
  const moved = await delivery.transfer(from.id, holder.id, {
    keep: stays,
    inUnit: (trx, ids) => repo.moveTriggers(ids, holder.id, trx.$extendTables<SessionsTables>()),
  });
  return moved.ok ? moved.value : [];
}

async function gather(core: PoolCore, s: SessionId): Promise<void> {
  const asked = await core.deps.repo.find(s);
  if (asked === undefined) return;
  let gatheredFor: SessionId | undefined;
  for (;;) {
    const ofRole = await sessionsOfRole(core.deps.repo, asked);
    const holder = ofRole.at(-1);
    if (holder === undefined || holder.id === gatheredFor) return;
    let moved = 0;
    for (const from of ofRole.slice(0, -1)) moved += (await moveUnread(core, from, holder)).length;
    if (moved > 0) core.deliverSoon(holder.id);
    gatheredFor = holder.id;
  }
}

/**
 * Moves the unread Inputs of every earlier session of the role of `s` to its holder, also when the
 * holder changes meanwhile, and schedules their delivery. Never rejects; a failure is logged and
 * leaves the Inputs where they are. It takes no session chain of the pool, but waits for a delivery
 * that is running: stop a session that may hang before awaiting this for its successor.
 */
export function gatherUnread(core: PoolCore, s: SessionId): Promise<void> {
  return trackGather(
    core,
    gather(core, s).catch((error: unknown) => {
      core.deps.logger.warn("unread inputs not gathered", {
        sessionId: s,
        error: errorName(error),
      });
    }),
  );
}

/** Lets `dispose` wait for `running`, which must not reject; answers it. */
export function trackGather(core: PoolCore, running: Promise<void>): Promise<void> {
  core.gathers.add(running);
  void running.finally(() => {
    core.gathers.delete(running);
  });
  return running;
}
