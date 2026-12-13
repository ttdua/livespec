import type { SessionId, SessionUpdate } from "@livespec/contracts";
import { appendActivity } from "../domain/activity.ts";
import type { ActivityRow } from "../domain/values.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

type Target = Pick<SessionRecord, "id" | "projectId">;

async function store(core: PoolCore, s: Target, row: ActivityRow): Promise<void> {
  const version = await core.deps.repo.appendActivity(s.id, row);
  core.activity.notify(s, version);
}

/** Appends the rows an update shows. Call only under the session's serial chain. */
export async function appendUpdate(core: PoolCore, s: Target, u: SessionUpdate): Promise<void> {
  const live = core.live.get(s.id);
  const turn = live?.turn ?? 0;
  const last = await core.deps.repo.lastActivity(s.id);
  const lastTurn = live?.lastRowTurn;
  const change = appendActivity(last, u, turn, {
    at: core.deps.clock.now(),
    ...(lastTurn === undefined ? {} : { lastTurn }),
  });
  const row = change.replace ?? change.add;
  if (row === undefined) return;
  if (live !== undefined) live.lastRowTurn = turn;
  await store(core, s, row);
}

/** Appends an `effort` row. Call only under the session's serial chain. */
export async function appendEffort(
  core: PoolCore,
  s: Target,
  change: { from: string; to: string },
): Promise<void> {
  const last = await core.deps.repo.lastActivity(s.id);
  await store(core, s, {
    seq: (last?.seq ?? 0) + 1,
    kind: "effort",
    text: `effort ${change.from} → ${change.to}`,
    at: core.deps.clock.now(),
  });
}

/** Runs `write` on the session's serial chain. */
export function onChain(core: PoolCore, id: SessionId, write: () => Promise<void>): Promise<void> {
  return core.serial.run(id, write);
}
