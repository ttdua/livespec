import type { ChangeId, SessionId, ShapingId } from "@livespec/contracts";
import { isLive } from "../domain/session.ts";
import type { ActivityRow } from "../domain/values.ts";
import type { ToolDetail } from "../domain/tool-detail.ts";
import type { SessionRecord, SessionRepository } from "../store/index.ts";
import type { SessionView } from "./deps.ts";
import { createRoleHolders, holderIds } from "./role-holders.ts";

export async function listSessions(
  repo: SessionRepository,
  q: { changeId: ChangeId } | { shapingId: ShapingId },
): Promise<readonly SessionView[]> {
  const rows = await repo.listBySubject(
    "changeId" in q ? { kind: "change", id: q.changeId } : { kind: "shaping", id: q.shapingId },
  );
  const holders = holderIds(rows);
  return rows.map((r) => viewOf(r, holders.has(r.id)));
}

export async function readSession(
  repo: SessionRepository,
  s: SessionId,
): Promise<SessionView | undefined> {
  const record = await repo.find(s);
  if (record === undefined) return undefined;
  const holder = await createRoleHolders(repo).of(s);
  return viewOf(record, holder?.id === record.id);
}

function viewOf(r: SessionRecord, current: boolean): SessionView {
  return {
    id: r.id,
    projectId: r.projectId,
    subject: r.subject,
    role: r.role,
    generation: r.generation,
    taskId: r.taskId,
    phaseKind: r.phaseKind,
    state: r.state,
    model: r.model,
    effort: r.effort,
    createdAt: r.createdAt,
    endedAt: r.endedAt,
    endReason: r.endReason,
    activityVersion: r.activityVersion,
    held: isLive(r.state) && r.holdAfter !== null,
    current,
  };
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
