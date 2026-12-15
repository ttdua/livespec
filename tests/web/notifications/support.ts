import { idOf, type DomainEvent, type Logger, type ProjectId } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";
import type {
  WaitingRequest,
  WaitingRequests,
} from "../../../apps/web/src/lib/features/notifications/server/ports.ts";

export const p = idOf("project", "p");
export const q = idOf("project", "q");

export const row = (id: string, round = 1, ask = `ask ${id}`): WaitingRequest => ({
  id: idOf("request", id),
  round,
  ask,
  whyNow: `why ${id}`,
});

let seq = 0;
export function requestEvent(
  type:
    | "request.opened"
    | "request.revised"
    | "request.changes-requested"
    | "request.answered"
    | "request.withdrawn",
  projectId: ProjectId,
  id: string,
): DomainEvent {
  const requestId = idOf("request", id);
  const base = { id: idOf("event", `e${++seq}`), occurredAt: new Date(0), projectId };
  switch (type) {
    case "request.opened":
      return { ...base, type, payload: { requestId, kind: "question" } };
    case "request.revised":
      return { ...base, type, payload: { requestId, round: 1, revision: 2 } };
    case "request.changes-requested":
      return { ...base, type, payload: { requestId, round: 1 } };
    case "request.answered":
      return { ...base, type, payload: { requestId, optionId: "o" } };
    case "request.withdrawn":
      return { ...base, type, payload: { requestId } };
  }
  return type satisfies never;
}

/** Mutable fake whose reads can be delayed. */
export class FakeWaiting implements WaitingRequests {
  rows = new Map<ProjectId, WaitingRequest[]>();
  reads = 0;
  delay = false;
  set(projectId: ProjectId, ...rows: WaitingRequest[]): void {
    this.rows.set(projectId, rows);
  }
  async list(projectId: ProjectId): Promise<readonly WaitingRequest[]> {
    this.reads++;
    const snapshot = [...(this.rows.get(projectId) ?? [])];
    if (this.delay) await Promise.resolve().then(() => Promise.resolve());
    return snapshot;
  }
}

export type LogLine = { level: string; msg: string; fields?: Record<string, unknown> };
export function capturingLogger(lines: LogLine[]): Logger {
  const at =
    (level: string) =>
    (msg: string, fields?: Readonly<Record<string, unknown>>): void => {
      lines.push({ level, msg, ...(fields === undefined ? {} : { fields: { ...fields } }) });
    };
  return {
    ...noopLogger,
    debug: at("debug"),
    info: at("info"),
    warn: at("warn"),
    error: at("error"),
  };
}

export const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

const cid = idOf("change", "c1");
/** One real, valid event of each non-request type that must never notify. */
export function unrelatedEvents(projectId: ProjectId): DomainEvent[] {
  const base = () => ({ id: idOf("event", `u${++seq}`), occurredAt: new Date(0), projectId });
  const sessionId = idOf("session", "s1");
  const runId = idOf("verify-run", "v1");
  return [
    { ...base(), type: "session.ended", payload: { sessionId, reason: "closed" } },
    ...(["green", "red", "cannot-run"] as const).map((outcome) => ({
      ...base(),
      type: "verify.finished" as const,
      payload: { runId, changeId: cid, outcome },
    })),
    {
      ...base(),
      type: "unit.attempt-finished",
      payload: { changeId: cid, unitId: idOf("unit", "u1"), round: 1, outcome: "green" },
    },
    ...(["success", "failure", "pending"] as const).map((state) => ({
      ...base(),
      type: "pull-request.checks-changed" as const,
      payload: { changeId: cid, number: 1, state },
    })),
    { ...base(), type: "change.merged", payload: { changeId: cid, sha: "abc" } },
  ];
}
