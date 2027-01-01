import { latestBaseRun, type BaseRunTarget } from "./checks.ts";
import type { BaseRunFact } from "./facts.ts";
import type { UnitPlan, VerifyResult } from "./unit.ts";

/**
 * The awaited message about the base runs of a plan. `starting` while the runs are being started,
 * `waiting` while a message is owed, `done` once the command or the message has answered for them.
 */
export type BaseReport = {
  /** Rises with every plan write and every retry of runs; an older report is obsolete. */
  readonly seq: number;
  readonly state: "starting" | "waiting" | "done";
};

/** The next report, which replaces `current`. */
export const openReport = (current: BaseReport | undefined): BaseReport => ({
  seq: (current?.seq ?? 0) + 1,
  state: "starting",
});

/** The next report, which replaces `current` and owes its message already. */
export const takenOverReport = (current: BaseReport | undefined): BaseReport => ({
  ...openReport(current),
  state: "waiting",
});

const move = (
  current: BaseReport | undefined,
  seq: number,
  from: BaseReport["state"],
  to: BaseReport["state"],
): BaseReport | undefined =>
  current?.seq === seq && current.state === from ? { seq, state: to } : undefined;

/** Report `seq` once its runs were asked to start; nothing when it moved on. */
export const waitingReport = (
  current: BaseReport | undefined,
  seq: number,
): BaseReport | undefined => move(current, seq, "starting", "waiting");

/** Report `seq` ended; nothing unless it is still `waiting`, so that only one side ends it. */
export const doneReport = (current: BaseReport | undefined, seq: number): BaseReport | undefined =>
  move(current, seq, "waiting", "done");

/** The state of the base run of one unit, as a command answers it. */
export type BaseRunStart =
  | {
      readonly unit: string;
      readonly state: "finished";
      readonly outcome: VerifyResult["outcome"];
      readonly reason?: string;
    }
  | { readonly unit: string; readonly state: "running" | "not-started" };

function startOf(unit: string, run: BaseRunFact | undefined, failed: boolean): BaseRunStart {
  if (run?.state === "running") return { unit, state: "running" };
  if (failed || run?.result === undefined) return { unit, state: "not-started" };
  const { outcome, reason } = run.result;
  return { unit, state: "finished", outcome, ...(reason === undefined ? {} : { reason }) };
}

/**
 * Per target, the state of its run on the plan's base. A unit named in `failed`, whose run could
 * not be started, is `not-started` unless a run is going.
 */
export function baseRunStarts(
  units: readonly BaseRunTarget[],
  plan: UnitPlan | undefined,
  runs: readonly BaseRunFact[],
  failed: ReadonlySet<string> = new Set(),
): readonly BaseRunStart[] {
  return units.map((u) => startOf(u.name, latestBaseRun(u, plan, runs), failed.has(u.name)));
}

export const isAnyRunGoing = (starts: readonly BaseRunStart[]): boolean =>
  starts.some((s) => s.state === "running");

function outcomeText(start: BaseRunStart): string {
  if (start.state !== "finished") return start.state === "running" ? "running" : "not started";
  if (start.outcome === "red") return "red";
  if (start.outcome === "green") return "green, it already passes on the base";
  return start.reason === undefined ? "could not run" : `could not run (${start.reason})`;
}

/** The message about ended base runs: one line per unit, without output or command. */
export const baseReportText = (starts: readonly BaseRunStart[]): string =>
  [
    "The base runs of the plan have ended.",
    ...starts.map((s) => `- ${s.unit}: ${outcomeText(s)}`),
  ].join("\n");
