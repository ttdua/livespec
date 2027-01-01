import type { ChangeId } from "@livespec/contracts";
import { storedId, transact, type EffectHandler } from "@livespec/store";
import * as v from "valibot";
import {
  baseReportText,
  baseRunStarts,
  doneReport,
  isAnyRunGoing,
  openReport,
  takenOverReport,
  waitingReport,
  type BaseReport,
  type BaseRunStart,
} from "../domain/base-report.ts";
import type { BaseRunTarget } from "../domain/checks.ts";
import type { UnitPlan } from "../domain/unit.ts";
import { baseRunsOf } from "./base-runs.ts";
import { readRepo, unitRepo, type UnitsServiceDeps, type UnitsUnit } from "./deps.ts";
import { errorNameOf } from "./error-name.ts";
import type { UnitRepository } from "./ports.ts";
import { rearmResume, storeResume } from "./resume-effect.ts";

export const BASE_RUNS_EFFECT = "units.base-runs";

const Payload = v.object({ changeId: v.string(), seq: v.number() });

const baseRunsEffect = (changeId: ChangeId, seq: number) => ({
  kind: BASE_RUNS_EFFECT,
  idempotencyKey: `units:base-runs:${changeId}:${seq}`,
  payload: { changeId, seq },
});

/** Replaces the change's report with the next one in the caller's unit; its seq. */
export async function openBaseReport(repo: UnitRepository, changeId: ChangeId): Promise<number> {
  const next = openReport(await repo.baseReport(changeId));
  await repo.saveBaseReport(changeId, next);
  return next.seq;
}

/** Runs `work` on the change's report as one transaction sees it. */
async function withReport<T>(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  work: (current: BaseReport | undefined, repo: UnitRepository, uow: UnitsUnit) => Promise<T>,
): Promise<T> {
  const { value } = await transact(deps.db, deps.clock, async (uow: UnitsUnit) => {
    const repo = unitRepo(deps, uow);
    return work(await repo.baseReport(changeId), repo, uow);
  });
  return value;
}

/** Moves report `seq` from `starting` to `waiting`; false when it moved on. */
const startWaiting = (deps: UnitsServiceDeps, changeId: ChangeId, seq: number) =>
  withReport(deps, changeId, async (current, repo) => {
    const next = waitingReport(current, seq);
    if (next !== undefined) await repo.saveBaseReport(changeId, next);
    return next !== undefined;
  });

/**
 * Ends report `seq` for a command that answers every result itself. Whether a message follows all
 * the same, because a finished run ended the report first; none follows for one that moved on.
 */
const answerByCommand = (deps: UnitsServiceDeps, changeId: ChangeId, seq: number) =>
  withReport(deps, changeId, async (current, repo) => {
    const next = doneReport(current, seq);
    if (next !== undefined) await repo.saveBaseReport(changeId, next);
    return next === undefined && current?.seq === seq;
  });

/** Ends report `seq` and stores its message in the same transaction; nothing when it moved on. */
const answerByMessage = (deps: UnitsServiceDeps, changeId: ChangeId, seq: number) =>
  withReport(deps, changeId, async (current, repo, uow) => {
    const next = doneReport(current, seq);
    if (next === undefined) return;
    await repo.saveBaseReport(changeId, next);
    await uow.enqueueEffect(baseRunsEffect(changeId, seq));
  });

export type AwaitedRuns = {
  readonly runs: readonly BaseRunStart[];
  /** Whether one message will tell the agent when the runs have ended. */
  readonly reportFollows: boolean;
};

export type StartedReport = {
  readonly plan: UnitPlan;
  readonly seq: number;
  /** The units not dropped whose runs the message is about. */
  readonly units: readonly BaseRunTarget[];
  /** Names of the units whose run could not be started. */
  readonly failed: ReadonlySet<string>;
};

const warnNotChecked = (deps: UnitsServiceDeps, error: unknown, changeId?: ChangeId): void =>
  deps.logger.warn("units base runs not checked", {
    ...(changeId === undefined ? {} : { changeId }),
    code: "base-check-failed",
    errorName: errorNameOf(error),
  });

/** What is answered for runs that cannot be listed: every run asked for may still be going. */
const unreadStarts = ({ units, failed }: StartedReport): readonly BaseRunStart[] =>
  units.map((u): BaseRunStart => ({
    unit: u.name,
    state: failed.has(u.name) ? "not-started" : "running",
  }));

/**
 * Replaces the change's report with one that waits, whatever another command did with it, and
 * leaves its check to `units.resume`, in one transaction: a message then follows for certain.
 */
const takeWaitOver = (deps: UnitsServiceDeps, changeId: ChangeId) =>
  withReport(deps, changeId, async (current, repo, uow) => {
    await repo.saveBaseReport(changeId, takenOverReport(current));
    await rearmResume(uow);
  });

