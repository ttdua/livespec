import { PROJECT_MODES, type ProjectMode } from "@livespec/contracts";
import { EFFORT_SEED } from "../domain/effort-params.ts";
import { TIER_SEED } from "../domain/tier-params.ts";
import { planRevertCheck } from "../domain/tuning/revert-check.ts";
import { effortSamples, tierSamples } from "../domain/tuning/samples.ts";
import { planStep } from "../domain/tuning/step.ts";
import type {
  ModeInput,
  QualityReport,
  StepInput,
  StepPlan,
  TargetMix,
  TuningHistoryEntry,
  TuningPolicy,
} from "../domain/tuning/types.ts";
import { recordPlan } from "./tuning-record.ts";
import type { TuningServiceDeps } from "./tuning-types.ts";

type Targets = ModeInput["targets"];

function targetsOf(all: readonly TargetMix[], mode: ProjectMode): Targets | undefined {
  let effort: Targets["effort"] | undefined;
  let tier: Targets["tier"] | undefined;
  for (const t of all) {
    if (t.mode !== mode) continue;
    if (t.kind === "effort") effort = t;
    else tier = t;
  }
  return effort === undefined || tier === undefined ? undefined : { effort, tier };
}

/** The input of one mode, or undefined when its parameters or targets are missing. */
async function modeInput(
  deps: TuningServiceDeps,
  mode: ProjectMode,
  targets: readonly TargetMix[],
  policy: TuningPolicy,
): Promise<ModeInput | undefined> {
  const [effort, tier] = await Promise.all([
    deps.store.getParameters(mode),
    deps.store.getTierParameters(mode),
  ]);
  const modeTargets = targetsOf(targets, mode);
  if (effort === undefined || tier === undefined || modeTargets === undefined) return undefined;
  const decisions = await deps.store.listTuningDecisions(mode, policy.window);
  return { mode, effort, tier, targets: modeTargets, decisions };
}

/** Policy, targets and states once, then the parameters and decisions of each mode. */
export async function loadTuningData(
  deps: TuningServiceDeps,
): Promise<Omit<StepInput, "awaiting">> {
  const [policy, targets, states] = await Promise.all([
    deps.store.getPolicy(),
    deps.store.getTargets(),
    deps.store.getTuningStates(),
  ]);
  const modes: ModeInput[] = [];
  for (const mode of PROJECT_MODES) {
    const input = await modeInput(deps, mode, targets, policy);
    if (input !== undefined) modes.push(input);
  }
  return {
    now: deps.clock.now(),
    policy,
    seeds: { effort: EFFORT_SEED, tier: TIER_SEED },
    modes,
    states,
  };
}

/** The tuning data plus the history entries awaiting their revert check. */
async function loadStepInput(deps: TuningServiceDeps): Promise<StepInput> {
  const data = await loadTuningData(deps);
  const awaiting: TuningHistoryEntry[] = [];
  for (const state of data.states) {
    if (state.awaitingCheck === undefined) continue;
    const entry = await deps.store.findHistory(state.awaitingCheck.entryId);
    if (entry !== undefined) awaiting.push(entry);
  }
  return { ...data, awaiting };
}

/** The oldest sample instant of every window, or `now` when the windows are empty. */
function oldestSample(input: StepInput): Date {
  const times = input.modes.flatMap((m) => [
    ...effortSamples(m.decisions, input.policy.window).map((s) => s.at.getTime()),
    ...tierSamples(m.decisions, input.policy.window).map((s) => s.at.getTime()),
  ]);
  return times.length === 0 ? input.now : new Date(Math.min(...times));
}

async function readQuality(
  deps: TuningServiceDeps,
  from: Date,
  to: Date,
): Promise<QualityReport | undefined> {
  const read = await deps.quality.builderQuality({ from, to });
  if (read.ok) return read.value;
  deps.logger.warn("tuning quality read failed", { code: read.error.code });
  return undefined;
}

/** One quality read per due revert check, from the awaiting change's instant to now. */
async function revertReports(
  deps: TuningServiceDeps,
  input: StepInput,
): Promise<Record<string, QualityReport> | undefined> {
  const reports: Record<string, QualityReport> = {};
  for (const state of input.states) {
    const awaiting = state.awaitingCheck;
    if (awaiting === undefined || !planRevertCheck(state, input).needQuality) continue;
    const report = await readQuality(deps, awaiting.at, input.now);
    if (report === undefined) return undefined;
    reports[awaiting.entryId] = report;
  }
  return reports;
}

/** Re-plans with the quality the plan asked for: revert spans first, then the guard span. */
async function withQuality(
  deps: TuningServiceDeps,
  input: StepInput,
  plan: StepPlan,
): Promise<StepPlan> {
  if (!plan.needQuality) return plan;
  const failed = (): StepPlan => planStep({ ...input, qualityFailed: true });
  const revert = await revertReports(deps, input);
  if (revert === undefined) return failed();
  const afterRevert = planStep({ ...input, quality: { revert } });
  if (!afterRevert.needQuality) return afterRevert;
  const guard = await readQuality(deps, oldestSample(input), input.now);
  if (guard === undefined) return failed();
  return planStep({ ...input, quality: { guard, revert } });
}

/** One tuning step: load, plan, read quality only when asked, record. */
export async function runStep(deps: TuningServiceDeps): Promise<void> {
  const input = await loadStepInput(deps);
  const plan = await withQuality(deps, input, planStep(input));
  await recordPlan(deps, plan, input);
}
