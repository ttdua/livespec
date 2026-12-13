import { transition, type SessionEvent } from "../domain/session.ts";
import type { SessionRecord, StatePatch } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

/** Applies `ev` to the stored session; `undefined` when the state machine refuses it. */
export async function moveTo(
  core: PoolCore,
  rec: SessionRecord,
  ev: SessionEvent,
  patch: StatePatch = {},
): Promise<SessionRecord | undefined> {
  const next = transition(rec.state, ev);
  if (next === "invalid") return undefined;
  await core.deps.repo.setState(rec.id, next, patch);
  return { ...rec, state: next };
}