/**
 * The end of a command whose runs were asked to start: its report waits, and the command ends it
 * itself when no run is going. When another report replaced it, the runs are listed again and the
 * wait is taken back if one is still going. A check that fails also takes the wait over.
 */
export async function awaitBaseRuns(
  deps: UnitsServiceDeps,
  started: StartedReport,
): Promise<AwaitedRuns> {
  const { plan, seq, units, failed } = started;
  const { changeId } = plan;
  let runs: readonly BaseRunStart[] | undefined;
  const list = async (): Promise<readonly BaseRunStart[]> =>
    (runs = baseRunStarts(units, plan, await baseRunsOf(deps, changeId), failed));
  try {
    const waits = await startWaiting(deps, changeId, seq);
    const listed = await list();
    if (!isAnyRunGoing(listed)) {
      const reportFollows = waits && (await answerByCommand(deps, changeId, seq));
      return { runs: listed, reportFollows };
    }
    if (waits) return { runs: listed, reportFollows: true };
    const again = await list();
    if (!isAnyRunGoing(again)) return { runs: again, reportFollows: false };
  } catch (error) {
    warnNotChecked(deps, error, changeId);
  }
  await takeWaitOver(deps, changeId);
  return { runs: runs ?? unreadStarts(started), reportFollows: true };
}

/** The state of every base run of the stored plan. */
async function storedStarts(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<readonly BaseRunStart[]> {
  const repo = readRepo(deps);
  const plan = await repo.plan(changeId);
  const units = (await repo.units(changeId)).filter((u) => !u.dropped);
  return baseRunStarts(units, plan, await baseRunsOf(deps, changeId));
}

/** Ends a `waiting` report whose plan has no running run, with its message. */
async function checkReport(deps: UnitsServiceDeps, changeId: ChangeId): Promise<void> {
  const report = await readRepo(deps).baseReport(changeId);
  if (report?.state !== "waiting") return;
  if (isAnyRunGoing(await storedStarts(deps, changeId))) return;
  await answerByMessage(deps, changeId, report.seq);
}

/** Whether `check` passed; a failure is logged, not thrown. */
async function tryCheck(
  deps: UnitsServiceDeps,
  check: () => Promise<unknown>,
  changeId?: ChangeId,
): Promise<boolean> {
  try {
    await check();
    return true;
  } catch (error) {
    warnNotChecked(deps, error, changeId);
    return false;
  }
}

/** The check after a finished run; a failure is left to a `units.resume` effect. */
export async function checkReportOrDefer(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
): Promise<void> {
  if (!(await tryCheck(deps, () => checkReport(deps, changeId), changeId))) {
    await storeResume(deps);
  }
}

type OpenReport = BaseReport & { readonly changeId: ChangeId };

/** Runs `act` on every report in `state`, each on its own; how many reads or items failed. */
async function forEachReport(
  deps: UnitsServiceDeps,
  state: "starting" | "waiting",
  act: (report: OpenReport) => Promise<unknown>,
): Promise<number> {
  let failed = 0;
  const read = await tryCheck(deps, async () => {
    for (const report of await readRepo(deps).openBaseReports()) {
      if (report.state !== state) continue;
      const passed = await tryCheck(deps, () => act(report), report.changeId);
      if (!passed) failed += 1;
    }
  });
  return read ? failed : failed + 1;
}

/**
 * Checks every `waiting` report; returns how many failed. A `starting` one is left alone, because
 * its command may still be starting runs.
 */
export const checkWaitingReports = (deps: UnitsServiceDeps): Promise<number> =>
  forEachReport(deps, "waiting", ({ changeId }) => checkReport(deps, changeId));

/**
 * The app-start step, after the runner closed the interrupted runs: no command is starting runs
 * any more, so every open report without a running run is ended with its message.
 */
export async function resumeReports(deps: UnitsServiceDeps): Promise<void> {
  const unmoved = await forEachReport(deps, "starting", ({ changeId, seq }) =>
    startWaiting(deps, changeId, seq),
  );
  if (unmoved + (await checkWaitingReports(deps)) > 0) await storeResume(deps);
}

/** Sends the message of report `seq` unless the plan or the change moved on. */
async function sendReport(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  seq: number,
  key: string,
): Promise<void> {
  const text = baseReportText(await storedStarts(deps, changeId));
  if ((await readRepo(deps).baseReport(changeId))?.seq !== seq) return;
  const change = await deps.changes.get(changeId);
  if (change?.stage !== "started" || change.phase?.kind !== "plan") return;
  await deps.reports.send({ projectId: change.projectId, changeId, key, text });
}

/** The handler of `units.base-runs`; it builds the message when it runs. */
export const baseRunsHandler =
  (deps: UnitsServiceDeps): EffectHandler =>
  async ({ payload, idempotencyKey }) => {
    const parsed = v.parse(Payload, payload);
    const changeId = storedId("change", "base runs effect", parsed.changeId);
    await sendReport(deps, changeId, parsed.seq, idempotencyKey);
  };
