import { redactAndTail, type ChangeId, type Logger } from "@livespec/contracts";
import type {
  ChangeRef,
  VerifyRun,
  VerifyRunner,
  VerifyRunRequest,
  VerifyTarget,
} from "@livespec/repo-git";
import type { Unit, UnitRepository, VerifyRunListing, VerifyRuns } from "@livespec/units";
import type { ChangeRefs } from "./change-refs.ts";

/** The runner's timeout for unit, change and base runs. */
export const UNIT_VERIFY_TIMEOUT_MS = 600_000;

export type VerifyRunsDeps = {
  readonly refs: ChangeRefs;
  readonly runner: Pick<VerifyRunner, "start" | "wait" | "cancel" | "list">;
  /** Current unit commands, to match base runs whose stored command is redacted. */
  readonly units: Pick<UnitRepository, "units">;
  readonly knownSecrets: () => readonly string[];
  readonly logger: Logger;
};

type RunRequest = Parameters<VerifyRuns["run"]>[0];
type VerifyResult = Awaited<ReturnType<VerifyRuns["run"]>>;

const errorNameOf = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;

/** A run the runner refused or could not locate: never `red`, it never ran, so no run id. */
const spawnError = (): VerifyResult => ({
  outcome: "cannot-run",
  reason: "spawn-error",
  outputTail: "",
});

function resultOf(run: VerifyRun): VerifyResult {
  return {
    runId: run.id,
    outcome: run.outcome ?? "cannot-run",
    ...(run.exitCode === undefined ? {} : { exitCode: run.exitCode }),
    ...(run.reason === undefined ? {} : { reason: run.reason }),
    outputTail: run.outputTail,
  };
}

const targetOf = (ref: ChangeRef, target: RunRequest["target"]): VerifyTarget =>
  target.kind === "unit"
    ? { kind: "unit", ref: { ...ref, unit: target.unit } }
    : { kind: "change", ref };

/** Waits for the run; an abort cancels it and the wait returns the cancelled run. */
async function waitFor(
  logger: Logger,
  runner: VerifyRunsDeps["runner"],
  run: VerifyRun,
  signal: AbortSignal | undefined,
): Promise<VerifyResult> {
  const cancel = () =>
    void runner.cancel(run.id).catch((error: unknown) => {
      logger.warn("verify run cancel failed", { runId: run.id, errorName: errorNameOf(error) });
    });
  if (signal?.aborted === true) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const finished = await runner.wait(run.id);
    return finished.ok ? resultOf(finished.value) : spawnError();
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

/** The unit command whose redaction is the stored command, else the stored command. */
function commandMatcher(commands: readonly string[], secrets: readonly string[]) {
  const byRedacted = new Map<string, string>();
  for (const command of commands) {
    byRedacted.set(redactAndTail(command, secrets, Number.POSITIVE_INFINITY), command);
  }
  return (stored: string): string => byRedacted.get(stored) ?? stored;
}

function listingOf(run: VerifyRun, command: string): VerifyRunListing {
  const unit =
    run.target.kind === "unit"
      ? run.target.ref.unit
      : run.target.kind === "base"
        ? run.target.unit
        : undefined;
  const base = {
    runId: run.id,
    kind: run.target.kind,
    command,
    ...(unit === undefined ? {} : { unit }),
    ...(run.baseSha === undefined ? {} : { baseSha: run.baseSha }),
  };
  return run.state === "running"
    ? { ...base, state: "running" }
    : { ...base, state: "finished", result: resultOf(run) };
}

/**
 * The runner's runs as the units module reads them; a command stored redacted is shown as the
 * unit command it came from.
 */
export function verifyListingsOf(
  runs: readonly VerifyRun[],
  units: readonly Pick<Unit, "contract">[],
  secrets: readonly string[],
): readonly VerifyRunListing[] {
  const commandOf = commandMatcher(
    units.map((u) => u.contract.verify),
    secrets,
  );
  return runs.map((run) => listingOf(run, commandOf(run.command)));
}

/** Unit, change and base Verify runs through the Verify runner, by change id. */
export function verifyRunsOf(deps: VerifyRunsDeps): VerifyRuns {
  const { refs, runner } = deps;
  const request = (r: Omit<VerifyRunRequest, "timeoutMs">): VerifyRunRequest => ({
    ...r,
    timeoutMs: UNIT_VERIFY_TIMEOUT_MS,
  });
  return {
    run: async (req) => {
      const located = await refs(req.changeId);
      if (located === undefined) return spawnError();
      const started = await runner.start(
        request({
          projectId: req.projectId,
          changeId: req.changeId,
          target: targetOf(located.ref, req.target),
          command: req.command,
        }),
      );
      return started.ok ? waitFor(deps.logger, runner, started.value, req.signal) : spawnError();
    },
    startBase: async (req) => {
      const located = await refs(req.changeId);
      if (located === undefined) throw new Error(`change ${req.changeId} has no worktree`);
      const started = await runner.start(
        request({
          projectId: req.projectId,
          changeId: req.changeId,
          target: { kind: "base", ref: located.ref, unit: req.unit, base: req.base },
          command: req.command,
        }),
      );
      // `busy`: the same base run is in flight.
      if (!started.ok && started.error.code !== "busy") {
        throw new Error(`base run not started: ${started.error.code}`);
      }
    },
    list: async (changeId: ChangeId) => {
      const runs = await runner.list({ changeId });
      return verifyListingsOf(runs, await deps.units.units(changeId), deps.knownSecrets());
    },
  };
}
