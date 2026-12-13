import type { SessionId } from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import { launchTier, type SlotOrder } from "../domain/schedule.ts";
import type { SessionRepository } from "../store/index.ts";

const isMainRole = (role: string): boolean => role === "main" || role === "shaping";

/**
 * The slot order of a waiting request, read from the stored rows only: the session itself and
 * the other sessions of its subject. A request whose row is gone sorts last and is dropped when
 * it is served.
 */
export async function slotOrderOf(
  repo: SessionRepository,
  s: SessionId,
  kind: "wake" | "launch",
  now: Date,
): Promise<SlotOrder> {
  const rec = await repo.find(s);
  if (rec === undefined) return { tier: 3, priority: "low", subjectStart: now, paused: false };
  const siblings = await repo.listBySubject(rec.subject);
  const mains = siblings.filter((x) => isMainRole(x.role));
  const subjectLive = mains.some((x) => isLive(x.state));
  return {
    tier: kind === "wake" ? 1 : launchTier({ ...rec, subjectLive }),
    priority: rec.priority,
    subjectStart: mains[0]?.createdAt ?? rec.createdAt,
    paused: rec.paused,
  };
}
