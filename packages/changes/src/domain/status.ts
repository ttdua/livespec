import type { ChangeId, ChangeStatus } from "@livespec/contracts";
import type { Change, DerivedStatus, StatusReason } from "./change.ts";

export type StatusContext = Readonly<{
  dependencies: ReadonlyMap<ChangeId, "open" | "merged" | "abandoned">;
  dependencyBlock: "start" | "build";
  /** A `dependency-wait` row exists for the change's current phase iteration. */
  waitingForDeps: boolean;
  signals: readonly StatusReason[];
}>;

const OPEN_STATUSES = [
  "waiting-for-you",
  "blocked",
  "paused",
  "running",
  "waiting-external",
  "queued",
  "ready",
] as const satisfies readonly ChangeStatus[];

const STATUS_OF: Record<StatusReason["code"], (typeof OPEN_STATUSES)[number]> = {
  "open-request": "waiting-for-you",
  "dependency-not-merged": "blocked",
  "dependency-abandoned": "blocked",
  "main-session-missing": "blocked",
  "system-problem": "blocked",
  paused: "paused",
  "worker-running": "running",
  "in-progress": "running",
  "external-wait": "waiting-external",
  "work-queued": "queued",
  ready: "ready",
};

const rank = (r: StatusReason) => OPEN_STATUSES.indexOf(STATUS_OF[r.code]);

function dependencyReasons(change: Change, ctx: StatusContext): readonly StatusReason[] {
  const blockApplies = ctx.dependencyBlock === "start" || ctx.waitingForDeps;
  return change.dependsOn.flatMap((id): StatusReason[] => {
    const state = ctx.dependencies.get(id) ?? "open";
    if (state === "abandoned") return [{ code: "dependency-abandoned", changeId: id }];
    return state === "open" && blockApplies
      ? [{ code: "dependency-not-merged", changeId: id }]
      : [];
  });
}

function changeReasons(change: Change, ctx: StatusContext): readonly StatusReason[] {
  const deps = dependencyReasons(change, ctx);
  if (change.state.stage === "not-started") return deps.length > 0 ? deps : [{ code: "ready" }];
  if (change.state.stage === "closed") return [];
  return [
    ...deps,
    ...(change.state.paused ? [{ code: "paused" } as const] : []),
    ...(change.state.mainSessionOpened ? [] : [{ code: "main-session-missing" } as const]),
  ];
}

export function deriveStatus(change: Change, ctx: StatusContext): DerivedStatus {
  const state = change.state;
  if (state.stage === "closed") {
    return { status: state.outcome.kind === "merged" ? "done" : "abandoned", reasons: [] };
  }
  const reasons = [...changeReasons(change, ctx), ...ctx.signals].toSorted(
    (a, b) => rank(a) - rank(b),
  );
  const [top] = reasons;
  if (top === undefined) return { status: "running", reasons: [{ code: "in-progress" }] };
  return { status: STATUS_OF[top.code], reasons };
}
