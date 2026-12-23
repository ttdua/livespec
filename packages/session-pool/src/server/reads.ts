import type { ChangeId, SessionId, ShapingId } from "@livespec/contracts";
import type { ActivityRow } from "../domain/values.ts";
import type { ToolDetail } from "../domain/tool-detail.ts";
import type { SessionRepository } from "../store/index.ts";
import type { SessionView } from "./deps.ts";

export async function listSessions(
  repo: SessionRepository,
  q: { changeId: ChangeId } | { shapingId: ShapingId },
): Promise<readonly SessionView[]> {
  const rows = await repo.listBySubject(
    "changeId" in q ? { kind: "change", id: q.changeId } : { kind: "shaping", id: q.shapingId },
  );
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    state: r.state,
    model: r.model,
    effort: r.effort,
    createdAt: r.createdAt,
    endedAt: r.endedAt,
    activityVersion: r.activityVersion,
  }));
}

export function readActivity(
  repo: SessionRepository,
  s: SessionId,
  q: { after: number; limit: number },
): Promise<readonly ActivityRow[]> {
  return repo.activity(s, q.after, q.limit);
}

export function readLatestActivity(
  repo: SessionRepository,
  s: SessionId,
  q: { before?: number; limit: number },
): Promise<readonly ActivityRow[]> {
  return repo.latestActivity(s, q);
}

export function readActivityDetail(
  repo: SessionRepository,
  s: SessionId,
  seq: number,
): Promise<ToolDetail | undefined> {
  return repo.activityDetail(s, seq);
}
