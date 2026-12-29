import type { ChangeRow } from "@livespec/changes";
import type { StatusReason } from "@livespec/changes";
import { idOf, type ChangeStatus, type PhaseKind } from "@livespec/contracts";
import type { BoardRow } from "../../../apps/web/src/lib/features/board/domain/types.ts";

const project = idOf("project", "p1");
const pin = { packId: "bundled", versionId: "v1", number: 1 };
const T0 = Date.UTC(2026, 0, 1, 12);

export const at = (minutesAgo: number): Date => new Date(T0 - minutesAgo * 60_000);

type Where =
  | { stage: "not-started" }
  | { stage: "started"; kind: PhaseKind; paused?: boolean; phaseId?: string; versionId?: string }
  | { stage: "closed"; outcome: "merged" | "abandoned"; versionId?: string };

/** Phase id of a started row by default: `specify` is `define`, other kinds use their own name. */
const defaultPhaseId = (kind: PhaseKind): string => (kind === "specify" ? "define" : kind);

export const bundledOrder = ["define", "plan", "build", "review", "ship"];

export function changeRow(
  name: string,
  where: Where,
  status: ChangeStatus,
  reasons: readonly StatusReason[] = [],
  extra: { updatedAt?: Date; dependsOn?: readonly string[] } = {},
): ChangeRow {
  const base = {
    id: idOf("change", name),
    projectId: project,
    name,
    createdAt: at(1000),
    priority: "normal" as const,
    dependsOn: (extra.dependsOn ?? []).map((d) => idOf("change", d)),
    version: 1,
    status: { status, reasons },
    updatedAt: extra.updatedAt ?? at(5),
  };
  if (where.stage === "not-started") return { ...base, state: { stage: "not-started" } };
  if (where.stage === "closed") {
    const outcome =
      where.outcome === "merged"
        ? { kind: "merged" as const, sha: "abc" }
        : { kind: "abandoned" as const };
    const closedPin =
      where.versionId === undefined ? {} : { pin: { ...pin, versionId: where.versionId } };
    return { ...base, state: { stage: "closed", outcome, closedAt: at(1), ...closedPin } };
  }
  return {
    ...base,
    state: {
      stage: "started",
      pin: { ...pin, versionId: where.versionId ?? pin.versionId },
      phase: {
        phaseId: where.phaseId ?? defaultPhaseId(where.kind),
        kind: where.kind,
        iteration: 1,
      },
      paused: where.paused ?? false,
      mainSessionOpened: false,
      startedAt: at(100),
      changeIterations: 0,
      leftPlan: false,
      phaseIterations: {},
    },
  };
}

export function boardRow(name: string, over: Partial<BoardRow> = {}): BoardRow {
  return {
    kind: "change",
    id: name,
    name,
    refs: [],
    waiting: false,
    status: "running",
    reasons: [],
    updatedAt: at(5).toISOString(),
    actions: [],
    ...over,
  };
}
