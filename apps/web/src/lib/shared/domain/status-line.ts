import type { ChangeId } from "@livespec/contracts";
import type { StatusReason } from "@livespec/changes";

const CODE_WORDS: Record<StatusReason["code"], string> = {
  "open-request": "open request",
  "worker-running": "worker running",
  "external-wait": "external wait",
  "work-queued": "work queued",
  "system-problem": "system problem",
  "dependency-not-merged": "waiting for a dependency",
  "dependency-abandoned": "depends on an abandoned change",
  paused: "paused",
  "main-session-missing": "main session missing",
  ready: "ready",
  "in-progress": "in progress",
};

function reasonLine(reason: StatusReason, names: ReadonlyMap<ChangeId, string>): string {
  if (reason.detail !== undefined) return reason.detail;
  const dependency = reason.changeId === undefined ? undefined : names.get(reason.changeId);
  if (dependency !== undefined) {
    if (reason.code === "dependency-not-merged") return `waits for ${dependency}`;
    if (reason.code === "dependency-abandoned") return `depends on abandoned ${dependency}`;
  }
  return CODE_WORDS[reason.code];
}

/** One line per status reason: its detail when present, else the code in words. */
export function statusLine(
  reasons: readonly StatusReason[],
  names: ReadonlyMap<ChangeId, string> = new Map(),
): string[] {
  return reasons.map((reason) => reasonLine(reason, names));
}
