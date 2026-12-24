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
  await core.events.stateChanged(rec, next);
  return { ...rec, state: next };
}

/** Stores a session resumed after a restart as `idle`, whatever it was before. */
export async function resumed(core: PoolCore, rec: SessionRecord): Promise<void> {
  await core.deps.repo.setState(rec.id, "idle");
  await core.events.stateChanged(rec, "idle");
}
